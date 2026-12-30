"use client";

import { prefersLocal } from "@/lib/localSupply";
import { usePlannerMenus, type Screen, type Target } from "./PlannerMenu";
import { Button } from "./ui/button";
import { ProductionOrders } from "./ProductionOrders";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { centralHub, destination, distributes, exportSpare, usePoolFor } from "@/lib/distribution";
import { pooledConstruction } from "@/lib/productionPlan";
import { localSurplus, shareableRate } from "@/lib/surplus";
import { useCompanion } from "@/lib/store";
import { CentralDistribution, DistributionSwitch } from "./CentralDistribution";
import { HubAssignments } from "./HubAssignments";
import { DistributionStrategy } from "./DistributionStrategy";
import type { RouteBoard } from "@/lib/routes";
import { TraderStops } from "./TraderStops";
import { RecordedShipments } from "./RecordedShipments";
import type { RouteVisit } from "@/lib/supplyAlerts";
import { QuickShipment } from "./QuickShipment";
import { GoodIcon } from "./GoodIcon";
import type { Ledgers, TradeIdea } from "./trackerShared";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { Segmented } from "./ui/Segmented";

const rate = (value: number) => value > 0 && value < 0.001 ? "<0.001" : fmt(value,3);
type Filter = "all" | "spare" | "short" | "custom";

