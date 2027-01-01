import type { LedgerRow } from "./ledger";

export const policies = {
  share: "Share against demand",
  build: "Supply construction sites",
  local: "Keep local",
  sell: "Sell excess locally",
};
export type Policy = keyof typeof policies;
export const materials = ["Timber", "Bricks", "Steel Beams", "Windows"];
export function defaultPolicy(good: string): Policy {
  if (materials.includes(good)) return "build";
  if (good === "Soap" || good === "Beer") return "local";
  if (good === "Work Clothes" || good === "Sails") return "sell";
  return "share";
}

export const sales = {
  none: "No extra sales",
  harbour: "Harbour sales",
  trader: "Eli or another trader",
  both: "Harbour and trader",
};
export type Stock = {
  policy?: Policy;
  stock?: number;
  observed?: number;
  reserve?: number;
  committed?: number;
  capacity?: number;
  target?: number;
  priority?: number;
  sales?: keyof typeof sales;
  harbour?: number;
  trader?: number;
  lap?: number;
};
export type Stocks = Record<string, Stock>;
const numbers = ["stock", "reserve", "committed", "capacity", "target", "priority", "harbour", "trader", "lap"] as const;
export function parseStocks(value: unknown): Stocks | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const result: Stocks = {};
  for (const [good, raw] of Object.entries(value)) {
    if (!good.trim() || Object.prototype.hasOwnProperty.call(Object.prototype, good) ||
        !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const s = raw as Stock;
    const entry: Stock = {};
    if (s.policy && Object.prototype.hasOwnProperty.call(policies, s.policy)) entry.policy = s.policy;
    if (s.sales && Object.prototype.hasOwnProperty.call(sales, s.sales)) entry.sales = s.sales;
    for (const k of numbers) {
      const n = s[k];
      if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1e9) continue;
      if (k !== "harbour" && k !== "lap" && !Number.isInteger(n)) continue;
      if ((k === "lap" || k === "priority") && !n) continue;
      entry[k] = n;
    }
    if (entry.stock != null && typeof s.observed === "number" && s.observed > 0 && s.observed <= 8640000000000000)
      entry.observed = s.observed;
    if (Object.keys(entry).length) result[good] = entry;
  }
  if (Object.keys(result).length) return result;
}

// Live ledger rates already include Docklands, island links and ship cargo.
// These commitments cover only additional sales outside that ledger.
export function saleRate(s: Stock): number | undefined {
  if (!s.sales) return;
  const harbour = s.sales === "harbour" || s.sales === "both" ? s.harbour : 0;
  const trader = s.sales === "trader" || s.sales === "both" ? s.trader : 0;
  if (harbour == null || trader == null || (trader > 0 && !s.lap)) return;
  return harbour + (trader ? trader / s.lap! : 0);
}

export function protectedStock(s: Stock, automatic = 0) {
  const sale = s.sales === "trader" || s.sales === "both" ? s.trader ?? 0 : 0;
  return Math.max(automatic, s.reserve ?? 0) + (s.committed ?? 0) + sale;
}

export function balance(good: string, row?: LedgerRow, s: Stock = {}) {
  const policy = s.policy ?? defaultPolicy(good);
  const net = row?.net ?? 0;
  const sold = saleRate(s);
  const remaining = sold == null ? undefined : net - sold;
  const keep = protectedStock(s);
  const low = s.stock != null && s.stock < keep;
  const available = s.stock == null || s.reserve == null || s.committed == null || remaining == null
    ? undefined : Math.max(0, s.stock - keep);
  const free = s.capacity == null || s.stock == null ? undefined : Math.max(0, s.capacity - s.stock);
  const full = s.capacity === 0 || (s.target != null && (s.stock ?? 0) >= s.target);
  const room = full ? 0 : free == null ? undefined : Math.min(free, Math.max(0, (s.target ?? s.capacity!) - s.stock!));
  return { policy, net, sold, remaining, keep, low, available, free, room };
}

// Existing saves still have rate estimates without any warehouse observations.
// A recorded but incomplete sale must never become a zero-cost commitment.
export function spareRate(row: LedgerRow, s?: Stock) {
  if (!s) return Math.max(0, row.net);
  const b = balance(row.name, row, s);
  return b.low || b.policy !== "share" ? 0 : Math.max(0, b.remaining ?? 0);
}
