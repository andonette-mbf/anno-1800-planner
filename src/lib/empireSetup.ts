import { centralHub, configuredHub } from "./distribution";
import { planningRegion } from "./empire";
import { regionFertility } from "./fertility";
import { responsibilities, type Responsibility } from "./islandSetup";
import { resourcePlan } from "./resourcePlan";
import type { CompanionData } from "./store";

export type Site = {
  name:string; region:string; roles:Responsibility[]; seek:string[];
  main:boolean; capital:boolean; hub:boolean;
};
export type Location = Site & { key:string; settled:boolean };
export const siteResources = (region:string) => {
  const pack=regionFertility("anno1800",region);
  return pack ? [...pack.fert,...pack.deposits] : [];
};

export function parseSites(raw:unknown):Site[] | undefined {
  if (!Array.isArray(raw)) return;
  const sites:Site[]=[];
  for (const s of raw) {
    if (!s || typeof s.name!=="string" || !s.name.trim() || typeof s.region!=="string" || !planningRegion(s.region)) continue;
    const roles=(Object.keys(responsibilities) as Responsibility[]).filter(r=>Array.isArray(s.roles) && s.roles.includes(r));
    const seek=siteResources(s.region).filter(r=>Array.isArray(s.seek) && s.seek.includes(r));
    const capital=s.capital===true && !sites.some(x=>x.capital && planningRegion(x.region)===planningRegion(s.region));
    sites.push({name:s.name.trim(),region:s.region,roles,seek,capital,
      main:s.main===true && !sites.some(x=>x.main),hub:s.hub===true && !sites.some(x=>x.hub)});
  }
  return sites.length ? sites : undefined;
}

export function empireLocations(d:CompanionData):Location[] {
  const future=d.plannedSites ?? [];
  const hub=centralHub(d);
  return [...d.islands.map(name=>{
    const setup=d.islandSetups[name];
    const region=d.islandRegions[name] || "";
    const group=planningRegion(region);
    return {name,region,settled:true,key:"island:"+name,seek:[],roles:setup?.responsibilities ?? [],
      main:!!setup?.mainCapital,capital:!!group && setup?.capitalFor===group && !future.some(s=>s.capital && planningRegion(s.region)===group),
      hub:hub===name && !future.some(s=>s.hub)};
  }),...future.map((s,i)=>({...s,key:"site:"+i,settled:false}))];
}

export function assignLocation(list:Location[],key:string,field:"main"|"capital"|"hub",group="") {
  return list.map(s=>field==="capital" && planningRegion(s.region)!==group ? s : {...s,[field]:s.key===key});
}

// A future port is a successor only. Keep working capitals and distribution
// until the player chooses a real island and confirms the switch.
export function applyEmpire(d:CompanionData, list:Location[]):CompanionData {
  const plannedSites=parseSites(list.filter(s=>!s.settled));
  const islandSetups={...d.islandSetups};
  const selected=list.find(s=>s.hub && s.settled);
  const oldHub=configuredHub(d);
  const policy=oldHub ? islandSetups[oldHub]?.distribution : undefined;
  for (const s of list) {
    if (!s.settled) continue;
    if (!d.islands.includes(s.name) || (d.islandRegions[s.name] || "")!==s.region) return d;
    const old=d.islandSetups[s.name];
    const group=planningRegion(s.region);
    const pending=plannedSites?.some(p=>p.capital && planningRegion(p.region)===group);
    const setup={...old};
    if (s.main) setup.mainCapital=true;
    else delete setup.mainCapital;
    if (!pending && group) {
      if (s.capital) setup.capitalFor=group;
      else delete setup.capitalFor;
    }
    if (s.roles.length) setup.responsibilities=s.roles;
    else delete setup.responsibilities;
    if (selected && selected.name!==centralHub(d)) {
      if (s===selected) setup.distribution={extras:[],...policy,enabled:true};
      else delete setup.distribution;
    }
    if (JSON.stringify(setup)!==JSON.stringify(old ?? {})) islandSetups[s.name]=setup;
  }
  return {...d,islandSetups,plannedSites};
}

export function scouting(d:CompanionData, list:Location[]) {
  const {crops,deposits}=resourcePlan(d,d.resourceTargets ?? {});
  const candidates=list.filter(s=>!s.settled).map(site=>{
    const group=planningRegion(site.region);
    const pack=regionFertility("anno1800",site.region)!;
    const family=crops.find(c=>c.group===group);
    const unchecked=new Set<string>();
    const picks:string[]=[];
    const wants=(r:Responsibility)=>site.roles.includes(r);
    const growing=site.main || site.capital || wants("residential") || wants("workforce");
    const farms=growing || wants("agriculture") || wants("production");
    const industry=wants("industry") || wants("construction") || wants("production") || site.hub;
    const suggested=[...site.seek,...(industry ? pack.deposits : []),...(farms ? pack.fert : [])];
    for (const good of new Set(suggested)) {
      const deposit=deposits.find(x=>x.name===good);
      if (deposit) {
        if (!deposit.gap) continue;
        for (const l of deposit.unknown) unchecked.add(l.island);
        picks.push(good);
      } else if (family?.missing.includes(good)) {
        for (const n of family.islands) if (!d.islandItems[n]?.fert?.length) unchecked.add(n);
        picks.push(good);
      }
    }
    const first=!d.islands.length && site.region==="ow";
    const reason=site.main ? "Build up your main capital." :
      site.hub ? "Reserve a harbour for your central hub." : site.capital ? "Establish a regional capital." :
      site.roles.includes("agriculture") ? "Secure farmland for your supply chains." :
      industry ? "Make room for new production." : "Support your other islands.";
    return {site,reason,picks,unchecked:[...unchecked],group,first};
  });
  // Give the first Old World foothold precedence, then the player's
  // designated centres. Prefer a site that meets more unmet goals in a tie.
  const covered=new Set<string>();
  const result:(typeof candidates[number] & {gaps:string[]})[]=[];
  while (candidates.length) {
    const rank=(c:typeof candidates[number])=>!result.length && c.first ? 4 :
      c.site.main ? 3 : c.site.hub ? 2 : c.site.capital ? 1 : 0;
    const unfilled=(c:typeof candidates[number])=>c.picks.filter(g=>!covered.has(c.group+"|"+g));
    const goals=(c:typeof candidates[number])=>unfilled(c).filter(g=>c.site.seek.includes(g)).length;
    candidates.sort((a,b)=>rank(b)-rank(a) || goals(b)-goals(a) || unfilled(b).length-unfilled(a).length);
    const next=candidates.shift()!;
    const picks=unfilled(next).slice(0,3);
    for (const g of picks) covered.add(next.group+"|"+g);
    const reason=!result.length && next.first ? "Establish your Old World base first." : next.reason;
    const gaps=picks.flatMap(g=>{
      const dep=deposits.find(x=>x.name===g);
      return dep ? [g+" · "+dep.owned+" of "+dep.target+" recorded"] : [];
    });
    result.push({...next,reason,picks,gaps});
  }
  return result;
}
