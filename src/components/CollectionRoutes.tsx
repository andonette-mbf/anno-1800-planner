import { goodsDecisions } from "@/lib/goodsDecisions";
import { RecordCollection } from "./RecordCollection";
import { MapOrders } from "./MapPickups";
import Link from "next/link";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { collectionHulls, collectionLoop, collectionRoutes, type CollectionRun } from "@/lib/collectionRoutes";
import type { goodsOverview } from "@/lib/goodsOverview";
import { nextShipLabel, useCompanion } from "@/lib/store";
import { salePorts } from "@/lib/traderStops";
import { GoodIcon } from "./GoodIcon";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dropdown } from "./ui/Dropdown";

function StartRun({run,report}:{run:CollectionRun;report:(message:string)=>void}) {
  const {data,addShip,setShip} = useCompanion();
  const [name,rename] = useState("");
  const {from,hub,type,ship,trader,cargo} = run;
  const vessel = ship ?? (name.trim() || nextShipLabel(data.ships,type));
  const duplicate = !ship && data.ships.some(s=>s.name.toLowerCase()===vessel.toLowerCase());
  function record() {
    if (duplicate) return;
    const route = {doing:"Trade route", from, to:hub, cargo:cargo.map(c=>c.good),
      ...(run.returnCargo && {returnCargo:run.returnCargo,rt:undefined}),
      collection:{trader,...(run.returnTrader && {returnTrader:run.returnTrader}),minimums:cargo.map(c=>c.keep)}};
    if (ship) setShip(data.ships.findIndex(s=>s.name===ship),route);
    else addShip(vessel,type,route);
    report(vessel+" running · "+route.cargo.join(" + "));
  }
  return <div className="goods-run-head mt-2">
    <small>{specialLabel(run)}{Number.isFinite(run.maxLap) && <> · Max lap {fmt(Math.floor(run.maxLap*10)/10,1)} min</>}
      {run.minutes && <> · Timed {fmt(run.minutes,2)} min{run.minutes>run.maxLap && " · Too slow for this load"}</>}</small>
    <div className="flex flex-wrap items-center gap-2">
      {!ship && <Input aria-label={"Ship name for "+cargo.map(c=>c.good).join(" and ")}
        className="w-40!" placeholder={vessel} value={name} onChange={e=>rename(e.target.value)}/>}
      <Button variant="primary" disabled={duplicate} onClick={record}>Mark as running</Button>
    </div>
    {duplicate && <span role="alert">That name is already in your fleet.</span>}
  </div>;
}

const specialLabel = (run:CollectionRun) => run.special.length ? "Premium for "+run.special.join(", ") : "Standard sale";

