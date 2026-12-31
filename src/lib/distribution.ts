import { GOODCAT, GOODS } from "./data";
import type { IslandSetup } from "./islandSetup";

// All tiers and regions, including locked needs. Regional recipes for the
// same cargo share one display name in the ledger.
export const residentGoods = new Set(Object.keys(GOODCAT).map(id => GOODS[id].name).sort());
export const optionalGoods = [...new Set(Object.values(GOODS).map(g => g.name))]
  .filter(g => !residentGoods.has(g)).sort();

// A good has one pool across the empire. Goods produced in multiple
// regions get their own group because imports carry no region of origin.
export const hubRegions = {
  ow:"Old World & Cape Trelawney", nw:"New World", en:"Enbesa", ar:"Arctic", shared:"Made in several regions",
};
export const hubTypes = {
  agriculture:"Agriculture", luxury:"Luxury goods", needs:"Other resident goods",
  building:"Construction and equipment", industry:"Raw materials and industrial inputs",
};
const regions:Record<number,keyof typeof hubRegions> = {1:"ow",2:"nw",4:"ar",5:"en"};
export const hubGoods = [...residentGoods,...optionalGoods].sort();
const canonical = new Map(hubGoods.map(g=>[g.toLowerCase(),g]));
const groups = new Map<string,{region:string;type:string}>();
for (const g of Object.values(GOODS)) {
  const earlier = groups.get(g.name);
  const region = earlier && earlier.region!==regions[g.region] ? "shared" : regions[g.region];
  const farm = /Farm$|Plantation$|Vineyard|^Orchard:|Pasture|Herb Garden|Apiary/.test(g.building);
  const type = earlier?.type ?? (farm ? "agriculture" : GOODCAT[g.id]===1 ? "luxury" :
    g.isFinal && residentGoods.has(g.name) ? "needs" : g.isFinal ? "building" : "industry");
  groups.set(g.name,{region,type});
}
export const hubGroups = Object.entries(hubRegions).map(([region,label])=>({
  region,label,types:Object.entries(hubTypes).map(([type,title])=>({
    key:region+"/"+type,title,goods:hubGoods.filter(g=>groups.get(g)?.region===region && groups.get(g)?.type===type),
  })).filter(t=>t.goods.length),
}));
const keys = new Set([...hubGoods,...hubGroups.flatMap(g=>[g.region,...g.types.map(t=>t.key)])]);
export function parseHubRules(raw:unknown) {
  if (!raw || typeof raw!=="object") return;
  const rows=Object.entries(raw).filter(([key,name])=>keys.has(key) && typeof name==="string" && name.trim());
  return rows.length ? Object.fromEntries(rows) as Record<string,string> : undefined;
}

type Ports = { goodsPlans?: Record<string,import("./goodsOverview").GoodsPlan>; islands: string[]; islandSetups: Record<string, IslandSetup> };
export function configuredHub(data: Ports) {
  return data.islands.find(n => data.islandSetups?.[n]?.distribution != null);
}

export function centralHub(data: Ports) {
  const hub = configuredHub(data);
  return hub && data.islandSetups[hub].distribution?.enabled ? hub : undefined;
}

export function distributes(data: Ports, hub: string, good: string) {
  const rule = data.islandSetups[hub]?.distribution;
  return !rule?.selective || residentGoods.has(good) || rule.extras.includes(good)
    || data.islands.some(n => data.islandSetups[n]?.importOnly?.includes(good));
}

// A specific Goods decision takes precedence over the general hub rules.
// An island that was removed must not silently redirect cargo to another hub.
export function plannedHub(data: Ports, name: string) {
  const plan = data.goodsPlans?.[name];
  if (!plan?.hubId || (plan.action!=="Store" && plan.action!=="Sell")) return;
  return data.islands.find(n=>data.islandSetups[n]?.id===plan.hubId) ?? null;
}

export function destination(data: Ports, good: string, hub = centralHub(data)) {
  const name = canonical.get(good.trim().toLowerCase()) ?? good;
  const chosen = plannedHub(data,name);
  if (chosen!==undefined) return chosen ?? undefined;
  if (!hub) return;
  if (!distributes(data,hub,name)) return;
  const rules = data.islandSetups[hub].distribution?.hubs;
  if (!rules) return hub;
  const group = groups.get(name);
  for (const port of [rules[name],group && rules[group.region+"/"+group.type],group && rules[group.region]]) {
    if (port && data.islands.includes(port)) return port;
  }
  return hub;
}

export function activeHubs(data:Ports) {
  const main=centralHub(data);
  if (!main) return [];
  const extra=Object.values(data.islandSetups[main].distribution?.hubs ?? {});
  return [...new Set([main,...extra.filter(n=>data.islands.includes(n))])];
}

export function usePoolFor(data: Ports, island: string, good: string) {
  return !data.islandSetups[island]?.noPool?.includes(good) && !!destination(data,good);
}

export function exportSpare(data: Ports, island: string, good: string) {
  const setup = data.islandSetups[island];
  return !!destination(data,good) && !setup?.keepLocal?.includes(good)
    && (setup?.stocks?.[good]?.policy ?? "share") === "share";
}
