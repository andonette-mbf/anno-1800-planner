"use client";
import { useState } from "react";
import { hubGoods } from "@/lib/distribution";
import { GAME_CONTENT } from "@/lib/games";
import { pickupTask } from "@/lib/mapPickups";
import { trader } from "@/lib/seedChart";
import { availableCarrier } from "@/lib/shipping";
import { nextShipLabel, useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import Dropdown from "./ui/Dropdown";
import { Input } from "./ui/input";
import Suggest from "./ui/Suggest";
import { Chip } from "./ui/Chip";

const goods=[...new Set(["Bricks","Steel","Steel Beams",...hubGoods])];

export function MapPickups({stops,title,type,invalidLap,onCreate}:{invalidLap:boolean;stops:string[];title:(id:string)=>string;type:string;onCreate:()=>void}) {
  const {data,queueFleet}=useCompanion();
  const [chosen,setHub]=useState("");
  const [loads,setLoads]=useState<Record<string,string[]>>({});
  const [ship,choose]=useState("");
  const [custom,rename]=useState("");
  const islands=stops.filter(s=>!trader(s));
  const hub=islands.includes(chosen)?chosen:islands[islands.length-1];
  if(islands.length<2) return <p>Choose a pickup island and a drop-off island on the map.</p>;
  // The ship unloads once per lap. Rotate so all pickups precede that call.
  const at=stops.indexOf(hub);
  const ordered=[...stops.slice(at+1),...stops.slice(0,at)];
  const sale=trader(ordered[0])?.name ?? "";
  const pickupIds=ordered.slice(sale?1:0);
  const pickups=pickupIds.map(id=>({from:title(id),goods:loads[id] ?? []}));
  const count=new Set(pickups.flatMap(p=>p.goods)).size;
  const capacity=GAME_CONTENT.anno1800.shipHolds![type];
  const idle=data.ships.filter(s=>availableCarrier(s) && !s.returnCargo?.length && s.type===type);
  const before=idle.find(s=>s.name===ship);
  const vessel=before?.name ?? (custom.trim() || nextShipLabel(data.ships,type));
  const change=(id:string,items:string[])=>setLoads({...loads,[id]:items});
  const duplicate=pickups.find(p=>p.goods.some(g=>data.ships.some(s=>s.to===title(hub) &&
    (s.collection?.pickups ?? [{from:s.from,goods:s.cargo}]).some(x=>x.from===p.from && x.goods?.includes(g)))));
  const problem=invalidLap ? "Correct the full lap or leave it blank." : pickupIds.some(id=>trader(id)) ? "Put one optional overflow trader immediately after the hub." :
    pickups.some(p=>!p.goods.length) ? "Select cargo at each pickup." :
    count>capacity ? "Choose a larger ship or remove goods." :
    !before && data.ships.some(s=>s.name.toLowerCase()===vessel.toLowerCase()) ? "That ship name is already in use." :
    data.quests.some(q=>q.fleet) ? "Finish or cancel the current fleet plan before creating another." : "";
  return <div>
    <h2>Pickup instructions</h2>
    <label>Unload everything at
      <Dropdown ariaLabel="Drop-off hub" value={hub} onChange={setHub} options={islands.map(value=>({value,label:title(value)}))}/>
    </label>
    {pickupIds.map(id=>trader(id)?null:<div key={id} className="my-3">
      <b>Collect at {title(id)}</b>
      <Suggest strict key={JSON.stringify(loads[id])} aria-label={"Collect at "+title(id)} placeholder="Search goods"
        options={goods.filter(g=>!loads[id]?.includes(g))} onPick={good=>change(id,[...loads[id]??[],good])}/>
      <div className="chips">{loads[id]?.map(g=><Chip key={g} lit onClick={()=>change(id,loads[id].filter(t=>t!==g))}>{g} ×</Chip>)}</div>
    </div>)}
    {sale && <p>Sell any overflow at {sale} after unloading.</p>}
    <p>{count} distinct goods · {capacity} slots on a {type}. Each slot holds up to 50 t of one good.</p>
    <Dropdown ariaLabel="Collection ship" value={before?.name ?? ""} onChange={choose}
      options={[{value:"",label:"Build or buy a "+type},...idle.map(s=>({value:s.name,label:s.name}))]}/>
    {!before && <Input aria-label="New ship name" value={custom} placeholder={vessel} onChange={e=>rename(e.target.value)}/>}
    {duplicate && <p>A ship already carries some of this cargo from {duplicate.from}. Check before adding another.</p>}
    <p>{problem || "Creates a task. Confirm once the ship is running in game."}</p>
    <Button variant="primary" disabled={!!problem} onClick={()=>{
      queueFleet([pickupTask(vessel,type,pickups,title(hub),sale,before)]);
      onCreate();
    }}>Create route</Button>
  </div>;
}

export function MapOrders(){
  const {data,toggleQuest,closeFleet}=useCompanion();
  return <>{data.quests.map((q,i)=>{
    const order=q.fleet;
    if(!order?.after.collection?.pickups) return null;
    return <section className="my-3 rounded-lg border border-border p-3" key={q.id}>
      <b>{q.done?"Running":"Planned"} · {q.t}</b>
      <p>{q.note}</p>
      <div className="flex flex-wrap gap-2">
        {!q.done && <Button variant="primary" onClick={()=>toggleQuest(i,true)}>Running in game</Button>}
        {q.done && <Button variant="outline" onClick={()=>closeFleet(order.batch,false)}>Finish plan</Button>}
        <Button variant="outline" onClick={()=>closeFleet(order.batch,true)}>{q.done?"Undo route":"Cancel plan"}</Button>
      </div>
    </section>
  })}</>;
}
