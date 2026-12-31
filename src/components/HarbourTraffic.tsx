import { useState } from "react";
import { harbourOrders, harbourTraffic } from "@/lib/harbourTraffic";
import type { LedgerRow } from "@/lib/ledger";
import { Dropdown } from "./ui/Dropdown";
import { availableCarrier, lapMinutes } from "@/lib/shipping";
import { shipLabels, useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const round=(n:number)=>Number(n.toFixed(1));

export function HarbourTraffic({ledgers,otherOrders}:{otherOrders:string[];ledgers:Record<string,LedgerRow[]>}) {
  const {data}=useCompanion();
  const swap=harbourTraffic(data,ledgers);
  if (!swap) return null;
  return <Proposal key={JSON.stringify([swap.ships,swap.type])} swap={swap} otherOrders={otherOrders}/>;
}

function Proposal({swap,otherOrders}:{otherOrders:string[];swap:NonNullable<ReturnType<typeof harbourTraffic>>}) {
  const {data,queueFleet,addShip}=useCompanion();
  const [time,setTime]=useState("");
  const {from,to,trader,cargo,ships,type,visits,minLap,maxLap}=swap;
  const available=data.ships.filter(s=>s.type===type && availableCarrier(s) && !s.a7sId);
  const [choice,pick]=useState(swap.idle?.name ?? "");
  const [name,rename]=useState("");
  const idle=available.find(s=>s.name===choice);
  const alternative=idle && otherOrders.includes(idle.name);
  const duplicate=data.ships.some(s=>s.name.toLowerCase()===name.trim().toLowerCase());
  const minutes=time ? lapMinutes(time) : swap.minutes;
  const fits=minutes ? minutes>minLap && minutes<=maxLap : !time.trim();
  const replacement=idle ? idle.name+" ("+type+")" : "a new "+type;
  return <section aria-label="Reduce harbour traffic" className="my-3 rounded-lg border border-border bg-card p-4">
    <h2 className="text-lg font-semibold">Reduce harbour traffic</h2>
    <div className="my-2 flex flex-wrap items-center gap-2 text-sm">
      <label>Replacement <Dropdown ariaLabel="Replacement ship" value={idle?.name ?? ""}
        options={[...available.map(s=>({value:s.name,label:s.name})),{value:"",label:"Build or buy "+type}]}
        onChange={v=>{pick(v);setTime("");}}/></label>
      <Input className="w-40!" placeholder={type+" name"} aria-label={"Idle "+type+" name"} value={name} onChange={e=>rename(e.target.value)}/>
      <Button variant="outline" disabled={!name.trim() || duplicate} onClick={()=>{
        addShip(name.trim(),type); pick(name.trim()); rename(""); setTime("");
      }}>Add idle {type}</Button>
      {duplicate && <small>Already in your fleet.</small>}
    </div>
    <strong>Combine {ships.map(s=>s.name).join(" and ")} on {replacement}</strong>
    <div>{[from,to,trader].filter(Boolean).join(" → ")}</div>
    <div className="my-2 text-sm">{cargo.join(" · ")}</div>
    <div className="text-sm">
      <b>{round(visits)} visits per hour at each port now</b>
      {minutes ? " → "+round(60/minutes)+" with one "+type :
        " → "+round(visits/2)+" if the replacement takes "+round(2*minLap)+" min per lap"}
      <div>Route upkeep · {swap.oldUpkeep} → {swap.upkeep} gold/min. Freed ships stay in your fleet.</div>
    </div>
    {alternative && <div className="mt-2 text-sm font-semibold">This replaces the suggested assignment for {idle?.name} below.</div>}
    <div className="mt-2 text-sm">To cut visits and carry all the goods, aim for a full lap over {Math.ceil(minLap*100)/100} and at most {Math.floor(maxLap*100)/100} min.</div>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <label>{type} lap (optional) <Input className="w-32!" aria-label={type+" lap for combined route"} value={time}
        placeholder={swap.minutes ? round(swap.minutes)+" min" : "mm:ss"} onChange={e=>setTime(e.target.value)}/></label>
      <Button variant="outline" disabled={!fits || !!name.trim()} onClick={()=>{
        const orders=harbourOrders({...swap,idle},shipLabels(data.ships));
        if (!minutes) orders[0].note+=" Check the full lap including queues and trading before releasing the old ships.";
        queueFleet(orders);
      }}>
        Plan this swap
      </Button>
    </div>
    <div role="status" className="mt-1 text-sm">{name.trim() ? "Add the named ship or clear its name first." : !minutes ? time ? "Use minutes or mm:ss." : "Plan now and time a full lap including queues and trading before releasing the old ships."
      : minutes<=minLap ? "This lap would not reduce visits." : minutes>maxLap ? "Too slow to carry all the cargo."
      : "Fits · "+round(100*(1-60/minutes/visits))+"% fewer visits. Planning adds a checklist."}</div>
  </section>;
}
