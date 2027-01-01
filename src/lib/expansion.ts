import { constructionPlan } from "./construction";
import { GAME_CONTENT } from "./games";
import { growthImpact } from "./lookAhead";
import { forecastTiers, projectGrowth } from "./projection";
import { routeBoard } from "./routes";
import { settledLedgers } from "./settlement";
import { shippingPlan } from "./shipping";
import type { CompanionData } from "./store";

const game = "anno1800";
const { shipHolds, shipUpkeep, slotTons } = GAME_CONTENT[game];
const eps = 1e-9;

export function expansionTiers(d: CompanionData) {
  const tiers = d.islands.flatMap(name => forecastTiers(d, game, name));
  return [...new Map(tiers.map(t => [t.id, { value:t.id, label:t.label }])).values()];
}

function network(d: CompanionData) {
  const ledgers = settledLedgers(d, game);
  const board = routeBoard({
    links:d.islandLinks || [], ships:d.ships || [], islands:d.islands, ledgers,
    holds:shipHolds, slotTons, upkeeps:shipUpkeep,
    tradeJob:"Trade route", gone:["Destroyed","Decommissioned"],
  });
  return { board, ledgers };
}

// Every candidate starts from the same empire. Never spend a previous
// candidate's extra workforce or carry its demand into the next island.
export function compareGrowth(d: CompanionData, tier: string, extra: number) {
  if (!Number.isSafeInteger(extra) || extra <= 0 || extra > 10000000) return [];
  const before = network(d);
  return d.islands.flatMap(name => {
    const target = (d.islandPop[name]?.[tier] || 0) + extra;
    const p = projectGrowth(d, game, name, { [tier]:target });
    if (!p) return [];
    const impact = growthImpact(d, game, name, p);
    const after = network(p.future);
    const builds = impact.changes.flatMap(c => c.additions).reduce((n,a)=>n+(a.imported ? 0 : a.extra),0);
    const short = impact.labour.reduce((n,w)=>n+Math.max(0,w.jobs-Math.max(0,w.available)),0);
    // Include needs unlocked elsewhere by an empire-wide threshold.
    const demand = d.islands.flatMap(island => after.ledgers[island].flatMap(r => {
      const old = before.ledgers[island].find(o => o.name === r.name);
      const more = (r.res || 0) - (old?.res || 0);
      const gap = Math.max(0,-r.net) - Math.max(0,-(old?.net || 0));
      if (more <= eps && gap <= eps) return [];
      return [{ island, good:r.name, more, gap, bought:r.traded }];
    }));
    const runs = after.board.legs.flatMap(leg => {
      const old = before.board.legs.find(l => l.from === leg.from && l.to === leg.to);
      const goods = leg.goods.flatMap(g => {
        const was = old?.goods.find(o=>o.good === g.good)?.tpm;
        if (g.tpm === was || (g.tpm != null && was != null && Math.abs(g.tpm-was) <= eps)) return [];
        return [{ good:g.good, was, now:g.tpm }];
      });
      return goods.length ? [{ from:leg.from, to:leg.to, goods }] : [];
    });
    const construction = constructionPlan(d, p.future, name, impact);
    return [{ name, construction, housing:p.housing[0], builds, short, demand, runs, before, after,
      changes:impact.changes, labour:impact.labour }];
  });
}

export type GrowthOption = ReturnType<typeof compareGrowth>[number];

// Price both whole fleets so an idle ship can only be claimed once.
// An unassigned import has no known sailing distance and stays separate.
export function fleetEstimate(d: CompanionData, net: ReturnType<typeof network>, minutes:string, type:string) {
  const id = (s:string)=>s.trim().toLowerCase();
  const estimates = Object.fromEntries(net.board.legs.map(l => [JSON.stringify([id(l.from),id(l.to)]), minutes]));
  const {plans} = shippingPlan({ ...net, setups:d.islandSetups, suggestions:[], fleet:d.ships || [], holds:shipHolds!,
    upkeep:shipUpkeep, tons:slotTons!, hub:"", estimates, extraType:type });
  if (plans.some(p=>p.unknown.length || p.unsized.length || p.needsEstimate ||
    (p.needsTime && !p.estimate))) return;
  return plans.flatMap(p=>p.loads).reduce((n,l)=>n+(l.kind==="extra" ? l.count : 0),0);
}
