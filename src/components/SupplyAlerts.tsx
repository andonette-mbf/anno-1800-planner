import { useState } from "react";
import { fmt, POP } from "@/lib/data";
import type { LedgerRow } from "@/lib/ledger";
import type { RouteVisit, SupplyAlert } from "@/lib/supplyAlerts";
import { NextAction, type residentFirst } from "./NextAction";
import { shortRate } from "./trackerShared";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";

type Props = {
  alerts: SupplyAlert[];
  tasks: ReturnType<typeof residentFirst>;
  ledgers: Record<string,LedgerRow[]>;
  fullLedgers: Record<string,LedgerRow[]>;
  review: (name:string, panel?:"ledger")=>void;
  reviewRoute: (leg:RouteVisit)=>void;
  complete: (index:number)=>void;
};

export function SupplyAlerts({alerts,tasks,ledgers,fullLedgers,review,reviewRoute,complete}: Props) {
  const [opened,setOpened] = useState("");
  if (!alerts.length) return null;
  function item(alert: SupplyAlert) {
    const {island} = alert;
    if (alert.kind === "route") {
      const {leg,reasons} = alert;
      return <div key={JSON.stringify(["route",leg.from,leg.to])} className="grid gap-2 border-t border-neutral-300 py-3">
        <div className="overviewHeading">
          <strong>{leg.from} → {leg.to} · Cargo capacity</strong>
          <Button variant="outline" onClick={()=>reviewRoute(leg)}>Review route</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {leg.ships.map(({idx,name})=><Button variant="outline" key={idx}
            onClick={()=>reviewRoute({from:leg.from,to:leg.to,ship:{idx,name}})}>Open {name}</Button>)}
        </div>
        {reasons.map((r,i)=><p key={i}>{r}</p>)}
        {leg.untimed.length > 0 && <p>Time a full lap for {leg.untimed.join(", ")} to check throughput.</p>}
      </div>;
    }
    const {row,risk} = alert;
    const id = JSON.stringify(["supply",island,row.name]);
    const task = tasks.find(t=>t.island === island && t.step &&
      (t.root === row.name || t.step.root === row.name || t.step.good === row.name || t.step.forGoods?.includes(row.name)));
    const staffed = fullLedgers[island]?.find(r=>r.name === row.name);
    const consumers = row.consumers?.filter(c=>c.tpm > 0).map(c=>POP[c.tier]?.lbl ?? c.tier);
    return <div key={id} className="grid gap-2 border-t border-neutral-300 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <GoodIcon name={row.name} game="anno1800" size={22}/>
        <strong>{island} · {row.name} · {shortRate(row)} t/min short</strong>
        <span>{risk ? "Population at risk" : ["Basic need","Happiness","Lifestyle"][row.cat ?? -1] ?? "Resident supply"}</span>
      </div>
      <p>{consumers?.join(", ") || "Residents"} need {fmt(row.res!,3)} t/min.
        {" "}Total use {fmt(row.used,3)} · Supply after trade {fmt(row.produced,3)} t/min.</p>
      {staffed && staffed.net > row.net + 1e-9 &&
        <p>Check staffing first. At full staffing {staffed.net >= -1e-9 ? "this gap closes" :
          shortRate(staffed) + " t/min would still be missing"}.</p>}
      {!!(row.exp?.length || row.dockOut) && <p>Review exports before adding production.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {task && <Button variant="outline" aria-expanded={opened === id}
          onClick={()=>setOpened(opened === id ? "" : id)}>{opened === id ? "Hide task" : "Review task"}</Button>}
        <Button variant="outline" onClick={()=>review(island,"ledger")}>Review production on {island}</Button>
      </div>
      {task && opened === id && <div className="rounded-md bg-muted px-3 pb-3">
        <NextAction key={task.q.id ?? task.q.t} queue={[task]} ledgers={ledgers} complete={complete}
          review={review} note={q=>q.note || ""}/>
      </div>}
    </div>;
  }
  return <section aria-label="Supply priorities" className="w-full min-w-0 text-sm">
    <h4>Supply priorities · {alerts.length}</h4>
    <p>Population risks come first, then basic needs, happiness and lifestyle.
      Within each group, check current gaps before route capacity.</p>
    {alerts.slice(0,2).map(item)}
    {alerts.length > 2 && <details><summary className="cursor-pointer">More supply priorities ({alerts.length-2})</summary>
      {alerts.slice(2).map(item)}</details>}
  </section>;
}
