import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { skeletonBackend } from "@/lib/stateDb";
import { compareSkeleton, mirrorSkeleton } from "@/lib/skeleton";

// M14 stage 1: GET compares the saves/islands tables with the synced blob;
// POST copies the blob across (the one-off for data that predates the tables —
// after that every save does it) and then compares.
async function run(req: NextRequest, copy: boolean) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "no database configured" }, { status: 503 });
  if (!isAuthed(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  try {
    const row = await db.companionState.findUnique({ where: { id: 1 } });
    const b = skeletonBackend(db);
    if (copy) await mirrorSkeleton(b, row?.data);
    return NextResponse.json(await compareSkeleton(b, row?.data));
  } catch (e) {
    console.error("skeleton check failed:", (e as Error).message);
    return NextResponse.json({ error: "tables unavailable" }, { status: 500 });
  }
}

export const GET = (req: NextRequest) => run(req, false);
export const POST = (req: NextRequest) => run(req, true);
