import { editableCollection,routeSlots } from "./collectionEdit";
import { collectionRoutes } from "./collectionRoutes";
import type { FleetTask } from "./fleetOrders";
import { goodsOverview } from "./goodsOverview";
import type { LedgerRow } from "./ledger";
import { availableCarrier } from "./shipping";
import type { CompanionData,ShipItem } from "./store";

export function moveRoutes(data:CompanionData) {
  return data.ships.filter(s=>editableCollection(s) ||
    (s.doing==="Trade route" && !!s.collection?.returnTrader && s.returnCargo?.length===1 &&
     s.type==="Schooner" && !!s.cargo?.length && s.from && s.to && !s.collection.pickups &&
     !s.a7sId && !s.a7sRoute && !s.observed && !s.via?.length));
}
export type Parcel={good:string;keep:number;origin?:string;trader:string;fixed?:boolean};
export type Slots=(Parcel|null)[][];
export function cargoBoard(data:CompanionData,ledgers:Record<string,LedgerRow[]>,from:string,to:string) {
  const active=moveRoutes(data).filter(s=>s.from===from && s.to===to);
  const idle=data.ships.filter(s=>availableCarrier(s) && !s.a7sId && routeSlots(s.type));
  const ships=[...active,...idle];
  const spare=collectionRoutes(data,goodsOverview(data,ledgers)).routes
    .filter(r=>r.from===from && r.hub===to).flatMap(r=>r.cargo.map(c=>({good:c.good,keep:c.keep,trader:r.trader})));
  const rows:Slots=ships.map(s=>Array.from({length:routeSlots(s.type)},(_,i)=>{
    const good=s.cargo?.[i];
    return good ? {good,keep:s.collection!.minimums[i],origin:s.name,trader:s.collection!.trader,
      fixed:s.collection!.permanent?.includes(good)} : null;
  }));
  return {ships,from,to,rows:[spare,...rows] as Slots};
}

export type Position=[number,number];
export function moveSlot(rows:Slots,[a,i]:Position,[b,j]:Position) {
  const item=rows[a]?.[i],other=rows[b]?.[j];
  if (!item || item.fixed || other===undefined || other?.fixed || (!a && !b)) return rows;
  const next=rows.map(row=>row.slice());
  next[b][j]=item;
  next[a][i]=other;
  return next;
}

export function cargoOrders(board:ReturnType<typeof cargoBoard>,rows:Slots) {
  const {ships,from,to}=board;
  const tasks:FleetTask[]=[];
  const displaced=rows[0].filter(p=>p?.origin);
  if (displaced.length) return {error:"Give "+displaced.map(p=>p!.good).join(" and ")+" a ship first."};
  for (const [i,ship] of ships.entries()) {
    const row=rows[i+1];
    const parcels=row.filter((p):p is Parcel=>!!p);
    const cargo=parcels.map(p=>p.good);
    if (cargo.length===ship.cargo?.length && cargo.every((g,j)=>ship.cargo?.[j]===g &&
        ship.collection?.minimums[j]===parcels[j].keep)) continue;
    if (!cargo.length && !ship.cargo?.length) continue;
    if (row.slice(0,cargo.length).includes(null)) return {error:"Fill the first empty slot on "+ship.name+" before using later slots."};
    if (new Set(cargo).size!==cargo.length || cargo.some(g=>ship.returnCargo?.includes(g)))
      return {error:"Choose different goods on "+ship.name+"."};
    if (ship.collection?.returnTrader && !cargo.length) return {error:"Keep a return good on "+ship.name+"."};
    if (!cargo.length) {
      const after:ShipItem={...ship,doing:"Idle"};
      delete after.from; delete after.to; delete after.cargo; delete after.collection; delete after.rt; delete after.laps;
      tasks.push({before:ship,after,title:"Release "+ship.name+" from "+from+" → "+to,note:"Move its goods first."});
      continue;
    }
    const trader=ship.collection?.trader ?? parcels[0].trader;
    const collection={...ship.collection,trader,minimums:parcels.map(p=>p.keep)};
    const after:ShipItem={...ship,doing:"Trade route",from,to,cargo,collection};
    const title=(ship.collection?"Update ":"Assign ")+ship.name+" · "+from+" → "+to+" · "+cargo.join(" + ");
    const note=(ship.returnCargo ? "Keep "+ship.returnCargo.join(" + ")+" outbound via "+collection.returnTrader+". " : "")+
      parcels.map((p,j)=>"Slot "+(j+1)+" · "+p.good+" · keep "+p.keep+" t").join(" • ")+
      ". Unload at "+to+". Sell overflow at "+trader+".";
    tasks.push({before:ship,after,title,note});
  }
  tasks.sort((a,b)=>Number(!!a.before?.collection)-Number(!!b.before?.collection) ||
    Number(a.after.doing==="Idle")-Number(b.after.doing==="Idle"));
  return {tasks};
}
