import { farmSeed, woodAshCoverage, withWoodAsh, type plannedSeeds } from "./seeds";
// Island production ledger (M3): maps the island inventory's building names
// back to the goods they produce and sums, per island, what its ticked
// buildings make and what those buildings' own chains consume — in t/min at
// base rates (100% productivity). Silos and electricity are bolt-on counters
// on the item: `CheckItem.s` = how many of the line's farms have a silo (×2
// cycles plus the 1800 third-cycle bonus, SILO_FEED t/min of feed each), `CheckItem.e` = how many are powered
// (×2, Old World only, no feed).
//
// Building names repeat across regions (Lumberjack's Hut exists in three).
// Where the rate is identical the entries are merged — the goods share a
// display name too, so the ledger can't tell them apart and doesn't need to.
// Where the rate differs (Cattle Farm: Old World 0.5, New World 1.0) the
// non-Old-World building gets its own region-suffixed entry.
//
// M10: one index per game. 1800's is built exactly as before; every other
// game's is derived from its `Dataset` (M12) — the same seam the calculator
// reads — where `recipe()` already resolves a producer per region with its
// OWN inputs (Leather, Amphorae and Tiles take different ingredients in
// Latium and Albion, so inputs cannot be read off the good the way 1800
// allows).
//
// 117's modifiers land on the variant, not the good. Its Silo is the same deal
// as 1800's (×2 output, feed per silo per minute) but only three buildings take
// one, and that is a fact about the building. Its Coal fuel has no 1800
// counterpart: a fuel-burning building eats Coal per minute of RUN time whatever
// it makes, so it is a consumption edge of its own rather than a rate modifier.
import { knownSpecialist, normalRun, trackerPlan } from "./rome";
import { lifestyleOpen, localGood } from "./lifestyle";
import { CATLBL, GOODCAT, GOODS, SILO, SILO_FEED } from "./data";
import { datasetFor, DATASETS, type Dataset, type DatasetState } from "./dataset";
import { DEFAULT_STATE, popTargets, type CalcState } from "./engine";
import { GAMES, GAME_CONTENT, type Game } from "./games";
import type { CheckItem } from "./store";

interface Variant {
  good: string; // produced good id
  rate: number; // t/min per building at base productivity, WITHOUT silo
  inputs: { good: string; qty: number }[]; // this producer's own chain
  moduleFactor?: number;
  silo?: boolean; // legacy "(silo)" name — implies the silo is fitted
  /** Feed good id when this building can take a silo, else undefined. */
  siloFeed?: string;
  /** Burns the game's fuel good while running (117's Coal). */
  fuel?: boolean;
}

interface Index {
  variants: Map<string, Variant>; // key: lowercased building name
  names: string[]; // display-form names, for the datalist
  primaryName: Record<string, string>; // good id -> its building's entry name
  // `${goodId}|${region}` -> entry name, for games where the producer varies by
  // region. Albion's Leather building is ALSO called "Tannery" but takes
  // different inputs, so it is registered as "Tannery (Albion)" — the entry
  // name cannot be derived from the building name alone.
  regionName: Map<string, string>;
  // good display name -> the building that makes it (first = Old World
  // preferred), so a deficit can be phrased as "build N× Grain Farm".
  producer: Record<string, { building: string; rate: number }>;
  // The same, per region: `${good display name}|${region}`. The New World's
  // Cattle Farm makes twice what the Old World's does, so the same Beef gap
  // needs half as many farms there — and the region-suffixed name. Islands
  // with no 🌍 tag fall back to `producer`.
  producerAt: Map<string, { building: string; rate: number }>;
  // Entry name -> every region that building exists in. Merged names collect
  // all their regions (Lumberjack's Hut = OW+NW+Arctic), so a region-filtered
  // datalist still offers them everywhere they're real.
  nameRegions: Map<string, Set<number>>;
  goodName: (goodId: string) => string;
  /** Is this good an end product (it has a pop tier: a need, want or
   *  construction material) rather than a chain intermediate? */
  finalGood: (goodId: string) => boolean;
  /** What residents want this good FOR, by DISPLAY name (build 137) — 1800's
   *  need/want/lifestyle, 117's four supply bands, lowest any tier assigns.
   *  Null means no resident eats it, which together with `finalGood` is the
   *  whole distinction: final and uneaten is a construction material, which
   *  can wait; uneaten and not final is a chain intermediate.
   *
   *  Keyed by name rather than id for the same reason `finals` is — rows merge
   *  regional twins (wood/wood_nw are both "Wood"), and twins agree on this. */
  goodCat: (name: string) => number | null;
  /** That category in words, for saying so out loud. */
  catLabel: (cat: number) => string;
  /** t/min of feed one fitted silo eats. */
  siloFeedRate: number;
  /** Good every fuel-burning building consumes, or null (1800 has none — its
   *  coal source is a rate modifier on the good, not an input edge). */
  fuelGood: string | null;
  /** t/min of fuel one burning building eats while it runs. */
  fuelPerMin: number;
  options: string[];
}

type IndexCore = Omit<
  Index,
  | "goodName"
  | "finalGood"
  | "goodCat"
  | "catLabel"
  | "siloFeedRate"
  | "fuelGood"
  | "fuelPerMin"
  | "options"
>;

/** name -> lowest category any tier puts the good in, over a whole pack. */
function catsByName(
  goods: Record<string, { name: string }>,
  goodCat: Record<string, number>
): Map<string, number> {
  const out = new Map<string, number>();
  for (const id in goodCat) {
    const nm = goods[id]?.name;
    if (!nm) continue;
    const cur = out.get(nm);
    out.set(nm, cur === undefined ? goodCat[id] : Math.min(cur, goodCat[id]));
  }
  return out;
}

function emptyIndex(): IndexCore {
  return {
    variants: new Map(),
    names: [],
    primaryName: {},
    regionName: new Map(),
    producer: {},
    producerAt: new Map(),
    nameRegions: new Map(),
  };
}

