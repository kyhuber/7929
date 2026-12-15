/**
 * Pure task rules: what a completion, snooze or cadence change does to a
 * task, with no database access. Safe to import from client components;
 * src/lib/mutations.ts applies them to the database and re-exports them.
 */
import type { SeasonalOverride, Task, TaskCategory, TaskPriority } from "./types";

export type NewTask = Omit<Partial<Task>, "id" | "created_at"> &
  Pick<Task, "kind" | "name" | "category">;

/** The fields a completion changes. Projects drop off the list; recurring
 *  tasks restart their interval and lose any snooze. */
export function completionPatch(
  task: Pick<Task, "kind">,
  completedAt: string
): Partial<Task> {
  return task.kind === "project"
    ? { status: "done", last_completed_at: completedAt }
    : { last_completed_at: completedAt, snooze_until: null };
}

/** The subset of a task that a completion overwrites — enough to undo it. */
export function completionUndoState(
  task: Pick<Task, "last_completed_at" | "snooze_until" | "status">
): Partial<Task> {
  return {
    last_completed_at: task.last_completed_at,
    snooze_until: task.snooze_until,
    status: task.status,
  };
}

/** PRD §6: snoozing suppresses a task from Today without touching interval math. */
export function snoozeUntil(days: number, from: Date = new Date()): string {
  const until = new Date(from);
  until.setDate(until.getDate() + days);
  return until.toISOString();
}

/** Quick-add for the project backlog (PRD §7.2): name is the only real input. */
export function projectDefaults(input: {
  name: string;
  est_minutes?: number | null;
  category?: TaskCategory;
  priority?: TaskPriority;
  location?: string | null;
  materials?: string | null;
  notes?: string | null;
}): NewTask {
  return {
    kind: "project",
    name: input.name,
    category: input.category ?? "admin",
    priority: input.priority ?? "soon",
    est_minutes: input.est_minutes ?? null,
    location: input.location ?? null,
    materials: input.materials ?? null,
    notes: input.notes ?? null,
    steps: [],
  };
}

export interface CadencePatch {
  base_interval_days?: number | null;
  seasonal_overrides?: SeasonalOverride[] | null;
  active_months?: number[] | null;
}

/** Rejects the shapes the DB check constraint would reject anyway, but with a
 *  message a model can act on instead of a Postgres error string. */
export function validateCadence(
  task: Pick<Task, "kind">,
  patch: CadencePatch
): string | null {
  if (task.kind !== "recurring") return "Only recurring tasks have a cadence.";
  if ("base_interval_days" in patch && patch.base_interval_days == null) {
    return "A recurring task needs a base_interval_days.";
  }
  if (patch.base_interval_days != null && patch.base_interval_days < 1) {
    return "base_interval_days must be at least 1.";
  }
  for (const o of patch.seasonal_overrides ?? []) {
    if (!o.months?.length) return "Each seasonal override needs at least one month.";
    if (o.months.some((m) => m < 1 || m > 12)) {
      return "Override months must be 1–12.";
    }
    if (!(o.interval_days >= 1)) return "Override interval_days must be at least 1.";
  }
  if (patch.active_months?.some((m) => m < 1 || m > 12)) {
    return "active_months must be 1–12.";
  }
  return null;
}
