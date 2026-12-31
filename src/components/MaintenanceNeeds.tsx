import { growthWarnings, missedExpeditions } from "@/lib/progression";
import { maintenanceNeeds, supplyWatch } from "@/lib/maintenanceNeeds";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useEffect, useState } from "react";

function GrowthNotice({noticeKey,warning:w}:{
  noticeKey:string; warning:ReturnType<typeof growthWarnings>[number]
}) {
  const [visible,show]=useState(false);
  useEffect(()=>{
    try {
      if (localStorage.getItem(noticeKey)) return;
    } catch { /* Storage is optional. */ }
    show(true);
    const timer=window.setTimeout(()=>show(false),8000);
    return ()=>window.clearTimeout(timer);
  },[noticeKey]);
  useEffect(()=>{
    if (!visible) return;
    try { localStorage.setItem(noticeKey,"1"); } catch { /* Still auto-dismiss. */ }
  },[visible,noticeKey]);
  if (!visible) return null;
  return <div className="mb-3 flex items-center justify-between gap-2 text-sm">
    <span role="status">{w.island} passed {w.target}. Growth paused. Supply tasks continue.</span>
    <Button variant="ghost" onClick={()=>show(false)}>Dismiss</Button>
  </div>;
}

export function MaintenanceNeeds({island,search,reset}:{island?:string|null;search:string;reset:()=>void}) {
  const {data,game,saveId,addMaintenance,addQuest}=useCompanion();
  if (game!=="anno1800") return null;
  const gaps=maintenanceNeeds(data,island);
  const watch=supplyWatch(data,island).map(row=>({...row,
    plan:row.short ? gaps.find(g=>g.island===row.island && g.good===row.good)?.plan : undefined
  })).filter(row=>[row.island,row.good,...(row.plan?.add ?? []).map(q=>q.t)].some(t=>t.toLowerCase().includes(search)));
  const quantity=(n:number)=>Math.abs(n)<1e-9 ? "0" : Math.abs(n)<0.005 ? "<0.01" : Number(Math.abs(n).toFixed(2));
  const shortages=watch.filter(row=>row.short).length;
  const warnings=growthWarnings(data,island).filter(w=>
    [w.island,w.current,w.target].some(t=>t.toLowerCase().includes(search)));
  const trips=missedExpeditions(data,island).filter(trip=>
    [trip.t,trip.note].some(t=>t.toLowerCase().includes(search)));
  return <>
    {warnings.map(w=>{
      const key="anno_growth_notice_"+JSON.stringify([saveId,data.islandSetups?.[w.island]?.id ?? w.island,w.target]);
      return <GrowthNotice key={key} noticeKey={key} warning={w}/>;
    })}
    {trips.map(trip=><div key={trip.action} className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
      <div><strong>{trip.label}</strong><div>{trip.island} · {trip.at===1 ? (trip.tier==="engineers" ? "First Engineer" : "First Artisan") : trip.threshold}</div></div>
      <Button variant="outline" aria-label={"Add expedition for "+trip.label}
        onClick={()=>{reset();addQuest(trip.t,trip.note);}}>Add expedition</Button>
    </div>)}
    {!!watch.length && <Disclosure key={search ? "search" : "all"} open={!!search} className="mb-3 border border-(--line) bg-card px-3">
      <DisclosureTitle>
        <strong>Check supply</strong>
        {shortages>0 && <span className="text-[#9a311d]"> · {shortages} short</span>}
        {watch.length>shortages && <span> · {watch.length-shortages} low margin</span>}
      </DisclosureTitle>
      <div className="text-xs">Tonnes per minute · Low margin means less than 10% spare</div>
      <div className="grid gap-x-3 sm:grid-cols-2 lg:grid-cols-3">
      {watch.map(({island,good,net,supply,used,short,paused,plan,delayed})=>
        <div key={island+"|"+good} className="mt-2 flex flex-wrap items-center gap-2 border-t border-(--line) pt-2 text-sm">
          <GoodIcon name={good} size={30}/>
          <div className="min-w-24 flex-1">
            <b>{good}</b><div className="text-xs">{island}</div>
            {paused && <span className="block text-xs">Tasks paused</span>}
            {delayed>1e-9 && <span className="block text-xs">Limited by shipping capacity</span>}
            {plan && <div className="text-xs">{plan.add.map(q=>q.t.slice(island.length+2)).join(" · ")}</div>}
          </div>
          <div className="text-right">
            <strong className={short?"text-[#9a311d]":"text-[#885411]"}>
              {short ? quantity(net)+" short" : "Low margin · "+quantity(net)+" spare"}
            </strong>
            <div className="text-xs">Supply {quantity(supply)} · Use {quantity(used)}</div>
          </div>
          {plan && <Button variant="outline" aria-label={"Add supply tasks for "+good+" on "+island}
            onClick={()=>{reset();addMaintenance(island,good);}}>Add {plan.add.length===1?"task":plan.add.length+" tasks"}</Button>}
        </div>)}
      </div>
    </Disclosure>}
  </>;
}
