import { parseChart, type ChartSite } from "./seedChart";
import { parsePort, type Port } from "./portMap";
import { parseHubRules } from "./distribution";
import { parseTraderStops, type TraderStop } from "./traderStops";
import { parseStocks, saleRate, balance, type Stocks } from "./stock";
import { needLimit } from "./needLimit";
import type { CheckItem, CompanionData } from "./store";
import type { LedgerRow } from "./ledger";

export const profiles = {
  capital: "Capital",
  workforce: "Farmer & Worker housing",
  industry: "Dirty industry · no housing",
};
export type Role = keyof typeof profiles;
export const pier = "Commuter pier";
export const harbour = "Docklands harbour";
export const tiers = ["Farmers", "Workers", "Artisans", "Engineers"] as const;

export interface Contract {
  give: string;
  giveTons: number;
  take: string;
  takeTons: number;
  active: boolean;
}
export interface Growth {
  paused?: boolean;
  /** Build 163: the highest tier this island should grow to (a tier id) —
   *  "Farmers only", "stop at Workers". Nothing past it is asked for. */
  cap?: string;
  /** Last planned headcount in the highest tier. Actual residents still count. */
  capCount?: number;
  /** Build 157: the island's first "reach …" task has been written once, so
   *  deleting it doesn't bring it straight back. */
  told?: boolean;
  peak?: Record<string, number>;
  skip?: string[];
  off?: string[];
  target?: Record<string, number>;
}
export type ExportGoal = { good: string; tpm: number };
// Keep the first output in its original slot for existing backups and clients.
export type IslandPurpose = { output?: ExportGoal; additional?: ExportGoal[]; through?: string };
export function exportGoals(purpose?: IslandPurpose): ExportGoal[] {
  return purpose?.output ? [purpose.output, ...(purpose.additional ?? [])] : [];
}
export const describeGoals = (purpose?: IslandPurpose) =>
  exportGoals(purpose).map(g => g.tpm + " t/min of " + g.good).join(" and ");
export const responsibilities = {
  residential: "Residential city", production: "Production", agriculture: "Agriculture",
  industry: "Industry", workforce: "Workforce", hub: "Distribution hub",
  trade: "Trading port", construction: "Construction site",
};
export type Responsibility = keyof typeof responsibilities;

export interface IslandSetup {
  chart?: ChartSite;
  port?: Port;
  stocks?: Stocks;
  mainCapital?: boolean;
  capitalFor?: string;
  hold?: boolean;
  responsibilities?: Responsibility[];
  /** Prepare only the selected next unlock. A different milestone needs a fresh plan. */
  prepare?: string;
  /** Long-term population targets. Never used as live headcounts. */
  capitalBand?: number;
  capitalGoal?: Record<string, number>;
  purpose?: IslandPurpose;
  traderStops?: TraderStop[];
  keepLocal?: string[];
  noPool?: string[];
  /** Preferred producer for extra pooled demand, by good. */
  buildOn?: Record<string,string>;
  /** Presence designates the central hub. Only extra goods need storing. */
  distribution?: { hubs?: Record<string,string>; enabled: boolean; extras: string[]; selective?: boolean };
  importOnly?: string[];
  /** M14 stage 1: the island's permanent id — the key of its database row.
   *  Minted once (store.tsx `newIslandId`), never shown, never reused. */
  id?: string;
  growth?: Growth;
  role?: Role;
  planPier?: boolean;
  planFull?: boolean;
  full?: boolean;
  progress?: string;
  minutes?: number;
  deals?: Contract[];
  balances?: Partial<Record<typeof tiers[number], number>>;
  /** Build 161: 💤 asleep — finishing its tasks queues no check-in. */
  sleep?: boolean;
  /** Build 155: left off the Tasks page's 👥 Residents card. */
  hidePop?: boolean;
  /** Build 164: tier id → residences of that tier. Residents eat per house at
   *  full capacity, so this (when entered) sets demand instead of headcount. */
  houses?: Record<string, number>;
  /** Last building counts offered for ongoing supply at a growth stop. */
  supplyOrders?: Record<string, number>;
  /** Last fully supplied demand in full-house resident equivalents, keyed by tier and good. */
  servedNeeds?: Record<string, number>;
  estimatedPop?: Record<string, number>;
  /** Build 185: tier id → hacienda quarters of that tier. Bigger than a plain
   *  house, with needs of their own — `QUARTERS` in ledger.ts. */
  quarters?: Record<string, number>;
}

