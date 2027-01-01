// Game data, generated from the legacy single-file app's `_C` literal
// (see data.json — regenerate only from a verified legacy build).
import raw from "./data.json";

export type GoodTuple = [string, string, number, string, string, number, string];

/** POP need entry: [tons/min per resident, category(0 need|1 want|2 lifestyle), unlockTier?, unlockThreshold?] */
export type NeedDef = [number, number, string?, number?];

export interface PopTier {
  r: number;
  fh: number;
  lbl: string;
  n: Record<string, NeedDef>;
}

export interface Good {
  id: string;
  name: string;
  region: number;
  regionName: string;
  tier: string | null;
  tierName: string | null;
  building: string;
  time: number;
  rate: number;
  inputs: { good: string; qty: number }[];
  isFinal: boolean;
  alts: { building: string; time: number; rate: number }[];
}

interface RawData {
  _C: {
    version: string;
    g: GoodTuple[];
    alts: Record<string, [string, number][]>;
    POP: Record<string, PopTier>;
    tierOrder: Record<string, number>;
    regions: Record<string, string>;
    tierLabels: Record<string, string>;
  };
  presets: { name: string; sel: Record<string, [string, number]> }[];
  silo: Record<string, string>;
  siloFeed: number;
}

const data = raw as unknown as RawData;
const _C = data._C;

export const VERSION = _C.version;
export const REGIONS: Record<number, string> = Object.fromEntries(
  Object.entries(_C.regions).map(([k, v]) => [Number(k), v])
);
export const TIER_ORDER = _C.tierOrder;
export const TIER_LABELS = _C.tierLabels;
export const POP = _C.POP;
export const SILO = data.silo;
export const SILO_FEED = data.siloFeed;
export const PRESETS = data.presets;

export const GOODS: Record<string, Good> = {};
// Empire of the Skies supplement. Keep the legacy JSON intact.
// NiHoel/Anno1800Calculator 61ab6df, factory GUIDs 1418 and 1353.
const skyRecipes: GoodTuple[] = [
  ["industrial_lubricant","Industrial Lubricant",2,"","Industrial Oil Press",30,"fish_oil|saltpeter"],
  ["helium","Helium",2,"obreros","Helium Extractor",15,"industrial_lubricant|clay_nw"],
];
for (const [id, name, region, tier, building, time, inputs] of [..._C.g,...skyRecipes]) {
  GOODS[id] = {
    id,
    name,
    region,
    regionName: REGIONS[region],
    tier: tier || null,
    tierName: tier ? TIER_LABELS[tier] : null,
    building,
    time,
    rate: Math.round((60 / time) * 1e6) / 1e6,
    inputs: inputs ? inputs.split("|").map((g) => ({ good: g, qty: 1 })) : [],
    isFinal: !!tier,
    alts: (_C.alts[id] || []).map(([b, t]) => ({
      building: b,
      time: t,
      rate: Math.round((60 / t) * 1e6) / 1e6,
    })),
  };
}

// Lowest category any tier assigns to a good (need < want < lifestyle).
export const GOODCAT: Record<string, number> = {};
for (const tid in POP)
  for (const gid in POP[tid].n) {
    const c = POP[tid].n[gid][1];
    GOODCAT[gid] = Math.min(GOODCAT[gid] ?? 9, c);
  }

export const CATLBL: Record<number, [string, string]> = {
  0: ["need", "pn"],
  1: ["want", "pw"],
  2: ["lifestyle", "pl"],
};

export function tierName(t: string | null | undefined): string {
  return t ? TIER_LABELS[t] || t : "—";
}

/** Region tint (build 89: black and white). The four regions were four hues;
 *  they are now four tones of one black, kept dark enough that the same value
 *  works for a 6px dot AND for the small-caps tier heading it also colours. */
export function regionColor(r: number): string {
  return (
    ({ 1: "#111111", 2: "#454545", 4: "#6f6f6f", 5: "#949494" } as Record<number, string>)[r] ||
    "#b5b5b5"
  );
}

export function fmt(v: number, d = 2): string {
  if (!isFinite(v)) return "0";
  const s = v.toFixed(d);
  return (s.indexOf(".") >= 0 ? s.replace(/\.?0+$/, "") : s) || "0";
}
