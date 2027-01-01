import { buildSteps, settledLedgers } from "./autotasks";
import { DEFAULT_BAND } from "./dataset";
import type { Game } from "./games";
import { SILO_ON } from "./ledger";
import type { CompanionData } from "./store";
import { buildingWorkforce, labourPool, localWorkforce, poolWorkforce } from "./workforce";
import { projectGrowth } from "./projection";
export { forecastTiers, nextForecast } from "./projection";

export function lookAhead(d: CompanionData, game: Game, island: string, targets: Record<string, number>, percent = 100, band = d.popCfg?.band ?? DEFAULT_BAND) {
  const projection = projectGrowth(d, game, island, targets, percent, band);
  if (!projection) return;
  return growthImpact(d, game, island, projection);
}

export function growthImpact(d: CompanionData, game: Game, island: string,
  projection: NonNullable<ReturnType<typeof projectGrowth>>) {
  const { future, housing } = projection;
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
    const rows = pool?.rows || localWorkforce(future, name, game);
    for (const [tier, n] of jobs) {
      const key = JSON.stringify([members, tier]);
      const have = (pool?.have || labourPool(future, name, game))?.[tier] || 0;
      const available = have - (rows.find(r => r.tier === tier)?.need || 0);
      pools.set(key, { members, tier, available, jobs: n + (pools.get(key)?.jobs || 0) });
    }
  }
  return { housing, demand, shipments, changes, labour: [...pools.values()] };
}
