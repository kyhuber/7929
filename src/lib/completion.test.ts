/**
 * The completion dual-write is the one invariant the app and the MCP server
 * both depend on: a completion is a `completions` row AND a bump to
 * `tasks.last_completed_at`. If either half can go missing, due-ness and the
 * history-based cadence analysis silently drift apart.
 *
 * These run against a real, in-memory SQLite database with the app's schema.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "./db";
import {
  completeTask,
  createTask,
  fetchCompletions,
  fetchTask,
  fetchTasks,
  undoCompletion,
  updateTask,
} from "./mutations";
import type { Task } from "./types";

let db: Db;
let task: Task;

beforeEach(async () => {
  db = openDb(":memory:");
  task = await createTask(db, {
    kind: "recurring",
    name: "Bathroom clean",
    category: "bathroom",
    base_interval_days: 7,
    steps: ["Scrub", "Mop"],
    seasonal_overrides: [{ months: [6, 7], interval_days: 5 }],
    active_months: null,
    snooze_until: "2026-05-08T00:00:00.000Z",
  });
});

describe("createTask / fetchTasks", () => {
  it("round-trips arrays and JSON fields", async () => {
    const [loaded] = await fetchTasks(db);
    expect(loaded).toMatchObject({
      id: task.id,
      steps: ["Scrub", "Mop"],
      seasonal_overrides: [{ months: [6, 7], interval_days: 5 }],
      active_months: null,
      status: "active",
    });
    expect(loaded.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("rejects a recurring task with no interval, as the schema requires", async () => {
    await expect(
      createTask(db, { kind: "recurring", name: "x", category: "admin" })
    ).rejects.toThrow(/Couldn't add/);
  });
});

describe("completeTask", () => {
  it("writes the history row and the due-ness bump together", async () => {
    const result = await completeTask(db, task, { notes: "grout dingy" });

    const history = await fetchCompletions(db, task.id);
    expect(history).toEqual([
      {
        id: result.completionId,
        task_id: task.id,
        completed_at: result.completedAt,
        notes: "grout dingy",
      },
    ]);
    const after = await fetchTask(db, task.id);
    expect(after).toMatchObject({
      last_completed_at: result.completedAt,
      snooze_until: null,
    });
  });

  it("marks a project done rather than restarting an interval", async () => {
    const project = await createTask(db, {
      kind: "project",
      name: "Caulk back door",
      category: "exterior",
    });
    await completeTask(db, project);
    expect((await fetchTask(db, project.id))?.status).toBe("done");
  });

  it("writes nothing when the task doesn't exist", async () => {
    await expect(completeTask(db, { id: "missing", kind: "recurring" })).rejects.toThrow(
      /Couldn't complete/
    );
    const { n } = db.prepare("select count(*) as n from completions").get() as { n: number };
    expect(n).toBe(0);
  });

  it("honours a caller-supplied completion time", async () => {
    const at = "2026-06-01T00:00:00.000Z";
    const result = await completeTask(db, task, { completedAt: at });
    expect(result.completedAt).toBe(at);
    expect((await fetchCompletions(db, task.id))[0].completed_at).toBe(at);
  });
});

describe("undoCompletion", () => {
  it("drops the history row and restores the overwritten fields", async () => {
    const previous = {
      last_completed_at: task.last_completed_at,
      snooze_until: task.snooze_until,
      status: task.status,
    };
    const { completionId } = await completeTask(db, task);
    await undoCompletion(db, task.id, completionId, previous);

    expect(await fetchCompletions(db, task.id)).toEqual([]);
    expect(await fetchTask(db, task.id)).toMatchObject(previous);
  });
});

describe("updateTask", () => {
  it("ignores fields that aren't columns", async () => {
    await updateTask(db, task.id, { name: "Bathroom deep clean", id: "nope" } as Partial<Task>);
    expect((await fetchTask(db, task.id))?.name).toBe("Bathroom deep clean");
  });
});

describe("rows returned to the browser", () => {
  it("are plain objects, which server actions can serialize", async () => {
    await completeTask(db, task);
    const [t] = await fetchTasks(db);
    const [c] = await fetchCompletions(db, task.id);
    expect(Object.getPrototypeOf(t)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(c)).toBe(Object.prototype);
  });
});
