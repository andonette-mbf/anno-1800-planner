import { maintenanceNeeds } from "@/lib/maintenanceNeeds";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";

export function MaintenanceNeeds({island,search,reset}:{island?:string|null;search:string;reset:()=>void}) {
  const {data,game,addMaintenance}=useCompanion();
  if (game!=="anno1800") return null;
  const gaps=maintenanceNeeds(data,island).filter(gap=>
    [gap.good,...gap.plan.add.map(q=>q.t)].some(text=>text.toLowerCase().includes(search)));
  if (!gaps.length) return null;
  return <section aria-label="Current resident shortages" className="mb-3 rounded-lg border border-border p-3">
    <strong>Current resident shortages</strong>
    {gaps.map(({island,good,short,plan})=><div key={island+"|"+good} className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <div>
        <GoodIcon name={good} size={22}/> <b>{good}</b> · {island} · {short<0.005?"<0.01":Number(short.toFixed(2))} t/min short
        <div className="text-sm">{plan.add.map(q=>q.t.slice(island.length+2)).join(" · ")}</div>
      </div>
      <Button variant="outline" aria-label={"Add supply tasks for "+good+" on "+island}
        onClick={()=>{reset();addMaintenance(island,good);}}>Add {plan.add.length===1?"task":plan.add.length+" tasks"}</Button>
    </div>)}
  </section>;
}
