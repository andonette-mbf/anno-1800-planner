import { deliveryChange, deliveryGaps } from "./deliveryTasks";
import { GAME_CONTENT } from "./games";
import { cargoSlots } from "./shipping";
import { pickupReview } from "./pickupReview";
import { unlockedShips } from "./unlockedShips";
import { permanentPlan } from "./permanentCargo";
import { collectionReview } from "./collectionReview";
import { collectionLoop, collectionRoutes, slotSize } from "./collectionRoutes";
import { fleetTasks, type FleetTask } from "./fleetOrders";
import { goodsOverview } from "./goodsOverview";
import type { LedgerRow, TradeSuggestion } from "./ledger";
import type { shippingPlan } from "./shipping";
import type { CompanionData, ShipItem } from "./store";

type Plans = ReturnType<typeof shippingPlan>["plans"];
const ports = (s:ShipItem) => [s.from,...(s.via ?? []),s.to].join(" → ");
const cargo = (list?:string[]) => [...(list ?? [])].sort().join("|");
const sameRun = (a:ShipItem,b:ShipItem) => a.doing===b.doing && ports(a)===ports(b) &&
  cargo(a.cargo)===cargo(b.cargo) && cargo(a.returnCargo)===cargo(b.returnCargo);

// The collection planner owns surplus runs to Old World storage hubs.
// Reserve the general allocator for demand, including a hub forwarding
// the same goods to another island. Do this before competing for idle ships.
export function priorityFreight(data:CompanionData, ledgers:Record<string,LedgerRow[]>, offers:TradeSuggestion[]) {
  return offers.filter(({from,to,good})=>{
    const plan=data.goodsPlans?.[good];
    if (!plan?.hubId || (plan.action!=="Store" && plan.action!=="Sell") ||
        data.islandSetups[to]?.id!==plan.hubId ||
        data.islandRegions[from]!=="ow" || data.islandRegions[to]!=="ow") return true;
    return (ledgers[to]?.find(r=>r.name===good)?.net ?? 0)<-1e-9 ||
      offers.some(o=>o.from===to && o.good===good && o.tpm>0);
  });
}

