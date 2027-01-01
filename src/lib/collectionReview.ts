import { salePorts } from "./traderStops";
import type { LedgerRow } from "./ledger";
import type { CompanionData, ShipItem } from "./store";

// Review the recorded manifest even when its exports use up all local surplus.
export function collectionReview(data: Pick<CompanionData,"ships"|"islands"|"islandSetups"|"goodsPlans">,
  ledgers: Record<string,LedgerRow[]>) {
  return data.ships.flatMap((ship,index)=>{
    const {from,to,cargo,collection} = ship;
    if (!collection || !from || !to || !cargo?.length) return [];
    const changes = cargo.flatMap((good,slot)=>{
      if (collection.permanent?.includes(good)) return [];
      const plan = data.goodsPlans?.[good];
      if (!plan?.action) return [];
      const hub = plan.hubId && data.islands.find(n=>data.islandSetups[n]?.id===plan.hubId);
      const collect = plan.action==="Store" || plan.action==="Sell";
      const buyer = salePorts.find(p=>p.id===plan.traderId);
      if (collect && hub===to) return [];
      const row = ledgers[to]?.find(r=>r.name===good);
      const incoming = row?.imp?.filter(i=>i.from===from).reduce((sum,i)=>sum+i.tpm,0) ?? 0;
      const warning = collect && plan.hubId && !hub ? "Choose a current hub in Goods."
        : row && incoming>0 && row.net-incoming < -1e-9 ? "Cover demand at "+to+" before removing this delivery."
        : collection.pickups || ship.returnCargo?.length || ship.via?.length ? "Check the full itinerary in Fleet." : "";
      const instruction = collect && hub && hub!==from ? "Switch collection to "+hub+"."
        : buyer ? "Sell excess from "+from+" to "+buyer.name+"."
        : plan.action==="Sell" ? "Sell excess at "+from+" above "+collection.minimums[slot]+" t."
        : plan.action==="Passive sale" ? "Set passive trade at "+from+" to sell above your reserve."
        : plan.action==="Discard" ? "Discard excess at "+from+"."
        : "Keep at "+from+".";
      return [{good,slot,warning,instruction}];
    });
    if (!changes.length) return [];
    const keep = cargo.map((_,i)=>i).filter(i=>!changes.some(c=>c.slot===i));
    const remaining = keep.map(i=>cargo[i]);
    const patch: Partial<ShipItem> | undefined = changes.some(c=>c.warning) ? undefined :
      remaining.length ? {cargo:remaining,collection:{...collection,minimums:keep.map(i=>collection.minimums[i])}}
        : {doing:"Idle",from:"",to:"",cargo:[],rt:undefined};
    return [{index,ship,changes,remaining,patch}];
  });
}
