import { MapOrders } from "./MapPickups";
import Link from "next/link";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { collectionHulls, collectionRoutes, type CollectionRun } from "@/lib/collectionRoutes";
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
      collection:{trader,minimums:cargo.map(c=>c.keep)}};
    if (ship) setShip(data.ships.findIndex(s=>s.name===ship),route);
    else addShip(vessel,type,route);
    report(vessel+" running · "+route.cargo.join(" + "));
  }
  return <div className="goods-run-head mt-2">
    <small>{specialLabel(run)} · Max lap {fmt(Math.floor(run.maxLap*10)/10,1)} min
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
  const running = data.ships.filter(s=>s.collection && s.cargo?.length && s.from && s.to);

  const [hull,setHull] = useState("Schooner");
  const [buffer,setBuffer] = useState("5");
  const [construction,setConstruction] = useState("20");
  const [ordinary,setTrader] = useState("eli");
  const {routes,held,details,deliveries} = collectionRoutes(data,goods,hull,Number(buffer),ordinary,Number(construction));
  return <div className="goods-collections">
      <Button variant="outline" asChild><Link href="/chart?mode=collection">Plan pickups on the map →</Link></Button>
      <p>Sell only the overflow after unloading at the hub. Leave ship names blank to use the suggested names.</p>
      <MapOrders/>
      <div role="status">{message}</div>
      {!!running.length && <section aria-label="Running routes">
        <h2 className="text-lg font-semibold">Running routes ({running.length})</h2>
        {running.map(s=><div className="goods-run" key={s.name}>
          <div className="goods-run-head">
            <strong>{s.name} · {[...(s.collection!.pickups?.map(p=>p.from) ?? [s.from]),s.to,s.collection!.trader,s.from].filter(Boolean).join(" → ")}</strong>
            <Button variant="outline" onClick={()=>{
              setShip(data.ships.indexOf(s),{doing:"Idle",from:"",to:"",cargo:[],rt:undefined});
              report(s.name+" returned to idle");
            }}>Stop tracking route</Button>
          </div>
          {s.collection!.pickups ? <div>{s.collection!.pickups.map(p=><div key={p.from}>
            Collect at {p.from} · {p.goods.join(" + ")}</div>)}<b>Unload all at {s.to}</b></div> :
          <div className="mt-2 flex flex-wrap gap-4">{s.cargo!.map((good,j)=>
            <span key={good}><GoodIcon name={good} size={22}/> {good} · min {s.collection!.minimums[j]} t</span>)}</div>}
        </div>)}
      </section>}
      {!!deliveries.length && <section aria-label="Other trade routes">
        <h2 className="my-2 text-lg font-semibold">Other trade routes ({deliveries.length})</h2>
        {deliveries.map(r=><div key={JSON.stringify([r.from,r.to,r.good])} className="goods-run-head">
          <b><GoodIcon name={r.good} size={20}/> {r.good}</b>
          <span>{r.from} → {r.to}</span><span>{r.ships.join(", ") || "Island link"}</span>
        </div>)}
      </section>}
      <h2 className="my-2 text-lg font-semibold">Suggested routes ({routes.length})</h2>
      <div className="goods-settings">
        <label>When no ship is free
          <Dropdown ariaLabel="Suggested ship type" value={hull} onChange={setHull}
            options={collectionHulls.map(value=>({value,label:value}))}/>
        </label>
        <label>Local reserve
          <Dropdown ariaLabel="Local reserve minutes" value={buffer} onChange={setBuffer}
            options={["2","5","10","15","20"].map(value=>({value,label:value+" min of use"}))}/>
        </label>
        <label>Construction reserve
          <Dropdown ariaLabel="Construction reserve" value={construction} onChange={setConstruction}
            options={["0","10","20","30","40","50","75","100"].map(value=>({value,label:value+" tons"}))}/>
        </label>
        <label>Ordinary overflow
          <Dropdown ariaLabel="Ordinary overflow trader" value={ordinary} onChange={setTrader}
            options={salePorts.filter(p=>p.region==="ow").map(p=>({value:p.id,label:p.name}))}/>
        </label>
      </div>
      {routes.length ? <>

        {routes.map((run,i)=>{
          const {from,hub,ship,type,trader,cargo} = run;
          return (
          <div className="goods-run" key={JSON.stringify([from,hub,ship,type,cargo.map(c=>c.good)])}>
            <div className="goods-run-head">
              <strong>{i+1}. {from} → {hub} → {trader} → {from}</strong>
              <span>{ship ? ship+" · "+type : type+" needed"}</span>
            </div>
            <div className="goods-manifest">
              <b>Slot</b><b>Cargo</b><b>Spare</b><b>Min. stock</b>
              {cargo.map(({good,rate,keep},j)=><div key={good}>
                <span>{j+1}</span><span><GoodIcon name={good} size={22}/>{good}</span>
                <span>+{rate<0.0005?"<0.001":fmt(rate,3)}</span><strong>{keep}</strong>
              </div>)}
            </div>
            <StartRun run={run} report={report}/>
          </div>);})}
      </> : <p>No additional automatic pickups. Existing deliveries are listed above.</p>}
      {!!details.length && <section><strong>Production and stock checks</strong>
        <p>Automatic pickups use remaining production per minute. You can plan a pickup from stored stock on the map.</p>
        {details.map(line=><div key={line}>{line}</div>)}
      </section>}
      {!!held.length && <section><strong>Skipped pickups ({held.length})</strong>
        {held.map(line=><div key={line}>{line}</div>)}
      </section>}
      <p>Suggested reserves reset when you leave. Running routes are saved in your fleet.</p>
  </div>;
}
