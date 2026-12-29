import { plannedSeeds } from "./seeds";
import { GOODS, POP } from "./data";
import { GAME_CONTENT, type Game } from "./games";
import { constructionSteps, QUARTERS, siloRoom, type LedgerRow, type BuildStep } from "./ledger";
import { labourPool, islandWorkforce, poolWorkforce, buildingWorkforce } from "./workforce";
import { empirePop } from "./lifestyle";
import { placedSwaps } from "./items";
import { depositRoom } from "./fertility";
import { madeFor, settledLedgers, skipped, type Slice } from "./settlement";
import { exportGoals, islandPaused } from "./islandSetup";
import { needLimit } from "./needLimit";
import unlocks from "./unlocks-1800.json";

export function localOutputs(region: string) {
  const id = GAME_CONTENT.anno1800.regionNum[region];
  return [...new Set(Object.values(GOODS).filter(g => g.region === id && g.rate > 0).map(g => g.name))].sort();
}

const home = ["farmers", "workers", "artisans", "engineers", "investors"];
export const growthLines: Record<string, string[]> = {
  ow: home, ct: home, nw: ["jornaleros", "obreros", "artista"],
  ar: ["explorers", "technicians"], en: ["shepherds", "elders"],
};

export function needOptions(region: string) {
  return (growthLines[region] || []).flatMap(tier => {
    const t = POP[tier];
    return Object.keys(t.n).flatMap(g => {
      const value = tier + "/" + g;
      const need = needLimit(value);
      return need ? [{ value, label: t.lbl + " · " + need.good, at: need.at }] : [];
    }).sort((a,b) => a.at - b.at);
  });
}

// Price a minimum *local* surplus for export. Already shipping the target
// counts towards it. Never add fictitious consumption to the live ledger.
function forExport(rows: LedgerRow[], good: string, tpm: number) {
  const row = rows.find(r => r.name === good);
  if (!row) return [...rows, { name: good, produced: 0, used: 0, net: -tpm }];
  const shipped = (row.exp || []).reduce((n, x) => n + x.tpm, row.dockOut || 0);
  const imported = (row.imp || []).reduce((n, x) => n + x.tpm, row.dockIn || 0);
  return rows.map(r => r === row ? { ...r, net: r.net - imported - Math.max(0, tpm - shipped) } : r);
}

type Plan = {
  rows: LedgerRow[];
  steps: BuildStep[];
  staff: { tier: string; need: number; have: number; target: number }[];
  warnings: string[];
};
const cache = new WeakMap<object, Map<string, Plan>>();

