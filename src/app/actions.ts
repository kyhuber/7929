"use server";
/**
 * The app's only door to the database. Client components call these like
 * ordinary async functions; Next runs them on the server (the Mac), where
 * the SQLite file lives.
 *
 * There is no sign-in: the app is reachable only over your private Tailscale
 * network (see SELF-HOSTING.md), so anyone who can reach it is you.
 */
import { getDb } from "@/lib/db";
import * as m from "@/lib/mutations";
import type { NewTask } from "@/lib/task-rules";
import type { Task } from "@/lib/types";

export async function fetchCompletions(taskId: string, limit = 10) {
  return m.fetchCompletions(getDb(), taskId, limit);
}

export async function completeTask(
  task: Pick<Task, "id" | "kind">,
  opts: { completedAt?: string; notes?: string | null } = {}
) {
  return m.completeTask(getDb(), { id: task.id, kind: task.kind }, opts);
}

export async function undoCompletion(
  taskId: string,
  completionId: string,
  previous: Partial<Task>
) {
  return m.undoCompletion(getDb(), taskId, completionId, previous);
}

export async function updateTask(id: string, patch: Partial<Task>) {
  return m.updateTask(getDb(), id, patch);
}

export async function createTask(input: NewTask) {
  return m.createTask(getDb(), input);
}