export function CollectionRoutes({goods}:{goods:ReturnType<typeof goodsOverview>}) {
  const {data,setShip} = useCompanion();
  const [message,report] = useState("");
  const running = data.ships.filter(s=>s.collection && s.cargo?.length && s.from && s.to)
    .sort((a,b)=>a.name.localeCompare(b.name,"en",{numeric:true}));

  const [hull,setHull] = useState("Schooner");
  const [ordinary,setTrader] = useState("eli");
  const {routes,held,details,deliveries} = collectionRoutes(data,goods,hull,ordinary);
  const decisions = goodsDecisions(data,goods);
  const links = deliveries.filter(r=>!r.ships.length || r.ships.some(name=>!running.some(s=>s.name===name)));
  return <div className="goods-collections">
      <Button variant="outline" asChild><Link href="/chart?mode=collection">Plan pickups on the map →</Link></Button>
      <RecordCollection report={report}/>
      <div role="status">{message}</div>
      {!!running.length && <section aria-label="Running routes">
        <h2 className="my-2 text-lg font-semibold">Running collections ({running.length})</h2>
        {running.map(s=>{
          const pickups=s.collection?.pickups;
          const cargo=[...new Set(pickups?.flatMap(p=>p.goods) ?? s.cargo)];
          const stops=s.collection?.returnTrader ? collectionLoop(s.from!,s.to!,s.collection.trader,s.collection.returnTrader) : [...(pickups?.map(p=>p.from) ?? [s.from,...(s.via ?? [])]),s.to,s.collection?.trader];
          return <details key={s.name} className="goods-run">
            <summary className="cursor-pointer">
              <strong>{s.name}</strong> · {stops.filter(Boolean).join(" → ")}
              {!!s.returnCargo?.length && <span> · Return with {s.returnCargo.join(" + ")}</span>}
              <span className="mt-1 flex flex-wrap gap-x-4">
                {cargo.map(good=><span key={good}><GoodIcon name={good} size={20}/> {good}</span>)}
              </span>
            </summary>
            <div className="mt-3 grid justify-items-start gap-2">
              {pickups?.map(p=><span key={p.from}>Collect {p.tons && <>up to {p.tons} t of </>}{p.goods.join(" and ")} at {p.from}</span>)}
              {s.collection?.returnTrader ? <span>Deliver {s.returnCargo?.join(" + ")} at {s.from}, then {cargo.join(" + ")} at {s.to}. Sell leftovers after each delivery.</span> : <span>Unload at {s.to}{s.collection?.trader && <> and sell leftovers to {s.collection.trader}</>}.</span>}
              {!s.collection?.returnTrader && !!s.returnCargo?.length && <span>Bring back {s.returnCargo.join(" and ")}.</span>}
              {s.rt && <span>Round trip · {fmt(s.rt,2)} min</span>}
              {s.collection && !pickups && <span>Keep at {s.from} · {s.cargo!.map((g,i)=>g+" "+s.collection!.minimums[i]+" t").join(" · ")}</span>}
              {s.collection && s.returnCargo?.length ? <Button variant="outline" onClick={()=>{
                setShip(data.ships.indexOf(s),{from:s.to,to:s.from,cargo:s.returnCargo,rt:undefined});
                report(s.name+" kept on "+s.returnCargo!.join(" + "));
              }}>Stop collection only</Button> : s.collection && <Button variant="outline" onClick={()=>{
                setShip(data.ships.indexOf(s),{doing:"Idle",from:"",to:"",cargo:[],rt:undefined});
                report(s.name+" returned to idle");
              }}>Stop tracking route</Button>}
            </div>
          </details>;
        })}
      </section>}
      {!!decisions.length && <section aria-label="Saved Goods decisions">
        <h2 className="my-2 text-lg font-semibold">From your Goods decisions</h2>
        <p>Cover shortages first. Collect spare goods on a passing ship before local storage fills. Set passive sales above your reserve at the trading post. Pickup times need stock and capacity readings.</p>
        {decisions.map(({label,items})=><div key={label} className="my-2">
          <strong>{label}</strong><div>{items.join(", ")}</div>
        </div>)}
      </section>}
      <MapOrders/>
      {!!links.length && <details className="my-3">
        <summary>Island deliveries</summary>
        {links.map(r=><div key={JSON.stringify([r.from,r.to,r.good])}>
          {r.good} · {r.from} → {r.to} {r.ships.join(", ")}
        </div>)}
      </details>}
      {!!routes.length && <h2 className="my-2 text-lg font-semibold">Suggested routes ({routes.length})</h2>}
      <details className="my-3">
        <summary>Route options</summary>
      <div className="goods-settings">
        <label>When no ship is free
          <Dropdown ariaLabel="Suggested ship type" value={hull} onChange={setHull}
            options={collectionHulls.map(value=>({value,label:value}))}/>
        </label>
        <label>Sell leftovers to
          <Dropdown ariaLabel="Ordinary overflow trader" value={ordinary} onChange={setTrader}
            options={salePorts.filter(p=>p.region==="ow").map(p=>({value:p.id,label:p.name}))}/>
        </label>
      </div>
      </details>
      {routes.map((run,i)=>{
          const {from,hub,ship,type,trader,cargo} = run;
          return (
          <details className="goods-run" key={JSON.stringify([from,hub,ship,type,cargo.map(c=>c.good)])}>
            <summary className="cursor-pointer">
              <strong>{i+1}. {collectionLoop(from,hub,trader,run.returnTrader).join(" → ")}</strong>
              <span className="block">{cargo.map(c=>c.good).join(" + ")} · {ship ?? type+" needed"}{run.returnCargo && " · Return trip of "+run.returnCargo.join(" + ")}</span>
            </summary>
            {run.returnTrader ? <p>Deliver {run.returnCargo?.join(" + ")} at {from}. Sell excess at {run.returnTrader}. Reload at {from}, deliver to {hub} and sell leftovers at {trader}.</p> : run.returnCargo && <p>Keep {run.returnCargo.join(" + ")} from {hub} to {from} in a separate slot. Sell only leftover {cargo.map(c=>c.good).join(" + ")} at {trader}.</p>}
            <div className="goods-manifest">
              <b>Slot</b><b>Cargo</b><b>Spare</b><b>Min. stock</b>
              {cargo.map(({good,rate,keep},j)=><div key={good}>
                <span>{j+1+(run.returnTrader ? 0 : run.returnCargo?.length ?? 0)}</span><span><GoodIcon name={good} size={22}/>{good}</span>
                <span>+{rate<0.0005?"<0.001":fmt(rate,3)}</span><strong>{keep}</strong>
              </div>)}
            </div>
            <StartRun run={run} report={report}/>
          </details>);})}
      {(!!details.length || !!held.length) && <details className="my-3">
      <summary>Check skipped pickups</summary>
      {!!details.length && <section><strong>Production and stock checks</strong>
        <p>Automatic pickups use remaining production per minute. You can plan a pickup from stored stock on the map.</p>
        {details.map(line=><div key={line}>{line}</div>)}
      </section>}
      {!!held.length && <section><strong>Skipped pickups ({held.length})</strong>
        {held.map(line=><div key={line}>{line}</div>)}
      </section>}
      </details>}
  </div>;
}
