import { GAME_CONTENT } from "./games";
import { harbourOrders } from "./harbourTraffic";
import type { LedgerRow } from "./ledger";
import { chartTimes } from "./seedChart";
import { availableCarrier } from "./shipping";
import type { CompanionData, ShipItem } from "./store";
import { salePorts } from "./traderStops";
import { unlockedShips } from "./unlockedShips";

const {shipHolds,slotTons}=GAME_CONTENT.anno1800;
export const routeSlots=(type?:string)=>shipHolds![type ?? ""] ?? 0;
export function editableCollection(s:ShipItem) {
  return s.doing==="Trade route" && !!s.from && !!s.to && !!s.cargo?.length && !!s.collection?.trader &&
    !s.collection.returnTrader && !s.collection.permanent?.length && !s.returnCargo?.length &&
    !s.collection.pickups && !s.via?.length && !s.observed && !s.a7sRoute && !s.a7sId && !!routeSlots(s.type);
}

export function collectionTargets(data:CompanionData) {
  const idle=data.ships.filter(s=>availableCarrier(s) && !s.a7sId && routeSlots(s.type));
  return [
    ...idle.map(ship=>({id:"idle:"+ship.name,label:ship.name+" · "+ship.type,type:ship.type!,ship})),
    ...unlockedShips(data).map(type=>({id:"new:"+type,label:"New "+type,type,ship:undefined})),
    ...data.ships.filter(editableCollection).map(ship=>({id:"keep:"+ship.name,label:"Keep "+ship.name,type:ship.type!,ship}))
  ];
}

export function editCollection(data:CompanionData,ledgers:Record<string,LedgerRow[]>,names:string[],
  targetId:string,trader:string,reserves:Record<string,string>,label:(type:string)=>string) {
  const target=collectionTargets(data).find(t=>t.id===targetId);
  if (!target || !names.length) return {error:"Choose a ship and at least one route."};
  const ships=data.ships.filter(s=>names.includes(s.name) && editableCollection(s));
  if (ships.length!==names.length) return {error:"A route changed. Select the routes again."};
  const {from,to}=ships[0];
  if (!from || !to || ships.some(s=>s.from!==from || s.to!==to))
    return {error:"Choose routes with the same pickup and destination."};
  const {type,ship}=target;
  if (ship && !availableCarrier(ship) && !ships.includes(ship)) return {error:"Include the route already on this ship."};
  const cargo=ships.flatMap(s=>s.cargo!);
  if (cargo.length>routeSlots(type)) return {error:type+" has "+routeSlots(type)+" slots. This load needs "+cargo.length+"."};
  if (new Set(cargo).size!==cargo.length) return {error:"These routes share a good. Keep the separate loads."};
  if (!salePorts.some(p=>p.region==="ow" && p.name===trader)) return {error:"Choose the overflow trader."};
  const minimums=ships.flatMap(s=>s.cargo!.map((g,i)=>{
    const value=reserves[g] ?? String(s.collection!.minimums[i]);
    return /^\d+$/.test(value) ? Number(value) : NaN;
  }));
  if (minimums.some(n=>!Number.isSafeInteger(n))) return {error:"Use whole tonnes for minimum stock."};
  const collection={trader,minimums};
  const unchangedStops=ship?.collection?.trader===trader && ships.includes(ship);
  const rates=cargo.map(g=>ledgers[from]?.find(r=>r.name===g)?.exp
    ?.filter(e=>e.to===to).reduce((sum,e)=>sum+e.tpm,0) ?? 0);
  const maxLap=slotTons!/Math.max(...rates);
  const minutes=(unchangedStops && ship?.rt) || chartTimes(data.islandSetups)(from,to,[],trader)?.get(type.toLowerCase());
  const tasks=harbourOrders({ships:ships.filter(s=>s!==ship),from,to,cargo,collection,type,trader,idle:ship},label);
  if (!unchangedStops) {
    delete tasks[0].after.rt;
    delete tasks[0].after.laps;
  }
  if (ship && unchangedStops && ships.length===1 && minimums.every((v,i)=>ship.collection!.minimums[i]===v))
    return {error:"Change the ship, trader or minimum stock, or add another route."};
  if (ship && unchangedStops && ships.includes(ship)) tasks[0].title="Update "+ship.name+" · "+from+" → "+to+" → "+trader;
  return {tasks,minutes,maxLap,incomplete:rates.some(r=>r<=0)};
}
