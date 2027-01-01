import { Label } from "./ui/label";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { productionBudget, trialCost } from "@/lib/investment";
import { CostComparison, MoneyInput } from "./ProductionCost";
import { fmt, POP } from "@/lib/data";
import { GAME_CONTENT } from "@/lib/games";
import { islandPaused } from "@/lib/islandSetup";
import type { LedgerRow } from "@/lib/ledger";
import { cargoSlots, lapMinutes } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import { compareSupply, supplyNeeds } from "@/lib/supplyComparison";
import { Button } from "./ui/button";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { GoodIcon } from "./GoodIcon";

type Ledgers = Record<string,LedgerRow[]>;
const rate = (n:number) => n > 0 && n < 0.0005 ? "<0.001 t/min" : fmt(n,3)+" t/min";
const silos = (n:number) => n === 1 ? "1 silo" : n+" silos";
const key = (n:{island:string;good:string})=>JSON.stringify([n.island,n.good]);

export function SupplyComparison({ledgers,full,review}:{
  ledgers:Ledgers; full:Ledgers;
  review:(name:string,panel?:"ledger"|"resources")=>void;
}) {
  const {data} = useCompanion();
  const [choice,select] = useState("");
  const [open,toggle] = useState(false);
  const [prices,setPrices] = useState<Record<string,string>>({});
  const needs = supplyNeeds(data,ledgers);
  const need = needs.find(n=>key(n)===choice) ?? needs[0];
  if (!need) return null;
  const options = open ? compareSupply(data,ledgers,full,need) : [];
  const {good,island} = need;
  const raw = prices[key(need)] ?? "";
  const price = trialCost(raw);
  return <Disclosure className="w-full min-w-0 border-t border-neutral-300 py-2 text-sm"
    onToggle={e=>{if(e.target===e.currentTarget) toggle(e.currentTarget.open);}}>
    <DisclosureTitle className="cursor-pointer"><strong>Compare supply options</strong> · {good} for {island}</DisclosureTitle>
    {open && <div className="grid gap-3 pt-3 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <GoodIcon game="anno1800" name={good} size={24}/>
        <Dropdown ariaLabel="Compare supplies for" value={key(need)} onChange={select}
          options={needs.map(n=>({value:key(n),label:n.good+" for "+n.island+(n.bought ? " · Buying" : "")}))}/>
      </div>
      <p>{island} needs another <strong>{rate(need.rate)}</strong> of {good}.
        {need.bought && " You’re buying it now. Keep buying until you’ve seen a full delivery arrive."}
        {islandPaused(data.islandSetups[island]) && " Tasks here are paused."}</p>
      <div className="rounded-md bg-muted p-3">
        <strong>{need.bought ? "Keep buying" : "Buy from a trader"}</strong>
        <p>{good==="Rum" && data.islandRegions[island]==="ow" ? "Check Madame Kahina’s stock." :
          "Check that a trader has enough to sell."}</p>
        <MoneyInput label="Delivered price (coins/t)" value={raw}
          onChange={v=>setPrices(prev=>({...prev,[key(need)]:v}))}/>
        {price!=null && <p>Buying the full amount costs {fmt(price*need.rate)} coins/min.</p>}
        <Trip key={key(need)} name="Trader" demand={need.rate}/>
      </div>
      {options.map(o=><section key={JSON.stringify([key(need),o.name])} className="grid min-w-0 gap-2 border-t border-neutral-300 pt-3">
        <div className="overviewHeading">
          <strong>{o.local ? "Make it on " : "Ship from "}{o.name}</strong>
          <Button variant="outline" onClick={()=>review(o.name,"ledger")}>Review {o.name}</Button>
        </div>
        {!o.local && !o.blocked && !o.unknown && <p>
          {o.spare > 0 ? o.name+" has "+rate(o.spare)+" spare. " : "There’s no spare output yet. "}
          {o.missing > 1e-9 ? (need.bought && o.spare > 0 ? "You’d still need to buy " : "You’d still need ")+rate(o.missing)+"." : "That covers the full amount."}
        </p>}
        {o.steps.length > 0 && <div>
          <b>What to add with all jobs filled</b>
          <ul className="list-disc pl-5">
            {o.steps.map((s,i)=><li key={i}>{s.building ?
              s.silo ? "Add "+silos(s.count)+" to "+s.building :
              s.count+" × "+s.building+(s.newSilos ? " with "+silos(s.newSilos) : "") :
              "Bring in "+rate(s.importTpm)+" of "+s.good}</li>)}
          </ul>
        </div>}
        {!o.blocked && !o.unknown && !o.held.low && <CostComparison
          budget={productionBudget(data.islandRegions[o.name],o.steps)}
          price={price} name={o.name} missing={o.missing} spare={Math.min(o.spare,need.rate)}
          local={o.local} imports={o.steps.some(s=>s.importTpm>0)}/>}
        {o.jobs.map(w=><p key={w.tier}>{w.count} additional jobs for {POP[w.tier]?.lbl ?? w.tier}.
          {w.short ? " You’d be "+w.short+" workers short." : " You have "+w.available+" available."}</p>)}
        {o.shared && !!o.jobs.length && <p>Workforce shared by {o.shared.join(", ")}.</p>}
        {o.warnings.map((w,i)=><p key={i}>{w}</p>)}
        {o.missingCrops.length > 0 && <Button variant="outline" onClick={()=>review(o.name,"resources")}>Check fertilities</Button>}
        {!o.local && !o.blocked && <>
          <Trip name={o.name} demand={need.rate} spare={o.unknown ? undefined : o.spare} available={o.held.available}/>
          <p>{o.held.available == null ? "Check stock, reserves and sales before loading." :
            "Keep "+o.held.keep+" t at "+o.name+". The last count left "+o.held.available+" t to load."}</p>
        </>}
      </section>)}
      {options.length===1 && <p>No other active island can supply this good under your current sharing rules.</p>}
      <p>Each option is a separate estimate. Changing the trip times here leaves your routes and tasks alone.</p>
    </div>}
  </Disclosure>;
}

function Trip({name,demand,spare,available}:{name:string;demand:number;spare?:number;available?:number}) {
  const [raw,set] = useState("");
  const minutes = lapMinutes(raw);
  const load = minutes ? Math.max(1, Math.ceil(minutes*demand-1e-9)) : 0;
  const slots = minutes ? Math.max(1,cargoSlots(demand,minutes,GAME_CONTENT.anno1800.slotTons!)) : 0;
  const replenished = minutes && spare != null ? Math.floor(spare*minutes+1e-9) : undefined;
  return <div className="flex flex-wrap items-center gap-2">
    <Label>Round trip <Input className="w-24!" aria-label={name+" round trip"} placeholder="min or m:ss"
      value={raw} onChange={e=>set(e.target.value)}/></Label>
    {minutes && Number.isSafeInteger(load) ? <span>Allow {load} t per trip in {slots === 1 ? "one cargo slot" : slots+" cargo slots"}.
      {spare != null && spare < demand && replenished != null &&
        " Spare output would replenish "+fmt(spare*minutes,2)+" t. Allow another "+(load-replenished)+" t from elsewhere for a full load."}
      {available != null && available < load && " The last stock count wouldn’t cover a full load."}</span> :
      raw && <span>Enter a positive time including stops.</span>}
  </div>;
}