const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;

/** Build 168: ONE pause per island. It used to be two switches — ⏸ growth
 *  (`growth.paused`, build 165) and 💤 sleep (`sleep`, build 161) — which read
 *  as the same thing and sat on different tabs. Either stored flag now means
 *  the island is paused for BOTH: no "reach …"/unlock tasks, no check-in.
 *  Shortfall tasks carry on — the people there still eat. */
export const islandPaused = (s?: IslandSetup) => !!(s?.growth?.paused || s?.sleep);
/** The patch that pauses or resumes — writes both flags so old code paths,
 *  /legacy blobs and a half-set save all agree. */
export const pausePatch = (s: IslandSetup | undefined, on: boolean): Partial<IslandSetup> => ({
  sleep: on ? true : undefined,
  growth: { ...s?.growth, paused: on ? true : undefined },
});

// A production need may already impose an earlier stop.
export function growthTier(setup: IslandSetup | undefined, line: string[]) {
  const through = needLimit(setup?.purpose?.through)?.tier;
  const g = setup?.growth;
  if (through && g?.cap && g.capCount && line.includes(g.cap) && line.indexOf(g.cap) < line.indexOf(through))
    return g.cap;
  return through ?? g?.cap;
}

export function growthCeiling(setup: IslandSetup | undefined, tier: string) {
  return setup?.growth?.cap === tier ? setup.growth.capCount ?? Infinity : Infinity;
}

/** What an island id looks like: "i" + base-36. */
export const ISLAND_ID = /^i[a-z0-9]{6,24}$/;