export function shippingChecklist(data:CompanionData, ledgers:Record<string,LedgerRow[]>, plans:Plans,
  label:(type:string)=>string) {
  const tasks:FleetTask[]=[];
  const checks = new Set<string>();
  const {shipUpkeep,slotTons}=GAME_CONTENT.anno1800;
  // Individual delivery ceilings can each fit while competing for the
  // same slots. Report the combined requirement without guessing which
  // good the player will sacrifice or how shared loads are split.
  for (const p of plans) {
    if (p.ships.length!==1 || p.unknown.length || p.via?.length) continue;
    const [s]=p.ships;
    if (!s.rt || !s.holds || data.ships[s.idx]?.collection) continue;
    const slots=(goods:typeof p.goods)=>goods.reduce((sum,g)=>
      sum+cargoSlots(g.rate-(g.proposed ?? 0),s.rt!,slotTons!),0);
    const out=slots(p.goods), back=slots(p.returns);
    const required=p.trader ? out+back : Math.max(out,back);
    if (required>s.holds) checks.add(s.name+" · "+p.from+" → "+p.to+" needs "+required+
      " slots per lap for the recorded shipments. This ship has "+s.holds+".");
  }
  const {routes}=collectionRoutes(data,goodsOverview(data,ledgers),unlockedShips(data));
  const pickups=pickupReview(data,ledgers,routes);
  const pendingReview=pickups.map(item=>({...item,replacement:undefined,task:undefined}));
  // Repair one confirmed shortfall at a time, then reprice the remaining
  // fleet so two routes cannot both claim the same spare slot.
  const gaps = deliveryGaps(data, ledgers);
  for (const gap of gaps) {
    const {order,advice} = deliveryChange(data,ledgers,gap);
    if (order) return {tasks:[order],checks:[...checks],timings:[],pickups:pendingReview};
    checks.add(advice);
  }
  // Resolve the fixed runs first, then recalculate any displaced cargo
  // against the confirmed fleet before proposing another ship.
  for (const ship of data.ships) {
    const plan=permanentPlan(data,ship,ledgers,routes);
    if (plan?.warning) checks.add(ship.name+" · "+plan.warning);
    if (!plan?.changed || !plan.after) continue;
    const after=plan.after;
    tasks.push({before:ship,after,title:ship.name+" · "+ports(ship)+" · "+after.cargo!.join(" + "),
      note:"Keep "+ship.returnCargo!.join(" + ")+" outbound. "+
        after.cargo!.map((g,i)=>"Slot "+(i+1)+" · "+g+" · keep "+after.collection!.minimums[i]+" t at "+ship.from+".").join(" ")+
        (after.cargo!.length===1 ? " Clear slot 2 on the return." : "")});
    return {tasks,checks:[...checks],timings:[],pickups:pendingReview};
  }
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
  if (tasks.length) return {tasks,checks:[...checks],timings:[],pickups:pendingReview};

  // Combine compatible part-loads before suggesting a purchase. Keep
  // each slot's reserve and check the surviving ship's actual round trip.
  const paired = new Set<string>();
  for (const p of plans) {
    if (p.unknown.length || p.returns.length || p.goods.some(g=>g.proposed)) continue;
    const available = p.ships.filter(ref=>{
      const s=data.ships[ref.idx];
      return s?.collection && s.from===p.from && s.to===p.to && !s.collection.pickups &&
        !s.via?.length && !s.returnCargo?.length && !s.a7sRoute && !s.observed && !s.collection.permanent?.length &&
        !reviews.some(r=>r.ship===s);
    }).sort((a,b)=>{
      const cost=(s:typeof a)=>shipUpkeep?.[data.ships[s.idx].type ?? ""] ?? Infinity;
      return cost(a)-cost(b) || (a.rt ?? Infinity)-(b.rt ?? Infinity) || a.name.localeCompare(b.name);
    });
    for (const ref of available) {
      if (paired.has(ref.name) || !ref.rt || !ref.holds) continue;
      const keep=data.ships[ref.idx];
      for (const other of available) {
        if (other===ref || paired.has(other.name)) continue;
        const release=data.ships[other.idx];
        if (keep.collection!.trader!==release.collection!.trader) continue;
        const goods=[...keep.cargo!,...release.cargo!];
        if (goods.length>ref.holds || new Set(goods).size!==goods.length || !goods.every(g=>{
          const rate=p.goods.find(c=>c.good===g)?.rate;
          return rate && rate*ref.rt!<=slotSize;
        })) continue;
        const minimums=[...keep.collection!.minimums,...release.collection!.minimums];
        const idle:ShipItem={...release,doing:"Idle"};
        delete idle.from; delete idle.to; delete idle.cargo; delete idle.collection; delete idle.rt; delete idle.laps;
        tasks.push({before:keep,after:{...keep,cargo:goods,collection:{...keep.collection!,minimums}},
          title:keep.name+" · Add "+release.cargo!.join(" + ")+" from "+other.name,
          note:ports(keep)+" → "+keep.collection!.trader+" · "+goods.map((g,i)=>g+" min "+minimums[i]+" t").join(" • ")},
          {before:release,after:idle,title:"Release "+other.name+" from "+ports(release),
            note:"Leave it idle once "+keep.name+" is carrying both loads."});
        paired.add(ref.name);
        paired.add(other.name);
        break;
      }
    }
  }
  if (tasks.length) return {tasks,checks:[...checks],timings:[],pickups:pendingReview};


  // Prefer reusing a slot with no recurring supply to assigning a new ship.
  // Positive trickles stay optional, since they can build up between visits.
  const reuse=pickups.find(p=>p.rate<=1e-9 && p.task);
  if (reuse?.task) return {tasks:[reuse.task],checks:[...checks],timings:[],pickups};

  const optional:FleetTask[]=[];
  for (const r of routes) {
    if (r.minutes && r.minutes>r.maxLap) {
      checks.add(r.from+" → "+r.hub+" · Use a faster ship for "+r.cargo.map(c=>c.good).join(" + ")+".");
      continue;
    }
    const before = data.ships.find(s=>s.name===r.ship);
    const name = r.ship ?? label(r.type);
    const after:ShipItem = {...before,name,type:before?.type ?? r.type,doing:"Trade route",from:r.from,to:r.hub,
      cargo:r.cargo.map(c=>c.good),collection:{trader:r.trader,...(r.returnTrader && {returnTrader:r.returnTrader}),minimums:r.cargo.map(c=>c.keep)}};
    if (r.returnCargo) {
      after.returnCargo=r.returnCargo;
      delete after.rt;
      delete after.laps;
      tasks.push({before,after,title:name+" · Collect "+after.cargo!.join(" + ")+" on the way back",
        note:(r.returnTrader ?
          collectionLoop(r.from,r.hub,r.trader,r.returnTrader).join(" → ")+". Deliver "+r.returnCargo.join(" + ")+" first. Sell excess at "+r.returnTrader+". Sell leftover "+after.cargo!.join(" + ")+" at "+r.trader+". "+
          r.cargo.map(c=>"Keep "+c.keep+" t of "+c.good+" at "+r.from+".").join(" ") :
          "Keep "+r.returnCargo.join(" + ")+" from "+r.hub+" to "+r.from+". "+
          r.cargo.map(c=>"Load "+c.good+" in a separate slot at "+r.from+" (keep "+c.keep+" t).").join(" ")+
          " Unload at "+r.hub+". Sell only leftover "+after.cargo!.join(" + ")+" at "+r.trader+".")+
          (!r.minutes && Number.isFinite(r.maxLap)?" Time the full loop · max "+Math.floor(r.maxLap*10)/10+" min.":"")});
      continue;
    }
    // Extra stock runs are optional. A measured shortage still belongs in the checklist.
    const required=r.cargo.some(c=>{
      const row=ledgers[r.hub]?.find(x=>x.name===c.good);
      return row && row.net < -1e-9;
    });
    (required ? tasks : optional).push({before,after,title:(before?"Assign ":"Build or buy and assign ")+name+" · "+ports(after),
      note:(r.comparison ? r.comparison+" " : "")+r.cargo.map(c=>c.good+" · keep "+c.keep+" t at "+r.from).join(" • ")+". Sell overflow at "+r.trader+"."});
  }
  if (tasks.length) {
    const alternatives=pickups.map(p=>p.replacement && [...tasks,...optional].some(t=>
      t.after.from===p.from && t.after.to===p.to && t.after.cargo?.includes(p.replacement!.good))
      ? {...p,replacement:undefined,task:undefined} : p);
    return {tasks,optional,checks:[...checks],timings:[],pickups:alternatives};
  }

  const timings:Plans=[];
  const ready = plans.filter(p=>{
    const route=p.from+" → "+p.to;
    if (p.unknown.length) checks.add(route+" · Record production for "+p.unknown.join(", ")+".");
    if (p.unsized.length) checks.add(route+" · Choose a ship type for "+p.unsized.join(", ")+".");
    if (p.unknown.length || p.unsized.length) return false;
    if (p.ships.some(s=>data.ships[s.idx]?.via?.length)) {
      checks.add(route+" · Keep the intermediate stops. Review this route in Distribution circuits.");
      return false;
    }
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
      const quote=!task.before && ready.find(r=>r.id && r.comparison &&
        ((r.from===task.after.from && r.to===task.after.to) ||
         (r.from===task.after.to && r.to===task.after.from)))?.comparison;
      if (quote) task.note=quote+" "+task.note;
      tasks.push(task);
    }
  }
  tasks.sort((a,b)=>Number(a.after.doing==="Idle")-Number(b.after.doing==="Idle"));
  // Optional pickups must never hide a supply run or claim its idle hull.
  const extras=optional.filter(o=>!tasks.some(t=>t.after.name===o.after.name));
  const alternatives=pickups.map(p=>p.replacement && extras.some(t=>
    t.after.from===p.from && t.after.to===p.to && t.after.cargo?.includes(p.replacement!.good))
    ? {...p,replacement:undefined,task:undefined} : p);
  return {tasks,optional:extras,checks:[...checks],timings,pickups:alternatives};
}
