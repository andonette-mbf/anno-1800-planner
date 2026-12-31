import type { LedgerRow } from "./ledger";
import type { CompanionData } from "./store";
import { saleRate } from "./stock";

// Keep the single cargo name in the ledger. Repeating it across both
// schooner slots changes carrying capacity, never island demand.
export function deliveryCheck(source:LedgerRow|undefined, target:LedgerRow|undefined,
  from:string,to:string,good:string,setups:CompanionData["islandSetups"],tons:number,minutes?:number) {
  if (!source || !target) return;
  const sent=target.imp?.filter(i=>i.from===from).reduce((n,i)=>n+i.tpm,0) ?? 0;
  const outgoing=source.exp?.filter(e=>e.to===to).reduce((n,e)=>n+e.tpm,0) ?? 0;
  const need=Math.max(0,sent-target.net);
  const stock=setups[from]?.stocks?.[good];
  const sales=stock?.sales ? saleRate(stock) : 0;
  const supply=sales==null ? undefined : Math.max(0,source.net+outgoing-sales);
  const capacity=Math.min(tons,setups[to]?.stocks?.[good]?.capacity ?? Infinity);
  const max=need>1e-9 ? capacity/need : undefined;
  const required=minutes ? Math.ceil(need*minutes-1e-9) : undefined;
  const status=max==null ? "No current delivery demand" :
    supply==null ? "Check sales first" : supply+1e-9<need ? "Production is short" :
    !minutes ? "Time one full loop" : minutes>max ? "Delivery too slow" : "Delivery keeps up";
  return {need,supply,capacity,max,required,status};
}

export const stationName=(name:string)=>name==="Sir Archibald Blake" ? "High Clarence Hall" :
  name==="Eli Bleakworth" ? "Wormways Prison" : name;
