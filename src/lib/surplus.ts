import { planningRegion } from "./empire";
import { suggestTrades, type LedgerRow, type TradeFlow } from "./ledger";
import { balance, defaultPolicy, spareRate, type Stock } from "./stock";
import type { CompanionData } from "./store";

type Ledgers = Record<string, LedgerRow[]>;
type Snapshot = Pick<CompanionData, "islands" | "islandSetups" | "islandRegions">;
export type Offer = { from: string; to: string; tons?: number; free?: number; room?: number; reason: string };

export function stockFor(d: Snapshot, name: string, good: string): Stock | undefined {
  return d.islandSetups[name]?.stocks?.[good];
}

// Recurring rates feed the existing matching engine. Keep negative balances
// intact: unrecorded sales must never generate fictitious resident shortages.
export function surplusTrades(d: Snapshot, ledgers: Ledgers, flows: TradeFlow[]) {
  const adjusted: Ledgers = {};
  for (const [island, rows] of Object.entries(ledgers)) {
    adjusted[island] = rows.map(r => {
      const s = stockFor(d, island, r.name);
      if (r.net <= 0) return r;
      const policy = s?.policy ?? defaultPolicy(r.name);
      return { ...r, net: policy === "share" ? spareRate(r, s) : 0 };
    });
  }
  return suggestTrades(adjusted, flows);
}

export function warning(good: string, row: LedgerRow | undefined, s: Stock) {
  const b = balance(good, row, s);
  if (b.low) return "Below protected stock by " + (b.keep - s.stock!) + " t. Hold outgoing loads.";
  if (s.sales && b.sold == null) return "Check sale quantities and the trader’s full lap before committing stock.";
  if (b.sold && b.remaining! < -1e-9)
    return "Sales exceed spare output by " + Number((b.sold - Math.max(0, b.net)).toFixed(3)) + " t/min. Reduce sales before loading.";
  if (b.policy === "local" && row?.exp?.some(e => e.tpm > 0)) return "An existing route still exports this local good. Check its load order.";
}

// Allocate one snapshot across the whole save, not once per source card.
// Keep both a remaining source budget and a remaining destination budget.
// A conditional earlier stop has first claim, so later stops cannot be
// promised its cargo. Nothing here records a shipment or alters a ledger.
export function allocateStock(d: Snapshot, ledgers: Ledgers, good: string): Offer[] {
  const ports = d.islands.map(name => {
    const setup = d.islandSetups[name];
    const s = stockFor(d, name, good);
    const row = ledgers[name]?.find(r => r.name === good);
    const region = planningRegion(d.islandRegions[name]);
    const capital = !!region && setup?.capitalFor === region;
    const site = setup?.responsibilities?.includes("construction");
    const demand = !!row && !row.traded && row.net < -1e-9;
    const b = balance(good, row, s);
    return { name, s, row, region, capital, site, demand, ...b };
  });
  const offers: Offer[] = [];
  const destinations = ports.filter(p => p.room !== 0)
    .sort((a,b) => (a.s?.priority ?? Infinity) - (b.s?.priority ?? Infinity) ||
      Number(b.capital) - Number(a.capital) || Number(b.demand) - Number(a.demand));
  const sources = ports.filter(p => (p.policy === "build" || p.policy === "share") &&
    !p.demand && !p.row?.traded && !(p.s?.target != null && p.room !== 0) && (p.net > 1e-9 || (p.s?.stock ?? 0) > 0) &&
    p.available !== 0 && !(p.remaining != null && p.remaining < -1e-9) && !p.low)
    .sort((a,b) => (b.available ?? -1) - (a.available ?? -1) || b.net - a.net);
  const received = new Set<string>();
  const sent = new Set<string>();
  for (const src of sources) {
    if (received.has(src.name)) continue;
    let left = src.available;
    for (const dest of destinations) {
      if (src === dest || dest.room === 0 || sent.has(dest.name) || left === 0) continue;
      const project = src.policy === "build" && (dest.site || dest.capital) && src.region && src.region === dest.region;
      if (!project && !dest.demand && dest.s?.target == null && !dest.s?.priority) continue;
      if (dest.row?.traded && !dest.s?.priority && dest.s?.target == null) continue;
      const tons = left == null || dest.room == null ? undefined : Math.min(left, dest.room);
      const reason = dest.s?.priority ? "Priority " + dest.s.priority :
        project ? dest.capital ? "Regional capital" : "Construction site" :
        dest.demand ? "Local shortfall" : "Stock target";
      offers.push({ from: src.name, to: dest.name, tons, free: dest.free, room: dest.room, reason });
      received.add(dest.name);
      sent.add(src.name);
      if (tons == null) {
        // An unknown amount also leaves this destination's outstanding
        // request uncertain for any other source.
        dest.room = undefined;
        dest.free = undefined;
        left = undefined;
      } else {
        left = left! - tons;
        dest.room = dest.room! - tons;
        dest.free = dest.free! - tons;
      }
    }
  }
  return offers;
}
