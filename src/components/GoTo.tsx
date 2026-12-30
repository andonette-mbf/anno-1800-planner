import { useEffect, useState } from "react";
import { useCompanion } from "@/lib/store";
import { GAME_CONTENT } from "@/lib/games";
import { centralHub } from "@/lib/distribution";
import type { IslandVisit } from "@/lib/advisor";
import type { TrackerSection } from "./AppShell";
import type { ShipView } from "./ShipsView";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";

export type Jump = { view: TrackerSection | "calc"; panel?: ShipView; anchor?: string;
  island?: IslandVisit; route?: {from:string; to:string} };

export function GoTo({pages,pick,manage}:{
  pages:[Jump["view"],string][];
  pick:(jump:Jump)=>void;
  manage:(page:"saves"|"backups")=>void;
}) {
  const {game,data} = useCompanion();
  const [open,setOpen] = useState(false);
  useEffect(()=>{
    function shortcut(e:KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==="k" && !e.altKey) {
        e.preventDefault();
        setOpen(v=>!v);
      }
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  },[]);
  const anno = game==="anno1800";
  const runs = new Map<string,{from:string;to:string;terms:Set<string>;via?:string[]}>();
  function add(from:string,to:string,terms:string[],via?:string[]) {
    const key=JSON.stringify([from,to]);
    const run=runs.get(key) ?? {from,to,terms:new Set<string>()};
    terms.forEach(t=>run.terms.add(t));
    runs.set(key,{...run,...(via?.length && {via})});
  }
  if (open) {
    for (const l of data.islandLinks) {
      if (!data.ships.some(s=>s.from===l.from && s.via?.includes(l.to) && s.cargo?.includes(l.good) &&
          s.doing!=="Destroyed" && s.doing!=="Decommissioned")) add(l.from,l.to,[l.good]);
    }
    for (const s of data.ships) if (s.from && s.to && s.doing!=="Destroyed" && s.doing!=="Decommissioned")
      add(s.from,s.to,[s.name,...s.via??[],...s.cargo??[]],s.via);
  }
  const item=(name:string,target:Jump| "saves" | "backups", hint="")=>
    <CommandItem key={name} value={name} keywords={[hint]} onSelect={()=>{
      setOpen(false);
      if(typeof target==="string") manage(target); else pick(target);
    }}>{name}</CommandItem>;
  const dist=(name:string,anchor:string,hint="")=>item(name,{view:"distribution",anchor},hint);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button variant="outline" title="Find a screen (Ctrl or ⌘ K)" aria-label="Go to">Go to ▾</Button></PopoverTrigger>
    <PopoverContent align="start" collisionPadding={10} className="w-[min(24rem,92vw)] p-0" onCloseAutoFocus={e=>e.preventDefault()}>
      <Command label="Planner shortcuts">
        <CommandInput placeholder="Find a screen, island, ship or cargo…" aria-label="Find a screen" />
        <CommandList className="max-h-[min(60vh,26rem)]">
          <CommandEmpty>No matches. Try an island or a good.</CommandEmpty>
          <CommandGroup heading="Trade & ships">
            {anno && item("Journey times and route checks",{view:"ships",panel:"routes",anchor:"journeys"},"timings speed delivery drop offs round trips production capacity")}
            {item("Fleet",{view:"ships",panel:"fleet"},"ship names equipment")}
            {item("Trade routes",{view:"ships",panel:"routes"})}
            {!!GAME_CONTENT[game].slotTons && <>
              {item("Route setup",{view:"ships",panel:"setup"},"assign imports")}
              {item("Cargo planner",{view:"ships",panel:"planner"},"ship slots")}
            </>}
            {anno && item("Distribution circuits",{view:"ships",panel:"circuits"},"multiple stops")}
          </CommandGroup>
          {anno && data.islands.length>1 && <CommandGroup heading="Distribution">
            {dist("Record a shipment","send","send ship")}
            {dist("Recorded shipments","recorded","loads reserves")}
            {dist("Hubs by region and goods","hubs","central distro")}
            {dist("Distribution strategy","strategy","stock fleet")}
            {dist("Suggested deliveries and goods settings","deliveries","surplus imports")}
            {centralHub(data) && dist("Production for other islands","orders","factories shortages")}
            {dist("Final trader stops","traders","sell excess")}
          </CommandGroup>}
          <CommandGroup heading="Planner">
            {pages.map(([view,title])=>item(title,{view}))}
            {item("Manage saves","saves")}
            {item("Backups","backups","restore export")}
          </CommandGroup>
          {!!runs.size && <CommandGroup heading="Routes by ship or cargo">
            {[...runs.values()].map(({from,to,terms,via})=>item([from,...via??[],to].join(" → "),{view:"ships",route:{from,to}},[...terms].join(" ")))}
          </CommandGroup>}
          {data.islands.map(name=><CommandGroup key={name} heading={name}>
            {item(name+" · Inventory",{view:"islands",island:{name}},"buildings farms")}
            {item(name+" · Production ledger",{view:"islands",island:{name,panel:"ledger"}},"goods supply")}
            {anno && item(name+" · Surplus management",{view:"islands",island:{name,panel:"stock"}},"warehouse stock")}
            {item(name+" · Resources",{view:"islands",island:{name,panel:"resources"}},"fertilities deposits")}
          </CommandGroup>)}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}
