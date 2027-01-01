import type { IslandSetup } from "./islandSetup";
import type { ShipItem } from "./store";
import { chartTimes } from "./seedChart";
import { saleStop } from "./traderStops";

const norm = (value = "") => value.trim().toLowerCase();
type Setups = Record<string, IslandSetup>;

export function lapPorts(ship: ShipItem, setups?: Setups): string[] {
  const {from, to, collection} = ship;
  if (!from || !to) return [];
  const via = collection?.pickups?.slice(1).map(p => p.from) ?? ship.via ?? [];
  if (collection?.returnTrader)
    return [to, from, collection.returnTrader, from, to, collection.trader];
  const sale = collection ? collection.trader : saleStop(setups, from, to, via)?.name;
  return [from, ...via, to, ...(sale ? [sale] : [])];
}

// A lap can start at any call. Keep repeated calls and sailing direction.
// Imported itineraries may contain extra calls absent from the two-port summary.
export function lapKey(ship: ShipItem, setups?: Setups) {
  const ports = lapPorts(ship, setups).map(norm);
  if (!norm(ship.type) || !ports.length || ports.some(p => !p)) return;
  const rotations = ports.map((_,i) => JSON.stringify([...ports.slice(i), ...ports.slice(0,i)]));
  return JSON.stringify([norm(ship.type), rotations.sort()[0], ship.a7sRoute || ""]);
}

export function fleetTimes(ships: ShipItem[], setups?: Setups) {
  const timed = new Map<string, number>();
  const chart = chartTimes(setups);
  for (const ship of ships) {
    if (!ship?.rt || ship.rt <= 0 || !Number.isFinite(ship.rt)) continue;
    const key = lapKey(ship, setups);
    // Prior saves may have conflicting observations. Use the slower one
    // for an untimed sister ship until a new group time is entered.
    if (key) timed.set(key, Math.max(ship.rt, timed.get(key) ?? 0));
  }
  return (ship: ShipItem) => {
    const key = lapKey(ship, setups);
    if (!key) return;
    const ports = lapPorts(ship, setups);
    return timed.get(key) ?? (!ship.a7sRoute ?
      chart(ports[0], ports[ports.length-1], ports.slice(1,-1))?.get(norm(ship.type)) : undefined);
  };
}

// Store a hand timing on the matching fleet in one edit. Route edits alone
// must never erase the times of ships left on the previous circuit.
export function updateTimedShip(ships: ShipItem[], index: number, next: ShipItem,
  patch: Partial<ShipItem>, setups?: Setups) {
  const key = lapKey(next, setups);
  const changed = key !== lapKey(ships[index], setups);
  if (changed && !("rt" in patch)) {
    delete next.rt;
    delete next.laps;
  }
  const share = key && !changed && "rt" in patch;
  return ships.map((ship,i) => {
    if (i === index) return next;
    if (!share || lapKey(ship, setups) !== key) return ship;
    const copy = {...ship};
    delete copy.laps;
    if (next.rt) copy.rt = next.rt;
    else delete copy.rt;
    return copy;
  });
}
