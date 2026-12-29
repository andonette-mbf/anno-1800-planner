"use client";

import { useState } from "react";
import { fmt } from "@/lib/data";
import { centralHub, distributes, exportSpare, optionalGoods, residentGoods, usePoolFor } from "@/lib/distribution";
import { pooledConstruction } from "@/lib/productionPlan";
import { shareableRate } from "@/lib/surplus";
import { useCompanion } from "@/lib/store";
import { CentralDistribution, DistributionSwitch } from "./CentralDistribution";
import { GoodIcon } from "./GoodIcon";
import type { Ledgers, TradeIdea } from "./trackerShared";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Segmented } from "./ui/Segmented";

const goods = [...residentGoods, ...optionalGoods].sort((a,b) => a.localeCompare(b));
const rate = (value: number) => value > 0 && value < 0.001 ? "<0.001" : fmt(value,3);
type Filter = "all" | "spare" | "short" | "custom";

export function DistributionView({ ledgers, full, suggestions, working }: {
  ledgers: Ledgers; full: Ledgers; suggestions: TradeIdea[]; working: string;
}) {
  const { data, setIslandSetup } = useCompanion();
  const hub = centralHub(data);
  const [choice, select] = useState(working);
  const [query, search] = useState("");
  const [filter, show] = useState<Filter>("all");
  const island = data.islands.includes(choice) ? choice : data.islands.find(n => n !== hub) ?? data.islands[0];
  const setup = data.islandSetups[island];
  const planned = pooledConstruction(data,"anno1800")?.get(island);
  const rows = new Map((ledgers[island] ?? []).map(r => [r.name,r]));
  const staffed = new Map((full[island] ?? []).map(r => [r.name,r]));
  const matches = goods.filter(g => {
    if (!g.toLowerCase().includes(query.trim().toLowerCase())) return false;
    const net = rows.get(g)?.net ?? 0;
    if (filter === "spare") return net > 1e-9;
    if (filter === "short") return net < -1e-9 || planned?.has(g);
    if (filter === "custom") return setup?.keepLocal?.includes(g) || setup?.noPool?.includes(g) || setup?.stocks?.[g]?.policy;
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
  return <section className="overview">
    <h2>Island goods</h2>
    <div className="card p-4">
      <DistributionSwitch />
      {data.islands.length < 2 ? <p>Add at least two islands to plan transfers.</p> : !hub ?
        <p>Choose a hub to compare island surpluses before planning new buildings. With Central dist off, construction advice uses local supply and recorded deliveries.</p> :
        <>
          <div className="my-3 flex flex-wrap items-center gap-2">
            <Dropdown ariaLabel="Island goods" value={island} onChange={select}
              options={data.islands.map(value => ({value,label:value}))} />
            <Input type="search" aria-label="Search island goods" placeholder="Find a good…" className="min-w-32 flex-1"
              value={query} onChange={e => search(e.target.value)} />
            <Segmented value={filter} onPick={show} aria-label="Filter island goods" options={[
              {value:"all",label:"All"},{value:"spare",label:"Spare"},{value:"short",label:"Short"},{value:"custom",label:"Custom"}
            ]} />
          </div>
          <p>{island === hub ? "This hub collects spare goods and supplies other islands." :
            `Export spare goods to ${hub}. Use pooled supply to cover shortages here before building more.`}
            {" "}Changes update suggestions and tasks. Recorded routes stay in place.</p>
          <div className="my-3 max-h-[55vh] overflow-auto rounded-md border border-border">
            <table className="w-full text-left text-sm tabular-nums [&_th]:static! [&_td]:whitespace-normal! [&_th]:text-center! [&_td]:text-center! [&_td:first-child]:text-left! [&_th:first-child]:text-left!" aria-label={island+" goods"}>
              <thead className="sticky top-0 z-10 bg-background">
                <tr><th className="p-2">Good · {matches.length}</th>
                  <th className="p-2 text-center">Export<br/>surplus</th>
                  <th className="p-2 text-center">Use pooled<br/>supply</th>
                </tr>
              </thead>
              <tbody>
                {matches.map(g => {
                  const row = rows.get(g);
                  const net = row?.net ?? 0;
                  const available = row ? shareableRate(data,island,row) : 0;
                  const pooled = planned?.get(g) ?? 0;
                  const gap = Math.max(0,-(staffed.get(g)?.net ?? 0) - pooled);
                  const enabled = distributes(data,hub,g);
                  const shared = exportSpare(data,island,g);
                  const policy = setup?.stocks?.[g]?.policy;
                  return <tr key={g} className="border-t border-border">
                    <td className="p-2">
                      <div className="flex items-center gap-2"><GoodIcon name={g} game="anno1800" size={22} /><b>{g}</b></div>
                      <div className="text-xs text-muted-foreground">
                        {net > 1e-9 ? `+${rate(net)} spare` : net < -1e-9 ? `${rate(-net)} short` : row ? "Balanced" : "No current demand or supply"}
                        {Math.abs(net) > 1e-9 && " t/min"}
                        {row?.traded && " · Bought in"}
                        {shared && net > 1e-9 && available < net-1e-9 && ` · ${rate(available)} available after stock rules`}
                        {!!row?.exp?.length && " · Ships to "+row.exp.map(x=>x.to).join(", ")}
                        {!!row?.imp?.length && " · From "+row.imp.map(x=>x.from).join(", ")}
                      </div>
                      {pooled > 0 && <div className="text-xs font-medium">Plan to ship {rate(pooled)} t/min{gap > 1e-9 && ` · ${rate(gap)} still needed`}</div>}
                      {!enabled && <small>Outside the selected hub goods</small>}
                      {enabled && policy && policy !== "share" && <small>Enabling export replaces the current stock policy.</small>}
                    </td>
                    <td className="text-center"><Checkbox checked={shared} disabled={!enabled}
                      aria-label={`Export surplus ${g} from ${island}`} onCheckedChange={on => change(g,"keepLocal",on === true)} /></td>
                    <td className="text-center"><Checkbox checked={usePoolFor(data,island,g)} disabled={!enabled}
                      aria-label={`Use pooled ${g} on ${island}`} onCheckedChange={on => change(g,"noPool",on === true)} /></td>
                  </tr>;
                })}
                {!matches.length && <tr><td colSpan={3} className="p-3">No goods match this filter.</td></tr>}
              </tbody>
            </table>
          </div>
          <p>Rates reflect current staffing. Construction plans assume full staffing and include inputs for proposed buildings. A planned shipment counts as delivered only after you link it.</p>
        </>}
    </div>
    {hub && <CentralDistribution key={hub} ledgers={ledgers} suggestions={suggestions} />}
  </section>;
}
