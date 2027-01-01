import type { SaveRoute, Snapshot, Visit } from "./a7s";
import type { IslandMatch } from "./a7sMerge";

// Each duration must come from two calls in ONE save. Never count a gap
// between files as a slow lap. The opening receipt alone gives no rate.
type Interval = { end: number; ms: number; tons: number[] };
type Port = { area: number; name: string; clock: boolean; goods: string[]; intervals: Interval[] };
export type TradeSample = { signature: string; tick: number; shared: boolean; ports: Port[] };
const limit = 20;

export function measureTrade(snapshot: Snapshot, matches: IslandMatch[], route: SaveRoute,
  shipId?: string, previous?: TradeSample): TradeSample | undefined {
  if (route.id === undefined) return;
  const history = snapshot.visits.get(route.id);
  if (!history?.length) return;
  const hulls = route.ships.map(id => snapshot.ships.find(s => s.id === id)?.guid);
  const hull = shipId ? snapshot.ships.find(s => s.id === shipId)?.guid : undefined;
  const shared = route.ships.length > 1 && (!hull || hulls.includes(undefined) || hulls.filter(g => g === hull).length > 1);
  const signature = JSON.stringify([snapshot.seed, route.id, route.ships, hull, route.stops]);
  const tick = snapshot.tick ?? 0;
  // History is scoped to this tracker save, world, itinerary and assignment.
  // A rollback must not carry any visits forward from the abandoned future.
  const prior = snapshot.seed !== undefined && tick && previous?.signature === signature &&
    previous.tick <= tick ? previous.ports : [];
  const owned = new Map(matches.map(m => [m.source.areaId, m.target]));
  const ports: Port[] = [];
  for (const area of new Set(route.stops.map(s => s.area))) {
    const name = owned.get(area);
    if (!name) continue;
    const calls = new Map<number, Visit>();
    for (const v of history) {
      if (v.area !== area || (hull && v.hull !== hull)) continue;
      calls.set(v.time, v);
    }
    const visits = [...calls.values()].sort((a, b) => a.time - b.time);
    if (!visits.length) continue;
    const stops = route.stops.filter(s => s.area === area);
    const goods = [...new Set(stops.flatMap(s => s.unload))];
    const old = prior.find(p => p.area === area);
    const byEnd = new Map<number, Interval>();
    for (const interval of old?.intervals ?? []) {
      if (interval.end <= visits[0].time && interval.ms) byEnd.set(interval.end, interval);
    }
    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      const ms = i ? v.time - visits[i - 1].time : byEnd.get(v.time)?.ms ?? 0;
      if (ms || visits.length === 1) byEnd.set(v.time, { end: v.time, ms, tons: goods.map(g => v.delivered[g] ?? 0) });
    }
    // A second call at the same island within one circuit is not a lap.
    const clock = !shared && !!(hull || route.charter) && stops.length === 1;
    ports.push({ area, name, clock, goods, intervals: [...byEnd.values()].slice(-limit) });
  }
  if (ports.length) return { signature, tick, shared, ports };
}

type Lap = { port: string; mean: number; min: number; max: number; count: number; baseline: number; total: number };

// Pick one clock with the most recent evidence. Don't count a lap at both
// ends. Keep a longer baseline alongside the last five measured intervals.
export function lapEstimate(sample?: TradeSample) {
  let lap: Lap | undefined;
  let last = -1;
  for (const port of sample?.ports ?? []) {
    if (!port.clock || sample?.shared) continue;
    const all = port.intervals.filter(i => i.ms > 0);
    const recent = all.slice(-5);
    const count = recent.length;
    if (!count) continue;
    const end = recent[count - 1].end;
    if (lap && (count < lap.count || (count === lap.count && end <= last))) continue;
    const gaps = recent.map(i => i.ms / 60000);
    const average = (rows: Interval[]) => rows.reduce((sum, i) => sum + i.ms, 0) / rows.length / 60000;
    lap = { port: port.name, mean: average(recent), min: Math.min(...gaps), max: Math.max(...gaps),
      count, baseline: average(all), total: all.length };
    last = end;
  }
  return lap;
}

export function deliveries(sample: TradeSample) {
  return sample.ports.flatMap(port => {
    const recent = port.intervals.filter(i => i.ms > 0).slice(-5);
    const minutes = recent.reduce((n, i) => n + i.ms, 0) / 60000;
    const rows = recent.length ? recent : port.intervals.slice(-1);
    return port.goods.map((good, i) => ({
      port: port.name, good, minutes, tons: rows.reduce((n, row) => n + row.tons[i], 0),
    }));
  });
}

export function parseTradeSample(raw: unknown): TradeSample | undefined {
  if (!raw || typeof raw !== "object") return;
  const { signature, tick, shared, ports } = raw as TradeSample;
  if (typeof signature !== "string" || !Number.isSafeInteger(tick) || !Array.isArray(ports)) return;
  const valid: Port[] = [];
  for (const p of ports) {
    if (!p || typeof p.name !== "string" || !Number.isSafeInteger(p.area) ||
        !Array.isArray(p.goods) || !p.goods.every(g => typeof g === "string") || !Array.isArray(p.intervals)) return;
    const intervals: Interval[] = [];
    for (const i of p.intervals.slice(-limit)) {
      if (!i || !Number.isSafeInteger(i.ms) || i.ms < 0 || !Number.isSafeInteger(i.end) ||
          !Array.isArray(i.tons) || i.tons.length !== p.goods.length ||
          !i.tons.every(t => Number.isSafeInteger(t) && t >= 0)) return;
      intervals.push({ end: i.end, ms: i.ms, tons: i.tons });
    }
    valid.push({ area: p.area, name: p.name, clock: p.clock === true, goods: p.goods, intervals });
  }
  if (valid.length) return { signature, tick, shared: !!shared, ports: valid };
}
