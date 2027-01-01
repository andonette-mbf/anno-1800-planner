import { ShippingOrderEditor, simpleOrder } from "./ShippingOrderEditor";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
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
import { fleetBatch, recordOrder, type FleetTask } from "@/lib/fleetOrders";
import type { LedgerRow } from "@/lib/ledger";
import { availableCarrier, cargoSlots, lapMinutes, type shippingPlan } from "@/lib/shipping";
import { fleetTimes } from "@/lib/routeTiming";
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

function Timing({route,save,initial=""}:{route:string;save:(value:string)=>void;initial?:string}) {
  const [value,set]=useState(initial);
  return <form className="my-2 flex flex-wrap items-center gap-2" onSubmit={e=>{
    e.preventDefault();
    if (lapMinutes(value)) save(value);
  }}>
    <span>{route}</span>
    <Input className="w-24!" aria-label={"Round trip for "+route} placeholder="mm:ss" value={value} onChange={e=>set(e.target.value)}/>
    <Button type="submit" variant="outline" disabled={!lapMinutes(value) || value===initial}>Save time</Button>
  </form>;
}

export function ShippingOptimiser({plans,ledgers,estimate}:{plans:ReturnType<typeof shippingPlan>["plans"];
  ledgers:Record<string,LedgerRow[]>;estimate:(id:string,value:string)=>void}) {
  const {data,queueFleet,reviseFleet,toggleQuest,closeFleet,setShip,setFleetPurchase}=useCompanion();
  const {shipHolds,slotTons}=GAME_CONTENT.anno1800;
  const describe=(type:string)=>{
    const slots=shipHolds?.[type];
    return slots && slotTons ? type+" · "+slots+" slots · "+slots*slotTons+" t" : type;
  };

  const gaps=deliveryGaps(data,ledgers);
  const sharedTime=fleetTimes(data.ships,data.islandSetups);
  const cargoLine=(ship:ShipItem,from:string,to:string,goods:string[])=>{
    const minutes=ship.rt || sharedTime(ship);
    return goods.map(g=>{
      const rate=ledgers[from]?.find(r=>r.name===g)?.exp?.find(e=>e.to===to)?.tpm;
      const shared=data.ships.some(s=>s!==ship && (
        (s.from===from && s.to===to && s.cargo?.includes(g)) ||
        (s.from===to && s.to===from && s.returnCargo?.includes(g)) ||
        (s.to===to && s.collection?.pickups?.some(p=>p.from===from && p.goods.includes(g)))));
      if (!rate || !minutes || !slotTons || shared || !simpleOrder(ship)) return g;
      const count=cargoSlots(rate,minutes,slotTons);
      return g+" "+Math.ceil(rate*minutes-1e-9)+" t"+(count>1?" ("+count+" slots)":"");
    }).join(" + ");
  };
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
  const reserved=rows.map(r=>r.order.after.name);
  const free=data.ships.filter(s=>!reserved.includes(s.name));
  const idle=free.filter(s=>availableCarrier(s) && s.type && shipHolds?.[s.type]);
  const running=free.filter(s=>s.from && s.to && (!s.doing || s.doing==="Trade route"));
  const purchases=rows.filter(r=>!r.done && !r.order.before);
  const releases=rows.filter(r=>!r.done && r.order.after.doing==="Idle");
  const assign=(ship:ShipItem)=>({before:ship,after:{...ship,doing:"Trade route"}});
  const add=(task:FleetTask)=>queueFleet([...tasks,task],undefined,batch);
  const changeRoute=(ship:ShipItem,task:FleetTask)=>{
    if (ship.name===task.after.name) return add(task);
    const after={...ship,doing:"Idle"};
    delete after.from; delete after.to; delete after.cargo; delete after.returnCargo;
    delete after.collection; delete after.rt; delete after.laps;
    queueFleet([...tasks,task,{before:ship,after,title:"Release "+ship.name+" from "+ship.from+" → "+ship.to,
      note:"Once "+task.after.name+" is carrying this load, leave "+ship.name+" idle."}],undefined,batch);
  };
  const nextName=shipLabels([...data.ships,...reserved.map(name=>({name}))]);
  const assigning=rows.some(r=>!r.done && r.order.after.doing!=="Idle");
  const checklist=!!rows.length && <>
      <div className="mt-5 flex flex-wrap items-center gap-x-3">
        <ListChecks size={22} aria-hidden/><h2 className="m-0! text-lg!">{batch?"In-game checklist":"Suggested changes"}</h2>
        {left>0 && <span className="text-sm">{left-purchases.length-releases.length} to assign · {purchases.length} to buy or build · {releases.length} to release</span>}
        {!batch && <Button className="ml-auto" variant="primary" onClick={()=>queueFleet(tasks)}>Save plan</Button>}
      </div>
      <p className="text-sm">Tick each step after making the change in game. Saving a plan leaves your fleet as it is.</p>
      {rows.map(({title,note,done,order,tick},i)=>{
        const quest=saved[i];
        const {before,after}=order;
        const changed=!recordOrder(data,order,!done);
        const replacing=releases.some(r=>r.order.before?.from===after.from && r.order.before?.to===after.to);
        const restore=done && order.after.doing!=="Idle" && rows.some(r=>r.done && r.order.after.doing==="Idle" && r.title.startsWith("Release "));
        const wait=assigning && !done && order.after.doing==="Idle" && title.startsWith("Release ");
        return <div key={order.after.name} className="my-3 flex items-start gap-3 border border-(--line) border-l-4 border-l-primary bg-card p-3 sm:p-4">
          <Checkbox className="mt-0.5 size-5" aria-label={title} checked={done} disabled={changed || wait || restore} onCheckedChange={tick}/>
          <div className="min-w-0 flex-1 break-words">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className={done?"line-through text-muted-foreground":""}>{title}</strong>
              {!done && !changed && simpleOrder(after) && (!before || !before.via?.length) &&
                (!replacing || !!after.collection) &&
                <ShippingOrderEditor label="Edit plan" order={order} reserved={reserved} locked={replacing}
                  save={task=>batch ? reviseFleet(quest,task) : queueFleet(tasks.map((t,j)=>i===j?task:t))}/>}
            </div>
            {!done && after.type && <div className="text-sm text-muted-foreground">{describe(after.type)}
              {before?.from && before.to && <div>Currently on {before.from} → {before.to} · {before.cargo?.join(" + ")}</div>}
            </div>}
            {!done && !changed && quest?.id && (!before || order.purchaseTitle) &&
              <Button variant="outline" className="mt-2" onClick={()=>setFleetPurchase(quest.id!,!order.purchaseTitle)}>
                {order.purchaseTitle?"Undo purchase":"Log as bought"}
              </Button>}
            {!done && <OrderDetails ship={order.after} note={note}/>}
            {restore && <small>Undo the releases first to undo this assignment.</small>}
            {wait && <small>Assign the replacement first.</small>}
            {!done && replacing && !after.collection && <small>Keep this load together until the replacement is running.</small>}
            {changed && <small>Fleet changed. Refresh the list to check this ship.</small>}
          </div>
        </div>;
      })}
      {batch && <Button variant="outline" onClick={()=>closeFleet(batch,false)}>{left?"Discard pending steps and recalculate":"Check for more changes"}</Button>}
    </>;
  return <section aria-label="Shipping Optimiser" className="mx-auto w-full box-border max-w-5xl px-2 py-3 sm:px-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-xl font-semibold">Your new shipping plan</h1>
      <ShippingOrderEditor label="Plan a route" reserved={reserved} save={add}/>
      {!!rows.length && <strong>{left ? left+" left" : "All done"}</strong>}
    </div>
    {gaps.map(({from,to,good,extra})=>
      <div key={JSON.stringify([from,to,good])} className="my-2 flex flex-wrap items-center gap-2 border border-(--line) bg-card p-3">
        <GoodIcon name={good} size={30}/>
        <strong>{good} · {from} → {to}</strong>
        <span className="text-[#9a311d]">{extra < .005 ? "<0.01" : Number(extra.toFixed(2))} t/min short</span>
        {batch && <span>Refresh the checklist to see the latest changes.</span>}
      </div>)}
    {checklist}
    {checks.map(line=><p key={line} className="border-l-4 border-amber-600 bg-card p-3 text-sm">{line}</p>)}
    {configuring && <TwoWayRoute ledgers={ledgers}/>}
    {!configuring && !rows.length && !optional.length && <p>{checks.length || timings.length ? "Check the routes below before changing ships." : running.length ? "No changes suggested for the recorded routes." : "Plan a route or record the goods your islands need to get started."}</p>}
    {!!timings.length && <>
      <h2 className="mt-4 font-semibold">Time a round trip</h2>
      <p>Include loading, unloading and any trader stop. An estimate lets the planner size a new route.</p>
      {timings.map(p=>{
        const missing=p.ships.filter(s=>!s.rt && !p.generic && !data.ships[s.idx]?.collection?.returnTrader);
        if (!missing.length && p.ships.some(s=>data.ships[s.idx]?.collection?.returnTrader)) return null;
        return missing.length ? missing.map(s=>{
          const ship=data.ships[s.idx];
          const route=ship.collection?.returnTrader ? collectionLoop(ship.from!,ship.to!,ship.collection.trader,ship.collection.returnTrader).join(" → ") : [ship.from,...(ship.collection?.pickups?.slice(1).map(x=>x.from) ?? ship.via ?? []),ship.to,ship.collection?.trader ?? p.trader?.name,ship.from].filter(Boolean).join(" → ");
          return <Timing key={s.name} route={s.name+" · "+route} save={value=>setShip(s.idx,{rt:lapMinutes(value)})}/>;
        }) : <div className="border-l-4 border-primary bg-card p-3 my-2 text-sm" key={p.id}>
          <strong>{p.from} → {p.to} · {p.goods.map(g=>g.good+" "+Number(g.rate.toFixed(2))+" t/min").join(" + ")}</strong>
          {!!p.returns.length && <div>Return with {p.returns.map(g=>g.good).join(" + ")}</div>}
          <Timing route={[p.from,p.to,p.trader?.name,p.from].filter(Boolean).join(" → ")+" · estimated"} save={value=>estimate(p.id,value)}/>
        </div>;
      })}
    </>}
    {!batch && plans.some(p=>p.generic) && <Disclosure>
      <DisclosureTitle>Change estimated round trips</DisclosureTitle>
      {plans.filter(p=>p.generic).map(p=><Timing key={p.id+p.estimateText} initial={p.estimateText}
        route={p.from+" → "+p.to} save={value=>estimate(p.id,value)}/>)}
    </Disclosure>}

    {!!running.length && <section aria-label="Current assignments" className="my-4 border border-border bg-card text-sm">
      <h2 className="m-0! p-3 text-lg!">Current assignments</h2>
      {running.map(ship=><div key={ship.name} className="flex flex-wrap items-center gap-3 border-t border-border p-3">
        <div className="min-w-36"><b>{ship.name}</b><div>{ship.type}{ship.rt ? " · "+Number(ship.rt.toFixed(2))+" min" : ""}</div></div>
        <div className="min-w-0 flex-1 basis-52">
          <strong>{[ship.from,...(ship.collection?.pickups?.slice(1).map(p=>p.from) ?? ship.via ?? []),ship.to,ship.collection?.trader].filter(Boolean).join(" → ")}</strong>
          <div>Load {ship.collection?.pickups?.flatMap(p=>p.goods).join(" + ") ?? cargoLine(ship,ship.from!,ship.to!,ship.cargo ?? [])}</div>
          {!!ship.returnCargo?.length && <div>Return with {cargoLine(ship,ship.to!,ship.from!,ship.returnCargo)}{ship.collection?.returnTrader && " via "+ship.collection.returnTrader}</div>}
          {!batch && !!ship.rt && <Disclosure>
            <DisclosureTitle>Change round trip</DisclosureTitle>
            <Timing key={ship.rt} route={ship.name} initial={String(Number(ship.rt.toFixed(3)))}
              save={value=>setShip(data.ships.indexOf(ship),{rt:lapMinutes(value)})}/>
          </Disclosure>}
        </div>
        {simpleOrder(ship) && <ShippingOrderEditor label="Edit route" order={assign(ship)} reserved={reserved}
          replace save={task=>changeRoute(ship,task)}/>}
        {!simpleOrder(ship) && <small>{ship.collection?.returnTrader?"See two-way route below":ship.via?.length?"Distribution circuits":ship.collection?.pickups?"Multi-stop collection":"Imported route"}</small>}
      </div>)}
    </section>}
    <div className="my-3 grid gap-3 border-y border-(--line) py-3 text-sm sm:grid-cols-2">
      <div>
        <strong className="mb-1 flex items-center gap-2"><Sailboat size={17} aria-hidden/>Available ships</strong>
        {idle.length ? idle.map(s=><div className="my-2 flex flex-wrap items-center justify-between gap-2" key={s.name}>
          <span>{s.name} · {describe(s.type!)}</span>
          <ShippingOrderEditor label="Assign" order={assign(s)} reserved={reserved} save={add}/>
        </div>) : <div>No idle ships</div>}
      </div>
      <div>
        <strong className="mb-1 flex items-center gap-2"><Anchor size={17} aria-hidden/>Can build or buy</strong>
        {unlockedShips(data).map(type=><div className="my-2 flex flex-wrap items-center justify-between gap-2" key={type}>
          <span>{describe(type)} · {GAME_CONTENT.anno1800.shipUpkeep?.[type]} gold/min</span>
          <ShippingOrderEditor label="Plan purchase" order={{after:{name:nextName(type),type,doing:"Trade route"}}}
            reserved={reserved} save={add}/>
        </div>)}
      </div>
    </div>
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
        <ShippingOrderEditor label="Edit pickup" order={order} reserved={reserved} save={add}/>
        <Button variant="outline" onClick={()=>queueFleet([...tasks,order])}>Plan pickup</Button>
      </div>})}
    </section>}
    {!batch && <CollectionEditor ledgers={ledgers}/>}
    <PickupReview items={pickups} suggested={tasks[0]}/>
    {!batch && !gaps.length && <HarbourTraffic ledgers={ledgers} otherOrders={tasks.map(t=>t.after.name)}/>}
    {!configuring && (!batch || data.ships.some(s=>s.collection?.returnTrader)) && <TwoWayRoute ledgers={ledgers}/>}
    {!!data.ships.some(s=>s.cargo?.length) && <Disclosure>
      <DisclosureTitle>View surplus before shipping</DisclosureTitle>
      <ShipmentSurplus ledgers={ledgers}/>
    </Disclosure>}
  </section>;
}
