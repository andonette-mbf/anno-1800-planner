import { prefersLocal } from "./localSupply";
import { centralHub, destination, plannedHub } from "./distribution";
import { GAME_CONTENT } from "./games";
import type { LedgerRow, TradeSuggestion } from "./ledger";
import type { RouteBoard } from "./routes";
import { lapMinutes, shippingPlan } from "./shipping";
import { balance, protectedStock } from "./stock";
import type { CompanionData } from "./store";
import { localSurplus, projectedCargo, shareableRate, stockFor } from "./surplus";

type Ledgers = Record<string, LedgerRow[]>;
type Leg = TradeSuggestion;
const eps = 1e-9;
const norm = (s:string)=>s.trim().toLowerCase();
const total = (legs:Leg[])=>legs.reduce((n,l)=>n+l.tpm,0);

// Existing links and ship cargo have already been settled. Only resize the
// optional offers, and never count a feeder as a second end customer.
export function distributionStrategy(d:CompanionData, ledgers:Ledgers, board:RouteBoard, offers:Leg[]) {
  // Outside central distribution a ledger can include imported leftovers.
  // Only the active hub can relay them. Spend each local source once.
  const left=new Map<string,number>();
  const eligible=offers.flatMap(offer=>{
    if (offer.from===destination(d,offer.good)) return [offer];
    const row=ledgers[offer.from]?.find(r=>r.name===offer.good);
    if (!row || row.traded) return [];
    const key=JSON.stringify([offer.from,offer.good]);
    const limit=left.get(key) ?? shareableRate(d,offer.from,{...row,net:localSurplus(row),imp:[],dockIn:0});
    const tpm=Math.min(limit,offer.tpm);
    left.set(key,limit-tpm);
    return tpm>eps ? [{...offer,tpm}] : [];
  });
  const cargo=projectedCargo(d,ledgers,eligible);
  const hub=centralHub(d);
  const goods=[...new Set(cargo.map(l=>l.good))];
  const plans=goods.flatMap(good=>{
    const assigned=plannedHub(d,good);
    const via=destination(d,good);
    const row=(name:string)=>ledgers[name]?.find(r=>r.name===good);
    const all=cargo.filter(l=>l.good===good);
    const inbound=all.filter(l=>l.to===via);
    const outward=all.filter(l=>l.to!==via);
    const atHub=via ? row(via) : undefined;
    const stock=via ? stockFor(d,via,good) : undefined;
    const held=balance(good,atHub,stock);
    const own=atHub && !prefersLocal(d,via!,atHub) && !atHub.traded ? Math.max(0,-atHub.net) : 0;
    const spare=atHub && via ? shareableRate(d,via,atHub) : 0;
    // If the hub already has spare output, use it before asking a feeder.
    const relay=Math.max(0,total(outward)-spare);
    let needed=own+relay;
    if (relay>eps) needed+=Math.max(0,(held.sold ?? 0)-Math.max(0,atHub?.net ?? 0));
    const feeders=[...inbound].sort((a,b)=>b.tpm-a.tpm).flatMap(l=>{
      const tpm=assigned ? l.tpm : Math.min(needed,l.tpm);
      needed-=tpm;
      return tpm>eps ? [{...l,tpm}] : [];
    });
    const pooled=[...feeders,...outward];
    if (!pooled.length) return [];
    const priority=(l:Leg)=>d.islandSetups[l.to]?.stocks?.[good]?.priority ?? Infinity;
    const drops=[...outward].sort((a,b)=>priority(a)-priority(b) ||
      Number(!!d.islandSetups[b.to]?.mainCapital)-Number(!!d.islandSetups[a.to]?.mainCapital) ||
      b.tpm-a.tpm);
    // Skip an unnecessary transfer only if the same producer can supply
    // every drop. Never bypass a capped, assigned or reverse flow.
    const source=feeders[0]?.from;
    const linked=(a:string,b:string)=>board.legs.some(l=>norm(l.from)===norm(a) && norm(l.to)===norm(b) &&
      l.goods.some(g=>norm(g.good)===norm(good)));
    const bypass=!assigned && !!via && feeders.length===1 && own<=eps && spare<=eps && drops.length>0 &&
      !held.sold && drops.every(l=>l.from===via && l.to!==source && !linked(via,l.to) &&
        !linked(source,l.to) && !linked(l.to,source));
    const legs=bypass ? drops.map(l=>({...l,from:source})) : pooled;
    const circuit=legs.length>1 && legs.every(l=>l.from===legs[0].from) && !legs.some(l=>l.to===via);
    const kind=circuit ? "Circuit" : feeders.length && outward.length && !bypass ? "Hub" :
      feeders.length && !bypass ? "Feeder" : "Direct";
    const reason=kind==="Hub" ? "Pool these loads before sending them on." :
      kind==="Feeder" && assigned ? "Store surplus at "+via+" as planned in Goods." :
      kind==="Feeder" ? "Cover "+via+"’s own use and existing deliveries." :
      circuit ? "Load once and offer the remaining cargo at each stop." :
      bypass ? "Skip the extra unload at "+via+"." : "Supply the destination in one trip.";
    const rank=Math.min(...legs.map(l=>row(l.to)?.res ? row(l.to)?.cat ?? 3 : 4));
    return [{good,kind,reason,legs,pooled,rank,bypass}];
  }).sort((a,b)=>a.rank-b.rank || a.good.localeCompare(b.good));
  const recommended=plans.flatMap(p=>p.legs);
  const pooled=plans.flatMap(p=>p.pooled);
  const spareOnly=[...new Set(d.islands.flatMap(n=>(ledgers[n] ?? [])
    .filter(r=>!d.goodsPlans?.[r.name]?.action && localSurplus(r)>eps && shareableRate(d,n,r)>eps && !plans.some(p=>p.good===r.name))
    .map(r=>r.name)))].sort();
  return {hub,plans,recommended,pooled,spareOnly};
}

