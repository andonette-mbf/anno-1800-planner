// Generated numerical overlay. Province bits and entitlement bits are independent.
import raw from "./rome-verified.json";
import type { Dataset, GoodView, NeedDef, Recipe, TierView } from "./dataset";

export const DLC = [
  [1, "Prophecies of Ash"],
  [2, "The Hippodrome"],
  [4, "Dawn of the Delta"],
] as const;
export const packName = (mask: number) =>
  DLC.filter(([bit]) => mask & bit)
    .map(([, label]) => label)
    .join(" + ") || "Base game";
export const enabled = (mask: number, needed: number) => (mask & needed) === needed;
export type RomePlan = {
  packs: number;
  gates?: string[];
  specialist?: string;
  branch?: string;
  season?: "plain" | "harvest" | "flood" | "opening" | "steady";
  water?: boolean;
  mine?: boolean;
};
type Amounts = Record<string, number>;
type Factory = {
  g: string;
  b: string;
  p: number;
  r: number;
  s: number;
  i: Amounts;
  fuel: number;
  module: number;
};
type Specialist = {
  n: string;
  r: string;
  p: number;
  ship: boolean;
  hint: string;
  effects: [string, string, number, string][];
  runs: [number, string, string, number, Amounts, number, Amounts][];
  cons: [string, string, string, number][];
};
export const rome = raw as unknown as {
  groups: [number, string][][];
  goods: Record<string, string>;
  factories: Record<string, Factory>;
  needs: [number, string, string, number, string, number, number, string, string, number][];
  items: Record<string, Specialist>;
  services: [number, string, string, number, number][];
  season: string[];
  water: string[];
};
export function targetNames(group: number, packs: number) {
  return [
    ...new Set(rome.groups[group].filter(([mask]) => enabled(packs, mask)).map(([, name]) => name)),
  ].join(", ");
}
export const specialists = Object.entries(rome.items).sort((a, b) => a[1].n.localeCompare(b[1].n));
export function specialistFor(plan: RomePlan) {
  const item =
    plan.specialist && Object.hasOwnProperty.call(rome.items, plan.specialist)
      ? rome.items[plan.specialist]
      : undefined;
  return item && enabled(plan.packs, item.p) ? item : undefined;
}
export function gatesFor(packs: number) {
  return new Map(
    rome.needs
      .filter(([mask, , , , , , , gate]) => gate && enabled(packs, mask))
      .map(([, , , , g, , , gate, source]) => [gate, rome.goods[g] + " · " + source]),
  );
}
const seasons = { plain: 1, harvest: 2, flood: 0.25, opening: 1.125, steady: 1.3 };
const cache = new WeakMap<RomePlan, Dataset>();
export function romeDataset(base: Dataset, plan: RomePlan): Dataset {
  const previous = cache.get(plan);
  if (previous) return previous;
  const { packs } = plan;
  const item = specialistFor(plan);
  const branch = plan.branch || "normal";
  const runs = new Map(
    item?.runs.filter(([mask, mode]) => enabled(packs, mask) && mode === branch).map((r) => [r[2], r]),
  );
  const pop: Record<string, TierView> = {};
  const tierOrder = { ...base.tierOrder },
    tierLabels = { ...base.tierLabels };
  const goodCat: Amounts = {},
    tiers: Record<string, string> = {};
  for (const [mask, id, lbl, region, g, rate, band, gate, , gain] of rome.needs) {
    if (!enabled(packs, mask)) continue;
    tierLabels[id] = lbl;
    tierOrder[id] ??= Object.keys(tierOrder).length + 1;
    const tier = (pop[id] ??= { lbl, region, housed: null, n: {} });
    if (gate && !plan.gates?.includes(gate)) continue;
    const pct = item?.cons.find(([mode, t, good]) => mode === branch && t === id && good === g)?.[3] ?? 0;
    tier.n[g] = [rate * (1 + pct / 100), band, gain] as unknown as NeedDef;
    goodCat[g] = Math.min(goodCat[g] ?? 9, band);
    tiers[g] ??= id;
  }
  const regions: Record<number, string> = { 1: "Latium", 2: "Albion" };
  if (packs & 4) regions[4] = "Aegyptus";
  const choices: Record<string, string[]> = {};
  for (const [id, f] of Object.entries(rome.factories)) {
    if (enabled(packs, f.p)) (choices[f.g] ??= []).push(id);
  }
  if (packs & 1) choices.obsidian = [];
  const goods: Record<string, GoodView> = {};
  const inputs = (v: Amounts) => Object.entries(v).map(([good, qty]) => ({ good, qty }));
  for (const [g, ids] of Object.entries(choices)) {
    if (g === "gold_ore") ids.sort((a, b) => rome.factories[a].s - rome.factories[b].s);
    if (g === "coal")
      ids.sort(
        (a, b) => Number(rome.factories[a].b === "Coal Mine") - Number(rome.factories[b].b === "Coal Mine"),
      );
    const f = rome.factories[ids[0]];
    const tier = tiers[g] ?? base.goods[g]?.tier ?? null;
    goods[g] = {
      id: g,
      name: rome.goods[g],
      region: ids.reduce((m, id) => m | rome.factories[id].r, 0) || 3,
      tier,
      tierName: tier ? tierLabels[tier] : null,
      building: f?.b ?? null,
      time: f?.s ?? 0,
      rate: f ? 60 / f.s : 0,
      inputs: f ? inputs(f.i) : [],
      isFinal: !!tier,
    };
  }
  function pick(g: string, region: number) {
    const local = choices[g].filter((id) => rome.factories[id].r === region);
    if (region === 4 && plan.season && plan.season !== "plain") {
      const seasonal = local.find((id) => rome.season.includes(id));
      if (seasonal) return seasonal;
    }
    if (plan.mine && g === "coal" && local.length > 1) return local[1];
    return local[0] ?? choices[g][0];
  }
  function make(id: string): Recipe {
    const f = rome.factories[id],
      run = runs.get(id);
    // Only isolated effects have been verified. Never compound two on one producer.
    const seasonal = rome.season.includes(id) && plan.season && plan.season !== "plain";
    const water = plan.water && rome.water.includes(id);
    const factor = seasonal ? seasons[plan.season!] : water ? 1.5 : 1;
    const module = run || water || seasonal ? 0 : f.module;
    const fuel = run ? run[5] : f.fuel;
    return {
      building: f.b,
      rate: run ? run[3] : (60 / f.s) * factor,
      inputs: inputs(run ? run[4] : f.i),
      fuel: !!fuel,
      fuelRate: fuel,
      siloFeed: module ? "wheat" : null,
      moduleFactor: module,
      gathered: false,
    };
  }
  const D: Dataset = {
    ...base,
    goods,
    pop,
    tierLabels,
    tierOrder,
    goodCat,
    regions,
    presets: base.presets.filter((p) => Object.keys(p.sel).every((g) => goods[g])),
    recipe(st, g) {
      const id = pick(g, st.regionFilter);
      return id
        ? make(id)
        : { building: "Obsidian deposit", rate: 0, inputs: [], fuel: false, siloFeed: null, gathered: true };
    },
    recipes(st, g) {
      return choices[g].filter((id) => rome.factories[id].r === st.regionFilter).map(make);
    },
    regionRank: (st, g) => (goods[g].region & st.regionFilter ? 0 : 1),
    regionLabel(st, g) {
      const made = rome.factories[pick(g, st.regionFilter)]?.r ?? (st.regionFilter === 2 ? 2 : 1);
      return regions[made] + (made === st.regionFilter ? "" : " · import");
    },
    regionColor: (st, g) => base.regionTint(rome.factories[pick(g, st.regionFilter)]?.r ?? 1),
    itemRegion: (st) => st.regionFilter,
  };
  cache.set(plan, D);
  return D;
}

