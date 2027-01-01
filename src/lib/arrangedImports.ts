import { GAME_CONTENT } from "./games";
import { fleetTimes } from "./routeTiming";
import { lapEstimate } from "./tradeHistory";
import type { CompanionData } from "./store";

type Network = Pick<CompanionData,"islands"|"ships"|"islandLinks">;
const norm = (value = "") => value.trim().toLowerCase();
export type ImportRoute = {from: string; to: string; good: string; ships: string[]; linked: boolean; make: boolean};

// An instruction is independent of the amount moving right now. In particular,
// a planned Fur Dealer doesn't consume Cotton Fabric on the live ledger yet.
export function arrangedImports(data: Network) {
  const names = new Map(data.islands.map(name => [norm(name), name]));
  const routes = new Map<string,ImportRoute>();
  const key = (to:string,good:string) => JSON.stringify([norm(to),norm(good)]);
  const arranged = new Set<string>();
  function record(source:string, destination:string, good:string, ship?:string, make=false) {
    const from = names.get(norm(source)), to = names.get(norm(destination));
    if (!from || !to || from === to || !norm(good)) return;
    const pair = key(to,good);
    arranged.add(pair);
    const id = JSON.stringify([from,pair]);
    const route: ImportRoute = routes.get(id) ?? {from,to,good,ships:[],linked:false,make:false};
    if (ship) {
      if (!route.ships.includes(ship)) route.ships.push(ship);
    } else route.linked = true;
    if (make) route.make = true;
    routes.set(id,route);
  }
  for (const link of data.islandLinks ?? []) {
    if (link.tpm === 0 || link.mapPickup) continue;
    record(link.from,link.to,link.good,link.a7sVia?.carrier,link.make);
  }
  for (const s of data.ships ?? []) {
    if (!s.from || !s.to || (s.doing && norm(s.doing) !== "trade route")) continue;
    for (const good of s.cargo ?? []) {
      record(s.from,s.to,good,s.name);
      if (s.cargo?.length === 1) for (const via of s.via ?? []) record(s.from,via,good,s.name);
    }
    for (const good of s.returnCargo ?? []) record(s.to,s.from,good,s.name);
    for (const pickup of s.collection?.pickups ?? [])
      for (const good of pickup.goods) record(pickup.from,s.to,good,s.name);
  }
  return { routes: [...routes.values()], has: (to:string,good:string) => arranged.has(key(to,good)) };
}

// The ledger allocates available stock without sail times. Bound each arrival
// by the best the assigned ships can deliver, leaving a slot for every other
// outbound good. Missing timings or unknown holds cannot prove a shortfall.
export function deliveryCeiling(data: CompanionData, routes: ImportRoute[]) {
  const shared = fleetTimes(data.ships ?? [], data.islandSetups);
  const {shipHolds, slotTons} = GAME_CONTENT.anno1800;
  return (from:string,to:string,good:string) => {
    const route = routes.find(r=>norm(r.from)===norm(from) && norm(r.to)===norm(to) && norm(r.good)===norm(good));
    if (!route?.ships.length || !slotTons) return Infinity;
    let total = 0;
    for (const name of route.ships) {
      const ship = data.ships.find(s=>s.name===name);
      const holds = ship?.type && shipHolds?.[ship.type];
      if (!ship || !holds) return Infinity;
      const minutes = ship.rt || shared(ship) || lapEstimate(ship.observed)?.mean;
      if (!minutes) return Infinity;
      const pickups = ship.collection?.pickups;
      const pickup = pickups?.find(p=>norm(p.from)===norm(from) && p.goods.some(g=>norm(g)===norm(good)));
      const cargo = norm(ship.from)===norm(to) ? ship.returnCargo : pickups?.flatMap(p=>p.goods) ?? ship.cargo;
      if (!cargo?.some(g=>norm(g)===norm(good))) return Infinity;
      const other = new Set(cargo.map(norm)).size - 1;
      if (other >= holds) return Infinity;
      total += Math.min(pickup?.tons ?? Infinity,(holds-other)*slotTons)/minutes;
    }
    return total;
  };
}