function build1800(): Index {
  const ix = emptyIndex();
  const noteRegion = (name: string, region: number) => {
    const k = name.toLowerCase();
    let s = ix.nameRegions.get(k);
    if (!s) ix.nameRegions.set(k, (s = new Set()));
    s.add(region);
  };
  const notePro = (good: string, region: number, building: string, rate: number) => {
    const k = `${good}|${region}`;
    if (!ix.producerAt.has(k)) ix.producerAt.set(k, { building, rate });
  };
  const register = (name: string, v: Variant, hidden = false): boolean => {
    const k = name.toLowerCase();
    if (ix.variants.has(k)) return false;
    ix.variants.set(k, v);
    if (!hidden) ix.names.push(name);
    return true;
  };

  // Old World first so it owns contested plain names.
  for (const g of Object.values(GOODS).sort(
    (a, b) => a.region - b.region || a.name.localeCompare(b.name)
  )) {
    // Keep exact cycle rates in the ledger. Three 90-second canneries
    // use exactly 2 Iron and 2 Goulash per minute, not 2.000001.
    const rate = 60 / g.time;
    const clash = ix.variants.get(g.building.toLowerCase());
    const name = clash && clash.rate !== rate ? `${g.building} (${g.regionName})` : g.building;
    // 1800's silo is a fact about the GOOD (SILO's animals), so every building
    // that makes one — primary or alt — can take a silo.
    const siloFeed = SILO[g.id] || undefined;
    if (register(name, { good: g.id, rate, inputs: g.inputs, siloFeed }))
      ix.primaryName[g.id] = name;
    noteRegion(name, g.region);
    if (!ix.producer[g.name]) ix.producer[g.name] = { building: name, rate };
    notePro(g.name, g.region, name, rate);
    for (const a of g.alts) {
      register(a.building, { good: g.id, rate: 60 / a.time, inputs: g.inputs, siloFeed });
      noteRegion(a.building, g.region);
    }
  }
  // Legacy "(silo)" names — silos are a bolt-on toggle on the row now, so these
  // are hidden from the datalist but still parsed for items saved before the
  // change (and un-migrated sync blobs).
  for (const gid in SILO) {
    const base = ix.primaryName[gid];
    if (!base || !GOODS[SILO[gid]]) continue;
    const bv = ix.variants.get(base.toLowerCase())!;
    const name = base.endsWith(")") ? base.replace(/\)$/, ", silo)") : `${base} (silo)`;
    register(
      name,
      { good: gid, rate: bv.rate, inputs: bv.inputs, silo: true, siloFeed: SILO[gid] },
      true
    );
  }

  // Hacienda modules (Seeds of Change). A hacienda grows and brews things a New
  // World island otherwise can't — Old World crops included — and each recipe
  // is its own building in the build menu, so they are their own entries rather
  // than the plain farms with the New World added: the hacienda version is the
  // only one you can put up over there. Rates are the wiki's production cycles.
  // Every farm matches its non-hacienda twin; two of the breweries do NOT —
  // hacienda schnapps runs at half the Old World distillery's speed, and
  // hacienda beer is brewed from Grain and Corn rather than Hops and Malt.
  // Hot Sauce and Atole exist only as hacienda recipes and are already in
  // data.json under their hacienda names.
  const HACIENDA: { name: string; good: string; rate: number; inputs: string[] }[] = [
    { name: "Hacienda Sugar Cane Farm", good: "sugar_cane", rate: 2, inputs: [] },
    { name: "Hacienda Corn Farm", good: "corn", rate: 1, inputs: [] },
    { name: "Hacienda Coffee Farm", good: "coffee_beans", rate: 1, inputs: [] },
    { name: "Hacienda Caoutchouc Plantation", good: "caoutchouc", rate: 1, inputs: [] },
    { name: "Hacienda Cocoa Farm", good: "cocoa", rate: 1, inputs: [] },
    { name: "Hacienda Potato Farm", good: "potatoes", rate: 2, inputs: [] },
    { name: "Hacienda Spice Farm", good: "spices", rate: 1, inputs: [] },
    { name: "Hacienda Grain Farm", good: "grain", rate: 1, inputs: [] },
    { name: "Hacienda Rum Distillery", good: "rum", rate: 2, inputs: ["wood_nw", "sugar_cane"] },
    { name: "Hacienda Beer Brewery", good: "beer", rate: 1, inputs: ["grain", "corn"] },
    { name: "Hacienda Schnapps Distillery", good: "schnapps", rate: 1, inputs: ["potatoes"] },
  ];
  for (const h of HACIENDA) {
    register(h.name, {
      good: h.good,
      rate: h.rate,
      inputs: h.inputs.map((good) => ({ good, qty: 1 })),
    });
    noteRegion(h.name, 2);
    // Only where the New World has no other source: Corn already has its own
    // farm there, but Potatoes, Grain and Spices arrive by hacienda alone, so a
    // gap on a New World island should name the hacienda module.
    const g = GOODS[h.good];
    if (g) notePro(g.name, 2, h.name, h.rate);
  }

  // Build 181 — a coal shortage asks for a Coal Mine, not a Charcoal Kiln
  // (asked for: "sewing machines use coal not a kiln"). The kiln is the
  // data's first-listed maker, but the mine is what a steel chain is built
  // on; where no mine can go (New World, Arctic) the kiln rows below stand.
  const PREFER: Record<string, string> = { coal: "Coal Mine" };
  for (const [gid, building] of Object.entries(PREFER)) {
    const g = GOODS[gid], v = ix.variants.get(building.toLowerCase());
    if (!g || !v) continue;
    ix.producer[g.name] = { building, rate: v.rate };
    ix.producerAt.set(`${g.name}|${g.region}`, { building, rate: v.rate });
  }

  // Buildings you can also put up outside their good's home region — the index
  // works the region out from the good (Coal is Old World, so the kiln was too)
  // and that hides real options. The kiln is buildable in the New World with
  // Empire of the Skies or New World Rising, and in the Arctic (The Passage)
  // where it is what feeds the heaters.
  const ALSO_IN: Record<string, number[]> = { "Charcoal Kiln": [2, 4] };
  for (const [name, regions] of Object.entries(ALSO_IN)) {
    const v = ix.variants.get(name.toLowerCase());
    for (const r of regions) {
      noteRegion(name, r);
      const g = v && GOODS[v.good];
      if (v && g) notePro(g.name, r, name, v.rate);
    }
  }

  return {
    ...ix,
    goodName: (id) => GOODS[id]?.name ?? id,
    finalGood: (id) => !!GOODS[id]?.isFinal,
    goodCat: ((cats) => (nm: string) => cats.get(nm) ?? null)(catsByName(GOODS, GOODCAT)),
    catLabel: (c) => CATLBL[c]?.[0] ?? "",
    siloFeedRate: SILO_FEED,
    fuelGood: null,
    fuelPerMin: 0,
    options: [...ix.names].sort(),
  };
}

/** Any game with a data pack gets its index from the game's `Dataset` — no
 *  code here to add for a new game. `recipe()` resolves a producer exactly the
 *  way the calculator planning in that region would, so the ledger and the
 *  calculator can never disagree; silo, fuel and the feed/fuel rates all ride
 *  the same object. Assumes the pack's region ids are single bits of the
 *  goods' `region` bitmask (117: 1 Latium / 2 Albion) — the M12 contract for
 *  new packs, since a producer has to be resolvable per region. */
function buildFromDataset(D: Dataset): Index {
  const ix = emptyIndex();
  const noteRegion = (name: string, region: number) => {
    const k = name.toLowerCase();
    let s = ix.nameRegions.get(k);
    if (!s) ix.nameRegions.set(k, (s = new Set()));
    s.add(region);
  };
  const register = (name: string, v: Variant): boolean => {
    const k = name.toLowerCase();
    if (ix.variants.has(k)) return false;
    ix.variants.set(k, v);
    ix.names.push(name);
    return true;
  };
  // A state pinned to one region, which is all recipe() reads beyond the id.
  const stateIn = (region: number): DatasetState => ({
    game: D.game,
    regionFilter: region,
    coalTime: DEFAULT_STATE.coalTime,
    lifestyle: false,
    pop: {},
  });

  // Ascending region order, so the first region owns contested plain names —
  // Latium before Albion, mirroring 1800's Old World preference. Where two
  // regions' producers share a name but differ in rate or chain, the later
  // one is region-suffixed; where they agree entirely, the entries merge.
  for (const r of Object.keys(D.regions)
    .map(Number)
    .sort((a, b) => a - b)) {
    const st = stateIn(r);
    for (const g of Object.values(D.goods)
      .filter((gd) => gd.region & r)
      .sort((a, b) => a.name.localeCompare(b.name))) {
      // Every producer buildable here, the calculator's pick first — a good
      // gathered from a deposit (117's Obsidian) has none and registers
      // nothing: there is no building to count.
      for (const rec of D.recipes(st, g.id)) {
        const clash = ix.variants.get(rec.building.toLowerCase());
        const sameChain =
          clash &&
          clash.good === g.id && clash.rate === rec.rate &&
          JSON.stringify(clash.inputs) === JSON.stringify(rec.inputs);
        const name = clash && !sameChain ? `${rec.building} (${D.regions[r]})` : rec.building;
        const v: Variant = {
          good: g.id,
          rate: rec.rate,
          inputs: rec.inputs,
          moduleFactor: rec.moduleFactor,
          siloFeed: rec.siloFeed ?? undefined,
          fuel: rec.fuel || undefined,
        };
        if (register(name, v) && !ix.primaryName[g.id]) ix.primaryName[g.id] = name;
        // Remember the entry per region, so a plan built in Albion seeds the
        // Albion entry rather than the primary (Latium) one.
        ix.regionName.set(`${g.id}|${r}`, name);
        noteRegion(name, r);
        if (!ix.producer[g.name]) ix.producer[g.name] = { building: name, rate: rec.rate };
        const k = `${g.name}|${r}`;
        if (!ix.producerAt.has(k)) ix.producerAt.set(k, { building: name, rate: rec.rate });
      }
    }
  }

  return {
    ...ix,
    goodName: (id) => D.goods[id]?.name ?? id,
    finalGood: (id) => !!D.goods[id]?.isFinal,
    goodCat: ((cats) => (nm: string) => cats.get(nm) ?? null)(catsByName(D.goods, D.goodCat)),
    catLabel: (c) => D.catLabels[c]?.[0] ?? "",
    siloFeedRate: D.siloFeedRate,
    fuelGood: D.fuelGood,
    fuelPerMin: D.fuelPerMin,
    options: [...ix.names].sort(),
  };
}

// One index per game. 1800's build stays bespoke for good — its legacy
// "(silo)" entry names, hacienda modules and ALSO_IN regions predate the
// dataset and exist in no pack; everything since reads its Dataset.
const INDEX = Object.fromEntries(
  GAMES.map((g) => [g.id, g.id === "anno1800" ? build1800() : buildFromDataset(datasetFor({game:g.id,rome:{packs:7}}))])
) as Record<Game, Index>;

const ix = (game: Game = "anno1800") => INDEX[game];

// ------------------------------------------------- taught recipes (M13)

/** A production fact typed in as the player learns it from the game — for
 *  games that ship NO data pack (the four Tracker-only Annos). There are no
 *  pack ids to key on, so the good's display name IS its id (`goodName` in
 *  the taught index is identity), and inputs follow the packs' one-ton-per-
 *  ton convention. `building` matches the inventory entry by name, exactly
 *  like a pack building. */
export interface UserRecipe {
  building: string;
  /** Display name of the good it makes. */
  good: string;
  /** Seconds one production cycle takes — what the game shows on the tile. */
  time: number;
  /** Tons per cycle (default 1). */
  amount?: number;
  /** Display names of the goods it eats, one ton each per ton made. */
  inputs?: string[];
}

/** t/min a taught recipe works out to, rounded the way the packs round. */
export function userRate(r: UserRecipe): number {
  return r.time > 0 ? Math.round((((r.amount ?? 1) * 60) / r.time) * 1e6) / 1e6 : 0;
}

/** An index built purely from taught rows. Every entry is registered in ALL
 *  of the game's regions — the player is the region rule here, and hiding a
 *  taught building from a tagged island's datalist would just look broken. */
