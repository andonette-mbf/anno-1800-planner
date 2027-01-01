import { slotSize, type CollectionRun } from "./collectionRoutes";
import type { LedgerRow } from "./ledger";
import type { CompanionData, ShipItem } from "./store";
import { salePorts } from "./traderStops";
import { deliveryCheck } from "./twoWay";

// A combined ship is stored collection-first. Its returnCargo is the
// outbound delivery, cleared at the first trader before either slot is reused.
export function permanentPlan(data:CompanionData,ship:ShipItem,ledgers:Record<string,LedgerRow[]>,routes:CollectionRun[]) {
  const {from,to,collection,cargo,returnCargo}=ship;
  if (!from || !to || !collection?.returnTrader || !cargo?.length || returnCargo?.length!==1 ||
      ship.type!=="Schooner" || ship.doing!=="Trade route" || ship.a7sRoute || ship.observed ||
      ship.via?.length || collection.pickups || !collection.permanent?.length) return;
  const delivery=returnCargo[0];
  const fixed=collection.permanent.filter(g=>g!==delivery);
  const available=routes.filter(r=>r.from===from && r.hub===to).flatMap(r=>r.cargo);
  const current=cargo.map((good,i)=>{
    const row=ledgers[from]?.find(r=>r.name===good);
    const rate=row?.exp?.filter(e=>e.to===to).reduce((sum,e)=>sum+e.tpm,0) ?? 0;
    const check=deliveryCheck(row,ledgers[to]?.find(r=>r.name===good),from,to,good,data.islandSetups,slotSize,ship.rt);
    return {good,rate,keep:collection.minimums[i],priority:row?.cat===0 ? 1 : row?.cat===1 ? 2 : 3,
      essential:!!check?.need};
  });
  const locked=[...new Set([...fixed,...current.filter(c=>c.essential).map(c=>c.good)])];
  const choices=[...current,...available];
  const required=locked.map(name=>choices.find(c=>c.good===name));
  if (required.some(c=>!c) || required.length>2)
    return {warning:"Check permanent cargo and existing deliveries before changing the return trip."};
  const buyer=salePorts.find(p=>p.name===collection.trader)?.id;
  // Avoid adding a detour or planning more than one slot can collect.
  // An existing pickup may still run partially even if the lap is long.
  const spare=choices.filter(c=>{
    const plan=data.goodsPlans?.[c.good];
    return !locked.includes(c.good) && c.good!==delivery && c.rate>0 &&
      (!("buyer" in c) || !c.buyer || c.buyer===buyer) &&
      (!ship.rt || c.rate*ship.rt<=slotSize+1e-9) &&
      (!plan?.action || (["Store","Sell"].includes(plan.action) && plan.hubId===data.islandSetups[to]?.id));
  }).sort((a,b)=>a.priority-b.priority || b.rate-a.rate || a.good.localeCompare(b.good));
  const selected=[...required.map(c=>c!),...spare.slice(0,2-locked.length)];
  if (!selected.length) return {warning:"No compatible return pickup is currently available."};
  // Avoid a slot reorder when only the priority changed.
  selected.sort((a,b)=>Number(cargo.includes(b.good))-Number(cargo.includes(a.good)) ||
    cargo.indexOf(a.good)-cargo.indexOf(b.good));
  const goods=selected.map(c=>c.good);
  const minimums=selected.map(c=>c.keep);
  const limits=selected.filter(c=>fixed.includes(c.good) && c.rate>0)
    .map(c=>({good:c.good,max:slotSize/c.rate}));
  const slow=selected.filter(c=>ship.rt && c.rate*ship.rt>slotSize+1e-9);
  const warning=slow.length ? "One slot cannot collect all "+slow.map(c=>c.good).join(" + ")+" each lap." : undefined;
  const after:ShipItem={...ship,cargo:goods,collection:{...collection,minimums}};
  return {warning,after,limits,changed:goods.join("|")!==cargo.join("|")};
}
