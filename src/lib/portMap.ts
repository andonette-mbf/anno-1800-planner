import type { Snapshot } from "./a7s";

type Passage = { to: number; hull: string; minutes: number; count: number };
export type SeedIsland = { file: string; x: number; y: number; size: number };
export type Port = {
  island?: SeedIsland;
  area: number; region: string; seed?: number;
  x: number; y: number; passages: Passage[];
};
export type NamedPort = Port & { name: string };

export function parsePort(port?: Port): Port | undefined {
  if (!port || !Number.isSafeInteger(port.area) || typeof port.region !== "string" ||
      !Number.isFinite(port.x) || !Number.isFinite(port.y) ||
      (port.seed != null && !Number.isSafeInteger(port.seed)) || !Array.isArray(port.passages)) return;
  const passages = port.passages.filter(p => p && Number.isSafeInteger(p.to) &&
    typeof p.hull === "string" && Number.isFinite(p.minutes) && p.minutes > 0 &&
    Number.isSafeInteger(p.count) && p.count > 0);
  const island = port.island;
  const mapped = island && typeof island.file === "string" && /^[a-z0-9_]+$/.test(island.file) &&
    [island.x, island.y, island.size].every(Number.isSafeInteger) && island.size > 0;
  return { ...(mapped && { island }), area: port.area, region: port.region, seed: port.seed, x: port.x, y: port.y, passages };
}

// Completed trades include sailing, queues and handling. Require a whole
// ordered circuit between calls at the same port. A missing stop (including
// an unobserved NPC visit) must never masquerade as a direct passage.
export function readPassages(snapshot: Snapshot) {
  const ports = new Map(snapshot.islands.map(i => [i.areaId, i.port]));
  const roster = new Map(snapshot.ships.map(s => [s.id, s]));
  for (const route of snapshot.routes) {
    const stops = route.stops.map(s => s.area);
    if (route.id == null || route.charter || stops.length < 2 || new Set(stops).size !== stops.length) continue;
    const ships = route.ships.map(id => roster.get(id));
    if (ships.some(s => !s)) continue;
    for (const ship of ships) {
      if (!ship || ships.filter(s => s?.guid === ship.guid).length !== 1) continue;
      const visits = (snapshot.visits.get(route.id) ?? []).filter(v => v.hull === ship.guid)
        .sort((a, b) => a.time - b.time);
      for (let j = 0; j < stops.length; j++) {
        const port = ports.get(stops[j]), to = stops[(j + 1) % stops.length];
        if (!port || !ports.get(to)) continue;
        const times: number[] = [];
        for (let i = 0; i + stops.length < visits.length; i++) {
          if (visits[i + stops.length].area !== stops[j] || !stops.every((_, k) =>
            visits[i+k].area === stops[(j+k) % stops.length] && visits[i+k+1].time > visits[i+k].time)) continue;
          times.push((visits[i+1].time - visits[i].time) / 60000);
        }
        const recent = times.slice(-5);
        if (recent.length) port.passages.push({ to, hull: ship.type, count: recent.length,
          minutes: recent.reduce((a,b) => a+b, 0) / recent.length });
      }
    }
  }
}

export function distance(a: Port, b: Port) {
  return a.region === b.region && a.seed === b.seed ? Math.hypot(a.x-b.x, a.y-b.y) : Infinity;
}

// Use direct two-way observations of the same hull class in this session
// for a rough distance scale. Never project a world crossing onto a region.
export function lapHint(ports: NamedPort[], a: NamedPort, b: NamedPort, hull: string) {
  const length = distance(a,b);
  if (!Number.isFinite(length) || !length) return;
  const scales: number[] = [];
  for (const p of ports) {
    if (!Number.isFinite(distance(p,a))) continue;
    for (const out of p.passages) {
      if (out.hull !== hull || p.area >= out.to) continue;
      const q = ports.find(t => t.area === out.to && Number.isFinite(distance(t,p)));
      const back = q?.passages.find(t => t.to === p.area && t.hull === hull);
      if (!q || !back || !distance(p,q)) continue;
      const minutes = out.minutes + back.minutes;
      if ((a.area === p.area && b.area === q.area) || (a.area === q.area && b.area === p.area))
        return { minutes, observed: true };
      scales.push(minutes / distance(p,q));
    }
  }
  if (!scales.length) return;
  scales.sort((x,y) => x-y);
  return { minutes: length * scales[Math.floor(scales.length/2)], observed: false };
}

// Shortest closed straight-line tour for up to ten pickups. For larger
// groups use nearest neighbour and label the result as approximate.
export function collectionLoop(home: NamedPort, pickups: NamedPort[]) {
  const stops = pickups.filter(p => p.area !== home.area && Number.isFinite(distance(home, p)));
  const approximate = stops.length > 10;
  const memo = new Map<number, { length: number; next: number }>();
  function solve(at: number, left: number): { length: number; next: number } {
    const key = left * 16 + at;
    const cached = memo.get(key);
    if (cached) return cached;
    const current = stops[at] ?? home;
    let best = { length: left ? Infinity : distance(current, home), next: -1 };
    for (let i = 0; i < stops.length; i++) {
      if (!(left & (1 << i))) continue;
      const length = distance(current, stops[i]) + solve(i, left ^ (1 << i)).length;
      if (length < best.length) best = { length, next: i };
    }
    memo.set(key, best);
    return best;
  }
  const path = [home];
  if (approximate) {
    const remaining = [...stops];
    while (remaining.length) {
      const from = path[path.length - 1];
      remaining.sort((a,b) => distance(from,a) - distance(from,b));
      path.push(remaining.shift()!);
    }
  } else {
    let at = stops.length, left = (1 << stops.length) - 1;
    while (left) {
      at = solve(at, left).next;
      path.push(stops[at]);
      left ^= 1 << at;
    }
  }
  path.push(home);
  const length = path.slice(1).reduce((sum, p, i) => sum + distance(path[i], p), 0);
  return { path, length, separate: stops.reduce((s,p) => s+2*distance(home,p),0), approximate };
}
