import { useState } from "react";
import { collectionTargets, editableCollection, editCollection, routeSlots } from "@/lib/collectionEdit";
import { fleetBatch } from "@/lib/fleetOrders";
import type { LedgerRow } from "@/lib/ledger";
import { shipLabels, useCompanion } from "@/lib/store";
import { salePorts } from "@/lib/traderStops";
import { CargoMoves } from "./CargoMoves";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

type Props={ledgers:Record<string,LedgerRow[]>};
export function CollectionEditor({ledgers}:{ledgers:Props["ledgers"]}) {
  const {data}=useCompanion();
  const [open,show]=useState(false);

  if (fleetBatch(data.quests).length) return <small>Finish or refresh the Shipping Optimiser checklist before editing routes.</small>;
  if (!data.ships.some(editableCollection)) return <CargoMoves ledgers={ledgers}/>;
  return <div className="my-2 flex flex-wrap gap-2"><CargoMoves ledgers={ledgers}/><Dialog open={open} onOpenChange={show}>
    <DialogTrigger asChild><Button variant="outline">Edit collection routes</Button></DialogTrigger>
    <DialogContent className="box-border max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
      <DialogTitle>Move or combine collection routes</DialogTitle>
      <DialogDescription>Choose a ship. Drag a route onto it, or click a route to add it. Add another to combine them.</DialogDescription>
      <Board key={JSON.stringify(data.ships)} ledgers={ledgers} close={()=>show(false)}/>
    </DialogContent>
  </Dialog></div>;
}

function Board({ledgers,close}:Props & {close:()=>void}) {
  const {data,queueFleet}=useCompanion();
  const routes=data.ships.filter(editableCollection);
  const targets=collectionTargets(data);
  const [target,choose]=useState(targets[0].id);
  const vessel=targets.find(t=>t.id===target)!;
  const [names,select]=useState<string[]>([]);
  const [trader,sell]=useState("");
  const [reserves,keep]=useState<Record<string,string>>({});
  const [over,hover]=useState(false);
  const selected=routes.filter(s=>names.includes(s.name));
  const cargo=selected.flatMap(s=>s.cargo!.map((good,i)=>({good,stock:s.collection!.minimums[i],ship:s.name})));
  const buyers=new Set(selected.map(s=>s.collection!.trader));
  const buyer=trader || (buyers.size===1 ? selected[0].collection!.trader : "");
  const plan=editCollection(data,ledgers,names,target,buyer,reserves,shipLabels(data.ships));
  function pick(name:string,remove=false) {
    if (!routes.some(s=>s.name===name)) return;
    const next=remove ? names.filter(n=>n!==name) : [...new Set([...names,name])];
    select(next);
    if (!next.length) {sell("");keep({});}
  }
  const slots=routeSlots(vessel.type);
  return <>
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <strong>Running collections</strong>
        <div className="mt-2 grid gap-2">
          {routes.map(s=>{
            const on=names.includes(s.name);
            return <Button key={s.name} variant="bare" draggable aria-pressed={on}
              aria-label={(on?"Remove ":"Add ")+s.name}
              className="cursor-grab rounded-lg border border-border p-3 text-left text-sm hover:bg-accent aria-pressed:bg-accent"
              onDragStart={e=>{e.dataTransfer.setData("text/plain",s.name);e.dataTransfer.effectAllowed="copy";}}
              onDragEnd={()=>hover(false)} onClick={()=>pick(s.name,on)}>
              <span className="flex justify-between gap-2"><b>{s.name}</b><span>{on?"✓ Added":"+ Add"}</span></span>
              <span className="block">{s.from} → {s.to} → {s.collection!.trader}</span>
              <span className="mt-1 flex flex-wrap gap-2 pointer-events-none">{s.cargo!.map(g=>
                <span key={g}><GoodIcon name={g} size={20}/> {g}</span>)}</span>
            </Button>;
          })}
        </div>
        <p className="mt-2 text-sm">Only simple collection routes appear here. Two-way cargo and multi-stop pickups stay separate.</p>
      </div>
      <div className="min-w-0">
        <strong>Ship for this route</strong>
        <div className="my-2"><Dropdown ariaLabel="Ship for this route" value={target}
          onChange={id=>{choose(id);if(id.startsWith("keep:")) pick(id.slice(5));}}
          options={targets.map(t=>({value:t.id,label:t.label+" · "+routeSlots(t.type)+" slots"}))}/></div>
        <div role="group" aria-label="Drop routes here" className={"rounded-lg border-2 border-dashed p-3 "+(over?"border-primary bg-accent":"border-border")}
          onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect="copy";hover(true);}}
          onDragLeave={e=>{if (!e.currentTarget.contains(e.relatedTarget as Node|null)) hover(false);}}
          onDrop={e=>{e.preventDefault();hover(false);pick(e.dataTransfer.getData("text/plain"));}}>
          <div className="flex flex-wrap justify-between gap-1 text-sm"><b>{vessel.label}</b><span>{cargo.length} / {slots} slots</span></div>
          {!cargo.length && <div className="py-6 text-center text-muted-foreground">Drop routes here</div>}
          {!!cargo.length && <div className="mt-2 text-sm">
            <b>{selected[0].from} → {selected[0].to}</b>
            <div>Minimum stock at {selected[0].from} (t)</div>
            {cargo.map(({good,stock,ship},i)=><label className="my-1 flex items-center gap-2" key={ship+good}>
              {i+1}. <GoodIcon name={good} size={22}/><span className="flex-1">{good}</span>
              <Input className="w-16!" inputMode="numeric" aria-label={"Keep "+good+" at source"}
                value={reserves[good] ?? String(stock)} onChange={e=>keep({...reserves,[good]:e.target.value})}/>
            </label>)}
          </div>}
        </div>
        {!!cargo.length && <div className="mt-3 grid gap-2 text-sm">
          <label>Sell overflow to <Dropdown ariaLabel="Overflow trader" value={buyer} onChange={sell}
            placeholder="Choose one trader" options={salePorts.filter(p=>p.region==="ow").map(p=>({value:p.name,label:p.name}))}/></label>
          {plan.tasks && <>
            <div>Release · {plan.tasks.slice(1).map(t=>t.after.name).join(", ") || "No ships"}</div>
            <div>{plan.minutes ? "Full lap "+plan.minutes+" min" : "Time the new lap including queues and trading."}
              {Number.isFinite(plan.maxLap) && <> · Max {Math.floor(plan.maxLap*100)/100} min</>}</div>
            {plan.incomplete && <span>Some goods have no recorded flow. Check their supply in game.</span>}
          </>}
          <div role="status">{plan.error || (plan.minutes && plan.minutes>plan.maxLap! ? "This lap is too slow for the recorded cargo." : "")}</div>
        </div>}
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
      <small>Tick off changes in Shipping Optimiser after making them in game.</small>
      <Button variant="primary" disabled={!plan.tasks || !!plan.minutes && plan.minutes>plan.maxLap!}
        onClick={()=>{if(plan.tasks){queueFleet(plan.tasks);close();}}}>Create checklist</Button>
    </div>
  </>;
}