export function productionPlan(d: Slice, game: Game, name: string): Plan | undefined {
  const setup = d.islandSetups?.[name];
  const outputs = exportGoals(setup?.purpose);
  if (!outputs.length || game !== "anno1800") return;
  const region = d.islandRegions[name];
  let plans = cache.get(d);
  if (!plans) cache.set(d, plans = new Map());
  if (plans.has(name)) return plans.get(name);
  const localGoods = localOutputs(region);
  if (outputs.some(o => !localGoods.includes(o.good))) return;
  const products = new Set(outputs.map(o => o.good));
  const num = GAME_CONTENT[game].regionNum[region];
  const limit = needLimit(setup.purpose?.through);
  const cap = limit?.tier ?? setup.growth?.cap ?? (setup.role === "workforce" && growthLines[region] === home ? "workers" : undefined);
  const tiers = growthLines[region] || [];
  const items = d.islandChecks[name] || [];
  const current = d.islandPop[name] || {};
  const pop = { ...current };
  const pool = poolWorkforce(d, name, game);
  const available = pool?.have ?? labourPool(d, name, game);
  const existing = islandWorkforce(items, current, region, game);
  const empire = empirePop(d.islandPop);
  const warnings = new Set<string>();
  let rows: LedgerRow[] = [], steps: BuildStep[] = [], staff: Plan["staff"] = [];
  // Each pass prices the workforce's own goods, including the people needed
  // to make them. Only ever increase projected counts, never edit the save.
  for (let pass = 0; pass < 24; pass++) {
    // A recorded house count prices consumption at full occupancy. A larger
    // projected workforce must not be fed by the original few houses forever.
    const houses = { ...setup.houses };
    for (const [tier, count] of Object.entries(pop)) {
      const capacity = POP[tier]?.fh;
      if (!capacity || !houses[tier]) continue;
      const quarters = (setup.quarters?.[tier] || 0) * (QUARTERS[game]?.[tier]?.cap || 0);
      houses[tier] = Math.max(houses[tier], Math.ceil((count - quarters) / capacity));
    }
    const projected = {
      ...d, islandPop: { ...d.islandPop, [name]: { ...pop } },
      islandSetups: { ...d.islandSetups, [name]: { ...setup, houses } },
    };
    rows = settledLedgers(projected, game, true)[name] || [];
    for (const output of outputs) rows = forExport(rows, output.good, output.tpm);
    // Seed the first pass with existing jobs and the export chain alone.
    // Otherwise factories with no consumers yet run flat out, inflating
    // temporary input shortages and permanently raising the housing target.
    const demand = pass ? rows : rows.map(r => products.has(r.name) || r.net >= 0 ? r : { ...r, net: 0 });
    steps = constructionSteps(demand, game, num,
      [...(d.islandTrade?.[name] || []), ...madeFor(d, name), ...skipped(d, name)],
      siloRoom(items, game, region, empire), placedSwaps(game, d.islandItems?.[name]), undefined,
      depositRoom(game, d.islandItems?.[name], items), setup.importOnly, plannedSeeds(d,name));
    const added = steps.flatMap(s => s.building && !s.silo ? [{ t: s.building, n: s.count, done: true }] : []);
    warnings.clear();
    for (const output of outputs) if (rows.some(r => r.name === output.good && r.traded) ||
        [...(d.islandTrade?.[name] || []), ...skipped(d, name), ...madeFor(d, name)].includes(output.good))
      warnings.add(output.good + " is skipped or supplied elsewhere. Remove that setting to plan local production.");
    for (const c of added) {
      if (!buildingWorkforce(c.t, region, game)) warnings.add("Staffing unknown for " + c.t);
      const gate = unlocks.find(row => row[2] === c.t);
      if (gate && (empire[String(gate[0])] || 0) < Number(gate[1]))
        warnings.add(c.t + " unlocks at " + gate[1] + " " + POP[gate[0]]?.lbl + " across your empire.");
    }
    const jobs = islandWorkforce([...items, ...added], current, region, game);
    let changed = false;
    staff = jobs.map(({ tier, need, have }) => {
      const shared = pool?.rows.find(w => w.tier === tier);
      const own = existing.find(w => w.tier === tier)?.need || 0;
      const local = Math.max(0, need + (shared?.need ?? own) - own - ((available[tier] ?? have) - have));
      const blocked = setup.role === "industry" || (cap && tiers.includes(cap) && tiers.indexOf(tier) > tiers.indexOf(cap));
      const target = Math.min(local, blocked ? 0 : limit?.tier === tier ? limit.next - 1 : Infinity);
      if (local > Math.max(target, have))
        warnings.add(`Short ${local - Math.max(target, have)} ${POP[tier].lbl} at your limit. Import goods or share workforce.`);
      if (target > (pop[tier] || 0)) {
        pop[tier] = target;
        changed = true;
      }
      return { tier, need: local, have, target };
    });
    if (pass && !changed) break;
    if (pass === 23) warnings.add("Workforce estimate has not settled. Check the supply chains.");
  }
  if (staff.some(w => w.target > w.have) && (islandPaused(setup) || setup.hidePop))
    warnings.add("Growth tasks are paused or hidden. Check resident settings before relying on this plan.");
  const result = { rows, steps, staff, warnings: [...warnings] };
  plans.set(name, result);
  return result;
}
