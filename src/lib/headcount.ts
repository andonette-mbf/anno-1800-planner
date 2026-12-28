// Build 197 — how many people live here, more or less, from what the app
// already knows: the houses typed for a tier, and which of that tier's needs
// the island actually supplies.
//
// In Anno 1800 a house fills up need by need: a Farmer house holds 5 with a
// Market, 3 more with Fish, 2 more with Work Clothes (the wiki's "Influx"
// column — `influx-1800.json`, cut by scripts/extract-influx.mjs; every tier's
// basic needs add up to exactly the capacity the legacy data already had,
// pinned in tests/headcount.test.cjs). Lifestyle needs add residents ON TOP of
// that capacity. So: residents ≈ houses × Σ(influx of each need × how well it
// is supplied).
//
// What counts as supplied — none of it a guess about goods:
//  · a GOOD: the island's settled ledger row. Covered (or bought in) = all of
//    it; short = the share that is there; nothing made or shipped in = none.
//    A lifestyle good counts only if residents are eating it on that row (the
//    ledger already honours its unlock and the island's lifestyle setting).
//  · a SERVICE the island inventory offers (School, University…): ticked and
//    running = supplied, otherwise not — and it is named, so it can be ticked.
//  · a service the inventory has no line for (Market, Electricity, Canteen…):
//    ASSUMED supplied if it is a basic need, and named as an assumption;
//    lifestyle ones (the three Mails, the stores) are left out.
// Automatic housing uses the target. Current supply remains a diagnostic.
import { GAME_CONTENT, type Game } from "./games";
import type { LedgerRow } from "./ledger";
import influx1800 from "./influx-1800.json";

type Row = [tier: string, name: string, kind: "basic" | "lifestyle", n: number, good: string | null];
const PACKS: Partial<Record<Game, Row[]>> = {
  anno1800: (influx1800 as { rows: unknown[] }).rows as Row[],
};

// Only a good that adds residents to a consuming tier can cost a house
// occupants. Happiness goods never qualify, even when they are short.
export function addsResidents(row: LedgerRow) {
  return !!row.res && PACKS.anno1800!.some(([tier, name, , n, good]) =>
    good && n > 0 && name === row.name && (row.consumers
      ? row.consumers.some(c => c.tier === tier && c.tpm > 0)
      : row.cat === 0 || row.cat === 2));
}

export interface PopEstimate {
  /** Residents, rounded. */
  est: number;
  /** Projected occupancy once partially supplied needs are fully covered.
   * Kept separate from available workers and actual milestone checks. */
  target: number;
  repairs: string[];
  /** Residents per house the estimate rests on, and the tier's full capacity. */
  perHouse: number;
  full: number;
  /** Basic needs not fully supplied, with the share that is (0–1). */
  short: { name: string; share: number }[];
  /** Basic services taken on trust — the inventory has nowhere to record them. */
  assumed: string[];
  /** Residents per house that come from lifestyle needs (already in perHouse). */
  extra: number;
}

const EPS = 0.005;
const norm = (s: string) => s.trim().toLowerCase();

/** How well a ledger row covers what is asked of it, 0–1. */
export function suppliedShare(r: LedgerRow | undefined): number {
  if (!r) return 0;
  if (r.traded) return 1;
  if (r.net >= -EPS) return r.produced > EPS || r.used > EPS ? 1 : 0;
  if (!(r.used > 0)) return 0;
  return Math.max(0, Math.min(1, 1 + r.net / r.used));
}

/** `rows`: the island's settled ledger. `built`: its ticked, running inventory
 *  lines by name. Null when the game has no influx pack or the tier no rows. */
export function estimatePop(
  game: Game,
  tid: string,
  houses: number,
  rows: LedgerRow[],
  built: string[],
  inheritedTier?: string
): PopEstimate | null {
  const pack = PACKS[game]?.filter((r) => r[0] === tid);
  if (!pack?.length || !(houses > 0)) return null;
  // Upgraded houses start with the inherited basic needs. For Workers
  // these are Market, Fish and Work Clothes (5 + 3 + 2).
  const inherited = new Set(PACKS[game]?.filter(r => r[0] === inheritedTier && r[2] === "basic").map(r => r[1]));
  const byName = new Map(rows.map((r) => [norm(r.name), r]));
  const have = new Set(built.map(norm));
  const offered = new Set(GAME_CONTENT[game].services.map((s) => norm(s.t)));
  let per = 0;
  let recoverable = 0;
  const repairs: string[] = [];
  let full = 0;
  let extra = 0;
  const short: PopEstimate["short"] = [];
  const assumed: string[] = [];
  for (const [, name, kind, n, good] of pack) {
    const basic = kind === "basic";
    if (basic) full += n;
    let s: number;
    if (basic && inherited.has(name)) {
      s = 1;
    } else if (good) {
      const r = byName.get(norm(name));
      // Other tiers and factories can use the same good even when this
      // tier has it disabled or locked. Older rows lack a consumer breakdown.
      const active = r?.consumers ? r.consumers.some(c => c.tier === tid && c.tpm > 0)
        : basic || (r?.res ?? 0) > 0;
      s = active ? suppliedShare(r) : 0;
      if (s > 0 && s < 1 - 1e-9) {
        recoverable += n * (1 - s);
        repairs.push(name);
      }
    } else if (have.has(norm(name))) {
      s = 1;
    } else if (offered.has(norm(name))) {
      s = 0;
    } else if (basic) {
      s = 1;
      assumed.push(name);
    } else {
      s = 0;
    }
    per += n * s;
    if (!basic) extra += n * s;
    else if (s < 1 - 1e-9) short.push({ name, share: s });
  }
  return { est: Math.round(houses * per), target: Math.round(houses * (per + recoverable)), repairs, perHouse: per, full, short, assumed, extra };
}
