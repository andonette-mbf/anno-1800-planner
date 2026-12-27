// Lifestyle needs unlock one at a time (build 165). The legacy data carries no
// thresholds for them, so "lifestyle on" used to mean a tier's whole list at
// once. `lifestyle-1800.json` is the missing column, cut from the wiki's Needs
// page by scripts/extract-lifestyle.mjs: [tier, good, unlocking tier, count].
//
// Two things differ from ordinary needs, and both are why this is not folded
// into the engine's `needActive`:
//  · the unlocking tier is usually NOT the eating one, and often lives in
//    another region (Farmers want Herbs once you have 1 Artista), so the gate
//    reads the whole SAVE's headcount, not the island's;
//  · the calculator has no save to read, so it keeps its plain on/off toggle
//    and the golden tests stay byte-identical.
import pack from "./lifestyle-1800.json";
import unlocks from "./unlocks-1800.json";
import { GOODS } from "./data";
import type { Game } from "./games";

type Row = [string, string, string, number];
const ROWS: Record<string, Row[] | undefined> = { anno1800: pack.rows as Row[] };
const key = (tier: string, good: string) => tier + "|" + good.toLowerCase();
const INDEX: Record<string, Map<string, Row>> = {};
function index(game: Game) {
  return (INDEX[game] ??= new Map((ROWS[game] || []).map((r) => [key(r[0], r[1]), r])));
}

/** tier id → residents across every island of the save. */
export function empirePop(islandPop: Record<string, Record<string, number>> | undefined) {
  const out: Record<string, number> = {};
  for (const pop of Object.values(islandPop || {}))
    for (const [tier, n] of Object.entries(pop)) out[tier] = (out[tier] || 0) + (n || 0);
  return out;
}

/** What unlocks `tier`'s lifestyle need for `good` (display name), or null
 *  when the pack has no row — which reads as "always open", never "locked". */
export function lifestyleGate(game: Game, tier: string, good: string): { by: string; at: number } | null {
  const r = index(game).get(key(tier, good));
  return r ? { by: r[2], at: r[3] } : null;
}

/** Build 208: can the save MAKE this good yet? The wiki opens Obreros'
 *  lifestyle need for Glasses at the first Obrero, but a Spectacle Factory
 *  needs an Engineer — so a save with none was told to "ship in Glasses" that
 *  nobody could make. Returns the nearest unlock still ahead (tier + count) of
 *  the buildings that make `good`, or null when one of them is open — or has
 *  no row in the unlock table, which reads as open, never as locked. */
const BUILT: Record<string, Map<string, [string, number][]> | undefined> = {};
export function makerGate(game: Game, good: string, empire: Record<string, number>): { by: string; at: number } | null {
  if (game !== "anno1800") return null;
  const at = (BUILT[game] ??= (() => {
    const m = new Map<string, [string, number][]>();
    for (const [tier, n, building] of unlocks as [string, number, string, number][])
      m.set(building, [...(m.get(building) || []), [tier, n]]);
    return m;
  })());
  const name = good.toLowerCase();
  let best: { by: string; at: number } | null = null;
  for (const g of Object.values(GOODS)) {
    if (g.name.toLowerCase() !== name) continue;
    for (const b of [g.building, ...g.alts.map((a) => a.building)]) {
      const rows = at.get(b);
      if (!rows) return null;
      for (const [tier, n] of rows) {
        const need = Math.max(1, n);
        if ((empire[tier] || 0) >= need) return null;
        if (!best || need < best.at) best = { by: tier, at: need };
      }
    }
  }
  return best;
}

/** What a lifestyle need is still waiting for: the game's own unlock first,
 *  then the building that makes the good. Null = open. */
export function lifestyleWait(game: Game, tier: string, good: string, empire: Record<string, number>): { by: string; at: number } | null {
  const g = lifestyleGate(game, tier, good);
  if (g && (empire[g.by] || 0) < Math.max(1, g.at)) return { by: g.by, at: Math.max(1, g.at) };
  return makerGate(game, good, empire);
}

/** Has the save reached this need's unlock — and can it make the good? No
 *  empire figures = not gated. */
export function lifestyleOpen(game: Game, tier: string, good: string, empire?: Record<string, number>): boolean {
  return !empire || !lifestyleWait(game, tier, good, empire);
}

/** Can a good by this display name be made in this region? Region 0 (an
 *  untagged island) and games with no region data answer yes. */
export function localGood(game: Game, good: string, region: number): boolean {
  if (game !== "anno1800" || !region) return true;
  const name = good.toLowerCase();
  return Object.values(GOODS).some((g) => g.name.toLowerCase() === name && g.region === region);
}