export function parseSetups(raw: unknown): Record<string, IslandSetup> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, IslandSetup> = Object.create(null);
  for (const [name, value] of Object.entries(raw)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const s = value as IslandSetup;
    const deals: Contract[] = [];
    for (const c of Array.isArray(s.deals) ? s.deals : []) {
      if (!c || typeof c.give !== "string" || typeof c.take !== "string" ||
          !c.give.trim() || !c.take.trim() || c.give.trim().toLowerCase() === c.take.trim().toLowerCase() ||
          !positive(c.giveTons) || !positive(c.takeTons)) continue;
      deals.push({ give: c.give.trim(), take: c.take.trim(), giveTons: c.giveTons,
        takeTons: c.takeTons, active: c.active === true });
    }
    const balances: IslandSetup["balances"] = {};
    for (const tier of tiers) {
      const n = s.balances?.[tier];
      if (Number.isSafeInteger(n)) balances[tier] = n;
    }
    const g = s.growth;
    const growth: Growth = {};
    if (g?.paused === true) growth.paused = true;
    if (g?.told === true) growth.told = true;
    if (typeof g?.cap === "string" && /^[a-z]+$/.test(g.cap)) growth.cap = g.cap;
    if (growth.cap && g?.capCount && Number.isSafeInteger(g.capCount) && g.capCount > 0 && g.capCount <= 10000000)
      growth.capCount = g.capCount;
    for (const key of ["peak", "target"] as const) {
      const entries = Object.entries(g?.[key] || {}).filter(([tier, n]) =>
        /^[a-z]+$/.test(tier) && positive(n) && Number.isSafeInteger(n));
      if (entries.length) growth[key] = Object.fromEntries(entries);
    }
    for (const key of ["skip", "off"] as const) {
      const list = g?.[key];
      if (Array.isArray(list)) growth[key] = list.filter(x => typeof x === "string");
    }
    const supplyOrders = Object.fromEntries(Object.entries(s.supplyOrders || {}).filter(([building, n]) =>
      building.trim() && positive(n) && Number.isSafeInteger(n)));
    const servedNeeds = Object.fromEntries(Object.entries(s.servedNeeds || {}).filter(([id, n]) =>
      /^[a-z]+\|.+$/.test(id) && positive(n)));
    const estimatedPop = Object.fromEntries(Object.entries(s.estimatedPop || {}).filter(([tier, n]) =>
      /^[a-z]+$/.test(tier) && positive(n) && Number.isSafeInteger(n)));
    const houses = Object.fromEntries(Object.entries(s.houses || {}).filter(([tier, n]) =>
      /^[a-z]+$/.test(tier) && positive(n) && Number.isSafeInteger(n)));
    const quarters = Object.fromEntries(Object.entries(s.quarters || {}).filter(([tier, n]) =>
      /^[a-z]+$/.test(tier) && positive(n) && Number.isSafeInteger(n)));
    const capitalGoal = Object.fromEntries(Object.entries(s.capitalGoal || {}).filter(([tier, n]) =>
      /^[a-z]+$/.test(tier) && positive(n) && Number.isSafeInteger(n) && n <= 10000000));
    const purpose: IslandPurpose = {};
    const outputs = new Map<string, ExportGoal>();
    for (const goal of [s.purpose?.output, ...(Array.isArray(s.purpose?.additional) ? s.purpose.additional : [])]) {
      if (typeof goal?.good !== "string" || !goal.good.trim() || !positive(goal.tpm)) continue;
      const good = goal.good.trim();
      if (!outputs.has(good)) outputs.set(good, { good, tpm: goal.tpm });
    }
    const [first, ...rest] = outputs.values();
    if (first) purpose.output = first;
    if (rest.length) purpose.additional = rest;
    if (typeof s.purpose?.through === "string" && needLimit(s.purpose.through)) purpose.through = s.purpose.through;
    const goodsList = (v?: string[]) => Array.isArray(v) ? [...new Set(v.filter(g => typeof g === "string" && g))] : [];
    const importOnly = goodsList(s.importOnly);
    const keepLocal = goodsList(s.keepLocal);
    const noPool = goodsList(s.noPool);
    const roles = (Object.keys(responsibilities) as Responsibility[]).filter(r =>
      Array.isArray(s.responsibilities) && s.responsibilities.includes(r));
    const stocks = parseStocks(s.stocks);
    const buildOn = parseHubRules(s.buildOn);
    const hubs = parseHubRules(s.distribution?.hubs);
    const traderStops = parseTraderStops(s.traderStops);
    const chart = parseChart(s.chart);
    const port = parsePort(s.port);
    result[name] = {
      ...(chart && { chart }),
      ...(port && { port }),
      ...(stocks && { stocks }),
      ...(traderStops.length && { traderStops }),
      ...(Array.isArray(s.distribution?.extras) && {
        distribution: { ...(hubs && { hubs }), enabled: s.distribution.enabled === true, ...(s.distribution.selective === true && { selective: true }),
          extras: [...new Set(s.distribution.extras.filter(g => typeof g === "string" && g.trim()))] },
      }),
      ...(s.mainCapital === true && { mainCapital:true }),
      ...(typeof s.capitalFor === "string" && /^[a-z]+$/.test(s.capitalFor) && { capitalFor: s.capitalFor }),
      ...(s.hold === true && { hold: true }),
      ...(roles.length && { responsibilities: roles }),
      ...(typeof s.prepare === "string" && /^[a-z]+(-[0-9]+)?$/.test(s.prepare) && { prepare: s.prepare }),
      ...(Object.keys(capitalGoal).length && { capitalGoal }),
      ...(Object.keys(capitalGoal).length && [0,1,2,3].includes(s.capitalBand ?? -1) && { capitalBand: s.capitalBand }),
      ...(importOnly.length && { importOnly }),
      ...(keepLocal.length && { keepLocal }),
      ...(buildOn && { buildOn }),
      ...(noPool.length && { noPool }),
      ...(Object.keys(purpose).length && { purpose }),
      ...(Object.keys(supplyOrders).length && { supplyOrders }),
      ...(Object.keys(servedNeeds).length && { servedNeeds }),
      ...(Object.keys(estimatedPop).length && { estimatedPop }),
      ...(Object.keys(houses).length && { houses }),
      ...(Object.keys(quarters).length && { quarters }),
      ...(Object.keys(growth).length && { growth }),
      ...(s.role && Object.prototype.hasOwnProperty.call(profiles, s.role) ? { role: s.role } : {}),
      ...(s.planPier === true && { planPier: true }),
      ...(s.planFull === true && { planFull: true }),
      ...(s.full === true && { full: true }),
      ...(typeof s.progress === "string" && s.progress && { progress: s.progress }),
      ...(positive(s.minutes) && { minutes: s.minutes }),
      ...(deals.length && { deals }),
      ...(Object.keys(balances).length && { balances }),
      ...(s.hidePop === true && { hidePop: true }),
      ...(s.sleep === true && { sleep: true }),
      // Last, where every writer puts it — a clean save round-trips byte for byte.
      ...(typeof s.id === "string" && ISLAND_ID.test(s.id) && { id: s.id }),
    };
  }
  return result;
}

