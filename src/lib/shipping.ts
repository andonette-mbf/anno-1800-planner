import { compareHulls } from "./unlockedShips";
import { cargoSlots, optimizeTimedFleet } from "./fleetOptimizer";
export { cargoSlots } from "./fleetOptimizer";
import { chartTimes } from "./seedChart";
import { saleStop } from "./traderStops";
import type { IslandSetup } from "./islandSetup";
import { protectedStock, type Stocks } from "./stock";
import type { LedgerRow, TradeSuggestion } from "./ledger";
import type { RouteBoard, RouteShipRef } from "./routes";
import type { ShipItem } from "./store";

const EPS = 1e-9;
const norm = (s = "") => s.trim().toLowerCase();
export function availableCarrier(s: ShipItem) {
  return !!s.name && (!norm(s.doing) || norm(s.doing) === "idle") &&
    !s.from && !s.to && !s.cargo?.length && !s.rt && !s.observed && !s.a7sRoute &&
    !s.via?.length && !s.laps?.length;
}

export function lapMinutes(raw: string): number | undefined {
  const t = raw.trim();
  const mmss = t.match(/^(\d+):([0-5]?\d)$/);
  const n = mmss ? Number(mmss[1]) + Number(mmss[2]) / 60 : Number(t);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

interface Cargo {
  good: string;
  rate: number;
  proposed: number;
  rank: number;
}
interface Run {
  id: string;
  from: string;
  to: string;
  ships: RouteShipRef[];
  goods: Cargo[];
  unknown: string[];
}
type Manifest = { good: string; tons: number; slots: number }[];
interface Load {
  name: string;
  type: string;
  kind: "assigned" | "idle" | "extra" | "transfer";
  fromRun?: string;
  minutes: number;
  holds: number;
  used: number;
  count: number;
  cargo: Manifest;
  returnCargo: Manifest;
  returnUsed: number;
}

interface Inputs {
  setups?: Record<string,IslandSetup>;
  central?: string;
  hubFor?: (good:string)=>string|undefined;
  board: RouteBoard;
  suggestions: TradeSuggestion[];
  ledgers: Record<string, LedgerRow[]>;
  fleet: ShipItem[];
  holds: Record<string, number>;
  upkeep?: Record<string, number>;
  tons: number;
  hub: string;
  estimates: Record<string, string>;
  extraType: string;
  newShips?: string[];
}

/** A preview only. Actual flows already consumed their surplus. Route only the
 * remaining matched quantities through the hub, once in and once out. */
export function shippingPlan(input: Inputs) {
  const { board, suggestions, ledgers, fleet, holds, upkeep, tons, hub, estimates, extraType } = input;
  const sizes = new Map(Object.entries(holds).map(([t, n]) => [norm(t), n]));
  const prices = new Map(Object.entries(upkeep || {}).map(([t, n]) => [norm(t), n]));
  const idle = fleet.flatMap(s => {
    const size = sizes.get(norm(s.type));
    if (!size || !s.type || !availableCarrier(s)) return [];
    return [{ name: s.name, type: s.type, holds: size, cost: prices.get(norm(s.type)) }];
  });
  const runs = new Map<string, Run>();
  function run(from: string, to: string) {
    const id = JSON.stringify([norm(from), norm(to)]);
    if (!runs.has(id)) runs.set(id, { id, from, to, ships: [], goods: [], unknown: [] });
    return runs.get(id)!;
  }
  function add(r: Run, good: string, rate: number, dest: string, proposed: boolean) {
    if (rate <= EPS) return;
    const row = ledgers[dest]?.find(x => norm(x.name) === norm(good));
    const rank = row?.res ? row.cat ?? 3 : 3;
    let item = r.goods.find(g => norm(g.good) === norm(good));
    if (!item) {
      item = { good, rate: 0, proposed: 0, rank };
      r.goods.push(item);
    }
    item.rank = Math.min(item.rank, rank);
    item.rate += rate;
    if (proposed) item.proposed += rate;
  }
  // The combined route editor already checks these fixed itineraries.
  // Keep their hulls and both directions out of the general allocator.
  const combined=new Set(fleet.filter(s=>s.collection?.returnTrader && s.returnCargo?.length).map(s=>s.name));
  const collectors=new Map(fleet.filter(s=>s.collection?.pickups).map(s=>[s.name,s]));
  for (const leg of board.legs) {
    // A neutral buyer takes surplus without an island demand or delivery target.
    if (leg.directSale) continue;
    run(leg.from,leg.to).ships = leg.ships.filter(s=>!combined.has(s.name));
    for (const g of leg.goods) {
      if (g.ships.length && g.ships.every(name=>combined.has(name))) continue;
      const circuit = g.ships.length===1 && board.legs.find(l=>l.from===leg.from &&
        l.ships.some(s=>s.name===g.ships[0] && s.via?.includes(leg.to)));
      const collector = g.ships.length===1 ? collectors.get(g.ships[0]) : undefined;
      const r = run(collector?.from ?? leg.from,circuit ? circuit.to : leg.to);
      if (g.tpm == null) {
        // A recorded zero receipt at an empty hub's destination is known.
        const receipt = ledgers[leg.to]?.find(x => norm(x.name) === norm(g.good))?.imp?.find(i => norm(i.from) === norm(leg.from));
        if (!receipt) r.unknown.push(g.good);
        else add(r,g.good,receipt.tpm,leg.to,false);
      }
      else add(r, g.good, g.tpm, leg.to, false);
    }
  }
  for (const { from, to, good, tpm } of suggestions) {
    if (hub && hub !== from && hub !== to) {
      add(run(from, hub), good, tpm, to, true);
      add(run(hub, to), good, tpm, to, true);
    } else add(run(from, to), good, tpm, to, true);
  }
  const missing = Object.entries(ledgers).flatMap(([island, rows]) => rows.flatMap(row => {
    if (row.traded || row.net >= -EPS) return [];
    const incoming = suggestions.filter(s => s.to === island && s.good === row.name)
      .reduce((sum, s) => sum + s.tpm, 0);
    const rate = -row.net - incoming;
    return rate > EPS ? [{ island, good: row.name, rate }] : [];
  }));

  // Pair the legs in delivery order even if a feeder was recorded first.
  // A saved final stop fixes the direction across subsequent hub changes.
  const priority = (r:Run) => saleStop(input.setups,r.from,r.to,r.ships.find(s=>s.via?.length)?.via) ? 0 :
    r.goods.some(g=>norm(r.from)===norm(input.hubFor?.(g.good))) ? 1 :
    norm(r.from) === norm(input.central) ? 2 : 3;
  const volume = (r: Run) => r.goods.reduce((n, g) => n + g.rate, 0);
  const paired = new Set<string>();
  const times=chartTimes(input.setups);
  const prepared = [...runs.values()].filter(r => r.goods.length || r.unknown.length)
    .sort((a,b)=>priority(a)-priority(b))
    .flatMap(r => {
      if (paired.has(r.id)) return [];
      const reverseId = JSON.stringify([norm(r.to), norm(r.from)]);
      const back = reverseId !== r.id ? runs.get(reverseId) : undefined;
      paired.add(reverseId);
      const ships = [...r.ships, ...(back?.ships ?? [])];
      const via=r.ships.find(s=>s.via?.length)?.via;
      const trader = saleStop(input.setups,r.from,r.to,via);
      const protectedGoods = trader ? r.goods.filter(g=>norm(input.hubFor?.(g.good))===norm(r.to)).map(g=>g.good) : [];
      return [{ ...r, via, ships, trader, protectedGoods, reverseId, returns: back?.goods ?? [],
        unknown: [...r.unknown,...(back?.unknown ?? [])], volume: volume(r) + (back ? volume(back) : 0) }];
    })
    .sort((a, b) => b.volume - a.volume || a.id.localeCompare(b.id))
    .map(r => {
      const estimateText = estimates[r.id] ?? estimates[r.reverseId] ?? "";
      const generic = lapMinutes(estimateText);
      // Several ships can share endpoints but call at different ports.
      // Use each one's actual circuit. A replacement can inherit a timing
      // only if the route is unambiguous.
      const charts=r.ships.map(s=>{
        const saved=fleet[s.idx];
        if (saved?.a7sRoute || saved?.collection?.returnTrader) return undefined;
        const from=saved?.from || r.from, to=saved?.to || r.to;
        const via=saved?.collection?.pickups?.slice(1).map(p=>p.from) ?? saved?.via ?? s.via;
        const sale=saved?.collection?.trader ?? saleStop(input.setups,from,to,via)?.name;
        return times(from,to,via,sale);
      });
      const chart = !charts.length ? times(r.from,r.to,r.via,r.trader?.name)
        : charts.every(c=>c===charts[0]) ? charts[0] : undefined;
      const minutesFor = chart ? (type:string)=>chart.get(norm(type)) ?? generic : undefined;
      const estimate = minutesFor?.(extraType) ?? generic ??
        input.newShips?.map(type=>minutesFor?.(type)).find(Boolean);
      const ships = r.ships.map((s,i)=>s.rt || !charts[i] ? s : {...s,rt:charts[i]?.get(norm(s.type))});
      const queue = (goods: Cargo[]) => goods.slice().sort((a, b) => a.rank - b.rank || b.rate - a.rate)
        .map(g => ({ ...g }));
      const outbound = queue(r.goods), inbound = queue(r.returns);
      const unsized = r.ships.filter(s => !s.holds).map(s => s.name);
      const needsTime = ships.some(s => !s.rt);
      const blocked = !!(unsized.length || r.unknown.length || (needsTime && !generic));
      return { ...r, ships, outbound, inbound, unsized, needsTime, minutesFor, generic, estimate:blocked?undefined:estimate, estimateText, blocked };
    });

  const extra = sizes.get(norm(extraType));
  const candidates = prepared.map(r => ({
    rates: r.blocked ? [] : [...r.outbound, ...r.inbound].map(g => g.rate),
    split: r.blocked ? 0 : r.outbound.length + (r.trader ? r.inbound.length : 0),
    estimate: r.estimate, minutesFor:r.minutesFor,
    assigned: r.blocked ? [] : r.ships.map(s => ({
      name: s.name, type: s.type || "", holds: s.holds!, cost: prices.get(norm(s.type)),
      minutes: s.rt || r.generic!,
    })),
  }));
  let result = optimizeTimedFleet(candidates, idle, tons, extra || 1);
  // Only offer ships the first pass actually frees on a complete direct
  // run. Remove them from the home pool before comparing allocations.
  if (result.extra && extra) {
    const freed = candidates.flatMap(({ assigned }, origin) => {
      const run = prepared[origin], choice = result.assignments[origin];
      if (!choice.complete || run.trader || run.via?.length || run.ships.some(s => s.via?.length)) return [];
      return assigned.flatMap((ship, i) => {
        const saved = fleet[run.ships[i].idx];
        if (!saved || saved.name !== ship.name || saved.a7sRoute || saved.a7sId ||
            saved.observed || saved.collection?.pickups || saved.via?.length || !saved.cargo?.length ||
            (saved.doing && norm(saved.doing) !== "trade route") ||
            choice.assigned.some(p => p.ship === ship)) return [];
        return [{ ship, origin }];
      });
    });
    if (freed.length) {
      const removed = new Set(freed.map(f => f.ship));
      const trial = optimizeTimedFleet(candidates.map(r => ({
        ...r, assigned: r.assigned.filter(s => !removed.has(s)),
      })), [...idle, ...freed.map(({ ship, origin }) => ({ ...ship, origin }))], tons, extra);
      if (trial.extra < result.extra) result = { ...trial, limited: result.limited || trial.limited };
      else result.limited ||= trial.limited;
    }
  }
  const { assignments, limited, priced } = result;

  const plans = prepared.map(({ outbound, inbound, blocked, ...r }, index) => {
    const { estimate } = r;
    const loads: Load[] = [];
    let comparison: string | undefined;
    function fill(name: string, type: string, kind: Load["kind"], minutes: number,
      size: number, count = 1, allocation?: number[], fromRun?: string) {
      function pack(pending: Cargo[], capacity:number, offset: number) {
        const cargo: Manifest = [];
        let used = 0;
        for (const [i, g] of pending.entries()) {
          if (g.rate <= EPS || used >= capacity) continue;
          const slots = Math.min(capacity - used, allocation?.[offset + i] ?? cargoSlots(g.rate, minutes, tons));
          if (!slots) continue;
          const amount = Math.min(slots * tons, g.rate * minutes);
          cargo.push({ good: g.good, tons: Math.ceil(amount - EPS), slots });
          g.rate -= count * amount / minutes;
          used += slots;
        }
        return { cargo, used };
      }
      // Leftovers are still aboard at pickup. Reserve every outbound
      // slot through the sale stop, even for a partially full stack.
      const out = pack(outbound, size, 0);
      const back = pack(inbound, r.trader ? size-out.used : size, outbound.length);
      if (out.used || back.used) loads.push({ name, type, kind, fromRun, minutes, holds: size, count, ...out,
        returnUsed: back.used, returnCargo: back.cargo });
    }
    function slotsLeft(minutes = estimate) {
      if (!minutes) return 0;
      const slots = (pending: Cargo[]) => pending.reduce((sum, g) =>
        sum + (g.rate > EPS ? cargoSlots(g.rate, minutes, tons) : 0), 0);
      const out = slots(outbound), back = slots(inbound);
      return r.trader ? out + back : Math.max(out, back);
    }
    if (!blocked) {
      const chosen = assignments[index];
      for (const { ship, slots } of chosen.assigned) {
        const source = ship.origin == null ? undefined : prepared[ship.origin];
        fill(ship.name, ship.type, source ? "transfer" : ship.poolIndex!=null ? "idle" : "assigned",
          ship.minutes, ship.holds, 1, slots, source && [source.from, source.to].join(" → "));
      }
      for (const ship of chosen.idle) {
        const source = ship.origin == null ? undefined : prepared[ship.origin];
        fill(ship.name, ship.type, source ? "transfer" : "idle", estimate!, ship.holds, 1, undefined,
          source && [source.from, source.to].join(" → "));
      }
      if (slotsLeft() && extra) {
        const quotes=(input.newShips ?? [extraType]).flatMap(type=>{
          const size=sizes.get(norm(type));
          const minutes=r.minutesFor?.(type) ?? r.generic;
          if (!size || !minutes) return [];
          return [{type,size,minutes,count:Math.ceil(slotsLeft(minutes)/size),
            cost:prices.get(norm(type)) ?? Infinity,verified:true}];
        }).sort(compareHulls);
        const best=quotes[0];
        if (quotes.length>1) comparison=quotes.map(q=>
          q.count+" × "+q.type+" · "+q.count*q.cost+" gold/min").join(" vs ")+".";
        const size=best?.size ?? extra, minutes=best?.minutes ?? estimate!, type=best?.type ?? extraType;
        // Batch only identical full manifests. Stop at the first cargo
        // change on either side, including a partially filled return.
        while (slotsLeft(minutes)) {
          const repeats = [outbound, inbound].map(q => q.find(g => g.rate > EPS))
            .filter((g): g is Cargo => !!g)
            .map(g => Math.floor(g.rate * minutes / (size * tons)));
          fill(type, type, "extra", minutes, size, Math.max(1, Math.min(...repeats)));
        }
      }
    }
    const remaining = [...outbound, ...inbound].some(g => g.rate > EPS);
    const upkeepPerMinute = !blocked && !remaining && loads.length &&
      loads.every(l => prices.has(norm(l.type)))
      ? loads.reduce((sum, l) => sum + prices.get(norm(l.type))! * l.count, 0)
      : undefined;
    const used = new Set(loads.filter(l => l.kind === "assigned").map(l => l.name));
    const released = blocked || remaining ? [] : r.ships.filter(s => !used.has(s.name)).map(s => s.name);
    return { ...r, loads, upkeepPerMinute, released, ...(comparison && {comparison}),
      needsEstimate: !blocked && remaining && !estimate };
  });
  return { plans, missing, limited, priced };
}

type ShippingRun = ReturnType<typeof shippingPlan>["plans"][number];

// Minimum stock belongs to a good at a port, not to a particular ship.
// Use the longest planned return time there so different routes never
// recommend conflicting settings. Transfers and barters aren't local use.
export function routeInstructions(run: ShippingRun, plans: ShippingRun[], ledgers: Inputs["ledgers"],
  slotTons: number, reserveMinutes?: number, setups?: Record<string, { stocks?: Stocks }>) {
  const stock = (island: string, good: string) => {
    const port = Object.keys(ledgers).find(n => norm(n) === norm(island));
    const row = port && ledgers[port].find(r => norm(r.name) === norm(good));
    const local = row ? Math.max(0, row.used - (row.dockOut || 0) -
      (row.exp || []).reduce((sum, e) => sum + e.tpm, 0)) : 0;
    let minutes = 0;
    for (const p of plans) {
      if (![norm(p.from), norm(p.to)].includes(norm(island))) continue;
      for (const l of p.loads) if ([...l.cargo,...(l.returnCargo ?? [])].some(c => norm(c.good) === norm(good)))
        minutes = Math.max(minutes, l.minutes);
    }
    minutes = reserveMinutes ?? minutes;
    const saved = port ? setups?.[port]?.stocks?.[good] : undefined;
    return { local, minutes, keep: protectedStock(saved ?? {}, Math.max(0, Math.ceil(local * minutes - EPS))) };
  };
  const goods = [...run.goods,...(run.returns ?? [])].map(g => ({
    ...g, source: stock(run.from, g.good), destination: stock(run.to, g.good),
  }));
  function split(cargo: Manifest, slot = 0) {
    return cargo.flatMap(c => Array.from({ length: c.slots }, (_, i) => ({
      slot: ++slot, good: c.good, tons: Math.min(slotTons, c.tons - i * slotTons),
    })));
  }
  const loads = run.loads.map(load => {
    const slots = split(load.cargo);
    const returnSlots = split(load.returnCargo ?? [],run.trader ? slots.length : 0);
    // Never issue a sell order for a good being collected on the way back.
    const saleSlots = run.trader ? slots.filter(c => !run.protectedGoods.includes(c.good) && !run.returns.some(x=>norm(x.good)===norm(c.good))) : [];
    return { ...load, slots, returnSlots, saleSlots };
  });
  const ships = loads.reduce((sum, l) => sum + l.count, 0);
  const common = loads.length && loads.every(l => l.minutes === loads[0].minutes) ? loads[0].minutes : undefined;
  return { goods, loads, ships, trader:run.trader, spacing: common && ships > 1 ? common / ships : undefined };
}
