// Socketed specialist items (M11b): who sits in which Trade Union / Town Hall /
// Harbourmaster's Office / Arctic Lodge / ship — the thing you forget between
// sessions and re-derive by clicking round the map.
//
// Rome uses the audited specialist catalogue. The upstream pack still
// supplies the patron descriptions and the two land socket labels.
// Unlike culture there is no set to complete: an island's sockets hold a
// handful of items out of a thousand, so the record is a placed-list per
// socket building per island (plus one per ship), picked from a datalist
// rather than ticked off chips.
import { targetNames, specialists, packName, enabled } from "./rome";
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
  requires?: number;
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
  requires?: number;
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
/** Build 167: the wiki's templates leave a space before commas and full stops
 *  ("Lobster , the building processes Sanga Cow . .") — tidy the effect line
 *  once, on load. The target line is left alone: suggestions match on it. */
const tidy = (fx?: string) =>
  fx?.replace(/\s+([,.;:])/g, "$1").replace(/\.(\s*\.)+/g, ".").replace(/\s{2,}/g, " ").trim();
export const ITEM_SOCKETS: ItemSocket[] = P.sockets.map((s) => ({
  ...s,
  items: s.items.map((i) => (i.fx ? { ...i, fx: tidy(i.fx) } : i)),
}));

export const ITEMS117_PACK = P117.pack;
export const ITEMS117_SOURCE = P117.source;
function verifiedItems(ship: boolean,packs=7): SocketItem[] {
  return specialists.filter(([,i]) => i.ship === ship && enabled(packs,i.p)).map(([,i]) => ({
    n:i.n, r:i.r, requires:i.p, dlc:i.p ? packName(i.p) : undefined,
    tgt:i.effects.length ? targetNames(i.effects[0][2],packs) || undefined : undefined,
    fx:i.effects.map(([mode,,target,fx],idx) => idx ? mode.split("/").slice(1).join(" · ") + " " + targetNames(target,packs) + " " + fx : fx).join(" · "),
  }));
}
const land = verifiedItems(false);
export const ITEM_SOCKETS_117: ItemSocket[] = [
  ...P117.sockets.map(s => ({ ...s, items:land })),
  { id:"ship", label:"Ship", noun:"specialist", items:verifiedItems(true) },
];
const filtered = new Map<string,SocketItem[]>();
export function eligibleSocket(s:ItemSocket, packs:number): ItemSocket {
  const key = s.id+"-"+packs;
  if(!filtered.has(key)) filtered.set(key,verifiedItems(s.id==="ship",packs));
  return {...s,items:filtered.get(key)!};
}
export const PATRONS: Patron[] = P117.patrons;

/** Rarity → sort/tint order; reuses the culture chips' rarity classes. The
 *  two ladders merge — shared names (Common, Rare…) keep 1800's index, and
 *  117's Mythic/Unique land after, which is exactly their power order. */
export const ITEM_RARITY_ORDER: Record<string, number> = Object.fromEntries(
  [...P.rarity, ...P117.rarity.filter((r) => !P.rarity.includes(r))].map((r, i) => [r, i])
);

/** Build 166: the game's own rarity colours, asked for by name ("use colour")
 *  — the one place hue is back after the black-and-white pass. The picker's
 *  rows and the placed chips' edge both read it. Quest / Character Item /
 *  Unique are kinds rather than steps, so they share one teal. */
export const RARITY_COLOR: Record<string, string> = {
  Common: "#8a8a8a",
  Uncommon: "#2e8b3d",
  Rare: "#2f6fd0",
  Epic: "#8a3fc0",
  Legendary: "#d98200",
  Mythic: "#c62828",
  Quest: "#00857a",
  "Character Item": "#00857a",
  Unique: "#00857a",
};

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

/** One thing on the island an item could touch. `kind` feeds the class
 *  targets that are about what a line IS rather than what it is called:
 *  "All Production Buildings" and "Residences". */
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
const unsuffixed = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, "");
/** The comparison key. The wiki's item cards and the inventory spell the same
 *  building differently — Bootmakers / Bootmaker's, Saltpetre / Saltpeter
 *  Works, Lumberjacks' Huts / Lumberjack's Hut, Oil Lamp / Oil Lamps Factory —
 *  so both sides lose apostrophes and each word's plural s before they meet. */
