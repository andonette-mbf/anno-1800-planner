import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { mirrorQuietly, prismaBackend } from "@/lib/stateDb";
import { putState } from "@/lib/stateHistory";

export async function GET(req: NextRequest) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const row = await db.companionState.findUnique({ where: { id: 1 } });
  return NextResponse.json(
    row ? { data: row.data, updatedAt: row.updatedAt.getTime() } : { data: null, updatedAt: 0 }
  );
}

// The rules (refuse a write based on an older copy; keep the outgoing copy)
// are stateHistory.ts's putState — build 196.
export async function PUT(req: NextRequest) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  let body: { data?: unknown; base?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  const r = await putState(prismaBackend(db), body || {});
  // M14 stage 1: the saves and islands tables follow every accepted write.
  if (r.status === 200) await mirrorQuietly(db, body.data);
  return NextResponse.json(r.json, { status: r.status });
}
