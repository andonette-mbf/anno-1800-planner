// Socketed specialist items (M11b): who sits in which Trade Union / Town Hall /
// Harbourmaster's Office / Arctic Lodge / ship — the thing you forget between
// sessions and re-derive by clicking round the map.
//
// Two packs (M11c flipped the 117 gate): items-1800.json is scraped from the
// wiki by scripts/extract-items.mjs; items-117.json comes from the upstream
// calculator's Release 3.0 data via scripts/extract-items-117.mjs — the 117
// wiki still publishes no item list, but upstream now carries the 172
// specialists (equipped in Villas / Guesthouses, one shared list — the data
// has no per-item socket) and the 8 patrons. Epona turned out to be a DEITY,
// not a specialist — the old wiki mention that seeded this file's note was
// misleading.
//
// Unlike culture there is no set to complete: an island's sockets hold a
// handful of items out of a thousand, so the record is a placed-list per
// socket building per island (plus one per ship), picked from a datalist
// rather than ticked off chips.
import pack from "./items-1800.json";
import pack117 from "./items-117.json";
import type { Game } from "./games";

export interface SocketItem {
  /** Display name — the identity, it is what the game's item card says.
   *  Compared case-insensitively everywhere. */
  n: string;
  r: string; // rarity badge, incl. the odd "Quest" / "Character Item"
  /** What it affects ("Charcoal Kiln", "All Production Buildings"…). Ship
   *  items affect the ship they're in and carry none. */
  tgt?: string;
  /** What it does, compacted to one line — the reason you socketed it. */
  fx?: string;
  icon?: string; // wiki file name, for a future pictures pass
  /** The DLC it ships with (117 pack only — 1800's wiki pages don't carry it). */
  dlc?: string;
}

export interface ItemSocket {
  id: string; // "tu" | "th" | "hm" | "ship" | "al"
  /** Matched against the island inventory's item names ("Trade Union"). */
  label: string;
  noun: string; // "specialist" | "item"
  items: SocketItem[];
}

interface Pack {
  pack: number;
  source: { wiki: string; note: string; pages: { page: string; revid: number }[] };
  rarity: string[];
  sockets: ItemSocket[];
}

/** 117's Religion system: ONE patron deity per island, devotion buffs. Not a
 *  socketed item and not a culture set — it gets its own small block. */
export interface Patron {
  n: string;
  /** One line per local effect, quoted at full devotion. May be empty —
   *  Mercury-Lugus (trade deity) has no production effects in the data. */
  fx: string[];
  wonder?: string; // the wonder this patron unlocks, where one exists
  dlc?: string;
}

interface Pack117 {
  pack: number;
  source: { upstream: string; commit: string; note: string };
  rarity: string[];
  /** Socket shells — the shared item list is attached below: the data has no
   *  per-item socket (every item is Radius scope), so Villa and Guesthouse
   *  offer the same 172 and duplicating them in the JSON would be pure bulk. */
  sockets: { id: string; label: string; noun: string }[];
  items: SocketItem[];
  patrons: Patron[];
}

const P = pack as Pack;
const P117 = pack117 as Pack117;

export const ITEMS_PACK = P.pack;
export const ITEMS_SOURCE = P.source;
export const ITEM_SOCKETS: ItemSocket[] = P.sockets;

export const ITEMS117_PACK = P117.pack;
export const ITEMS117_SOURCE = P117.source;
export const ITEM_SOCKETS_117: ItemSocket[] = P117.sockets.map((s) => ({
  ...s,
  items: P117.items,
}));
export const PATRONS: Patron[] = P117.patrons;

/** Rarity → sort/tint order; reuses the culture chips' rarity classes. The
 *  two ladders merge — shared names (Common, Rare…) keep 1800's index, and
 *  117's Mythic/Unique land after, which is exactly their power order. */
export const ITEM_RARITY_ORDER: Record<string, number> = Object.fromEntries(
  [...P.rarity, ...P117.rarity.filter((r) => !P.rarity.includes(r))].map((r, i) => [r, i])
);

