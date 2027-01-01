import { measureTrade } from "./tradeHistory";
import { GAME_CONTENT } from "./games";
import type { SaveRoute, Snapshot } from "./a7s";
import type { IslandMatch } from "./a7sMerge";
import type { CompanionData, ShipItem, TradeLink } from "./store";

const key = (l: TradeLink) => JSON.stringify([l.from, l.to, l.good]).toLowerCase();

// Routes loop. Resolve an unload against the nearest earlier pickup of the
// same product, including a pickup before the end of the previous lap.
// Keep external stops in the itinerary, never invent production at an NPC.
export function itinerary(snapshot: Snapshot, matches: IslandMatch[], route: SaveRoute) {
  const owned = new Map(matches.map(m => [m.source.areaId, m.target]));
  const stops = route.stops.map(s => owned.get(s.area) || snapshot.ports[s.area] || "Area " + s.area);
  const legs: TradeLink[] = [];
  const last = new Map<string, number>();
  for (const stop of route.stops) for (const good of stop.load) last.set(good, stop.area);
  for (const stop of route.stops) {
    const to = owned.get(stop.area);
    for (const good of stop.unload) {
      const from = owned.get(last.get(good) ?? -1);
      if (from && to && from !== to && !good.startsWith("Product #")) legs.push({ from, to, good });
    }
    for (const good of stop.load) last.set(good, stop.area);
  }
  const title = [route.name, stops.join(" → ")].filter(Boolean).join(" · ");
  const cargo = [...new Set(route.stops.flatMap(s => s.load))];
  return { title, legs, cargo };
}

// Imported hulls keep their permanent game ID through a rename. A manually
// entered ship can be adopted by name once. Never use a display name to
// merge two distinct IDs, or create a fake owned hull for a charter.
export function mergeFleet(d: CompanionData, matches: IslandMatch[], snapshot: Snapshot): CompanionData {
  const islandItems = { ...d.islandItems };
  for (const { target, source } of matches) {
    const row = { ...islandItems[target] };
    for (const socket of ["tu", "th", "hm", "al"]) delete row[socket];
    islandItems[target] = { ...row, ...source.items };
  }

  const ships = [...d.ships];
  const incoming = new Set(snapshot.ships.map(s => s.id));
  for (const source of snapshot.ships) {
    let at = ships.findIndex(s => s.a7sId === source.id);
    if (at < 0) at = ships.findIndex(s => !s.a7sId && s.name.toLowerCase() === source.name.toLowerCase());
    const ship: ShipItem = { ...ships[at], name: source.name, type: source.type, a7sId: source.id };
    ship.at = GAME_CONTENT.anno1800.regionLabels[source.region];
    if (source.items.length) ship.items = source.items;
    else delete ship.items;
    if (at < 0) ships.push(ship);
    else ships[at] = ship;
  }
  if (!snapshot.hasRoutes) return { ...d, ships, islandItems };

  const links = d.islandLinks.filter(l => !l.a7sVia);
  const seen = new Set(links.map(key));
  const assigned = new Set<string>();
  const old = new Map(d.islandLinks.map(l => [key(l), l]));
  for (const route of snapshot.routes) {
    if (!route.ships.length) continue;
    const { title, legs, cargo } = itinerary(snapshot, matches, route);
    const carriers = route.charter ? [] : ships.filter(s => s.a7sId && route.ships.includes(s.a7sId));
    const first = legs[0];
    // The editable fleet row holds one directional run. Additional legs
    // live as links so they don't multiply the hull or its capacity.
    for (const hull of carriers) {
      const i = ships.indexOf(hull);
      assigned.add(hull.a7sId!);
      const ship = { ...hull, a7sRoute: title, doing: first ? "Trade route" : "External trade" };
      delete ship.via;
      delete ship.laps;
      const sample = measureTrade(snapshot, matches, route, hull.a7sId, hull.observed);
      if (sample) ship.observed = sample;
      else delete ship.observed;
      if (ship.from !== first?.from || ship.to !== first?.to) delete ship.rt;
      delete ship.from;
      delete ship.to;
      delete ship.cargo;
      delete ship.collection;
      delete ship.returnCargo;
      if (first) {
        ship.from = first.from;
        ship.to = first.to;
        ship.cargo = [...new Set(legs.filter(l => l.from === first.from && l.to === first.to).map(l => l.good))];
      } else if (cargo.length) ship.cargo = cargo;
      ships[i] = ship;
    }
    const prior = first && old.get(key(first))?.a7sVia?.observed;
    const observed = !carriers.length ? measureTrade(snapshot, matches, route, undefined, prior) : undefined;
    for (const leg of legs) {
      if (carriers.length && leg.from === first.from && leg.to === first.to) continue;
      const k = key(leg);
      if (seen.has(k)) continue;
      seen.add(k);
      const via = route.charter ? "Charter" : carriers.map(s => s.name).join(", ") || "In transit";
      links.push({ ...old.get(k), ...leg, a7sVia: { carrier: via, title, ...(observed ? { observed } : {}) } });
    }
  }
  const fleet = ships.flatMap(s => {
    if (!s.a7sId || assigned.has(s.a7sId)) return [s];
    // An in-transit ship can be absent from the session but still present
    // in the global roster. Only that roster can confirm a removal.
    if (!incoming.has(s.a7sId) && snapshot.roster && !snapshot.roster.has(s.a7sId)) return [];
    if (!s.a7sRoute && s.doing !== "Trade route") return [s];
    const ship = { ...s };
    delete ship.a7sRoute;
    delete ship.observed;
    delete ship.doing;
    delete ship.from;
    delete ship.to;
    delete ship.cargo;
    delete ship.collection;
    delete ship.returnCargo;
    delete ship.rt;
    return [ship];
  });
  return { ...d, ships: fleet, islandLinks: links, islandItems };
}
