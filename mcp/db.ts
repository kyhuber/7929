/**
 * Database handle for the MCP server: the same SQLite file the web app uses
 * (src/lib/db.ts), opened directly. The server runs over stdio on the Mac that
 * holds the file, so there are no credentials to manage.
 *
 * .env.local is loaded first so a DATABASE_PATH set there for the app applies
 * here too.
 */
import { config } from "dotenv";
import { join } from "node:path";
import { getDb as openShared, type Db } from "../src/lib/db";
import { projectRoot } from "./paths";

let loaded = false;

export function getDb(): Db {
  if (!loaded) {
    config({ path: join(projectRoot(), ".env.local"), quiet: true });
    loaded = true;
  }
  return openShared();
}
