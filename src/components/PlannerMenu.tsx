"use client";

import { screenTitles } from "./screenTitles";
import { useRef } from "react";
import { faHouse } from "@/lib/fa";
import { useCompanion } from "@/lib/store";
import { cultureOn } from "@/lib/culture";
import { GAME_CONTENT } from "@/lib/games";
import { centralHub } from "@/lib/distribution";
import type { IslandVisit } from "@/lib/advisor";
import type { TrackerSection } from "./AppShell";
import type { ShipView } from "./ShipsView";
import { Menubar, MenubarContent, MenubarGroup, MenubarItem, MenubarLabel,
  MenubarMenu, MenubarSeparator, MenubarTrigger } from "./ui/menubar";

const screens = {
  goods:["usage"],
  overview:["advisor","import","coverage","supply"], calc:["calc-inputs","calc-results"],
  distribution:["send","recorded","hubs","deliveries","orders","strategy","traders"],
  tasks:["taskpop","taskNotes"], ships:["journeys"],
} as const;
export type Screen = typeof screens[keyof typeof screens][number];
export function screenFor(view:string, anchor?:string):Screen | undefined {
  if (view==="goods" || view==="overview" || view==="calc" || view==="distribution" || view==="tasks" || view==="ships")
    return screens[view].find(id=>id===anchor);
}

export type Jump = { view: TrackerSection | "calc"; panel?: ShipView; anchor?: string;
  island?: IslandVisit; route?: import("@/lib/supplyAlerts").RouteVisit; ship?: {idx:number; name:string}; taskIsland?:string; collection?: string;
  allTasks?: boolean; taskTool?: "task" | "building"; addIsland?: boolean };
export type Target = Jump | "saves" | "backups";
type Entry = { name:string; target:Target; hint?:string };
type Group = { label?:string; items:Entry[] };
type Page = Jump["view"];
type Props = {
  pages:[Page,string,typeof faHouse][];
  shown:Page;
  select:(target:Target)=>void;
};

const alphabetic = (a:string,b:string)=>a.localeCompare(b,"en",{numeric:true,sensitivity:"base"});

export function islandTools(name:string,anno:boolean):Entry[] {
  function tool(title:string,panel?:IslandVisit["panel"],hint?:string):Entry {
    return {name:title,target:{view:"islands",island:{name,panel}},hint};
  }
  return [
    tool("Inventory","inventory","buildings farms"),
    tool("Resident details","residents","population workforce houses"),
    tool("Production","ledger","goods supply ledger"),
    ...(anno ? [tool("Spare goods","stock","warehouse stock surplus management")] : []),
    tool("Fertilities and deposits","resources","resources"),
    ...(anno ? [tool("Island purpose","purpose","export goals")] : []),
  ];
}

