import { useState } from "react";
import { fmt } from "@/lib/data";
import { collectionHulls, collectionRoutes, slotSize } from "@/lib/collectionRoutes";
import type { goodsOverview } from "@/lib/goodsOverview";
import { useCompanion } from "@/lib/store";
import { salePorts } from "@/lib/traderStops";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";

export function CollectionRoutes({goods}:{goods:ReturnType<typeof goodsOverview>}) {
  const {data} = useCompanion();
  const [show,toggle] = useState(false);
  const [hull,setHull] = useState("Schooner");
  const [buffer,setBuffer] = useState("5");
  const [construction,setConstruction] = useState("20");
  const [ordinary,setTrader] = useState("eli");
  const {routes,held} = collectionRoutes(data,goods,hull,Number(buffer),ordinary,Number(construction));
  const hubs = [...new Set(routes.map(r=>r.hub))];
  const count = routes.reduce((n,r)=>n+r.cargo.length,0);
  return <div className="goods-collections">
    <Button className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
      aria-expanded={show} onClick={()=>toggle(!show)}>
      <strong>Collection routes{hubs.length===1 && " to "+hubs[0]}</strong>
      <span>{routes.length} {routes.length===1?"route":"routes"} · {count} slots {show?"▴":"▾"}</span>
    </Button>
    {show && <>
      <p>Old World goods marked Store or Sell with a hub. Unload there first and sell only what stays aboard. These are suggestions only. The settings below reset when you leave Goods.</p>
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
        <p>Set the suggested minimum stock at the source before loading. Adjust reserves to fit your storage. Leave wait to load, wait to unload and discard cargo off.</p>
        {routes.map(({from,hub,ship,type,trader,cargo,special,maxLap},i)=>
          <div className="goods-run" key={JSON.stringify([from,hub,i])}>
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
            <p>Load up to {slotSize} per slot at {from}. Unload {slotSize} at {hub}. Sell up to {slotSize} remaining per slot at {trader}.</p>
            <small>{special.length ? "Premium buyer for "+special.join(", ") : "Standard sale · choose the shortest detour"} · Aim for a lap under {fmt(Math.floor(maxLap*10)/10,1)} min including the trader.</small>
          </div>)}
      </> : <p>No pickups ready. Choose a hub for a locally produced good with spare output on another Old World island.</p>}
      {!!held.length && <details><summary>Skipped pickups ({held.length})</summary>
        {held.map(line=><div key={line}>{line}</div>)}
      </details>}
    </>}
  </div>;
}
