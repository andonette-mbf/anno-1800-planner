import { buildSteps, settledLedgers } from "./autotasks";
import { DATASETS, DEFAULT_BAND } from "./dataset";
import { houseCapacity117, popSources117 } from "./data117";
import { GAME_CONTENT, type Game } from "./games";
import { islandPaused } from "./islandSetup";
import { QUARTERS, SILO_ON } from "./ledger";
import { needLimit } from "./needLimit";
import { populationGoal, tierLine } from "./progression";
import type { CompanionData } from "./store";
import { buildingWorkforce, islandWorkforce, poolWorkforce } from "./workforce";
import influx from "./influx-1800.json";
import unlocks from "./unlocks-1800.json";

export function forecastTiers(d: CompanionData, game: Game, island: string) {
  const region = GAME_CONTENT[game].regionNum[d.islandRegions[island]];
  const setup = d.islandSetups[island];
  const line = tierLine(d, island);
  const limit = needLimit(setup?.purpose?.through);
  const cap = limit?.tier || setup?.growth?.cap;
  return Object.entries(DATASETS[game].pop).flatMap(([id, t]) => {
    if (t.region !== region) return [];
    if (game === "anno1800") {
      if (setup?.role === "industry") return [];
      if (cap && line.includes(cap) && (!line.includes(id) || line.indexOf(id) > line.indexOf(cap))) return [];
      if (setup?.role === "workforce" && region === 1 && !["farmers","workers"].includes(id)) return [];
    }
    return [{ id, label: t.lbl, max: limit?.tier === id ? limit.next - 1 : Infinity }];
  });
}

export function nextForecast(d: CompanionData, game: Game, island: string) {
  if (!GAME_CONTENT[game].populationGoals || islandPaused(d.islandSetups[island])) return;
  return populationGoal(d, island)?.upcoming[0];
}

// Estimate housing at the selected stage. Do not count residents unlocked
// AT the target as helping to reach that target for the first time.
function capacity(game: Game, id: string, target: number, band: number) {
  if (game === "anno117") {
    const services = popSources117(id).filter(s => s.kind === "service" && s.pop && s.cat <= band).map(s => s.lbl);
    return { per: houseCapacity117(id, band), services };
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
export function lookAhead(d: CompanionData, game: Game, island: string, targets: Record<string, number>, percent = 100, band = d.popCfg?.band ?? DEFAULT_BAND) {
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
    const { per, services } = capacity(game, id, target, band);
    const quarters = (setup?.quarters?.[id] || 0) * (QUARTERS[game]?.[id]?.cap || 0);
    const count = per ? Math.max(houses[id] || 0, Math.ceil(Math.max(0, target - quarters) / per)) : 0;
    if (game === "anno1800" && count) houses[id] = count;
    return [{ id, label, now, target, per, count, services, recorded: setup?.houses?.[id] }];
  });
  if (!housing.length) return;
  const future = { ...d, forecastBand: bandChange ? { island, band } : undefined, islandPop: { ...d.islandPop, [island]: pop },
    islandSetups: { ...d.islandSetups, [island]: { ...setup, houses } } };
  const current = settledLedgers(d, game);
  const next = settledLedgers(future, game);
  const before = buildSteps(d, game);
  const after = buildSteps(future, game);
  const demand = (next[island] || []).flatMap(r => {
    const old = current[island]?.find(o => o.name === r.name);
    const extra = (r.res || 0) - (old?.res || 0);
    if (extra <= 1e-9) return [];
    return [{ good: r.name, extra, short: Math.max(0, -r.net), traded: r.traded }];
  }).sort((a,b) => b.short - a.short || b.extra - a.extra);
  const shipments = (next[island] || []).flatMap(r => {
    const old = current[island]?.find(o => o.name === r.name);
    const sources = new Set(r.imp?.map(i => i.from));
    return [...sources].flatMap(from => {
      const amount = (entries = r.imp || []) => entries.reduce((n,i) => i.from === from ? n+i.tpm : n,0);
      const extra = amount() - amount(old?.imp || []);
      return extra > 1e-9 ? [{ from, good: r.name, extra }] : [];
    });
  }).sort((a,b) => b.extra - a.extra);
  const changes = d.islands.flatMap(name => {
    const region = d.islandRegions[name];
    const jobs = new Map<string,number>();
    const additions = Object.entries(after[name] || {}).flatMap(([building, step]) => {
      const old = before[name]?.[building];
      const extra = step.tpm ? step.tpm - (old?.tpm || 0) : step.count - (old?.count || 0);
      if (extra <= 1e-9) return [];
      const w = !step.tpm && !building.startsWith(SILO_ON) && buildingWorkforce(building, region, game);
      if (w) jobs.set(w.tier, (jobs.get(w.tier) || 0) + w.n * extra);
      return [{ building, extra, imported: !!step.tpm }];
    });
    if (!additions.length) return [];
    return [{ name, additions, jobs }];
  });
  // Shared labour is available only once, even if two suppliers grow together.
  const pools = new Map<string, { members: string[]; tier: string; jobs: number; available: number }>();
  for (const { name, jobs } of changes) {
    const pool = poolWorkforce(future, name, game);
    const members = pool?.members || [name];
    const rows = pool?.rows || islandWorkforce(d.islandChecks[name] || [], future.islandPop[name] || {}, d.islandRegions[name], game);
    for (const [tier, n] of jobs) {
      const key = JSON.stringify([members, tier]);
      const have = (pool?.have || future.islandPop[name])?.[tier] || 0;
      const available = have - (rows.find(r => r.tier === tier)?.need || 0);
      pools.set(key, { members, tier, available, jobs: n + (pools.get(key)?.jobs || 0) });
    }
  }
  return { housing, demand, shipments, changes, labour: [...pools.values()] };
}
