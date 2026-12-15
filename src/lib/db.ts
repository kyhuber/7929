/**
 * The database: one SQLite file on the machine running the app.
 *
 * Uses Node's built-in `node:sqlite`, so there is no database server to run
 * and no native module to compile. The web app (through server actions) and
 * the MCP server both open the same file; WAL mode lets them do so at once.
 *
 * Location: $DATABASE_PATH if set, else data/7929.db in the project root.
 * Back that one file up and you have backed up everything
 * (see scripts/backup.ts).
 *
 * Server-side only. Never import this from a client component.
 */
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { projectRoot } from "./paths";

export type Db = DatabaseSync;

/**
 * The schema mirrors the old Postgres one (supabase/migrations/0001_init.sql
 * in git history). Enums become CHECK constraints; arrays and JSON become
 * JSON text; timestamps are ISO-8601 UTC strings, which sort correctly as text.
 */
const SCHEMA = `
create table if not exists tasks (
  id                 text primary key,
  kind               text not null check (kind in ('recurring', 'project')),
  name               text not null,
  category           text not null check (category in
                       ('kitchen','bathroom','bedroom','living','laundry','exterior','systems','admin')),
  steps              text not null default '[]',
  base_interval_days integer,
  seasonal_overrides text,
  active_months      text,
  est_minutes        integer,
  last_completed_at  text,
  snooze_until       text,
  priority           text check (priority in ('next', 'soon', 'someday')),
  status             text not null default 'active'
                       check (status in ('active', 'done', 'archived')),
  location           text,
  materials          text,
  notes              text,
  created_at         text not null,

  constraint recurring_has_interval
    check (kind <> 'recurring' or base_interval_days is not null)
);

create table if not exists completions (
  id           text primary key,
  task_id      text not null references tasks (id) on delete cascade,
  completed_at text not null,
  notes        text
);

create index if not exists completions_task_recent_idx
  on completions (task_id, completed_at desc);
create index if not exists tasks_status_idx on tasks (status);
`;

export function databasePath(): string {
  const fromEnv = process.env.DATABASE_PATH?.trim();
  return fromEnv ? resolve(fromEnv) : join(projectRoot(), "data", "7929.db");
}

/** Open a database file (creating it and its folder if needed) and make sure
 *  the schema exists. Exported for tests and scripts; the app uses getDb(). */
export function openDb(path: string = databasePath()): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("pragma journal_mode = wal;");
  db.exec("pragma foreign_keys = on;");
  db.exec("pragma busy_timeout = 5000;");
  db.exec(SCHEMA);
  return db;
}

// One connection per process. Stored on globalThis so Next's dev-mode hot
// reload doesn't open a new connection on every edit.
const g = globalThis as { __db7929?: Db };

export function getDb(): Db {
  g.__db7929 ??= openDb();
  return g.__db7929;
}

/** Run fn inside a transaction: all of its writes land, or none do. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec("begin immediate");
  try {
    const result = fn();
    db.exec("commit");
    return result;
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}
