import { protectedStock, type Stocks } from "./stock";
import type { LedgerRow, TradeSuggestion } from "./ledger";
import type { RouteBoard, RouteShipRef } from "./routes";
import type { ShipItem } from "./store";

const EPS = 1e-9;
const norm = (s = "") => s.trim().toLowerCase();
export const cargoSlots = (rate: number, minutes: number, tons: number) =>
  Math.max(0, Math.ceil(rate * minutes / tons - EPS));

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
interface Load {
  name: string;
  type: string;
  kind: "assigned" | "idle" | "extra";
  minutes: number;
  holds: number;
  used: number;
  count: number;
  cargo: { good: string; tons: number; slots: number }[];
}

interface Inputs {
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
    if (!size || !s.type || s.from || s.to || s.cargo?.length || !["", "idle"].includes(norm(s.doing))) return [];
    return [{ name: s.name, type: s.type, holds: size, cost: prices.get(norm(s.type)) ?? Infinity }];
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
    const r = run(leg.from, leg.to);
    r.ships = leg.ships;
    for (const g of leg.goods) {
      if (g.tpm == null) r.unknown.push(g.good);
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

  // Largest flows first. A ship is reserved at most once across the network.
  const volume = (r: Run) => r.goods.reduce((n, g) => n + g.rate, 0);
  const plans = [...runs.values()].filter(r => r.goods.length || r.unknown.length)
    .sort((a, b) => volume(b) - volume(a) || a.id.localeCompare(b.id))
    .map(r => {
      const loads: Load[] = [];
      const estimate = lapMinutes(estimates[r.id] || "");
      const pending = r.goods.slice().sort((a, b) => a.rank - b.rank || b.rate - a.rate)
        .map(g => ({ ...g }));
      const unsized = r.ships.filter(s => !s.holds).map(s => s.name);
      const needsTime = r.ships.some(s => !s.rt);
      function fill(name: string, type: string, kind: Load["kind"], minutes: number, size: number, count = 1) {
        const load: Load = { name, type, kind, minutes, holds: size, used: 0, count, cargo: [] };
        for (const g of pending) {
          if (g.rate <= EPS || load.used >= size) continue;
          const slots = Math.min(size - load.used, cargoSlots(g.rate, minutes, tons));
          const amount = Math.min(slots * tons, g.rate * minutes);
          load.cargo.push({ good: g.good, tons: Math.ceil(amount - EPS), slots });
          g.rate -= amount / minutes;
          load.used += slots;
        }
        if (load.used) loads.push(load);
      }
      const slotsLeft = () => estimate ? pending.reduce((sum, g) =>
        sum + cargoSlots(g.rate, estimate, tons), 0) : 0;
      const blocked = !!(unsized.length || r.unknown.length || (needsTime && !estimate));
      if (!blocked) {
        const time = (s: RouteShipRef) => s.rt || estimate!;
        // Assign the fastest slots first and repack cargo across this run.
        for (const ship of [...r.ships].sort((a, b) => time(a) - time(b) || b.holds! - a.holds!))
          fill(ship.name, ship.type || "", "assigned", time(ship), ship.holds!);
        while (idle.length && slotsLeft()) {
          const need = slotsLeft();
          idle.sort((a, b) => Math.min(need, b.holds) - Math.min(need, a.holds) ||
            a.cost - b.cost || a.holds - b.holds);
          const ship = idle.shift()!;
          fill(ship.name, ship.type, "idle", estimate!, ship.holds);
        }
        const extra = sizes.get(norm(extraType));
        if (slotsLeft() && extra) {
          // Group identical full ships without looping over arbitrary quantities.
          // The remaining mixed loads each have their own per-ship manifest.
          const full = extra * tons;
          for (const g of pending) {
            const count = Math.floor(g.rate * estimate! / full);
            if (count <= 0) continue;
            loads.push({ name: extraType, type: extraType, kind: "extra", minutes: estimate!,
              holds: extra, used: extra, count, cargo: [{ good: g.good, tons: full, slots: extra }] });
            g.rate -= count * full / estimate!;
          }
          const remaining = Math.ceil(slotsLeft() / extra);
          for (let i = 0; i < remaining; i++) fill(extraType, extraType, "extra", estimate!, extra);
        }
      }
      return { ...r, loads, unsized, needsTime, estimate,
        needsEstimate: !blocked && pending.some(g => g.rate > EPS) && !estimate };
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
      for (const l of p.loads) if (l.cargo.some(c => norm(c.good) === norm(good)))
        minutes = Math.max(minutes, l.minutes);
    }
    minutes = reserveMinutes ?? minutes;
    const saved = port ? setups?.[port]?.stocks?.[good] : undefined;
    return { local, minutes, keep: protectedStock(saved ?? {}, Math.max(0, Math.ceil(local * minutes - EPS))) };
  };
  const goods = run.goods.map(g => ({
    ...g, source: stock(run.from, g.good), destination: stock(run.to, g.good),
  }));
  const loads = run.loads.map(load => {
    let slot = 0;
    const slots = load.cargo.flatMap(c => Array.from({ length: c.slots }, (_, i) => ({
      slot: ++slot, good: c.good, tons: Math.min(slotTons, c.tons - i * slotTons),
    })));
    return { ...load, slots };
  });
  const ships = loads.reduce((sum, l) => sum + l.count, 0);
  const common = loads.length && loads.every(l => l.minutes === loads[0].minutes) ? loads[0].minutes : undefined;
  return { goods, loads, ships, spacing: common && ships > 1 ? common / ships : undefined };
}
