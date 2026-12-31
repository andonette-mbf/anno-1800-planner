import { islandIdOf, planBuildTasks, settledLedgers, taskBuildSteps } from "./autotasks";
import { islandPaused } from "./islandSetup";
import { reachedNeedLimit } from "./progression";
import type { CompanionData } from "./store";

// At a growth stop the ordinary catch-up plan is intentionally empty.
// Show existing basic supply chains that no longer cover current residents.
// Use the full-staffing ledger so a workforce gap never orders more factories.
export function maintenanceNeeds(data:CompanionData,only?:string|null) {
  const islands=data.islands.filter(n=>(!only || only===n) &&
    !islandPaused(data.islandSetups?.[n]) && reachedNeedLimit(data,n));
  if (!islands.length) return [];
  const rows=settledLedgers(data,"anno1800",true);
  const steps=taskBuildSteps(data,"anno1800");
  return islands.flatMap(island=>(rows[island] ?? []).flatMap(row=>{
    if (row.cat!==0 || !row.res || row.traded || row.net>=-1e-9 || row.produced<=0) return [];
    const need=Object.fromEntries(Object.entries(steps[island] ?? {})
      .filter(([,step])=>step.root===row.name).map(([building,step])=>[building,step.count]));
    const plan=planBuildTasks(data.quests ?? [],{},{[island]:need},false,islandIdOf(data));
    if (!plan.add.length) return [];
    return [{island,good:row.name,short:-row.net,plan}];
  })).sort((a,b)=>b.short-a.short);
}