export function DistributionView({ screen, selectDestination, ledgers, full, suggestions, working, board, review }: {
  screen?:Screen | ""; selectDestination?:(target:Target)=>void;
  review?: (leg:RouteVisit)=>void;
  ledgers: Ledgers; full: Ledgers; suggestions: TradeIdea[]; working: string; board: RouteBoard;
}) {
  const { data, setIslandSetup } = useCompanion();
  const hub = centralHub(data);
  const [choice, select] = useState(working);
  const [query, search] = useState("");
  const [filter, show] = useState<Filter>("all");
  const island = data.islands.includes(choice) ? choice : data.islands.find(n => n !== hub) ?? data.islands[0];
  const setup = data.islandSetups[island];
  const planned = pooledConstruction(data,"anno1800")?.get(island);
  const staffed = new Map((full[island] ?? []).map(r => [r.name,r]));
  const choices = (ledgers[island] ?? []).filter(row =>
    hub && distributes(data,hub,row.name) && !row.traded &&
    (localSurplus(row) > 1e-9 || row.net < -1e-9)
  ).sort((a,b) => a.name.localeCompare(b.name));
  const matches = choices.filter(({name:g,net}) => {
    if (!g.toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (filter === "spare") return net > 0;
    if (filter === "short") return net < 0;
    if (filter === "custom") return net < 0 ? setup?.noPool?.includes(g) :
      setup?.keepLocal?.includes(g) || setup?.stocks?.[g]?.policy;
    return true;
  });
  function change(good: string, key: "keepLocal" | "noPool", on: boolean) {
    const previous = setup?.[key] ?? [];
    const stock = setup?.stocks?.[good];
    const share = key === "keepLocal" && on && stock?.policy && stock.policy !== "share";
    setIslandSetup(island, {
      [key]: on ? previous.filter(g => g !== good) : [...previous, good],
      ...(share && { stocks: { ...setup.stocks, [good]: { ...stock, policy: "share" } } }),
    });
  }
  const showPanel = (id:Screen) => screen===undefined || screen===id;
  return <section className="overview">
    <h2>Distribution</h2>
    {data.islands.length < 2 ? <p>Add at least two islands to record a shipment.</p> : <>
      {screen==="" && selectDestination && <DistributionHome working={working} select={selectDestination}
        routes={board.legs.length} hub={hub} />}
      {showPanel("hubs") && <details id="goto-hubs" className="card my-4 p-4">
        <summary className="cursor-pointer font-semibold">Hubs by region and goods{hub && " · Default "+hub}</summary>
        <div className="mt-3"><DistributionSwitch /></div>
        {hub && <HubAssignments hub={hub}/>}
      </details>}
      {showPanel("recorded") && <RecordedShipments ledgers={ledgers} board={board} review={review} />}
      {showPanel("send") && <div id="goto-send" className="card my-4 p-4">
        <h3>Record a shipment</h3>
        <p>Use this for a route you run in game. Saving it updates your fleet and both islands’ goods.</p>
        <QuickShipment key={JSON.stringify([island,hub])} from={island} hub={hub} ledgers={ledgers} selectFrom={select} />
      </div>}
      {showPanel("traders") && <TraderStops board={board} ledgers={ledgers} suggestions={suggestions}/>}
      {showPanel("orders") && (hub ? <ProductionOrders/> : screen && <p>Choose a distribution hub to plan production for other islands.</p>)}
      {showPanel("strategy") && <DistributionStrategy board={board} ledgers={ledgers} suggestions={suggestions}/>}
      {showPanel("deliveries") && <details id="goto-deliveries" className="card my-4 p-4">
        <summary className="cursor-pointer font-semibold">Suggested deliveries and goods settings</summary>
        {!hub ? <p>Choose a hub to plan deliveries between islands.</p> : <>
          {screen && <Label className="mt-3 flex items-center gap-2">Departure island
            <Dropdown ariaLabel="Departure island" value={island} onChange={select}
              options={data.islands.map(value=>({value,label:value}))} />
          </Label>}
          <h3>Suggestions for {island}</h3>
          <p>Change the departure island above to see another island. These checkboxes only control suggestions. Use Record a shipment to assign cargo.</p>
          <details className="my-2">
            <summary className="cursor-pointer">Filter island goods</summary>
            <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input type="search" aria-label="Search island goods" placeholder="Find a good…" className="min-w-32 flex-1"
              value={query} onChange={e => search(e.target.value)} />
            <Segmented value={filter} onPick={show} aria-label="Filter island goods" options={[
              {value:"all",label:"All"},{value:"spare",label:"Exports"},{value:"short",label:"Imports"},{value:"custom",label:"Custom"}
            ]} />
            </div>
          </details>
          <div className="my-3 max-h-[55vh] overflow-auto rounded-md border border-border">
            <table className="w-full text-left text-sm tabular-nums [&_th]:static! [&_td]:whitespace-normal! [&_th]:text-center! [&_td]:text-center! [&_td:first-child]:text-left! [&_th:first-child]:text-left!" aria-label={island+" goods"}>
              <thead className="sticky top-0 z-10 bg-background">
                <tr><th className="p-2">Good · {matches.length}</th>
                  <th className="p-2">Allow suggestions</th>
                </tr>
              </thead>
              <tbody>
                {matches.map(row => {
                  const g = row.name;
                  const exporting = row.net > 0;
                  const port = destination(data,g);
                  const spare = localSurplus(row);
                  const available = shareableRate(data,island,row);
                  const pooled = exporting ? 0 : planned?.get(g) ?? 0;
                  const gap = Math.max(0,-(staffed.get(g)?.net ?? 0) - pooled);
                  const shared = exportSpare(data,island,g);
                  const policy = setup?.stocks?.[g]?.policy;
                  return <tr key={g} className="border-t border-border">
                    <td className="p-2">
                      <div className="flex items-center gap-2"><GoodIcon name={g} game="anno1800" size={22} /><b>{g}</b></div>
                      <div className="text-xs text-muted-foreground">
                        {exporting ? `+${rate(spare)} spare` : `${rate(-row.net)} short`} t/min
                        {exporting && shared && available < spare-1e-9 && ` · ${rate(available)} available after stock rules`}
                        {!!row?.exp?.length && " · Ships to "+row.exp.map(x=>x.to).join(", ")}
                        {!!row?.imp?.length && " · From "+row.imp.map(x=>x.from).join(", ")}
                      </div>
                      {!exporting && prefersLocal(data,island,row) && <small>Plan locally · Choose Import only in Island purpose to request deliveries.</small>}
                      {pooled > 0 && <div className="text-xs font-medium">Plan to ship {rate(pooled)} t/min{gap > 1e-9 && ` · ${rate(gap)} still needed`}</div>}
                      {exporting && policy && policy !== "share" && <small>Enabling export replaces the current stock policy.</small>}
                    </td>
                    <td className="p-2">
                      <Label className="inline-flex cursor-pointer items-center gap-2">
                        <Checkbox checked={exporting ? shared : usePoolFor(data,island,g)}
                          aria-label={exporting ? `Export surplus ${g} from ${island}` : `Allow deliveries of ${g} to ${island}`}
                          onCheckedChange={on => change(g,exporting ? "keepLocal" : "noPool",on === true)} />
                        {port===island ? (exporting ? "Supply other islands" : "Accept incoming surplus") :
                          exporting ? `Allow exports to ${port}` : `Allow deliveries from ${port}`}
                      </Label>
                    </td>
                  </tr>;
                })}
                {!matches.length && <tr><td colSpan={2} className="p-3">{choices.length ? "No goods match this filter." :
                  `${island} has no local surplus or uncovered shortages for these goods.`}</td></tr>}
              </tbody>
            </table>
          </div>
          <p>Rates reflect current staffing. Construction plans assume full staffing and include inputs for proposed buildings.</p>
          <h3>Shipments without a ship</h3>
          <CentralDistribution key={hub} ledgers={ledgers} suggestions={suggestions} manual={false} />
        </>}
      </details>}
    </>}
  </section>;
}

function DistributionHome({working,select,routes,hub}:{
  working:string; select:(target:Target)=>void; routes:number; hub?:string|null;
}) {
  const {menus,islands}=usePlannerMenus(working);
  return <div className="card p-4">
    <p>{hub ? "Default hub · "+hub : "No default hub"} · {islands.length} islands · {routes} route legs</p>
    {menus.distribution.map(group=><section key={group.label ?? "shipments"}>
      <h3>{group.label ?? "Shipments"}</h3>
      <div className="flex flex-wrap gap-2">
        {group.items.map(({name,target})=>typeof target!=="string" && target.anchor &&
          <Button key={name} variant="outline" onClick={()=>select(target)}>{name}</Button>)}
      </div>
    </section>)}
  </div>;
}
