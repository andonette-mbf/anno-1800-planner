// Build 177 — who staffs the buildings. Asked for: "say I need to build a farm
// and that farm needs 10 farmers — it should up my pop need". The legacy data
// has no workforce column, so `workforce-1800.json` is cut from the wiki's
// building infoboxes by scripts/extract-workforce.mjs (`npm run
// extract:workforce`; rows are [building, region, tier, workers, revision]).
//
// Deliberately small: a per-island "needed / living here" count per tier and
// a note on a build chip that would push a tier over. It never moves the
// "reach N Farmers" milestone (that is the game's unlock number) and writes
// no tasks. Not modelled: items that change workforce, the Tractor Barn's
// −50%, and commuter piers — an island with a running pier shares its
// workforce with others, so a shortfall there is reported as a note, not ⚠.
// One resident is one worker. A building with no row takes no part.
import pack from "./workforce-1800.json";
import { POP } from "./data";
import type { Game } from "./games";
import type { CheckItem } from "./store";

type Row = [string, string, string, number, number];
const ROWS = (pack as unknown as { rows: Row[] }).rows;
const BY = new Map<string, Row[]>();
for (const r of ROWS) {
  const k = r[0].toLowerCase();
  BY.set(k, [...(BY.get(k) || []), r]);
}
// Cape Trelawney builds from the Old World's list.
const alias = (region: string) => (region === "ct" ? "ow" : region);

/** Who one of this building employs on an island in `region` (a region key,
 *  "" = untagged), or null when the pack has no figure. An untagged island
 *  gets the Old World row, else the building's only row. */
export function buildingWorkforce(building: string, region: string, game: Game): { tier: string; n: number } | null {
  if (game !== "anno1800") return null;
  const rows = BY.get(building.trim().toLowerCase().replace(/\s*\(silo\)$/, ""));
  if (!rows) return null;
  const r = rows.find(x => x[1] === alias(region)) ||
    (region ? null : rows.find(x => x[1] === "ow") || rows[0]);
  return r ? { tier: r[2], n: r[3] } : null;
}

/** Build 180: how fully each tier's buildings are staffed on this island —
 *  tier → 0–1, only for tiers that are SHORT. The game slows every building
 *  of a tier that lacks workers, so the ledger does too. Left alone (no
 *  entry) when: nobody of that tier is recorded here — a production island
 *  whose residents you never typed is not "0% staffed" — or a Commuter Pier
 *  runs here, since workforce is then shared with other islands. */
export function staffing(
  items: CheckItem[], pop: Record<string, number>, region: string, game: Game, pooled: boolean
): Record<string, number> {
  const out: Record<string, number> = {};
  if (pooled) return out;
  for (const w of islandWorkforce(items, pop, region, game))
    if (w.have > 0 && w.need > w.have) out[w.tier] = w.have / w.need;
  return out;
}

export interface WorkRow { tier: string; lbl: string; need: number; have: number }

/** Per tier: workers the island's RUNNING buildings need, beside who lives
 *  there. Only tiers that are needed; empty when nothing is staffed. */
export function islandWorkforce(
  items: CheckItem[], pop: Record<string, number>, region: string, game: Game
): WorkRow[] {
  const need: Record<string, number> = {};
  for (const c of items) {
    if (!c.done || c.off) continue;
    const w = buildingWorkforce(c.t, region, game);
    if (w) need[w.tier] = (need[w.tier] || 0) + w.n * (c.n || 1);
  }
  return Object.keys(POP)
    .filter(t => need[t] > 0)
    .map(t => ({ tier: t, lbl: POP[t].lbl, need: need[t], have: pop[t] || 0 }));
}