const stem = (s: string) =>
  norm(unsuffixed(s))
    .replace(/[’']/g, "")
    .replace(/saltpetre/g, "saltpeter")
    .split(/\s+/)
    .map((w) => w.replace(/s$/, ""))
    .join(" ");

// --- building groups (build 144) -------------------------------------------
// "All Cloth Industries", "All Mountain Mines"… The pack teaches these itself:
// nearly every item that names a group ALSO lists that group's buildings in
// the same target line, so those already match by name. What is left are the
// targets that are a group name and nothing else, resolved by three rules, in
// order, none of them a guess:
//  1. the name minus "All" IS a building ("All Clay Pits" → Clay Pit);
//  2. …or a family prefix in the inventory ("All Orchards" → "Orchard: Jam",
//     likewise Chemical Plants, Artisan's Workshops, Assembly Lines);
//  3. …or it is spelled out in ROLLUP below, as other groups whose members
//     the pack lists (read off the items that name exactly that one group).
// Region-wide production ("All Arctic Production Buildings") needs the
// island's region. Anything else — All Skyscrapers, Harbour Buildings, All
// Buildings — still matches nothing: no pack says what belongs.
const isGroup = (t: string) => /^all /i.test(t);
const groupBase = (t: string) => stem(t.replace(/^all\s+/i, ""));

/** Group → member stems, learned from the items that name that one group. */
function learnGroups(socket: ItemSocket): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const it of socket.items) {
    const ts = (it.tgt || "").split(", ");
    const groups = ts.filter(isGroup);
    if (groups.length !== 1) continue;
    const members = ts.filter((t) => !isGroup(t)).map(stem);
    if (!members.length) continue;
    const key = groupBase(groups[0]);
    const was = out.get(key);
    // Intersection: one item restricted to part of a group mustn't shrink it,
    // but a stray extra on one card mustn't grow it either — the cards that
    // agree define it.
    out.set(key, was ? new Set(members.filter((m) => was.has(m))) : new Set(members));
  }
  return out;
}
const LEARNED = new WeakMap<ItemSocket, Map<string, Set<string>>>();
const learned = (s: ItemSocket) => {
  let g = LEARNED.get(s);
  if (!g) LEARNED.set(s, (g = learnGroups(s)));
  return g;
};

/** A bare group name that is the sum of groups the pack does spell out. The
 *  wiki's "Crop Farm" category lists Old and New World crops only, so
 *  Enbesa's stay out. */
const ROLLUP: Record<string, string[]> = {
  "crop farm": ["old world crop farm", "new world crop farm"],
};

/** The island's region tag in the words item cards use. */
const REGION_WORDS: Record<string, string> = {
  ow: "old world",
  ct: "old world",
  nw: "new world",
  ar: "arctic",
  en: "enbesan",
};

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
  limit = 5,
  /** The island's region tag ("ow", "ar"…), for region-wide groups. */
  region = "",
  /** Rows allowed per identical set of buildings (tests lift it to see all). */
  perSetCap = 2
): ItemSuggestion[] {
  type Have = { name: string; n: number; kind?: string };
  const count = new Map<string, Have>();
  for (const h of have) {
    if (!(h.n > 0)) continue;
    const k = stem(h.name);
    const was = count.get(k);
    if (was) was.n += h.n;
    else count.set(k, { name: unsuffixed(h.name), n: h.n, kind: h.kind });
  }
  if (!count.size) return [];
  const groups = learned(socket);
  const here = REGION_WORDS[region] || "";
  /** Everything on the island one target phrase reaches. */
  const reach = (t: string): [string, Have][] => {
    const k = stem(t);
    if (k === "all production building" || k === "residence") {
      const kind = k === "residence" ? "res" : "prod";
      return [...count].filter(([, c]) => c.kind === kind);
    }
    const exact = count.get(k);
    if (exact) return [[k, exact]];
    // Group-style targets: "All …" always, and the pack's bare plurals
    // ("Crop Farms", "Shipyards") fall through the same three rules.
    const base = groupBase(t);
    if (here && base === `${here} production building`)
      return [...count].filter(([, c]) => c.kind === "prod");
    const one = count.get(base);
    if (one) return [[base, one]];
    const family = [...count].filter(([ck]) => ck.startsWith(base + ":"));
    if (family.length) return family;
    const out: [string, Have][] = [];
    for (const g of ROLLUP[base] || [])
      for (const m of groups.get(g) || []) {
        const c = count.get(m);
        if (c) out.push([m, c]);
      }
    return out;
  };
  const taken = new Set(placed.map(norm));
  const out: ItemSuggestion[] = [];
  for (const item of socket.items) {
    if (taken.has(norm(item.n)) || !item.tgt) continue;
    const worth = itemWorth(item.fx);
    if (!worth) continue;
    const hit = new Map<string, { name: string; n: number }>();
    for (const t of item.tgt.split(", ")) for (const [k, c] of reach(t)) hit.set(k, c);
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
    if (seen >= perSetCap) continue;
    perSet.set(key, seen + 1);
    picked.push(s);
    if (picked.length >= limit) break;
  }
  return picked;
}