function buildTaught(game: Game, rows: UserRecipe[]): Index {
  const ixc = emptyIndex();
  const regions = Object.values(GAME_CONTENT[game].regionNum);
  for (const r of rows) {
    const name = r.building.trim();
    const good = r.good.trim();
    const rate = userRate(r);
    const k = name.toLowerCase();
    if (!name || !good || rate <= 0 || ixc.variants.has(k)) continue;
    ixc.variants.set(k, {
      good,
      rate,
      inputs: (r.inputs ?? [])
        .map((g) => g.trim())
        .filter(Boolean)
        .map((g) => ({ good: g, qty: 1 })),
    });
    ixc.names.push(name);
    if (!ixc.primaryName[good]) ixc.primaryName[good] = name;
    if (!ixc.producer[good]) ixc.producer[good] = { building: name, rate };
    for (const rn of regions) {
      let s = ixc.nameRegions.get(k);
      if (!s) ixc.nameRegions.set(k, (s = new Set()));
      s.add(rn);
      if (!ixc.producerAt.has(`${good}|${rn}`))
        ixc.producerAt.set(`${good}|${rn}`, { building: name, rate });
    }
  }
  return {
    ...ixc,
    goodName: (id) => id,
    finalGood: () => false,
    // A taught game has no population tables, so nothing can be said about
    // what a good is FOR — and a guess would be worse than silence.
    goodCat: () => null,
    catLabel: () => "",
    siloFeedRate: 0,
    fuelGood: null,
    fuelPerMin: 0,
    options: [...ixc.names].sort(),
  };
}

// Rebuilds are keyed on the rows' JSON so render-time calls are effectively
// free; per game, so switching games never sheds another game's teaching.
const taughtSig: Partial<Record<Game, string>> = {};

/** Point a PACKLESS game's ledger index at the save's taught recipes (M13).
 *  Called by the store provider on every render, so everything downstream —
 *  datalists, `itemGood`, `islandLedger`, trade — sees the taught buildings
 *  with no further wiring. A game WITH a pack ignores this entirely: its
 *  numbers are canonical, and teaching is for filling the void, not
 *  overriding the packs. */
export function teachRecipes(game: Game, rows: UserRecipe[]): void {
  if (DATASETS[game].hasCalc) return;
  const sig = JSON.stringify(rows);
  if (taughtSig[game] === sig) return;
  taughtSig[game] = sig;
  INDEX[game] = buildTaught(game, rows);
}

/** Every building name the inventory understands, for the datalist. */
export function buildingOptions(game: Game = "anno1800"): string[] {
  return ix(game).options;
}

/** Datalist names for one region — 1800: 1 OW, 2 NW, 4 Arctic, 5 Enbesa;
 *  117: 1 Latium, 2 Albion. An island with no region set gets the full list. */
export function buildingOptionsFor(region?: number, game: Game = "anno1800"): string[] {
  const I = ix(game);
  if (!region) return I.options;
  return I.options.filter((n) => I.nameRegions.get(n.toLowerCase())?.has(region));
}

/** Never offer a checklist action outside the region's own building picker. */
export function canBuildHere(building: string, region: number, game: Game): boolean {
  return !region || !!ix(game).nameRegions.get(building.toLowerCase())?.has(region);
}

/** Irrigated pastures add one base cycle per cycle without consuming feed. */
export function irrigationCapable(name: string, game: Game = "anno1800") {
  return game === "anno1800" && /^(sanga|goat) farm( \(silo\))?$/i.test(name.trim());
}

/** Can this inventory item take a silo module? Animal farms in both games —
 *  1800's SILO goods, and 117's Sheep Farm / Pig Farm / Horse Breeder. */
export function siloCapable(itemName: string, game: Game = "anno1800"): boolean {
  const v = ix(game).variants.get(itemName.trim().toLowerCase());
  return !!v && !v.silo && !!v.siloFeed;
}

/** Farms take no power in the game — their boosts are silos, fertiliser and
 *  tractors — so the chip stays off field growers, livestock, fisheries and
 *  hacienda buildings, which the pack only knows by name. The dataset rules
 *  stay good-based (the calculator's over-broad electricity contract); this
 *  name test is the ledger's own refinement on top. */
const FARMISH =
  /\b(farm|plantation|orchard|vineyard|pasture|garden|apiary|fishery|hunting|whaling)\b|^(hacienda |saltpeter works)/i;

/** How can this inventory item be powered? "elec" is the calculator's
 *  `electrifiable` rule verbatim (1800's Old World, nothing in 117); "fuel"
 *  is the dataset's `fuelStation` rule (New World Rising's ⛽, the same ×2,
 *  Tracker-only — the legacy calculator predates the DLC). Farms: never. */
export function powerKind(
  itemName: string,
  game: Game = "anno1800"
): "elec" | "fuel" | null {
  const n = itemName.trim().toLowerCase();
  const v = ix(game).variants.get(n);
  if (!v || FARMISH.test(n)) return null;
  if (DATASETS[game].electrifiable(v.good)) return "elec";
  if (DATASETS[game].fuelStation?.(v.good)) return "fuel";
  return null;
}

/** Can this inventory item be powered at all (electricity or fuel station)?
 *  The ledger's ×2 maths is identical for both. */
export function elecCapable(itemName: string, game: Game = "anno1800"): boolean {
  return powerKind(itemName, game) !== null;
}

/** The inventory item name for a produced good — the ledger's own entry, so a
 *  seeded line parses straight back into the ledger (region-suffixed where the
 *  rates or the inputs differ, e.g. "Cattle Farm (New World)", "Tannery
 *  (Albion)"). Pass the region a 117 plan is built in; 1800 has no per-region
 *  producers, so it ignores the argument. */
export function itemNameForGood(
  goodId: string,
  game: Game = "anno1800",
  region = 0
): string | null {
  const I = ix(game);
  if (region) {
    const byRegion = I.regionName.get(`${goodId}|${region}`);
    if (byRegion) return byRegion;
  }
  return I.primaryName[goodId] ?? null;
}

/** Good id an inventory item name produces, or null if it's not a building
 *  the calculator knows (landmark chips, free-text items). */
export function itemGood(itemName: string, game: Game = "anno1800"): string | null {
  return ix(game).variants.get(itemName.trim().toLowerCase())?.good ?? null;
}

export type GrainUse = { building: string; count: number; tpm: number; silo?: boolean; planned?: boolean };

export interface LedgerRow {
  seedPercent?: number;
  grainUses?: GrainUse[];
  /** Actual production inputs after specialist substitutions, including silo feed. */
  inputs?: string[];
  dockIn?: number;
  dockOut?: number;
  name: string; // good display name (regions merged: Wood is Wood)
  produced: number; // t/min made by ticked buildings
  used: number; // t/min consumed by ticked buildings (inputs + silo feed)
  net: number;
  // How much of `used` is residents eating (M8) — the 👥 counts × per-resident
  // need rates. Absent when no residents consume this good here.
  res?: number;
  /** Tier and effective headcount used to price each resident need. */
  consumers?: { tier: string; count: number; tpm: number }[];
  // End product (pop need/want or construction material) rather than a chain
  // intermediate — the UI dims these so the rows that should balance to 0
  // stand out. A final can still be consumed locally (Soap → shampoo).
  final?: boolean;
  // Set when net is negative: how many of the good's producer (or equivalent)
  // would cover the shortfall. 5 silo farms × 0.2 feed = 1× Grain Farm.
  fix?: { building: string; count: number };
  // Trade (build 96): what arrives from / departs to other islands, with the
  // t/min actually moved. Amounts are allocated by applyTrade; a covered
  // deficit's numbers move too (imports count into `produced`, exports into
  // `used`), so net keeps meaning makes − uses.
  imp?: { from: string; tpm: number }[];
  exp?: { to: string; tpm: number }[];
  // What residents want it for (build 137): 1800's need/want/lifestyle, 117's
  // supply band — lowest any tier assigns. Absent means no resident eats it,
  // which is the distinction that matters when a run can't carry everything:
  // `final` without `cat` is a construction material, and a building that
  // waits costs you time, not population.
  cat?: number;
  /** That category in this game's own words ("need", "want", "basic"…). */
  catLbl?: string;
  // Bought in from off the map (build 132) — a Docklands contract or any
  // supply that isn't one of the player's own islands. Set by
  // applyExternalTrade from the island's ticked goods: the deficit is
  // someone else's problem, so no `fix` is priced and suggestTrades stops
  // offering the good. The row and its numbers stay as they are — the
  // shortfall is real, it just isn't news.
  traded?: boolean;
}

/** The flows applyTrade reads: explicit links (ticked on a ledger row) and
 *  ship routes, which imply the same when from/to/cargo are all filled in. */
export interface TradeFlow {
  a7sVia?: { carrier: string; title: string };
  good: string;
  from: string;
  to: string;
  /** Cap: at most this many t/min ride the link (both passes together).
   *  Absent means uncapped — the link takes whatever is spare. 0 is a real
   *  cap: the link stands but ships nothing, keeping the surplus home. */
  tpm?: number;
  /** Build 186: "make it on <from>". The destination's WHOLE shortage becomes
   *  demand on the source, spare or not — so the build task is the source's. */
  make?: boolean;
}

/** "Build N× X" for a deficit, priced in the island's own region. */
function priceFix(
  I: Index,
  name: string,
  region: number,
  deficit: number,
  seedPercent = 100,
  seeds?: ReturnType<typeof plannedSeeds>
): LedgerRow["fix"] {
  const pr = (region ? I.producerAt.get(`${name}|${region}`) : null) ?? I.producer[name];
  if (!pr) return undefined;
  const percent = seeds?.get(pr.building.toLowerCase())?.percent ?? seedPercent;
  return { building: pr.building, count: Math.ceil(deficit / (pr.rate * (percent / 100)) - 1e-9) };
}

