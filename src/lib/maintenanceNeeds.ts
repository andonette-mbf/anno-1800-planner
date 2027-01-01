import { arrangedImports, deliveryCeiling } from "./arrangedImports";
import { type BuildNeeds, islandIdOf, planBuildTasks, settledLedgers, taskBuildSteps } from "./autotasks";
import { islandPaused } from "./islandSetup";
import { thinRow } from "./ledger";
import { GOODS, POP } from "./data";
import { needLimit } from "./needLimit";
import { reachedNeedLimit, tierLine } from "./progression";
import type { CompanionData } from "./store";

// At a growth stop the ordinary catch-up plan is intentionally empty.
// Keep enabled needs and wants through the selected unlock, even if the
// island has no production yet or needs to import the entire good.
// Use the full-staffing ledger so a workforce gap never orders more factories.
function supplyChains(data:CompanionData,only?:string|null) {
  const islands=data.islands.filter(n=>(!only || only===n) &&
    !islandPaused(data.islandSetups?.[n]) && reachedNeedLimit(data,n));
  if (!islands.length) return [];
  const rows=settledLedgers(data,"anno1800",true);
  const steps=taskBuildSteps(data,"anno1800");
  return islands.flatMap(island=>(rows[island] ?? []).flatMap(row=>{
    if (row.traded || row.net>=-1e-9) return [];
    // Existing factories and silo feed keep consuming after a growth stop.
    // Exclude exports and resident use when identifying local production inputs.
    const input=row.used-(row.res ?? 0)-(row.exp ?? []).reduce((sum,e)=>sum+e.tpm,0)>1e-9;
    // Enabled lifestyle consumption is already gated by the resident ledger.
    // It has no regular unlock threshold to compare with the growth stop.
    const enabled=row.res && (withinTarget(data,island,row.name) ||
      row.consumers?.some(c=>lifestyle.get(c.tier)?.has(row.name)));
    if (!enabled && !input) return [];
    const need=Object.fromEntries(Object.entries(steps[island] ?? {})
      .filter(([,step])=>step.root===row.name || (input && step.good===row.name)).map(([building,step])=>[building,step.count]));
    return [{island,good:row.name,short:-row.net,need}];
  })).sort((a,b)=>b.short-a.short);
}

export function maintenanceNeeds(data:CompanionData,only?:string|null) {
  return supplyChains(data,only).flatMap(({island,good,short,need})=>{
    const plan=planBuildTasks(data.quests ?? [],{},{[island]:need},false,islandIdOf(data));
    return plan.add.length ? [{island,good,short,plan}] : [];
  });
}

// Include existing saves once. Remember the demand even when a task is
// dismissed, so reopening the planner doesn't put it back on the checklist.
export function supplyOrders(data:CompanionData) {
  const before:BuildNeeds={}, after:BuildNeeds={};
  for (const {island,need} of supplyChains(data)) {
    Object.assign(after[island] ??= {},need);
  }
  let setups=data.islandSetups;
  for (const island of data.islands) {
    const setup=setups?.[island];
    const prior=setup?.supplyOrders ?? {}, current=after[island] ?? {};
    before[island]=prior;
    if (Object.keys(prior).length===Object.keys(current).length &&
        Object.keys(current).every(key=>prior[key]===current[key])) continue;
    if (setups===data.islandSetups) setups={...setups};
    setups[island]={...setup,supplyOrders:Object.keys(current).length ? current : undefined};
  }
  if (setups===data.islandSetups) return null;
  // The normal checklist already handles completion, withdrawal and rewording.
  const {add}=planBuildTasks(data.quests,before,after,false,islandIdOf(data));
  return {setups,add};
}

const lifestyle=new Map(Object.entries(POP).map(([tier,t])=>[tier,new Set(Object.entries(t.n)
  .filter(([,need])=>need[1]===2).map(([id])=>GOODS[id]?.name))]));

// Show live supply even when growth is paused or a building task already exists.
// These observations never queue work, change a pause or price extra buildings.
export function supplyWatch(data:CompanionData,only?:string|null, rows=settledLedgers(data,"anno1800")) {
  const imports=arrangedImports(data);
  const ceiling=deliveryCeiling(data,imports.routes);
  return data.islands.flatMap(island=>{
    if (only && only!==island) return [];
    const setup=data.islandSetups?.[island];
    return (rows[island] ?? []).flatMap(row=>{
      if (row.traded || setup?.growth?.off?.includes(row.name)) return [];
      const bottlenecks=(row.imp ?? []).flatMap(i=>{
        const limit=ceiling(i.from,island,row.name);
        return i.tpm>limit+1e-9 ? [{from:i.from,limit,allocated:i.tpm}] : [];
      });
      const delayed=bottlenecks.reduce((sum,b)=>sum+b.allocated-b.limit,0);
      const net=row.net-delayed;
      const short=net < -1e-9;
      if (!short && (imports.has(island,row.name) || !thinRow(row))) return [];
      return [{island,good:row.name,short,net,delayed,bottlenecks,paused:islandPaused(setup),
        supply:row.produced-delayed,used:row.used}];
    });
  }).sort((a,b)=>a.net-b.net);
}

function withinTarget(data:CompanionData,island:string,good:string) {
  const limit=needLimit(data.islandSetups?.[island]?.purpose?.through);
  if (!limit) return false;
  const tiers=tierLine(data,island);
  return tiers.slice(0,tiers.indexOf(limit.tier)+1).some(tier=>
    Object.entries(POP[tier].n).some(([id,need])=>GOODS[id]?.name===good && need[1]!==2 &&
      (tier!==limit.tier || (need[3] || 1)<=limit.at)));
}

// Only a deliberate increase queues missing work. Loading an older plan
// or editing an unrelated setting must never recreate deleted tasks.
export function raisedTargetTasks(prev:CompanionData,next:CompanionData,island:string) {
  const before=needLimit(prev.islandSetups?.[island]?.purpose?.through);
  const after=needLimit(next.islandSetups?.[island]?.purpose?.through);
  if (!before || !after || !reachedNeedLimit(next,island)) return [];
  const tiers=tierLine(next,island);
  if (before.tier===after.tier ? before.at>=after.at :
      tiers.indexOf(before.tier)>=tiers.indexOf(after.tier)) return [];
  return maintenanceNeeds(next,island).filter(g=>withinTarget(next,island,g.good) && !withinTarget(prev,island,g.good))
    .flatMap(g=>g.plan.add);
}
