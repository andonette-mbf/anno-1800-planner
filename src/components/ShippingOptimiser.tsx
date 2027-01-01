import { deliveryGaps } from "@/lib/deliveryTasks";
import { localSurplus } from "@/lib/surplus";
import { saleRate } from "@/lib/stock";
import { ShipmentSurplus } from "./ShipmentSurplus";
import { PickupReview } from "./PickupReview";
import { Anchor, ListChecks, Sailboat, Store } from "lucide-react";
import { GoodIcon } from "./GoodIcon";
import type { ShipItem } from "@/lib/store";
import { useState } from "react";
import { GAME_CONTENT } from "@/lib/games";
import { unlockedShips } from "@/lib/unlockedShips";
import { collectionLoop } from "@/lib/collectionRoutes";
import { fleetBatch, recordOrder } from "@/lib/fleetOrders";
import type { LedgerRow } from "@/lib/ledger";
import { availableCarrier, lapMinutes, type shippingPlan } from "@/lib/shipping";
import { shippingChecklist } from "@/lib/shippingChecklist";
import { shipLabels, useCompanion } from "@/lib/store";
import { CollectionEditor } from "./CollectionEditor";
import { HarbourTraffic } from "./HarbourTraffic";
import { TwoWayRoute } from "./TwoWayRoute";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";

function OrderDetails({ship,note}:{ship:ShipItem;note?:string}) {
  const {collection,cargo,from}=ship;
  if (!cargo?.length || !collection || collection.pickups) return <div className="mt-1 text-sm">{note}</div>;
  // Omit only the stock instructions represented verbatim by the slot tiles.
  const standard=cargo.map((g,i)=>g+" · keep "+collection.minimums[i]+" t at "+from).join(" • ")+". Sell overflow at "+collection.trader+".";
  const extra=note?.endsWith(standard) ? note.slice(0,-standard.length) : note;
  return <div className="mt-2 text-sm">
    <div className="grid grid-cols-1 gap-2 min-[410px]:grid-cols-2 md:grid-cols-4">
      {cargo.map((g,i)=><div key={g} className="flex items-center gap-2 border border-(--line) bg-[#fffaf0] p-2">
        <GoodIcon name={g} size={32}/><span><b>{g}</b><small className="block">Keep {collection.minimums[i]} t</small></span>
      </div>)}
    </div>
    {note?.endsWith(standard) && <div className="mt-2 flex flex-wrap items-center gap-2">
      <Store size={16} aria-hidden/> Sell overflow at {collection.trader}</div>}
    {extra && <div className="mt-2">{extra}</div>}
  </div>;
}

function Timing({route,save}:{route:string;save:(value:string)=>void}) {
  const [value,set]=useState("");
  return <form className="my-2 flex flex-wrap items-center gap-2" onSubmit={e=>{
    e.preventDefault();
    if (lapMinutes(value)) save(value);
  }}>
    <span>{route}</span>
    <Input className="w-24!" aria-label={"Round trip for "+route} placeholder="mm:ss" value={value} onChange={e=>set(e.target.value)}/>
    <Button type="submit" variant="outline" disabled={!lapMinutes(value)}>Save time</Button>
  </form>;
}

