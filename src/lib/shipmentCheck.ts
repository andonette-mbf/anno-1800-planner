import { destination } from "./distribution";
import { GAME_CONTENT } from "./games";
import type { LedgerRow } from "./ledger";
import { maxLapSeconds, type RouteLeg, type RouteShipRef } from "./routes";
import { cargoSlots } from "./shipping";
import { balance, protectedStock } from "./stock";
import type { CompanionData } from "./store";
import { stockFor } from "./surplus";

const norm = (s:string) => s.trim().toLowerCase();
const tons = GAME_CONTENT.anno1800.slotTons!;
const eps = 1e-9;

// Check the manifest as recorded. Don't repack it onto faster ships or
// attribute a whole route's rate to each of several carriers.
export function shipmentCheck(data:CompanionData, ledgers:Record<string,LedgerRow[]>,
  leg:RouteLeg, ship:RouteShipRef, trial?:number) {
  const port = (s:string) => data.islands.find(n=>norm(n)===norm(s)) ?? s;
  const from = port(leg.from), to = port(leg.to);
  const minutes = ship.rt ?? trial;
  const cargo = ship.goods.map(name=>{
    const item = leg.goods.find(g=>norm(g.good)===norm(name));
    const shared = (item?.ships.length ?? 0)>1;
    const rate = shared ? undefined : item?.tpm;
    const row = ledgers[from]?.find(r=>norm(r.name)===norm(name));
    const good = row?.name ?? name;
    const s = stockFor(data,from,good) ?? {};
    const target = stockFor(data,to,good) ?? {};
    const room = balance(good,undefined,target).room;
    const b = balance(good,row,s);
    // The settled ledger already debits this delivery. Keep all other
    // consumption and exports, including Docklands, once per round trip.
    const harbour = s.sales==="harbour" || s.sales==="both" ? s.harbour ?? 0 : 0;
    const use = row && rate!=null ? Math.max(0,row.used-rate)+harbour : undefined;
    const keep = use!=null && minutes ? Math.max(
      protectedStock(s,Math.ceil(use*minutes-eps)),
      destination(data,good)===from ? s.target ?? 0 : 0) : undefined;
    const load = minutes && rate!=null ? Math.ceil(rate*minutes-eps) : undefined;
    const slots = minutes && rate!=null ? cargoSlots(rate,minutes,tons) : undefined;
    const available = keep!=null && b.available!=null ? Math.max(0,s.stock!-keep) : undefined;
    const blocked = s.policy==="local" || s.policy==="sell" || data.islandSetups[from]?.keepLocal?.includes(good);
    const short = (b.sold ?? 0)>0 && b.remaining!=null && b.remaining < -eps;
    return {good,rate,shared,keep,load,slots,room,available,blocked,short,
      deficit:Math.max(0,-(ledgers[to]?.find(r=>norm(r.name)===norm(name))?.net ?? 0))};
  });
  const rates = cargo.flatMap(g=>g.rate!=null && g.rate>eps ? [g.rate] : []);
  // A recorded good occupies at least one slot even during a supply gap.
  const known = cargo.every(g=>g.rate!=null);
  const seconds = ship.holds && known && rates.length ?
    maxLapSeconds(rates,ship.holds-(cargo.length-rates.length),tons) : undefined;
  const required = minutes && known ? cargo.reduce((n,g)=>n+Math.max(1,g.slots!),0) : undefined;
  return {cargo,seconds,required,minutes,from,to};
}
