import { islandPaused } from "./islandSetup";
import type { LedgerRow } from "./ledger";
import type { RouteBoard, RouteLeg } from "./routes";
import type { CompanionData } from "./store";

export type RouteVisit = Pick<RouteLeg,"from" | "to"> & { ship?: { idx:number; name:string } };
type Priority = { island: string; rank: number; fraction: number };
export type SupplyAlert = Priority & (
  | { kind: "supply"; row: LedgerRow; risk: boolean }
  | { kind: "route"; leg: RouteLeg; reasons: string[] }
);

const norm = (name: string) => name.trim().toLowerCase();

// Rank actual losses before capacity risks at the same need level. Compare
// the fraction of local demand missing, not tonnes of unrelated goods.
// An overloaded hold is actionable even before the first timed round trip.
export function supplyAlerts(
  data: Pick<CompanionData,"islands" | "islandSetups">,
  ledgers: Record<string,LedgerRow[]>, board: RouteBoard,
  riskFor: (island:string, good:string) => string | undefined,
) {
  const active = data.islands.filter(n => !islandPaused(data.islandSetups[n]));
  const alerts: SupplyAlert[] = [];
  for (const island of active) {
    for (const row of ledgers[island] ?? []) {
      if (!row.res || row.traded || row.net >= -1e-9) continue;
      const risk = !!riskFor(island,row.name);
      alerts.push({ kind:"supply", island, row, risk,
        rank:risk ? -1 : 2 * (row.cat ?? 0),
        fraction: -row.net / Math.max(row.used,row.res) });
    }
  }
  for (const leg of board.legs) {
    const island = active.find(n=>norm(n) === norm(leg.to));
    if (!island) continue;
    const reasons = leg.notes.filter(n=>n.kind === "short" || n.kind === "overloaded").map(n=>n.text);
    if (!reasons.length) continue;
    let rank = 9;
    for (const g of leg.goods) {
      const row = ledgers[island]?.find(r=>norm(r.name) === norm(g.good));
      if (row?.res && !row.traded) rank = Math.min(rank,1 + 2 * (row.cat ?? 0));
      else if (g.urgency !== "build") rank = Math.min(rank,7);
    }
    const fraction = leg.untimed.length || !leg.needed ? 0 : Math.max(0,1-leg.capacity/leg.needed);
    alerts.push({kind:"route", island, leg, reasons, rank, fraction});
  }
  return alerts.sort((a,b)=>a.rank-b.rank || b.fraction-a.fraction || a.island.localeCompare(b.island));
}
