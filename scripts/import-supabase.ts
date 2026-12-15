/**
 * One-time move: copies every task and completion out of the old Supabase
 * project into the local SQLite database, keeping ids and timestamps.
 *
 *   npm run import-supabase
 *
 * Needs two values in .env.local (Supabase dashboard → Project Settings → API):
 *
 *   NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY=<service_role key>
 *
 * The service-role key is required because the tables only answer signed-in
 * users. Delete both lines from .env.local once the import is done.
 *
 * Refuses to run if the local database already has tasks, unless you pass
 * --replace (which wipes the local copy first).
 */
import { config } from "dotenv";
import { databasePath, getDb, transaction } from "../src/lib/db";

config({ path: ".env.local", quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const replace = process.argv.includes("--replace");

if (!url || !key) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local.\n" +
      "Copy both from the Supabase dashboard → Project Settings → API."
  );
  process.exit(1);
}

type Row = Record<string, unknown>;

/** Every row of a table, 1000 at a time (the REST API's page limit). */
async function fetchAll(table: string, orderBy: string): Promise<Row[]> {
  const rows: Row[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const res = await fetch(
      `${url}/rest/v1/${table}?select=*&order=${orderBy}.asc,id.asc&limit=${page}&offset=${offset}`,
      { headers: { apikey: key!, Authorization: `Bearer ${key}` } }
    );
    const body = await res.text();
    if (!res.ok) {
      const hint =
        res.status === 540 || /paused|restor/i.test(body)
          ? "\nThe project looks paused: restore it from the Supabase dashboard, wait for it to come up, then run this again."
          : "";
      throw new Error(`Reading ${table} failed (HTTP ${res.status}): ${body.slice(0, 300)}${hint}`);
    }
    const batch = JSON.parse(body) as Row[];
    rows.push(...batch);
    if (batch.length < page) return rows;
  }
}

/** Postgres timestamps ("2026-09-20 12:34:56.123456+00") → ISO-8601 UTC. */
const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
const json = (v: unknown) => (v == null ? null : JSON.stringify(v));

async function main() {
  const db = getDb();
  const { count } = db.prepare("select count(*) as count from tasks").get() as {
    count: number;
  };
  if (count > 0 && !replace) {
    console.error(
      `The local database already has ${count} tasks. Run with --replace to wipe it and import again:\n` +
        "  npm run import-supabase -- --replace"
    );
    process.exit(1);
  }

  console.log(`Reading from ${url} …`);
  const tasks = await fetchAll("tasks", "created_at");
  const completions = await fetchAll("completions", "completed_at");

  const insertTask = db.prepare(`
    insert into tasks (id, kind, name, category, steps, base_interval_days,
      seasonal_overrides, active_months, est_minutes, last_completed_at,
      snooze_until, priority, status, location, materials, notes, created_at)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertCompletion = db.prepare(
    "insert into completions (id, task_id, completed_at, notes) values (?, ?, ?, ?)"
  );

  transaction(db, () => {
    if (replace) {
      db.exec("delete from completions; delete from tasks;");
    }
    for (const t of tasks) {
      insertTask.run(
        String(t.id),
        String(t.kind),
        String(t.name),
        String(t.category),
        json(t.steps ?? []),
        (t.base_interval_days as number | null) ?? null,
        json(t.seasonal_overrides),
        json(t.active_months),
        (t.est_minutes as number | null) ?? null,
        iso(t.last_completed_at),
        iso(t.snooze_until),
        (t.priority as string | null) ?? null,
        String(t.status),
        (t.location as string | null) ?? null,
        (t.materials as string | null) ?? null,
        (t.notes as string | null) ?? null,
        iso(t.created_at)!
      );
    }
    for (const c of completions) {
      insertCompletion.run(
        String(c.id),
        String(c.task_id),
        iso(c.completed_at)!,
        (c.notes as string | null) ?? null
      );
    }
  });

  console.log(
    `Imported ${tasks.length} tasks and ${completions.length} completions into ${databasePath()}.\n` +
      "You can now delete NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local."
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
