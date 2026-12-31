import { collectionReview } from "./collectionReview";
import type { FleetTask } from "./fleetOrders";
import { GAME_CONTENT } from "./games";
import type { LedgerRow } from "./ledger";
import { chartTimes } from "./seedChart";
import { availableCarrier } from "./shipping";
import type { CompanionData, ShipItem } from "./store";
import { saleStop } from "./traderStops";
import { unlockedShips } from "./unlockedShips";

const {shipHolds,shipUpkeep,slotTons}=GAME_CONTENT.anno1800;

// Only compare identical circuits. One call per port per lap measures
// arrivals, not pier occupancy or the time spent transferring each tonne.
export function harbourTraffic(data:CompanionData,ledgers:Record<string,LedgerRow[]>) {
  const times=chartTimes(data.islandSetups);
  const review=new Set(collectionReview(data,ledgers).map(r=>r.ship));
  const eligible=data.ships.flatMap(ship=>{
    const {from,to,cargo,collection}=ship;
    if (ship.doing!=="Trade route" || ship.type!=="Schooner" || !from || !to || !cargo?.length ||
        ship.a7sId || ship.a7sRoute || ship.observed || ship.via?.length || ship.returnCargo?.length ||
        collection?.pickups || collection?.returnTrader || collection?.permanent?.length || review.has(ship)) return [];
    const trader=collection?.trader ?? saleStop(data.islandSetups,from,to)?.name;
    const chart=times(from,to,[],trader);
    const lap=ship.rt ?? chart?.get("schooner");
    if (!lap || lap<=0) return [];
    const rates=cargo.map(good=>ledgers[from]?.find(r=>r.name===good)?.exp
      ?.filter(e=>e.to===to).reduce((sum,e)=>sum+e.tpm,0));
    if (rates.some(r=>!r || r<=0 || !Number.isFinite(r))) return [];
    return [{ship,from,to,cargo,trader,chart,lap,peak:Math.max(...rates.map(r=>r!))}];
  });
  const types=unlockedShips(data).filter(t=>shipHolds![t]>shipHolds!.Schooner);
  const pairs=eligible.flatMap((a,i)=>eligible.slice(i+1).flatMap(b=>{
    if (a.from!==b.from || a.to!==b.to || a.trader!==b.trader ||
        !!a.ship.collection!==!!b.ship.collection) return [];
    const cargo=[...a.cargo,...b.cargo];
    if (new Set(cargo).size!==cargo.length) return [];
    const visits=60/a.lap+60/b.lap;
    const minLap=60/visits;
    const maxLap=slotTons!/Math.max(a.peak,b.peak);
    if (maxLap<=minLap) return [];
    const choices=types.flatMap(type=>{
      if (shipHolds![type]<cargo.length) return [];
      const minutes=a.chart?.get(type.toLowerCase());
      if (minutes!=null && (minutes<=minLap || minutes>maxLap)) return [];
      const idle=data.ships.find(s=>s.type===type && availableCarrier(s) && !s.a7sId);
      return [{type,minutes,idle,upkeep:shipUpkeep![type]}];
    }).sort((x,y)=>Number(!!y.minutes)-Number(!!x.minutes) || Number(!!y.idle)-Number(!!x.idle) || x.upkeep-y.upkeep);
    if (!choices.length) return [];
    const choice=choices[0];
    const collection=a.ship.collection && b.ship.collection ? {...a.ship.collection,
      minimums:[...a.ship.collection.minimums,...b.ship.collection.minimums]} : undefined;
    return [{...choice,from:a.from,to:a.to,trader:a.trader,ships:[a.ship,b.ship],cargo,collection,
      minLap,maxLap,visits,oldUpkeep:2*shipUpkeep!.Schooner,
      saved:choice.minutes ? visits-60/choice.minutes : undefined}];
  }));
  // Suggest one change at a time so no replacement or route is promised twice.
  return pairs.sort((a,b)=>(b.saved ?? 0)-(a.saved ?? 0) || b.maxLap-a.maxLap ||
    b.cargo.length-a.cargo.length)[0];
}

type Swap=Pick<NonNullable<ReturnType<typeof harbourTraffic>>,
  "ships"|"from"|"to"|"cargo"|"collection"|"type"|"trader"|"idle">;

export function harbourOrders(swap:Swap,label:(type:string)=>string):FleetTask[] {
  const {from,to,type,idle,cargo,collection,trader}=swap;
  const name=idle?.name ?? label(type);
  const after:ShipItem={...idle,name,type,doing:"Trade route",from,to,cargo,...(collection && {collection})};
  const stops=[from,to,trader].filter(Boolean).join(" → ");
  const manifest=cargo.map((g,i)=>g+(collection ? " · keep "+collection.minimums[i]+" t" : "")).join(" • ");
  const tasks:FleetTask[]=[{before:idle,after,title:(idle?"Assign ":"Build or buy and assign ")+name+" · "+stops,
    note:"Load at "+from+" · "+manifest+". Unload at "+to+"."+(trader?" Sell overflow at "+trader+".":"")}];
  for (const ship of swap.ships) {
    const next={...ship,doing:"Idle"};
    delete next.from; delete next.to; delete next.cargo; delete next.collection; delete next.rt; delete next.laps;
    tasks.push({before:ship,after:next,title:"Release "+ship.name+" from "+stops,
      note:"Once "+name+" covers the route, stop this run and leave "+ship.name+" idle."});
  }
  return tasks;
}