const {shipHolds,slotTons,shipUpkeep}=GAME_CONTENT.anno1800;
export function strategyFleet(d:CompanionData, ledgers:Ledgers, board:RouteBoard, legs:Leg[], raw:string, type:string) {
  const trial=lapMinutes(raw);
  const estimates:Record<string,string>={};
  if (trial && trial<=10000) for (const l of [...board.legs,...legs])
    estimates[JSON.stringify([norm(l.from),norm(l.to)])]=raw;
  const {plans,missing}=shippingPlan({central:centralHub(d),hubFor:good=>destination(d,good),setups:d.islandSetups,board,suggestions:legs,ledgers,fleet:d.ships,holds:shipHolds!,
    tons:slotTons!,upkeep:shipUpkeep,hub:"",extraType:type,estimates});
  const runs=plans.map(p=>{
    const unknown=p.unknown.length || p.unsized.length || p.needsEstimate || (p.needsTime && !p.estimate);
    const minutes=unknown ? undefined : Math.max(...p.loads.map(l=>l.minutes));
    const counts=(kind:"extra"|"idle"|"assigned")=>p.loads.reduce((n,l)=>n+(l.kind===kind ? l.count : 0),0);
    return {...p,minutes,extra:counts("extra"),idle:counts("idle"),assigned:counts("assigned")};
  });
  const complete=runs.every(r=>r.minutes!=null);
  const extra=complete ? runs.reduce((n,r)=>n+r.extra,0) : undefined;
  const idle=runs.reduce((n,r)=>n+r.idle,0);
  const assigned=runs.reduce((n,r)=>n+r.assigned,0);
  // Reserve for the longest visit interval, once per island and good.
  // Include relay ports even when they don't yet have a ledger row.
  const reserves=d.islands.flatMap(name=>{
    const goods=new Set(runs.filter(r=>r.from===name || r.to===name || r.via?.includes(name))
      .flatMap(r=>[...r.goods,...r.returns].map(g=>g.good)));
    return [...goods].flatMap(good=>{
      const row=ledgers[name]?.find(x=>x.name===good);
      const ports=runs.filter(r=>(r.from===name || r.to===name || r.via?.includes(name)) &&
        [...r.goods,...r.returns].some(g=>g.good===good));
      if (!ports.length || ports.some(p=>!p.minutes)) return [];
      const minutes=Math.max(...ports.map(p=>p.minutes!));
      const s=stockFor(d,name,good) ?? {};
      const use=(row?.used ?? 0)-(row?.exp ?? []).reduce((n,x)=>n+x.tpm,row?.dockOut ?? 0);
      const harbour=s.sales==="harbour" || s.sales==="both" ? s.harbour : 0;
      const hub=destination(d,good)===name;
      const reserve=protectedStock(s,Math.ceil(Math.max(0,use+(harbour ?? 0))*minutes-eps));
      const keep=hub ? Math.max(reserve,s.target ?? 0) : reserve;
      // One pickup per outbound run. Ships on a run share the same queue.
      const stage=hub ? ports.reduce((sum,p)=>sum+Math.max(0,...p.loads.map(l=>
        (p.from===name ? l.cargo : l.returnCargo).find(c=>c.good===good)?.tons ?? 0)),0) : 0;
      return [{name,good,keep,stage,minutes,stock:s.stock,incomplete:balance(good,row,s).sold==null}];
    });
  });
  return {runs,missing,extra,idle,assigned,reserves};
}
