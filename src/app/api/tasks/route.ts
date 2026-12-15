import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { fetchTasks } from "@/lib/mutations";

/**
 * The task list as a plain GET, rather than a server action, so the service
 * worker can cache it (public/sw.js): if the Mac is unreachable, the phone
 * still shows the last-loaded list, read-only (PRD §11.3).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await fetchTasks(getDb()));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    );
  }
}
