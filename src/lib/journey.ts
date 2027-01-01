import type { LedgerRow } from "./ledger";
import type { RouteBoard, RouteShipRef } from "./routes";
import type { CompanionData } from "./store";
import { saleRate } from "./stock";

const eps=1e-9;
const norm=(s:string)=>s.trim().toLowerCase();

// Follow the same good through intermediate hubs. Exclude stockpiling,
// factory inputs and locally covered needs. A return link cannot feed itself.
export function residentRate(ledgers:Record<string,LedgerRow[]>,from:string,to:string,good:string,
  seen=new Set([norm(from)])):number {
  if (seen.has(norm(to))) return 0;
  const row=ledgers[to]?.find(r=>norm(r.name)===norm(good));
  if (!row) return 0;
  const path=new Set(seen).add(norm(to));
  const onward=(row.exp ?? []).reduce((sum,e)=>sum+Math.min(e.tpm,residentRate(ledgers,to,e.to,good,path)),0);
  const sent=(row.imp ?? []).filter(i=>norm(i.from)===norm(from)).reduce((sum,i)=>sum+i.tpm,0);
  return Math.max(0,(row.res ?? 0)+onward-Math.max(0,row.produced-sent));
}

// Rows already include this trip. Reverse just its allocation to recover
// customer demand and the supply available after other commitments.
export function journeyCheck(data:CompanionData,ledgers:Record<string,LedgerRow[]>,board:RouteBoard,
  ship:RouteShipRef,from:string,to:string,tons:number) {
  const hull=data.ships[ship.idx];
  const stops=[...(ship.via ?? []),to];
  const minutes=Math.max(ship.rt ?? 0,...(hull?.laps ?? []));
  const cargo=ship.goods.map(good=>{
    const row=(island:string)=>ledgers[island]?.find(r=>norm(r.name)===norm(good));
    const origin=row(from);
    const stock=data.islandSetups[from]?.stocks?.[good];
    const sales=stock?.sales ? saleRate(stock) : 0;
    const drops=stops.map(island=>{

      const leg=board.legs.find(l=>l.from===from && l.to===island);
      const flow=leg?.goods.find(g=>norm(g.good)===norm(good));
      const sent=flow?.tpm ?? 0;
      const need=residentRate(ledgers,from,island,good);
      const limit=data.islandLinks.find(l=>l.from===from && l.to===island && norm(l.good)===norm(good))?.tpm;
      return {island,sent,need,load:Math.ceil(need*minutes-eps),shared:(flow?.ships.length ?? 0)>1,
        capped:limit!=null && limit+eps<need};
    });
    const supply=origin && sales!=null ? Math.max(0,origin.net-sales+drops.reduce((s,d)=>s+d.sent,0)) : undefined;
    const demand=drops.reduce((s,d)=>s+d.need,0);
    const load=drops.reduce((s,d)=>s+d.load,0);
    return {good,drops,demand,load,supply,slots:Math.ceil(load/tons),
      short:supply==null ? undefined : Math.max(0,demand-supply)};
  });
  const other=cargo.filter(c=>c.demand<=eps).length;
  const needed=cargo.filter(c=>c.demand>eps);
  const slots=needed.reduce((s,c)=>s+c.slots,0);
  const shared=needed.some(c=>c.drops.some(d=>d.shared));
  const holds=ship.holds==null ? undefined : Math.max(0,ship.holds-other);
  const capacity=holds && holds*tons;
  const demand=cargo.reduce((s,c)=>s+c.demand,0);
  const maxMinutes=capacity && demand && needed.length===1 ? Math.floor(capacity/demand*10)/10 : undefined;
  return {cargo:needed,minutes,slots,capacity,shared,maxMinutes,holds,other};
}

// One reminder per circuit and hull type. Keep the representative ship and
// port together so the two drop-offs belong to the same delivery.
export function timingGroups(board: RouteBoard, ledgers: Record<string, LedgerRow[]>) {
  type Group = { key:string; ship:RouteShipRef; from:string; to:string; stops:string[]; names:string[]; checkGoods:string[]; goods:string[] };
  const groups = new Map<string, Group>();
  for (const {from,to,ships} of board.legs) for (const ship of ships) {
    if (ship.rt) continue;
    const stops = ship.stops ?? [from,...ship.via ?? [],to];
    const deliveries = [
      ...[...ship.via ?? [],to].map(port=>({source:from, port, cargo:ship.goods})),
      {source:to, port:from, cargo:ship.returnGoods ?? []},
    ];
    for (const {source,port,cargo} of deliveries) {
      const goods = cargo.filter(g=>residentRate(ledgers,source,port,g)>eps);
      if (!goods.length) continue;
      const key = ship.timingKey ?? JSON.stringify([from,to,ship.idx]);
      const group = groups.get(key) ?? {key,ship,from:source,to:port,stops,names:[],checkGoods:goods,goods:[]};
      if (!group.names.includes(ship.name)) group.names.push(ship.name);
      for (const good of goods) if (!group.goods.includes(good)) group.goods.push(good);
      groups.set(key,group);
    }
  }
  return [...groups.values()];
}
