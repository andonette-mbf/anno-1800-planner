import { activeHubs } from "./distribution";
import type { CompanionData, ShipItem } from "./store";

export function collectionPorts(ships:ShipItem[]) {
  return ships.flatMap(s=>s.doing==="Trade route" && s.collection && s.to ? [s.to] : []);
}

// A hub can stock goods for islands that have no current delivery schedule.
// This describes arrivals only. It never creates a flow or changes a Goods policy.
export function distributionPorts(data:Pick<CompanionData,"islands"|"islandSetups"|"ships"|"goodsPlans">) {
  const assigned=new Set(Object.values(data.goodsPlans ?? {}).flatMap(p=>
    p.hubId && (p.action==="Store" || p.action==="Sell") ? [p.hubId] : []));
  return new Set([...activeHubs(data),...collectionPorts(data.ships),...data.islands.filter(n=>{
    const setup=data.islandSetups[n];
    return setup?.responsibilities?.includes("hub") || (setup?.id && assigned.has(setup.id));
  })]);
}
