import { labourPool, localWorkforce, poolWorkforce } from "./workforce";
import { DATASETS, DEFAULT_BAND, datasetFor } from "./dataset";
import { growthSources, trackerPlan } from "./rome";
import type { Game } from "./games";
import { estimatePop, suppliedShare } from "./headcount";
import { QUARTERS } from "./ledger";
import { growthLines } from "./productionPlan";
import { settledLedgers } from "./settlement";
import type { CompanionData } from "./store";

// Only ordinary residences advance along the regional ladder. Special
// residences (e.g. scholars) and other games retain direct additions.
export function upgradeSource(d: CompanionData, game: Game, island: string, tier: string) {
  if (game !== "anno1800") return;
  const line = growthLines[d.islandRegions?.[island] || "ow"];
  const from = line?.[line.indexOf(tier) - 1];
  if (!from) return;
  const setup = d.islandSetups[island];
  const residents = d.islandPop[island]?.[from] || 0;
  const capacity = DATASETS[game].pop[from].housed!;
  const quarters = (setup?.quarters?.[from] || 0) * (QUARTERS[game]?.[from]?.cap || 0);
  const known = setup?.houses?.[from];
  // A mixed headcount cannot tell us how many ordinary homes there are.
  const inferred = !known && !quarters && residents > 0;
  const available = known ?? (inferred ? Math.ceil(residents / capacity) : 0);
  return { tier: from, label: DATASETS[game].pop[from].lbl, available, inferred, residents, capacity, quarters };
}

export function houseAddition(d: CompanionData, game: Game, island: string, tier: string,
  added: number, starting?: number, override?: number) {
  if (!Number.isSafeInteger(added) || added <= 0 || added > 1000000) return;
  const source = upgradeSource(d, game, island, tier);
  let state = d;
  if (source) {
    if (added > source.available) return;
    const { tier: from, available, capacity, quarters, residents } = source;
    const setup = d.islandSetups[island];
    // Estimate at the recorded occupancy, weighted by housing capacity so
    // converting every ordinary home still leaves the Hacienda population.
    const remaining = Math.round(residents * ((available - added) * capacity + quarters) /
      (available * capacity + quarters));
    const houses = { ...setup?.houses };
    const pop = { ...d.islandPop[island] };
    const estimatedPop = { ...setup?.estimatedPop };
    if (available === added) delete houses[from];
    else houses[from] = available - added;
    if (remaining) pop[from] = estimatedPop[from] = remaining;
    else { delete pop[from]; delete estimatedPop[from]; }
    state = { ...d, islandPop: { ...d.islandPop, [island]: pop },
      islandSetups: { ...d.islandSetups, [island]: { ...setup, houses, estimatedPop } } };
  }
  // Price the destination after releasing the previous tier's goods and labour.
  // The first absolute total may follow a population milestone. Those
  // residents already live in these houses, so don't count them twice.
  const existing = state.islandPop[island]?.[tier] || 0;
  const firstTotal = source && starting === 0 && existing && !state.islandSetups[island]?.quarters?.[tier];
  const pricing = firstTotal ? { ...state, islandPop: { ...state.islandPop,
    [island]: { ...state.islandPop[island], [tier]: 0 } } } : state;
  const result = priceAddition(pricing, game, island, tier, added, starting, override);
  if (!result) return;
  // Unrecorded services can leave a newly unlocked tier with no estimate.
  // In that case keep the occupants of the converted homes as a starting point.
  const carried = source && !result.increase && override === undefined
    ? source.residents - (state.islandPop[island][source.tier] || 0) : 0;
  // Earlier upgrades may have been priced before a need opened. Let
  // automatically estimated homes fill up too, preserving measured counts
  // and mixed Hacienda totals. An upgrade must never subtract residents.
  const setup = state.islandSetups[island];
  const refresh = source && override === undefined && !setup?.quarters?.[tier] &&
    setup?.houses?.[tier] === result.previous && setup?.estimatedPop?.[tier] === existing;
  const projected = Math.max(result.residents + carried,
    refresh ? Math.round(result.total * result.perHouse) : 0);
  const residents = firstTotal ? Math.max(existing, projected) : projected;
  return { ...result, state, carried, residents, increase: residents - existing,
    perHouse: carried ? carried / added : result.perHouse };
}

