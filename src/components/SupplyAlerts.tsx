import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { fmt, POP } from "@/lib/data";
import { startSupply } from "@/lib/supplyStart";
import { SHIP_IN } from "@/lib/autotasks";
import { repairAdvice } from "@/lib/returnVisits";
import { useCompanion } from "@/lib/store";
import type { RouteBoard } from "@/lib/routes";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import type { RouteVisit, SupplyAlert } from "@/lib/supplyAlerts";
import { NextAction, buildTitle, taskConstruction, type residentFirst } from "./NextAction";
import { shortRate } from "./trackerShared";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";

type Props = {
  alerts: SupplyAlert[];
  routes: RouteBoard;
  suggestions: TradeSuggestion[];
  reviewStock: (good:string,island?:string)=>void;
  tasks: ReturnType<typeof residentFirst>;
  ledgers: Record<string,LedgerRow[]>;
  fullLedgers: Record<string,LedgerRow[]>;
  review: (name:string, panel?:"ledger")=>void;
  reviewRoute: (leg:RouteVisit)=>void;
  complete: (index:number)=>void;
};

export function SupplyAlerts({alerts,tasks,ledgers,fullLedgers,review,reviewRoute,complete,routes,suggestions,reviewStock}: Props) {
  const {data} = useCompanion();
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
        {leg.untimed.length > 0 && <p>Time a round trip for {leg.untimed.join(", ")}. Include loading and unloading so you can tell whether the deliveries will keep up.</p>}
      </div>;
    }
    const {row,risk} = alert;
    const id = JSON.stringify(["supply",island,row.name]);
    const task = tasks.find(t=>t.island === island && t.step &&
      (t.root === row.name || t.step.root === row.name || t.step.good === row.name || t.step.forGoods?.includes(row.name)));
    const staffed = fullLedgers[island]?.find(r=>r.name === row.name);
    const work = task && taskConstruction(task.q,island);
    const build = work ? buildTitle(work.name,work.n,task?.step?.newSilos).replace(/^Build 1 /,"Build one ") : undefined;
    const start = task?.building?.startsWith(SHIP_IN) && task.step?.good===row.name
      ? startSupply(data,ledgers,island,row.name) : undefined;
    const repair = start ? {text:start.title+(start.site ? " on "+start.site.from : "")} :
      repairAdvice(data,island,row,staffed,routes,suggestions,build,risk);
    const consumers = row.consumers?.filter(c=>c.tpm > 0).map(c=>POP[c.tier]?.lbl ?? c.tier);
    return <div key={id} className="grid gap-2 border-t border-neutral-300 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <GoodIcon name={row.name} game="anno1800" size={22}/>
        <strong>{island} · {row.name} · {shortRate(row)} t/min short</strong>
        <span>{risk ? "Population at risk" : ["Basic need","Happiness","Lifestyle"][row.cat ?? -1] ?? "Resident supply"}</span>
      </div>
      <p>{repair.text}</p>
      <Disclosure>
        <DisclosureTitle className="cursor-pointer">How much do they need?</DisclosureTitle>
        <p>{consumers?.join(", ") || "Residents"} need {fmt(row.res!,3)} t/min.
          {Math.abs(row.res! - row.used) > 1e-9 && " The whole island uses "+fmt(row.used,3)+" t/min."}
          {" "}Local production and deliveries provide {fmt(row.produced,3)} t/min.</p>
      </Disclosure>
      <div className="flex flex-wrap items-center gap-2">
        {repair.leg && <Button variant="outline" onClick={()=>reviewRoute(repair.leg!)}>Review delivery</Button>}
        {repair.stock && <Button variant="outline" onClick={()=>reviewStock(row.name,repair.stock)}>Check stock on {repair.stock}</Button>}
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
    {alerts.slice(0,2).map(item)}
    {alerts.length > 2 && <Disclosure><DisclosureTitle className="cursor-pointer">More supply priorities ({alerts.length-2})</DisclosureTitle>
      {alerts.slice(2).map(item)}</Disclosure>}
  </section>;
}
