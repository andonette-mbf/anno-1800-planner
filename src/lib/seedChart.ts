import type { IslandSetup } from "./islandSetup";
import type { CompanionData, ShipItem } from "./store";
import { salePorts } from "./traderStops";

// Stable site keys for the player's Old World chart. Coordinates only locate
// the buttons on the chart. They cannot supply a sailing time or a save area ID.
export const sites = {
  M8R:[976,140], archie:[864,338], M7:[1176,342], S10:[784,458], L5R:[1342,552],
  L1:[548,620], L12R:[955,602], S6:[306,721], M4:[1575,782], L13:[744,854],
  L7R:[1202,856], kahina:[1725,867], M6:[376,982], S2:[1385,972], S7:[1604,970],
  L6:[954,1074], L14:[564,1139], CIR:[1246,1283], M1:[778,1302], M9R:[1027,1362],
  eli:[868,1516], S5:[997,1540],
};
export const traders = salePorts.filter(p=>p.region==="ow");
export const trader = (id:string)=>traders.find(p=>p.id===id);
export const siteKey = (v:unknown):v is keyof typeof sites =>
  typeof v==="string" && Object.prototype.hasOwnProperty.call(sites,v);
export type ChartLap = { via?:string[]; to:string; type:string; minutes?:number };
export type ChartSite = { site:string; laps:ChartLap[] };
// Rotate a closed circuit to the same first port without reversing it.
// Two ports are symmetric. On longer runs sailing order matters.
export function circuitKey(stops:string[]) {
  const first=stops.reduce((best,s,i)=>s<stops[best]?i:best,0);
  return [...stops.slice(first),...stops.slice(0,first)].join("/");
}
export const lapStops=(site:string,l:ChartLap)=>[site,...(l.via ?? []),l.to];

export function parseChart(chart?:ChartSite):ChartSite|undefined {
  if (!chart || !siteKey(chart.site) || trader(chart.site)) return;
  const site=chart.site;
  const laps = (Array.isArray(chart.laps) ? chart.laps : []).flatMap(l =>
    siteKey(l?.to) && (l.via===undefined || (Array.isArray(l.via) && l.via.every(siteKey))) &&
    new Set(lapStops(site,l)).size===(l.via?.length ?? 0)+2 && typeof l.type==="string" && l.type.trim() &&
    (l.minutes===undefined || (Number.isFinite(l.minutes) && l.minutes>=1/60 && l.minutes<=1440))
      ? [{to:l.to,type:l.type.trim(),minutes:l.minutes,...(l.via?.length && {via:l.via})}] : []);
  return {site:chart.site,laps};
}
const norm = (v:string)=>v.trim().toLowerCase();
const portNames:Record<string,string>={archie:"High Clarence Hall",eli:"Wormways Prison",kahina:"Emporium Exotique"};
export function chartTimes(setups:Record<string,IslandSetup> = {}) {
  const ids=new Map<string,string>(), times=new Map<string,Map<string,number>>();
  for (const p of traders) for(const n of [p.name,portNames[p.id]]) ids.set(norm(n),p.id);
  for (const [name,{chart}] of Object.entries(setups)) {
    if (!chart) continue;
    ids.set(norm(name),chart.site);
    for (const l of chart.laps) {
      if (l.minutes===undefined) continue;
      const key=circuitKey(lapStops(chart.site,l));
      if (!times.has(key)) times.set(key,new Map());
      times.get(key)!.set(norm(l.type),l.minutes);
    }
  }
  return (from:string,to:string,via:string[]=[],sale?:string)=>{
    const stops=[from,...via,to,...(sale?[sale]:[])].map(n=>ids.get(norm(n)));
    if (stops.every((id):id is string=>!!id)) return times.get(circuitKey(stops));
  };
}

// Names are foreign keys in older tracker fields. Keep permanent IDs (and
// therefore goods plans and task keys) intact during a rename.
export function renameMappedIsland(d:CompanionData, old:string, name:string):CompanionData {
  if (!name || name in Object.prototype || !d.islands.includes(old) || old===name ||
      d.islands.some(n=>n!==old && norm(n)===norm(name))) return d;
  const replace=(s:string)=>norm(s)===norm(old)?name:s;
  const keys=<T,>(o:Record<string,T>)=>Object.fromEntries(Object.entries(o).map(([k,v])=>[replace(k),v]));
  const values=(o:Record<string,string>)=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,replace(v)]));
  const ship=(s:ShipItem)=>({...s,...(s.collection?.pickups && {collection:{...s.collection,
    pickups:s.collection.pickups.map(p=>({...p,from:replace(p.from)}))}}),from:s.from && replace(s.from),to:s.to && replace(s.to),
    at:s.at && replace(s.at),via:s.via?.map(replace)});
  const setups=keys(d.islandSetups);
  for(const [n,s] of Object.entries(setups)) setups[n]={...s,
    buildOn:s.buildOn && values(s.buildOn),
    distribution:s.distribution && {...s.distribution,hubs:s.distribution.hubs && values(s.distribution.hubs)},
    traderStops:s.traderStops?.map(t=>({...t,to:replace(t.to),via:t.via?.map(replace)}))};
  const title=(t:string)=>t.startsWith(old+":")?name+t.slice(old.length):t;
  return {...d,islands:d.islands.map(replace),islandSetups:setups,
    islandChecks:keys(d.islandChecks),islandPlans:keys(d.islandPlans),islandRegions:keys(d.islandRegions),
    islandCulture:keys(d.islandCulture),islandItems:keys(d.islandItems),islandPop:keys(d.islandPop),
    islandTrade:keys(d.islandTrade),popCfg:{...d.popCfg,supply:d.popCfg.supply && keys(d.popCfg.supply)},
    islandLinks:d.islandLinks.map(l=>({...l,from:replace(l.from),to:replace(l.to)})),
    ships:d.ships.map(ship),quests:d.quests.map(q=>({...q,t:title(q.t),wq:q.wq?.map(title),
      fleet:q.fleet && {...q.fleet,before:q.fleet.before && ship(q.fleet.before),after:ship(q.fleet.after)}}))};
}

// A misplaced pin can be removed without removing the island or its inventory.
export function detachSite(setups:Record<string,IslandSetup>,name:string) {
  const site=setups[name]?.chart?.site;
  if (!site) return setups;
  const next={...setups};
  for(const [n,setup] of Object.entries(setups)) {
    const c=setup.chart;
    if (!c) continue;
    if (n===name) {
      next[n]={...setup};
      delete next[n].chart;
    } else if(c.laps.some(l=>lapStops(c.site,l).includes(site))) {
      next[n]={...setup,chart:{...c,laps:c.laps.filter(l=>!lapStops(c.site,l).includes(site))}};
    }
  }
  return next;
}