const norm = (s: string) => s.trim().toLowerCase();

// Per-game packs (M12): a game without one gets null and no socket panels —
// same rule as cultureFor. Add a game by adding its row.
// Tracker-only games (M12): no packs, so no socket panels and no patrons.
const ITEMS_BY_GAME: Record<Game, ItemSocket[] | null> = {
  anno1800: ITEM_SOCKETS,
  anno117: ITEM_SOCKETS_117,
  anno1701: null,
  anno1404: null,
  anno2070: null,
  anno2205: null,
};
const PATRONS_BY_GAME: Record<Game, Patron[] | null> = {
  anno1800: null,
  anno117: PATRONS,
  anno1701: null,
  anno1404: null,
  anno2070: null,
  anno2205: null,
};

/** The pack for a game — both have one since M11c. */
export function itemsFor(game: Game): ItemSocket[] | null {
  return ITEMS_BY_GAME[game];
}

/** The pickable patron deities, or null for a game without the Religion
 *  system (1800). */
export function patronsFor(game: Game): Patron[] | null {
  return PATRONS_BY_GAME[game];
}

/** The sockets that live on an island. Ships is the fleet's, not an island's. */
export function islandSockets(game: Game): ItemSocket[] {
  return (itemsFor(game) || []).filter((s) => s.id !== "ship");
}

/** The one socket a ship's items sit in, or null for a game with no list. */
export function shipSocket(game: Game): ItemSocket | null {
  return (itemsFor(game) || []).find((s) => s.id === "ship") || null;
}

/** Which socket buildings this island has BUILT — a ticked inventory line
 *  whose name is the socket's. Same rule as cultureOn: unticked is planned,
 *  and there's nothing to socket in a building that doesn't exist. */
export function socketsOn(
  items: { t: string; done: boolean }[],
  game: Game
): ItemSocket[] {
  const built = new Set(items.filter((c) => c.done).map((c) => norm(c.t)));
  return islandSockets(game).filter((s) => built.has(norm(s.label)));
}

/** Look a placed name up in its socket's list — for the rarity tint and the
 *  effect line. Null for a free-typed name the pack doesn't know (a newer
 *  item, a typo): it still shows, just plain. */
export function itemIn(socket: ItemSocket, name: string): SocketItem | null {
  const key = norm(name);
  return socket.items.find((i) => norm(i.n) === key) || null;
}

/** The chip's hover line: rarity, what it touches, what it does. */
export function itemTitle(it: SocketItem): string {
  return [it.r, it.tgt ? `Affects ${it.tgt}` : null, it.fx, it.dlc ? `(${it.dlc})` : null]
    .filter(Boolean)
    .join(" · ");
}

export const SOCKET_EMOJI: Record<string, string> = {
  tu: "🔧",
  th: "🏦",
  hm: "⚓",
  ship: "🎖",
  al: "🌨",
  villa: "🏛",
  gh: "🍺",
};

// --- suggestions (build 143) ------------------------------------------------
// "What should sit in this Trade Union?" The pack says what every item
// touches; the island card says what is built. Pair them and the short list
// writes itself — a pure view, like suggestTrades: nothing stored, and it
// knows nothing about which items you OWN, only which would earn their slot.

/** One thing on the island an item could touch. `kind` feeds the two class
 *  targets we can resolve honestly: "All Production Buildings" and
 *  "Residences". Every other "All …" class (Mountain Mines, Orchards…) would
 *  need a membership table no pack carries, so those match nothing rather
 *  than a guess. */
export interface IslandThing {
  name: string;
  n: number;
  kind?: "prod" | "res";
}

export interface ItemSuggestion {
  item: SocketItem;
  /** What it touches here, biggest first. */
  hits: { name: string; n: number }[];
  touched: number;
  score: number;
  /** The hits in words: "3× Sawmill, Charcoal Kiln +2 more". */
  why: string;
}

// Ledger names can carry a suffix the item card doesn't ("Tannery (Albion)",
// "Pig Farm (silo)").
const bare = (s: string) => norm(s.replace(/\s*\([^)]*\)\s*$/, ""));

