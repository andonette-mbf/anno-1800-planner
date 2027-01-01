import { Empty } from "./ui/empty";
import { Label } from "./ui/label";
import { ScreenPanel } from "./ui/PageLayout";
import { useState } from "react";
import { preparedSlice, settledLedgers } from "@/lib/autotasks";
import { fmt } from "@/lib/data";
import { strategyFleet } from "@/lib/distributionStrategy";
import { GAME_CONTENT } from "@/lib/games";
import { deliveryLegs } from "@/lib/productionOrders";
import { productionOrders } from "@/lib/productionPlan";
import { lapMinutes } from "@/lib/shipping";
import { routeBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { DECOMMISSIONED, DESTROYED, TRADE_JOB } from "./FleetCard";
import { GoodIcon } from "./GoodIcon";
import { Input } from "./ui/input";
import { Dropdown } from "./ui/Dropdown";

const rate = (n: number) => (n < 0.0005 ? "<0.001" : fmt(n,3)) + " t/min";

export function ProductionOrders({page=false}:{page?:boolean}) {
  const { data, game } = useCompanion();
  const [open,setOpen] = useState(false);
  const [lap,setLap] = useState("");
  const [type,choose] = useState("Schooner");
  const scenario = preparedSlice(data, game);
  const orders = productionOrders(scenario,game);
  if (!orders?.deliveries.length) return <Empty id="goto-orders">No additional production orders for other islands.</Empty>;
  const growth = orders.deliveries.filter(o => o.extra > 0);
  const forecast = () => {
    const ledgers = settledLedgers(scenario,game,true);
    const { shipHolds, slotTons, shipUpkeep } = GAME_CONTENT[game];
    const board = routeBoard({
      islands:data.islands, links:data.islandLinks, ships:data.ships, ledgers,
      holds:shipHolds, slotTons, upkeeps:shipUpkeep, tradeJob:TRADE_JOB, gone:[DESTROYED,DECOMMISSIONED],
    });
    // Size the complete forecast once. Current spare offers overlap these
    // shipments, so never add the live strategy's suggestions a second time.
    return strategyFleet(data,ledgers,board,deliveryLegs(orders.deliveries),lap,type);
  };
  const valid = !lap || (lapMinutes(lap) ?? Infinity) <= 10000;
  const fleet = (page || open) && forecast();
  const status = growth.length
      ? growth.length===1 ? "1 delivery needs more production" : `${growth.length} deliveries need more production`
      : "Planned deliveries covered at full staffing";
  return <ScreenPanel page={page} id="goto-orders" onToggle={e=>setOpen(e.currentTarget.open)}
        summary={<><strong>Goods for other islands</strong> · {status}</>}>
    {page && <p>{status}</p>}
    {fleet && <div className="mt-3 grid gap-3">
      <p>Additional deliveries after recorded trade, including inputs for planned buildings.
        Check Tasks on the producing island for construction. No routes are created here.</p>
      {[...growth,...orders.deliveries.filter(o=>!o.extra)].map(o=>
        <div key={JSON.stringify([o.good,o.from,o.to])} className="border-t border-border pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <GoodIcon game={game} name={o.good} size={20}/><strong>{o.good}</strong>
            {o.from} → {o.hub !== o.from && o.hub !== o.to && o.hub+" → "}{o.to} · {rate(o.tpm)}
          </div>
          {o.extra > 0 && <div>Increase output on {o.from} by {rate(o.extra)}.</div>}
        </div>)}
      <strong>Fleet after expansion</strong>
      <div className="flex flex-wrap items-center gap-2">
        <Label>Trial round trip <Input aria-label="Production round trip" className="w-28!" value={lap}
          placeholder="min or m:ss" onChange={e=>setLap(e.target.value)}/></Label>
        <Dropdown ariaLabel="Production ship type" value={type} onChange={choose}
          options={["Schooner","Clipper","Cargo Ship"].map(value=>({value,label:value}))}/>
      </div>
      <p>Includes recorded runs and idle ships. Recorded lap times take priority.</p>
      {!valid && <p role="alert">Enter a positive round trip up to 10,000 minutes.</p>}
      {valid && fleet.extra != null && <strong>{fleet.extra} extra {fleet.extra === 1 ? "ship" : "ships"} needed</strong>}
      {valid && fleet.runs.map(r=><div key={r.id}>
        {r.from} → {r.to}{r.returns.length>0 && " and back"} · {r.minutes==null
          ? r.unsized.length ? "Check ship types for "+r.unsized.join(", ")
            : r.unknown.length ? "Check cargo rates for "+r.unknown.join(", ") : "Enter a round trip"
          : `${r.idle} idle available · ${r.extra} extra ${type}${r.extra===1 ? "" : "s"}`}
      </div>)}
    </div>}
  </ScreenPanel>;
}