/** Move goods along the trade flows, across ALL islands' ledgers at once.
 *
 *  Exported means GONE. Two passes:
 *
 *  1. Tracked shortfalls first, in flow order — each link ships
 *     min(remaining surplus, what its destination is short of, its cap's
 *     remaining room), so several importers split one surplus first-come.
 *  2. Whatever the source still has spare ships anyway, along the good's
 *     links in flow order: a capped link takes up to its remaining room, the
 *     first uncapped link takes everything left — a route carries the spare
 *     whether or not the other end's consumers are tracked (cotton sent to
 *     Cape Trelawney for furs is spoken for even though no tracked building
 *     eats it). It lands as stock on the destination, whose row is created
 *     if it has no local maker or user of the good. When EVERY link is
 *     capped, what the caps don't take stays home — that is how an island
 *     retains a buffer of its own surplus.
 *
 *  Moved t/min lands in the destination's `produced` and the source's `used`
 *  (net stays makes − uses); both rows grow a chip (`imp`/`exp`) naming the
 *  other end and the total carried — 0 when a link exists but nothing was
 *  there to send. Every `fix` is then re-priced on what trade left
 *  uncovered, so a part-covered island asks for the remainder only.
 *
 *  `ledgers` and `regions` are keyed by island name; matching is
 *  case-insensitive on both islands and goods. Rows are annotated in place. */
export function applyTrade(
  ledgers: Record<string, LedgerRow[]>,
  regions: Record<string, number>,
  flows: TradeFlow[],
  game: Game = "anno1800",
  demandOnly = false,
  localInputs?: ReadonlyMap<string, ReadonlyMap<string,number>>
): void {
  const I = ix(game);
  const byIsle = new Map<string, { rows: LedgerRow[]; name: string }>();
  for (const [name, rows] of Object.entries(ledgers))
    byIsle.set(name.trim().toLowerCase(), { rows, name });
  const rowOf = (isle: string, good: string) =>
    byIsle
      .get(isle.trim().toLowerCase())
      ?.rows.find((r) => r.name.toLowerCase() === good.trim().toLowerCase());
  // A destination can receive a good nothing there makes or uses yet — give
  // it a row so the stock shows up. `display` keeps the source row's casing.
  const ensureRow = (isle: string, display: string) => {
    const entry = byIsle.get(isle.trim().toLowerCase());
    if (!entry) return undefined;
    let row = entry.rows.find((r) => r.name.toLowerCase() === display.toLowerCase());
    if (!row) {
      row = { name: display, produced: 0, used: 0, net: 0 };
      entry.rows.push(row);
    }
    return row;
  };
  // Chip amounts accumulate across both passes, one chip per link.
  const carried = new Map<string, { f: TradeFlow; amt: number }>();
  const note = (f: TradeFlow, amt: number) => {
    const k = `${f.good}|${f.from}|${f.to}`.toLowerCase();
    const t = carried.get(k);
    if (t) t.amt += amt;
    else carried.set(k, { f, amt });
  };
  const move = (src: LedgerRow, dst: LedgerRow, amt: number) => {
    src.used += amt;
    src.net -= amt;
    dst.produced += amt;
    dst.net += amt;
  };
  const valid = flows.filter((f) => f.good && f.from && f.to);
  // How much each link has carried so far, so a cap spans both passes.
  const shipped = new Map<string, number>();
  const linkKey = (f: TradeFlow) => `${f.good}|${f.from}|${f.to}`.toLowerCase();
  const room = (f: TradeFlow) =>
    f.tpm != null ? Math.max(0, f.tpm - (shipped.get(linkKey(f)) || 0)) : Infinity;
  const ship = (f: TradeFlow, amt: number) => {
    shipped.set(linkKey(f), (shipped.get(linkKey(f)) || 0) + amt);
    note(f, amt);
  };
  // Standing consumers are already in net. During construction planning,
  // also protect the proposed buildings' inputs across every outgoing leg.
  const available = (f: TradeFlow, src: LedgerRow) => {
    const name = byIsle.get(f.from.trim().toLowerCase())!.name;
    return Math.max(0, src.net - (localInputs?.get(name)?.get(src.name) ?? 0));
  };
  // Pass 1 — tracked shortfalls, in flow order.
  for (const f of valid) {
    const src = rowOf(f.from, f.good);
    const dst = rowOf(f.to, f.good);
    if (!src && !dst) continue;
    const amt = Math.min(
      src ? available(f, src) : 0,
      dst ? Math.max(0, -dst.net) : 0,
      room(f)
    );
    if (amt > 0) move(src!, dst!, amt);
    ship(f, amt);
  }
  // Pass 2 — the leftovers ride the good's links in order, each capped link
  // up to its room, an uncapped one taking all that remains.
  // Keep unclaimed hub stock available for the next destination.
  if (!demandOnly) for (const f of valid) {
    const src = rowOf(f.from, f.good);
    if (!src || src.net <= 1e-9) continue;
    const amt = Math.min(available(f, src), room(f));
    if (amt <= 1e-9) continue;
    const dst = ensureRow(f.to, src.name);
    if (!dst) continue;
    move(src, dst, amt);
    ship(f, amt);
  }
  for (const { f, amt } of carried.values()) {
    const src = rowOf(f.from, f.good);
    const dst = rowOf(f.to, f.good);
    if (src) (src.exp ??= []).push({ to: f.to.trim(), tpm: amt });
    if (dst) (dst.imp ??= []).push({ from: f.from.trim(), tpm: amt });
  }
  // Re-price every shortfall on what trade left uncovered, and keep the rows
  // alphabetical — pass 2 can have appended new ones.
  for (const { rows, name } of byIsle.values()) {
    rows.sort((a, b) => a.name.localeCompare(b.name));
    const region = regions[name] || 0;
    for (const r of rows) {
      delete r.fix;
      if (r.net < -1e-9) r.fix = priceFix(I, r.name, region, -r.net, r.seedPercent);
    }
  }
}

/** A trade the ledgers argue for (M9): `to` is short `tpm` t/min of `good`
 *  that `from` has spare. Names are display forms, same as the ledger rows. */
export interface TradeSuggestion {
  good: string;
  from: string;
  to: string;
  tpm: number;
}

/** Pair what's left over with what's still short, per good, across islands.
 *
 *  Feed this the POST-trade ledgers (after `applyTrade`), never the raw ones:
 *  a surplus an accepted link already ships is spent — it must not be offered
 *  twice — and a deficit a ship route covers is not a deficit. Rows are read,
 *  never mutated.
 *
 *  The pairing is deterministic: goods alphabetically, each good's largest
 *  deficit first, served from its largest surplus first (ties break on island
 *  name); a source's remaining spare carries over, so a second taker gets
 *  what's left, not the full amount again. Recorded flows (`flows`: links and
 *  ship routes) are never re-suggested, and neither is their reverse — a good
 *  must not sail both ways between the same two islands. */
/** Mark the goods an island buys in from outside its own network, after
 *  applyTrade has settled what the islands move between themselves.
 *
 *  A ticked good keeps its row and its numbers — you can still see how deep
 *  the hole is — but loses its `fix`, which is what the ⚠ Short line, the
 *  per-island short count and the card's tally all read. Ticking is per
 *  island: one island's Docklands says nothing about another's larder.
 *
 *  `traded` is keyed by island name; matching is case-insensitive on both
 *  islands and goods, like every other lookup here. */
export function applyExternalTrade(
  ledgers: Record<string, LedgerRow[]>,
  traded: Record<string, string[]>
): void {
  const byIsle = new Map<string, Set<string>>();
  for (const [isle, goods] of Object.entries(traded || {})) {
    if (!Array.isArray(goods) || !goods.length) continue;
    byIsle.set(
      isle.trim().toLowerCase(),
      new Set(goods.map((g) => String(g).trim().toLowerCase()))
    );
  }
  if (!byIsle.size) return;
  for (const [isle, rows] of Object.entries(ledgers)) {
    const set = byIsle.get(isle.trim().toLowerCase());
    if (!set) continue;
    for (const r of rows) {
      if (!set.has(r.name.trim().toLowerCase())) continue;
      r.traded = true;
      delete r.fix;
    }
  }
}

export function suggestTrades(
  ledgers: Record<string, LedgerRow[]>,
  flows: TradeFlow[] = []
): TradeSuggestion[] {
  const key = (g: string, a: string, b: string) => `${g}|${a}|${b}`.trim().toLowerCase();
  const taken = new Set<string>();
  for (const f of flows) {
    if (!f.good || !f.from || !f.to) continue;
    taken.add(key(f.good, f.from, f.to));
    taken.add(key(f.good, f.to, f.from));
  }
  type Side = { isle: string; amt: number };
  const perGood = new Map<string, { sur: Side[]; def: Side[] }>();
  for (const [isle, rows] of Object.entries(ledgers))
    for (const r of rows) {
      if (Math.abs(r.net) <= 1e-9) continue;
      // Bought in from off the map: the hole is filled, so it is not a
      // destination looking for someone's surplus.
      if (r.traded && r.net < 0) continue;
      let g = perGood.get(r.name);
      if (!g) perGood.set(r.name, (g = { sur: [], def: [] }));
      if (r.net > 0) g.sur.push({ isle, amt: r.net });
      else g.def.push({ isle, amt: -r.net });
    }
  const bySize = (a: Side, b: Side) => b.amt - a.amt || a.isle.localeCompare(b.isle);
  const out: TradeSuggestion[] = [];
  for (const good of [...perGood.keys()].sort((a, b) => a.localeCompare(b))) {
    const { sur, def } = perGood.get(good)!;
    if (!sur.length || !def.length) continue;
    sur.sort(bySize);
    def.sort(bySize);
    for (const d of def)
      for (const s of sur) {
        if (d.amt <= 1e-9) break;
        if (s.amt <= 1e-9 || taken.has(key(good, s.isle, d.isle))) continue;
        const amt = Math.min(s.amt, d.amt);
        s.amt -= amt;
        d.amt -= amt;
        out.push({ good, from: s.isle, to: d.isle, tpm: amt });
      }
  }
  return out;
}