const byPacks = new Map<number, RomePlan>();
export function trackerPlan(packs = 0) {
  if (!byPacks.has(packs)) byPacks.set(packs, { packs });
  return byPacks.get(packs)!;
}
export function growthSources(tier: string, packs: number) {
  return [
    ...rome.needs
      .filter(([mask, id, , , , , , gate]) => id === tier && !gate && enabled(packs, mask))
      .map(([, , , , id, , cat, , , pop]) => ({ kind: "good" as const, id, lbl: rome.goods[id], cat, pop })),
    ...rome.services
      .filter(([mask, id]) => id === tier && enabled(packs, mask))
      .map(([, , lbl, cat, pop]) => ({ kind: "service" as const, id: lbl, lbl, cat, pop })),
  ];
}

// The tracker applies one normal branch to the specified number of factories.
const byName = new Map(specialists.map(([, item]) => [item.n, item]));
export const knownSpecialist = (name:string) => byName.has(name);
export function normalRun(name: string, building: string, region: number, packs: number) {
  const item = byName.get(name);
  if (!item || !enabled(packs, item.p)) return;
  const base = building
    .replace(/ \(.*\)$/, "")
    .trim()
    .toLowerCase();
  const matches = item.runs.filter(
    ([mask, mode, id]) =>
      mode === "normal" && enabled(packs, mask) && rome.factories[id].b.toLowerCase() === base,
  );
  return matches.find((r) => rome.factories[r[2]].r === region) ?? matches[0];
}
