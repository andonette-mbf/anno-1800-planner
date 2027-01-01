import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { useState } from "react";
import { hubGroups, distributes } from "@/lib/distribution";
import { useCompanion } from "@/lib/store";
import { Dropdown } from "./ui/Dropdown";
import { GoodIcon } from "./GoodIcon";

export function HubAssignments({hub}:{hub:string}) {
  const { data, setIslandSetup } = useCompanion();
  const [expanded,show] = useState<Record<string,boolean>>({});
  const rule = data.islandSetups[hub].distribution!;
  const hubs = rule.hubs ?? {};
  const assigned = (key:string) => data.islands.includes(hubs[key]) ? hubs[key] : "";
  const islands = data.islands.map(value=>({value,label:value}));
  function picker(key:string,label:string,fallback:string) {
    const value = assigned(key);
    return <Dropdown className="max-w-full w-auto!" ariaLabel={"Hub for "+label} value={value}
      options={[{value:"",label:"Inherit · "+fallback},...islands]}
      onChange={port=>{
        const next = {...hubs};
        if (port) next[key]=port;
        else delete next[key];
        setIslandSetup(hub,{distribution:{...rule,hubs:next}});
      }}/>;
  }
  return <div className="mt-3 text-sm">
    <p>Group goods by where they’re made. Open a region to split agriculture, luxuries and other goods.
      Agriculture includes farms, plantations and orchards. Luxury goods follow the planner’s resident wants.
      A good’s own setting takes priority over its type, then its region. Existing ships and links stay in place.</p>
    {rule.selective && <p>Only selected goods participate. Turn on All surplus below to include every good.</p>}
    {hubGroups.map(({region,label,types})=>{
      const inherited = assigned(region) || hub;
      const overrides = types.reduce((n,t)=>n+Number(!!hubs[t.key])+t.goods.filter(g=>hubs[g]).length,0);
      return <div key={region} className="border-t border-border py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{label}</strong>{picker(region,label,hub)}
        </div>
        <Disclosure>
          <DisclosureTitle className="cursor-pointer py-1">Split by goods type{overrides>0 && " · "+overrides+(overrides===1 ? " override" : " overrides")}</DisclosureTitle>
          {types.map(({key,title,goods})=><div className="ml-3 my-2 border-l border-border pl-3" key={key}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b>{title}</b>{picker(key,label+" · "+title,inherited)}
            </div>
            <Disclosure onToggle={e=>{
              if (e.currentTarget!==e.target) return;
              const open=e.currentTarget.open;
              show(prev=>({...prev,[key]:open}));
            }}>
              <DisclosureTitle className="cursor-pointer py-1">{goods.length} goods · choose exceptions</DisclosureTitle>
              {expanded[key] && goods.map(g=><div className="flex flex-wrap items-center justify-between gap-2 py-1" key={g}>
                <span><GoodIcon game="anno1800" name={g} size={20}/> {g}</span>
                {distributes(data,hub,g) ? picker(g,g,assigned(key) || inherited) : <small>Outside selected goods</small>}
              </div>)}
            </Disclosure>
          </div>)}
        </Disclosure>
      </div>;
    })}
  </div>;
}
