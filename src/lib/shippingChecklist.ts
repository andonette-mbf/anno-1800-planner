import { collectionReview } from "./collectionReview";
import { collectionRoutes } from "./collectionRoutes";
import { fleetTasks, type FleetTask } from "./fleetOrders";
import { goodsOverview } from "./goodsOverview";
import type { LedgerRow } from "./ledger";
import type { shippingPlan } from "./shipping";
import type { CompanionData, ShipItem } from "./store";

type Plans = ReturnType<typeof shippingPlan>["plans"];
const ports = (s:ShipItem) => [s.from,...(s.via ?? []),s.to].join(" → ");
const cargo = (list?:string[]) => [...(list ?? [])].sort().join("|");
const sameRun = (a:ShipItem,b:ShipItem) => a.doing===b.doing && ports(a)===ports(b) &&
  cargo(a.cargo)===cargo(b.cargo) && cargo(a.returnCargo)===cargo(b.returnCargo);

export function shippingChecklist(data:CompanionData, ledgers:Record<string,LedgerRow[]>, plans:Plans,
  label:(type:string)=>string) {
  const tasks:FleetTask[]=[];
  const checks = new Set<string>();
  const reviews = collectionReview(data,ledgers);
  // Finish changes to existing collections before allocating the freed hulls.
  for (const {ship,changes,remaining,patch} of reviews) {
    if (!patch || ship.a7sRoute || ship.observed) {
      checks.add(ship.name+" · "+(changes.find(c=>c.warning)?.warning || "Check the imported route in game."));
      continue;
    }
    const after = {...ship,...patch};
    if (!remaining.length) {
      delete after.from; delete after.to; delete after.cargo; delete after.collection;
      delete after.rt; delete after.laps;
    }
    tasks.push({before:ship,after,title:ship.name+" · Remove "+changes.map(c=>c.good).join(" + ")+" from "+ports(ship),
      note:[...changes.map(c=>c.good+" · "+c.instruction),remaining.length ?
        "Keep "+remaining.join(" + ")+" on board for "+ship.to+" then "+ship.collection!.trader+"." : "Leave the ship idle."].join(" ")});
  }
  if (tasks.length) return {tasks,checks:[...checks],timings:[]};

  const {routes}=collectionRoutes(data,goodsOverview(data,ledgers));
  for (const r of routes) {
    if (r.minutes && r.minutes>r.maxLap) {
      checks.add(r.from+" → "+r.hub+" · Use a faster ship for "+r.cargo.map(c=>c.good).join(" + ")+".");
      continue;
    }
    const before = data.ships.find(s=>s.name===r.ship);
    const name = r.ship ?? label(r.type);
    const after:ShipItem = {...before,name,type:before?.type ?? r.type,doing:"Trade route",from:r.from,to:r.hub,
      cargo:r.cargo.map(c=>c.good),collection:{trader:r.trader,minimums:r.cargo.map(c=>c.keep)}};
    tasks.push({before,after,title:(before?"Assign ":"Build or buy and assign ")+name+" · "+ports(after),
      note:r.cargo.map(c=>c.good+" · keep "+c.keep+" t at "+r.from).join(" • ")+". Sell overflow at "+r.trader+"."});
  }
  if (tasks.length) return {tasks,checks:[...checks],timings:[]};

  const timings:Plans=[];
  const ready = plans.filter(p=>{
    const route=p.from+" → "+p.to;
    if (p.unknown.length) checks.add(route+" · Record production for "+p.unknown.join(", ")+".");
    if (p.unsized.length) checks.add(route+" · Choose a ship type for "+p.unsized.join(", ")+".");
    if (p.unknown.length || p.unsized.length) return false;
    if (p.needsEstimate || (p.needsTime && !p.generic)) { timings.push(p); return false; }
    if (p.ships.some(s=>data.ships[s.idx]?.a7sRoute || data.ships[s.idx]?.observed || data.ships[s.idx]?.collection?.pickups)) {
      checks.add(route+" · Check imported or multi-stop cargo in game.");
      return false;
    }
    // A general fleet order cannot represent different overflow stops or
    // per-slot reserves. Never silently convert a collection to a direct run.
    if (p.ships.some(s=>data.ships[s.idx]?.collection)) {
      if (p.released.length || p.loads.some(l=>l.kind!=="assigned") || p.goods.some(g=>g.proposed))
        checks.add(route+" · Check the collection stops before changing ships.");
      return false;
    }
    return p.loads.length>0;
  });
  const protectedShips = new Set(plans.filter(p=>!ready.includes(p)).flatMap(p=>p.ships.map(s=>s.name)));
  if (ready.some(p=>p.loads.some(l=>l.kind==="transfer" && protectedShips.has(l.name)))) {
    checks.add("Check the existing routes before transferring ships.");
  } else {
    for (const task of fleetTasks(ready,data.ships,label)) {
      if (task.before && sameRun(task.before,task.after)) continue;
      task.note=task.note.replace(/ · Tick after setting up in game\.$/,"").replace(/ 50 t \(1 slot\)/g,"");
      tasks.push(task);
    }
  }
  tasks.sort((a,b)=>Number(a.after.doing==="Idle")-Number(b.after.doing==="Idle"));
  return {tasks,checks:[...checks],timings};
}
