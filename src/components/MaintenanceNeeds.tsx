import { growthWarnings, missedExpeditions } from "@/lib/progression";
import { maintenanceNeeds } from "@/lib/maintenanceNeeds";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";

export function MaintenanceNeeds({island,search,reset}:{island?:string|null;search:string;reset:()=>void}) {
  const {data,game,addMaintenance,addQuest}=useCompanion();
  if (game!=="anno1800") return null;
  const gaps=maintenanceNeeds(data,island).filter(gap=>
    [gap.good,...gap.plan.add.map(q=>q.t)].some(text=>text.toLowerCase().includes(search)));
  const warnings=growthWarnings(data,island).filter(w=>
    [w.island,w.current,w.target].some(t=>t.toLowerCase().includes(search)));
  const trips=missedExpeditions(data,island).filter(trip=>
    [trip.t,trip.note].some(t=>t.toLowerCase().includes(search)));
  return <>
    {warnings.map(w=><div key={w.island} role="status" className="mb-3 rounded-lg border border-border p-3">
      <strong>{w.island} is past its growth target</strong>
      <div>{w.current} now · Target was {w.target}. New growth tasks are paused.</div>
      <div className="text-sm">To resume, change “Go up to” in the island’s purpose settings.</div>
    </div>)}
    {trips.map(trip=><div key={trip.action} className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
      <div><strong>{trip.label}</strong><div>{trip.island} · {trip.at===1 ? (trip.tier==="engineers" ? "First Engineer" : "First Artisan") : trip.threshold}</div></div>
      <Button variant="outline" aria-label={"Add expedition for "+trip.label}
        onClick={()=>{reset();addQuest(trip.t,trip.note);}}>Add expedition</Button>
    </div>)}
    {gaps.length>0 && <section aria-label="Current resident shortages" className="mb-3 rounded-lg border border-border p-3">
    <strong>Current resident shortages</strong>
    {gaps.map(({island,good,short,plan})=><div key={island+"|"+good} className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <div>
        <GoodIcon name={good} size={22}/> <b>{good}</b> · {island} · {short<0.005?"<0.01":Number(short.toFixed(2))} t/min short
        <div className="text-sm">{plan.add.map(q=>q.t.slice(island.length+2)).join(" · ")}</div>
      </div>
      <Button variant="outline" aria-label={"Add supply tasks for "+good+" on "+island}
        onClick={()=>{reset();addMaintenance(island,good);}}>Add {plan.add.length===1?"task":plan.add.length+" tasks"}</Button>
    </div>)}
  </section>}
  </>;
}
