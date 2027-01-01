import { Empty } from "./ui/empty";
import { Label } from "./ui/label";
import { Panel, Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { fmt } from "@/lib/data";
import { useState } from "react";
import { shipmentCheck } from "@/lib/shipmentCheck";
import { lapMinutes } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import { Input } from "./ui/input";
import type { Ledgers } from "./trackerShared";
import { routeCards, type RouteBoard, type RouteLeg } from "@/lib/routes";
import type { RouteVisit } from "@/lib/supplyAlerts";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";

export function RecordedShipments({page=false,board, review, ledgers}: {page?:boolean;ledgers:Ledgers; board:RouteBoard; review?:(leg:RouteVisit)=>void}) {
  return <Panel id="goto-recorded" aria-label="Recorded shipments" className="text-sm">
    {!page && <h3>Recorded shipments</h3>}
    {!board.legs.length ? <Empty>No shipments recorded yet.</Empty> : <>
      {routeCards(board).map(leg => {
        const {from,to,goods,ships}=leg;
        return (
        <div key={JSON.stringify([from,to])} className="mt-3">
          {review ? <Button className="text-base font-semibold underline underline-offset-4" onClick={()=>review({from,to})}>{from} → {to}</Button>
            : <strong className="text-base">{from} → {to}</strong>}
          {ships.map(ship => <div key={ship.idx} className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <div className="min-w-40"><b>{ship.name}</b> <small>{ship.type}{ship.via?.length ? " via "+ship.via.join(" → ") : ""}</small></div>
            {!ship.goods.length && <span>No cargo selected</span>}
            {ship.goods.map(g => <span key={g} className="inline-flex items-center gap-1">
              <GoodIcon name={g} game="anno1800" size={20}/>{g}
            </span>)}
            {ship.returnGoods?.map(g=><span key={"back-"+g} className="inline-flex items-center gap-1">
              <GoodIcon name={g} game="anno1800" size={20}/>{g} → {from}
            </span>)}
            {review && <Button variant="outline" className="ml-auto" aria-label={"Edit "+ship.name}
              onClick={()=>review({from,to,ship:{idx:ship.idx,name:ship.name}})}>Edit ship</Button>}
          </div>)}
          {goods.filter(g=>g.ships.length && !ships.some(s=>g.ships.includes(s.name))).map(g=>
            <div key={g.good}>{g.good} · carried by {g.ships.join(", ")} on a shared route</div>)}
          {goods.some(g=>!g.ships.length) && <div className="my-2">No ship assigned · {goods.filter(g=>!g.ships.length).map(g=>g.good).join(", ")}</div>}
          {!!goods.length && <div className="my-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-muted p-2 tabular-nums">
            <b>{leg.directSale ? "Sell surplus to "+leg.directSale : "Estimated per minute"}</b>
            {!leg.directSale && goods.map(({good,tpm})=><span key={good}>{good} · {tpm == null ? "Rate unknown" :
              tpm <= 1e-9 ? <b>None moving</b> : (tpm < 0.001 ? "<0.001" : fmt(tpm,3))+" t"}</span>)}
          </div>}
          {ships.some(s=>s.via?.length) && <p>Open the route to check the shared load across stops.</p>}
          {!leg.directSale && ships.some(s=>s.goods.length && !s.via?.length) && <CheckLoads leg={leg} ledgers={ledgers}/>}
        </div>);
      })}
      <p>Rates use the spare supply in your planner. Check your ships in game for actual deliveries.</p>
    </>}
  </Panel>;
}

function CheckLoads({leg,ledgers}:{leg:RouteLeg;ledgers:Ledgers}) {
  const {data}=useCompanion();
  const [raw,setRaw]=useState("");
  const ships=leg.ships.filter(s=>s.goods.length && !s.via?.length);
  const untimed=ships.some(s=>!s.rt);
  const trial=lapMinutes(raw);
  const invalid=raw.trim() && (!trial || trial>10000);
  const checks=ships.map(ship=>({ship,...shipmentCheck(data,ledgers,leg,ship,invalid ? undefined : trial)}));
  const clock=(s:number)=>Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
  const missing=checks.some(c=>c.cargo.some(g=>g.rate && (g.available==null || g.room==null)));
  return <Disclosure className="my-2">
    <DisclosureTitle className="cursor-pointer font-semibold">Check loads and reserves</DisclosureTitle>
    {untimed && <Label className="my-2 flex flex-wrap items-center gap-2">Trial round trip
      <Input className="w-32!" placeholder="min or m:ss" value={raw}
        aria-label={"Trial time "+leg.from+" to "+leg.to} onChange={e=>setRaw(e.target.value)}/>
      <small>Include loading and unloading. Only untimed ships use this estimate.</small>
    </Label>}
    {invalid && untimed && <p role="alert">Enter a time above zero and up to 10,000 minutes.</p>}
    {checks.map(({ship,cargo,seconds,required,minutes,from,to})=>
      <div key={ship.idx} className="my-2 border-t border-border pt-2 tabular-nums">
        <strong>{ship.name}</strong>
        {minutes && <> · {fmt(minutes,2)} min {ship.rt ? ship.measured ? "observed average" : "recorded" : "trial"}</>}
        {!ship.holds ? " · Check ship type" :
          (required ?? cargo.length)>ship.holds ? <b> · Needs {required ?? cargo.length} slots, only {ship.holds} aboard</b> :
          required!=null ? " · "+required+"/"+ship.holds+" slots" : null}
        {!!seconds && <div>Longest round trip at this rate · {clock(seconds)} (min:sec)</div>}
        {cargo.map(g=><div key={g.good} className="mt-1">
          <b>{g.good}</b> · {g.shared ? "Shared between ships. Check the split in game." :
            g.rate==null ? "Check production at "+from+"." : g.rate<=1e-9 ? "No planned delivery." :
            g.load!=null ? <>Plan for {g.load} t{g.slots!>1 && " across "+g.slots+" slots"}
              {g.keep!=null && g.keep>0 && " · keep at least "+g.keep+" t at "+from}
              {g.available!=null && g.available<g.load && <b> · Only {g.available} t free</b>}
              {g.room!=null && g.room<g.load && <b> · Room for {g.room} t at {to}</b>}
            </> : "Time the trip to calculate tonnes."}
          {g.blocked && <div>Check the local stock policy before exporting.</div>}
          {g.short && <div>Supply falls short after sales.</div>}
          {g.deficit>1e-9 && <div>{to} still needs {g.deficit<0.001 ? "<0.001" : fmt(g.deficit,3)} t/min.</div>}
        </div>)}
      </div>)}
    {missing && <small>Check stock, sales and space in game. Reserves cover recorded use and commitments only.</small>}
  </Disclosure>;
}