/** The consumption knobs resident demand is scaled by (M8) — the calculator's
 *  own settings: 1800's lifestyle toggle + consumption slider, 117's needs
 *  band. Global per save, matching the calculator's single setting. */
export interface IslandSupply {
  basic: boolean;
  wants: "all" | string[];
  /** "local" (build 165) = only the ones this island's region can make. */
  lifestyle: "all" | "local" | string[]; // display names, shared across resident tiers
}

/** Build 165: what the save around an island knows that the island doesn't —
 *  empire-wide headcount (lifestyle needs unlock off OTHER tiers, often in
 *  another region) and the island's region number (for "local only"). */
export interface ResidentCtx {
  tu?: string[];
  /** Task forecasts only. Live demand still includes every enabled need. */
  deferFirstHouseLifestyle?: string[];
  through?: { tier: string; at: number };
  /** Build 186: good display name → t/min another island has asked this one
   *  to make for it ("make it on…"). Counts as wanted here, like a resident. */
  extra?: Record<string, number>;
  /** Build 185: tier id → hacienda quarters of that tier on the island. */
  quarters?: Record<string, number>;
  empire?: Record<string, number>;
  region?: number;
  /** Build 180: how well staffed a building is, 0–1 — an island short of
   *  workers runs its buildings slower. Absent = fully staffed. */
  staff?: (building: string) => number;
  /** Build 181: goods (lower case) that leave this island — a trade link, a
   *  ship route, a Docklands deal. Their makers run flat out, because the
   *  whole surplus ships; every other building only runs as hard as what is
   *  wanted from it. */
  flatOut?: Set<string>;
  /** Build 183: a fitted specialist that changes what a building eats
   *  (Costume Designer: the Fur Dealer takes Wool, not Cotton Fabric) —
   *  building → { input, lower case → the good eaten instead }. */
  swap?: (building: string) => Record<string, string> | undefined;
  /** Build 217: an island policy that cuts what residents eat (the Hacienda's
   *  Dietary Education) — good, lower case → factor. See policies.ts. */
  eatLess?: Record<string, number>;
}

export interface PopSettings {
  romePacks?: number;
  /** Consumption rate %, default 100 (item buffs lower it). */
  cons?: number;
  /** 1800: count lifestyle needs too. */
  lifestyle?: boolean;
  /** 117: supply needs up to this band (0 basic … 3 luxury). */
  band?: number;
}

/** What one island's residents eat, in t/min keyed by good DISPLAY name (the
 *  ledger's row identity). Deliberately NOT re-derived here: a synthetic
 *  pop-mode state goes through the engine's own `popTargets`, so the rates and
 *  every gate — 1800's unlock thresholds and lifestyle toggle, 117's supply
 *  bands — live in the dataset seam only. Thresholds gate on the island's OWN
 *  tier counts: 40 Farmers drink no schnapps, wherever the empire stands. */
export function residentUse(
  pop: Record<string, number>,
  game: Game = "anno1800",
  cfg: PopSettings = {},
  supply?: IslandSupply,
  priorities?: Map<string, number>,
  /** Build 164: tier id → how many residences. In Anno 1800 a residence eats
   *  at the rate of its FULL capacity however many people are in it (wiki
   *  "Needs" rev 25228, Consumption rates), so a headcount read off part-empty
   *  houses understates demand — and a shortage empties houses, which hides
   *  itself. Where a count is given, that tier eats as houses × full house.
   *  Unlock thresholds still gate on the real headcount. */
  houses?: Record<string, number>,
  /** Build 165: with `empire`, a lifestyle need only counts once the save has
   *  reached its unlock — so they arrive one at a time, like every other need. */
  ctx?: ResidentCtx,
  consumers?: Record<string, NonNullable<LedgerRow["consumers"]>>
): Record<string, number> {
  const I = ix(game);
  // A recorded house count supersedes any headcount, including empty homes.
  // Direct demand queries supply household units. Saved ledgers pass explicit houses.
  if (game === "anno117" && houses) pop = houses;
  let cur = ""; // the tier being priced, when going one tier at a time
  const st: CalcState = {
    ...DEFAULT_STATE,
    game,
    mode: "pop",
    sel: {},
    pop,
    ...(game === "anno117" ? {rome: trackerPlan(cfg.romePacks)} : {}),
    cons: cfg.cons ?? 100,
    lifestyle: !!supply || !!cfg.lifestyle,
    ...(cfg.band != null ? { band: cfg.band } : {}),
  };
  const out: Record<string, number> = {};
  const include = (gid: string, category: number) => {
    if (ctx?.through && cur === ctx.through.tier && category !== 2) {
      const gate = DATASETS[game].pop[cur]?.n[gid];
      if (gate && (gate[3] || 1) > ctx.through.at) return false;
    }
    const name = I.goodName(gid);
    if (supply && DATASETS[game].needsModel === "thresholds") {
      if (category === 0 && !supply.basic) return false;
      if (category === 1 && supply.wants !== "all" && !supply.wants.includes(name)) return false;
      if (category === 2 && (supply.lifestyle === "local"
        ? !localGood(game, name, ctx?.region || 0)
        : supply.lifestyle !== "all" && !supply.lifestyle.includes(name))) return false;
    }
    // A broad lifestyle setting shouldn't commission an entire production
    // chain for the first house. Honour individually selected goods.
    if (category === 2 && ctx?.deferFirstHouseLifestyle?.includes(cur)) return false;
    if (category === 2 && cur && ctx?.empire && !lifestyleOpen(game, cur, name, ctx.empire)) return false;
    priorities?.set(name, Math.min(category, priorities.get(name) ?? Infinity));
    return true;
  };
  const add = (t: Record<string, number>, k = 1) => {
    for (const gid in t) {
      const nm = I.goodName(gid);
      out[nm] = (out[nm] || 0) + t[gid] * k;
      if (cur && consumers) (consumers[nm] ??= []).push({
        tier: cur, count: Math.round(pop[cur] * k),
        tpm: t[gid] * k * (ctx?.eatLess?.[nm.toLowerCase()] ?? 1),
      });
    }
  };
  const scale = houseScale(pop, game, houses);
  const Q = QUARTERS[game];
  const hac = !!Q && Object.keys(pop).some((t) => Q[t] || TOWER_ONLY[game]?.[t]);
  if (!scale && !ctx?.empire && !ctx?.through && !hac) add(popTargets(st, include));
  else
    // One tier at a time, so each can be scaled by its own houses. The other
    // tiers stay readable (the unlock gates look them up) but are hidden from
    // the engine's loop, so only this tier's share comes back.
    for (const tid in pop) {
      const only: Record<string, number> = {};
      for (const k in pop)
        Object.defineProperty(only, k, { value: pop[k], enumerable: k === tid });
      cur = tid;
      // Build 185: hacienda quarters. They hold more than a plain house and
      // want goods a plain house never does, so those goods are charged for
      // the quarters alone — none typed, none eaten.
      const rule = Q?.[tid];
      const inQ = rule && pop[tid] > 0 ? (ctx?.quarters?.[tid] || 0) * rule.cap : 0;
      const full = DATASETS[game].pop[tid]?.housed || 0;
      const k = !inQ ? scale?.[tid] ?? 1
        : (houses?.[tid] ? houses[tid] * full + inQ : Math.max(pop[tid], inQ)) / pop[tid];
      const st1 = { ...st, pop: only };
      const tall = TOWER_ONLY[game]?.[tid];
      if (tall) add(popTargets(st1, (g, c) => !tall.includes(g) && include(g, c)), k);
      else if (!rule?.only.length) add(popTargets(st1, include), k);
      else {
        add(popTargets(st1, (g, c) => !rule.only.includes(g) && include(g, c)), k);
        if (inQ) add(popTargets(st1, (g, c) => rule.only.includes(g) && include(g, c)), inQ / pop[tid]);
      }
    }
  if (ctx?.eatLess) for (const nm in out) out[nm] *= ctx.eatLess[nm.toLowerCase()] ?? 1;
  return out;
}

/** Build 187: goods only SKYSCRAPERS want (The High Life; wiki "Needs" rev
 *  25228, "Level N skyscraper basic needs"). The legacy POP table lists them
 *  as plain needs with no unlock, so a single Engineer was asked for
 *  Typewriters and Violins. Skyscrapers are not tracked, so the tracker
 *  leaves these out altogether; the calculator tab still has them. */
