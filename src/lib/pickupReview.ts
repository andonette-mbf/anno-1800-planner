import { slotSize, type CollectionRun } from "./collectionRoutes";
import type { FleetTask } from "./fleetOrders";
import type { LedgerRow } from "./ledger";
import { protectedStock, saleRate } from "./stock";
import type { CompanionData, ShipItem } from "./store";

// An advisory threshold, independent of any stock already in the warehouse.
export const slowPickup = 0.3;
const eps=1e-9;
const imports=(r:LedgerRow)=> (r.imp ?? []).reduce((n,i)=>n+i.tpm,r.dockIn ?? 0);

export function pickupReview(data:CompanionData,ledgers:Record<string,LedgerRow[]>,routes:CollectionRun[]) {
  const low=data.ships.flatMap(ship=>{
    const {from,to,cargo,collection}=ship;
    if (!from || !to || !collection || !cargo || ship.doing!=="Trade route") return [];
    const stops=collection.pickups ?? [{from,goods:cargo}];
    return stops.flatMap(({from,goods})=>goods.flatMap(good=>{
      const source=ledgers[from]?.find(r=>r.name===good);
      if (!source || source.traded) return [];
      const slot=cargo.indexOf(good);
      const stock=data.islandSetups[from]?.stocks?.[good];
      const sales=stock?.sales ? saleRate(stock) : 0;
      if (sales==null) return [];
      // Restore only this hub's exports. Other destinations still need their share.
      const sent=source.exp?.filter(e=>e.to===to).reduce((n,e)=>n+e.tpm,0) ?? 0;
      const rate=Math.max(0,source.net+sent-imports(source)-sales);
      if (rate>=slowPickup-eps) return [];
      const hub=ledgers[to]?.find(r=>r.name===good);
      const received=hub?.imp?.filter(i=>i.from===from).reduce((n,i)=>n+i.tpm,0) ?? 0;
      const dest=data.islandSetups[to]?.stocks?.[good];
      const hubSales=dest?.sales ? saleRate(dest) : 0;
      const needed=hub && (hub.net-Math.max(received,sent)-(hubSales ?? 0)< -eps);
      const keep=protectedStock(stock ?? {},collection.minimums[slot] ?? 0);
      const ready=stock?.stock==null ? undefined : Math.max(0,stock.stock-keep);
      const reason=collection.permanent?.includes(good) ? "Pinned" :
        needed ? to+" needs this delivery" : ready ? "Collect stored stock first" :
        hubSales==null ? "Check hub sales" :
        collection.pickups || ship.via?.length || ship.observed || ship.a7sRoute || ship.a7sId ||
        slot<0 || cargo.indexOf(good)!==cargo.lastIndexOf(good) ? "Review in Fleet" : "";
      return [{ship,from,to,good,slot,rate,ready,reason,hubStock:dest?.stock,
        hubOutput:hub && !hub.traded ? Math.max(0,hub.produced-imports(hub)) : undefined}];
    }));
  }).sort((a,b)=>a.rate-b.rate);
  // Give scarce alternatives to empty slots first. Never offer the same pickup twice.
  const available=routes.flatMap(r=>r.cargo.map(c=>({...c,from:r.from,to:r.hub})))
    .filter(c=>c.rate>=slowPickup-eps).sort((a,b)=>b.rate-a.rate);
  return low.map(item=>{
    const {ship,from,to,good,slot,reason}=item;
    // A faster product alone is no reason to displace stock for distribution.
    // Offer an optional alternative for a trickle only if the saved hub goal is met.
    const dest=data.islandSetups[to]?.stocks?.[good];
    const stocked=dest?.stock!=null && dest.target!=null && dest.stock>=dest.target;
    const keepSupply=item.rate>eps && !stocked && (data.islandSetups[to]?.responsibilities?.includes("hub") ||
      data.islandSetups[to]?.distribution?.enabled);
    const index=reason || keepSupply ? -1 : available.findIndex(c=>c.from===from && c.to===to &&
      !ship.cargo?.includes(c.good) && !ship.returnCargo?.includes(c.good) &&
      (!ship.rt || ship.rt*c.rate<=slotSize+eps));
    const replacement=index<0 ? undefined : available.splice(index,1)[0];
    let task:FleetTask|undefined;
    if (replacement) {
      const cargo=ship.cargo!.slice(), minimums=ship.collection!.minimums.slice();
      cargo[slot]=replacement.good;
      minimums[slot]=replacement.keep;
      const after:ShipItem={...ship,cargo,collection:{...ship.collection!,minimums}};
      task={before:ship,after,title:ship.name+" · Slot "+(slot+1)+" · "+good+" → "+replacement.good,
        note:"Keep "+replacement.keep+" t at "+from+". Unload at "+to+". Sell leftovers at "+ship.collection!.trader+
          ". Keep all other slots and stops. Max lap for "+replacement.good+" "+Math.floor(slotSize/replacement.rate*10)/10+" min including queues."};
    }
    return {...item,replacement,task};
  });
}