/** How much one touched building gains — a rough ladder, not a simulation:
 *  productivity by its size (+50% = 5), free extra goods / power / residents
 *  / supplied needs 3, income 2, happiness 1.5, cheaper to run 1 (a saving only), anything
 *  else (attractiveness, fire, riots) 0.5. Consumables are not something you
 *  socket and forget, so they score 0 and are never suggested. */
export function itemWorth(fx: string | undefined): number {
  const f = fx || "";
  if (/destroyed after use/i.test(f)) return 0;
  let w = 0;
  let pct = 0;
  for (const m of f.matchAll(/productivity:?\s*\+(\d+)\s*%|\+(\d+)\s*%\s*productivity/gi))
    pct = Math.max(pct, Number(m[1] || m[2]));
  w += pct / 10;
  if (/extra goods|extra output|produces extra/i.test(f)) w += 3;
  if (/provides electricity/i.test(f)) w += 3;
  if (/bonus residents|provided needs|bonus supply/i.test(f)) w += 3;
  if (/income/i.test(f)) w += 2;
  if (/happiness/i.test(f)) w += 1.5;
  // Only a SAVING counts — "+75% workforce upkeep" is the item's price.
  if (/(workforce needed|maintenance cost):?\s*-\d|-\d+\s*%\s*workforce upkeep/i.test(f)) w += 1;
  return w || 0.5;
}

/** The items worth socketing here: score = buildings touched × itemWorth,
 *  rarity breaking ties. At most two per identical set of buildings, so one
 *  big farm line can't fill the whole list with its five rarity tiers. */
export function suggestItems(
  socket: ItemSocket,
  have: IslandThing[],
  placed: string[],
  limit = 5
): ItemSuggestion[] {
  const count = new Map<string, { name: string; n: number; kind?: string }>();
  for (const h of have) {
    if (!(h.n > 0)) continue;
    const k = bare(h.name);
    const was = count.get(k);
    if (was) was.n += h.n;
    else count.set(k, { name: h.name.replace(/\s*\([^)]*\)\s*$/, ""), n: h.n, kind: h.kind });
  }
  if (!count.size) return [];
  const taken = new Set(placed.map(norm));
  const out: ItemSuggestion[] = [];
  for (const item of socket.items) {
    if (taken.has(norm(item.n)) || !item.tgt) continue;
    const worth = itemWorth(item.fx);
    if (!worth) continue;
    const hit = new Map<string, { name: string; n: number }>();
    for (const t of item.tgt.split(", ")) {
      const k = norm(t);
      if (k === "all production buildings" || k === "residences") {
        const kind = k === "residences" ? "res" : "prod";
        for (const [ck, c] of count) if (c.kind === kind) hit.set(ck, c);
      } else {
        const c = count.get(k);
        if (c) hit.set(k, c);
      }
    }
    if (!hit.size) continue;
    const hits = [...hit.values()]
      .map(({ name, n }) => ({ name, n }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const touched = hits.reduce((s, h) => s + h.n, 0);
    const shown = hits.slice(0, 2).map((h) => (h.n > 1 ? `${h.n}× ` : "") + h.name);
    out.push({
      item,
      hits,
      touched,
      score: touched * worth,
      why: shown.join(", ") + (hits.length > 2 ? ` +${hits.length - 2} more` : ""),
    });
  }
  out.sort(
    (a, b) =>
      b.score - a.score ||
      (ITEM_RARITY_ORDER[b.item.r] ?? -1) - (ITEM_RARITY_ORDER[a.item.r] ?? -1) ||
      a.item.n.localeCompare(b.item.n)
  );
  const perSet = new Map<string, number>();
  const picked: ItemSuggestion[] = [];
  for (const s of out) {
    const key = s.hits.map((h) => h.name).sort().join("|");
    const seen = perSet.get(key) || 0;
    if (seen >= 2) continue;
    perSet.set(key, seen + 1);
    picked.push(s);
    if (picked.length >= limit) break;
  }
  return picked;
}
