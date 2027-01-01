import { compareHulls } from "./unlockedShips";
import { GOODS } from "./data";
import { deliveryCheck } from "./twoWay";
import { chartTimes } from "./seedChart";
import { GAME_CONTENT } from "./games";
import type { goodsOverview } from "./goodsOverview";
import { availableCarrier } from "./shipping";
import { balance, materials, protectedStock } from "./stock";
import type { CompanionData } from "./store";
import { localSurplus } from "./surplus";
import { salePorts, saleStop } from "./traderStops";

const {shipHolds,slotTons} = GAME_CONTENT.anno1800;
export const slotSize = slotTons!;
const hulls = new Map(Object.entries(shipHolds!).map(([type,n])=>[type.toLowerCase(),n]));
export const collectionHulls = ["Schooner","Clipper","Cargo Ship"];
// Old World special purchases. No price or travel-time estimate for ordinary cargo.
const premium: Record<string,string> = {
  Soap:"eli", Potatoes:"eli", Coal:"archie", "Fur Coats":"kahina",
};
type Pickup = {good:string; rate:number; keep:number; priority:number; buyer?:string};
type Group = {from:string; hub:string; cargo:Pickup[]};
export type CollectionRun = Group & {comparison?:string; returnCargo?:string[]; returnTrader?:string; ship?:string; type:string; trader:string; special:string[]; minutes?:number; maxLap:number};
const same = (a:string,b:string)=>a.toLowerCase()===b.toLowerCase();

