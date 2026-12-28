import { DATASETS, DEFAULT_BAND } from "./dataset";
import { popSources117 } from "./data117";
import type { Game } from "./games";
import { estimatePop, suppliedShare } from "./headcount";
import { settledLedgers } from "./settlement";
import type { CompanionData } from "./store";

// Price only the new homes. A partly occupied existing neighbourhood may
// have a measured headcount, so don't replace that with an average.
export function houseAddition(d: CompanionData, game: Game, island: string, tier: string,
  added: number, starting?: number, override?: number) {
  const t = DATASETS[game].pop[tier];
  const setup = d.islandSetups[island];
  if (!t || !Number.isSafeInteger(added) || added <= 0 || added > 1000000 ||
    (override !== undefined && (!Number.isFinite(override) || override <= 0 || override > 10000))) return;
  const now = d.islandPop[island]?.[tier] || 0;
  const known = setup?.houses?.[tier];
  const built = (d.islandChecks[island] || []).filter(c => c.done && !c.off).map(c => c.t);
  const have = new Set(built.map(b => b.trim().toLowerCase()));
  const band = d.popCfg?.band ?? DEFAULT_BAND;
  const sources = game === "anno117" ? popSources117(tier).filter(s => s.pop && s.cat <= band) : [];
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
    const e = estimatePop(game,tier,1,rows,built);
    return { perHouse: e?.perHouse || 0, missing: e?.short.map(s=>s.name) || [], assumed: e?.assumed || [] };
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
