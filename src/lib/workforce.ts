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
// −50%. Commuting islands (build 215) are added up: see `poolWorkforce`.
// One resident is one worker. A building with no row takes no part.
import pack from "./workforce-1800.json";
import { POP } from "./data";
import type { Game } from "./games";
import { commutes } from "./islandSetup";
import type { CheckItem, CompanionData } from "./store";

type Row = [string, string, string, number, number];
// Empire of the Skies, NiHoel 61ab6df, factories 1418 and 1353.
const ROWS: Row[] = [...(pack as unknown as { rows: Row[] }).rows,
  ["Industrial Oil Press","nw","jornaleros",65,0],
  ["Helium Extractor","nw","obreros",120,0],
];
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

type WorkData = Pick<CompanionData, "islands" | "islandChecks" | "islandRegions" | "islandPop" | "workforceBonus">;

// Expansion supplies labour on each island, including tiers without homes.
// Keep this projection out of resident demand, housing and unlock thresholds.
export function labourPool(d: WorkData, island: string, game: Game) {
  const residents = d.islandPop?.[island] ?? {};
  const region = alias(d.islandRegions?.[island] ?? "");
  if (game !== "anno1800" || !d.workforceBonus || (region !== "ow" && region !== "nw")) return residents;
  const have = { ...residents };
  const tiers = region === "ow" ? ["farmers", "workers", "artisans", "engineers"] : ["jornaleros", "obreros", "artista"];
  for (const tier of tiers) have[tier] = (have[tier] ?? 0) + d.workforceBonus;
  return have;
}

export function localWorkforce(d: WorkData, island: string, game: Game) {
  return islandWorkforce(d.islandChecks?.[island] ?? [], labourPool(d, island, game), d.islandRegions?.[island] ?? "", game);
}

/** Build 180: how fully each tier's buildings are staffed on this island —
 *  tier → 0–1, only for tiers that are SHORT. The game slows every building
 *  of a tier that lacks workers, so the ledger does too. Left alone (no
 *  entry) when: nobody of that tier is recorded here — a production island
 *  whose residents you never typed is not "0% staffed". `pool` (build 215)
 *  is the island's commuting network added up: when given, the network's
 *  totals decide, so an island with no housing is staffed by its neighbours
 *  and one whose network is short runs slow like the rest of it. */
export function staffing(
  items: CheckItem[], pop: Record<string, number>, region: string, game: Game, pool?: WorkRow[] | null
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const w of pool || islandWorkforce(items, pop, region, game))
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

export interface WorkPool {
  /** Every island in the network, this one included, in list order. */
  members: string[];
  /** Per tier: workers all their running buildings need, beside everyone who
   *  lives on them. Only tiers some building needs. */
  rows: WorkRow[];
  /** Tier → everyone of that tier living anywhere in the network. */
  have: Record<string, number>;
}

/** Build 215: the commuting network `island` belongs to, added up — every
 *  island with the SAME region tag that runs a Commuter Pier (Old World, and
 *  Cape Trelawney as its own network) or a Commuter Station (New World).
 *  Null when the island does not commute or is the only one that does: one
 *  pier shares nothing. Untagged islands are never pooled. */
export function poolWorkforce(
  d: WorkData, island: string, game: Game
): WorkPool | null {
  const region = d.islandRegions?.[island] || "";
  if (!region || !commutes(d.islandChecks?.[island] || [])) return null;
  const members = (d.islands || []).filter(
    n => (d.islandRegions?.[n] || "") === region && commutes(d.islandChecks?.[n] || []));
  if (members.length < 2) return null;
  const need: Record<string, number> = {};
  const have: Record<string, number> = {};
  for (const n of members) {
    for (const w of islandWorkforce(d.islandChecks?.[n] || [], {}, region, game))
      need[w.tier] = (need[w.tier] || 0) + w.need;
    for (const [t, c] of Object.entries(labourPool(d, n, game))) if (c > 0) have[t] = (have[t] || 0) + c;
  }
  const rows = Object.keys(POP)
    .filter(t => need[t] > 0)
    .map(t => ({ tier: t, lbl: POP[t].lbl, need: need[t], have: have[t] || 0 }));
  return { members, rows, have };
}

// A workforce bonus is labour, not a settled tier. When choosing a site for
// another island's first production line, check the final factory before
// recommending any of its inputs. Existing production remains available.
export function missingProducerTier(d: WorkData, island: string, building: string) {
  const job = buildingWorkforce(building, d.islandRegions?.[island] ?? "", "anno1800");
  if (!job || d.islandPop?.[island]?.[job.tier] > 0) return;
  const pool = poolWorkforce(d, island, "anno1800");
  if (pool?.members.some(name => d.islandPop?.[name]?.[job.tier] > 0)) return;
  return POP[job.tier]?.lbl;
}

// Price one proposed build against current jobs. Other open tasks haven't
// hired anyone yet. An existing deficit is still owed after construction.
export function buildStaffing(
  d: WorkData,
  island: string, building: string, count: number, game: Game
) {
  const region = d.islandRegions?.[island] || "";
  const job = buildingWorkforce(building, region, game);
  if (!job) return null;
  const pool = poolWorkforce(d, island, game);
  const pop = pool?.have ?? labourPool(d, island, game);
  const rows = pool?.rows ?? islandWorkforce(d.islandChecks?.[island] || [], pop, region, game);
  const employed = rows.find(r => r.tier === job.tier)?.need ?? 0;
  const have = pop[job.tier] ?? 0;
  const jobs = job.n * count;
  return { tier: job.tier, label: POP[job.tier].lbl, jobs, employed, have, shared: !!pool,
    extra: Math.max(0, employed + jobs - have) };
}