export function collectionRoutes(data:CompanionData, goods:ReturnType<typeof goodsOverview>,
  fallback:string|string[]="Schooner", ordinary="eli") {
  const groups = new Map<string,Group>();
  const held:string[] = [];
  const deliveries=otherDeliveries(data);
  const details:string[]=[];
  const qty=(n:number)=>Number(n.toFixed(3))+" t/min";
  const plans = goods.filter(g=>g.unlocked && g.plan.hubId && ["Store","Sell"].includes(g.plan.action ?? ""));
  for (const {name,plan,total,uses} of plans) {
    const hub = data.islands.find(n=>data.islandSetups[n]?.id===plan.hubId);
    if (!hub) { held.push(name+" · choose a current hub"); continue; }
    if (data.islandRegions[hub]!=="ow") continue;
    const covered=deliveries.some(r=>same(r.good,name) && same(r.to,hub));
    if (!total) {
      if(!covered) details.push(name+" → "+hub+" · No production or inventory entry. You can still plan a pickup on the map.");
      continue;
    }
    // Recorded pickups have already been deducted from the source ledger.
    const recorded = data.ships.filter(s=>s.collection && s.to===hub && (s.cargo?.includes(name) || s.collection.pickups?.some(p=>p.goods.includes(name))));
    const sources = total.entries.filter(e=>e.island!==hub && e.row && localSurplus(e.row)>1e-9);
    if (!sources.length) {
      if (!recorded.length && !covered) {
        for (const {island,row} of total.entries) {
          const stock=data.islandSetups[island]?.stocks?.[name]?.stock;
          const sent=row?.exp?.map(e=>qty(e.tpm)+" to "+e.to).join(", ");
          const why=island===hub ? "at the destination hub" : row?.traded ? "marked as bought" :
            sent ? "shipping "+sent : row?.imp?.length ? "imports excluded from pickups" :
            !row?.produced ? "no local output recorded" : "used locally";
          details.push(name+" · "+island+" · "+why+(row?" · makes "+qty(row.produced)+", uses "+qty(row.used):"")+
            (stock!=null?" · "+stock+" t in storage":""));
        }
      }
      continue;
    }
    for (const {island:from,row,sales} of sources) {
      if (recorded.some(s=>(s.from===from && s.cargo?.includes(name)) || s.collection?.pickups?.some(p=>p.from===from && p.goods.includes(name))) ||
          deliveries.some(r=>same(r.good,name) && same(r.from,from) && same(r.to,hub))) continue;
      const setup = data.islandSetups[from];
      const stock = setup?.stocks?.[name];
      const reason = (why:string)=>held.push(name+" · "+from+" · "+why);
      if (data.islandRegions[from]!=="ow") { reason("outside the Old World"); continue; }
      if (setup?.keepLocal?.includes(name) || (stock?.policy && stock.policy!=="share")) {
        reason("check island stock policy"); continue;
      }
      if (sales==null || total.sales==null) { reason("check sales"); continue; }
      if (total.short>1e-9 || total.external>1e-9) { reason("cover shortages before selling"); continue; }
      const atHub=balance(name,undefined,data.islandSetups[hub]?.stocks?.[name]);
      if (atHub.room===0) { reason("wait for hub space"); continue; }
      const rate = localSurplus(row!) - sales;
      if (rate<=1e-9 || total.entries.some(e=>e.net-(e.sales ?? 0)< -1e-9)) {
        reason("check existing sales"); continue;
      }
      if (data.islandLinks.some(l=>same(l.good,name) && same(l.from,from) && same(l.to,hub)) ||
          row!.exp?.some(e=>same(e.to,hub)) || data.ships.some(s=>
            (s.from===from && (s.to===hub || s.via?.includes(hub)) && s.cargo?.some(g=>same(g,name))) ||
            (s.to===from && s.from===hub && s.returnCargo?.some(g=>same(g,name))))) {
        reason("already routed"); continue;
      }
      // The overview also labels non-building goods like sails as Construction.
      const buildingMaterial = materials.includes(name) || name==="Reinforced Concrete";
      const keep = protectedStock(stock ?? {}, buildingMaterial ? 100 : 10);
      if (stock?.stock!=null && stock.stock<=keep) { reason("wait for stock above "+keep+" t"); continue; }
      if (stock?.capacity!=null && keep>=stock.capacity) { reason("reserve fills warehouse"); continue; }
      const key = JSON.stringify([from,hub]);
      const group = groups.get(key) ?? {from,hub,cargo:[] as Pickup[]};
      const priority = premium[name] ? 0 : uses.includes("Need") ? 1 : uses.includes("Want") ? 2 : 3;
      group.cargo.push({good:name,rate,keep,priority,buyer:premium[name]});
      groups.set(key,group);
    }
  }

  const idle = data.ships.filter(s=>availableCarrier(s) && !s.returnCargo?.length && hulls.has(s.type?.toLowerCase() ?? ""))
    .sort((a,b)=>hulls.get(b.type!.toLowerCase())!-hulls.get(a.type!.toLowerCase())!);
  const times=chartTimes(data.islandSetups);
  const routes:CollectionRun[] = [];
  for (const group of groups.values()) {
    const remaining = group.cargo.sort((a,b)=>a.priority-b.priority || a.good.localeCompare(b.good));
    // A sale after each unload clears both holds before the next pickup.
    // Without explicit sale intent, keep the original delivery slots separate.
    const backhauls=data.ships.flatMap(ship=>{
      if (ship.doing!=="Trade route" || !ship.type || !ship.cargo?.length ||
          ship.from!==group.hub || ship.to!==group.from || ship.collection ||
          ship.returnCargo?.length || ship.via?.length || ship.a7sRoute || ship.observed ||
          saleStop(data.islandSetups,ship.from,ship.to)) return [];
      const sellReturn=ship.cargo.every(g=>data.goodsPlans?.[g]?.action==="Sell" && !data.goodsPlans[g].hubId);
      const buyers = new Set(ship.cargo.map(g=>data.goodsPlans?.[g]?.traderId).filter(Boolean));
      const chosen = salePorts.find(p=>buyers.has(p.id));
      if (sellReturn && (buyers.size>1 || (chosen && chosen.region!=="ow"))) return [];
      const holds=hulls.get(ship.type.toLowerCase()) ?? 0;
      if (ship.cargo.length>holds) return [];
      const slots=sellReturn ? holds : holds-ship.cargo.length;
      if (slots<1) return [];
      const rates=ship.cargo.map(name=>goods.find(g=>same(g.name,name))?.total?.entries
        .find(e=>e.island===group.hub)?.row?.exp?.find(x=>x.to===group.from)?.tpm ?? 0);
      if (rates.some(rate=>rate<=0)) return [];
      const entries=goods.find(g=>g.name===ship.cargo![0])?.total?.entries;
      const delivery=sellReturn && ship.cargo.length===1 ? deliveryCheck(
        entries?.find(e=>e.island===ship.from)?.row,entries?.find(e=>e.island===ship.to)?.row,
        ship.from,ship.to,ship.cargo[0],data.islandSetups,holds*slotSize) : undefined;
      return [{ship,slots,sellReturn,returnBuyer:chosen?.name,delivery,rate:Math.max(...rates)/ (sellReturn && ship.cargo.length===1 ? holds : 1)}];
    });
    const quoted=new Set<string>();
    while (remaining.length) {
      const buyer = remaining[0].buyer ?? ordinary;
      const trader = salePorts.find(p=>p.id===buyer && p.region==="ow")!.name;
      const measured=times(group.from,group.hub,[],trader);
      const compatible=remaining.filter(c=>!c.buyer || c.buyer===buyer);
      const reuse=backhauls.flatMap(({ship,slots,rate,sellReturn,delivery,returnBuyer},index)=>{
        const type=ship.type!;
        // A three-stop chart lap cannot time a loop with repeat visits.
        const minutes=sellReturn ? undefined : measured?.get(type.toLowerCase());
        const options=compatible.filter(c=>!ship.cargo!.some(g=>same(g,c.good)));
        // Prefer related storage goods such as Glass and Windows. Their
        // surplus rates do not set the deadline for the delivery.
        const pair=sellReturn && slots===2 && !remaining[0].buyer && options.flatMap(a=>{
          if (a.priority!==3) return [];
          const product=options.find(b=>b!==a && b.priority===3 && Object.values(GOODS).some(g=>
            g.name===b.good && g.inputs.some(i=>GOODS[i.good].name===a.good)));
          return product ? [[a,product]] : [];
        })[0];
        const cargo=pair || options.slice(0,slots);
        const maxLap=delivery ? delivery.max ?? Infinity : slotSize/rate;
        if (!cargo.length || (minutes ?? ship.rt ?? 0)>maxLap) return [];
        return [{ship,index,type,cargo,minutes,maxLap,sellReturn,returnBuyer}];
      }).sort((a,b)=>Number(!!b.minutes)-Number(!!a.minutes) || b.cargo.length-a.cargo.length)[0];
      if (reuse) {
        const {ship,index,type,cargo,minutes,maxLap,sellReturn}=reuse;
        backhauls.splice(index,1);
        for (const item of cargo) remaining.splice(remaining.indexOf(item),1);
        routes.push({...group,cargo,type,ship:ship.name,trader,minutes,maxLap,returnCargo:ship.cargo,
          returnTrader:sellReturn ? reuse.returnBuyer ?? (ship.cargo!.includes("Red Peppers") ? salePorts.find(p=>p.id==="archie")!.name : trader) : undefined,
          special:cargo.filter(c=>c.buyer).map(c=>c.good)});
        continue;
      }
      const auto=Array.isArray(fallback);
      const types=auto ? fallback : [fallback];
      const available=idle.map((ship,index)=>({ship,index,type:ship.type!}));
      const offers=types.map(type=>({ship:undefined,index:-1,type}));
      const options=[...available,...offers].map(({ship,index,type})=>{
        const size=hulls.get(type.toLowerCase()) ?? 2;
        const cargo=compatible.slice(0,size);
        const minutes=measured?.get(type.toLowerCase());
        const maxLap=slotSize/Math.max(...cargo.map(c=>c.rate));
        const cost=GAME_CONTENT.anno1800.shipUpkeep?.[type] ?? Infinity;
        const count=Math.ceil(compatible.length/size);
        const owned=ship ? available.filter(a=>a.type===type).length : 0;
        return {ship,index,type,cargo,minutes,maxLap,cost,count,owned,verified:!!minutes && minutes<=maxLap};
      });
      const viable=options.filter(o=>!o.minutes || o.verified);
      const choice=auto ? viable.sort((a,b)=>Number(b.verified)-Number(a.verified) ||
        Number(!!b.ship)-Number(!!a.ship) ||
        (a.ship && b.ship ? Number(b.owned>=b.count)-Number(a.owned>=a.count) ||
          (a.owned<a.count && b.owned<b.count ? b.cargo.length-a.cargo.length : 0) : 0) ||
        compareHulls(a,b))[0] ?? options[0] :
        options.find(o=>o.ship && o.verified) ?? viable[0] ?? options[0];
      const {ship,index,type,cargo,minutes,maxLap}=choice;
      const comparison=auto && !ship && offers.length>1 && !quoted.has(trader) ? options.filter(o=>!o.ship).map(o=>
        o.count+" × "+o.type+" · "+(o.minutes && !o.verified ? "too slow" : o.count*o.cost+" gold/min"+(!o.minutes ? " (untimed)" : ""))).join(" vs ")+"." : undefined;
      if (comparison) quoted.add(trader);
      if (ship) idle.splice(choice.index,1);
      for (const item of cargo) remaining.splice(remaining.indexOf(item),1);
      routes.push({...group,cargo,type,ship:ship?.name,trader,minutes,...(comparison && {comparison}),
        special:cargo.filter(c=>c.buyer).map(c=>c.good),
        maxLap});
    }
  }
  return {routes,held,details,deliveries};
}

