import { destination, exportSpare, usePoolFor } from "./distribution";
import { depositRoom } from "./fertility";
import { exportGoals } from "./islandSetup";
import { itemGood, itemNameForGood, lineBase, type LedgerRow, type TradeSuggestion } from "./ledger";
import { GAME_CONTENT } from "./games";
import { GOODS } from "./data";
import { madeFor, skipped, type Slice } from "./settlement";
import { balance } from "./stock";
import { shareableRate } from "./surplus";

type Rates = Map<string, number>;
export type Orders = Map<string, Rates>;
type Ledgers = Record<string, LedgerRow[]>;
export type ProductionOrder = TradeSuggestion & { hub: string; extra: number };
export interface ProductionOrders {
  imports: Orders;
  // Additional output to reserve in construction calculations only.
  exports: Orders;
  deliveries: ProductionOrder[];
}

const recipes = new Map(Object.values(GOODS).map(g=>[g.region+"|"+g.name, g.id]));
const eps = 1e-9;
const norm = (s: string) => s.trim().toLowerCase();
const key = (...parts: string[]) => JSON.stringify(parts.map(norm));
const amount = (orders: Orders, island: string, good: string) => orders.get(island)?.get(good) ?? 0;
function add(orders: Orders, island: string, good: string, rate: number) {
  const rates = orders.get(island) ?? new Map();
  rates.set(good, (rates.get(good) ?? 0) + rate);
  orders.set(island, rates);
}

export function reserveOutput(rows: LedgerRow[], exports?: Rates): LedgerRow[] {
  if (!exports?.size) return rows;
  const missing = [...exports.keys()].filter(good => !rows.some(r=>r.name===good));
  return [...rows,...missing.map(name=>({ name, used:0, produced:0, net:0 }))].map(row => {
    const extra = exports.get(row.name);
    return extra ? { ...row, used: row.used + extra, net: row.net - extra } : row;
  });
}

// The two legs carry the same goods. A hub consuming or making them needs
// only one leg. Recorded shipments have already been deducted by settlement.
export function deliveryLegs(orders: ProductionOrder[]) {
  const legs = new Map<string, TradeSuggestion>();
  for (const { good, from, to, hub, tpm } of orders) {
    for (const [a,b] of [[from,hub],[hub,to]]) {
      if (a === b) continue;
      const id = key(good,a,b);
      const old = legs.get(id);
      legs.set(id, { good, from:a, to:b, tpm:(old?.tpm ?? 0) + tpm });
    }
  }
  return [...legs.values()];
}

