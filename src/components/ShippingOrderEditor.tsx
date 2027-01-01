import { useState } from "react";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Suggest } from "./ui/Suggest";
import { GOODS } from "@/lib/data";
import { GAME_CONTENT } from "@/lib/games";
import { availableCarrier } from "@/lib/shipping";
import { lapKey } from "@/lib/routeTiming";
import { salePorts, saleStop } from "@/lib/traderStops";
import { shipLabels, useCompanion, type ShipItem } from "@/lib/store";
import { unlockedShips } from "@/lib/unlockedShips";
import type { FleetOrder, FleetTask } from "@/lib/fleetOrders";

const goods=[...new Set(Object.values(GOODS).map(g=>g.name))].sort();
const {shipHolds,shipUpkeep}=GAME_CONTENT.anno1800;
const slots=(s:ShipItem)=>shipHolds?.[s.type ?? ""] ?? 0;
const option=(value:string)=>({value,label:value});
const buyers=salePorts.filter(p=>p.region==="ow").map(p=>option(p.name));

export function simpleOrder(s:ShipItem) {
  return !s.a7sRoute && !s.observed && !s.via?.length && !s.collection?.pickups &&
    !s.collection?.returnTrader && !s.collection?.permanent?.length && s.doing!=="Idle";
}

type Props={
  order?:FleetOrder;
  reserved:string[];
  save:(task:FleetTask)=>void;
  label:string;
  locked?:boolean;
  replace?:boolean;
};

export function ShippingOrderEditor(props:Props) {
  const [open,show]=useState(false);
  return <Dialog open={open} onOpenChange={show}>
    <DialogTrigger asChild><Button variant="outline" aria-label={props.label+(props.order ? " · "+props.order.after.name : "")}>
      {props.label}
    </Button></DialogTrigger>
    {open && <DialogContent className="box-border max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogTitle>{props.order ? "Edit shipping instructions" : "Plan a route"}</DialogTitle>
      <DialogDescription>Save the instructions here. Tick them off once the route is running in game.</DialogDescription>
      <Editor {...props} save={task=>{props.save(task);show(false);}}/>
    </DialogContent>}
  </Dialog>;
}

