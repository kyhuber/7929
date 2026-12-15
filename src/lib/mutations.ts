/**
 * Write operations shared by the web app and the MCP server (see mcp/README.md).
 *
 * The app and the server must stay in agreement about what "completing a task"
 * means, so the rule lives here rather than in the React context: a completion
 * is always a *pair* of writes — a row in `completions` (durable history, PRD
 * §5) and a bump to `tasks.last_completed_at` (the source of due-ness, PRD §6).
 * Do one without the other and the tuning analysis quietly stops matching the
 * app.
 *
 * The read and write functions need the SQLite database (src/lib/db.ts), so
 * they run on the server only: the app reaches them through server actions
 * (src/app/actions.ts), the MCP server calls them directly. The pure helpers
 * (completionPatch, snoozeUntil, …) are safe anywhere.
 *
 * Everything here throws on failure. Callers decide what that looks like:
 * the app rolls back its optimistic patch and toasts, the MCP server returns
 * an error result to the model.
 */
import { randomUUID } from "node:crypto";
import { transaction, type Db } from "./db";
import type { Completion, Task } from "./types";
import type { NewTask } from "./task-rules";

export type { Db };
export * from "./task-rules";
import { completionPatch, snoozeUntil } from "./task-rules";

// ------------------------------------------------------------ row mapping

/** Columns stored as JSON text rather than as plain values. */
const JSON_COLUMNS = ["steps", "seasonal_overrides", "active_months"] as const;

/** Every column a caller may write. Anything else in a patch is ignored. */
const WRITABLE_COLUMNS = [
  "kind",
  "name",
  "category",
  "steps",
  "base_interval_days",
  "seasonal_overrides",
  "active_months",
  "est_minutes",
  "last_completed_at",
  "snooze_until",
  "priority",
  "status",
  "location",
  "materials",
  "notes",
] as const;

type Row = Record<string, unknown>;

function rowToTask(row: Row): Task {
  const task = { ...row } as Row;
  for (const col of JSON_COLUMNS) {
    const raw = task[col];
    task[col] = typeof raw === "string" ? JSON.parse(raw) : null;
  }
  task.steps ??= [];
  return task as unknown as Task;
}

/** A patch as SQL column → value, with JSON columns serialized. */
function toColumns(patch: Partial<Task>): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  for (const col of WRITABLE_COLUMNS) {
    if (!(col in patch)) continue;
    const value = (patch as Row)[col];
    if ((JSON_COLUMNS as readonly string[]).includes(col)) {
      out[col] = value == null ? (col === "steps" ? "[]" : null) : JSON.stringify(value);
    } else {
      out[col] = (value ?? null) as string | number | null;
    }
  }
  return out;
}

function updateRow(db: Db, id: string, patch: Partial<Task>): void {
  const cols = toColumns(patch);
  const names = Object.keys(cols);
  if (names.length === 0) return;
  const sets = names.map((n) => `${n} = ?`).join(", ");
  const result = db
    .prepare(`update tasks set ${sets} where id = ?`)
    .run(...names.map((n) => cols[n]), id);
  if (result.changes === 0) throw new Error("Task not found");
}

function wrap<T>(action: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    throw new Error(`${action}: ${detail}`);
  }
}

// ---------------------------------------------------------------- reads

export async function fetchTasks(db: Db): Promise<Task[]> {
  return wrap("Couldn't load tasks", () =>
    (db.prepare("select * from tasks order by created_at, rowid").all() as Row[]).map(
      rowToTask
    )
  );
}

export async function fetchTask(db: Db, id: string): Promise<Task | null> {
  const row = db.prepare("select * from tasks where id = ?").get(id) as Row | undefined;
  return row ? rowToTask(row) : null;
}

/** Completion history for one task, most recent first. */
export async function fetchCompletions(
  db: Db,
  taskId: string,
  limit = 10
): Promise<Completion[]> {
  return wrap(
    "Couldn't load history",
    () =>
      db
        .prepare(
          `select id, task_id, completed_at, notes from completions
            where task_id = ? order by completed_at desc limit ?`
        )
        .all(taskId, limit)
        // node:sqlite rows have a null prototype, which server actions refuse
        // to serialize; copy into plain objects.
        .map((row) => ({ ...row }) as unknown as Completion)
  );
}

// ------------------------------------------------------------ completion

export interface CompletionResult {
  completionId: string;
  patch: Partial<Task>;
  completedAt: string;
}

/**
 * Record a completion: history row + due-ness bump, in one transaction, so
 * there is never a completion pointing at a task that didn't advance.
 */
export async function completeTask(
  db: Db,
  task: Pick<Task, "id" | "kind">,
  opts: { completedAt?: string; notes?: string | null } = {}
): Promise<CompletionResult> {
  const completedAt = opts.completedAt ?? new Date().toISOString();
  const patch = completionPatch(task, completedAt);
  const completionId = randomUUID();

  wrap("Couldn't complete", () =>
    transaction(db, () => {
      db.prepare(
        "insert into completions (id, task_id, completed_at, notes) values (?, ?, ?, ?)"
      ).run(completionId, task.id, completedAt, opts.notes ?? null);
      updateRow(db, task.id, patch);
    })
  );

  return { completionId, patch, completedAt };
}

/** Reverse a completion: drop the history row, restore the task fields. */
export async function undoCompletion(
  db: Db,
  taskId: string,
  completionId: string,
  previous: Partial<Task>
): Promise<void> {
  wrap("Couldn't undo", () =>
    transaction(db, () => {
      db.prepare("delete from completions where id = ?").run(completionId);
      updateRow(db, taskId, previous);
    })
  );
}

// --------------------------------------------------------------- writes

export async function snoozeTask(db: Db, taskId: string, days: number): Promise<string> {
  const until = snoozeUntil(days);
  await updateTask(db, taskId, { snooze_until: until });
  return until;
}

export async function updateTask(
  db: Db,
  id: string,
  patch: Partial<Task>
): Promise<void> {
  wrap("Save failed", () => updateRow(db, id, patch));
}

export async function createTask(db: Db, input: NewTask): Promise<Task> {
  return wrap("Couldn't add", () => {
    const id = randomUUID();
    const cols = { ...toColumns(input), id, created_at: new Date().toISOString() };
    const names = Object.keys(cols);
    db.prepare(
      `insert into tasks (${names.join(", ")}) values (${names.map(() => "?").join(", ")})`
    ).run(...names.map((n) => cols[n as keyof typeof cols]));
    return rowToTask(db.prepare("select * from tasks where id = ?").get(id) as Row);
  });
}
