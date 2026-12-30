import { saleStop } from "./traderStops";
import type { IslandSetup } from "./islandSetup";
import { protectedStock, type Stocks } from "./stock";
import type { LedgerRow, TradeSuggestion } from "./ledger";
import type { RouteBoard, RouteShipRef } from "./routes";
import type { ShipItem } from "./store";

const EPS = 1e-9;
const norm = (s = "") => s.trim().toLowerCase();
export const cargoSlots = (rate: number, minutes: number, tons: number) =>
  Math.max(0, Math.ceil(rate * minutes / tons - EPS));

export function availableCarrier(s: ShipItem) {
  return !!s.name && (!norm(s.doing) || norm(s.doing) === "idle") &&
    !s.from && !s.to && !s.cargo?.length && !s.rt && !s.observed && !s.a7sRoute &&
    !s.via?.length && !s.laps?.length;
}

// At a common lap time, a slot on any hull supplies the same rate.
// Keep the cheapest subset for each reachable slot count, capping at
// demand. Descending updates let each physical ship participate once.
function selectShips<T extends { holds: number; cost?: number }>(ships: T[], need: number) {
  if (!need) return [];
  const total = ships.reduce((sum, ship) => sum + ship.holds, 0);
  if (total <= need) return ships.slice();
  const priced = ships.every(ship => ship.cost !== undefined);
  type Choice = { cost: number; count: number; size: number; ship?: T; prev?: Choice };
  const best: Choice[] = [{ cost: 0, count: 0, size: 0 }];
  for (const ship of ships) {
    for (let i = best.length - 1; i >= 0; i--) {
      const prev = best[i];
      if (!prev || i === need) continue;
      const size = prev.size + ship.holds;
      const target = Math.min(size, need);
      const cost = prev.cost + (priced ? ship.cost! : 0);
      const count = prev.count + 1;
      const old = best[target];
      if (!old || cost < old.cost || (cost === old.cost &&
          (count < old.count || (count === old.count && size < old.size)))) {
        best[target] = { cost, count, size, ship, prev };
      }
    }
  }
  const selected: T[] = [];
  for (let node = best[need]; node.ship; node = node.prev!) selected.push(node.ship);
  return selected.reverse();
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
  kind: "assigned" | "idle" | "extra";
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
  for (const leg of board.legs) {
    run(leg.from,leg.to).ships = leg.ships;
    for (const g of leg.goods) {
      const circuit = g.ships.length===1 && board.legs.find(l=>l.from===leg.from &&
        l.ships.some(s=>s.name===g.ships[0] && s.via?.includes(leg.to)));
      const r = run(leg.from,circuit ? circuit.to : leg.to);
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
  const plans = [...runs.values()].filter(r => r.goods.length || r.unknown.length)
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
      const loads: Load[] = [];
      const estimateText = estimates[r.id] ?? estimates[r.reverseId] ?? "";
      const estimate = lapMinutes(estimateText);
      const queue = (goods: Cargo[]) => goods.slice().sort((a, b) => a.rank - b.rank || b.rate - a.rate)
        .map(g => ({ ...g }));
      const outbound = queue(r.goods), inbound = queue(r.returns);
      const unsized = r.ships.filter(s => !s.holds).map(s => s.name);
      const needsTime = r.ships.some(s => !s.rt);
      function fill(name: string, type: string, kind: Load["kind"], minutes: number, size: number, count = 1) {
        function pack(pending: Cargo[], capacity:number) {
          const cargo: Manifest = [];
          let used = 0;
          for (const g of pending) {
            if (g.rate <= EPS || used >= capacity) continue;
            const slots = Math.min(capacity - used, cargoSlots(g.rate, minutes, tons));
            const amount = Math.min(slots * tons, g.rate * minutes);
            cargo.push({ good: g.good, tons: Math.ceil(amount - EPS), slots });
            g.rate -= count * amount / minutes;
            used += slots;
          }
          return { cargo, used };
        }
        // Leftovers are still aboard at pickup. Reserve every outbound
        // slot through the sale stop, even for a partially full stack.
        const out = pack(outbound,size);
        const back = pack(inbound,r.trader ? size-out.used : size);
        if (out.used || back.used) loads.push({ name, type, kind, minutes, holds: size, count, ...out,
          returnUsed: back.used, returnCargo: back.cargo });
      }
      function slotsLeft(minutes = estimate) {
        if (!minutes) return 0;
        const slots = (pending: Cargo[]) => pending.reduce((sum, g) =>
          sum + (g.rate > EPS ? cargoSlots(g.rate, minutes, tons) : 0), 0);
        const out = slots(outbound), back = slots(inbound);
        return r.trader ? out + back : Math.max(out, back);
      }
      const blocked = !!(unsized.length || r.unknown.length || (needsTime && !estimate));
      if (!blocked) {
        // Preserve measured speeds. Use assigned ships before drawing on
        // the shared idle pool, and size each group against remaining cargo.
        const groups = new Map<number, RouteShipRef[]>();
        for (const ship of r.ships) {
          const time = ship.rt || estimate!;
          if (!groups.has(time)) groups.set(time, []);
          groups.get(time)!.push(ship);
        }
        for (const [minutes, group] of [...groups].sort(([a], [b]) => a - b)) {
          const candidates = group.map(s => ({
            name: s.name, type: s.type || "", holds: s.holds!, cost: prices.get(norm(s.type)),
          }));
          for (const ship of selectShips(candidates, slotsLeft(minutes)))
            fill(ship.name, ship.type, "assigned", minutes, ship.holds);
        }
        for (const ship of selectShips(idle, slotsLeft())) {
          fill(ship.name, ship.type, "idle", estimate!, ship.holds);
          idle.splice(idle.indexOf(ship), 1);
        }
        const extra = sizes.get(norm(extraType));
        if (slotsLeft() && extra) {
          // Batch only identical full manifests. Stop at the first cargo
          // change on either side, including a partially filled return.
          while (slotsLeft()) {
            const repeats = [outbound, inbound].map(q => q.find(g => g.rate > EPS))
              .filter((g): g is Cargo => !!g)
              .map(g => Math.floor(g.rate * estimate! / (extra * tons)));
            fill(extraType, extraType, "extra", estimate!, extra, Math.max(1, Math.min(...repeats)));
          }
        }
      }
      const remaining = [...outbound, ...inbound].some(g => g.rate > EPS);
      const upkeepPerMinute = !blocked && !remaining && loads.length &&
        loads.every(l => prices.has(norm(l.type)))
        ? loads.reduce((sum, l) => sum + prices.get(norm(l.type))! * l.count, 0)
        : undefined;
      return { ...r, loads, unsized, needsTime, estimate, estimateText, upkeepPerMinute,
        needsEstimate: !blocked && remaining && !estimate };
    });
  return { plans, missing };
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
