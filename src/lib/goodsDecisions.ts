import { fmt } from "./data";
import { plannedHub } from "./distribution";
import type { goodsOverview } from "./goodsOverview";
import { balance, type Stock } from "./stock";
import { localSurplus } from "./surplus";
import { neutralTrader, portNames, salePorts } from "./traderStops";
import type { CompanionData } from "./store";

// The clock starts at the stock observation, never at page load. Without a
// reading the surplus is a rate, not a claim that cargo is ready now.
export function pickupTiming(stock:Stock|undefined, spare:number) {
  if (stock?.stock==null || spare<=0) return "";
  const {keep,free}=balance("",undefined,stock);
  if (stock.reserve!=null && stock.committed!=null && stock.stock<=keep)
    return " · wait for stock above "+keep+" t";
  if (free==null) return "";
  if (!free) return " · warehouse full";
  const minutes=Math.floor(free/spare);
  return " · full in "+(minutes ? minutes : "<1")+" min from stock reading";
}

// Read settled rows only. A Goods decision is an intention, never a shipment
// or a measured sale. A recorded ship covers setup, not guaranteed throughput.
export function goodsDecisions(d:CompanionData, goods:ReturnType<typeof goodsOverview>) {
  const groups = new Map<string,string[]>();
  const add=(label:string,good:string)=>{
    const items=groups.get(label) ?? [];
    items.push(good);
    groups.set(label,items);
  };
  const same=(a:string|undefined,b:string)=>a?.trim().toLowerCase()===b.trim().toLowerCase();
  const rate=(n:number)=> (n<0.0005 ? "<0.001" : fmt(n,3))+" t/min";
  const ships=d.ships.filter(s=>s.doing==="Trade route");
  for (const {name,plan,total,unlocked} of goods) {
    if (!unlocked || !plan.action) continue;
    const hub=plannedHub(d,name);
    const buyer=salePorts.find(p=>p.id===plan.traderId);
    const target=buyer && (portNames[buyer.id] ?? buyer.name);
    if (hub===null || (plan.action==="Store" && !hub)) {
      add("Choose a hub",name);
      continue;
    }
    if (plan.action==="Sell" && !hub && !buyer) {
      add("Choose a destination",name);
      continue;
    }
    if (!total || (!hub && !buyer && plan.action!=="Passive sale")) continue;
    for (const {island,row,sales} of total.entries) {
      if (!row || island===hub || localSurplus(row)<=1e-9) continue;
      const setup=d.islandSetups[island], stock=setup?.stocks?.[name];
      const carrier=ships.find(s=>{
        if (!s.to) return false;
        const matches=hub ? same(s.to,hub) : buyer && !d.islands.some(n=>same(n,s.to!)) &&
          neutralTrader(s.to)===buyer.name;
        if (!matches) return false;
        const pickups=s.collection?.pickups ?? [{from:s.from,goods:s.cargo ?? []}];
        return pickups.some(p=>same(p.from,island) && p.goods.some(g=>same(g,name)));
      });
      if (carrier) {
        if (target) add(island+" → "+target+" · "+carrier.name+" assigned",name);
        continue;
      }
      if (hub && d.islandLinks.some(l=>same(l.from,island) && same(l.to,hub) && same(l.good,name))) continue;
      if (setup?.keepLocal?.includes(name) ||
          (stock?.policy && stock.policy!=="share" && stock.policy!=="sell")) continue;
      if (sales==null || total.sales==null) { add("Check recorded sales · "+island,name); continue; }
      if (localSurplus(row)-sales<=1e-9) continue;
      if (!hub && (total.short>1e-9 || total.external>1e-9 || total.entries.some(e=>e.net-(e.sales ?? 0)< -1e-9))) {
        const gaps=total.entries.filter(e=>e.net-(e.sales ?? 0)< -1e-9)
          .map(e=>e.island+" "+rate((e.sales ?? 0)-e.net)+(e.external ? " bought in" : " short"));
        add("Cover demand before selling · "+island,name+" · "+gaps.join(", "));
        continue;
      }
      const spare=localSurplus(row)-sales;
      const timing=pickupTiming(stock,spare);
      const {keep,low}=balance(name,row,stock);
      if (low || (stock?.stock!=null && stock.stock<=keep && !!hub)) {
        add("Rebuild reserves · "+island,name+" · keep "+keep+" t");
        continue;
      }
      if (target) add("Direct sale · "+island+" → "+target,name+timing);
      else if (hub) {
        if (stock?.policy==="sell" || d.islandSetups[hub]?.noPool?.includes(name)) continue;
        const dest=d.islandSetups[hub]?.stocks?.[name];
        const deficit=total.entries.find(e=>e.island===hub)?.short ?? 0;
        const route=island+" → "+hub;
        if (deficit>1e-9) add("Supply first · "+route,name+" · hub short "+rate(deficit));
        else if (balance(name,undefined,dest).room===0) add("Wait for hub space · "+route,name);
        else add("Collect · "+route,name+" "+rate(spare)+timing);
      } else if (!sales && stock?.sales!=="harbour" && stock?.sales!=="both") {
        const threshold=stock?.reserve!=null && stock.committed!=null ? " · sell above "+keep+" t" : "";
        add("Passive sale · "+island,name+threshold);
      }
    }
  }
  const order=["Supply first","Cover demand","Rebuild reserves","Check recorded sales","Choose","Collect","Passive sale","Direct sale","Wait"];
  const rank=(label:string)=>{const i=order.findIndex(x=>label.startsWith(x));return i<0 ? order.length : i;};
  return [...groups].sort(([a],[b])=>rank(a)-rank(b)).map(([label,items])=>({label,items:items.sort()}));
}
