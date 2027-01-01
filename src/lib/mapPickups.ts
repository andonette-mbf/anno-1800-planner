import type { CompanionData, ShipItem, TradeLink } from "./store";
import type { FleetTask } from "./fleetOrders";
import { hubGoods } from "./distribution";

export type PickupStop={from:string; goods:string[]; tons?:number};
export function parsePickups(raw:unknown,from:string,to:string,cargo:string[]) {
  if (!Array.isArray(raw) || !raw.length || raw.length>19) return;
  const seen=new Set([to.toLowerCase()]);
  const stops:PickupStop[]=[];
  for(const stop of raw) {
    if(typeof stop?.from!=="string" || !stop.from.trim() || seen.has(stop.from.toLowerCase()) ||
      !Array.isArray(stop.goods) || !stop.goods.length || stop.goods.some((g:unknown)=>typeof g!=="string" || !hubGoods.includes(g))
      || new Set(stop.goods).size!==stop.goods.length) return;
    seen.add(stop.from.toLowerCase());
    stops.push({from:stop.from,goods:stop.goods,
      ...(Number.isSafeInteger(stop.tons) && stop.tons>0 && stop.goods.length===1 ? {tons:stop.tons} : {})});
  }
  if(stops[0].from===from && JSON.stringify(stops[0].goods)===JSON.stringify(cargo)) return stops;
}

// The regular ship fields carry the first pickup. Mirror subsequent
// pickups as owned links so every consumer of the ledger sees one flow
// per island. Never take ownership of an existing hand-entered link.
export function syncPickupLinks(d:CompanionData):CompanionData {
  if(!d.islandLinks?.some(l=>l.mapPickup) && !d.ships?.some(s=>s.collection?.pickups?.length)) return d;
  const links:TradeLink[]=d.islandLinks.filter(l=>!l.mapPickup);
  for(const s of d.ships) {
    if(!s.to || !d.islands.includes(s.to)) continue;
    for(const {from,goods} of s.collection?.pickups?.slice(1) ?? []) {
      if(!d.islands.includes(from)) continue;
      for(const good of goods) if (!links.some(l=>l.from===from && l.to===s.to && l.good===good))
        links.push({from,to:s.to,good,mapPickup:true});
    }
  }
  return {...d,islandLinks:links};
}
export function pickupTask(name:string,type:string,stops:PickupStop[],hub:string,trader:string,before?:ShipItem):FleetTask {
  const first=stops[0];
  const after:ShipItem={...before,name,type,doing:"Trade route",from:first.from,to:hub,cargo:first.goods,
    collection:{pickups:stops,trader,minimums:first.goods.map(()=>0)}};
  const route=[...stops.map(p=>p.from),hub,...(trader?[trader]:[]),first.from].join(" → ");
  return {before,after,title:(before?"Assign ":"Build or buy and assign ")+name+" · "+route,
    note:[...stops.map(p=>"Collect "+p.goods.join(" + ")+" at "+p.from),"Unload all at "+hub,
      trader && "Sell overflow at "+trader,"Tick after setting up in game."].filter(Boolean).join(" · ")};
}
