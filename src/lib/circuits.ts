import type { LedgerRow } from "./ledger";
import { balance, protectedStock, type Stock } from "./stock";

type Amount = number | undefined;
export type Call = {
  name: string;
  free?: number;
  targetRoom?: number;
  limit?: number; // Optional manual unload cap per ship, across dedicated slots.
  demand: number;
};
export type Fleet = { ships: number; slots: number; tons: number; lap?: number; interval?: number };
const min = (a: Amount, b: Amount) => a === 0 || b === 0 ? 0 :
  a == null || b == null ? undefined : Math.min(a,b);
const minus = (a: Amount, b: Amount) => a == null || b == null ? undefined : a - b;
const sum = (values: Amount[]) => values.reduce<Amount>((a,b) =>
  a == null || b == null ? undefined : a + b, 0);

// A snapshot in arrival order. Never credit future production, consumption
// or a planned feeder. Unknown earlier calls make later cargo conditional.
export function circuit(fleet: Fleet, available: Amount, calls: Call[], carry: number[] = []) {
  const { ships, slots, tons, lap, interval } = fleet;
  const space = calls.map(c => c.free);
  let stock = available;
  const trips = Array.from({ length: ships }, (_, ship) => {
    const limits = calls.map(c => c.limit ?? Infinity);
    return Array.from({ length: slots }, (_, slot) => {
      const aboard = carry[ship * slots + slot] ?? 0;
      const load = min(tons - aboard, stock);
      stock = minus(stock, load);
      let left: Amount = load == null ? undefined : aboard + load;
      const drops = calls.map((_, i) => {
        const drop = min(left, min(space[i], limits[i]));
        space[i] = minus(space[i], drop);
        left = minus(left, drop);
        if (drop != null) limits[i] -= drop;
        return drop;
      });
      return { aboard, load, drops, left, topUp: minus(tons, left) };
    });
  });
  const gap = lap ? lap / ships : undefined;
  const ceiling = gap ? slots * tons / gap : undefined;
  const needed = lap && interval ? Math.ceil(lap / interval) : undefined;
  let upstream = 0;
  const stops = calls.map((c,i) => {
    const delivered = sum(trips.flat().map(slot => slot.drops[i]));
    const exposed = i > 0 && c.demand > 0 && (ceiling == null || upstream + c.demand > ceiling + 1e-9);
    upstream += c.demand;
    return { ...c, delivered, exposed, overTarget: delivered != null &&
      c.targetRoom != null && delivered > c.targetRoom };
  });
  const delivered = sum(stops.map(s => s.delivered));
  const efficiency = lap && delivered != null ? delivered / (lap * ships) : undefined;
  return { trips, stops, stock, gap, needed, ceiling, delivered, efficiency, demand: upstream };
}

export function pickup(good: string, row: LedgerRow | undefined, s: Stock, gap?: number) {
  const b = balance(good,row,s);
  // 'used' already includes recorded exports. Protect that consumption until
  // the next visit. Trader loads and one-off commitments are added just once.
  const use = (row?.used ?? 0) + (s.sales === "both" || s.sales === "harbour" ? s.harbour ?? 0 : 0);
  const keep = protectedStock(s, Math.ceil(use * (gap ?? 0)));
  const blocked = b.policy === "local" || b.policy === "sell" || !!row?.traded;
  const available = blocked || (s.stock != null && s.stock <= keep) || b.low || (b.remaining != null && b.remaining < -1e-9) ? 0 :
    b.available == null || (use > 0 && !gap) ? undefined : Math.max(0,s.stock! - keep);
  return { keep, available, blocked, rate: b.remaining, counted: s.stock };
}

// Only confirmed storage at the hub can supply its outgoing ships. A deficit
// here is precisely why a feeder may be needed, so reserve it for one interval.
export function staging(good: string, row: LedgerRow | undefined, s: Stock, gap?: number) {
  const b = balance(good,row,s);
  const p = pickup(good,row,s,gap);
  const keep = Math.max(p.keep,s.target ?? 0);
  const available = p.blocked || (s.stock != null && s.stock <= keep) ? 0 :
    b.available == null || (!gap && (row?.used || b.sold)) ? undefined : s.stock! - keep;
  return { ...p, keep, available };
}

// A manual estimate can fill a missing measurement but cannot release
// protected stock or override an existing sale or local-only policy.
export function measured(p: ReturnType<typeof pickup>, count?: number) {
  if (count == null) return p;
  const bound = p.counted == null ? Infinity : Math.max(0,p.counted-p.keep);
  return { ...p, available: Math.min(count,p.available ?? bound) };
}

export function distributionAdvice(source: string, good: string, calls: Call[]) {
  if (!calls.length) return "Keep " + good + " at " + source + " until another island needs it.";
  if (calls.length === 1) return "Try a direct run from " + source + " to " + calls[0].name +
    " first. A transfer adds a second loading stop.";
  const demand = calls.reduce((n,c) => n + c.demand,0);
  const main = calls.find(c => c.demand > demand / 2);
  if (main) return main.name + " needs most of the ongoing supply. Test a direct run for it and protect later stops separately.";
  return "Try loading " + good + " at " + source +
    " and visiting the stops in order. Compare a transfer hub only if it shortens onward trips or consolidates loads.";
}
