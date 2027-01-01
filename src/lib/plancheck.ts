import { newFarmSeeds } from "./seeds";
// Plan check (M4): compare an island's inventory against a linked calculator
// plan. The plan side is the calculator's whole-building counts for the
// plan's full chain (buildingRows with rounding forced on — you can't build
// half a farm); the island side is the ticked items the ledger recognises.
// Counts are merged by produced-good display name on both sides, same as the
// ledger, so region variants ("Cattle Farm (New World)") and alternative
// producers (Coal Mine vs Charcoal Kiln) land in one row. "Overproduction"
// here means built beyond — or outside — the plan.
//
// M10 phase 3: both sides resolve through the plan's own game. A 117 plan also
// carries the region it is built in, because that picks the producer — and so
// the ledger entry to seed ("Tannery" in Latium, "Tannery (Albion)" in Albion).
import { datasetFor } from "./dataset";
import { CalcState, DEFAULT_STATE, buildingName, buildingRows, displaySort } from "./engine";
import { islandLedger, itemGood, itemNameForGood } from "./ledger";
import type { CheckItem } from "./store";

export interface PlanCheckRow {
  good: string; // produced good display name (row key)
  building: string; // building label, from the plan's side (coal source aware)
  built: number;
  planned: number;
  item: string;
  remaining: number;
}

export interface PlanCheckResult {
  rows: PlanCheckRow[]; // every planned building, calculator display order
  short: { building: string; count: number }[]; // built < planned
  extra: { building: string; count: number }[]; // built > planned, or not in the plan at all
}

/** The plan's buildings that the island doesn't list yet, in calculator
 *  display order — the seed for "add the plan as gaps" (M7b). Names come from
 *  the ledger's own entries so the seeded lines feed the ledger and match the
 *  plan check; coal keeps the plan's chosen source (Coal Mine / Charcoal
 *  Kiln), which the ledger knows as an alternative producer. */
export function planSeed(planSt: CalcState, items: CheckItem[], check = planCheck(planSt, items)) {
  const have = new Set(items.map(c => c.t.trim().toLowerCase()));
  const missing = new Map<string, number>();
  for (const { item, remaining } of check.rows) {
    if (!remaining || have.has(item.toLowerCase())) continue;
    missing.set(item, (missing.get(item) || 0) + remaining);
  }
  return Array.from(missing, ([t, n]) => ({ t, n }));
}

export function planCheck(
  planSt: CalcState,
  items: CheckItem[],
  settled?: ReturnType<typeof islandLedger>,
  tu?: string[]
): PlanCheckResult {
  // Old snapshots may predate newer CalcState fields; rounding is forced on.
  const st: CalcState = { ...DEFAULT_STATE, ...planSt, round: true };
  const D = datasetFor(st);
  const { rows: brows } = buildingRows(st);
  const ordered = brows.slice().sort((a, b) => displaySort(st, a.id, b.id));
  const rows: PlanCheckRow[] = [];
  const byGood = new Map<string, PlanCheckRow>();
  const demand = new Map<string, number>();
  for (const r of ordered) {
    if (r.gathered) continue;
    const good = D.goods[r.id].name;
    demand.set(good, (demand.get(good) || 0) + r.dem);
    const cur = byGood.get(good);
    if (cur) cur.planned += r.cnt;
    else {
      const building = buildingName(st, r.id);
      const item = D.game === "anno1800" && r.id === "coal" ? building :
        itemNameForGood(r.id, D.game, D.itemRegion(st)) || building;
      const row = { good, building, item, built: 0, planned: r.cnt, remaining: 0 };
      byGood.set(good, row);
      rows.push(row);
    }
  }
  // Off-plan buildings, labelled with the item text as the user typed it.
  const offPlan = new Map<string, { building: string; count: number }>();
  for (const c of items) {
    if (!c.done) continue;
    const gid = itemGood(c.t, D.game);
    if (!gid || !D.goods[gid]) continue;
    const good = D.goods[gid].name;
    const n = Math.max(1, c.n || 1);
    const row = byGood.get(good);
    if (row) row.built += n;
    else {
      const e = offPlan.get(good);
      if (e) e.count += n;
      else offPlan.set(good, { building: c.t.trim(), count: n });
    }
  }
  // Keep the snapshot count for comparison. Credit actual running output
  // (including alternate producers), including Trade Union seeds on future farms.
  // Settled production already includes imports. Reserve outgoing cargo
  // once, without subtracting local demand already represented by the plan.
  const output = new Map((settled ?? islandLedger(items, D.game, 0, undefined, undefined, undefined, undefined, { tu })).map(r => [
    r.name, r.produced - (r.dockOut || 0) - (r.exp ?? []).reduce((sum, leg) => sum + leg.tpm, 0),
  ]));
  const seeds = D.game === "anno1800" ? newFarmSeeds(items, tu) : undefined;
  for (const r of rows) {
    const seed = seeds?.get(r.item.toLowerCase());
    const productivity = seed && { specialist: seed.name, percent: seed.percent, covered: 1 };
    const rate = islandLedger([{ t: r.item, done: true, productivity }], D.game)
      .find(x => x.name === r.good)?.produced;
    r.remaining = rate ? Math.max(0, Math.ceil(((demand.get(r.good) || 0) -
      (output.get(r.good) || 0)) / rate - 1e-9)) : Math.max(0, r.planned - r.built);
  }
  return {
    rows,
    short: rows
      .filter((r) => r.remaining > 0)
      .map((r) => ({ building: r.item, count: r.remaining })),
    extra: [
      ...rows
        .filter((r) => r.built > r.planned)
        .map((r) => ({ building: r.building, count: r.built - r.planned })),
      ...offPlan.values(),
    ],
  };
}
