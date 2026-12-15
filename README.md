# 7929 — Home Maintenance PWA

Single-user PWA for recurring home maintenance and the project backlog at
7929 17th Ave SW. Interval-based due-ness, not calendar dates: every task has
a cadence, a last-completed date, and a computed overdue-ness. Nothing is
ever "missed" — only overdue by *N* days. Full spec in [7929-prd.md](7929-prd.md).

Stack: Next.js 15 (App Router) · TypeScript · Tailwind 4 · shadcn/ui · SQLite
(Node's built-in `node:sqlite`).

## Running it

It runs on a Mac at home, reached from the iPhone over Tailscale. There's no
hosting provider and no cloud database, and nothing pauses for inactivity.
**Step-by-step setup: [SELF-HOSTING.md](SELF-HOSTING.md).**

How the pieces fit:

- **Data** is one SQLite file, `data/7929.db` (git-ignored), created on
  first run. Set `DATABASE_PATH` in `.env.local` to keep it elsewhere.
  `npm run backup` copies it to a dated file; the Mac does this nightly.
- **No sign-in.** The server listens on 127.0.0.1 only, and `tailscale serve`
  publishes it to your own Tailscale devices over HTTPS. Anyone who can reach
  it is you. Don't expose port 3000 to the internet.
- **Reads and writes** go through server actions (`src/app/actions.ts`) into
  `src/lib/mutations.ts`, which the MCP server shares. The task list is also a
  GET at `/api/tasks`, so the service worker can serve the last-loaded list
  offline.
- **Background running** is two launchd agents written by
  `scripts/mac/install.sh`: the app (restarted if it dies) and the nightly
  backup.

## Developing

```sh
npm install
npm run seed   # fills an empty database with the PRD §9 tasks
npm run dev
```

Moving from the old Supabase project? `npm run import-supabase` copies every
task and completion over; see step 4 of SELF-HOSTING.md.

## Commands

| Command | What |
|---|---|
| `npm run dev` | dev server |
| `npm run build` | production build |
| `npm test` | dueness logic unit tests |
| `npm run seed` | one-time seed from PRD §9 |
| `npm run import-supabase` | one-time copy of your data from the old Supabase project |
| `npm run backup` | copy the database to a dated backup file |
| `./scripts/mac/install.sh` | install / update / restart the app on the Mac |
| `./scripts/mac/uninstall.sh` | stop it and remove it from login (data kept) |
| `npm run mcp` | MCP server over stdio ([mcp/README.md](mcp/README.md)) |
| `npm run mcp:check` | verify the MCP server boots and lists its tools |
| `node scripts/icons.mjs` | regenerate PWA icons |

## MCP server

`mcp/` exposes the app as tools an AI assistant can call — "what's overdue that
I can do in 20 minutes?", "add a project to caulk the back door", "is the
bathroom-clean cadence set right?". It shares `src/lib/dueness.ts` and
`src/lib/mutations.ts` with the app so the two can't disagree. Setup and the
tool list are in [mcp/README.md](mcp/README.md).
