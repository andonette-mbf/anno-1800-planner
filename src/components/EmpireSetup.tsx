import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useMemo, useState } from "react";
import { centralHub } from "@/lib/distribution";
import { planningRegion, regionTitle } from "@/lib/empire";
import { assignLocation, empireLocations, scouting, siteResources, type Location } from "@/lib/empireSetup";
import { GAME_CONTENT } from "@/lib/games";
import { responsibilities } from "@/lib/islandSetup";
import { useCompanion } from "@/lib/store";
import { IslandRoles } from "./IslandRoles";
import { Button } from "./ui/button";
import { Chip } from "./ui/Chip";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";

const labels=GAME_CONTENT.anno1800.regionLabels;
const regions=Object.entries(labels).map(([value,label])=>({value,label}));
const title=(s:Location)=>s.name.trim() || "Unnamed island";

export function EmpireSetup() {
  const {data}=useCompanion();
  const list=empireLocations(data);
  return <Setup key={JSON.stringify(list)} initial={list}/>;
}

function Setup({initial}:{initial:Location[]}) {
  const {data,applyEmpireSetup}=useCompanion();
  const [draft,set]=useState(initial);
  const [edit,toggle]=useState(false);
  const [region,choose]=useState("ow");
  const [next,advance]=useState(initial.length);
  const [name,type]=useState("");
  const active=centralHub(data);
  const hub=draft.find(s=>s.hub);
  const main=draft.find(s=>s.main);
  const sites=draft.filter(s=>!s.settled);
  const groups=[...new Set(draft.map(s=>planningRegion(s.region)).filter(Boolean))];
  const ranked=useMemo(()=>scouting(data,draft),[data,draft]);
  const changed=JSON.stringify(draft)!==JSON.stringify(initial);
  const valid=sites.every(s=>s.name.trim() && draft.every(x=>x===s || title(x).toLowerCase()!==title(s).toLowerCase()));
  const patch=(s:Location,values:Partial<Location>)=>set(draft.map(x=>x===s ? {...s,...values}:x));
  const pick=(label:string,field:"main"|"hub"|"capital",group="")=>{
    const choices=draft.filter(s=>!group || planningRegion(s.region)===group);
    const current=choices.find(s=>s[field]);
    return <div key={label} className="flex flex-wrap items-center justify-between gap-2">
      <span>{label}</span>
      <Dropdown ariaLabel={label} value={current?.key ?? ""}
        options={[{value:"",label:field==="hub" && active ? "Keep "+active : "Unassigned"},
          ...choices.map(s=>({value:s.key,label:title(s)+(s.settled ? "" : " · planned")}))]}
        onChange={v=>set(assignLocation(draft,v || (field==="hub" && active ? "island:"+active : ""),field,group))}/>
    </div>;
  };
  const changesHub=hub?.settled && hub.name!==active;
  function connect(s:Location,key:string) {
    const island=draft.find(x=>x.key===key && x.settled && x.region===s.region);
    if (!island) return;
    set(draft.filter(x=>x!==s).map(x=>x===island ? {...x,roles:[...new Set([...x.roles,...s.roles])],
      main:x.main || s.main,hub:x.hub || s.hub,capital:x.capital || s.capital} : x));
  }
  return <section aria-label="Empire setup" className="grid gap-3 w-full min-w-0 text-sm">
    <div className="overviewHeading">
      <strong>Empire setup</strong>
      {!edit && <Button variant="outline" onClick={()=>toggle(true)}>Plan empire</Button>}
    </div>
    {!edit ? <div>
      <div>Main capital · {main ? title(main)+(main.settled ? "" : " (planned)") : "Unassigned"}</div>
      <div>Central hub · {active ?? "None active"}</div>
      {hub && !hub.settled && <div>Future hub · {hub.name} in {labels[hub.region]}</div>}
      {!draft.length && <p>Plan your first settlement, then choose where you want to grow and what to produce.</p>}
    </div> : <>
      <div className="grid gap-2 rounded-md bg-muted p-3">
        <strong>Plan an unsettled island</strong>
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown value={region} options={regions} onChange={choose} ariaLabel="Future island region"/>
          <Input className="min-w-32 flex-1" placeholder="Name or description" aria-label="Future island name"
            value={name} onChange={e=>type(e.target.value)}/>
          <Button variant="outline" disabled={!name.trim()} onClick={()=>{
            set([...draft,{key:"site:"+next,name:name.trim(),region,settled:false,main:false,hub:false,capital:false,roles:[],seek:[]}]);
            type("");advance(next+1);
          }}>Add to plan</Button>
        </div>
        <p>Planned islands have no residents, warehouses or trade routes.</p>
      </div>
      {!!draft.length && <>
        {pick("Main capital","main")}
        {pick("Central hub","hub")}
        {groups.map(g=>pick(regionTitle(g)+" capital","capital",g))}
        <strong>Island roles</strong>
        <p>Open an island to choose one or more roles. The central hub is the default. Assign regions and goods separately in Distribution.</p>
        {draft.map(s=>{
          const actual=draft.filter(x=>x.settled && x.region===s.region);
          return <Disclosure key={s.key} className="border-t border-neutral-300 pt-2" open={!s.settled || undefined}>
            <DisclosureTitle className="cursor-pointer"><b>{title(s)}</b> · {labels[s.region] ?? "Region unassigned"}
              {!s.settled && " · planned"}{s.roles.map(r=>" · "+responsibilities[r]).join("")}</DisclosureTitle>
            <div className="grid gap-2 pt-2">
              <IslandRoles island={title(s)} selected={s.roles} change={roles=>patch(s,{roles})}/>
              {s.settled ? null : <>
                <Input aria-label={"Rename plan "+s.name} value={s.name} onChange={e=>patch(s,{name:e.target.value})}/>
                <span>What should you look for here?</span>
                <div className="flex flex-wrap gap-1">
                  {siteResources(s.region).map(g=><Chip key={g} on={s.seek.includes(g)} aria-label={title(s)+" seek "+g}
                    onClick={()=>patch(s,{seek:s.seek.includes(g) ? s.seek.filter(x=>x!==g) : [...s.seek,g]})}>{g}</Chip>)}
                </div>
                <div className="flex flex-wrap gap-2">
                  {actual.length>0 && <Dropdown ariaLabel={"Match "+s.name+" to a settled island"} value=""
                    options={[{value:"",label:"Already settled? Match island…"},...actual.map(x=>({value:x.key,label:x.name}))]}
                    onChange={key=>connect(s,key)}/>}
                  <Button variant="ghost" onClick={()=>set(draft.filter(x=>x!==s))}>Remove from plan</Button>
                </div>
              </>}
            </div>
          </Disclosure>;
        })}

      </>}
      {!valid && <p role="alert">Give each planned site a distinct name or match it to a settled island.</p>}
    </>}
    {!!ranked.length && <div className="rounded-md bg-muted p-3">
      <strong>Suggested settlement order</strong>
      {!data.islands.length && !sites.some(s=>s.region==="ow") && <p>Secure an Old World base before these settlements.</p>}
      <ol className="list-decimal pl-5">
        {ranked.map(({site:s,picks,reason,unchecked,gaps})=><li key={s.key} className="my-2">
          <b>{title(s)}</b> · {labels[s.region]}{s.capital && " · Regional capital"}{s.roles.map(r=>" · "+responsibilities[r]).join("")}
          <div>{reason}</div>
          {!!s.seek.length && <div>Your targets · {s.seek.join(", ")}</div>}
          {!!picks.length && <div>Scout for {picks.slice(0,3).join(", ")}.</div>}
          {gaps.map(g=><div className="muted" key={g}>{g}</div>)}
          {!!unchecked.length && !!picks.length && <div>Check {unchecked.join(", ")} first. You may already have these resources.</div>}
        </li>)}
      </ol>
    </div>}
    {edit && <>
      {hub && !hub.settled && <p>{active ? active+" stays active." : "Central distribution stays off."} Match {title(hub)} to a settled island when you’re ready to switch.</p>}
      {sites.some(s=>s.capital) && <p>Regional capitals stay in place until you match their successors to settled islands.</p>}
      {changesHub && <p role="status">Central distribution will {active ? "move from "+active+" to " : "start at "}{hub.name}. Supply suggestions and tasks may change. Existing links stay in place.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!changed || !valid} onClick={()=>{applyEmpireSetup(initial,draft);toggle(false);}}>
          {changesHub ? "Save and activate "+hub.name : "Save empire plan"}</Button>
        <Button variant="outline" onClick={()=>{set(initial);type("");toggle(false);}}>Cancel setup</Button>
      </div>
    </>}
  </section>;
}
