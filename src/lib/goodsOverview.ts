import { salePorts } from "./traderStops";
import { beforeShipping } from "./beforeShipping";
import { GOODS, POP, SILO, TIER_ORDER } from "./data";
import { hubGoods } from "./distribution";
import { empireBalance } from "./empireBalance";
import { QUARTERS, itemGood, type LedgerRow } from "./ledger";
import type { CompanionData } from "./store";
import unlocks from "./unlocks-1800.json";

export const policies = ["Keep locally", "Store", "Sell", "Passive sale", "Discard"];
export type GoodsPlan = { action?: string; traderId?: string; hubId?: string; unlocked?: boolean };

export function parseGoodsPlans(raw: unknown): Record<string, GoodsPlan> {
  const plans: Record<string, GoodsPlan> = {};
  if (!raw || typeof raw !== "object") return plans;
  for (const [name, value] of Object.entries(raw)) {
    if (!hubGoods.includes(name) || !value || typeof value !== "object") continue;
    const { action, traderId, hubId, unlocked } = value as GoodsPlan;
    const plan: GoodsPlan = {};
    if (action && policies.includes(action)) plan.action = action;
    if (action === "Sell" && traderId && salePorts.some(p=>p.id===traderId)) plan.traderId = traderId;
    if (!plan.traderId && plan.action !== "Passive sale" && typeof hubId === "string" && hubId) plan.hubId = hubId;
    if (unlocked === true) plan.unlocked = true;
    if (Object.keys(plan).length) plans[name] = plan;
  }
  return plans;
}

const quartersLabel = (label:string) => label + " (Hacienda quarters only)";
export const residentRegions = new Map(Object.values(POP).flatMap(tier=>[
  [tier.lbl, tier.r] as const, [quartersLabel(tier.lbl), tier.r] as const,
]));

const recipes = Object.values(GOODS);
// Index all regional recipes before filtering the table by progression.
const products = new Map<string,Set<string>>();
const feed = new Map<string,Set<string>>();
for (const recipe of recipes) {
  for (const input of recipe.inputs) {
    const name = GOODS[input.good].name;
    if (!products.has(name)) products.set(name,new Set());
    products.get(name)!.add(recipe.name);
  }
  const grain = GOODS[SILO[recipe.id]]?.name;
  if (grain) {
    if (!feed.has(grain)) feed.set(grain,new Set());
    feed.get(grain)!.add(recipe.building);
  }
}

export function inputUses(good:string, goods:ReturnType<typeof goodsOverview>) {
  const direct = products.get(good);
  const outputs = goods.filter(g=>direct?.has(g.name)).sort(byUnlock);
  return {
    outputs:outputs.map(g=>({
      name:g.name, unlocked:g.unlocked, milestone:g.unlock.label,
      next:goods.filter(n=>products.get(g.name)?.has(n.name)).sort(byUnlock)
        .map(n=>({name:n.name,unlocked:n.unlocked})),
    })),
    silos:[...(feed.get(good) ?? [])],
  };
}

// Use the earliest production milestone in the planner’s tier order.
// Keep the original recipe sequence for ties, including inputs in the same chain.
const buildingKey = (s:string)=>s.replace(/[’'\u00ad]/g,"").replace("Saltpetre","Saltpeter").replace("Oil Lamps Factory","Oil Lamp Factory");
const catalogue = hubGoods.map(name => {
  const variants = recipes.filter(g=>g.name===name);
  const buildings = new Set(variants.flatMap(g=>[g.building,...g.alts.map(a=>a.building)]));
  const gates = (unlocks as [string,number,string,number][]).filter(([, ,b])=>buildings.has(b));
  const tiers: string[][] = [[],[],[]];
  for (const [key,tier] of Object.entries(POP)) {
    for (const {id} of variants) {
      const need = tier.n[id];
      if (!need) continue;
      const label = QUARTERS.anno1800?.[key]?.only.includes(id) ? quartersLabel(tier.lbl) : tier.lbl;
      if (!tiers[need[1]].includes(label)) tiers[need[1]].push(label);
    }
  }
  const uses = tiers.map((names,i)=>names.length ? ["Need","Want","Lifestyle"][i] : "").filter(Boolean);
  if (!uses.length && variants.some(g=>g.isFinal)) uses.push("Construction");
  if (products.has(name) || feed.has(name) || !uses.length) uses.push("Input");
  const keys = new Set([...buildings].map(buildingKey));
  // Iron Mine has no separate gate in this pack. Group it with its first use in the Furnace.
  if (name==="Iron") keys.add("Furnace");
  const first = (unlocks as [string,number,string,number][]).filter(([, ,b])=>keys.has(buildingKey(b)))
    .sort(([a,x],[b,y])=>TIER_ORDER[a]-TIER_ORDER[b] || x-y)[0];
  const starter = name==="Wood" || name==="Timber";
  const unlock = {
    tier: starter ? -1 : first ? TIER_ORDER[first[0]] : Infinity,
    count: first?.[1] ?? 0,
    recipe: recipes.indexOf(variants[0]),
    label: starter ? "Start" : first ? first[1]+" "+(first[1]===1 ? POP[first[0]].lbl.replace(/s$/, "") : POP[first[0]].lbl) : "Milestone unknown",
  };
  return {name, gates, tiers, uses, unlock};
});

export function byUnlock(a:typeof catalogue[number], b:typeof catalogue[number]) {
  return a.unlock.tier-b.unlock.tier || a.unlock.count-b.unlock.count || a.unlock.recipe-b.unlock.recipe;
}

export function goodsOverview(data: CompanionData, ledgers: Record<string,LedgerRow[]>) {
  const totals = new Map(empireBalance(data,ledgers).goods.map(g=>[g.name,g]));
  const built = new Set<string>();
  const peaks: Record<string,number> = {};
  for (const island of data.islands) {
    for (const pop of [data.islandPop[island], data.islandSetups[island]?.growth?.peak]) {
      for (const [tier,n] of Object.entries(pop ?? {})) peaks[tier] = Math.max(peaks[tier] ?? 0,n);
    }
    for (const line of data.islandChecks[island] ?? []) {
      const id = line.done && itemGood(line.t);
      if (id && GOODS[id]) built.add(GOODS[id].name);
    }
  }
  return catalogue.map(g=>{
    const total = totals.get(g.name);
    const plan = data.goodsPlans?.[g.name] ?? {};
    const automatic = g.name==="Wood" || g.name==="Timber" || built.has(g.name)
      || g.gates.some(([tier,count])=>(peaks[tier] ?? 0)>=count)
      || !!total?.entries.some(e=>e.row && (e.row.used || e.row.produced || e.row.exp?.length));
    return {...g, plan, automatic, unlocked: automatic || !!plan.unlocked, built: built.has(g.name),
      local:total?.entries.flatMap(e=>e.row ? [{island:e.island,...beforeShipping(e.row)}] : []) ?? [],
      total, balance: total?.afterSales ?? total?.net ?? 0};
  });
}
