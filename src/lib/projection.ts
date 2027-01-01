import { datasetFor, DATASETS, DEFAULT_BAND } from "./dataset";
import { growthSources, trackerPlan } from "./rome";
import { GAME_CONTENT, type Game } from "./games";
import { islandPaused, growthCeiling, growthTier } from "./islandSetup";
import { QUARTERS } from "./ledger";
import { needLimit } from "./needLimit";
import { populationGoal, tierLine } from "./progression";
import type { CompanionData } from "./store";
import influx from "./influx-1800.json";
import unlocks from "./unlocks-1800.json";

export function forecastTiers(d: CompanionData, game: Game, island: string) {
  const region = GAME_CONTENT[game].regionNum[d.islandRegions[island]];
  const setup = d.islandSetups[island];
  const line = tierLine(d, island);
  const limit = needLimit(setup?.purpose?.through);
  const cap = growthTier(setup, line);
  return Object.entries(datasetFor({game,rome:trackerPlan(d.popCfg?.romePacks)}).pop).flatMap(([id, t]) => {
    if (t.region !== region) return [];
    if (game === "anno1800") {
      if (setup?.role === "industry") return [];
      if (cap && line.includes(cap) && (!line.includes(id) || line.indexOf(id) > line.indexOf(cap))) return [];
      if (setup?.role === "workforce" && region === 1 && !["farmers","workers"].includes(id)) return [];
    }
    return [{ id, label: t.lbl, max: Math.min(growthCeiling(setup, id), limit?.tier === id ? limit.next - 1 : Infinity) }];
  });
}

export function nextForecast(d: CompanionData, game: Game, island: string) {
  if (!GAME_CONTENT[game].populationGoals || islandPaused(d.islandSetups[island])) return;
  return populationGoal(d, island)?.upcoming[0];
}

// Estimate housing at the selected stage. Do not count residents unlocked
// AT the target as helping to reach that target for the first time.
function capacity(game: Game, id: string, target: number, band: number,packs=0) {
  if (game === "anno117") {
    const sources = growthSources(id,packs).filter(s => s.pop && s.cat <= band);
    const services = sources.filter(s => s.kind === "service").map(s => s.lbl);
    return { per: sources.reduce((n,s)=>n+s.pop,0), services };
  }
  const services: string[] = [];
  let per = 0;
  for (const [tier, name, kind, n, good] of influx.rows as [string,string,string,number,string|null][]) {
    if (tier !== id || kind !== "basic") continue;
    const gate = good ? DATASETS[game].pop[id].n[good] : undefined;
    if (gate && gate[2] === id && (gate[3] || 0) >= target) continue;
    if (!good) {
      if (unlocks.some(([t, at, b]) => t === id && b === name && +at >= target)) continue;
      services.push(name);
    }
    per += n;
  }
  return { per, services };
}

// Compare two complete settlements, including supplier islands. Only the
// scenario object receives the extra houses. No store actions or task writes.
export function projectGrowth(d: CompanionData, game: Game, island: string, targets: Record<string, number>, percent = 100, band = d.popCfg?.band ?? DEFAULT_BAND) {
  const setup = d.islandSetups[island];
  const pop = { ...d.islandPop[island] };
  const houses = { ...setup?.houses };
  const bandChange = game === "anno117" && band !== (d.popCfg?.band ?? DEFAULT_BAND);
  const housing = forecastTiers(d, game, island).flatMap(({ id, label, max }) => {
    const now = pop[id] || 0;
    const goal = bandChange ? Math.max(now, targets[id] || 0) : targets[id];
    if (!Number.isSafeInteger(goal) || (!goal || goal < now || (goal === now && !bandChange)) || goal > Math.min(max, 10000000)) return [];
    const target = now + Math.ceil((goal - now) * percent / 100);
    pop[id] = target;
    const { per, services } = capacity(game, id, target, band,d.popCfg?.romePacks);
    const quarters = (setup?.quarters?.[id] || 0) * (QUARTERS[game]?.[id]?.cap || 0);
    const count = per ? Math.max(houses[id] || 0, Math.ceil(Math.max(0, target - quarters) / per)) : 0;
    if (count) houses[id] = count;
    return [{ id, label, now, target, per, count, services, recorded: setup?.houses?.[id] }];
  });
  if (!housing.length) return;
  const future = { ...d, forecastBand: bandChange ? { island, band } : undefined, islandPop: { ...d.islandPop, [island]: pop },
    islandSetups: { ...d.islandSetups, [island]: { ...setup, houses } } };
  return { future, housing };
}