function Editor({order,reserved,save,locked,replace}:Props) {
  const {data}=useCompanion();
  const original=order?.after;
  const idle=data.ships.filter(s=>availableCarrier(s) && slots(s) && !reserved.includes(s.name) && s.name!==original?.name);
  const label=shipLabels([...data.ships,...reserved.map(name=>({name}))]);
  // Switching away from a working ship needs a separate release decision.
  const fixed=locked || order?.purchaseTitle || (!replace && order?.before && !availableCarrier(order.before));
  const choices=[
    ...(original ? [{before:order!.before,ship:original}] : []),
    ...(!fixed ? idle.map(ship=>({before:ship,ship})) : []),
    ...(!fixed ? unlockedShips(data).filter(type=>order?.before || original?.type!==type)
      .map(type=>({before:undefined,ship:{type,name:label(type)} as ShipItem})) : []),
  ];
  const [selected,choose]=useState(choices[0].ship.name);
  const choice=choices.find(c=>c.ship.name===selected);
  const {before,ship}=choice ?? choices[0];
  const replacing=replace && ship.name!==original?.name;
  const [from,pickFrom]=useState(original?.from ?? "");
  const [to,pickTo]=useState(original?.to ?? "");
  const [cargo,setCargo]=useState(original?.cargo ?? []);
  const [back,setBack]=useState(original?.returnCargo ?? []);
  const [trader,sell]=useState(original?.collection?.trader ?? "");
  const [keep,setKeep]=useState<Record<string,string>>(Object.fromEntries(cargo.map((good,i)=>
    [good,String(original?.collection?.minimums[i] ?? 0)])));
  const minimums=cargo.map(g=>Number(keep[g] ?? "0"));
  const stop=saleStop(data.islandSetups,from,to);
  const dedicated=!!trader || !!stop;
  const used=dedicated ? cargo.length+back.length : Math.max(cargo.length,back.length);
  const capacity=slots(ship);
  const problem=!choice ? "That ship is no longer available." :
    !from || !to ? "Choose both ports." : from===to ? "Choose two different islands." :
    !data.islands.includes(from) || !data.islands.includes(to) ? "Choose islands in this save." :
    replacing && (original?.from!==from || original.to!==to ||
      JSON.stringify(original.cargo ?? [])!==JSON.stringify(cargo) ||
      JSON.stringify(original.returnCargo ?? [])!==JSON.stringify(back)) ?
      "Keep the same ports and cargo when replacing a ship." :
    !cargo.length ? "Add outbound cargo." : used>capacity ? "This ship needs "+used+" slots and has "+capacity+"." :
    trader && cargo.some((g,i)=>keep[g]==="" || !Number.isSafeInteger(minimums[i]) || minimums[i]<0)
      ? "Enter whole tonnes of stock to keep." : "";
  function submit() {
    if (problem) return;
    const after:ShipItem={...(before ?? {name:ship.name,type:ship.type}),doing:"Trade route",from,to,cargo};
    if (back.length) after.returnCargo=back;
    else delete after.returnCargo;
    if (trader) after.collection={trader,minimums};
    else delete after.collection;
    if (!before || lapKey(before,data.islandSetups)!==lapKey(after,data.islandSetups)) {
      delete after.rt;
      delete after.laps;
    }
    const note=["Load "+cargo.join(" + ")+" at "+from+". Unload at "+to+".",
      trader && cargo.map((g,i)=>"Keep "+minimums[i]+" t of "+g+" at "+from+".").join(" "),
      back.length>0 && "Return to "+from+" with "+back.join(" + ")+".",
      trader ? "Sell overflow at "+trader+"." : stop && "Keep the stop at "+stop.name+".",
      "Check quantities and lap time in game."].filter(Boolean).join(" ");
    save({before,after,title:(before?"Assign ":"Build or buy and assign ")+ship.name+" · "+from+" → "+to,note});
  }
  function manifest(title:string,list:string[],change:(list:string[])=>void,returning=false) {
    return <div className="grid gap-2">
      <strong>{title}</strong>
      {list.map(g=><div key={g} className="flex flex-wrap items-center gap-2">
        <GoodIcon name={g} size={25}/><span className="flex-1">{g}</span>
        {!returning && trader && <label className="flex items-center gap-1">Keep
          <Input className="w-20!" aria-label={"Reserve for "+g} type="number" min={0}
            value={keep[g] ?? "0"} onChange={e=>setKeep({...keep,[g]:e.target.value})}/> t</label>}
        {!locked && <Button variant="outline" aria-label={"Remove "+g+" from "+title}
          onClick={()=>change(list.filter(x=>x!==g))}>Remove</Button>}
      </div>)}
      {!locked && <Suggest key={JSON.stringify(list)} strict options={goods.filter(g=>!cargo.includes(g) && !back.includes(g))}
        aria-label={"Add "+title.toLowerCase()} placeholder="Find goods" onPick={g=>change([...list,g])}/>}
    </div>;
  }
  return <div className="grid min-w-0 gap-4 text-sm">
    <div className="grid gap-1">Ship
      <Dropdown ariaLabel="Ship for assignment" value={selected} onChange={choose} disabled={choices.length===1}
        options={choices.map(({before,ship:s})=>({value:s.name,label:(before?s.name:"New "+s.type)+" · "+slots(s)+" slots"}))}/>
      <span>{ship.name} · {ship.type} · {used} of {capacity} slots{shipUpkeep?.[ship.type!] != null && " · "+shipUpkeep[ship.type!]+" gold/min"}</span>
    </div>
    <div className="grid grid-cols-2 gap-3">
      <div className="grid min-w-0 gap-1">Load at<Dropdown ariaLabel="Load at" value={from} onChange={pickFrom}
        disabled={locked} placeholder="Choose island" options={data.islands.map(option)}/></div>
      <div className="grid min-w-0 gap-1">Unload at<Dropdown ariaLabel="Unload at" value={to} onChange={pickTo}
        disabled={locked} placeholder="Choose island" options={data.islands.map(option)}/></div>
    </div>
    {manifest("Outbound cargo",cargo,setCargo)}
    {(!locked || !!back.length) && manifest("Return cargo",back,setBack,true)}
    {trader && <div className="grid gap-1">Sell overflow at
      <Dropdown ariaLabel="Sell overflow at" value={trader} onChange={sell} options={buyers}/></div>}
    {locked && <small>This move releases another ship. Keep its cargo and ports together.</small>}
    {replacing && <strong>Assign {ship.name} first, then release {original?.name}. Both steps will appear in your plan.</strong>}
    {stop && !trader && <small>Includes the stop at {stop.name}.</small>}
    <div role="status">{problem || "Allow 50 t per slot. Check the new load and lap time in game."}</div>
    <Button variant="primary" disabled={!!problem} onClick={submit}>Save to plan</Button>
  </div>;
}
