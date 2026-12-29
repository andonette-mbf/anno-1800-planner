import { shipSocket } from "./items";
import { lapMinutes } from "./shipping";

// Only passive ship effects can be assumed to last for every crossing.
export const sailingGear = new Map((shipSocket("anno1800")?.items || []).flatMap(item => {
  const fx = item.fx || "";
  if (/when activated|duration:|cooldown:/i.test(fx)) return [];
  const speed = Number(fx.match(/Movement Speed:\s*([+-]\d+)%/i)?.[1] || 0);
  const loading = Number(fx.match(/Loading Speed:\s*([+-]\d+)%/i)?.[1] || 0);
  const slowdown = Number(fx.match(/Cargo Slowdown:\s*([+-]\d+)%/i)?.[1] || 0);
  return speed || loading || slowdown ? [[item.n, {speed, loading, slowdown, fx}] as const] : [];
}));

export function shipBonuses(items: string[]) {
  let speed = 0, loading = 0, slowdown = 0;
  for (const name of new Set(items)) {
    const item = sailingGear.get(name);
    if (!item) continue;
    speed += item.speed;
    loading += item.loading;
    slowdown += item.slowdown;
  }
  return { speed, loading, slowdown: Math.max(-100, slowdown) };
}

// A measured lap already includes gear. For a what-if comparison, use
// separate unmodified travel, cargo delay and port handling times.
export function pickupTime(actual: string, sailing: string, handling: string, delay: string, items: string[]) {
  if (actual.trim()) return lapMinutes(actual);
  const travel = lapMinutes(sailing);
  const dock = handling.trim() ? lapMinutes(handling) : 0;
  const cargo = delay.trim() ? lapMinutes(delay) : 0;
  if (!travel || dock === undefined || cargo === undefined) return;
  const b = shipBonuses(items);
  return (travel + cargo * (1 + b.slowdown / 100)) / (1 + b.speed / 100) + dock / (1 + b.loading / 100);
}

export function pickupOrder(rate: number, holds: number, slotTons: number, minutes?: number) {
  if (!(rate > 0 && holds > 0 && slotTons > 0)) return;
  const capacity = holds * slotTons;
  const required = minutes ? Math.ceil(rate * minutes - 1e-9) : slotTons;
  if (!Number.isSafeInteger(required)) return;
  const ships = Math.max(1, Math.ceil(required / capacity));
  const tons = Math.max(1, Math.ceil(required / ships));
  const slots = Array.from({length:Math.ceil(tons / slotTons)}, (_,i) => Math.min(slotTons, tons - i * slotTons));
  return { ships, tons, slots, interval: minutes ? minutes / ships : slotTons / rate,
    maxLap: capacity / rate };
}
