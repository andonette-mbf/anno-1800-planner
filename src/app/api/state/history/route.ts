import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { prismaBackend } from "@/lib/stateDb";
import { restoreVersion, setAside } from "@/lib/stateHistory";

// Save history (build 196): GET lists the kept versions (no contents);
// POST {data} sets a device's unsaved copy aside; POST {restore: id} makes a
// version the live copy and returns it.
export async function GET(req: NextRequest) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  try {
    return NextResponse.json({ versions: await prismaBackend(db).list() });
  } catch (e) {
    console.error("state history list failed:", (e as Error).message);
    return NextResponse.json({ error: "history unavailable" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  let body: { data?: unknown; restore?: unknown; base?: unknown; protocol?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  try {
    if (typeof body?.restore === "number" && (body.protocol !== "tab-base-v1" || !Number.isSafeInteger(body.base)))
      return NextResponse.json({ error: "Reload the planner before restoring" }, { status: 428 });
    const b = prismaBackend(db);
    const r =
      typeof body?.restore === "number"
        ? await restoreVersion(b, body.restore, body.base as number)
        : await setAside(b, body?.data);
    return NextResponse.json(r.json, { status: r.status });
  } catch (e) {
    console.error("state history write failed:", (e as Error).message);
    return NextResponse.json({ error: "history unavailable" }, { status: 500 });
  }
}
