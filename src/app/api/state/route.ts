import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { InvalidSave } from "@/lib/taskStorage";
import { prismaBackend } from "@/lib/stateDb";
import { putState } from "@/lib/stateHistory";

export async function GET(req: NextRequest) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const row = await prismaBackend(db).row();
  return NextResponse.json(row ?? { data: null, updatedAt: 0 });
}

// The rules (refuse a write based on an older copy; keep the outgoing copy)
// are stateHistory.ts's putState — build 196.
export async function PUT(req: NextRequest) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  let body: { data?: unknown; base?: unknown; protocol?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  // Older tabs borrow the newest timestamp from shared storage. Their
  // payload can be stale even when that timestamp matches the server.
  if (body?.protocol !== "tab-base-v1")
    return NextResponse.json({ error: "Reload the planner before saving" }, { status: 428 });
  if (!Number.isSafeInteger(body?.base))
    return NextResponse.json({ error: "missing save version" }, { status: 400 });
  try {
    const r = await putState(prismaBackend(db), body || {});
    return NextResponse.json(r.json, { status: r.status });
  } catch (e) {
    if (e instanceof InvalidSave) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