export const TOWER_ONLY: Partial<Record<Game, Record<string, string[]>>> = {
  anno1800: {
    engineers: ["chewing_gum", "typewriter", "violins"],
    investors: ["chewing_gum", "biscuits", "cognac", "typewriter", "billiard_tables", "violins", "toys"],
  },
};

/** Build 185: hacienda living quarters (Seeds of Change; wiki "Needs" rev
 *  25228 and the two Quarters pages, rev 25162/25163). Tier → residents one
 *  holds, and the good ids ONLY quarters want. The legacy POP table lists
 *  those goods as if every Jornalero and Obrero wanted them, which asked a
 *  New World island with no hacienda for Schnapps, Hot Sauce and Atole.
 *  Per resident the rates are the same in both kinds of house. Artista
 *  quarters differ in size only. */
export const QUARTERS: Partial<Record<Game, Record<string, { cap: number; only: string[] }>>> = {
  anno1800: {
    jornaleros: { cap: 20, only: ["schnapps", "hot_sauce"] },
    obreros: { cap: 40, only: ["hot_sauce", "atole"] },
    artista: { cap: 90, only: [] },
  },
};

/** tier id → what to multiply its headcount by so it eats as full houses, or
 *  null when no usable house count is entered (the common case — nothing
 *  changes). Only for games whose tiers have a fixed full house (1800). */
export function houseScale(
  pop: Record<string, number>,
  game: Game,
  houses?: Record<string, number>
): Record<string, number> | null {
  if (!houses || DATASETS[game].needsModel !== "thresholds") return null;
  const out: Record<string, number> = {};
  for (const tid in pop) {
    const full = DATASETS[game].pop[tid]?.housed;
    if (pop[tid] > 0 && houses[tid] > 0 && full) out[tid] = (houses[tid] * full) / pop[tid];
  }
  return Object.keys(out).length ? out : null;
}

/** Build 164: warn BEFORE a residents' good runs out. A row is "thin" when
 *  what is left over is under a tenth of what the island uses of it. A tenth
 *  because that is the size of ordinary drift between two visits to the app —
 *  one more street of houses, or houses filling up after you read the number —
 *  and under it a single such step puts the good short. Goods that are
 *  exported are left out (the export gives way first), as are bought-in ones. */
export const THIN = 0.1;
export function thinRow(r: LedgerRow): boolean {
  return !!r.res && !r.traded && !r.exp?.length && r.net > -1e-9 && r.net < THIN * r.used;
}

/** Build 210: t/min ONE building of this line makes at 100% — no silo, no
 *  power, no item. 0 for a line that makes nothing the ledger knows. */
export function lineBase(t: string, game: Game = "anno1800"): number {
  return ix(game).variants.get(t.trim().toLowerCase())?.rate || 0;
}
/** Build 216: the goods one building of this line eats, by display name. */
export function lineInputs(t: string, game: Game = "anno1800"): string[] {
  const I = ix(game);
  return (I.variants.get(t.trim().toLowerCase())?.inputs || []).map((i) => I.goodName(i.good));
}
// Bright Harvest, Game Update 8.1: one extra good every third cycle.
// https://www.anno-union.com/updates/game-update-8-1-june-17-2020/
const SILO_BONUS = 1 / 3;

/** t/min a whole inventory line makes as it stands, fully staffed. */
export function lineOut(c: CheckItem, game: Game = "anno1800", packs=0, region=0): number {
  return islandLedger([{ ...c, done: true, off: false }], game,region,undefined,game==="anno117"?{romePacks:packs}:undefined).reduce((a, r) => a + r.produced, 0);
}

/** Sum one island's checklist into per-good makes/uses/net rows.
 *  Unticked (broken) buildings and non-building items are skipped.
 *  `region` is the island's 🌍 tag as a region number (0 = untagged); it only
 *  affects which building a shortfall suggests.
 *  `pop` (M8) adds what the island's residents eat — tier id → headcount,
 *  scaled by `cfg` — into `used`, so a Bakery island whose Workers out-eat the
 *  ovens goes short honestly. Runs BEFORE applyTrade, so links serve real
 *  shortfalls. */
