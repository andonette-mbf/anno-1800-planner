import { centralHub, destination } from "./distribution";
import { projectedCargo, surplusTrades } from "./surplus";
import { plannedSeeds } from "./seeds";
import { GOODS, POP } from "./data";
import { GAME_CONTENT, type Game } from "./games";
import { constructionSteps, QUARTERS, siloRoom, type LedgerRow, type BuildStep } from "./ledger";
import { labourPool, islandWorkforce, poolWorkforce, buildingWorkforce } from "./workforce";
import { empirePop } from "./lifestyle";
import { placedSwaps } from "./items";
import { depositRoom } from "./fertility";
import { madeFor, settledLedgers, skipped, type Slice } from "./settlement";
import { exportGoals, islandPaused, growthCeiling, growthTier } from "./islandSetup";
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

type Plan = {
  rows: LedgerRow[];
  steps: BuildStep[];
  staff: { tier: string; need: number; have: number; target: number }[];
  warnings: string[];
};
const cache = new WeakMap<object, Map<string, Plan>>();

export function productionPlan(d: Slice, game: Game, name: string): Plan | undefined {
  let plans = cache.get(d);
  if (!plans) cache.set(d, plans = new Map());
  if (plans.has(name)) return plans.get(name);
  if (!exportGoals(d.islandSetups?.[name]?.purpose).length || game !== "anno1800") return;
  const plan = priceProduction(d,game,name,pooledConstruction(d,game)?.get(name));
  if (plan) plans.set(name,plan);
  return plan;
}

function priceProduction(d: Slice, game: Game, name: string, orders?: Rates, inputs?: Rates): Plan | undefined {
  const setup = d.islandSetups?.[name];
  const outputs = exportGoals(setup?.purpose);
  if (!outputs.length || game !== "anno1800") return;
  const region = d.islandRegions[name];
  const localGoods = localOutputs(region);
  if (outputs.some(o => !localGoods.includes(o.good))) return;
  const products = new Set(outputs.map(o => o.good));
  const num = GAME_CONTENT[game].regionNum[region];
  const limit = needLimit(setup.purpose?.through);
  const cap = growthTier(setup, growthLines[region] || []) ?? (setup.role === "workforce" && growthLines[region] === home ? "workers" : undefined);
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
    inputs?.clear();
    steps = constructionSteps(demand, game, num,
      [...(d.islandTrade?.[name] || []), ...madeFor(d, name), ...skipped(d, name)],
      siloRoom(items, game, region, empire), placedSwaps(game, d.islandItems?.[name]), undefined,
      depositRoom(game, d.islandItems?.[name], items), setup.importOnly, plannedSeeds(d,name), orders, inputs);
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
      const target = Math.min(local, growthCeiling(setup, tier), blocked ? 0 : limit?.tier === tier ? limit.next - 1 : Infinity);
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
  return result;
}

type Rates = Map<string,number>;
type Orders = Map<string,Rates>;
const orderCache = new WeakMap<Slice,Orders>();

// Use the construction forecast (full staffing) without crediting hypothetical
// ships or buildings to the live ledger. Price the whole save in one pass so
// the same furnace cannot supply two islands with its entire surplus.
export function pooledConstruction(d: Slice, game: Game): Orders | undefined {
  if (game !== "anno1800") return;
  const hub = centralHub(d);
  if (!hub) return;
  const orderCached = orderCache.get(d);
  if (orderCached) return orderCached;
  const live = settledLedgers(d,game,true);
  const flows = [...(d.islandLinks ?? []), ...(d.ships ?? []).flatMap(s =>
    s.from && s.to ? (s.cargo ?? []).map(good => ({good,from:s.from!,to:s.to!})) : [])];
  const empire = empirePop(d.islandPop);
  const goals = new Map(d.islands.map(n => [n,exportGoals(d.islandSetups[n]?.purpose)]));
  let orders: Orders = new Map();
  // Removing a proposed factory also removes its demand for ingredients.
  // Reprice from the original ledgers until the downstream chains settle.
  for (let pass = 0; pass < 12; pass++) {
    const demand: Record<string,LedgerRow[]> = {};
    for (const n of d.islands) {
      const used: Rates = new Map();
      const plan = goals.get(n)!.length ? priceProduction(d,game,n,orders.get(n),used) : undefined;
      if (!plan) {
        const region = d.islandRegions[n] || "";
        const items = d.islandChecks?.[n] ?? [];
        constructionSteps(live[n],game,GAME_CONTENT[game].regionNum[region] || 0,
          [...(d.islandTrade?.[n] ?? []), ...skipped(d,n), ...madeFor(d,n)],
          siloRoom(items,game,region,empire),placedSwaps(game,d.islandItems?.[n]),undefined,
          depositRoom(game,d.islandItems?.[n],items),d.islandSetups[n]?.importOnly,plannedSeeds(d,n),
          orders.get(n),used);
      }
      const rows = new Map((plan?.rows ?? live[n]).map(r => [r.name,r]));
      for (const [good,amount] of used) {
        const r = rows.get(good) ?? {name:good,produced:0,used:0,net:0};
        rows.set(good,{...r,used:r.used+amount,net:r.net-amount});
      }
      // A local export goal must be produced locally, even if another
      // island can make the same good.
      demand[n] = [...rows.values()].filter(r => !goals.get(n)!.some(g => g.good === r.name && r.net < 0));
    }
    const proposals = projectedCargo(d,demand,surplusTrades(d,demand,flows));
    const next: Orders = new Map();
    for (const {good,from,to,tpm} of proposals) {
      const port = destination(d,good);
      if (!port || (from !== port && to !== port)) continue;
      const gap = -(demand[to].find(r => r.name === good)?.net ?? 0);
      if (gap <= 1e-9) continue;
      const rates = next.get(to) ?? new Map<string,number>();
      rates.set(good,Math.min(gap,(rates.get(good) ?? 0)+tpm));
      next.set(to,rates);
    }
    if (next.size === orders.size && [...next].every(([n,rates]) =>
      orders.get(n)?.size === rates.size && [...rates].every(([g,v]) => orders.get(n)?.get(g) === v))) break;
    orders = next;
  }
  orderCache.set(d,orders);
  return orders;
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
