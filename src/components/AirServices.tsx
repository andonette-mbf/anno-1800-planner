import { useState } from "react";
import { airshipType, facilities, mailFlight, hangarStages, hangarUnlocked } from "@/lib/airServices";
import { depositCounts, FERT_SOCKET } from "@/lib/fertility";
import { commutes, running } from "@/lib/islandSetup";
import { useCompanion } from "@/lib/store";
import { poolWorkforce, labourPool, localWorkforce } from "@/lib/workforce";
import { Checkbox } from "./ui/checkbox";
import { Dropdown } from "./ui/Dropdown";
import { Label } from "./ui/label";

export function AirServices({island}:{island?:string}) {
  const {data,addIslandCheck,toggleIslandCheck}=useCompanion();
  const [selected,select]=useState("");
  const islands=data.islands.filter(n=>facilities(data.islandRegions[n]).length);
  const name=island ?? (islands.includes(selected) ? selected : islands[0]);
  if (!name || !islands.includes(name)) return null;
  const region=data.islandRegions[name], nw=region==="nw";
  const items=data.islandChecks[name] ?? [];
  const has=(t:string)=>running(items,t);
  const mail=has("Post Office") || has("Post Box");
  const platform=has("Airship platform");
  const pool=poolWorkforce(data,name,"anno1800");
  const unlocked=hangarUnlocked(data);
  const plan=region!=="ar" && !has("Airship Hangar");
  const labour=pool?.have ?? labourPool(data,name,"anno1800");
  const jobs=pool?.rows ?? localWorkforce(data,name,"anno1800");
  const free=(tier:string)=>(labour[tier] ?? 0)-(jobs.find(w=>w.tier===tier)?.need ?? 0);
  // Preview only. Other islands contribute to the real totals only once
  // their commuter facilities are recorded. Never count a network twice.
  const neighbours=nw ? islands.filter(n=>n!==name && data.islandRegions[n]===region &&
    !pool?.members.includes(n)).map(n=>{
    const rows=localWorkforce(data,n,"anno1800");
    const balance=(tier:string)=>(labourPool(data,n,"anno1800")[tier] ?? 0)-
      (rows.find(w=>w.tier===tier)?.need ?? 0);
    return {name:n,available:balance("jornaleros"),connected:commutes(data.islandChecks[n] ?? [])};
  }).filter(n=>n.available>0).sort((a,b)=>b.available-a.available) : [];
  const fleet=data.ships.filter(s=>airshipType(s.type) && !["Destroyed","Decommissioned"].includes(s.doing ?? ""));
  const flights=fleet.filter(s=>s.doing==="Trade route" && (s.from===name || s.to===name));
  const placed=data.islandItems?.[name];
  const helium=depositCounts(placed).Helium;
  return <details className="my-3 rounded-md border border-(--line) p-3">
    <summary className="cursor-pointer font-semibold">Mail, airships &amp; commuting{island ? " · "+name : ""}</summary>
    {plan && <p className="mt-2">{unlocked ? "250 Obreros reached · Plan your rigid airship hangar." :
      "Empire of the Skies opens at 250 Obreros on one New World island."}</p>}
    {!island && <div className="mt-3"><Dropdown ariaLabel="Air services island" value={name}
      options={islands.map(n=>({label:n,value:n}))} onChange={select}/></div>}
    {nw && <div className="my-3 text-sm">
      <strong>Commuting needs no airship or hangar.</strong> Build a platform and commuter station on each participating New World island.
      {neighbours.length>0 && <div>Other islands with spare Jornaleros before pooling · {neighbours.map(n=>
        n.name+" "+n.available+(n.connected ? " (station recorded)" : "")).join(", ")}</div>}
    </div>}
    {plan && <details className="my-3">
      <summary className="cursor-pointer font-semibold">Hangar stages · {name}</summary>
      <p>Keep construction stock out of passive sales. Check spare workers in game before each phase.</p>
      <ol className="pl-5">{hangarStages.map(({phase,materials,workers},i)=>{
        const tier=nw ? (i===3 ? "obreros" : "jornaleros") : (i===3 ? "artisans" : "workers");
        const label=tier[0].toUpperCase()+tier.slice(1);
        return <li className="my-2" key={phase}><strong>{phase}</strong> · {materials}
          {workers>0 && <div>{workers} spare {label} needed · {free(tier)} spare in planner</div>}
        </li>;
      })}</ol>
      <small>Helium is for airships. You can lay the foundation before producing it.</small>
    </details>}
    <p className="my-2">Tick facilities already built on {name}.</p>
    <div className="flex flex-wrap gap-3">{facilities(region).map(t=>{
      const i=items.findIndex(x=>x.t.trim().toLowerCase()===t.toLowerCase());
        return <Label className="flex items-center gap-2" key={t}>
        <Checkbox aria-label={t+" on "+name} checked={!!items[i]?.done}
          onCheckedChange={v=>i<0 ? addIslandCheck(name,t) : toggleIslandCheck(name,i,v===true)}/>
        {t}{items[i]?.done && items[i].off ? " (paused)" : ""}
      </Label>;
    })}</div>
    <div className="mt-3 grid gap-2 text-sm">
      <div><strong>Local Mail</strong> · {mail ? "Check coverage and local use in game. Only send the surplus." :
        "Cover homes with a Post Office"+(region==="ar" ? "." : " or Post Box.")}</div>
      <div><strong>Air mail</strong> · {platform && has("Airmail Module") ? "Platform and mail module recorded." :
        "Record an Airship platform and Airmail Module at both ends."} Add Local Mail to an airship in Fleet. Old World and Cape Trelawney count as one mail region.</div>
      {region!=="ar" && <div><strong>Commuting</strong> · {pool ? "Shared with "+pool.members.filter(n=>n!==name).join(", ")+"."
        : commutes(items) ? "No second connected island in this region." : nw ? "No station recorded here." : "Each island needs a Commuter pier."}
        {pool?.rows.map(w=><span className="block" key={w.tier}>{w.lbl} · {w.have} available, {w.need} jobs</span>)}</div>}
      {!platform && (has("Airmail Module") || has("Item Transfer") || (nw && commutes(items))) &&
        <strong>Check the platform on {name}. A module is recorded without its platform.</strong>}
      {nw && <div><strong>Helium</strong> · {helium!=null ? helium+" deposits recorded." : placed?.[FERT_SOCKET]?.includes("Helium") ? "Deposit recorded." : "Check deposits in Fertilities."}
        {" "}Add Industrial Oil Press and Helium Extractor counts in the island inventory. The press uses Fish Oil and Saltpeter. The extractor uses Industrial Lubricant and Clay.</div>}
      <div><strong>Airships</strong> · {fleet.length} in Fleet{flights.length ? "" : " · No flights recorded here."}
        {flights.map(s=><div key={s.name}>{s.name} · {s.from} → {s.to} · {s.cargo?.includes("Local Mail") ? mailFlight(data,s) : s.cargo?.join(", ") || "No cargo recorded"}</div>)}</div>
    </div>
  </details>;
}