export function islandLedger(
  items: CheckItem[],
  game: Game = "anno1800",
  region = 0,
  pop?: Record<string, number>,
  cfg?: PopSettings,
  supply?: IslandSupply,
  houses?: Record<string, number>,
  ctx?: ResidentCtx
): LedgerRow[] {
  const I = ix(game);
  const grainUses: GrainUse[] = [];
  const produced: Record<string, number> = {};
  const used: Record<string, number> = {};
  // Display names of end-product goods seen on this island. Kept by name, not
  // id, because rows merge regions (wood/wood_nw are both "Wood") — the
  // regional twins agree on finality, so any id can speak for the name.
  const finals = new Set<string>();
  // Build 181: what each line CAN make and what a ton of it eats. How hard it
  // actually runs is settled below, once everything wanted is known.
  const inputs = new Map<string, Set<string>>();
  const ash = game === "anno1800" ? woodAshCoverage(items, ctx?.tu) : undefined;
  const seedRates = new Map<string, number>();
  const lines: { g: string; out: number; inputs: { nm: string; q: number }[] }[] = [];
  const note = (goodId: string, name: string) => {
    if (I.finalGood(goodId)) finals.add(name);
  };
  for (const c of items) {
    // Switched off (build 129): built but paused — no output, and none of its
    // consumption edges either (inputs, silo feed, fuel all stop with it).
    if (!c.done || c.off) continue;
    const v = I.variants.get(c.t.trim().toLowerCase());
    if (!v) continue;
    if (game === "anno117" && cfg?.romePacks != null) {
      const D = datasetFor({game,rome:trackerPlan(cfg.romePacks)});
      if (!D.goods[v.good] || !D.regions[region] && region) continue;
      const name=c.t.replace(/ \(.*\)$/,"").trim().toLowerCase();
      if (!Object.keys(D.regions).some(r=>D.recipes({...DEFAULT_STATE,regionFilter:+r},v.good).some(x=>x.building.toLowerCase()===name))) continue;
    }
    let n = Math.max(1, c.n || 1);
    const ashCount = ash?.get(c);
    let mod = withWoodAsh(c, ashCount).productivity;
    if (game==="anno117" && mod?.specialist && knownSpecialist(mod.specialist)) {
      const run=normalRun(mod.specialist,c.t,region,cfg?.romePacks??0);
      if (run) {
        const covered=Math.min(n,mod.covered);
        const g=I.goodName(v.good);
        const out=covered*run[3];
        produced[g]=(produced[g]||0)+out;
        note(v.good,g);
        lines.push({g,out,inputs:Object.entries(run[4]).map(([id,q])=>({nm:I.goodName(id),q}))});
        if (run[5] && I.fuelGood) {
          const fuel=I.goodName(I.fuelGood);
          used[fuel]=(used[fuel]||0)+covered*run[5];
        }
        n-=covered;
        if(!n) continue;
      }
      // Never stack the stored display percentage on a verified recipe.
      mod=undefined;
    }
    const feedGood = v.siloFeed ?? null;
    // sc of the line's n farms have a silo (make ×2, eat feed) — a line can
    // be part-silo'd. Legacy "(silo)" names mean all of them.
    const sc = feedGood ? (v.silo ? n : Math.min(Math.max(0, c.s || 0), n)) : 0;
    // ec of them are powered (×2, no feed edge) — Old World electricity per
    // the engine's `electrifiable`, or a New World Rising fuel station per
    // the dataset's `fuelStation`. Where a building has both, the two
    // multipliers stack to ×4, as in `effRate`; with both counters partial the
    // powered ones are taken to be the silo'd ones first.
    const ec = elecCapable(c.t, game) ? Math.min(Math.max(0, c.e || 0), n) : 0;
    // Covered buildings overlap powered and silo-equipped ones first.
    // Specialists add percentage points of base output. An observed total
    // replaces all multipliers for those buildings, avoiding double counting.
    const extra = (v.moduleFactor ?? 2) - 1;
    const watered = irrigationCapable(c.t,game) ? Math.min(n,Math.max(0,Math.floor(c.irrigated || 0))) : 0;
    let units = n + watered + sc * extra + ec + Math.min(sc, ec) * extra;
    // Build 210: a total read off the game (typed as a % or as t/min) already
    // has a worker shortage in it, so those buildings are not slowed again.
    let seen = 0;
    if (mod) {
      const k = Math.min(n, mod.covered);
      units += k * (mod.percent / 100 - 1);
      if (!mod.specialist) {
        units -= Math.min(k, watered) + Math.min(k, sc) * extra + Math.min(k, ec) + Math.min(k, sc, ec) * extra;
        seen = k * (mod.percent / 100);
      }
    }
    // Only silo-equipped cycles earn the bonus. An explicit observed
    // output already includes it. Feed is still per silo, not per good.
    if (game === "anno1800" && sc) {
      const covered = Math.min(sc, mod?.covered ?? 0);
      const cycles = sc * 2 + Math.min(sc, watered) + 2 * Math.min(sc, ec);
      const observed = mod && !mod.specialist ? 2 * covered + Math.min(covered, watered) + 2 * Math.min(covered, ec) : 0;
      const boost = mod?.specialist ? covered * (mod.percent / 100 - 1) : 0;
      units += (cycles - observed + boost) * SILO_BONUS;
    }
    const out = ((units - seen) * (ctx?.staff?.(c.t) ?? 1) + seen) * v.rate;
    const gname = I.goodName(v.good);
    const seed = game === "anno1800" && farmSeed(c);
    if (seed && mod?.covered === (c.n || 1)) seedRates.set(gname, ashCount === n ? mod.percent : seed.percent);
    produced[gname] = (produced[gname] || 0) + out;
    note(v.good, gname);
    const line = { g: gname, out, inputs: [] as { nm: string; q: number }[] };
    lines.push(line);
    const swapped = ctx?.swap?.(c.t);
    for (const inp of v.inputs) {
      const nm = I.goodName(inp.good);
      const to = swapped?.[nm.toLowerCase()];
      line.inputs.push({ nm: to ?? nm, q: inp.qty });
      if (game === "anno1800" && (to ?? nm) === "Grain" && out > 0)
        grainUses.push({ building: c.t, count: n, tpm: out * inp.qty });
      if (!to) note(inp.good, nm);
    }
    if (sc > 0 && feedGood) {
      const nm = I.goodName(feedGood);
      used[nm] = (used[nm] || 0) + sc * I.siloFeedRate;
      if (game === "anno1800" && nm === "Grain")
        grainUses.push({ building: c.t.replace(/ \(silo\)$/i, ""), count: sc, tpm: sc * I.siloFeedRate, silo: true });
      note(feedGood, nm);
    }
    if (game === "anno1800" && out > 0 && (line.inputs.length || sc)) {
      const names = inputs.get(gname) ?? new Set<string>();
      for (const input of line.inputs) names.add(input.nm);
      if (sc && feedGood) names.add(I.goodName(feedGood));
      inputs.set(gname, names);
    }
    // Fuel (117's Coal) is burnt per minute of RUN time, not per ton made, so
    // it scales with the building count and NOT with the silo/power multipliers
    // — unlike the chain inputs above, which scale with output.
    if (v.fuel && I.fuelGood) {
      const nm = I.goodName(I.fuelGood);
      used[nm] = (used[nm] || 0) + n * I.fuelPerMin;
      note(I.fuelGood, nm);
    }
  }
  // Resident demand (M8) lands in `used` like any other consumption edge.
  // Everything popTargets emits is a pop good — final by definition — so the
  // rows dim like other end products, and a shortfall prices a fix as usual.
  const priorities = new Map<string, number>();
  const consumers: Record<string, NonNullable<LedgerRow["consumers"]>> = {};
  const resUse = (pop && Object.keys(pop).length || game === "anno117" && houses) ? residentUse(pop ?? {}, game, cfg, supply, priorities, game === "anno117" ? houses ?? {} : houses, ctx, consumers) : {};
  for (const nm in resUse) {
    used[nm] = (used[nm] || 0) + resUse[nm];
    finals.add(nm);
  }
  for (const nm in ctx?.extra || {}) used[nm] = (used[nm] || 0) + ctx!.extra![nm];
  if (GAME_CONTENT[game].fullProductionInputs) {
    // Low demand for the output never releases ingredients. Two running
    // Bakeries reserve two tonnes of Flour before Farmers take their share.
    // Each line already accounts for pauses, productivity, power and staff.
    for (const line of lines) for (const input of line.inputs)
      used[input.nm] = (used[input.nm] || 0) + line.out * input.q;
  } else {
    // Demand-paced games propagate consumption back through the chain.
    // Stock and exported goods still run at capacity.
    const fixed = { ...used };
    const wantedBy = new Set(Object.keys(fixed).filter((k) => fixed[k] > 1e-9));
    for (const l of lines) for (const i of l.inputs) wantedBy.add(i.nm);
    const pace: Record<string, number> = {};
    let want: Record<string, number> = {};
    for (let pass = 0; pass < 40; pass++) {
      want = { ...fixed };
      for (const l of lines)
        for (const i of l.inputs) want[i.nm] = (want[i.nm] || 0) + l.out * (pace[l.g] ?? 1) * i.q;
      let moved = false;
      for (const g in produced) {
        const p = !wantedBy.has(g) || ctx?.flatOut?.has(g.toLowerCase()) || produced[g] <= 1e-9
          ? 1 : Math.min(1, (want[g] || 0) / produced[g]);
        if (Math.abs(p - (pace[g] ?? 1)) > 1e-9) moved = true;
        pace[g] = p;
      }
      if (!moved) break;
    }
    for (const k in want) used[k] = want[k];
  }
  return [...new Set([...Object.keys(produced), ...Object.keys(used)])]
    .sort()
    .map((name) => {
      const p = produced[name] || 0;
      const u = used[name] || 0;
      const row: LedgerRow = { name, produced: p, used: u, net: p - u };
      if (name === "Grain" && grainUses.length) row.grainUses = grainUses;
      if (inputs.has(name)) row.inputs = [...inputs.get(name)!];
      if (resUse[name]) row.res = resUse[name];
      if (consumers[name]) row.consumers = consumers[name];
      if (finals.has(name)) row.final = true;
      const cat = priorities.get(name) ?? I.goodCat(name);
      if (cat !== null) {
        row.cat = cat;
        const lbl = I.catLabel(cat);
        if (lbl) row.catLbl = lbl;
      }
      if (seedRates.has(name)) row.seedPercent = seedRates.get(name);
      if (row.net < -1e-9) row.fix = priceFix(I, name, region, u - p, row.seedPercent);
      return row;
    });
}

/** Build 176 — when a silo can be built, by region: [tier, residents across
 *  the whole save]. Anno 1800 Wiki, "Silo" infobox, rev 30209 (Bright Harvest
 *  DLC). Cape Trelawney follows the Old World. A game or region with no row
 *  is never offered a silo. */
const SILO_UNLOCK: Partial<Record<Game, Record<string, [string, number]>>> = {
  anno1800: { "": ["workers", 300], ow: ["workers", 300], ct: ["workers", 300], nw: ["obreros", 1], en: ["elders", 1] },
};
/** The wording of a silo step's pseudo-building in the task list:
 *  "Island: build 1× Silo on Pig Farm". */
export const SILO_ON = "Silo on ";

/** Farms on this island that could still take a silo — building (lower case)
 *  → how many running ones have none — or undefined while silos are not
 *  unlocked. `empire` is the save's headcount per tier (`empirePop`), since
 *  the game unlocks buildings on your total population. */
export function siloRoom(
  items: CheckItem[], game: Game, regionKey: string, empire: Record<string, number>
): Record<string, number> | undefined {
  const gate = SILO_UNLOCK[game]?.[regionKey];
  if (!gate || (empire[gate[0]] || 0) < gate[1]) return undefined;
  const room: Record<string, number> = {};
  for (const c of items) {
    if (!c.done || c.off || !siloCapable(c.t, game)) continue;
    const free = (c.n || 1) - Math.min(c.s || 0, c.n || 1);
    if (free > 0) room[c.t.trim().toLowerCase()] = (room[c.t.trim().toLowerCase()] || 0) + free;
  }
  return room;
}

export interface BuildStep {
  /** Portion to source via the hub before sizing new production. */
  pooled?: number;
  grainUses?: GrainUse[];
  /** Additional t/min used by planned production, beyond the standing ledger. */
  plannedUse?: number;
  good: string;
  building?: string;
  /** Build 176: not a new building — `count` silos to bolt onto `building`. */
  silo?: boolean;
  /** Silos included with newly recommended farms, not retrofits. */
  newSilos?: number;
  feed?: string;
  count: number;
  forGoods: string[];
  importTpm: number;
  priority: number;
  /** Build 209: an import only because every deposit here is taken. */
  full?: boolean;
}

/** Build 209: what to build when a mine's deposits run out, before asking for
 *  the good to be shipped in. Coal is the one good with a second maker. */
const NO_DEPOSIT: Record<string, string> = { "coal mine": "Charcoal Kiln" };

/** Project whole new buildings without changing the live ledger.
 * Spend each surplus once, including overproduction from earlier branches.
 * Postorder puts raw materials ahead of the buildings that need them. */
