import { Label } from "./ui/label";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { compareCosts, trialCost, type Budget } from "@/lib/investment";
import { Input } from "./ui/input";

export function ProductionCost({budget:b}:{budget:Budget}) {
  if (!b.lines.length) return null;
  return <Disclosure>
    <DisclosureTitle className="cursor-pointer"><strong>New production</strong> · {b.missing.length>0 && "partial estimate · "}
      {fmt(b.credits,0)} coins to build · {fmt(b.upkeep,0)} coins/min</DisclosureTitle>
    <ul className="list-disc pl-5">
      {b.lines.map((l,i)=><li key={i}>{l.count} × {l.building} · {l.credits==null ? "build cost unknown" : fmt(l.credits,0)+" coins"}
        {" · "}{l.upkeep==null ? "upkeep unknown" : fmt(l.upkeep,0)+" coins/min"}</li>)}
    </ul>
    <p>Base costs exclude housing, services, ships, purchases and item bonuses.</p>
  </Disclosure>;
}

export function MoneyInput({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void}) {
  return <Label className="flex flex-wrap items-center gap-2">{label}
    <Input type="number" className="w-28!" aria-label={label} min={0} step="any" placeholder="Unknown"
      value={value} onChange={e=>onChange(e.target.value)}/>
    {value && trialCost(value)==null && <span role="alert">Enter zero or a positive amount.</span>}
  </Label>;
}

export function CostComparison({budget,price,missing,local,name,imports,spare}:{
  budget:Budget;price?:number;missing:number;local:boolean;name:string;imports:boolean;spare:number;
}) {
  const [raw,set]=useState("");
  const extra=local && !imports ? 0 : trialCost(raw);
  const result=compareCosts(budget,missing,price,extra);
  if (missing<=1e-9) {
    const saving=price==null || extra==null ? undefined : price*spare-extra;
    return <div className="grid gap-2">
      {price!=null && <p>Using spare output avoids {fmt(price*spare)} coins/min in purchases before delivery costs.</p>}
      <MoneyInput label={"Extra shipping from "+name+" (coins/min)"} value={raw} onChange={set}/>
      {saving!=null && <p>{Math.abs(saving)<1e-9 ? "Delivery and buying cost the same." :
        saving>0 ? "Shipping saves "+fmt(saving)+" coins/min." : "Buying saves "+fmt(-saving)+" coins/min."}</p>}
    </div>;
  }
  return <div className="grid gap-2 rounded-md bg-muted p-3">
    <ProductionCost budget={budget}/>
    {spare>0 && price!=null && <p>After using spare output, buying the rest costs {fmt(missing*price)} coins/min.</p>}
    {budget.missing.length>0 ? <p>Check the missing costs before comparing prices.</p> : <>
      {(!local || imports) && <>
        <MoneyInput label={"Extra costs for "+name+" (coins/min)"} value={raw} onChange={set}/>
        <p>{spare>0 ? "Count only the extra cost of supplying the rest. " : "Include extra shipping and imported inputs. "}
          Enter 0 if existing supplies and ships cover them.</p>
      </>}
      {result && <div>
        <p>With all jobs filled, production costs {fmt(result.running)} coins/min.
          Buying {spare>0 ? "the rest" : "this amount"} costs less below {fmt(result.threshold,2)} coins/t.</p>
        {result.saving!=null && <p>{Math.abs(result.saving)<1e-9 ? "Running costs are equal." :
          result.saving<0 ? "Buying costs "+fmt(-result.saving)+" coins/min less." :
          "Producing saves "+fmt(result.saving)+" coins/min."}
          {result.minutes!=null && result.minutes>0 && " You’d recover the construction coins in about "+fmt(result.minutes,1)+" minutes."}</p>}
      </div>}
    </>}
  </div>;
}
