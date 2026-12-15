/**
 * Copies the database to a dated backup file and prunes old ones.
 *
 *   npm run backup
 *
 * Runs nightly on the Mac (installed by scripts/mac/install.sh). Uses SQLite's
 * VACUUM INTO, which writes a consistent copy even while the app is running.
 *
 * Where backups go: $BACKUP_DIR if set (the installer points it at iCloud
 * Drive), else data/backups/ next to the database. Keeps the newest
 * $BACKUP_KEEP files (default 30).
 *
 * To restore: stop the app (scripts/mac/uninstall.sh, or just quit it), copy
 * a backup over data/7929.db, and start it again.
 */
import { config } from "dotenv";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { databasePath, getDb } from "../src/lib/db";

config({ path: ".env.local", quiet: true });

const dir = process.env.BACKUP_DIR?.trim()
  ? resolve(process.env.BACKUP_DIR.trim().replace(/^~(?=\/|$)/, process.env.HOME ?? "~"))
  : join(dirname(databasePath()), "backups");
const keep = Number(process.env.BACKUP_KEEP) || 30;

mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().slice(0, 10);
const file = join(dir, `7929-${stamp}.db`);
rmSync(file, { force: true }); // a second run the same day replaces that day's copy

getDb().prepare("vacuum into ?").run(file);
console.log(`Backed up to ${file}`);

const old = readdirSync(dir)
  .filter((f) => /^7929-\d{4}-\d{2}-\d{2}\.db$/.test(f))
  .sort()
  .reverse()
  .slice(keep);
for (const f of old) {
  rmSync(join(dir, f));
  console.log(`Removed old backup ${f}`);
}