// Keep the search results and the menu destinations in the same order.
export function usePlannerMenus() {
  const {game,data}=useCompanion();
  const anno=game==="anno1800";
  const islands=[...data.islands].sort(alphabetic);
  const runs=new Map<string,{from:string;to:string;terms:Set<string>;via?:string[]}>();
  function add(from:string,to:string,terms:string[],via?:string[]) {
    const key=JSON.stringify([from,to]);
    const run=runs.get(key) ?? {from,to,terms:new Set<string>()};
    terms.forEach(t=>run.terms.add(t));
    runs.set(key,{...run,...(via?.length && {via})});
  }
  const active=data.ships.filter(s=>s.from && s.to && s.doing!=="Destroyed" && s.doing!=="Decommissioned");
  for (const l of data.islandLinks) {
    if (!active.some(s=>(s.from===l.from && s.via?.includes(l.to) && s.cargo?.includes(l.good)) ||
      (s.to===l.from && s.from===l.to && s.returnCargo?.includes(l.good)))) add(l.from,l.to,[l.good]);
  }
  for (const s of active) add(s.from!,s.to!,[s.name,...s.via??[],...s.cargo??[],...s.returnCargo??[]],s.via);
  const routes=[...runs.values()].map(({from,to,terms,via}):Entry=>({
    name:[from,...via??[],to].join(" → "),target:{view:"ships",route:{from,to}},hint:[...terms].join(" "),
  })).sort((a,b)=>alphabetic(a.name,b.name));
  const menus:Record<Page,Group[]>={overview:[],goods:[],islands:[],tasks:[],distribution:[],ships:[],culture:[],calc:[]};
  function group(view:Page,label?:string) {
    const items:Entry[]=[];
    menus[view].push({label,items});
    return (name:string,options:Omit<Jump,"view">={},hint?:string)=>items.push({name,target:{view,...options},hint});
  }
  const overview=group("overview");
  overview("Playthrough overview");
  if (islands.length) {
    if (anno) overview(screenTitles["advisor"],{anchor:"advisor"},"capitals regions");
    overview(screenTitles["supply"],{anchor:"supply"},"shortages");
    overview(screenTitles["coverage"],{anchor:"coverage"});
  }
  const saves:Group={label:"Playthrough",items:[]};
  if (anno) saves.items.push({name:screenTitles.import,target:{view:"overview",anchor:"import"},hint:"a7s"});
  saves.items.push({name:"Manage saves",target:"saves"},{name:"Backups",target:"backups",hint:"restore export"});
  menus.overview.push(saves);

  const visit=group("islands");
  for (const name of islands) visit(name,{island:{name}});
  const island=group("islands");
  island("All islands");
  island("Add an island",{addIsland:true});

  if (anno) {
    const goods=group("goods");
    goods("Usage",{anchor:"usage"},"supply demand bars shortages spare capacity");
    goods("Goods overview",{anchor:"goods-overview"},"surplus unlocked policies");
    goods("Collection routes",{anchor:"goods-collections"},"hub pickups overflow neutral trader");
  }
  const tasks=group("tasks");
  tasks("All tasks",{allTasks:true});
  tasks("Add a task",{taskTool:"task"});
  if (islands.length) tasks("Record a building",{taskTool:"building"});
  const planning=group("tasks","Planning");
  if (islands.length) planning(screenTitles["taskpop"],{anchor:"taskpop"},"population houses workforce");
  planning(screenTitles["taskNotes"],{anchor:"taskNotes"});

  const dist=group("distribution");
  dist("Distribution overview");
  if (islands.length>1) {
    dist(screenTitles["send"],{anchor:"send"},"send ship");
    dist(screenTitles["recorded"],{anchor:"recorded"},"loads reserves");
    const supply=group("distribution","Supply planning");
    supply(screenTitles["hubs"],{anchor:"hubs"},"central distro");
    supply(screenTitles["deliveries"],{anchor:"deliveries"},"surplus imports Suggested deliveries and goods settings");
    if (centralHub(data)) supply(screenTitles["orders"],{anchor:"orders"},"factories shortages Production for other islands");
    supply(screenTitles["strategy"],{anchor:"strategy"},"stock fleet");
    supply(screenTitles["traders"],{anchor:"traders"},"sell excess Final trader stops");
  }
  const ships=group("ships");
  ships("Fleet",{panel:"fleet"},"ship names equipment");
  ships("Trade routes",{panel:"routes"});
  if (anno) ships(screenTitles["journeys"],{panel:"routes",anchor:"journeys"},"timings speed delivery drop offs round trips production capacity");
  if (GAME_CONTENT[game].slotTons) {
    const plan=group("ships","Planning");
    if (anno) plan("Shipping Optimiser",{panel:"optimiser"},"checklist optimise optimize fleet cargo");
    plan("Route setup",{panel:"setup"},"assign imports");
    plan("Cargo planner",{panel:"planner"},"ship slots");
    if (anno) plan("Distribution circuits",{panel:"circuits"},"multiple stops");
  }
  menus.ships.push({label:"Recorded routes",items:routes});

  const culture=group("culture");
  culture("All collections",{collection:""},"zoo museum botanical garden");
  const collection=group("culture","Collections by island");
  for (const name of islands) if (cultureOn(data.islandChecks[name]??[],game).length) collection(name,{collection:name});
  const calc=group("calc");
  calc(screenTitles["calc-inputs"],{anchor:"calc-inputs"},"goods population");
  calc(screenTitles["calc-results"],{anchor:"calc-results"},"production chains ratios");
  return {menus,islands,anno};
}

// Keep the complete destination list for Go to and the distribution page.
// The trade dropdown stays the same size as ships and routes are added.
function tradeMenu(menus:Record<Page,Group[]>, views:Page[]):Group[] {
  const items:Entry[]=[];
  for (const view of views) for (const group of menus[view]) for (const entry of group.items) {
    const target=entry.target;
    if (typeof target==="string") continue;
    if (target.anchor==="hubs") items.push({...entry,name:"Hubs"});
    if (target.view==="ships" && !target.anchor &&
        (target.panel==="routes" || target.panel==="fleet" || target.panel==="optimiser")) items.push(entry);
  }
  return [...(views.includes("goods") ? menus.goods : []), {items}];
}

const sections: [string, Page[]][] = [
  ["Tasks",["tasks"]], ["Islands",["islands"]],
  ["Trade",["goods","distribution","ships"]], ["Tools",["calc","overview","culture"]],
];

export function PlannerMenu({pages,shown,select}:Props) {
  const {menus}=usePlannerMenus();
  const selected=useRef(false);
  const available = new Map(pages.map(([id,title])=>[id,title]));
  return <nav id="appnav" aria-label="Planner">
    <Menubar className="playNav mx-auto flex items-center" aria-label="Planner sections">
      {sections.map(([title,views])=>{
        const active = views.filter(id=>available.has(id));
        if (!active.length) return null;
        const groups = title==="Trade" ? tradeMenu(menus,active) : active.flatMap(id=>menus[id].map((g,i)=>({
          ...g, label: g.label ?? (active.length>1 && !i ? available.get(id) : undefined)
        })));
        return <MenubarMenu key={title} value={title}>
        <MenubarTrigger current={active.includes(shown)}>{title}</MenubarTrigger>
        <MenubarContent align={title==="Tools" || title==="Trade" ? "end" : "start"}
          onCloseAutoFocus={e=>{
            // Escape restores the trigger. A selection hands focus to the destination.
            if (selected.current) e.preventDefault();
            selected.current=false;
          }}>
          {groups.filter(g=>g.items.length).map(({label,items},i)=><MenubarGroup key={i}>
            {i>0 && <MenubarSeparator/>}
            {label && <MenubarLabel>{label}</MenubarLabel>}
            {items.map(({name,target})=><MenubarItem key={name} onSelect={()=>{
              selected.current=true;
              select(target);
            }}>{name}</MenubarItem>)}
          </MenubarGroup>)}
        </MenubarContent>
      </MenubarMenu>;
      })}
    </Menubar>
  </nav>;
}
