import { growthWarnings, missedExpeditions } from "@/lib/progression";
import { maintenanceNeeds, supplyWatch } from "@/lib/maintenanceNeeds";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";

export function MaintenanceNeeds({island,search,reset}:{island?:string|null;search:string;reset:()=>void}) {
  const {data,game,addMaintenance,addQuest}=useCompanion();
  if (game!=="anno1800") return null;
  const gaps=maintenanceNeeds(data,island);
  const watch=supplyWatch(data,island).map(row=>({...row,
    plan:row.short ? gaps.find(g=>g.island===row.island && g.good===row.good)?.plan : undefined
  })).filter(row=>[row.island,row.good,...(row.plan?.add ?? []).map(q=>q.t)].some(t=>t.toLowerCase().includes(search)));
  const quantity=(n:number)=>Math.abs(n)<1e-9 ? "0" : Math.abs(n)<0.005 ? "<0.01" : Number(Math.abs(n).toFixed(2));
  const warnings=growthWarnings(data,island).filter(w=>
    [w.island,w.current,w.target].some(t=>t.toLowerCase().includes(search)));
  const trips=missedExpeditions(data,island).filter(trip=>
    [trip.t,trip.note].some(t=>t.toLowerCase().includes(search)));
  return <>
    {warnings.map(w=><div key={w.island} role="status" className="mb-3 rounded-lg border border-border p-3">
      <strong>{w.island} is past its growth target</strong>
      <div>{w.current} now · Target is {w.target}.</div>
      <div className="text-sm">Supply tasks include this target. Further growth is paused.</div>
    </div>)}
    {trips.map(trip=><div key={trip.action} className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
      <div><strong>{trip.label}</strong><div>{trip.island} · {trip.at===1 ? (trip.tier==="engineers" ? "First Engineer" : "First Artisan") : trip.threshold}</div></div>
      <Button variant="outline" aria-label={"Add expedition for "+trip.label}
        onClick={()=>{reset();addQuest(trip.t,trip.note);}}>Add expedition</Button>
    </div>)}
    {!!watch.length && <section aria-label="Supply warnings" className="mb-3 border border-(--line) bg-card p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <strong>Check supply</strong><span className="text-xs">Tonnes per minute · Low margin means less than 10% spare</span>
      </div>
      <div className="grid gap-x-3 sm:grid-cols-2 lg:grid-cols-3">
      {watch.map(({island,good,net,supply,used,short,paused,plan})=>
        <div key={island+"|"+good} className="mt-2 flex flex-wrap items-center gap-2 border-t border-(--line) pt-2 text-sm">
          <GoodIcon name={good} size={30}/>
          <div className="min-w-24 flex-1">
            <b>{good}</b><div className="text-xs">{island}</div>
            {paused && <span className="block text-xs">Tasks paused</span>}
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
    </section>}
  </>;
}
