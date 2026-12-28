// Build 217: island policies that change what residents eat. Asked for as
// "the effects of the hacienda — it's saying I need more fish oil but I
// don't": a Hacienda's Dietary Education Initiative makes every New World
// residence on that island eat 30% less of four goods (wiki "Hacienda" rev
// 26652, Policies — one policy per hacienda, chosen per island). The pick
// rides `islandItems` under a pseudo-socket, like the patron and deposits, so
// sync, saves and renames carry it and tasks treat it as a demand edit.
import type { Game } from "./games";

export const POLICY_SOCKET = "policy";

export interface Policy {
  name: string;
  /** Short chip wording. */
  chip: string;
  /** Island 🌍 tags it can be chosen on. */
  regions: string[];
  /** Goods (display names) the island's residents eat less of. */
  goods: string[];
  /** The share taken off: 0.3 = 30% less. */
  less: number;
}

export const POLICIES: Partial<Record<Game, Policy[]>> = {
  anno1800: [{
    name: "Dietary Education Initiative",
    chip: "Hacienda: Dietary Education",
    regions: ["nw"],
    goods: ["Fried Plantains", "Tortillas", "Jalea", "Ice Cream"],
    less: 0.3,
  }],
};

/** The policies an island in this region could run. */
export function policiesFor(game: Game, region: string): Policy[] {
  return (POLICIES[game] || []).filter((p) => p.regions.includes(region));
}

/** Good (lower case) → the factor its residents' use is multiplied by, for
 *  the policies picked on this island. Undefined when none is. */
export function policyCut(
  game: Game, placed: Record<string, string[]> | undefined
): Record<string, number> | undefined {
  const on = new Set((placed?.[POLICY_SOCKET] || []).map((n) => n.toLowerCase()));
  if (!on.size) return undefined;
  const out: Record<string, number> = {};
  for (const p of POLICIES[game] || [])
    if (on.has(p.name.toLowerCase()))
      for (const g of p.goods) out[g.toLowerCase()] = (out[g.toLowerCase()] ?? 1) * (1 - p.less);
  return Object.keys(out).length ? out : undefined;
}
