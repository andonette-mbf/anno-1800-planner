import { prefersLocal } from "./localSupply";
import { centralHub, destination, exportSpare, usePoolFor } from "./distribution";
import { planningRegion } from "./empire";
import { suggestTrades, type LedgerRow, type TradeFlow } from "./ledger";
import { balance, defaultPolicy, spareRate, type Stock } from "./stock";
import type { CompanionData } from "./store";

type Ledgers = Record<string, LedgerRow[]>;
type Snapshot = Pick<CompanionData, "islands" | "islandSetups" | "islandRegions" | "goodsPlans">;

// Local surplus decisions still allow shipments that fill a real shortfall.
function localExcess(d: Snapshot, good: string) {
  const plan = d.goodsPlans?.[good];
  return plan?.action === "Passive sale" || plan?.action === "Discard" || plan?.action === "Keep locally" ||
    (plan?.action === "Sell" && !plan.hubId);
}
export type Offer = { from: string; to: string; tons?: number; free?: number; room?: number; reason: string };

export function stockFor(d: Snapshot, name: string, good: string): Stock | undefined {
  const stock = d.islandSetups[name]?.stocks?.[good];
  if (!destination(d, good)) return stock;
  if (d.islandSetups[name]?.keepLocal?.includes(good)) return { ...stock, policy: "local" };
  return stock?.policy ? stock : { ...stock, policy: "share" };
}

// Net includes deliveries. Only the hub relays incoming cargo to other islands.
export function localSurplus(row: LedgerRow) {
  const incoming = (row.imp ?? []).reduce((n,x) => n + x.tpm, row.dockIn ?? 0);
  return row.traded ? 0 : Math.max(0,row.net - incoming);
}

// A policy default alone is not a recorded stock plan with unknown sales.
export function shareableRate(d: Snapshot, island: string, row: LedgerRow) {
  const s = stockFor(d, island, row.name);
  if ((s?.policy ?? defaultPolicy(row.name)) !== "share") return 0;
  const hub = destination(d,row.name);
  const supply = hub && island !== hub ? { ...row, net: localSurplus(row) } : row;
  return spareRate(supply, d.islandSetups[island]?.stocks?.[row.name] ? s : undefined);
}

// Recurring rates feed the existing matching engine. Keep negative balances
// intact: unrecorded sales must never generate fictitious resident shortages.
export function surplusTrades(d: Snapshot, ledgers: Ledgers, flows: TradeFlow[]) {
  const adjusted: Ledgers = {};
  for (const [island, rows] of Object.entries(ledgers)) {
    adjusted[island] = rows.filter(r=>r.net>=0 || !prefersLocal(d,island,r)).map(r => {
      if (r.net <= 0) return r;
      return { ...r, net: shareableRate(d, island, r) };
    });
  }
  if (!centralHub(d)) return suggestTrades(adjusted, flows);
  // Offer each spare rate once. Even without a current shortage, a
  // designated good has a destination. Never suggest reversing a link.
  const direct = Object.fromEntries(Object.entries(adjusted).map(([name, rows]) =>
    [name, rows.filter(r => {
      const hub = destination(d, r.name);
      return !hub || localExcess(d,r.name) || (r.net < 0 ? usePoolFor(d,name,r.name) : name === hub);
    })]));
  const ideas = suggestTrades(direct, flows);
  for (const [from, rows] of Object.entries(adjusted)) {
    for (const r of rows) {
      if (r.net <= 1e-9 || r.traded) continue;
      const to = destination(d, r.name);
      if (localExcess(d,r.name) || !to || from === to || !usePoolFor(d,to,r.name)) continue;
      const pair = [from, to].map(n => n.toLowerCase());
      if (flows.some(f => f.good.toLowerCase() === r.name.toLowerCase() &&
        pair.includes(f.from.toLowerCase()) && pair.includes(f.to.toLowerCase()))) continue;
      ideas.push({ from, to, good: r.name, tpm: r.net });
    }
  }
  return ideas;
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
  const hub = destination(d, good);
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
      const feeder = hub && src.name !== hub;
      if (hub && (!usePoolFor(d,dest.name,good) || (feeder && dest.name !== hub))) continue;
      const project = src.policy === "build" && (dest.site || dest.capital) && src.region && src.region === dest.region;
      if (!feeder && !project && !dest.demand && dest.s?.target == null && !dest.s?.priority) continue;
      if (dest.row?.traded && !dest.s?.priority && dest.s?.target == null) continue;
      const tons = left == null || dest.room == null ? undefined : Math.min(left, dest.room);
      const reason = feeder ? "Central distribution" : dest.s?.priority ? "Priority " + dest.s.priority :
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

// Cargo preview only. Allocate potential feeder arrivals once, after the
// hub's own deficit and sales. Existing deliveries are already in the ledger.
export function projectedCargo(d: Snapshot & Pick<CompanionData,"islandLinks">, ledgers: Ledgers, suggestions: ReturnType<typeof surplusTrades>) {
  if (!centralHub(d)) return suggestions;
  const result = [...suggestions];
  const supply = new Map<string, number>();
  for (const s of suggestions) {
    if (!localExcess(d,s.good) && s.to === destination(d,s.good)) supply.set(s.good,(supply.get(s.good) ?? 0) + s.tpm);
  }
  for (const [good, incoming] of supply) {
    const hub = destination(d,good)!;
    const row = ledgers[hub]?.find(r => r.name === good);
    const stock = d.islandSetups[hub]?.stocks?.[good];
    const b = balance(good,row,stockFor(d,hub,good));
    if (!exportSpare(d,hub,good) || b.low || b.policy !== "share" || (stock && b.sold == null)) continue;
    let left = incoming + Math.min(0,b.net - (b.sold ?? 0));
    const gaps = d.islands.flatMap(to => {
      const r = ledgers[to]?.find(x => x.name === good);
      if (!usePoolFor(d,to,good) || !r || prefersLocal(d,to,r) || r.traded || r.net >= -1e-9 || to === hub || r.exp?.some(e => e.to === hub)) return [];
      const linked = r.imp?.find(i => i.from === hub);
      const limit = d.islandLinks.find(l => l.good === good && l.from === hub && l.to === to)?.tpm;
      const proposed = result.find(s => s.from === hub && s.to === to && s.good === good);
      const gap = Math.min(-r.net,(limit ?? Infinity) - (linked?.tpm ?? 0)) - (proposed?.tpm ?? 0);
      return [{to, gap, linked, proposed}];
    }).sort((a,b) => Number(!!b.linked) - Number(!!a.linked) || b.gap - a.gap);
    for (const {to, gap, proposed} of gaps) {
      const tpm = Math.min(gap,left);
      if (tpm <= 1e-9) continue;
      if (proposed) result[result.indexOf(proposed)] = {...proposed,tpm:proposed.tpm + tpm};
      else result.push({from:hub,to,good,tpm});
      left -= tpm;
    }
  }
  return result;
}