export function constructionSteps(
  rows: LedgerRow[], game: Game, region: number, bought: string[] = [],
  /** Build 176: `siloRoom()` — farms that can still take a silo. A silo on a
   *  farm you already have is offered BEFORE another farm: it doubles the
   *  farm for a little feed, where a new farm costs land and workforce. */
  silos?: Record<string, number>,
  /** Build 183: `placedSwaps()` — a new building eats what the island's
   *  fitted specialists make it eat. */
  swap?: ResidentCtx["swap"],
  /** Build 187: goods another island makes for this one ("Make on…"), keyed
   *  lowercase. Nothing is priced for them or beneath them here; what would
   *  have been needed is ADDED to each entry, for the maker to be asked. */
  away?: Record<string, number>,
  /** Build 209: `depositRoom()` — mines (lower case) → deposits still free.
   *  A mine beyond them is not asked for: the rest is a Charcoal Kiln for
   *  coal, and a "ship in" for everything else. Counted down as it is spent. */
  mines?: Record<string, number>,
  importOnly: string[] = [],
  seeds?: ReturnType<typeof plannedSeeds>,
  pool?: ReadonlyMap<string,number>,
  inputs?: Map<string,number>
): BuildStep[] {
  const ctx: ResidentCtx | undefined = swap ? { swap } : undefined;
  const alone = (items: CheckItem[]) =>
    islandLedger(items, game, region, undefined, undefined, undefined, undefined, ctx);
  const index = ix(game);
  const rates = new Map(rows.filter(r => r.seedPercent).map(r => [r.name, r.seedPercent]));
  const balances = new Map(rows.map(r => [r.name, r.net]));
  const external = new Set(bought.map(g => g.toLowerCase()));
  for (const r of rows) if (r.traded) external.add(r.name.toLowerCase());
  const steps = new Map<string, BuildStep>();
  const plannedUse = inputs ?? new Map<string, number>();
  const transfers = new Map<string, BuildStep>();
  // Record demand even when a previous whole farm already covers it.
  const grainUses: GrainUse[] = [];
  const grainFor = (name: string, building: string, tpm: number, count: number, silo = false) => {
    if (game === "anno1800" && name === "Grain" && tpm > 0)
      grainUses.push({ building, count, tpm, silo, planned: true });
  };
  const visiting = new Set<string>();
  function cover(good: string, priority: number, parent?: string) {
    if (external.has(good.toLowerCase()) || visiting.has(good)) return;
    let deficit = -(balances.get(good) || 0);
    const existing = steps.get(good);
    if (parent && existing && !existing.forGoods.includes(parent)) existing.forGoods.push(parent);
    if (deficit <= 1e-9) return;
    if (away && good.toLowerCase() in away) {
      away[good.toLowerCase()] += deficit;
      balances.set(good, 0);
      return;
    }
    // Spend each island's allocation once, even when several chains use
    // the same input. A transfer creates no local input requirements.
    const transfer = transfers.get(good);
    const take = Math.min(deficit, (pool?.get(good) ?? 0) - (transfer?.importTpm ?? 0));
    if (take > 1e-9) {
      const order = transfer ?? { good, priority, forGoods: [] as string[], count: 0, importTpm: 0, pooled: 0 };
      if (parent && !order.forGoods.includes(parent)) order.forGoods.push(parent);
      order.importTpm += take;
      order.pooled = order.importTpm;
      transfers.set(good,order);
      deficit -= take;
      balances.set(good,-deficit);
      if (deficit <= 1e-9) return;
    }
    const fix = importOnly.includes(good) ? null : priceFix(index, good, region, deficit, rates.get(good), game === "anno1800" ? seeds : undefined);
    // Price both the rounded farm count and its actual contribution at the
    // seed rate, even when the crop is only needed by a future factory.
    const seed = game === "anno1800" && fix ? seeds?.get(fix.building.toLowerCase()) : undefined;
    const percent = seed?.percent ?? rates.get(good);
    const step: BuildStep = existing ?? {
      good, priority, forGoods: parent ? [parent] : [], count: 0, importTpm: 0,
    };
    const free = (fix && silos?.[fix.building.toLowerCase()]) || 0;
    if (!fix || !canBuildHere(fix.building, region, game)) {
      step.importTpm += deficit;
      balances.set(good, 0);
    } else if (free > 0 && silos) {
      // What ONE silo changes: the same farm with and without it.
      const one = (n: number, s: number) =>
        new Map(alone([{ t: fix.building, n, s, done: true }]).map(r => [r.name, r.net]));
      const gain = (one(1, 1).get(good) || 0) - (one(1, 0).get(good) || 0);
      const k = gain > 1e-9 ? Math.min(free, Math.ceil(deficit / gain - 1e-9)) : 0;
      if (k > 0) {
        silos[fix.building.toLowerCase()] = free - k;
        const after = one(k, k), before = one(k, 0);
        visiting.add(good);
        for (const [name, net] of after) {
          const d = net - (before.get(name) || 0);
          if (Math.abs(d) < 1e-9) continue;
          balances.set(name, (balances.get(name) || 0) + d);
          grainFor(name, fix.building, -d, k, true);
          if (inputs && d < 0) inputs.set(name, (inputs.get(name) ?? 0) - d);
          if (name !== good && (balances.get(name) || 0) < -1e-9) cover(name, priority, good);
        }
        visiting.delete(good);
        steps.set(good + "|silo", {
          good, priority, forGoods: step.forGoods, count: k + (steps.get(good + "|silo")?.count || 0),
          importTpm: 0, building: fix.building, silo: true,
        });
      }
      // Whatever the silos leave uncovered is priced as new farms.
      if (k === 0 || (balances.get(good) || 0) < -1e-9) {
        silos[fix.building.toLowerCase()] = 0;
        cover(good, priority, parent);
      }
      return;
    } else {
      // A proposed building must reserve the same inputs as a recorded one.
      const raise = (building: string, n: number, want: number) => {
        const productivity = percent ? { percent, covered: n, specialist: seed?.name } : undefined;
        const added = alone([{ t: building, n, done: true, productivity }]);
        visiting.add(good);
        const made = added.find((r) => r.name === good)?.net || 0;
        const share = !GAME_CONTENT[game].fullProductionInputs && made > 1e-9 ? Math.min(1, want / made) : 1;
        for (const r of added) {
          const d = r.net < 0 ? r.net * share : r.net;
          balances.set(r.name, (balances.get(r.name) || 0) + d);
          if (d < 0) {
            grainFor(r.name, building, -d, n);
            if (game === "anno1800") plannedUse.set(r.name, (plannedUse.get(r.name) || 0) - d);
            cover(r.name, priority, good);
          }
        }
        visiting.delete(good);
      };
      const key = fix.building.toLowerCase();
      const room = mines?.[key];
      const n = room === undefined ? fix.count : Math.min(fix.count, room);
      if (mines && room !== undefined) mines[key] = room - n;
      if (n > 0) {
        step.building = fix.building;
        // Size the fewest farms, then fit only the silos
        // needed for the precise remaining demand across all consumers.
        const feed = silos && siloCapable(fix.building, game) && index.variants.get(key)?.siloFeed;
        if (feed) {
          const plain = index.variants.get(key)!.rate * (percent ?? 100) / 100;
          const gain = game === "anno1800" ? 2 * (1 + SILO_BONUS) - 1 : 1;
          const prior = step.newSilos || 0;
          const units = step.count + prior * gain + deficit / plain;
          const farms = Math.ceil(units / (1 + gain) - 1e-9);
          const fitted = Math.max(prior, Math.ceil((units - farms) / gain - 1e-9));
          const extra = fitted - prior;
          const added = farms - step.count;
          step.count = farms;
          if (fitted) step.newSilos = fitted;
          balances.set(good, (balances.get(good) || 0) + plain * (added + extra * gain));
          if (extra) {
            const name = index.goodName(feed);
            step.feed = name;
            grainFor(name, fix.building, extra * index.siloFeedRate, extra, true);
            if (inputs) inputs.set(name, (inputs.get(name) ?? 0) + extra * index.siloFeedRate);
            balances.set(name, (balances.get(name) || 0) - extra * index.siloFeedRate);
            visiting.add(good);
            cover(name, priority, good);
            visiting.delete(good);
          }
        } else {
          step.count += n;
          raise(fix.building, n, deficit);
        }
      }
      // Build 209: out of deposits. What the mines that fit leave uncovered
      // is a kiln's job for coal, and otherwise has to arrive by ship.
      const left = -(balances.get(good) || 0);
      if (n < fix.count && left > 1e-9) {
        const alt = NO_DEPOSIT[key];
        const one = alt && canBuildHere(alt, region, game)
          ? alone([{ t: alt, n: 1, done: true }]).find((r) => r.name === good)?.net || 0 : 0;
        const forGoods = step.forGoods;
        if (alt && one > 1e-9) {
          const k = Math.ceil(left / one - 1e-9);
          raise(alt, k, left);
          const had = steps.get(good + "|alt");
          steps.set(good + "|alt", { good, priority, forGoods, count: (had?.count || 0) + k, importTpm: 0, building: alt });
        } else {
          const had = steps.get(good + "|in");
          steps.set(good + "|in", { good, priority, forGoods, count: 0, importTpm: (had?.importTpm || 0) + left, full: true });
          balances.set(good, 0);
        }
      }
      if (!step.building && !existing) return;
    }
    steps.set(good, step);
  }
  // Shared inputs belong to the highest-priority chain using them.
  const rank = (r: LedgerRow) => r.res ? r.cat ?? 4 : 4;
  for (const row of rows.slice().sort((a, b) => rank(a) - rank(b))) {
    if (row.net < -1e-9) cover(row.name, rank(row));
  }
  // A non-local recipe or exhausted deposit may also require imports
  // beyond the pool. Keep one ship-in task for the entire quantity.
  for (const [good,order] of transfers) {
    const existing = steps.get(good+"|in") ?? steps.get(good);
    if (existing && !existing.building) {
      existing.importTpm += order.importTpm;
      existing.pooled = order.pooled;
    } else steps.set(good+"|pool",order);
  }
  for (const step of steps.values()) {
    if (step.good === "Grain" && step.building && game === "anno1800") {
      const standing = rows.find(r => r.name === step.good)?.grainUses ?? [];
      if (standing.length || grainUses.length) step.grainUses = [...standing, ...grainUses];
    }
    const extra = plannedUse.get(step.good);
    if (extra) step.plannedUse = extra;
  }
  return [...steps.values()];
}