// Price only the new homes. A partly occupied existing neighbourhood may
// have a measured headcount, so don't replace that with an average.
function priceAddition(d: CompanionData, game: Game, island: string, tier: string,
  added: number, starting?: number, override?: number) {
  const t = datasetFor({game,rome:trackerPlan(d.popCfg?.romePacks)}).pop[tier];
  const setup = d.islandSetups[island];
  if (!t ||
    (override !== undefined && (!Number.isFinite(override) || override <= 0 || override > 10000))) return;
  const now = d.islandPop[island]?.[tier] || 0;
  const known = setup?.houses?.[tier];
  const built = (d.islandChecks[island] || []).filter(c => c.done && !c.off).map(c => c.t);
  const have = new Set(built.map(b => b.trim().toLowerCase()));
  const band = d.popCfg?.band ?? DEFAULT_BAND;
  const sources = game === "anno117" ? growthSources(tier,d.popCfg?.romePacks??0).filter(s => s.pop && s.cat <= band) : [];
  const capacity = t.housed || sources.reduce((sum,s) => sum+s.pop, 0);
  const average = (state: CompanionData) => {
    const rows = (settledLedgers(state, game)[island] || []).filter(r => r.consumers?.some(c => c.tier === tier));
    if (game === "anno117") {
      const missing: string[] = [];
      let perHouse = 0;
      for (const s of sources) {
        const share = s.kind === "good" ? suppliedShare(rows.find(r => r.name === s.lbl))
          : Number(have.has(s.lbl.toLowerCase()));
        perHouse += share * s.pop;
        if (share < 1) missing.push(s.lbl);
      }
      return { perHouse, missing, assumed: [] as string[] };
    }
    const e = estimatePop(game,tier,1,rows,built,upgradeSource(state,game,island,tier)?.tier);
    return { perHouse: e?.target || 0, missing: e?.short.map(s=>s.name) || [], assumed: e?.assumed || [] };
  };
  const base = average(d);
  const initial = override ?? (base.perHouse || capacity);
  const previous = starting ?? known ?? (now && initial ? Math.ceil(now / initial) : 0);
  if (!Number.isSafeInteger(previous) || previous < 0 || (now && !previous && !setup?.quarters?.[tier]) ||
      !Number.isSafeInteger(previous + added)) return;
  const total = previous + added;
  const houses = { ...setup?.houses, [tier]:total };
  // Include consumption by the new houses before calculating their share.
  // Start from today's occupancy to avoid counting later unlocks as supplied
  // before they're reachable. Bound the passes for staffing feedback loops.
  let increase = Math.round(added * (override ?? base.perHouse));
  let result = base;
  if (override === undefined) {
    const seen = new Set<number>();
    for (let i=0; i<12; i++) {
      seen.add(increase);
      result = average({ ...d, islandSetups:{ ...d.islandSetups,[island]:{ ...setup,houses } },
        islandPop:{ ...d.islandPop,[island]:{ ...d.islandPop[island],[tier]:now + Math.max(1,increase) } } });
      const next = Math.round(added * result.perHouse);
      if (seen.has(next)) {
        increase = Math.min(increase,next);
        break;
      }
      increase = next;
    }
  }
  if (!Number.isSafeInteger(now + increase)) return;
  return { previous, total, increase, residents:now + increase, inferred: !known && !!now && starting === undefined,
    perHouse:override ?? result.perHouse, assumed:result.assumed, missing:result.missing };
}

// Preview an ordinary Worker upgrade without changing the island or its tasks.
// The shortage is already net of spare Workers across the commuter network.
export function workerHousingPlan(d: CompanionData, island: string, shortage: number, quantity = 0) {
  const plan = upgradeHousingPlan(d, island, "workers", shortage, quantity);
  return plan && { ...plan, farmerJobs: plan.sourceJobs };
}

export function upgradeHousingPlan(d: CompanionData, island: string, tier: "workers" | "artisans", shortage: number, quantity = 0) {
  const game = "anno1800";
  const source = upgradeSource(d, game, island, tier);
  if (!source || shortage <= 0) return;
  const pool = poolWorkforce(d, island, game);
  const rows = pool?.rows ?? localWorkforce(d, island, game);
  const sourceJobs = rows.find(row => row.tier === source.tier)?.need ?? 0;
  const available = pool?.have[source.tier] ?? labourPool(d, island, game)[source.tier] ?? source.residents;

  // Price a whole batch again if it crosses a population unlock. Where there
  // are too few existing houses, the balance must be built before upgrading.
  const preview = (n: number) => n <= source.available
    ? houseAddition(d, game, island, tier, n)
    : priceAddition(d, game, island, tier, n);
  const first = preview(1);
  if (!first?.increase) return;
  let upgrades = Math.ceil(shortage / first.increase);
  let batch = preview(upgrades);
  while (batch && batch.increase < shortage && batch.perHouse > 0) {
    upgrades = Math.max(upgrades + 1, Math.ceil(shortage / batch.perHouse));
    batch = preview(upgrades);
  }
  if (!batch || batch.increase < shortage) return;
  while (upgrades > 1) {
    const smaller = preview(upgrades - 1);
    if (!smaller || smaller.increase < shortage) break;
    upgrades--;
    batch = smaller;
  }
  const selected = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 1000000 ? quantity : upgrades;
  const converted = Math.min(source.available, selected);
  const remaining = source.available
    ? Math.round(source.residents * (source.available - converted) / source.available) : 0;
  const lost = source.residents - remaining;
  const left = available - lost;
  const missing = Math.max(0, sourceJobs - left);
  const newFarm = source.tier === "farmers" && missing && houseAddition(d, game, island, "farmers", 1);
  return { upgrades, gain: batch.increase, perHouse: batch.perHouse, lost, left, sourceJobs, missing,
    inferred: source.inferred, before: selected - converted,
    replacements: newFarm && newFarm.increase > 0 ? Math.ceil(missing / newFarm.increase) : 0 };
}
