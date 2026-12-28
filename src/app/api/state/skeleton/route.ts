import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { checkTables } from "@/lib/stateDb";

// Diagnostics only. Tasks are authoritative, so never rebuild them from
// the live document, even if an older browser sends the old repair POST.
export async function GET(req: NextRequest) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  try {
    return NextResponse.json(await checkTables(db));
  } catch (e) {
    console.error("skeleton check failed:", (e as Error).message);
    return NextResponse.json({ error: "tables unavailable" }, { status: 500 });
  }
}
