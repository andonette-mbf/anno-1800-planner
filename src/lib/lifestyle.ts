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

/** Has the save reached this need's unlock? No empire figures = not gated. */
export function lifestyleOpen(game: Game, tier: string, good: string, empire?: Record<string, number>): boolean {
  if (!empire) return true;
  const g = lifestyleGate(game, tier, good);
  return !g || (empire[g.by] || 0) >= Math.max(1, g.at);
}

/** Can a good by this display name be made in this region? Region 0 (an
 *  untagged island) and games with no region data answer yes. */
export function localGood(game: Game, good: string, region: number): boolean {
  if (game !== "anno1800" || !region) return true;
  const name = good.toLowerCase();
  return Object.values(GOODS).some((g) => g.name.toLowerCase() === name && g.region === region);
}