export function ShippingOptimiser({plans,ledgers,estimate}:{plans:ReturnType<typeof shippingPlan>["plans"];
  ledgers:Record<string,LedgerRow[]>;estimate:(id:string,value:string)=>void}) {
  const {data,queueFleet,toggleQuest,closeFleet,setShip}=useCompanion();
  const {shipHolds,slotTons}=GAME_CONTENT.anno1800;
  const describe=(type:string)=>{
    const slots=shipHolds?.[type];
    return slots && slotTons ? type+" · "+slots+" slots · "+slots*slotTons+" t" : type;
  };
  const idle=data.ships.filter(s=>availableCarrier(s) && s.type && shipHolds?.[s.type]);
  const gaps=deliveryGaps(data,ledgers);
  const saved=fleetBatch(data.quests);
  const batch=saved[0]?.fleet?.batch;
  const {tasks:proposed,checks,timings:pending,pickups,optional=[]}=batch ? {tasks:[],checks:[],timings:[],pickups:[],optional:[]} :
    shippingChecklist(data,ledgers,plans,shipLabels(data.ships));
  // The editable six-stop card owns this change. Recompute other
  // purchases once its two collection goods have been confirmed.
  const configuring=proposed.some(t=>t.after.collection?.returnTrader && t.before?.type==="Schooner" && !t.before.collection && t.before.cargo?.length===1);
  const tasks=configuring ? [] : proposed;
  const timings=pending.filter(p=>!p.ships.length || p.ships.some(s=>!data.ships[s.idx]?.collection?.returnTrader));
  const rows=batch ? saved.map(q=>({title:q.t,note:q.note,done:q.done,order:q.fleet!,
    tick:()=>toggleQuest(data.quests.indexOf(q),!q.done)})) :
    tasks.map((t,i)=>({title:t.title,note:t.note,done:false,order:t,tick:()=>queueFleet(tasks,i)}));
  const left=rows.filter(r=>!r.done).length;
  const assigning=rows.some(r=>!r.done && r.order.after.doing!=="Idle");
  const checklist=!!rows.length && <>
      <div className="mt-5 flex flex-wrap items-center gap-x-3">
        <ListChecks size={22} aria-hidden/><h2 className="m-0! text-lg!">{batch?"In-game checklist":"Suggested changes"}</h2>
        {left>0 && <span className="text-sm text-muted-foreground">Tick after making each change in game.</span>}
      </div>
      {rows.map(({title,note,done,order,tick})=>{
        const changed=!recordOrder(data,order,!done);
        const restore=done && order.after.doing!=="Idle" && rows.some(r=>r.done && r.order.after.doing==="Idle" && r.title.startsWith("Release "));
        const wait=assigning && !done && order.after.doing==="Idle" && title.startsWith("Release ");
        return <div key={order.after.name} className="my-3 flex items-start gap-3 border border-(--line) border-l-4 border-l-primary bg-card p-3 sm:p-4">
          <Checkbox className="mt-0.5 size-5" aria-label={title} checked={done} disabled={changed || wait || restore} onCheckedChange={tick}/>
          <div className="min-w-0 flex-1 break-words">
            <strong className={done?"line-through text-muted-foreground":""}>{title}</strong>
            {!done && order.after.type && <div className="text-sm text-muted-foreground">{describe(order.after.type)}</div>}
            {!done && <OrderDetails ship={order.after} note={note}/>}
            {restore && <small>Undo the releases first to undo this assignment.</small>}
            {wait && <small>Assign the replacement first.</small>}
            {changed && <small>Fleet changed. Refresh the list to check this ship.</small>}
          </div>
        </div>;
      })}
      {batch && <Button variant="outline" onClick={()=>closeFleet(batch,false)}>{left?"Refresh list and keep completed changes":"Check for more changes"}</Button>}
    </>;
  return <section aria-label="Shipping Optimiser" className="mx-auto w-full box-border max-w-5xl px-2 py-3 sm:px-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-xl font-semibold">Shipping Optimiser</h1>
      {!!rows.length && <strong>{left ? left+" left" : "All done"}</strong>}
    </div>
    {gaps.map(({from,to,good,extra})=>
      <div key={JSON.stringify([from,to,good])} className="my-2 flex flex-wrap items-center gap-2 border border-(--line) bg-card p-3">
        <GoodIcon name={good} size={30}/>
        <strong>{good} · {from} → {to}</strong>
        <span className="text-[#9a311d]">{extra < .005 ? "<0.01" : Number(extra.toFixed(2))} t/min short</span>
        {batch && <span>Refresh the checklist to see the latest changes.</span>}
      </div>)}
    {!!gaps.length && checklist}
    <div className="my-3 grid gap-3 border-y border-(--line) py-3 text-sm sm:grid-cols-2">
      <div>
        <strong className="mb-1 flex items-center gap-2"><Sailboat size={17} aria-hidden/>Available ships</strong>
        {idle.length ? idle.map(s=><div key={s.name}>{s.name} · {describe(s.type!)}</div>) : <div>No idle ships</div>}
      </div>
      <div>
        <strong className="mb-1 flex items-center gap-2"><Anchor size={17} aria-hidden/>Can build or buy</strong>
        {unlockedShips(data).map(type=><div key={type}>{describe(type)} · {GAME_CONTENT.anno1800.shipUpkeep?.[type]} gold/min</div>)}
      </div>
    </div>
    {!batch && <CollectionEditor ledgers={ledgers}/>}
    <ShipmentSurplus ledgers={ledgers}/>
    <PickupReview items={pickups} suggested={tasks[0]}/>
    {!batch && !gaps.length && <HarbourTraffic ledgers={ledgers} otherOrders={tasks.map(t=>t.after.name)}/>}
    {(!batch || data.ships.some(s=>s.collection?.returnTrader)) && <TwoWayRoute ledgers={ledgers}/>}
    {!gaps.length && checklist}
    {!!optional.length && !configuring && <section aria-label="Optional hub pickups" className="my-4 border border-(--line) bg-card p-3">
      <h2 className="m-0! text-lg!">Optional hub pickups</h2>
      <p className="text-sm">Estimated extra stock in 30 minutes, before storage limits. One cargo slot holds 50 t.</p>
      {optional.map(order=>{
        const {after}=order;
        return <div className="flex flex-wrap items-center gap-3 border-t border-(--line) py-2 text-sm" key={after.name}>
        <span><b>{after.from} → {after.to}</b><br/>{after.name} · {after.type}</span>
        {after.cargo?.map(g=>{
          const stock=data.islandSetups[after.to!]?.stocks?.[g]?.stock;
          const source=ledgers[after.from!]?.find(row=>row.name===g);
          const sales=data.islandSetups[after.from!]?.stocks?.[g];
          const tonnes=source ? Math.round(30*Math.max(0,localSurplus(source)-(sales ? saleRate(sales) ?? 0 : 0))) : undefined;
          return <span key={g} className="flex items-center gap-1"><GoodIcon name={g} size={26}/>
            <span>{g}{tonnes!=null && <strong className="block text-xs text-[#24615d]">{tonnes || "<1"} t at {after.from}</strong>}{stock!=null && <small className="block">{stock} t at {after.to}</small>}</span></span>;
        })}
        <Button className="ml-auto" variant="outline" onClick={()=>queueFleet([order])}>Plan pickup</Button>
      </div>})}
    </section>}
    {!configuring && !rows.length && !optional.length && <p>{checks.length || timings.length ? "No confirmed changes yet." : "No shipping changes suggested."}</p>}
    {!!timings.length && <>
      <h2 className="mt-4 font-semibold">Time a round trip</h2>
      <p>Include loading, unloading and any trader stop.</p>
      {timings.map(p=>{
        const missing=p.ships.filter(s=>!s.rt && !p.generic && !data.ships[s.idx]?.collection?.returnTrader);
        if (!missing.length && p.ships.some(s=>data.ships[s.idx]?.collection?.returnTrader)) return null;
        return missing.length ? missing.map(s=>{
          const ship=data.ships[s.idx];
          const route=ship.collection?.returnTrader ? collectionLoop(ship.from!,ship.to!,ship.collection.trader,ship.collection.returnTrader).join(" → ") : [ship.from,...(ship.collection?.pickups?.slice(1).map(x=>x.from) ?? ship.via ?? []),ship.to,ship.collection?.trader ?? p.trader?.name,ship.from].filter(Boolean).join(" → ");
          return <Timing key={s.name} route={s.name+" · "+route} save={value=>setShip(s.idx,{rt:lapMinutes(value)})}/>;
        }) : <Timing key={p.id} route={p.from+" → "+p.to+" → "+p.from+" · estimated"} save={value=>estimate(p.id,value)}/>;
      })}
    </>}
    {checks.map(line=><p key={line}>{line}</p>)}
  </section>;
}
