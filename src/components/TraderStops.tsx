import { Panel } from "./ui/PageLayout";
import { centralHub, destination } from "@/lib/distribution";
import { Button } from "./ui/button";
import { GAME_CONTENT } from "@/lib/games";
import type { RouteBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { projectedCargo } from "@/lib/surplus";
import { itinerary, salePorts, saleStop } from "@/lib/traderStops";
import type { Ledgers, TradeIdea } from "./trackerShared";
import { Dropdown } from "./ui/Dropdown";

const label = (port:typeof salePorts[number]) =>
  port.name+" · "+GAME_CONTENT.anno1800.regionLabels[port.region];

export function TraderPicker({from,to,via=[],title}: {from:string;to:string;via?:string[];title?:string}) {
  const {data,setIslandSetup} = useCompanion();
  const current = saleStop(data.islandSetups,from,to,via);
  const region = data.islandRegions[to];
  const ports = [...salePorts].sort((a,b)=>Number(b.region===region)-Number(a.region===region));
  return <Dropdown ariaLabel={title ?? `Final trader from ${from} to ${to}`} value={current?.id ?? ""}
    className="w-auto! max-w-full"
    options={[{value:"",label:"No trader · return directly"},...ports.map(p=>({value:p.id,label:label(p)}))]}
    onChange={trader=>{
      const traderStops = (data.islandSetups[from]?.traderStops ?? []).filter(s=>itinerary(s.to,s.via)!==itinerary(to,via));
      if (trader) traderStops.push({to,trader,...(via.length && {via})});
      setIslandSetup(from,{traderStops});
    }} />;
}

export function TraderStops({page=false,board,ledgers,suggestions}: {page?:boolean;board:RouteBoard;ledgers:Ledgers;suggestions:TradeIdea[]}) {
  const {data,setIslandSetup}=useCompanion();
  const hub = centralHub(data);
  const ports = new Map(data.islands.map(name=>[name.toLowerCase(),name]));
  const legs = new Map<string,{from:string;to:string;goods:Set<string>;recorded:boolean}>();
  const key = (from:string,to:string)=>JSON.stringify([from,to]);
  function add(a:string,b:string,goods:string[],recorded:boolean) {
    const from=ports.get(a.toLowerCase()), to=ports.get(b.toLowerCase());
    if (!from || !to || from===to) return;
    const id=key(from,to);
    const leg=legs.get(id) ?? {from,to,goods:new Set<string>(),recorded};
    goods.forEach(g=>leg.goods.add(g));
    legs.set(id,leg);
  }
  const combined=data.ships.filter(s=>s.collection?.returnTrader && s.returnCargo?.length);
  const recordedNames=new Set(combined.map(s=>s.name));
  for (const leg of board.legs) {
    const other=leg.goods.filter(g=>!g.ships.length || !g.ships.every(n=>recordedNames.has(n)));
    if (other.length) add(leg.from,leg.to,other.map(g=>g.good),true);
  }
  for (const s of projectedCargo(data,ledgers,suggestions)) if (s.from===destination(data,s.good) || s.to===destination(data,s.good))
    add(s.from,s.to,[s.good],false);
  // Keep inactive choices editable even if demand temporarily disappears.
  for (const name of data.islands) for (const stop of data.islandSetups[name]?.traderStops ?? [])
    if (!stop.via?.length) add(name,stop.to,[],false);
  const loops=board.legs.flatMap(l=>l.ships.filter(s=>s.via?.length).map(s=>({from:l.from,to:l.to,ship:s})));
  const routes=[...legs.values()].filter(({from,to,goods})=>{
    if (saleStop(data.islandSetups,from,to)) return true;
    if (goods.size && [...goods].every(g=>loops.some(l=>l.from===from && (l.to===to || l.ship.via?.includes(to)) && l.ship.goods.includes(g)))) return false;
    if (!goods.size || saleStop(data.islandSetups,to,from)) return false;
    return !hub || [...goods].some(g=>destination(data,g)===from);
  });
  if (!routes.length && !loops.length && !combined.length) return <p id="goto-traders" className="my-3 text-sm">Record a delivery to choose where to sell any goods left aboard.</p>;
  return <Panel id="goto-traders" className="text-sm" aria-label="Final trader stops">
    {!page && <h3>Sell leftover cargo</h3>}
    <p>Choose where to sell undelivered goods after each delivery. Include the stop in the round trip time, even on laps with nothing to sell.</p>
    {combined.map(s=><div key={s.name} className="my-3">
      <b>{s.name} · Trade + collection</b>
      <div>{s.returnCargo!.join(" + ")} → {s.from} · Excess to {s.collection!.returnTrader}</div>
      <div>{s.cargo?.join(" + ")} → {s.to} · Excess to {s.collection!.trader}</div>
    </div>)}
    {loops.map(({from,to,ship})=><div key={ship.idx} className="my-2 flex flex-wrap items-center gap-2">
      <strong>{[from,...ship.via!,to].join(" → ")} · {ship.name}</strong>
      <TraderPicker from={from} to={to} via={ship.via} title={"Final trader for "+ship.name}/>
      <span>Sell leftovers only after both deliveries.</span>
    </div>)}
    {routes.map(({from,to,goods,recorded})=>{
      const trader=saleStop(data.islandSetups,from,to);
      const back=legs.get(key(to,from))?.goods ?? new Set<string>();
      const sell=[...goods].filter(g=>destination(data,g)!==to && ![...back].some(x=>x.toLowerCase()===g.toLowerCase()));
      return <div className="mt-3 border-t border-border pt-3" key={key(from,to)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{from} → {to}{trader && " → "+label(trader)} → {from}</strong>
          {!trader && sell.length===1 && sell[0]==="Red Peppers" && data.islandRegions[to]==="ow" &&
            <Button variant="outline" onClick={()=>setIslandSetup(from,{traderStops:[
              ...(data.islandSetups[from]?.traderStops ?? []),{to,trader:"eli"}]})}>Use Eli for excess peppers</Button>}
          <TraderPicker from={from} to={to}/>
        </div>
        {!recorded && <small>{goods.size ? "Suggested delivery" : "No outbound cargo currently planned"}</small>}
        {trader && <>
          {[...goods].some(g=>destination(data,g)===to) && <div>Keep unsent hub supplies · {[...goods].filter(g=>destination(data,g)===to).join(", ")}</div>}
          <div>Sell leftovers only · {sell.join(", ") || "None"}</div>
          <div>Keep for {from} · {[...back].join(", ") || "No return cargo planned"}</div>
          <small>Leave “Wait to unload” and “Discard cargo” off at {to}. Use separate slots for pickups. Check slot numbers in Trade &amp; Ships → Route setup.</small>
        </>}
      </div>;
    })}
  </Panel>;
}