// Allocate full-staffing capacity once across the save. First spend spare
// output, then increase production at one established source per shortfall.
// Leave unassigned demand to the normal local construction/import rules.
export function allocateProduction(d: Slice, demand: Ledgers): ProductionOrders {
  const imports: Orders = new Map(), exports: Orders = new Map();
  const deliveries: ProductionOrder[] = [];
  const remaining = new Map<string,number>();
  const routes = new Set<string>();
  for (const l of d.islandLinks ?? []) {
    const id = key(l.good,l.from,l.to);
    routes.add(id);
    if (l.tpm != null || l.make) {
      const origin = d.islands.find(n=>norm(n)===norm(l.from));
      const sent = origin ? demand[origin].find(r=>norm(r.name)===norm(l.good))?.exp
        ?.find(x=>norm(x.to)===norm(l.to))?.tpm ?? 0 : 0;
      remaining.set(id, l.make ? 0 : Math.max(0,l.tpm! - sent));
    }
  }
  for (const s of d.ships ?? []) if (s.from && s.to)
    for (const g of s.cargo ?? []) routes.add(key(g,s.from,s.to));

  const islands = d.islands.map(name => {
    const setup = d.islandSetups[name];
    const checks = d.islandChecks?.[name] ?? [];
    const room = depositRoom("anno1800",d.islandItems?.[name],checks);
    const region = GAME_CONTENT.anno1800.regionNum[d.islandRegions[name]];
    const makers = new Map<string,number>();
    const paused = new Set<string>();
    for (const c of checks) {
      if (!c.done) continue;
      const id = itemGood(c.t);
      const good = id && GOODS[id]?.name;
      if (!good) continue;
      if (c.off) { paused.add(good); continue; }
      const slots = room?.[norm(c.t)];
      const capacity = slots == null || good === "Coal" ? Infinity : slots * lineBase(c.t);
      makers.set(good, Math.max(makers.get(good) ?? 0,capacity));
    }
    const goals = exportGoals(setup?.purpose);
    const excluded = new Set([...(d.islandTrade?.[name] ?? []), ...madeFor(d,name), ...skipped(d,name)].map(norm));
    const rows = new Map(demand[name].map(r=>[r.name,r]));
    return { name, setup, makers, paused, goals, excluded, rows, region, room };
  });
  const goods = new Set(Object.values(demand).flatMap(rows => rows.filter(r=>r.net < -eps).map(r=>r.name)));
  for (const good of goods) {
    const hub = destination(d,good);
    if (!hub) continue;
    const port = islands.find(i=>i.name===hub);
    if (!port) continue;
    const sources = islands.flatMap(i => {
      const {name,setup,makers,rows,excluded} = i;
      const row = rows.get(good);
      if (!row || row.traded || excluded.has(norm(good)) || !exportSpare(d,name,good)) return [];
      const stock = setup?.stocks?.[good];
      const b = balance(good,row,stock);
      if (stock && (b.low || b.sold == null)) return [];
      const target = i.goals.find(g=>g.good===good)?.tpm ?? 0;
      const shipped = (row.exp ?? []).reduce((n,x)=>n+x.tpm,row.dockOut ?? 0);
      // forExport already deducted this minimum from the planning ledger.
      // A customer can consume it before the maker raises that minimum.
      const reserved = Math.max(0,target-shipped);
      const spare = shareableRate(d,name,{ ...row, net:row.net+reserved });
      let capacity = makers.get(good) ?? 0;
      // If nobody makes it yet, combine the orders at a site already
      // planning to make it for its own needs or an explicit export goal.
      if (!makers.has(good) && !i.paused.has(good) && row.net < -eps &&
          (reserved || usePoolFor(d,name,good)) && !setup?.sleep && !setup?.growth?.paused) {
        const recipe = recipes.get(i.region+"|"+good);
        const building = recipe && itemNameForGood(recipe);
        if (building && i.room?.[norm(building)] == null) capacity = Infinity;
      }
      if (setup?.importOnly?.includes(good)) capacity = 0;
      const goal = target > 0;
      const established = goal || makers.has(good);
      const linked = routes.has(key(good,name,hub));
      const growth = Math.max(0,capacity + Math.min(0,row.net));
      const committed = capacity > 0 ? Math.max(0,reserved-spare-(b.sold ?? 0)) : 0;
      return [{ name, spare, growth, committed, goal, established, linked, row, sold:b.sold ?? 0 }];
    });
    // Never split a first production line between several prospective
    // makers or send a proposed factory its own output via a round trip.
    const first = sources.filter(s=>!s.established && s.growth>0)
      .sort((a,b)=>Number(a.name===hub)-Number(b.name===hub) || a.row.net-b.row.net)[0];
    const established = sources.some(s=>s.established && s.growth>0);
    const needs = islands.filter(i => {
      const row = i.rows.get(good);
      return row && row.net < -eps && !row.traded && !i.excluded.has(norm(good)) &&
        !i.goals.some(g=>g.good===good) && usePoolFor(d,i.name,good);
    }).sort((a,b)=>Number(b.name===hub)-Number(a.name===hub) ||
      (a.setup?.stocks?.[good]?.priority ?? Infinity) - (b.setup?.stocks?.[good]?.priority ?? Infinity) ||
      Number(routes.has(key(good,hub,b.name)))-Number(routes.has(key(good,hub,a.name))));
    const hubStock = port.setup?.stocks?.[good];
    const held = balance(good,port.rows.get(good),hubStock);
    const relay = exportSpare(d,hub,good) && usePoolFor(d,hub,good) &&
      !held.low && (!hubStock || held.sold != null);
    for (const expand of [false,true]) for (const dest of needs) {
      const to = dest.name;
      let gap = -dest.rows.get(good)!.net - amount(imports,to,good);
      if (gap <= eps || (to !== hub && !relay)) continue;
      // Keep local production local when this island already makes the good.
      if (expand && dest.makers.get(good) && !dest.setup?.importOnly?.includes(good)) continue;
      const rank = (s: typeof sources[number]) =>
        Number(s.goal)*8 + Number(s.linked)*4 + Number(s.name===hub)*2 +
        Number(d.islandRegions[s.name]===d.islandRegions[to]);
      const sorted = [...sources].sort((a,b) => (!expand && Number(b.name===hub)-Number(a.name===hub)) ||
        rank(b)-rank(a) || b.row.produced-a.row.produced);
      for (const src of sorted) {
        if (expand && !src.established && (established || src!==first)) continue;
        const from = src.name;
        if (from===to || (from!==hub && !usePoolFor(d,hub,good))) continue;
        if (from!==hub && to!==hub && (port.rows.get(good)?.net ?? 0) +
            amount(imports,hub,good) < (held.sold ?? 0)-eps) continue;
        const legs = [[from,hub],[hub,to]].filter(([a,b])=>a!==b);
        if (legs.some(([a,b])=>routes.has(key(good,b,a)))) continue;
        const ids = legs.map(([a,b])=>key(good,a,b));
        const tpm = Math.min(gap,expand ? src.growth+src.committed : src.spare,...ids.map(id=>remaining.get(id) ?? Infinity));
        if (tpm <= eps) continue;
        for (const id of ids) remaining.set(id,(remaining.get(id) ?? Infinity)-tpm);
        add(imports,to,good,tpm);
        const prior = deliveries.find(x=>x.from===from && x.to===to && x.good===good);
        const order = prior ?? {good,from,to,hub,tpm:0,extra:0};
        if (!prior) deliveries.push(order);
        order.tpm += tpm;
        if (expand) {
          const covered = Math.min(src.committed,tpm);
          src.committed -= covered;
          src.growth -= tpm-covered;
          order.extra += tpm;
          // The first extra tonne follows all existing spare capacity,
          // including any stock reserved for ongoing sales.
          if (tpm > covered) {
            if (!amount(exports,from,good)) add(exports,from,good,Math.max(src.sold,src.row.net));
            add(exports,from,good,tpm-covered);
          }
        } else src.spare -= tpm;
        gap -= tpm;
        if (gap <= eps) break;
      }
    }
  }
  return {imports,exports,deliveries};
}