// A recorded delivery can consume the entire surplus before the picker runs.
// Keep it visible even when the source has no ledger row or the flow is zero.
export function otherDeliveries(data:CompanionData) {
  const rows=new Map<string,{from:string;to:string;good:string;ships:string[]}>();
  const collections=new Set<string>();
  function add(from:string,to:string,good:string,ship?:string,collection=false) {
    const key=JSON.stringify([from,to,good]).toLowerCase();
    if (collection) {collections.add(key); return}
    const row=rows.get(key) ?? {from,to,good,ships:[] as string[]};
    if (ship && !row.ships.includes(ship)) row.ships.push(ship);
    rows.set(key,row);
  }
  for (const l of data.islandLinks) add(l.from,l.to,l.good,l.a7sVia?.carrier);
  for (const s of data.ships) {
    if (!s.from || !s.to) continue;
    for(const p of s.collection?.pickups ?? [{from:s.from,goods:s.cargo ?? []}])
      for(const g of p.goods) add(p.from,s.to,g,s.name,!!s.collection);
    for(const g of s.returnCargo ?? []) add(s.to,s.from,g,s.name);
  }
  return [...rows].filter(([k,r])=>!collections.has(k) || r.ships.length).map(([,r])=>r)
    .sort((a,b)=>a.good.localeCompare(b.good));
}

export function collectionLoop(from:string,hub:string,trader:string,returnTrader?:string) {
  return returnTrader ? [hub,from,returnTrader,from,hub,trader,hub] : [from,hub,trader,from];
}
