import { canStartLine, localBuilding, prefersLocal, requiredImports } from "./localSupply";
import { destination, exportSpare, usePoolFor } from "./distribution";
import { depositRoom } from "./fertility";
import { buildStaffing } from "./workforce";
import { exportGoals, islandPaused } from "./islandSetup";
import { itemGood, lineBase, lineInputs, type LedgerRow, type TradeSuggestion } from "./ledger";
import { GOODS } from "./data";
import { shipFlows, madeFor, skipped, type Slice } from "./settlement";
import { balance } from "./stock";
import { shareableRate } from "./surplus";

type Rates = Map<string, number>;
export type Orders = Map<string, Rates>;
type Ledgers = Record<string, LedgerRow[]>;
type Site = { name: string; reason: string };
export type ProductionOrder = TradeSuggestion & { hub: string; extra: number; sites?: Site[] };
export interface ProductionOrders {
  imports: Orders;
  // Additional output to reserve in construction calculations only.
  exports: Orders;
  deliveries: ProductionOrder[];
}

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
  for (const flow of (d.ships ?? []).flatMap(shipFlows)) routes.add(key(flow.good, flow.from, flow.to));

  const islands = d.islands.map(name => {
    const setup = d.islandSetups[name];
    const checks = d.islandChecks?.[name] ?? [];
    const room = depositRoom("anno1800",d.islandItems?.[name],checks);
    const makers = new Map<string,number>();
    for (const c of checks) {
      if (!c.done) continue;
      const id = itemGood(c.t);
      const good = id && GOODS[id]?.name;
      if (!good) continue;
      if (c.off) continue;
      const slots = room?.[norm(c.t)];
      const capacity = slots == null || good === "Coal" ? Infinity : slots * lineBase(c.t);
      makers.set(good, Math.max(makers.get(good) ?? 0,capacity));
    }
    const goals = exportGoals(setup?.purpose);
    // An explicit production goal can start a new line at its named site.
    for (const {good} of goals) {
      if (makers.has(good) || setup?.sleep || setup?.growth?.paused) continue;
      const building = localBuilding(d,name,good);
      if (building && !checks.some(c=>c.done && c.off && norm(c.t)===norm(building))) {
        const slots = room?.[norm(building)];
        makers.set(good,slots==null || good==="Coal" ? Infinity : slots*lineBase(building));
      }
    }
    const excluded = new Set([...(d.islandTrade?.[name] ?? []), ...madeFor(d,name), ...skipped(d,name)].map(norm));
    const rows = new Map(demand[name].map(r=>[r.name,r]));
    return { name, setup, room, checks, makers, goals, excluded, rows, imports:requiredImports(d,name) };
  });
  const goods = new Set(Object.values(demand).flatMap(rows => rows.filter(r=>r.net < -eps).map(r=>r.name)));
  for (const good of goods) {
    const hub = destination(d,good);
    if (!hub) continue;
    const port = islands.find(i=>i.name===hub);
    if (!port) continue;
    const sources = islands.flatMap(i => {
      const {name,setup,makers,rows,excluded} = i;
      const building = localBuilding(d,name,good);
      const possible = building && !islandPaused(setup) && !i.imports.includes(good) &&
        !i.checks.some(c=>c.done && c.off && norm(c.t)===norm(building));
      const row: LedgerRow | undefined = rows.get(good) ?? (possible ? {name:good,produced:0,used:0,net:0} : undefined);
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
      const goal = target > 0;
      if (i.imports.includes(good)) capacity = 0;
      const linked = routes.has(key(good,name,hub));
      const growth = Math.max(0,capacity + Math.min(0,row.net));
      const committed = capacity > 0 ? Math.max(0,reserved-spare-(b.sold ?? 0)) : 0;
      // An override may start a new production line. It never creates a
      // route, removes an export cap or spends the same spare output twice.
      const room = building ? i.room?.[norm(building)] : undefined;
      // A saved site preference can outlive its residents or a commuter pier.
      const manual = possible && building && (makers.has(good) || canStartLine(d,name,building)) ? Math.max(0, (room == null || good==="Coal" ?
        Infinity : room * lineBase(building)) + Math.min(0,row.net)) : 0;
      const staff = building && (growth || manual) ? buildStaffing(d,name,building,1,"anno1800") : null;
      const workers = staff ? staff.have - staff.employed - staff.jobs : 0;
      const inputs = building ? lineInputs(building) : [];
      const supplied = inputs.length > 0 && inputs.every(input=>(rows.get(input)?.net ?? 0)>eps);
      const established = makers.has(good);
      const reason = workers < 0 ? "Needs more " + staff!.label : established ? "Already makes " + good :
        supplied ? "Inputs available" : staff ? "Workers available" : "New production";
      return [{ name, spare, growth, committed, goal, linked, row, sold:b.sold ?? 0,
        manual, workers, supplied, established, reason, maintenance:!!setup?.hold }];
    });
    const needs = islands.filter(i => {
      const row = i.rows.get(good);
      return row && row.net < -eps && !prefersLocal(d,i.name,row) && !row.traded && !i.excluded.has(norm(good)) &&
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
      const preferred = dest.setup?.buildOn?.[good];
      const candidates = sources.flatMap(src=>{
        const from = src.name;
        if (from===to || (from!==hub && !usePoolFor(d,hub,good))) return [];
        if (from!==hub && to!==hub && (port.rows.get(good)?.net ?? 0) +
            amount(imports,hub,good) < (held.sold ?? 0)-eps) return [];
        const legs = [[from,hub],[hub,to]].filter(([a,b])=>a!==b);
        if (legs.some(([a,b])=>routes.has(key(good,b,a)))) return [];
        const ids = legs.map(([a,b])=>key(good,a,b));
        const limit = Math.min(...ids.map(id=>remaining.get(id) ?? Infinity));
        if (limit <= eps) return [];
        const assigned = src.goal || src.linked || routes.has(key(good,from,to));
        const auto = assigned && src.growth + src.committed > eps;
        const rank = Number(src.goal)*64 + Number(src.linked)*32 + Number(from===hub)*16 +
          Number(d.islandRegions[from]===d.islandRegions[to])*8;
        return [{src,ids,auto,rank}];
      });
      candidates.sort((a,b)=> {
        const x=a.src, y=b.src;
        if (!expand) return Number(y.name===hub)-Number(x.name===hub) || b.rank-a.rank || y.row.produced-x.row.produced;
        // Preserve explicit assignments. Among established suppliers prefer
        // a staffed line with inputs, then the larger relevant labour pool.
        return Number(b.auto)-Number(a.auto) || Number(y.goal)-Number(x.goal) ||
          Number(x.maintenance)-Number(y.maintenance) || Number(y.workers>=0)-Number(x.workers>=0) ||
          Number(y.established)-Number(x.established) || Number(y.supplied)-Number(x.supplied) ||
          b.rank-a.rank || y.workers-x.workers || y.row.produced-x.row.produced;
      });
      const sites = expand ? candidates.filter(c=>c.auto || c.src.manual>eps)
        .map(({src})=>({name:src.name,reason:src.reason})) : [];
      if (expand && preferred) candidates.sort((a,b)=>Number(b.src.name===preferred)-Number(a.src.name===preferred));
      for (const {src,ids,auto} of candidates) {
        const from = src.name;
        if (expand && !auto && from!==preferred) continue;
        const available = auto ? src.growth+src.committed : src.manual;
        const tpm = Math.min(gap,expand ? available : src.spare,...ids.map(id=>remaining.get(id) ?? Infinity));
        if (tpm <= eps) continue;
        for (const id of ids) remaining.set(id,(remaining.get(id) ?? Infinity)-tpm);
        add(imports,to,good,tpm);
        const prior = deliveries.find(x=>x.from===from && x.to===to && x.good===good);
        const order: ProductionOrder = prior ?? {good,from,to,hub,tpm:0,extra:0};
        if (!prior) deliveries.push(order);
        order.tpm += tpm;
        if (expand) {
          order.sites = sites;
          const covered = Math.min(src.committed,tpm);
          src.committed -= covered;
          src.growth = Math.max(0,src.growth-(tpm-covered));
          src.manual = Math.max(0,src.manual-(tpm-covered));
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
