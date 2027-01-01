import { supplyWatch } from "./maintenanceNeeds";
import type { CompanionData, QuestItem } from "./store";
import type { TaskPlan } from "./autotasks";
import type { LedgerRow } from "./ledger";
import type { FleetTask } from "./fleetOrders";
import { GAME_CONTENT } from "./games";
import { arrangedImports, deliveryCeiling } from "./arrangedImports";
import { fleetTimes } from "./routeTiming";
import { availableCarrier, cargoSlots } from "./shipping";
import { saleStop } from "./traderStops";
import { unlockedShips } from "./unlockedShips";

const EPS = 1e-9;
const rate = (v:number) => v < .005 ? "<0.01" : String(Number(v.toFixed(2)));
const note = "Check Shipping Optimiser for the cargo change.";
const norm = (v = "") => v.trim().toLowerCase();

// Route setup is already complete. Track only the part of a real shortage
// recoverable by moving more of an allocated arrival.
export function deliveryGaps(data:CompanionData, ledgers?:Record<string,LedgerRow[]>) {
  if (!data.ships?.length) return [];
  return supplyWatch(data, null, ledgers).flatMap(row=>{
    if (row.paused || !row.short) return [];
    let remaining = -row.net;
    return row.bottlenecks.flatMap(({from,limit,allocated})=>{
      const extra = Math.min(remaining, allocated-limit);
      remaining -= extra;
      return extra > EPS ? [{from,to:row.island,good:row.good,limit,extra}] : [];
    });
  });
}

type Gap = ReturnType<typeof deliveryGaps>[number];
const title = (g:Gap) => g.to+": increase "+g.good+" deliveries from "+g.from;
const detail = (g:Gap) => title(g)+" · "+rate(g.extra)+" t/min short";

// A manually ticked reminder stays quiet during this shortage. Retire its
// marker when capacity recovers so a later shortage can raise a new task.
export function deliveryTaskPlan(data:CompanionData) {
  const gaps=deliveryGaps(data);
  const plan:TaskPlan={add:[],done:[],drop:[],retext:[]};
  const retire:QuestItem[]=[];
  const active=new Set<string>();
  for (const q of data.quests) {
    if (q.note!==note) continue;
    const gap=gaps.find(g=>q.t.startsWith(title(g)+" · "));
    if (!gap) {
      if (!q.done) plan.done.push(q);
      retire.push(q);
      continue;
    }
    active.add(title(gap));
    if (!q.done && q.t!==detail(gap)) plan.retext.push({q,from:q.t,to:detail(gap)});
  }
  for (const gap of gaps) {
    const t=detail(gap);
    if (!active.has(title(gap)) && !data.quests.some(q=>!q.done && norm(q.t)===norm(t)))
      plan.add.push({t,note});
  }
  return plan.add.length || plan.retext.length || retire.length ? {plan,retire} : null;
}

export function deliveryChange(data:CompanionData, ledgers:Record<string,LedgerRow[]>, gap:Gap) {
  const {from,to,good,extra,limit}=gap;
  const {shipHolds,slotTons}=GAME_CONTENT.anno1800;
  const tons=slotTons!;
  const route=from+" → "+to;
  const shared=fleetTimes(data.ships,data.islandSetups);
  const prefix=good+" · "+route+" · "+rate(limit)+" of "+rate(limit+extra)+" t/min";
  const candidates=data.ships.flatMap(ship=>{
    if (norm(ship.from)!==norm(from) || norm(ship.to)!==norm(to) ||
        (ship.doing && norm(ship.doing)!=="trade route") || !ship.type ||
        ship.collection || ship.observed || ship.a7sRoute || ship.via?.length ||
        !ship.cargo?.length || ship.cargo.some(c=>norm(c)===norm(good))) return [];
    const holds=shipHolds?.[ship.type];
    const minutes=ship.rt || shared(ship);
    if (!holds || !minutes || ship.cargo.length>=holds || tons/minutes+EPS<extra) return [];
    // Do not steal a second slot required by an existing high-volume good.
    const after={...ship,cargo:[...ship.cargo,good]};
    const trial={...data,ships:data.ships.map(s=>s===ship ? after : s)};
    const routes=arrangedImports(trial).routes;
    const ceiling=deliveryCeiling(trial,routes);
    const arrivals=ledgers[to] ?? [];
    let occupied=saleStop(data.islandSetups,from,to) ? (ship.returnCargo?.length ?? 0) : 0;
    for (const c of ship.cargo) {
      const incoming=arrivals.find(r=>norm(r.name)===norm(c))?.imp?.find(i=>norm(i.from)===norm(from));
      if (incoming && incoming.tpm>ceiling(from,to,c)+EPS) return [];
      // A ceiling in isolation cannot tell whether two goods need the
      // same spare slot. Don't move a shared load without knowing its split.
      const required=cargoSlots(incoming?.tpm ?? 0,minutes,tons);
      if (required>1 && routes.some(r=>norm(r.from)===norm(from) && norm(r.to)===norm(to) &&
          norm(r.good)===norm(c) && r.ships.length>1)) return [];
      occupied+=Math.max(1,required);
    }
    if (occupied>=holds) return [];
    return [{ship,after,minutes,slot:occupied+1}];
  }).sort((a,b)=>Number(!a.ship.rt)-Number(!b.ship.rt) || a.minutes-b.minutes);
  if (candidates.length) {
    const {ship,after,minutes,slot}=candidates[0];
    const order:FleetTask={before:ship,after,
      title:ship.name+" · Add "+good+" in slot "+slot+" · "+route,
      note:prefix+". Keep "+ship.cargo!.join(" + ")+". Load up to "+tons+" t of "+good+" at "+from+
        " and unload at "+to+". "+Math.ceil(extra*minutes-EPS)+" t extra per "+(ship.rt?"":"estimated ")+
        rate(minutes)+" min lap, including queues and trading."};
    return {order,advice:order.note};
  }
  const idle=data.ships.filter(s=>availableCarrier(s) && s.type && shipHolds?.[s.type])
    .sort((a,b)=>shipHolds![b.type!]-shipHolds![a.type!])[0];
  const type=idle?.type ?? unlockedShips(data).at(-1)!;
  const holds=shipHolds![type];
  const max=Math.floor(holds*tons/extra*10)/10;
  return {advice:prefix+". "+(idle?"Use idle "+idle.name:"Add a "+type)+" on "+route+
    " with "+holds+" "+good+" slot"+(holds===1?"":"s")+". Verify a full lap within "+max+" min including trading."};
}