// --- input swaps (build 183) -----------------------------------------------
// "Replaced Input · Instead of Cotton Fabric, the building processes Wool."
// Asked for as "the fur dealer is not showing the costume designer option":
// an item that changes WHAT a building eats changes what the island is short
// of, so the ledger has to know. Read off the effect line, nothing typed by
// hand. "A and B → C and D" swaps in order (Master Craftsman Franke); an
// "A or B" card is skipped — it does not say which the building held.
export interface InputSwap {
  item: string;
  rarity: string;
  /** The socket building's name ("Trade Union"). */
  socket: string;
  /** Building names as the card spells them. */
  buildings: string[];
  from: string[];
  to: string[];
}
const SWAPS = new Map<Game, InputSwap[]>();
export function inputSwaps(game: Game): InputSwap[] {
  const had = SWAPS.get(game);
  if (had) return had;
  const out: InputSwap[] = [];
  for (const socket of islandSockets(game))
    for (const it of socket.items) {
      if (!it.fx || !it.tgt) continue;
      for (const m of it.fx.matchAll(/Instead of ([^·]+?), the building processes ([^·.]+?)\s*\./g)) {
        if (/ or /.test(m[1]) || / or /.test(m[2])) continue;
        const from = m[1].split(" and ").map((x) => x.trim());
        const to = m[2].split(" and ").map((x) => x.trim());
        if (from.length !== to.length) continue;
        out.push({ item: it.n, rarity: it.r, socket: socket.label, buildings: it.tgt.split(", "), from, to });
      }
    }
  SWAPS.set(game, out);
  return out;
}

/** Build 216: an input swap typed by hand, for a specialist the pack does not
 *  list (or lists without saying what it swaps). Rides `islandItems` under a
 *  pseudo-socket, like deposits: rows "Bakery|Flour>Grain". */
export const SWAP_SOCKET = "swaps";
export const swapRow = (building: string, from: string, to: string) => `${building}|${from}>${to}`;
export function manualSwaps(
  placed: Record<string, string[]> | undefined
): { row: string; building: string; from: string; to: string }[] {
  const out = [];
  for (const row of placed?.[SWAP_SOCKET] || []) {
    const m = row.match(/^(.+)\|(.+)>(.+)$/);
    if (m) out.push({ row, building: m[1], from: m[2], to: m[3] });
  }
  return out;
}

/** Build 216: every item, in any of the island's socket buildings, that names
 *  this building — the list a building's own popover offers. Best first. */
export function itemsTouching(
  game: Game, building: string, region = "", packs=0
): { socket: ItemSocket; item: SocketItem }[] {
  return islandSockets(game)
    .map(s=>game==="anno117"?eligibleSocket(s,packs):s)
    .flatMap((socket) =>
      suggestItems(socket, [{ name: building, n: 1, kind: "prod" }], [], Infinity, region, Infinity)
        .map(({ item }) => ({ socket, item })))
    .sort((a, b) =>
      (ITEM_RARITY_ORDER[b.item.r] ?? -1) - (ITEM_RARITY_ORDER[a.item.r] ?? -1) || a.item.n.localeCompare(b.item.n));
}

/** What the items FITTED on an island (`islandItems[island]`, socket id →
 *  names) swap: building → { input (lower case) → what it eats instead }.
 *  Undefined when nothing fitted swaps anything. Items are pooled per island,
 *  so a fitted item is taken to reach every building it names. */
export function placedSwaps(
  game: Game, placed: Record<string, string[]> | undefined
): ((building: string) => Record<string, string> | undefined) | undefined {
  if (!placed) return undefined;
  const ids = new Set(islandSockets(game).map((s) => s.id));
  const names = new Set(Object.entries(placed).flatMap(([id, ns]) => (ids.has(id) ? ns.map(norm) : [])));
  const by = new Map<string, Record<string, string>>();
  // Build 216: a swap typed by hand comes first — it is what the player saw.
  for (const m of manualSwaps(placed)) {
    const map = by.get(stem(m.building)) ?? {};
    map[m.from.toLowerCase()] ??= m.to;
    by.set(stem(m.building), map);
  }
  for (const sw of inputSwaps(game)) {
    if (!names.has(norm(sw.item))) continue;
    for (const b of sw.buildings) {
      const k = stem(b);
      const map = by.get(k) ?? {};
      sw.from.forEach((f, i) => (map[f.toLowerCase()] ??= sw.to[i]));
      by.set(k, map);
    }
  }
  return by.size ? (building) => by.get(stem(building)) : undefined;
}

/** Items NOT yet fitted that would stop one of `buildings` eating `good` —
 *  the alternative to shipping it in. Lowest level first. */
export function swapOptions(
  game: Game, good: string, buildings: string[], placed?: Record<string, string[]>
): { item: string; socket: string; building: string; to: string }[] {
  const have = new Map(buildings.map((b) => [stem(b), unsuffixed(b)]));
  const fitted = new Set(Object.values(placed || {}).flat().map(norm));
  const g = good.toLowerCase();
  return inputSwaps(game)
    .filter((sw) => !fitted.has(norm(sw.item)))
    .flatMap((sw) => {
      const i = sw.from.findIndex((f) => f.toLowerCase() === g);
      const b = sw.buildings.map((x) => have.get(stem(x))).find(Boolean);
      return i >= 0 && b ? [{ sw, building: b, to: sw.to[i] }] : [];
    })
    .sort((a, b) => (ITEM_RARITY_ORDER[a.sw.rarity] ?? 99) - (ITEM_RARITY_ORDER[b.sw.rarity] ?? 99))
    .map(({ sw, building, to }) => ({ item: sw.item, socket: sw.socket, building, to }));
}
