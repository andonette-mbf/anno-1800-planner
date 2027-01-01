import { PageStack } from "./ui/PageLayout";
import { residentRate } from "@/lib/journey";
import { destination } from "@/lib/distribution";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { GAME_CONTENT } from "@/lib/games";
import { availableCarrier } from "@/lib/routes";
import { nextShipLabel, useCompanion } from "@/lib/store";
import { shareableRate } from "@/lib/surplus";
import type { Ledgers } from "./trackerShared";
import { GOOD_NAMES_BY_GAME, TRADE_JOB } from "./FleetCard";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

const {shipTypes, shipHolds} = GAME_CONTENT.anno1800;

export function QuickShipment({from, hub, ledgers, selectFrom, review}: {review?:(route:{from:string;to:string})=>void; selectFrom:(name:string)=>void; from:string; hub?:string; ledgers:Ledgers}) {
  const {data, addShip, setShip} = useCompanion();
  const [choice, choose] = useState("");
  const [name, rename] = useState("");
  const [type, setType] = useState("Schooner");
  const [cargo, select] = useState<string[]>([]);
  const [query, search] = useState("");
  const [target, setTarget] = useState("");
  const [saved, report] = useState<{text:string;to:string}>();
  const destinations = data.islands.filter(n => n !== from);
  const assigned = [...new Set(cargo.map(g=>destination(data,g)).filter(n=>n && n!==from))];
  const suggested = assigned.length===1 ? assigned[0] : hub;
  const to = destinations.includes(target) ? target : suggested && suggested !== from ? suggested : destinations[0];
  const free = data.ships.filter(availableCarrier);
  const ship = free.find(s => choice === "ship:" + s.name);
  const creating = choice === "new";
  const vessel = creating ? name.trim() || nextShipLabel(data.ships,type) : ship?.name;
  const duplicate = creating && data.ships.some(s => s.name.toLowerCase() === name.trim().toLowerCase());
  const hull = creating ? type : ship?.type;
  const slots = Object.entries(shipHolds ?? {}).find(([k]) => k.toLowerCase() === hull?.toLowerCase())?.[1];
  const spare = new Map((ledgers[from] ?? []).map(row => [row.name, shareableRate(data,from,row)]));
  const q = query.trim().toLowerCase();
  // Show spare goods first. A player can also record a route before production starts.
  const goods = GOOD_NAMES_BY_GAME.anno1800.filter(g => cargo.includes(g) ||
    (q ? g.toLowerCase().includes(q) : (spare.get(g) ?? 0) > 1e-9));
  function reset() {
    choose("");
    rename("");
    search("");
    select([]);
  }
  const ready = vessel && !duplicate && to && cargo.length && (!slots || cargo.length <= slots);
  function send() {
    if (!ready || !vessel) return;
    const route = {doing:TRADE_JOB, from, to, cargo};
    if (ship) setShip(data.ships.indexOf(ship),route);
    else if (creating) addShip(name,type,route);
    report({to,text:`Recorded ${vessel} · ${from} → ${to} · ${cargo.join(", ")}.` +
      (cargo.some(g=>residentRate(ledgers,from,to,g)>1e-9) ? ` After two drops at ${to}, check Journey times in Trade.` : "")});
    reset();
  }
  return <PageStack className="text-sm" aria-label="Quick shipment">
    <div className="flex flex-wrap items-center gap-2">
      <Label className="flex min-w-0 items-center gap-2"><strong>1. From</strong>
      <Dropdown className="w-auto! max-w-full" ariaLabel="Island goods" value={from} onChange={selectFrom}
        options={data.islands.map(value=>({value,label:value}))} />
      </Label>
      <Label className="flex min-w-0 items-center gap-2"><strong>To</strong>
      <Dropdown className="w-auto! max-w-full" ariaLabel="Shipment destination" value={to} onChange={setTarget}
        options={destinations.map(value=>({value,label:value}))} /></Label>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <strong>2. Ship</strong>
      <Dropdown className="w-auto! max-w-full" ariaLabel="Choose ship" placeholder="Choose ship…" value={ship || creating ? choice : ""}
        options={[...free.map(s => ({value:"ship:"+s.name,label:s.name})),{value:"new",label:"+ New ship"}]}
        onChange={v => {choose(v); report(undefined);}} />
      {!creating && <Button variant={free.length ? "outline" : "primary"} onClick={()=>{choose("new");report(undefined);}}>+ Add ship</Button>}
      {!creating && !free.length && <small>No idle ships. Add one here or edit a recorded ship.</small>}
      {creating && <>
        <Dropdown className="w-auto! max-w-full" ariaLabel="Shipment ship type" value={type} onChange={setType}
          options={shipTypes.map(value=>({value,label:value}))} />
        <Input aria-label="Shipment ship name" className="w-40!" placeholder="Name (optional)" value={name} onChange={e=>rename(e.target.value)} />
      </>}
      {duplicate && <span role="alert">That ship already exists. Edit its route in Fleet.</span>}
    </div>

      <div className="flex flex-wrap items-center gap-2">
        <b>3. Tick cargo · {cargo.length}{slots ? " / "+slots : ""} selected</b>
        <Input type="search" className="min-w-32 flex-1" aria-label="Find cargo" placeholder="Find any good, even with none spare…" value={query} onChange={e=>search(e.target.value)} />
      </div>
      <span>Spare goods at {from} after local use and recorded shipments</span>
      <div className="shipmentCargo max-h-60 overflow-y-auto">
        {goods.map(g => <Label key={g} className="flex min-w-0 cursor-pointer items-center gap-2 rounded bg-background px-2 py-1.5">
          <Checkbox aria-label={"Load "+g} checked={cargo.includes(g)} disabled={!!slots && cargo.length >= slots && !cargo.includes(g)}
            onCheckedChange={on=>select(old=>on ? [...old,g] : old.filter(x=>x!==g))} />
          <GoodIcon game="anno1800" name={g} size={20} /><span className="min-w-0 wrap-anywhere whitespace-normal!">{g}</span>
          <small className="ml-auto shrink-0">{(spare.get(g) ?? 0)>1e-9 ? fmt(spare.get(g)!,3)+" t/min spare" : "None spare"}</small>
        </Label>)}
        {!goods.length && <span>{q ? "No matching goods." : "Nothing spare yet. Search to add cargo."}</span>}
      </div>
      {assigned.some(n=>n!==to) && <p>Selected cargo has other assigned hubs. Check the destination or split this shipment.
        {" "}{cargo.map(g=>g+" → "+(destination(data,g) ?? "direct")).join(" · ")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" className="disabled:opacity-50" disabled={!ready} onClick={send}>Send to {to}</Button>
        {(choice || cargo.length > 0 || query) && <Button variant="ghost" onClick={reset}>Cancel</Button>}
        <span role="status">{saved && !choice && !cargo.length ? <>{saved.text} {review &&
          <Button variant="outline" onClick={()=>review({from,to:saved.to})}>View route</Button>}</> :
          !creating && !ship ? "Choose a ship or add one." : !vessel ? "Choose a ship type." :
          duplicate ? "" : !cargo.length ? "Tick the goods this ship carries." :
          slots && cargo.length > slots ? "Untick goods to fit the ship." :
          vessel+" · "+from+" → "+to+" · "+cargo.join(", ")}</span>
      </div>
  </PageStack>;
}