/** Build 212: the New World has no Commuter Pier — its islands share
 *  workforce through a Commuter Station on an Airship Platform (Empire of the
 *  Skies; wiki "Airship Platform" rev 30274, "Workforce" rev 26495). Either
 *  one running means the island commutes. */
export const station = "Commuter station";
export const commuteName = (region?: string) => (region === "nw" ? station : pier);
export function commutes(items: CheckItem[]) {
  return running(items, pier) || running(items, station);
}

export function running(items: CheckItem[], building: string) {
  return items.some(c => c.done && !c.off && c.t.trim().toLowerCase() === building.toLowerCase());
}

// Pool only entered local balances, never entire populations. Cape and Old
// World have the same building list but are separate commuter networks.
export function commuterPool(data: Pick<CompanionData, "islands" | "islandChecks" | "islandRegions" | "islandSetups">, region: string) {
  const members = data.islands.filter(n => region && data.islandRegions?.[n] === region &&
    commutes(data.islandChecks?.[n] || []));
  const totals = tiers.map(tier => {
    let net = 0, entered = 0;
    for (const n of members) {
      const amount = data.islandSetups?.[n]?.balances?.[tier];
      if (amount == null) continue;
      net += amount;
      entered++;
    }
    return { tier, net, entered };
  });
  return { members, totals };
}

// Quantities are the player's observed exchange per visit. Count both sides
// before island-to-island trade so exports consume stock and imports can travel.
export function applyContracts(rows: LedgerRow[], setup: IslandSetup) {
  if (!setup.minutes) return;
  function row(name: string) {
    const existing = rows.find(r => r.name === name);
    if (existing) return existing;
    const added: LedgerRow = { name, produced: 0, used: 0, net: 0 };
    rows.push(added);
    return added;
  }
  for (const deal of setup.deals || []) {
    if (!deal.active) continue;
    const src = row(deal.give), dest = row(deal.take);
    const out = deal.giveTons / setup.minutes, incoming = deal.takeTons / setup.minutes;
    src.used += out;
    src.net -= out;
    src.dockOut = (src.dockOut || 0) + out;
    dest.produced += incoming;
    dest.net += incoming;
    dest.dockIn = (dest.dockIn || 0) + incoming;
  }
}

// Use post-trade balances. Reserve promised exports and never offer imports
// for re-export. Planned ship-ins may include the same shortage as the ledger.
export function docklandsPlan(rows: LedgerRow[], setup: IslandSetup,
  planned: { good: string; tpm?: number }[] = []) {
  const minutes = setup.minutes;
  const targets = exportGoals(setup.purpose);
  const needs = new Map<string, { good: string; tpm: number; rank: number }>();
  const offers = [];
  for (const r of rows) {
    if (r.traded) continue;
    const rank = r.res ? (r.cat ?? 0) : 4;
    if (r.net < -1e-9) needs.set(r.name, { good: r.name, tpm: -r.net, rank });
    const incoming = (r.imp || []).reduce((n, i) => n + i.tpm, r.dockIn || 0);
    const sent = (r.exp || []).reduce((n, i) => n + i.tpm, r.dockOut || 0);
    const target = targets.find(g => g.good === r.name);
    const reserve = target ? Math.max(0, target.tpm - sent) : 0;
    const stock = setup.stocks?.[r.name];
    const sales = stock ? saleRate(stock) : 0;
    const b = stock && balance(r.name, r, stock);
    if (sales == null || (b && (b.policy !== "sell" && b.policy !== "share" || !b.available))) continue;
    const tpm = r.net - incoming - reserve - sales;
    const tons = minutes ? Math.min(b?.available ?? Infinity, Math.floor(tpm * minutes + 1e-9)) : undefined;
    if (tpm > 1e-9 && tons !== 0) offers.push({ good: r.name, tpm, tons });
  }
  for (const { good, tpm } of planned) {
    if (tpm && tpm > (needs.get(good)?.tpm || 0))
      needs.set(good, { good, tpm, rank: needs.get(good)?.rank ?? 4 });
  }
  const imports = [...needs.values()].map(n => ({ ...n,
    rank: setup.importOnly?.includes(n.good) ? Math.min(n.rank, 1) : n.rank,
    tons: minutes ? Math.ceil(n.tpm * minutes - 1e-9) : undefined,
  })).sort((a,b) => a.rank - b.rank || b.tpm - a.tpm);
  return { imports, exports: offers.filter(o => !needs.has(o.good)).sort((a,b) => b.tpm - a.tpm) };
}
