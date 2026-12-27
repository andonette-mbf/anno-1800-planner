"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { GOODS, POP, TIER_ORDER, fmt } from "@/lib/data";
import {
  POP_117,
  TIER_ORDER_117,
  houseCapacity117,
  popSources117,
  type PopSource117,
} from "@/lib/data117";
import { cultureAt, CULTURE_EMOJI, type CultureAt } from "@/lib/culture";
import { DATASETS, bandLabels } from "@/lib/dataset";
import { CalcState, DEFAULT_STATE } from "@/lib/engine";
import { GAMES, GAME_CONTENT, gameKey, type Game } from "@/lib/games";
import { BUILD_TASK_NOTE, buildSteps, catchUpPlan, isAutoTask, settledLedgers, skipTarget, taskBuilding } from "@/lib/autotasks";
import { empirePop } from "@/lib/lifestyle";
import { CHECK_IN, aboveCap, checkInText, populationGoal, tierLine, unlockWhy } from "@/lib/progression";
import {
  applyExternalTrade,
  applyTrade,
  buildingOptionsFor,
  canBuildHere,
  powerKind,
  islandLedger,
  itemGood,
  siloCapable,
  suggestTrades,
  userRate,
  type UserRecipe,
} from "@/lib/ledger";
import { routeBoard, type RouteBoard, type RouteShipRef } from "@/lib/routes";
import { planCheck, planSeed } from "@/lib/plancheck";
import CultureBlock from "./CultureBlock";
import FertilityBlock from "./FertilityBlock";
import { SupplyPriorities } from "./SupplyPriorities";
import { ResidentExtras } from "./ResidentExtras";
import { ShippingPlanner } from "./ShippingPlanner";
import { lapMinutes } from "@/lib/shipping";
import { IslandSetupPanel } from "./IslandSetupPanel";
import { BuildList } from "./BuildList";
import { LedgerTiles } from "./LedgerTiles";
import { ProductivityEditor } from "./ProductivityEditor";
import ItemsBlock from "./ItemsBlock";
import PatronBlock from "./PatronBlock";
import { ITEM_RARITY_ORDER, RARITY_COLOR, itemIn, itemTitle, shipSocket } from "@/lib/items";
import { islandPaused, pausePatch, pier, running } from "@/lib/islandSetup";
import { islandWorkforce } from "@/lib/workforce";
// Legendary down to Common; Quest items (a kind, not a level) last.
const shipRank = (r: string) => (r === "Quest" ? -1 : ITEM_RARITY_ORDER[r] ?? -2);
import { FERT_SOCKET, missingFertilities, regionFertility, shortFertName } from "@/lib/fertility";
import { GoodIcon, hasGoodIcon } from "./GoodIcon";
import {
  Fa, faAnglesDown, faArrowDown, faArrowUp, faArrowUpRightFromSquare, faChevronDown, faChevronRight,
  faEllipsis, faEye, faForwardStep, faMinus, faPlus, faRotate, faShip, faTriangleExclamation, faUsers, faXmark,
} from "@/lib/fa";
import { Dropdown } from "./ui/Dropdown";
import { Suggest } from "./ui/Suggest";
import {
  availableBlockers,
  blockersOf,
  DEFAULT_POP_CFG,
  useAuth,
  useCompanion,
  type PopCfg,
  type QuestItem,
  type ShipItem,
} from "@/lib/store";
import { Chip } from "./ui/Chip";
import { Checkbox } from "./ui/checkbox";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { Label } from "./ui/label";

// Anno 1800 quests are mostly procedurally generated, so a complete built-in
// quest list isn't feasible — these are just high-confidence quest givers and
// quest/expedition types to speed up typing. The wiki link on each row covers
// the long tail.
const QUEST_SUGGESTIONS = [
  "Sir Archibald Blake: ",
  "Madame Kahina: ",
  "Eli Bleakworth: ",
  "Anne Harlow: ",
  "Jean La Fortune: ",
  "Carl Leonard von Malching: ",
  "Princess Qing: ",
  "Hugo Mercier: ",
  "Old Nate: ",
  "Emperor Ketema: ",
  "Queen Margaret: ",
  "Captain Tobias: ",
  "Expedition: Zoological",
  "Expedition: Botanical",
  "Expedition: Archaeological",
  "Expedition: Rescue",
];

// Named story content with context: what it actually is and what you do.
// Only real playable storylines are listed as stories; feature add-ons are
// reframed as concrete setup goals. Facts verified against the Anno 1800
// wiki / Anno Union. The note is stored on the quest and shown under it.
interface StoryEntry {
  t: string;
  note: string;
}

const STORYLINES: [string, StoryEntry[]][] = [
  [
    "Campaign story",
    [
      {
        t: "Campaign 1: A Tale of Two Brothers",
        note: "Settle the Old World, pay off the family debt and start clearing your father's name.",
      },
      {
        t: "Campaign 2: A Sign of Fire",
        note: "The Goode family feud escalates — keep your city growing while the plot unfolds.",
      },
      {
        t: "Campaign 3: Prosperity",
        note: "Industrialise and take the story across the ocean to the New World.",
      },
      {
        t: "Campaign 4: The Torch Passes",
        note: "The campaign finale against Edvard Goode.",
      },
    ],
  ],
  [
    "DLC storylines",
    [
      {
        t: "Sunken Treasures story",
        note: "Cape Trelawney: find the vanished Queen, build Old Nate's diving bell, salvage the battle wrecks.",
      },
      {
        t: "The Passage story",
        note: "Arctic: search for the lost expedition — Old Nate walks you into heaters, gas and your first airship.",
      },
      {
        t: "Land of Lions stories",
        note: "Enbesa: four questlines with Emperor Ketema — irrigation, the research institute and more.",
      },
      {
        t: "Tourist Season quests",
        note: "Old World: culinary story quests tied to hotels and visiting tourists.",
      },
      {
        t: "The Anarchist",
        note: "Dr Hugo Mercier arrives as a rival with a full questline — propaganda, commune, disruption.",
      },
    ],
  ],
  [
    "Add-on milestones (roughly in the order you meet them)",
    [
      {
        t: "Fit silos on animal farms",
        note: "Bright Harvest: silo module for livestock farms, fed with grain, doubles output — usually the first DLC content you meet (Workers-tier pig farms). The calculator's silo toggle models exactly this.",
      },
      {
        t: "Open the Botanical Garden",
        note: "Botanica: garden modules that boost attractiveness, plus the music pavilion.",
      },
      {
        t: "Set up a Docklands harbour",
        note: "Docklands: modular port and export/import contracts with Captain Tobias.",
      },
      {
        t: "Settle Cape Trelawney",
        note: "Sunken Treasures: the giant Crown Falls island — room for the endgame city.",
      },
      {
        t: "Host tourists",
        note: "Tourist Season: hotels, bus routes and restaurants once attractiveness runs high.",
      },
      {
        t: "Roll out tractors",
        note: "Bright Harvest: tractor barns for crop farms plus fuel stations — needs an oil supply, so this lands in the Engineers era.",
      },
      {
        t: "Build the Palace",
        note: "Seat of Power: palace whose ministries buff whole districts; short intro quest only.",
      },
      {
        t: "Settle Enbesa",
        note: "Land of Lions: irrigation farming and the Research Institute.",
      },
      {
        t: "Establish the Arctic outpost",
        note: "The Passage: heaters against the cold, gas mining for airships.",
      },
      {
        t: "Take residents high-rise",
        note: "The High Life: Engineer/Investor skyscrapers and shopping arcades.",
      },
      {
        t: "Found a Hacienda",
        note: "Seeds of Change: New World agricultural hub with its own farm/brewery/residence modules.",
      },
      {
        t: "Launch an airship fleet",
        note: "Empire of the Skies: airship platforms, cargo and the mail system.",
      },
      {
        t: "Grow the New World skyline",
        note: "New World Rising: Artista tier, waterfront and high-rise New World cities.",
      },
    ],
  ],
  [
    "Scenarios (standalone missions)",
    [
      {
        t: "Scenario: Eden Burning",
        note: "Restore a ravaged island as Isabel Sarmento — clean up pollution, build the dam. Free with update 13.",
      },
      {
        t: "Scenario: Seasons of Silver",
        note: "Mine silver for La Corona as Vasco Oliveira through harsh seasons. Comes with Seeds of Change.",
      },
      {
        t: "Scenario: A Clash of Couriers",
        note: "Airship mail race. Comes with Empire of the Skies.",
      },
      {
        t: "Scenario: Pride and Peddlers",
        note: "Trade duel as Madame Kahina against von Malching, Hunt and Silva. Comes with New World Rising.",
      },
    ],
  ],
];

// Growth goals, generated from the calculator's own POP data: each resident
// tier's need-unlock thresholds are the real "you can grow when…" milestones
// ("Bread unlocks at 150 Workers"). fh = residents per fully-upgraded house,
// so a target converts to a residence count.
export interface GrowthTier {
  tid: string;
  lbl: string;
  region: number;
  /** Residents per fully-supplied house. 1800 reads it straight off the tier;
   *  117 has no such constant and derives it from the needs (see below). */
  fh: number;
  /** Residents per house on basic needs alone — 117 only, where it is well
   *  below `fh`. Undefined for 1800, whose houses have a fixed capacity. */
  fhBasic?: number;
  marks: [number, string[]][]; // 1800: threshold → goods it unlocks
  /** 117: what this tier can be supplied and what each is worth in residents.
   *  Listed under the first tier that asks for it, so a need appears once. */
  gains?: PopSource117[];
  /** 117: needs of this tier worth no residents at all — worth naming, since
   *  supplying them grows nothing. */
  noGain?: string[];
}

const GROWTH_TIERS_1800: GrowthTier[] = Object.keys(POP)
  .sort((a, b) => POP[a].r - POP[b].r || (TIER_ORDER[a] ?? 99) - (TIER_ORDER[b] ?? 99))
  .map((tid) => {
    const t = POP[tid];
    const marks = new Map<number, string[]>();
    for (const gid in t.n) {
      const [, , unlockTier, threshold] = t.n[gid];
      if (unlockTier !== tid || !threshold) continue;
      marks.set(threshold, [...(marks.get(threshold) || []), GOODS[gid]?.name || gid]);
    }
    return {
      tid,
      lbl: t.lbl,
      region: t.r,
      fh: t.fh,
      marks: [...marks.entries()].sort((a, b) => a[0] - b[0]),
    };
  });

function houses(residents: number, fh: number) {
  return Math.ceil(residents / fh);
}

// Display name of the good an inventory item makes, for its picture.
// Non-building items (landmarks, free text) have none, and a handful of goods
// in each game have no picture on the wiki, so GoodIcon renders nothing for
// them. The name alone isn't enough to pick the art — 24 goods are named the
// same in both games — so every caller passes the game too.
function iconGoodName(itemName: string, game: Game): string | null {
  const gid = itemGood(itemName, game);
  if (!gid) return null;
  return DATASETS[game].goods[gid]?.name ?? null;
}

// 117's goals are a different shape, because 117 grows differently. There are
// no unlock thresholds to hit — needs are banded, not gated on a headcount —
// and no residents-per-house constant, because a residence has no fixed
// capacity: it holds the SUM of the residents its supplied needs grant
// (`pop`, pack 2). So a 117 goal is "supply this and every house of the tier
// gains N residents", which is the actual growth lever, and it also exposes
// the needs worth nothing (39 of 81) that look like progress but aren't.
//
// Each need is listed under the FIRST tier of its province that asks for it,
// so Bread is a Plebeian goal rather than repeating under every tier above.
const GROWTH_TIERS_117: GrowthTier[] = (() => {
  const order = Object.keys(POP_117).sort(
    (a, b) =>
      POP_117[a].region - POP_117[b].region ||
      (TIER_ORDER_117[a] ?? 99) - (TIER_ORDER_117[b] ?? 99)
  );
  // Region-major, so walking in order lets each province claim its own needs.
  const claimed: Record<number, Set<string>> = {};
  return order.map((tid) => {
    const t = POP_117[tid];
    const seen = (claimed[t.region] ||= new Set());
    const all = popSources117(tid);
    const fresh = all.filter((s) => !seen.has(s.id));
    all.forEach((s) => seen.add(s.id));
    return {
      tid,
      lbl: t.lbl,
      region: t.region,
      // Wonders are excluded: one Colosseum serves an island, not each
      // settlement, so it would overstate what a house holds.
      fh: houseCapacity117(tid),
      fhBasic: houseCapacity117(tid, 0),
      marks: [],
      gains: fresh.filter((s) => s.pop > 0),
      noGain: fresh.filter((s) => s.pop === 0).map((s) => s.lbl),
    };
  });
})();


// Partial, deliberately: growth is a per-game model (thresholds vs banded
// house capacity), so a game without one — a Tracker-only game especially —
// simply shows no growth dropdown rather than borrowing another game's.
// Exported for the QuickAdd widget's 👥 kind, which offers the same
// region-scoped tier list the per-island editor does.
export const GROWTH_TIERS_BY_GAME: Partial<Record<Game, GrowthTier[]>> = {
  anno1800: GROWTH_TIERS_1800,
  anno117: GROWTH_TIERS_117,
};

// Every good display name, for the route-task datalist — shipping moves
// goods, not buildings. Regions merged: Rum is Rum.
// Which island blocks are folded up, per game. Presentation only — never
// synced, and an absent key means every island is open, as it always was.
const ISLE_SHUT_KEY = (g: Game) => gameKey(g, "anno_isle_shut");
// Islands whose CHECKLIST is tucked away (build 98) — the block stays open
// with its ledger and summaries, only the item rows fold.
const ISLE_TUCK_KEY = (g: Game) => gameKey(g, "anno_isle_tuck");
// Islands whose LEDGER is folded (build 123) — independent of both folds
// above: the ledger sits outside the island fold, so it needs its own. Folded
// it keeps a one-line count (rows, ⚠ short) — the signal build 99 moved here.
const ISLE_LEDG_KEY = (g: Game) => gameKey(g, "anno_isle_ledger");
/** A handle on an island block, so the collections roll-up can scroll to one.
 *  Islands are identified by name everywhere else too, so this follows a rename
 *  for free. */
const isleDomId = (name: string) => "isle-" + name.replace(/\W+/g, "-").toLowerCase();

const GOOD_NAMES_BY_GAME = Object.fromEntries(
  GAMES.map((g) => [
    g.id,
    [...new Set(Object.values(DATASETS[g.id].goods).map((x) => x.name))].sort(),
  ])
) as Record<Game, string[]>;

function wikiUrl(t: string, game: Game) {
  const q =
    t
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\([^)]*\)/g, "")
      .trim() || t;
  return GAME_CONTENT[game].wikiSearch + encodeURIComponent(q);
}

// Island tag = an "Island: …" prefix on the quest text (the 🏝 dropdown
// writes these). Only prefixes matching one of the player's islands count —
// "Expedition: Zoological" isn't a tag.
function questIsland(t: string, islands: string[]): string | null {
  const m = /^([^:]+):/.exec(t);
  if (!m) return null;
  const p = m[1].trim().toLowerCase();
  return islands.find((n) => n.toLowerCase() === p) || null;
}

function TaskDependency({ index, task }: { index: number; task: QuestItem }) {
  const { data, addQuestBlocker } = useCompanion();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const island = questIsland(task.t, data.islands);
  const text = query.trim();
  const proposed = island && !questIsland(text, data.islands) ? `${island}: ${text}` : text;
  const matches = open ? availableBlockers(data.quests, index)
    .filter(t => t.toLowerCase().includes(text.toLowerCase()))
    .sort((a, b) => Number(questIsland(b, data.islands) === island) -
      Number(questIsland(a, data.islands) === island)) : [];
  const canCreate = text && !data.quests.some(q =>
    !q.done && q.t.trim().toLowerCase() === proposed.toLowerCase());
  const pick = (name: string, create = false) => {
    addQuestBlocker(index, name, create);
    setOpen(false);
    setQuery("");
  };
  return (
    <Popover open={open} onOpenChange={v => { setOpen(v); setQuery(""); }}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="bpick taskWait" aria-label={`Wait for another task before ${task.t}`}>
          {blockersOf(task).length ? "Add dependency" : "Wait for…"}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="dependencyMenu" aria-label={`Prerequisites for ${task.t}`}>
        <strong>What needs doing first?</strong>
        <p>Choose a task or create one. This task returns to the top when all its prerequisites are done.</p>
        <Input aria-label="Find or create a prerequisite" placeholder="Search or type a new task…"
          value={query} onChange={e => setQuery(e.target.value)} />
        <div className="dependencyOptions">
          {matches.map(t => (
            <Button key={t} variant="ghost" className="dependencyOption" onClick={() => pick(t)}>{t}</Button>
          ))}
          {!matches.length && <p>No matching tasks available.</p>}
        </div>
        {canCreate && (
          <Button variant="outline" className="dependencyCreate" onClick={() => pick(proposed, true)}>
            + Create and link “{proposed}”
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

// Render pasted URLs inside quest text as clickable links.
function linkify(t: string) {
  return t.split(/(https?:\/\/\S+)/g).map((p, i) =>
    /^https?:\/\//.test(p) ? (
      <a key={i} href={p} target="_blank" rel="noreferrer">
        {p.replace(/^https?:\/\//, "")}
      </a>
    ) : (
      p
    )
  );
}

// Timer lengths for a parked task (build 68). A short hop between Old World
// islands is a minute or two, a New World crossing runs to ten and up, and the
// long end covers a build or an expedition you're waiting out. Whole minutes
// only: this is "roughly when to look again", not a stopwatch.
const TIMER_MINS = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60];

// m:ss, or h:mm:ss once there's an hour on it.
function countdown(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

// A per-line bolt-on counter (silo module, electricity): how many of the
// line's n buildings have it. One building = a tap toggle, several = −/＋ over
// the count, because a line is often part-fitted (3 of 5 farms silo'd).
function ModChip({
  n,
  count,
  unit,
  one,
  many,
  title,
  onSet,
}: {
  n: number;
  count: number;
  unit: string; // singular, for the −/＋ aria labels
  one: string; // chip text when the line is a single building
  many: string; // label in front of the count
  title: string;
  onSet: (c: number) => void;
}) {
  const c = Math.min(Math.max(0, count), n);
  if (n === 1)
    return (
      <Chip
        on={c > 0} className="schip"
        title={title}
        onClick={() => onSet(c ? 0 : 1)}
      >
        {one}
      </Chip>
    );
  return (
    <Chip as="span" lit={c > 0} className="schip" title={title}>
      <Button variant="step" aria-label={`One ${unit} fewer`} disabled={c <= 0} onClick={() => onSet(c - 1)}>
        <Fa icon={faMinus} />
      </Button>
      {many} {c}/{n}
      <Button variant="step" aria-label={`One ${unit} more`} disabled={c >= n} onClick={() => onSet(c + 1)}>
        <Fa icon={faPlus} />
      </Button>
    </Chip>
  );
}

// Teach the ledger a building's numbers (M13) — packless games only. The
// four Annos with no data pack know no buildings, so every inventory line is
// free text the ledger skips; this chip lets the player type in what the
// game's tile shows ("makes 1t of Bread every 30s, eats Flour") and the line
// starts producing. Taught rows live in the save (anno_user_recipes) and are
// the whole index for that game (`teachRecipes`). The chip reads ⏱ when the
// building is unknown and shows the taught t/min once it isn't.
function TeachChip({
  itemName,
  recipe,
  onSave,
  onRemove,
}: {
  itemName: string;
  recipe: UserRecipe | null;
  onSave: (r: UserRecipe) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [good, setGood] = useState("");
  const [time, setTime] = useState("");
  const [amount, setAmount] = useState("");
  const [inputs, setInputs] = useState("");
  const openForm = () => {
    setGood(recipe?.good ?? "");
    setTime(recipe ? String(recipe.time) : "");
    setAmount(recipe?.amount ? String(recipe.amount) : "");
    setInputs(recipe?.inputs?.join(", ") ?? "");
    setOpen(true);
  };
  const ok = good.trim() && Number(time) > 0;
  const save = () => {
    if (!ok) return;
    const r: UserRecipe = { building: itemName, good: good.trim(), time: Number(time) };
    const a = Number(amount);
    if (Number.isFinite(a) && a > 0 && a !== 1) r.amount = a;
    const inp = inputs
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (inp.length) r.inputs = inp;
    onSave(r);
    setOpen(false);
  };
  if (!open)
    return (
      <Chip
        on={!!recipe} className="schip"
        title={
          recipe
            ? `Taught: makes ${recipe.amount ?? 1}t of ${recipe.good} every ${recipe.time}s` +
              (recipe.inputs?.length ? `, eats ${recipe.inputs.join(", ")}` : "") +
              ". Press to correct or forget."
            : `The app has no numbers for this game — read them off ${itemName}'s tile and teach the ledger what it makes.`
        }
        onClick={openForm}
      >
        {recipe ? `⏱ ${userRate(recipe)} t/min` : "⏱ teach"}
      </Chip>
    );
  return (
    <Chip as="span" lit className="schip teachform" title={`What the game shows on ${itemName}'s tile`}>
      makes
      <Input
        placeholder="good… e.g. Bread"
        value={good}
        autoFocus
        onChange={(e) => setGood(e.target.value)}
        style={{ width: "8em" }}
      />
      <Input
        placeholder="t"
        title="Tons per cycle (blank = 1)"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        inputMode="decimal"
        style={{ width: "2.5em" }}
      />
      t every
      <Input
        placeholder="s"
        title="Seconds one production cycle takes"
        value={time}
        onChange={(e) => setTime(e.target.value)}
        inputMode="decimal"
        style={{ width: "3em" }}
      />
      s, eats
      <Input
        placeholder="nothing — or Flour, Water…"
        title="Goods eaten, comma-separated — one ton each per ton made"
        value={inputs}
        onChange={(e) => setInputs(e.target.value)}
        style={{ width: "11em" }}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
        }}
      />
      <Button disabled={!ok} title="Save these numbers" onClick={save}>
        ✓
      </Button>
      {recipe && (
        <Button
          title="Forget this building's numbers"
          onClick={() => {
            onRemove();
            setOpen(false);
          }}
        >
          🗑
        </Button>
      )}
      <Button title="Never mind" onClick={() => setOpen(false)}>
        ✕
      </Button>
    </Chip>
  );
}

// Who lives on this island (M8): a one-line 👥 summary that stays visible —
// it feeds the ledger right below it — and unfolds into per-tier headcount
// inputs. Only the island's own region's tiers are offered (the way growth
// goals scoped themselves in build 52); an untagged island gets them all.
// Consumption and supply bands are save-wide. Threshold games can
// choose categories and individual lifestyle goods for each island.
function ResidentsBlock({
  island,
  tiers,
  pop,
  cfg,
  game,
  open,
  onToggle,
  setIslandPop,
  setPopCfg,
  empire,
  region,
  quarters,
  brief,
}: {
  /** Build 188: on a folded island — just the headcount, no tier list. */
  brief?: boolean;
  empire?: Record<string, number>;
  region?: number;
  quarters?: Record<string, number>;
  island: string;
  tiers: GrowthTier[];
  pop: Record<string, number>;
  cfg: PopCfg;
  game: Game;
  open: boolean;
  onToggle: () => void;
  setIslandPop: (island: string, tid: string, count: number) => void;
  setPopCfg: (patch: Partial<PopCfg>) => void;
}) {
  const listed = tiers.filter((t) => pop[t.tid] > 0);
  const total = listed.reduce((n, t) => n + pop[t.tid], 0);
  const tierLine = listed.map((t) => `${t.lbl} ${fmt(pop[t.tid], 0)}`).join(" · ");
  if (brief)
    return total > 0 ? (
      <div className="ipop">
        <Button
          className="ipoptgl"
          aria-expanded={false}
          title={`${tierLine} — open the island to change them`}
          onClick={onToggle}
        >
          👥 {fmt(total, 0)}
        </Button>
      </div>
    ) : null;
  return (
    <div className="ipop">
      <Button
        className="ipoptgl"
        aria-expanded={open}
        title={
          open
            ? "Fold the resident counts away"
            : "Who lives here — their needs are counted in the ledger below"
        }
        onClick={onToggle}
      >
        {open ? "▾" : "▸"} 👥{" "}
        {total > 0
          ? `${fmt(total, 0)} — ${tierLine}`
          : "Residents…"}
      </Button>
      {open && (
        <div className="ipopedit">
          {tiers.map((t) => (
            <Label className="ipoptier" key={t.tid}>
              {t.lbl}
              <Input
                type="number"
                min={0}
                step={10}
                placeholder="0"
                value={pop[t.tid] || ""}
                onChange={(e) =>
                  setIslandPop(
                    island,
                    t.tid,
                    Math.max(0, Math.floor(Number(e.target.value)) || 0)
                  )
                }
              />
            </Label>
          ))}
          {DATASETS[game].needsModel === "thresholds" && (
            <SupplyPriorities game={game} island={island} pop={pop} cfg={cfg} setPopCfg={setPopCfg}
              empire={empire} region={region} quarters={quarters} />
          )}
          <span className="ipopcfg">
            {DATASETS[game].needsModel === "bands" && (
              bandLabels(DATASETS[game]).map((label, i) => (
                <Chip
                  key={label}
                  on={cfg.band === i} className="schip"
                  title={
                    (i === 0
                      ? "Count only the goods a fresh residence demands"
                      : `Count everything up to and including ${label}`) +
                    " — one setting for every island, like the calculator's"
                  }
                  onClick={() => setPopCfg({ band: i })}
                >
                  {i === 0 ? label : `+ ${label}`}
                </Chip>
              ))
            )}
            <Label
              className="ipopcons"
              title="Consumption rate — item buffs lower it. One setting for every island, like the calculator's."
            >
              Consumption (all islands)
              <Input
                type="number"
                min={50}
                max={150}
                step={5}
                value={cfg.cons}
                onChange={(e) =>
                  setPopCfg({ cons: Math.floor(Number(e.target.value)) || 100 })
                }
              />
              %
            </Label>
          </span>
        </div>
      )}
    </div>
  );
}

interface SavedPlanRow {
  id: string;
  name: string;
  data: CalcState;
}

export function TrackerView({
  calcState,
  section,
  go,
}: {
  calcState: CalcState;
  /** Which of the four the tab row is showing (build 84; Culture split out of
   *  Islands in build 101). Only the one asked for is drawn. */
  section: "tasks" | "islands" | "culture" | "ships";
  /** Switch tab — the island blocks link across to 🏛 Culture with it. */
  go?: (v: "tasks" | "islands" | "culture" | "ships") => void;
}) {
  const {
    data,
    game,
    sync,
    addQuest,
    toggleQuest,
    setQuestWaiting,
    setQuestWaitNote,
    renameQuest,
    skipQuest,
    makeOn,
    removeQuestBlocker,
    setQuestTimer,
    clearQuestRang,
    removeQuest,
    swapQuests,
    moveQuestAfter,
    clearDoneQuests,
    clearAutoQuests,
    addIsland,
    removeIsland,
    addIslandCheck,
    toggleIslandCheck,
    removeIslandCheck,
    bumpIslandCheck,
    recordBuilt,
    setProductivity,
    saveId,
    setIslandSilo,
    setIslandElec,
    setIslandOff,
    seedIslandChecks,
    setIslandPlan,
    setIslandRegion,
    setIslandPop,
    setIslandSetup,
    catchUp,
    setPopCfg,
    addIslandLink,
    saveUserRecipe,
    removeUserRecipe,
    setNotes,
    // The route board records a hull's lap time on the ship itself (build 135).
    setShip,
  } = useCompanion();
  // Draft in the 🗒 Notes add box, kept while you flip tabs like other drafts.
  const [noteDraft, setNoteDraft] = useState("");
  const { status } = useAuth();
  // Per-game content: region tags, starter kits, inventory chips, wiki base.
  const {
    starters: ISLAND_STARTERS,
    suggestions: ISLAND_SUGGESTIONS,
    services: ISLAND_SERVICES,
    regionNum: REGION_NUM,
    regionLabels: REGION_LABELS,
  } = GAME_CONTENT[game];
  const REGION_ALIAS = GAME_CONTENT[game].regionAlias || {};
  // What the item box offers as you type: every production building of that
  // region (the ledger's own names, so a pick counts in the ledger) plus the
  // public buildings, which make nothing and so aren't in the ledger at all.
  const itemSuggestions = (region: string) => {
    // Cape Trelawney borrows the Old World's chips: same region, same
    // buildings, its own tag.
    const r = REGION_ALIAS[region] || region;
    const inRegion = (s: { regions?: string[] }) =>
      !s.regions || !r || s.regions.includes(r);
    return [
      ...new Set([
        ...buildingOptionsFor(REGION_NUM[region], game),
        ...[...ISLAND_SUGGESTIONS, ...ISLAND_SERVICES].filter(inRegion).map((s) => s.t),
      ]),
    ].sort();
  };
  const GROWTH_TIERS = GROWTH_TIERS_BY_GAME[game] ?? [];
  const GOOD_NAMES = GOOD_NAMES_BY_GAME[game];
  const islands = data.islands || [];
  const [isleDraft, setIsleDraft] = useState("");
  const [isleRegion, setIsleRegion] = useState(ISLAND_STARTERS[0].key);
  // Switching game switches the region vocabulary — "ow" is meaningless in
  // Rome, so fall back to that game's first starter.
  useEffect(() => {
    setIsleRegion(GAME_CONTENT[game].starters[0].key);
  }, [game]);
  // New islands start blank — the region choice is only the 🌍 tag (typing
  // suggestions, chips, ledger pricing). The inventory is a production ledger,
  // not a settle-up checklist, so nothing is seeded.
  const addIslandTagged = () => {
    if (!isleDraft.trim()) return;
    addIsland(isleDraft, undefined, isleRegion === "none" ? undefined : isleRegion);
    setIsleDraft("");
  };
  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});
  // Hide the ledger's dimmed end-product rows. UI-only preference, per
  // browser (own key, not CompanionData — nothing to sync). Read in an
  // effect so the server render matches the first client render.
  const [hideFin, setHideFin] = useState(false);
  // Hide the ledger's balanced rows too (net 0, grey) — build 99. What's left
  // is exactly the surpluses and the shortfalls: what there is to play with.
  const [hideZero, setHideZero] = useState(false);
  // Show each island's items A→Z. Display-only: the stored order (and every
  // index-based action on a row) is untouched — sorting happens at render.
  const [sortAZ, setSortAZ] = useState(false);
  useEffect(() => {
    try {
      setHideFin(localStorage.getItem("anno_hide_finals") === "1");
      setHideZero(localStorage.getItem("anno_hide_zero") === "1");
      setSortAZ(localStorage.getItem("anno_sort_az") === "1");
    } catch {}
  }, []);
  const toggleFin = () =>
    setHideFin((h) => {
      try {
        localStorage.setItem("anno_hide_finals", h ? "0" : "1");
      } catch {}
      return !h;
    });
  const toggleZero = () =>
    setHideZero((h) => {
      try {
        localStorage.setItem("anno_hide_zero", h ? "0" : "1");
      } catch {}
      return !h;
    });
  const toggleSort = () =>
    setSortAZ((s) => {
      try {
        localStorage.setItem("anno_sort_az", s ? "0" : "1");
      } catch {}
      return !s;
    });
  const [questDraft, setQuestDraft] = useState("");
  // Saved calculator plans, offered in the 🎯 link dropdown when signed in.
  const [savedPlans, setSavedPlans] = useState<SavedPlanRow[]>([]);
  useEffect(() => {
    if (status !== "authed") {
      setSavedPlans([]);
      return;
    }
    (async () => {
      try {
        const r = await fetch("/api/plans");
        if (!r.ok) return;
        const rows: SavedPlanRow[] = (await r.json()).plans || [];
        // Plans share one table across both games. Only this game's can be
        // linked to this game's islands — pre-M10 rows have no marker and are
        // 1800's. (M10 phase 3)
        setSavedPlans(rows.filter((p) => (p.data?.game ?? "anno1800") === game));
      } catch {}
    })();
  }, [status, game]);
  const quests = data.quests || [];
  // Done quests hide behind a "N completed" toggle instead of cluttering the
  // list; rows keep their index in the raw array so actions line up.
  const indexed = quests.map((q, i) => ({ q, i }));
  // Three blocks, in the order you meet them: what you can do now, what's
  // blocked (build 61 — ⏳, waiting on bricks and the like), what's finished.
  const openQuests = indexed.filter((x) => !x.q.done && !x.q.w);
  const waitQuests = indexed.filter((x) => !x.q.done && x.q.w);
  const doneQuests = indexed.filter((x) => x.q.done);
  const [showDone, setShowDone] = useState(false);
  const [showWait, setShowWait] = useState(true);
  // "Clear completed" arms on the first tap and fires on the second, going back
  // to sleep if you walk away from it — the fold is the only record of what
  // you've done, and the button now sits out in the open.
  const [armClear, setArmClear] = useState(false);
  useEffect(() => {
    if (!armClear) return;
    const id = setTimeout(() => setArmClear(false), 4000);
    return () => clearTimeout(id);
  }, [armClear]);
  // Redraw once a second while any countdown is on screen — nothing else in
  // the Tracker changes on its own, so the interval only exists when a task is
  // actually on the clock. (The freeing itself is the store's job.)
  const anyTimer = quests.some((q) => !q.done && q.w && q.wt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!anyTimer) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [anyTimer]);
  // M5 — filter the quest list by island tag. Chips appear for islands with
  // at least one tagged quest; the count on a chip is its actionable quests,
  // with waiting ones counted separately — the point of the number is "how
  // much can I get on with here".
  const [isleFilter, setIsleFilter] = useState<string | null>(null);
  const why = useMemo(() => buildSteps(data, game), [data, game]);
  const overCap = (q: QuestItem) => {
    const isle = questIsland(q.t, islands);
    if (!isle || !q.note) return false;
    const b = taskBuilding(q.t);
    return aboveCap(data, isle, q, q.note === BUILD_TASK_NOTE && b ? why[isle]?.[b]?.root : undefined);
  };
  const openCounts = new Map<string, number>();
  const waitCounts = new Map<string, number>();
  const anyTagged = new Set<string>();
  for (const { q } of indexed) {
    const isle = questIsland(q.t, islands);
    if (!isle) continue;
    anyTagged.add(isle);
    if (q.done || overCap(q)) continue; // a chip counts what its island will show
    const m = q.w ? waitCounts : openCounts;
    m.set(isle, (m.get(isle) || 0) + 1);
  }
  // ⟳ Catch up (builds 154–155): what each island is behind by. An island
  // with nothing queued yet but something to catch up on still gets a filter
  // chip — otherwise a fresh save could never catch up one island at a time.
  const owed = useMemo(() => {
    const p = catchUpPlan(data, game);
    const by = new Map<string, number>();
    for (const t of [...p.add.map((a) => a.t), ...p.retext.map((r) => r.to)]) {
      const isle = questIsland(t, data.islands || []) || "";
      by.set(isle, (by.get(isle) || 0) + 1);
    }
    return by;
  }, [data, game]);
  const filterIslands = islands.filter((n) => anyTagged.has(n) || owed.has(n));
  const effFilter = isleFilter && filterIslands.includes(isleFilter) ? isleFilter : null;
  let catchN = 0;
  for (const [isle, c] of owed) if (!effFilter || isle === effFilter) catchN += c;
  // The 🏝 picker on the add row STAYS picked (build 138). It used to type
  // "Island: " into the box, which the add then wiped — so a run of tasks for
  // one island meant re-picking it every time. Now the tag is applied as the
  // task is added and the picker keeps its island until you change it.
  // Tapping a filter chip moves it too: looking at one island's list is the
  // clearest sign of where the next task belongs.
  const [questIsle, setQuestIsle] = useState("");
  const tagIsle = islands.includes(questIsle) ? questIsle : "";
  const addTagged = () => {
    const t = questDraft.trim();
    if (!t) return;
    // A tag typed by hand ("Crown Falls: …") wins — never double-prefix.
    addQuest(tagIsle && !questIsland(t, islands) ? `${tagIsle}: ${t}` : t);
    setQuestDraft("");
  };
  // Switching islands changes what "clear" would take with it, so it disarms.
  useEffect(() => setArmClear(false), [effFilter]);
  // Build 171: the app's own open tasks, countable and clearable in one go.
  const [moreTask, setMoreTask] = useState<string | null>(null);
  const [armAuto, setArmAuto] = useState(false);
  useEffect(() => {
    if (!armAuto) return;
    const id = setTimeout(() => setArmAuto(false), 4000);
    return () => clearTimeout(id);
  }, [armAuto]);
  useEffect(() => setArmAuto(false), [effFilter]);
  const autoN = quests.filter(
    (q) => isAutoTask(q) && (!effFilter || questIsland(q.t, islands) === effFilter)
  ).length;
  const onIsland = <T extends { q: QuestItem }>(rows: T[]) =>
    effFilter ? rows.filter((x) => questIsland(x.q.t, islands) === effFilter) : rows;
  // Build 170: a paused island's tasks leave the to-do list — ALL of them,
  // typed ones included ("pausing has still left all the tasks in my todo").
  // Hidden, not deleted: they stay in the save, the app keeps them current
  // behind the scenes, and resuming brings them back as they now stand.
  // Filtering to the paused island itself still shows them — you asked.
  const pausedIsles = new Set(islands.filter((n) => islandPaused(data.islandSetups?.[n])));
  // Build 172: …and so do tasks for a tier above an island's cap — "Farmers
  // only" on Davidsfarm takes the Worker unlocks and the builds that only
  // feed Workers out of the list, whether or not you are filtered to it.
  const awake = <T extends { q: QuestItem }>(rows: T[]) =>
    rows.filter(
      (x) =>
        !overCap(x.q) &&
        (!!effFilter || !pausedIsles.has(questIsland(x.q.t, islands) || ""))
    );
  const capHidden = [...openQuests, ...waitQuests].filter(
    (x) => overCap(x.q) && !pausedIsles.has(questIsland(x.q.t, islands) || "")
  );
  const capIsles = [...new Set(capHidden.map((x) => questIsland(x.q.t, islands) || ""))];
  const visOpen = awake(onIsland(openQuests));
  const visWait = awake(onIsland(waitQuests));
  const hiddenBy = new Map<string, number>();
  for (const x of [...openQuests, ...waitQuests]) {
    const isle = questIsland(x.q.t, islands) || "";
    if (pausedIsles.has(isle)) hiddenBy.set(isle, (hiddenBy.get(isle) || 0) + 1);
  }
  const hiddenN = effFilter ? 0 : [...hiddenBy.values()].reduce((a, b) => a + b, 0);
  const visDone = onIsland(doneQuests);
  // How many parked tasks are queued behind each task (build 66), keyed by its
  // text — the same handle the store links on. Shown on the blocker's row, so
  // "tick this and two things come back" is visible before you tick it. The
  // count ignores the island filter: a task on one island can block another's.
  const behind = new Map<string, number>();
  for (const { q } of indexed)
    if (!q.done && q.w)
      for (const b of blockersOf(q)) {
        const k = b.trim().toLowerCase();
        behind.set(k, (behind.get(k) || 0) + 1);
      }
  // 🏝 on a row (build 139) — move a task to another island, or take its tag
  // off. The add row's picker stays picked now, so a task filed under the
  // wrong island needed a way out that wasn't delete-and-retype.
  const islePick = (i: number, q: QuestItem) => {
    if (!islands.length) return null;
    const cur = questIsland(q.t, islands);
    const body = cur ? q.t.replace(/^[^:]+:\s*/, "") : q.t;
    return (
      <Dropdown
        className="bpick ipick"
        ariaLabel={`Change the island on ${q.t}`}
        title={cur ? `On ${cur} — move it to another island` : "Tag this task with an island"}
        placeholder="🏝"
        value=""
        onChange={(v) => renameQuest(i, v === "__none" ? body : `${v}: ${body}`)}
        options={[
          ...islands.filter((n) => n !== cur).map((n) => ({ value: n, label: n })),
          ...(cur ? [{ value: "__none", label: "No island" }] : []),
        ]}
      />
    );
  };
  // The label half of a quest row, shared by the open and waiting lists.
  // What each "build N× X" is for (build 163) — "Pig Farm" alone doesn't say
  // sausages. One pass over the ledgers, shared by the label and Skip.
  const whyOf = (q: QuestItem) => {
    const isle = questIsland(q.t, islands);
    const b = taskBuilding(q.t);
    const w = isle && b ? why[isle]?.[b] : undefined;
    if (w?.tpm) return `${w.tpm.toFixed(2).replace(/\.?0+$/, "")} t/min${w.good === w.root ? "" : `, for ${w.root}`} — nothing on this island makes it${w.alt ? `. Or fit ${w.alt.item} in a ${w.alt.socket}: the ${w.alt.building} then takes ${w.alt.to} instead` : ""}`;
    return w ? (w.good === w.root ? `For ${w.root}` : `${w.good}, for ${w.root}`) : "";
  };
  const questBody = (q: QuestItem) => {
    const n = behind.get(q.t.trim().toLowerCase()) || 0;
    return (
      <span style={{ flex: 1 }}>
        {linkify(q.t)}
        {q.note && <small className="qnote">{q.note === BUILD_TASK_NOTE
          ? /: ship in /i.test(q.t)
            ? `${whyOf(q) ? whyOf(q) + ". " : ""}Add a trade link or ship route and this ticks itself; ticking it by hand marks it bought in.`
            : `${whyOf(q) ? whyOf(q) + " · t" : "T"}ick to record the build in the island inventory.`
          : unlockWhy(q) || q.note}</small>}
        {n > 0 && (
          <small
            className="qnote qdep"
            title="Tick this off and they come a step closer — anything with nothing else left to wait for jumps back to the top of the list"
          >
            ⛓ {n} task{n > 1 ? "s" : ""} queued behind this
          </small>
        )}
      </span>
    );
  };
  // 📈 goals pertain to the regions you actually play: the filtered island's
  // region when one is set, else the union of your islands' 🌍 tags. No tags
  // anywhere → the full list.
  const growthTiers = (() => {
    const regs = new Set<number>();
    const fr = effFilter ? REGION_NUM[(data.islandRegions || {})[effFilter]] : undefined;
    if (fr) regs.add(fr);
    else
      for (const isle of islands) {
        const r = REGION_NUM[(data.islandRegions || {})[isle]];
        if (r) regs.add(r);
      }
    return regs.size ? GROWTH_TIERS.filter((t) => regs.has(t.region)) : GROWTH_TIERS;
  })();
  const growthRegions = new Set(growthTiers.map((t) => t.region));
  // Every game numbers its regions from 1, so a region number alone is
  // ambiguous — 1 is the Old World in 1800 and Latium in 117. Each dataset
  // carries its own region names (1800 keeps data.ts's wording, "The Arctic").
  const REGION_LABEL = (n: number) => DATASETS[game].regions[n] ?? String(n);
  // Growth goal row: island, tier, number (the old curated milestone menu
  // was overkill — asked for, build 117).
  const [growthTid, setGrowthTid] = useState<string | null>(null);
  const [growthN, setGrowthN] = useState("");
  const [growthIsle, setGrowthIsle] = useState("");
  // Picks survive a game switch in state, but another game's tier id or
  // island name means nothing here — treat them as unpicked rather than
  // leaving a dead Add button pointing at a tier the dropdown can't show.
  const goalTid = growthTid && GROWTH_TIERS.some((t) => t.tid === growthTid) ? growthTid : null;
  // The row's effective island: the picked one, else the quest filter's,
  // else the only island — so the common case is tier + number and done.
  const goalIsle =
    (islands.includes(growthIsle) ? growthIsle : "") ||
    tagIsle ||
    effFilter ||
    (islands.length === 1 ? islands[0] : "");
  const goalRegion = REGION_NUM[(data.islandRegions || {})[goalIsle]] || 0;
  // Tiers the picked island's region can house; no island or no 🌍 tag falls
  // back to the play-scoped list.
  const goalTiers = goalRegion
    ? GROWTH_TIERS.filter((t) => t.region === goalRegion)
    : growthTiers;
  const addGrowth = () => {
    const t = GROWTH_TIERS.find((x) => x.tid === goalTid);
    const n = Math.floor(Number(growthN));
    if (!t || !(n > 0)) return;
    addQuest(
      `${goalIsle ? `${goalIsle}: ` : ""}Add ${n} ${t.lbl}`,
      // In 117 the house count depends on how well you feed them, so quote
      // both ends rather than a single figure that is only true at one band.
      t.fhBasic && t.fhBasic !== t.fh
        ? `≈${houses(n, t.fh)} residences fully supplied (${t.fh} per house), or ${houses(
            n,
            t.fhBasic
          )} on basic needs alone (${t.fhBasic} per house).`
        : `≈${houses(n, t.fh)} residences at ${t.fh} per house.`
    );
    // Number clears, island and tier stay — the next goal is usually a
    // sibling on the same island.
    setGrowthN("");
  };
  // Route task builder ("from, to, what"), collapsed until asked for.
  // Build 189: which of the "Or add" forms is open under the task box — one
  // at a time, none by default.
  const [addForm, setAddForm] = useState<"grow" | "route" | "checkin" | null>(null);
  // Build 189: which islands are open on the 👥 Residents card (unset = the
  // default: open only when the card lists one island).
  const [popRowOpen, setPopRowOpen] = useState<Record<string, boolean>>({});
  const [routeFrom, setRouteFrom] = useState("");
  const [routeTo, setRouteTo] = useState("");
  const [routeWhat, setRouteWhat] = useState("");
  const canAddRoute = !!(routeWhat.trim() && routeFrom && routeTo && routeFrom !== routeTo);
  const addRoute = () => {
    if (!canAddRoute) return;
    // Tagged with the destination, so the island filter catches it.
    addQuest(
      `${routeTo}: ship ${routeWhat.trim()} from ${routeFrom}`,
      "Route task — set up the trade route in game, tick when it's shipping."
    );
    setRouteWhat(""); // keep from/to: often several goods ride the same route
  };
  // Check-in tasks (build 62) — "I'm leaving this island, remind me to come
  // back". One tap from the island's own block (👁 on its header) or from the
  // row here. It lands at the bottom of the open list, because a check-in is by
  // definition for later. Deliberately just the island: a typed detail only
  // ended up restating a task already on the list (build 66).
  // Is this island already queued for a look? Keeps double-taps from stacking
  // duplicates, and lets the 👁 show it's already done.
  const checkInQueued = (isle: string) =>
    quests.some((q) => !q.done && q.t.startsWith(`${isle}: ${CHECK_IN}`));
  const addCheckIn = (isle: string) => {
    if (!isle || checkInQueued(isle)) return;
    addQuest(checkInText(isle));
  };
  const [ciIsle, setCiIsle] = useState("");
  // Trade flows (build 96): the links ticked on ledger rows, plus every ship
  // route whose from/to/cargo are all filled in — a recorded route already
  // says the same thing, so it links up without any extra bookkeeping.
  const flows = [
    ...(data.islandLinks || []),
    ...(data.ships || []).flatMap((s) =>
      s.from && s.to && s.cargo?.length
        ? s.cargo.map((g) => ({ good: g, from: s.from!, to: s.to! }))
        : []
    ),
  ];
  // Every island's ledger at once, because trade moves goods BETWEEN them:
  // an export subtracts from its source's surplus and lands on its
  // destination, so no island's rows can be finished in isolation.
  // (Shared with the automatic build tasks since build 144 — autotasks.ts.)
  const allLedgers = settledLedgers(data, game);
  // Build 180: what the island would make fully staffed — build advice is
  // priced on this, so a worker shortage asks for houses, not more farms.
  const fullLedgers = settledLedgers(data, game, true);
  // M9 — suggested trade flows: pair one island's leftover with another's
  // shortfall, on the POST-trade ledgers, so accepted links and ship routes
  // are already subtracted and a spent surplus isn't offered twice. With the
  // quest list filtered to one island, only its arrivals/departures show.
  const suggestions = suggestTrades(allLedgers, flows);
  const tradeIdeas = suggestions.filter(
    (s) => !effFilter || s.from === effFilter || s.to === effFilter
  );
  // The route board (build 133) — the same links and ships `flows` was built
  // from, read back as runs. Off the settled ledgers, so its tonnages ARE the
  // island rows' import/export chips rather than a second opinion.
  const routes = routeBoard({
    links: data.islandLinks || [],
    ships: data.ships || [],
    islands,
    ledgers: allLedgers,
    holds: GAME_CONTENT[game].shipHolds,
    slotTons: GAME_CONTENT[game].slotTons,
    upkeeps: GAME_CONTENT[game].shipUpkeep,
    tradeJob: TRADE_JOB,
    gone: [DESTROYED, DECOMMISSIONED],
  });
  // Which ship the board asked the manifest to open, by stored position. Reset
  // once the manifest has taken it, so tapping the same hull twice works.
  const [focusShip, setFocusShip] = useState<number | null>(null);
  // How many islands are missing something. The per-island block works this out
  // again for its own header; doing it here too keeps the tally at the top of
  // the card honest when every island is folded away.
  const islesShort = islands.filter((n) => (allLedgers[n] || []).some((r) => r.fix)).length;
  // 🌱 (build 122) — per region, the fertilities and deposits no island you
  // hold there has. Cape Trelawney folds into the Old World (same list, and
  // the two trade freely). Silent for a region until something is ticked.
  const fertGaps = useMemo(
    () =>
      missingFertilities(
        game,
        islands,
        (n) => (data.islandRegions || {})[n] || "",
        (n) => (data.islandItems || {})[n]?.[FERT_SOCKET] || []
      ),
    [game, islands, data.islandRegions, data.islandItems]
  );
  // Landmark quick-add chips, collapsed per island until asked for.
  const [chipsOpen, setChipsOpen] = useState<Record<string, boolean>>({});
  // Which islands' 👥 resident editors are unfolded. Session-local, like the
  // chips row — the counts themselves live in CompanionData and sync.
  const [popOpen, setPopOpen] = useState<Record<string, boolean>>({});
  // Folded-up islands (build 72). A settled island's block runs to a screenful
  // once it has an inventory, a ledger and a plan check, and you are usually
  // only looking at one of them. Which are folded is remembered per game, and
  // read after mount rather than during render — localStorage isn't there when
  // this component is prerendered on the server.
  const [isleShut, setIsleShut] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let shut: Record<string, boolean> = {};
    try {
      const raw = JSON.parse(localStorage.getItem(ISLE_SHUT_KEY(game)) || "[]");
      if (Array.isArray(raw)) shut = Object.fromEntries(raw.map((n) => [String(n), true]));
    } catch {}
    setIsleShut(shut);
  }, [game]);
  const writeShut = (next: Record<string, boolean>) => {
    try {
      localStorage.setItem(ISLE_SHUT_KEY(game), JSON.stringify(Object.keys(next)));
    } catch {}
    return next;
  };
  const toggleIsle = (name: string) =>
    setIsleShut((cur) => {
      const next = { ...cur };
      if (next[name]) delete next[name];
      else next[name] = true;
      return writeShut(next);
    });
  // Unfold an island and go to it — what the collections roll-up does when you
  // tap an island. Unfolding alone isn't enough: with several islands the one
  // you asked for can open below the fold and look like nothing happened.
  const openIsle = (name: string) => {
    setIsleShut((cur) => {
      if (!cur[name]) return cur;
      const next = { ...cur };
      delete next[name];
      return writeShut(next);
    });
    setTimeout(() => {
      document
        .getElementById(isleDomId(name))
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };
  // Which inventory row has its controls out (build 133), by island and
  // STORED position — so the A–Z sort, which reorders the rows on screen only,
  // can never point it at a different building. One row at a time across the
  // whole card, the way the fleet does it: the point is that the list reads as
  // a list. Not persisted — an open row is a thing you're in the middle of,
  // not a setting.
  const [editItem, setEditItem] = useState<{ isle: string; i: number } | null>(null);
  // Tucked checklists (build 98) — same shape as the fold above, its own key:
  // the island stays open, only its item rows collapse, leaving the ledger.
  const [isleTuck, setIsleTuck] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let tuck: Record<string, boolean> = {};
    try {
      const raw = JSON.parse(localStorage.getItem(ISLE_TUCK_KEY(game)) || "[]");
      if (Array.isArray(raw)) tuck = Object.fromEntries(raw.map((n) => [String(n), true]));
    } catch {}
    setIsleTuck(tuck);
  }, [game]);
  const toggleTuck = (name: string) =>
    setIsleTuck((cur) => {
      const next = { ...cur };
      if (next[name]) delete next[name];
      else next[name] = true;
      try {
        localStorage.setItem(ISLE_TUCK_KEY(game), JSON.stringify(Object.keys(next)));
      } catch {}
      return next;
    });
  // Folded ledgers (build 123) — same shape as the two folds above.
  const [ledgShut, setLedgShut] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let shut: Record<string, boolean> = {};
    try {
      const raw = JSON.parse(localStorage.getItem(ISLE_LEDG_KEY(game)) || "[]");
      if (Array.isArray(raw)) shut = Object.fromEntries(raw.map((n) => [String(n), true]));
    } catch {}
    setLedgShut(shut);
  }, [game]);
  const toggleLedg = (name: string) =>
    setLedgShut((cur) => {
      const next = { ...cur };
      if (next[name]) delete next[name];
      else next[name] = true;
      try {
        localStorage.setItem(ISLE_LEDG_KEY(game), JSON.stringify(Object.keys(next)));
      } catch {}
      return next;
    });
  // What each island's zoo / museum / botanical garden holds (build 91). The
  // panel itself is inside the island fold and then inside the building fold,
  // so the answer to "what's on what island" needed to live outside both.
  const cultureByIsle = useMemo(() => {
    const out = new Map<string, CultureAt[]>();
    for (const n of islands) {
      const at = cultureAt(
        (data.islandChecks || {})[n] || [],
        game,
        (bid) => (data.islandCulture || {})[n]?.[bid] || []
      );
      if (at.length) out.set(n, at);
    }
    return out;
  }, [islands, data.islandChecks, data.islandCulture, game]);
  // Where each island's card sits on the 🏛 tab, for the jump chips up top.
  const cultRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const savedLabel =
    sync === "synced" ? "synced" : sync === "syncing" ? "syncing…" : "saves automatically";

  return (
    <div className="docwrap">
      {/* Build 187: the task list comes FIRST — "I have to scroll for ages just
          to see tasks". The Residents card sits under it. */}
      {section === "tasks" && (
      <div className="card">
        <div className="hd">
          <h2>📜 Quest Tracker</h2>
          {/* Build 189: status and the two list-wide actions sit together at
              the right — they used to be spread across the bar like columns. */}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <span className="muted text-[12px]!">{savedLabel}</span>
          {/* Build 154: tasks for what was already short or already unlocked
              before the app was watching. Shown only while there are some. */}
          {catchN > 0 && (
            <Button
              variant="outline"
              className="linkbtn catchup"
              title={`Add a task for every standing shortfall and every unlock ${effFilter || "your islands"} already passed`}
              onClick={() => catchUp(effFilter)}
            >
              <Fa icon={faRotate} className="mr-1.5" />Catch up{effFilter ? ` ${effFilter}` : ""} · {catchN}
            </Button>
          )}
          {/* Build 171: "removing all of those generated tasks I don't want" —
              every open task the app wrote, in two presses. Not lost for good:
              ⟳ Catch up (above) offers back whatever is still owed. */}
          {autoN > 0 && (
            <Button
              variant="outline"
              className={"linkbtn clearauto" + (armAuto ? " arm" : "")}
              title={`Remove the ${autoN} task${autoN > 1 ? "s" : ""} the app added by itself${effFilter ? ` for ${effFilter}` : ""} — yours stay. Press ⟳ Catch up later to get back the ones still needed.`}
              onClick={() => {
                if (!armAuto) return setArmAuto(true);
                setArmAuto(false);
                clearAutoQuests(effFilter ?? undefined);
              }}
            >
              {armAuto ? `✕ Really remove ${autoN}?` : `✕ Clear ${autoN} automatic${effFilter ? ` on ${effFilter}` : ""}`}
            </Button>
          )}
          </div>
        </div>
        <div className="bd doc">
          {/* A tally, not an essay (build 83). Every button says what it does
              on hover; the paragraph that used to be here said it all again. */}
          {quests.length > 0 && (
            <p className="fleetsum">
              <span>To do ×{awake(openQuests).length}</span>
              {awake(waitQuests).length > 0 && <span>Waiting ×{awake(waitQuests).length}</span>}
              {capHidden.length > 0 && (
                <span className="qcapped" title="Tasks for tiers above an island's limit. Kept, just out of the list — raise the island's 'Grows to' under 👥 Residents and they come back.">
                  {capHidden.length} hidden — above {capIsles.join(", ")}'s limit
                </span>
              )}
              {hiddenN > 0 && (
                <span className="qpaused" title="Their tasks are kept, just out of the list. Resume an island (⏸) to bring them back, or press its chip below to look.">
                  ⏸ {hiddenN} hidden — {[...hiddenBy.keys()].join(", ")} paused
                </span>
              )}
              {doneQuests.length > 0 && <span>Done ×{doneQuests.length}</span>}
            </p>
          )}
          <div className="plrow">
            <Dropdown
              className="qisle"
              ariaLabel="Tag with one of your islands"
              placeholder="🏝 Island…"
              title={
                tagIsle
                  ? `New tasks are tagged ${tagIsle} until you change this`
                  : "Pick an island and every task you add is tagged with it"
              }
              value={tagIsle}
              onChange={(v) => {
                if (v === "__add") {
                  const name = window.prompt("Island name to add:");
                  if (name?.trim()) {
                    // Same ask-where-it-is as the inventory add row, prompt-
                    // sized. Only the 🌍 tag — new islands start blank.
                    const r = (
                      window.prompt(
                        "Where is it?\n1 Old World / Cape Trelawney · 2 New World · 3 Arctic · 4 Enbesa\nEnter = no region",
                        ""
                      ) || ""
                    ).trim();
                    const key = { "1": "ow", "2": "nw", "3": "ar", "4": "en" }[r];
                    addIsland(name, undefined, key);
                    setQuestIsle(name.trim());
                  }
                } else if (v === "__del") {
                  const name = window.prompt(
                    "Remove which island?\n" + islands.join(", ")
                  );
                  if (name?.trim()) removeIsland(name);
                } else {
                  setQuestIsle(v);
                }
              }}
              options={[
                ...(tagIsle ? [{ value: "", label: "No island" }] : []),
                ...islands.map((n) => ({ value: n, label: n })),
                { value: "__add", label: "＋ Add island…" },
                ...(islands.length > 0
                  ? [{ value: "__del", label: "− Remove island…" }]
                  : []),
              ]}
            />
            <Suggest
              options={QUEST_SUGGESTIONS}
              placeholder="Quest or goal… (type for suggestions, Enter to add)"
              value={questDraft}
              onChange={(e) => setQuestDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addTagged();
              }}
            />
            <Button variant="outline"
              className="linkbtn"
              onClick={addTagged}
            >
              <Fa icon={faPlus} className="mr-1.5" />Add
            </Button>
          </div>
          {/* Build 189: the other four ways to add a task were four more rows
              above the list, every one always open. They are one row of
              chips now; pressing one opens its boxes underneath, one at a
              time. The typed box above is the one used a dozen times a day. */}
          <div className="chips qmoreadd mb-2 items-center">
            <span className="muted text-[12px]">Or add:</span>
              <Dropdown
                className="qisle qstory"
              ariaLabel="Add a story questline or add-on goal"
              placeholder="Story questline…"
              value=""
              // The note used to be a tooltip you had to hover for. Our own
              // list can just show it under the name.
              hints
              onChange={(v) => {
                const entry = STORYLINES.flatMap(([, items]) => items).find((s) => s.t === v);
                if (entry) addQuest(entry.t, entry.note);
              }}
              options={STORYLINES.map(([group, items]) => ({
                group,
                options: items.map((s) => ({ value: s.t, label: s.t, title: s.note })),
              }))}
            />
            {GROWTH_TIERS.length > 0 && (
              <Chip
                on={addForm === "grow"}
                title={GAME_CONTENT[game].growthHint || "A goal to grow an island by so many residents"}
                onClick={() => setAddForm(addForm === "grow" ? null : "grow")}
              >
                <Fa icon={faUsers} className="mr-1.5" />
                Population goal
              </Chip>
            )}
            {islands.length >= 2 && (
              <Chip
                on={addForm === "route"}
                title="Task to set up a trade route — from island, to island, what good"
                onClick={() => setAddForm(addForm === "route" ? null : "route")}
              >
                <Fa icon={faShip} className="mr-1.5" />
                Route task
              </Chip>
            )}
            {islands.length > 0 && (
              <Chip
                on={addForm === "checkin"}
                title="Task to come back to an island later — the 👁 on an island block does the same in one press"
                onClick={() => {
                  if (addForm !== "checkin") setCiIsle(tagIsle || effFilter || islands[0] || "");
                  setAddForm(addForm === "checkin" ? null : "checkin");
                }}
              >
                <Fa icon={faEye} className="mr-1.5" />
                Check back in
              </Chip>
            )}
          </div>
          {/* 📈 growth goal: island, tier, number — one row (asked for over
              the old curated menu of every milestone, which was overkill).
              The tier list scopes to the picked island's region; the note on
              the added goal still works the residences out. */}
          {GROWTH_TIERS.length > 0 && addForm === "grow" && (
            <div className="plrow qaddform">
              <span
                className="muted"
                style={{ alignSelf: "center", flex: "0 0 auto" }}
                title={GAME_CONTENT[game].growthHint}
              >
                📈
              </span>
              <Dropdown
                className="qisle"
                ariaLabel="Which island grows"
                placeholder="🏝 island…"
                value={goalIsle}
                onChange={setGrowthIsle}
                options={[
                  { value: "", label: "(no island)" },
                  ...islands.map((n) => ({ value: n, label: n })),
                ]}
              />
              <Dropdown
                className="qisle"
                ariaLabel="Which tier grows"
                placeholder="tier…"
                title={GAME_CONTENT[game].growthHint}
                value={goalTid ?? ""}
                onChange={(v) => setGrowthTid(v || null)}
                options={goalTiers.map((t) => ({
                  value: t.tid,
                  label:
                    growthRegions.size > 1 && !goalRegion
                      ? `${t.lbl} · ${REGION_LABEL(t.region)}`
                      : t.lbl,
                }))}
              />
              <Input
                type="number"
                min={1}
                style={{ width: 96, flex: "0 0 auto" }}
                placeholder="how many"
                aria-label="How many residents to add"
                value={growthN}
                onChange={(e) => setGrowthN(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addGrowth();
                }}
              />
              <Button variant="outline"
                className="linkbtn"
                disabled={!goalTid || !(Math.floor(Number(growthN)) > 0)}
                onClick={addGrowth}
              >
                <Fa icon={faPlus} className="mr-1.5" />Add
              </Button>
              <Button variant="ghost" className="plx" title="Close" onClick={() => setAddForm(null)}>
                ✕
              </Button>
            </div>
          )}
          {islands.length >= 2 && addForm === "route" && (
            <div className="plrow qaddform">
              <Dropdown
                className="qisle"
                ariaLabel="From island"
                value={routeFrom}
                onChange={setRouteFrom}
                options={[
                  { value: "", label: "From…" },
                  ...islands.map((n) => ({ value: n, label: n })),
                ]}
              />
              <Dropdown
                className="qisle"
                ariaLabel="To island"
                value={routeTo}
                onChange={setRouteTo}
                options={[
                  { value: "", label: "→ To…" },
                  ...islands.map((n) => ({ value: n, label: n })),
                ]}
              />
              <Suggest
                options={GOOD_NAMES}
                placeholder="What… e.g. Rum (Enter to add)"
                value={routeWhat}
                onChange={(e) => setRouteWhat(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addRoute();
                }}
              />
              <Button variant="outline"
                className="linkbtn"
                disabled={!canAddRoute}
                title={
                  canAddRoute
                    ? "Add the route task"
                    : "Pick two different islands and a good"
                }
                onClick={addRoute}
              >
                <Fa icon={faPlus} className="mr-1.5" />Add
              </Button>
              <Button variant="ghost" className="plx" title="Close" onClick={() => setAddForm(null)}>
                ✕
              </Button>
            </div>
          )}
          {islands.length > 0 && addForm === "checkin" && (
            <div className="plrow qaddform">
              <Dropdown
                className="qisle"
                ariaLabel="Which island to check back in on"
                value={ciIsle}
                onChange={setCiIsle}
                options={islands.map((n) => ({ value: n, label: n }))}
              />
              <Button variant="outline"
                className="linkbtn"
                disabled={!ciIsle || checkInQueued(ciIsle)}
                title={
                  ciIsle && checkInQueued(ciIsle)
                    ? `${ciIsle} is already on the list to check back in`
                    : `Adds “${checkInText(ciIsle)}” to the bottom of the list`
                }
                onClick={() => {
                  addCheckIn(ciIsle);
                  setAddForm(null);
                }}
              >
                <Fa icon={faPlus} className="mr-1.5" />Add
              </Button>
              <Button variant="ghost" className="plx" title="Close" onClick={() => setAddForm(null)}>
                ✕
              </Button>
            </div>
          )}
          {filterIslands.length > 0 && (
            <div className="chips qfilter">
              <Chip
                on={!effFilter}
                title="Show every quest"
                onClick={() => setIsleFilter(null)}
              >
                All
              </Chip>
              {filterIslands.map((n) => (
                <Chip
                  key={n}
                  on={effFilter === n}
                  title={`Only ${n}'s quests`}
                  onClick={() => {
                    setIsleFilter(isleFilter === n ? null : n);
                    if (isleFilter !== n) setQuestIsle(n);
                  }}
                >
                  {pausedIsles.has(n) ? "⏸" : "🏝"} {n}
                  {(openCounts.get(n) || 0) > 0 && <> · {openCounts.get(n)}</>}
                  {(waitCounts.get(n) || 0) > 0 && <> ⏳{waitCounts.get(n)}</>}
                </Chip>
              ))}
            </div>
          )}
          {/* Build 172: pause right where the tasks are. Pick an island's chip
              and its ⏸ is here — including islands you took off the 👥
              Residents card, which had no pause on this page at all. */}
          {effFilter && (
            <div className="chips qpausehere mb-2 items-center">
              <Chip
                on={pausedIsles.has(effFilter)}
                aria-label={`Pause ${effFilter} from the task list`}
                title={
                  pausedIsles.has(effFilter)
                    ? `${effFilter} is paused — its tasks are out of the main list. Press to resume.`
                    : `Pause ${effFilter} — its tasks leave the to-do list and no more are shown until you resume. Nothing is deleted.`
                }
                onClick={() =>
                  setIslandSetup(effFilter, pausePatch(data.islandSetups?.[effFilter], !pausedIsles.has(effFilter)))
                }
              >
                {pausedIsles.has(effFilter) ? `⏸ ${effFilter} is paused · press to resume` : `⏸ Pause ${effFilter}`}
              </Chip>
              {pausedIsles.has(effFilter) && (
                <span className="muted text-[12px]">You are looking at a paused island — these are hidden from "All".</span>
              )}
            </div>
          )}
          <div id="questList">
            {visOpen.length ? (
              visOpen.map(({ q, i }, k) => (
                <div className="plitem questrow" key={`${i}:${q.t}`}>
                  {/* The box ticks the task, and nothing else does (build 78).
                      This used to be a <Label>, so any tap on the row — reading
                      it on a phone, following a link in the text — completed
                      the thing you were only looking at. */}
                  <div className="qmain basis-[420px]!">
                    <Checkbox
                      checked={q.done}
                      title="Tick off"
                      aria-label={`Tick off ${q.t}`}
                      onCheckedChange={(v) => toggleQuest(i, v === true)}
                    />
                    {questBody(q)}
                  </div>
                  {q.wr && (
                    <Chip
                      className="schip qrang"
                      title={
                        q.wr === "deps"
                          ? "The last task it was waiting on got ticked off while you were playing, so it came back up here — press to clear the mark"
                          : "Its timer ran out while you were playing, so it came back up here — press to clear the mark"
                      }
                      onClick={() => clearQuestRang(i)}
                    >
                      {q.wr === "deps" ? "⛓ unblocked" : "⏰ time's up"}
                    </Chip>
                  )}
                  {/* The rest of "waiting on…" reaches the open list too (build
                      73): a good you're short of, answered where the task
                      already is. Before this you had to park the task first and
                      then find its row in the fold, which is a lot of ceremony
                      for "no bricks yet". Anything else it might be waiting on
                      is still free text on the parked row. */}
                  <Dropdown
                    className="wpick"
                    ariaLabel={`Park ${q.t}`}
                    title="Can't do it yet? Park it — and say what you're short of, without leaving the list."
                    placeholder="⏳ Not now"
                    value=""
                    onChange={(v) => {
                      if (v === "park") setQuestWaiting(i, true);
                      else if (v.startsWith("g:")) setQuestWaitNote(i, v.slice(2));
                    }}
                    options={[
                      { value: "park", label: "⏳ Park it — I'll say why later" },
                      {
                        group: "Waiting on a good",
                        options: GOOD_NAMES.map((g) => ({ value: `g:${g}`, label: g })),
                      },
                    ]}
                  />
                  {/* Build 178: the everyday actions are back ON the row, as
                      icons — build 171 put all of them behind ⋯ and "move to
                      end" became two presses. Out in the open: up, down, to
                      the end, ⏳ not now, skip, look up, remove. Behind ⋯: the
                      three wide ones — wait for a task, island, timer. */}
                  <Button variant="ghost"
                    className="plx qmove"
                    title="Move up — do sooner"
                    aria-label={`Move ${q.t} up`}
                    disabled={k === 0}
                    onClick={() => swapQuests(i, visOpen[k - 1].i)}
                  >
                    <Fa icon={faArrowUp} />
                  </Button>
                  <Button variant="ghost"
                    className="plx qmove"
                    title="Move down — do later"
                    aria-label={`Move ${q.t} down`}
                    disabled={k === visOpen.length - 1}
                    onClick={() => swapQuests(i, visOpen[k + 1].i)}
                  >
                    <Fa icon={faArrowDown} />
                  </Button>
                  <Button variant="ghost"
                    className="plx qmove taskLater"
                    title={effFilter ? `Move to the end of ${effFilter}’s open tasks` : "Move to the end of the open list"}
                    aria-label={`Move ${q.t} to the end`}
                    disabled={k === visOpen.length - 1}
                    onClick={() => moveQuestAfter(i, visOpen[visOpen.length - 1].i)}
                  >
                    <Fa icon={faAnglesDown} /><span className="ml-1 text-[11px]">To end</span>
                  </Button>
                  {/* Skip (build 163): an automatic task for something you
                      aren't making on this island — gone, and not asked again. */}
                  {(() => {
                    const sk = skipTarget(data, game, q, why);
                    return sk ? (
                      <Button
                        variant="ghost"
                        className="plx qskip"
                        aria-label={`Skip ${q.t}`}
                        title={`Skip — not doing ${sk.name} on ${sk.island}. Removes this and stops asking; bring it back from the 👥 Residents card.`}
                        onClick={() => skipQuest(i)}
                      >
                        <Fa icon={faForwardStep} /><span className="ml-1 text-[11px]">Skip</span>
                      </Button>
                    ) : null;
                  })()}
                  {/* Build 186: make it on another island — the task, and all
                      that feeds it, moves there. Not for a silo. */}
                  {(() => {
                    const here = questIsland(q.t, islands);
                    const b = taskBuilding(q.t);
                    const w = here && b && q.note?.startsWith(BUILD_TASK_NOTE) ? why[here]?.[b] : undefined;
                    const others = islands.filter((n) => n !== here);
                    return w && here && !/^silo on /i.test(b || "") && others.length ? (
                      <Dropdown className="wpick qmakeon" value=""
                        ariaLabel={`Make ${w.good} for ${here} on another island`}
                        placeholder="Make on…"
                        onChange={(v) => v && makeOn(w.good, v, here)}
                        options={others.map((o) => ({ value: o, label: o }))} />
                    ) : null;
                  })()}
                  <Button asChild variant="ghost" className="plx">
                    <a
                      href={wikiUrl(q.t, game)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Look up ${q.t}`}
                      title="Look up on the Anno 1800 wiki"
                    >
                      <Fa icon={faArrowUpRightFromSquare} /><span className="ml-1 text-[11px]">Wiki</span>
                    </a>
                  </Button>
                  <Button variant="ghost" className="plx" title="Remove task" aria-label={`Remove ${q.t}`} onClick={() => removeQuest(i)}>
                    <Fa icon={faXmark} /><span className="ml-1 text-[11px]">Remove</span>
                  </Button>
                  <Button
                    variant="ghost"
                    className={"plx qmore" + (moreTask === `${i}:${q.t}` ? " on" : "")}
                    aria-expanded={moreTask === `${i}:${q.t}`}
                    aria-label={`More for ${q.t}`}
                    title="Wait for another task, change island, set a timer"
                    onClick={() => setMoreTask(moreTask === `${i}:${q.t}` ? null : `${i}:${q.t}`)}
                  >
                    {moreTask === `${i}:${q.t}` ? "✓ Done" : <><Fa icon={faEllipsis} /><span className="ml-1 text-[11px]">More</span></>}
                  </Button>
                  {moreTask === `${i}:${q.t}` && (
                  <>
                  <TaskDependency index={i} task={q} />
                  {islePick(i, q)}
                  {/* Timers belong on any task, not only parked ones (build
                      77): setting one parks the task, and it comes back to the
                      top when the clock runs out. */}
                  <Dropdown
                    className="tpick"
                    ariaLabel={`Set a timer on ${q.t}`}
                    title="Waiting on nothing but time — a ship crossing, a build finishing? Give it a rough length: the task parks itself and comes back to the top when the clock runs out."
                    placeholder="⏱"
                    value=""
                    onChange={(v) => setQuestTimer(i, Number(v))}
                    options={TIMER_MINS.map((m) => ({
                      value: String(m),
                      label: m === 60 ? "1 hour" : `${m} min`,
                    }))}
                  />
                  </>
                  )}
                </div>
              ))
            ) : (
              <div className="empty">
                {visWait.length
                  ? `Nothing you can do yet — ${visWait.length} waiting below.`
                  : effFilter
                    ? `Nothing open for ${effFilter}.`
                    : visDone.length
                      ? "All caught up — nothing open."
                      : hiddenN > 0
                        ? `Nothing to do — ${hiddenN} task${hiddenN > 1 ? "s" : ""} hidden while ${[...hiddenBy.keys()].join(", ")} ${hiddenBy.size > 1 ? "are" : "is"} paused.`
                        : "No quests tracked — add one above."}
              </div>
            )}
            {visWait.length > 0 && (
              <div className="waitblk">
                <Button variant="outline" className="linkbtn" onClick={() => setShowWait((v) => !v)}>
                  {showWait ? "▾" : "▸"} ⏳ {visWait.length} waiting
                </Button>
                {showWait &&
                  visWait.map(({ q, i }) => (
                    <div className="plitem questrow waiting" key={`${i}:${q.t}`}>
                      <div className="qmain">
                        <Checkbox
                          checked={q.done}
                          title="Tick off"
                          aria-label={`Tick off ${q.t}`}
                          onCheckedChange={(v) => toggleQuest(i, v === true)}
                        />
                        {questBody(q)}
                      </div>
                      {/* One chip per task in the way — tap to unlink. The task
                          comes back on its own when the LAST of them is ticked
                          off, so several can be queued up (build 70). */}
                      {blockersOf(q).map((b) => (
                        <Chip
                          key={b}
                          className="schip wqchip"
                          title={`Waiting on “${b}” — press to unlink. This task frees itself once every blocker is ticked off.`}
                          onClick={() => removeQuestBlocker(i, b)}
                        >
                          ⛓ {b} ✕
                        </Chip>
                      ))}
                      {islePick(i, q)}
                      <TaskDependency index={i} task={q} />
                      {/* Most waits are for a material, so the box suggests the
                          game's goods (build 71) — and shows the picture once
                          the note names one. Still free text: "a ship", "the
                          next region" and the like are just as valid. */}
                      <GoodIcon name={q.wn} game={game} />
                      <Suggest
                        options={GOOD_NAMES}
                        className="wnote"
                        placeholder="waiting on… e.g. Bricks"
                        title="What you're short of. Type any good for the list to suggest it, or anything else — a ship, an unlock. Use ⛓ to wait on another task instead."
                        defaultValue={q.wn || ""}
                        onBlur={(e) => setQuestWaitNote(i, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                      />
                      {q.wt ? (
                        // On the clock: the countdown replaces the picker, and
                        // tapping it calls the wait off early.
                        <Chip
                          className="schip qtimer"
                          title={`Frees itself at ${new Date(q.wt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })} — press to cancel the timer`}
                          onClick={() => setQuestTimer(i, null)}
                        >
                          ⏱ {countdown(q.wt - now)}
                        </Chip>
                      ) : (
                        <Dropdown
                          className="tpick"
                          ariaLabel={`Set a timer on ${q.t}`}
                          title="Waiting on nothing but time — a ship crossing, a build finishing? Give it a rough length and the task frees itself when the clock runs out."
                          placeholder="⏱"
                          value=""
                          onChange={(v) => setQuestTimer(i, Number(v))}
                          options={TIMER_MINS.map((m) => ({
                            value: String(m),
                            label: m === 60 ? "1 hour" : `${m} min`,
                          }))}
                        />
                      )}
                      <Button variant="ghost"
                        className="plx qmove qwait"
                        title="Unblocked — back to the top of the list"
                        onClick={() => setQuestWaiting(i, false)}
                      >
                        ⤒
                      </Button>
                      <Button variant="ghost" className="plx" title="Remove quest" onClick={() => removeQuest(i)}>
                        ✕
                      </Button>
                    </div>
                  ))}
              </div>
            )}
            {visDone.length > 0 && (
              <div className="doneblk">
                <Button variant="outline" className="linkbtn" onClick={() => setShowDone((v) => !v)}>
                  {showDone ? "▾" : "▸"} {visDone.length} completed
                </Button>
                {/* Clearing used to be inside the fold, so you had to open it
                    to find it — and it was missing entirely under an island
                    filter (build 78). It takes two taps: the list is history
                    you can't get back, and it now sits in easy reach. */}
                <Button variant="outline"
                  className={"linkbtn" + (armClear ? " arm" : "")}
                  title={
                    effFilter
                      ? `Drop ${effFilter}'s completed tasks from the list`
                      : "Drop every completed task from the list"
                  }
                  onClick={() => {
                    if (!armClear) return setArmClear(true);
                    setArmClear(false);
                    clearDoneQuests(effFilter ?? undefined);
                  }}
                >
                  {armClear
                    ? `✕ Really clear ${visDone.length}?`
                    : `✕ Clear ${visDone.length} completed${effFilter ? ` on ${effFilter}` : ""}`}
                </Button>
                {showDone &&
                  visDone.map(({ q, i }) => (
                    <div className="plitem questrow done" key={`${i}:${q.t}`}>
                      <div className="qmain">
                        <Checkbox
                          checked={q.done}
                          title="Untick to reopen"
                          aria-label={`Reopen ${q.t}`}
                          onCheckedChange={(v) => toggleQuest(i, v === true)}
                        />
                        <span style={{ flex: 1 }}>{linkify(q.t)}</span>
                      </div>
                      <Button variant="ghost" className="plx" title="Remove quest" onClick={() => removeQuest(i)}>
                        ✕
                      </Button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>
      )}
      {/* 👥 Residents on the Tasks page (build 153): the number you read off
          the game is the thing that moves the queue — crossing an unlock
          writes its tasks, and the ledger's shortfalls follow — so it is
          editable here, beside the list it feeds, with the next unlock named.
          Same store call as the island card's editor; nothing new is stored. */}
      {section === "tasks" && GROWTH_TIERS.length > 0 && islands.length > 0 && (
      <div className="card" id="taskpop">
        <div className="hd">
          <h2>👥 Residents</h2>
          <span className="muted text-[12px]!">type what the game shows — unlocks join the queue</span>
        </div>
        <div className="bd doc">
          {/* Build 155: pick which islands this card lists. Lit = listed. The
              choice rides the island's setup, so it syncs and survives renames. */}
          {!effFilter && islands.length > 1 && (
            <div className="chips taskpoppick mb-3">
              {islands.map((n) => {
                const shown = !data.islandSetups?.[n]?.hidePop;
                return (
                  <Chip
                    key={n}
                    on={shown}
                    title={shown ? `Hide ${n} from this card` : `Show ${n} on this card`}
                    onClick={() => setIslandSetup(n, { hidePop: shown ? true : undefined })}
                  >
                    🏝 {n}
                  </Chip>
                );
              })}
            </div>
          )}
          {(effFilter
            ? islands.filter((n) => n === effFilter)
            : islands.filter((n) => !data.islandSetups?.[n]?.hidePop)
          ).map((name) => {
            const rn = REGION_NUM[(data.islandRegions || {})[name] || ""];
            const tiers = rn ? GROWTH_TIERS.filter((t) => t.region === rn) : GROWTH_TIERS;
            const pops = (data.islandPop || {})[name] || {};
            const goal = GAME_CONTENT[game].populationGoals ? populationGoal(data, name) : null;
            const next = goal?.upcoming[0];
            const nextLbl = next && GROWTH_TIERS.find((t) => t.tid === next.tier)?.lbl;
            const paused = islandPaused(data.islandSetups?.[name]);
            // Build 189: an island here is ONE line until you open it — the
            // card was 1,800px of boxes for seven islands, under the list it
            // feeds. The line says who lives there and what is short, which
            // is what you came to check; the boxes are a press away. A card
            // listing a single island (or filtered to one) opens it for you.
            const alone =
              !!effFilter || islands.filter((n) => !data.islandSetups?.[n]?.hidePop).length < 2;
            const open = popRowOpen[name] ?? alone;
            const living = tiers.filter((t) => (pops[t.tid] || 0) > 0);
            const shortN = (allLedgers[name] || []).filter(
              (r) => r.res && !r.traded && r.net <= -0.005
            ).length;
            return (
              <div className={"taskpoprow border-t border-(color:--line)" + (open ? " pb-2" : " shut")} key={name}>
                <Button
                  className="taskpoptog flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-left hover:bg-(--panel2)"
                  aria-expanded={open}
                  title={open ? `Fold ${name}` : `Open ${name} — residents, houses and its switches`}
                  onClick={() => setPopRowOpen((o) => ({ ...o, [name]: !open }))}
                >
                  <Fa icon={open ? faChevronDown : faChevronRight} className="w-3 text-[10px] text-(--dim)" />
                  <strong className="text-[13px]">{name}</strong>
                  <span className="muted text-[12px]">
                    {living.length
                      ? living.map((t) => `${t.lbl} ${fmt(pops[t.tid], 0)}`).join(" · ")
                      : "no residents typed yet"}
                  </span>
                  <span className="ml-auto flex items-center gap-3 text-[12px]">
                    {shortN > 0 && (
                      <strong className="whitespace-nowrap">
                        <Fa icon={faTriangleExclamation} className="mr-1" />
                        {shortN} short
                      </strong>
                    )}
                    {paused && <span className="muted whitespace-nowrap">⏸ paused</span>}
                  </span>
                </Button>
                {open && (
                <>
                <div className="ipopedit">
                  {tiers.map((t) => (
                    <Label className="ipoptier" key={t.tid}>
                      {t.lbl}
                      <Input
                        type="number"
                        min={0}
                        step={10}
                        placeholder="0"
                        aria-label={`${t.lbl} on ${name}`}
                        value={pops[t.tid] || ""}
                        onChange={(e) =>
                          setIslandPop(
                            name,
                            t.tid,
                            Math.max(0, Math.floor(Number(e.target.value)) || 0)
                          )
                        }
                      />
                    </Label>
                  ))}
                </div>
                {/* Build 164: houses, the lifestyle switch, and what is
                    short or only just covered — all where the number is typed.
                    Build 167: ONE row of controls per island — ⏸ pause, the
                    cap, lifestyle — instead of three rows of tiny chips. Pause
                    (build 165) stops the "reach …" and unlock tasks only; the
                    shortfall tasks carry on, the people there still eat. */}
                <ResidentExtras
                  game={game}
                  island={name}
                  tiers={tiers}
                  pop={pops}
                  houses={data.islandSetups?.[name]?.houses || {}}
                  setHouses={(houses) => setIslandSetup(name, { houses })}
                  quarters={data.islandSetups?.[name]?.quarters || {}}
                  setQuarters={(quarters) => setIslandSetup(name, { quarters })}
                  cfg={data.popCfg || DEFAULT_POP_CFG}
                  setPopCfg={setPopCfg}
                  rows={allLedgers[name] || []}
                  work={islandWorkforce(data.islandChecks?.[name] || [], pops, data.islandRegions?.[name] || "", game)}
                  pooled={running(data.islandChecks?.[name] || [], pier)}
                  controls={
                    GAME_CONTENT[game].populationGoals ? (
                      <>
                        <Chip
                          on={paused}
                          className="taskpoppause"
                          aria-label={`Pause ${name}`}
                          title={
                            paused
                              ? `${name} is paused — its tasks are hidden from the to-do list. Press to resume and bring them back.`
                              : `Pause ${name} — its tasks leave the to-do list and no new ones are asked for until you resume. Nothing is deleted.`
                          }
                          onClick={() => setIslandSetup(name, pausePatch(data.islandSetups?.[name], !paused))}
                        >
                          {paused ? "⏸ Paused · press to resume" : "⏸ Pause island"}
                        </Chip>
                        {tierLine(data, name).length > 1 && (
                          <Dropdown
                            className="planlink taskpopcap"
                            ariaLabel={`Highest tier to grow ${name} to`}
                            title="How far this island should grow. Tasks for anything above it leave the to-do list — nothing is deleted, raise it later and they come back."
                            value={data.islandSetups?.[name]?.growth?.cap || ""}
                            onChange={(v) =>
                              setIslandSetup(name, {
                                growth: { ...data.islandSetups?.[name]?.growth, cap: v || undefined },
                              })
                            }
                            options={[
                              { value: "", label: "Grows to: any tier" },
                              ...tierLine(data, name).map((t, k) => ({
                                value: t,
                                label: `Grows to: ${GROWTH_TIERS.find((x) => x.tid === t)?.lbl || t}${k === 0 ? " only" : ""}`,
                              })),
                            ]}
                          />
                        )}
                      </>
                    ) : null
                  }
                />
                {/* Build 163: what you've skipped on it, one press to bring back. */}
                {GAME_CONTENT[game].populationGoals &&
                  (data.islandSetups?.[name]?.growth?.off || []).length > 0 && (
                  <div className="chips taskpopskip mt-1.5 items-center">
                    <span className="muted text-[12px]">Skipping:</span>
                    {(data.islandSetups?.[name]?.growth?.off || []).map((x) => (
                      <Chip
                        key={x}
                        lit
                        title={`Ask for ${x} on ${name} again`}
                        onClick={() => {
                          const g = data.islandSetups?.[name]?.growth;
                          setIslandSetup(name, {
                            growth: { ...g, off: (g?.off || []).filter((y) => y !== x) },
                          });
                        }}
                      >
                        {x} ✕
                      </Chip>
                    ))}
                  </div>
                )}
                {paused ? (
                  <p className="muted taskpopnext text-[12px] mt-1.5 mb-3">
                    Paused — {name}'s tasks are out of the to-do list until you resume. Nothing is deleted.
                  </p>
                ) : next && nextLbl && (
                  <p className="muted taskpopnext text-[12px] mt-1.5 mb-3">
                    Next unlock at <strong>{fmt(next.at, 0)} {nextLbl}</strong>
                    {(pops[next.tier] || 0) > 0 &&
                      ` (${fmt(next.at - (pops[next.tier] || 0), 0)} to go)`}
                    : {next.names.join(", ")}
                  </p>
                )}
                </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      )}
      {/* 🗒 Notes (asked for during M13): a plain notes-to-self list under the
          quests — "this run: don't over-build schnapps". The storage is the
          Playbook era's parking lot, which build 38 unlisted but storage and
          sync kept carrying, so old blobs surface their notes again here.
          Rides the save: a duplicated save keeps its notes, a fresh one
          starts clean. */}
      {section === "tasks" && (
      <div className="card">
        <div className="hd">
          <h2>🗒 Notes</h2>
          <span className="muted text-[12px]!">notes to self — they ride this save</span>
        </div>
        <div className="bd doc">
          {(data.parkinglot || []).map((n, i) => (
            <div className="plitem questrow" key={`${i}:${n}`}>
              <span style={{ flex: 1 }}>{linkify(n)}</span>
              <Button variant="ghost"
                className="plx"
                title="Remove note"
                onClick={() => setNotes((data.parkinglot || []).filter((_, j) => j !== i))}
              >
                ✕
              </Button>
            </div>
          ))}
          <div className="plrow">
            <Input
              placeholder="Leave yourself a note… (Enter to add)"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && noteDraft.trim()) {
                  setNotes([...(data.parkinglot || []), noteDraft]);
                  setNoteDraft("");
                }
              }}
            />
          </div>
        </div>
      </div>
      )}
      {section === "islands" && (
      <div className="card">
        <div className="hd">
          <h2>🏝 Island Inventory</h2>
          <span className="muted text-[12px]!">{savedLabel}</span>
        </div>
        <div className="bd doc">
          {islands.length > 0 && (
            <p className="fleetsum">
              <span>
                {islands.length} island{islands.length > 1 ? "s" : ""}
              </span>
              {islesShort > 0 && <span className="isleshort">⚠ {islesShort} short</span>}
            </p>
          )}
          {/* The zoo/museum/garden roll-up that used to sit here moved with
              the pieces to the 🏛 Culture tab (build 101) — inside this card
              they were three folds deep. The trade suggestions (M9) took the
              spot: cross-island advice belongs above the per-island blocks. */}
          {/* Build 191: both strips are folded to a line each — "it's overload".
              The count says whether it is worth opening. */}
          {tradeIdeas.length > 0 && (
            <details className="mb-2">
            <summary className="cursor-pointer text-[13px] font-medium">
              🧭 {tradeIdeas.length} suggested trade{tradeIdeas.length > 1 ? "s" : ""}
            </summary>
            <div className="trsuggest mt-2">
              <span
                className="muted"
                title="Worked out from the ledgers after every link and ship route has moved its goods: an island's leftover set against another's shortfall. Press one to add the link — the ledger then routes it and the suggestion clears."
              >
                🧭 Suggested:
              </span>
              {tradeIdeas.map((s) => (
                <Button
                  key={`${s.good}|${s.from}|${s.to}`}
                  className="trchip trsug"
                  title={`${s.to} is ${fmt(s.tpm)} t/min short of ${s.good} that ${s.from} has spare — press to link it`}
                  onClick={() => addIslandLink(s.good, s.from, s.to)}
                >
                  <GoodIcon name={s.good} game={game} />
                  {s.good} {fmt(s.tpm)} · {s.from} → {s.to}
                </Button>
              ))}
            </div>
            </details>
          )}
          {fertGaps.length > 0 && (
          <details className="fertsummary">
            <summary className="fertsumhd cursor-pointer mb-1.5!" title="Per region, the fertilities and deposits your islands there cover — ✓ when every one the region can have is on some island. Record an island's own under its 🌱 block.">
              🌱 Region fertilities
              {(() => {
                const n = fertGaps.reduce((t, g) => t + g.missing.fert.length + g.missing.deposits.length, 0);
                return n > 0 ? ` · ${n} missing` : " · full set ✓";
              })()}
            </summary>
            {fertGaps.map((g) => (
            <div
              className={
                "trsuggest fertgaps" +
                (g.missing.fert.length + g.missing.deposits.length === 0 ? " fertfull" : "")
              }
              key={g.key}
            >
              {g.missing.fert.length + g.missing.deposits.length === 0 ? (
                <span
                  className="muted"
                  title={`Every fertility and deposit this region can have is ticked on one of ${g.islands.join(", ")}.`}
                >
                  ✓ {g.label} — <b>full set ✓</b>
                </span>
              ) : (
                <span
                  className="muted"
                  title={
                    `From the 🌱 ticks on ${g.islands.join(", ")}: what the region can have that none of them does. Settle or seed for these.`
                  }
                >
                  {g.label} lacks:
                </span>
              )}
              {g.missing.fert.length + g.missing.deposits.length === 0 ? null : (
                <>
                  {g.missing.fert.map((n) => (
                    <span className="trchip" key={n} title={n}>
                      {shortFertName(n)}
                    </span>
                  ))}
                  {g.missing.deposits.map((n) => (
                    <span className="trchip fertdep" key={n} title={`${n} (deposit)`}>
                      ⛏ {shortFertName(n)}
                    </span>
                  ))}
                </>
              )}
            </div>
            ))}
          </details>
          )}
          <div className="plrow">
            <Dropdown
              className="qisle"
              ariaLabel="Region of the new island"
              title="Where the new island is — sets which buildings the item box suggests. The island starts blank."
              value={isleRegion}
              onChange={setIsleRegion}
              options={ISLAND_STARTERS.map((r) => ({ value: r.key, label: r.label }))}
            />
            <Input
              placeholder="Add island… (Enter to add)"
              value={isleDraft}
              onChange={(e) => setIsleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  addIslandTagged();
                }
              }}
            />
            <Button variant="outline" className="linkbtn" onClick={addIslandTagged}>
              <Fa icon={faPlus} className="mr-1.5" />Add
            </Button>
            <Button variant="outline"
              className={"linkbtn" + (sortAZ ? " on" : "")}
              title="Show every island's items A→Z. Display only — the order you added them in is kept underneath."
              onClick={toggleSort}
            >
              A→Z
            </Button>
            {/* Build 171: every island down to its summary line, or back. */}
            {islands.length > 1 && (
              <Button variant="outline"
                className="linkbtn foldall"
                title={islands.every((n) => isleShut[n]) ? "Open every island" : "Fold every island down to its summary"}
                onClick={() =>
                  setIsleShut(writeShut(
                    islands.every((n) => isleShut[n]) ? {} : Object.fromEntries(islands.map((n) => [n, true]))
                  ))
                }
              >
                {islands.every((n) => isleShut[n]) ? "▾ Open all" : "▸ Fold all"}
              </Button>
            )}
          </div>
          {islands.length ? (
            islands.map((name, idx) => {
              const items = (data.islandChecks || {})[name] || [];
              const have = items.filter((c) => c.done).length;
              const region = (data.islandRegions || {})[name] || "";
              const chipRegion = REGION_ALIAS[region] || region;
              const chips = ISLAND_SUGGESTIONS.filter(
                (s) =>
                  (!s.regions || !chipRegion || s.regions.includes(chipRegion)) &&
                  !items.some((c) => c.t.toLowerCase() === s.t.toLowerCase())
              ).map((s) => s.t);
              const ledger = allLedgers[name] || [];
              const canBuild = (t: string) => canBuildHere(t, REGION_NUM[region], game);
              const inventoryLine = (t: string) =>
                items.find(c => c.t.trim().toLowerCase() === t.toLowerCase());
              const plan = (data.islandPlans || {})[name];
              const shut = !!isleShut[name];
              const tuck = !!isleTuck[name];
              const lshut = !!ledgShut[name];
              // Build 171: a folded island is a SUMMARY — name, residents, one
              // line saying what is short, and ⏸. Its ledger shows as the
              // folded head whatever the ledger's own fold says; 👁 and ✕ wait
              // for the island to be opened.
              const lfold = lshut || shut;
              const shortN = ledger.filter((r) => r.fix).length;
              const cul = cultureByIsle.get(name) || [];
              // 🌱 count for the folded header — only once something's ticked.
              const fertList = regionFertility(game, region);
              const fertHave = fertList
                ? ((data.islandItems || {})[name]?.[FERT_SOCKET] || []).filter(
                    (n) => fertList.fert.includes(n) || fertList.deposits.includes(n)
                  ).length
                : 0;
              // 👥 residents (M8): this island's headcounts, and the tiers its
              // 🌍 region can even house — untagged islands get the full list.
              const pops = (data.islandPop || {})[name] || {};
              const popTiers = REGION_NUM[region]
                ? GROWTH_TIERS.filter((t) => t.region === REGION_NUM[region])
                : GROWTH_TIERS;
              return (
                <div
                  className={"isleblk" + (shut ? " shut" : "")}
                  key={name}
                  id={isleDomId(name)}
                >
                  <div className="islehd">
                    <h4>
                      <Button
                        className="isletog"
                        aria-expanded={!shut}
                        title={shut ? `Open ${name}` : `Fold ${name} away`}
                        onClick={() => toggleIsle(name)}
                      >
                        {shut ? "▸" : "▾"} 🏝 {name}
                      </Button>
                    </h4>
                    {shut ? (
                      <span className="muted">
                        {have}/{items.length}
                      </span>
                    ) : (
                      <Button
                        className="isletuck"
                        aria-expanded={!tuck}
                        title={
                          tuck
                            ? "Show the checklist"
                            : "Tuck the checklist away — the ledger stays"
                        }
                        onClick={() => toggleTuck(name)}
                      >
                        {tuck ? "▸" : "▾"} {have}/{items.length}
                      </Button>
                    )}
                    {/* The ledger now shows even folded (build 99), carrying
                        its own ⚠ line — no separate short badge needed. */}
                    {/* …and what its collections are up to, for the same
                        reason: it's a thing you'd otherwise open it to see. */}
                    {shut && fertHave > 0 && fertList && (
                      <span
                        className="isleculture"
                        title={`${fertHave} of the ${
                          fertList.fert.length + fertList.deposits.length
                        } fertilities and deposits this region can have`}
                      >
                        🌱 {fertHave}/{fertList.fert.length + fertList.deposits.length}
                      </span>
                    )}
                    {shut && cul.length > 0 && (
                      <span
                        className="isleculture"
                        title={cul
                          .map(
                            (a) =>
                              `${a.b.label}: ${a.have}/${a.total} ${a.b.noun}s, ` +
                              `${a.complete}/${a.sets} sets done`
                          )
                          .join(" · ")}
                      >
                        {cul.map((a) => (
                          <span key={a.b.id}>
                            {CULTURE_EMOJI[a.b.id] || "🏛"} {a.have}/{a.total}
                          </span>
                        ))}
                        {cul.some((a) => a.nearly > 0) && (
                          <em
                            className="cuflag"
                            title="Sets one piece short — open it for which piece"
                          >
                            ⚑{cul.reduce((n, a) => n + a.nearly, 0)}
                          </em>
                        )}
                      </span>
                    )}
                    {!shut && (
                      <>
                    <Dropdown
                      className="planlink"
                      ariaLabel={`Region of ${name}`}
                      title="Which world this island is in — building suggestions only offer that world's buildings. Amend any time; you can still type any name."
                      value={region}
                      onChange={(v) => setIslandRegion(name, v || null)}
                      options={[
                        { value: "", label: "🌍 region…" },
                        ...Object.entries(REGION_LABELS).map(([k, l]) => ({
                          value: k,
                          label: l as string,
                        })),
                      ]}
                    />
                    {plan ? (
                      <Chip
                        lit className="schip"
                        title={`Linked plan “${plan.name}” — built vs planned below. Press to unlink.`}
                        onClick={() => {
                          if (window.confirm(`Unlink plan “${plan.name}” from ${name}?`))
                            setIslandPlan(name, null);
                        }}
                      >
                        🎯 {plan.name}
                      </Chip>
                    ) : (
                      <Dropdown
                        className="planlink"
                        ariaLabel={`Link a calculator plan to ${name}`}
                        placeholder="🎯 Link plan…"
                        title="Link a calculator plan — the island block then shows built vs planned"
                        value=""
                        onChange={(v) => {
                          if (v === "__cur") {
                            const nm = window.prompt(
                              "Name this snapshot of the calculator:",
                              "Calc snapshot"
                            );
                            if (nm !== null)
                              setIslandPlan(name, {
                                name: nm.trim() || "Calc snapshot",
                                st: calcState,
                              });
                          } else if (v) {
                            const p = savedPlans.find((x) => x.id === v);
                            if (p)
                              setIslandPlan(name, {
                                name: p.name,
                                st: { ...DEFAULT_STATE, ...p.data },
                              });
                          }
                        }}
                        options={[
                          { value: "__cur", label: "Current calculator setup" },
                          ...savedPlans.map((p) => ({ value: p.id, label: `💾 ${p.name}` })),
                        ]}
                      />
                    )}
                      </>
                    )}
                    {!shut && (
                    <Button variant="ghost"
                      className={"plx qmove qeye" + (checkInQueued(name) ? " on" : "")}
                      title={
                        checkInQueued(name)
                          ? `${name} is already on the quest list to check back in`
                          : `Leaving ${name}? Add a task to come back and look it over`
                      }
                      disabled={checkInQueued(name)}
                      onClick={() => addCheckIn(name)}
                    >
                      👁
                    </Button>
                    )}
                    {/* ⏸ (build 168): the island's one pause — the same switch as
                        on the Tasks page's 👥 Residents row. It replaced 💤
                        sleep (build 161) and ⏸ pause growth (build 165). */}
                    <Chip
                      className="qsleep"
                      on={islandPaused(data.islandSetups?.[name])}
                      aria-label={`Pause ${name}`}
                      title={
                        islandPaused(data.islandSetups?.[name])
                          ? `${name} is paused — its tasks are hidden from the to-do list. Press to resume and bring them back.`
                          : `Pause ${name} — its tasks leave the to-do list and no new ones are asked for until you resume. Nothing is deleted.`
                      }
                      onClick={() =>
                        setIslandSetup(name, pausePatch(data.islandSetups?.[name], !islandPaused(data.islandSetups?.[name])))
                      }
                    >
                      {islandPaused(data.islandSetups?.[name]) ? "⏸ Paused" : "⏸ Pause"}
                    </Chip>
                    {!shut && (
                    <Button variant="ghost"
                      className="plx"
                      title="Remove island and its checklist"
                      onClick={() => {
                        if (window.confirm(`Remove ${name} and its checklist?`))
                          removeIsland(name);
                      }}
                    >
                      ✕
                    </Button>
                    )}
                  </div>
                  {!shut && (
                    <>
                  {GAME_CONTENT[game].portRegions?.includes(region) && (
                    <IslandSetupPanel island={name} goods={GOOD_NAMES} ledger={ledger} />
                  )}
                  <div className="inventoryTools">
                  {!tuck && (
                  <div className="plrow">
                    <Suggest
                      // The good rides as the hint, so the list also matches
                      // what a building MAKES — typing "Sausages" offers the
                      // Slaughterhouse. Picking still inserts the building,
                      // which is what parses.
                      options={itemSuggestions(region).map((b) => {
                        const g = iconGoodName(b, game);
                        return g && g !== b ? { value: b, hint: g } : b;
                      })}
                      placeholder="Add building or search by good…"
                      value={itemDrafts[name] || ""}
                      onChange={(e) => setItemDrafts((s) => ({ ...s, [name]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          addIslandCheck(name, itemDrafts[name] || "");
                          setItemDrafts((s) => ({ ...s, [name]: "" }));
                        }
                      }}
                    />
                  </div>
                  )}
                  {!tuck && chips.length > 0 && (
                    <div className="ichips">
                      {chipsOpen[name] ? (
                        <>
                          {chips.map((s) => (
                            <Chip
                              key={s}

                              title={`One press: ${name} has ${s}`}
                              onClick={() => addIslandCheck(name, s)}
                            >
                              ＋ {s}
                            </Chip>
                          ))}
                          <Chip

                            title="Hide the quick-add chips"
                            onClick={() => setChipsOpen((s) => ({ ...s, [name]: false }))}
                          >
                            ▴ hide
                          </Chip>
                        </>
                      ) : (
                        <Chip

                          title="Quick-add the usual landmarks & facilities"
                          onClick={() => setChipsOpen((s) => ({ ...s, [name]: true }))}
                        >
                          ＋ Landmarks &amp; facilities…
                        </Chip>
                      )}
                    </div>
                  )}
                  </div>
                  {/* Building tiles (build 173): a whole row per building was a
                      lot. Each is now a small rectangle — picture and count —
                      and pressing one opens a popover with everything the row
                      used to carry. One open at a time (editItem). */}
                  {!tuck && items.length > 0 && (
                  <div className="invtiles mt-2 flex flex-wrap gap-1.5">
                  {(sortAZ
                    ? items
                        .map((c, i) => ({ c, i }))
                        .sort((a, b) => a.c.t.localeCompare(b.c.t))
                    : items.map((c, i) => ({ c, i }))
                  ).map(({ c, i }) => {
                    const open = editItem?.isle === name && editItem.i === i;
                    const nb = c.n || 1;
                    const sc = Math.min(c.s || 0, nb);
                    const silos = siloCapable(c.t, game);
                    // Power is per-world: ⚡ electricity on Old World goods
                    // (Cape Trelawney counts via the alias), ⛽ New World
                    // Rising fuel stations on New World ones — the same ×2 in
                    // the ledger. An island with no region set still gets the
                    // chip (names merge across worlds, so we can't tell which
                    // one it is).
                    const pk = powerKind(c.t, game);
                    const powered =
                      !!pk && (!region || chipRegion === (pk === "elec" ? "ow" : "nw"));
                    const ec = Math.min(c.e || 0, nb);
                    const sym = pk === "elec" ? "⚡" : "⛽";
                    const plant = pk === "elec" ? "power plant" : "fuel station";
                    // What's bolted on, in words — and only what is actually
                    // fitted, so a plain row says nothing rather than showing
                    // two empty counters.
                    const mods: string[] = [];
                    const bonus = c.productivity;
                    if (bonus) mods.push((bonus.specialist
                      ? `${bonus.specialist} +${bonus.percent - 100}%`
                      : `${bonus.percent}% total`) + ` · ${bonus.covered}/${nb}`);
                    if (silos && sc > 0) mods.push(nb === 1 ? "silo" : `silos ${sc}/${nb}`);
                    if (powered && ec > 0) mods.push(nb === 1 ? sym : `${sym} ${ec}/${nb}`);
                    const pic = iconGoodName(c.t, game);
                    const state = !c.done ? "not built yet" : c.off ? "switched off" : "";
                    const tileLabel =
                      c.t + (nb > 1 ? ` ×${nb}` : "") +
                      (mods.length ? ` — ${mods.join(" · ")}` : "") +
                      (state ? ` — ${state}` : "");
                    const under = [nb > 1 ? `×${nb}` : "", c.done && c.off ? "⏸" : "", ...mods.map((m) => m.replace(/^.* \+/, "+").replace(/ · .*$/, ""))]
                      .filter(Boolean).join(" ");
                    return (
                      <Popover
                        key={`${i}:${c.t}`}
                        open={open}
                        // Closing only ever clears THIS tile — a popover that is
                        // already on its way out must not shut the next one.
                        onOpenChange={(v) =>
                          setEditItem((cur) =>
                            v ? { isle: name, i } : cur?.isle === name && cur.i === i ? null : cur
                          )
                        }
                      >
                        {/* Build 192: the tile and its ＋ are one joined block —
                            adding a building is the press made most, so it no
                            longer waits inside the popover. */}
                        <span className="inline-flex items-stretch">
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            className={
                              "invtile inline-flex h-auto min-w-11 flex-col items-center justify-center gap-0.5 rounded-r-none px-1.5 py-1 leading-tight text-foreground" +
                              (c.done ? (c.off ? " off border-dashed opacity-70" : "") : " todo border-dashed") +
                              (open ? " ring-2 ring-ring/50" : "")
                            }
                            aria-label={tileLabel}
                            title={tileLabel + " · press to change"}
                          >
                            {hasGoodIcon(pic, game) ? (
                              <GoodIcon name={pic} game={game} size={26} />
                            ) : (
                              <span className="max-w-28 text-[11px]">{c.t}</span>
                            )}
                            {under && <span className="text-[11px] font-bold whitespace-nowrap">{under}</span>}
                          </Button>
                        </PopoverTrigger>
                          <Button
                            variant="step"
                            className={
                              "invadd h-auto! w-7! rounded-l-none border-l-0 text-[13px]" +
                              (c.done && !c.off ? "" : " border-dashed")
                            }
                            title={c.done ? `Add another ${c.t}` : `${c.t} is built — tick it off`}
                            aria-label={c.done ? `Add another ${c.t}` : `Mark ${c.t} built`}
                            onClick={() =>
                              c.done ? bumpIslandCheck(name, i, 1) : toggleIslandCheck(name, i, true)
                            }
                          >
                            <Fa icon={faPlus} />
                          </Button>
                        </span>
                        {/* No focus hand-back on close: Radix returns focus to
                            the tile on a timer, and when the close came from
                            pressing ANOTHER tile that late focus move reads as
                            "focus left the new popover" and shuts it. */}
                        <PopoverContent align="start" className="invpop w-auto max-w-[min(92vw,30rem)] p-1.5"
                          onCloseAutoFocus={(e) => e.preventDefault()}>
                      <div
                        className={
                          "plitem questrow invopen" +
                          (c.done ? (c.off ? " off" : "") : " gap")
                        }
                      >
                        <Label className="qmain" title="Press to toggle">
                          <Checkbox
                            checked={c.done}
                            onCheckedChange={(v) => toggleIslandCheck(name, i, v === true)}
                          />
                          <span style={{ flex: 1 }}>
                            <GoodIcon name={iconGoodName(c.t, game)} game={game} />
                            {c.t}
                            {(c.n || 1) > 1 && <b> ×{c.n}</b>}
                          </span>
                        </Label>
                        {mods.length > 0 && <span className="invmods">{mods.join(" · ")}</span>}
                        {open && itemGood(c.t, game) && (
                          <ProductivityEditor line={c} game={game} region={chipRegion}
                            placed={data.islandItems?.[name] || {}}
                            onChange={mod => setProductivity(name, i, mod)} />
                        )}
                        {open && silos && (
                          <ModChip
                            n={nb}
                            count={sc}
                            unit="silo"
                            one="silo"
                            many="silos"
                            title={
                              nb === 1
                                ? sc > 0
                                  ? "Silo fitted — output doubled, eats feed. Press to remove."
                                  : "No silo yet — press once you bolt one on (output ×2, eats feed)."
                                : `${sc} of the ${nb} farms have a silo — one module max per farm, and a line can be part-silo'd. Silo'd farms make ×2 and eat feed.`
                            }
                            onSet={(v) => setIslandSilo(name, i, v)}
                          />
                        )}
                        {open && powered && (
                          <ModChip
                            n={nb}
                            count={ec}
                            unit="powered building"
                            one={`${sym} ${pk === "elec" ? "power" : "fuel"}`}
                            many={sym}
                            title={
                              nb === 1
                                ? ec > 0
                                  ? `Powered — output doubled. Press when the ${plant} no longer covers it.`
                                  : `Not powered — press once a ${plant} covers it (output ×2).`
                                : `${ec} of the ${nb} are inside a ${plant}'s radius — powered ones make ×2. Powered and silo'd together makes ×4.`
                            }
                            onSet={(v) => setIslandElec(name, i, v)}
                          />
                        )}
                        {/* ⏸ pause (build 129): built but switched off in-game
                            — the ledger skips the line, freeing its inputs for
                            something else. Only a built row can pause, and it
                            stays on the shut row because you press it the
                            moment you do it in game. */}
                        {c.done && (
                          <Button variant="ghost"
                            className={"plx qoff" + (c.off ? " on" : "")}
                            title={
                              c.off
                                ? `${c.t} is switched off — making and using nothing. Press to start it up.`
                                : `Running. Press when you switch it off in game — it stays built, but leaves the ledger.`
                            }
                            onClick={() => setIslandOff(name, i, !c.off)}
                          >
                            {c.off ? "▶" : "⏸"}
                          </Button>
                        )}
                        {/* Teach the ledger this building's numbers (M13) —
                            only in a game with no data pack, where every item
                            would otherwise stay free text forever. It stays on
                            the shut row: in those games it is the row's whole
                            point, and there are no module chips beside it. */}
                        {!DATASETS[game].hasCalc && (
                          <TeachChip
                            itemName={c.t}
                            recipe={
                              (data.userRecipes || []).find(
                                (r) => r.building.toLowerCase() === c.t.trim().toLowerCase()
                              ) ?? null
                            }
                            onSave={saveUserRecipe}
                            onRemove={() => removeUserRecipe(c.t)}
                          />
                        )}
                        <>
                            <Button variant="step"
                              className="plx qmove size-8! text-[14px]"
                              title="One fewer"
                              aria-label="One fewer"
                              disabled={(c.n || 1) <= 1}
                              onClick={() => bumpIslandCheck(name, i, -1)}
                            >
                              <Fa icon={faMinus} />
                            </Button>
                            <Button variant="step"
                              className="plx qmove size-8! text-[14px]"
                              title="One more"
                              aria-label="One more"
                              onClick={() => bumpIslandCheck(name, i, 1)}
                            >
                              <Fa icon={faPlus} />
                            </Button>
                            <Button variant="outline"
                              className="linkbtn shipdone"
                              title="Done — close"
                              onClick={() => setEditItem(null)}
                            >
                              ✓ Done
                            </Button>
                            <Button variant="ghost"
                              className="plx"
                              title="Remove item"
                              onClick={() => {
                                removeIslandCheck(name, i);
                                setEditItem(null);
                              }}
                            >
                              ✕
                            </Button>
                        </>
                      </div>
                        </PopoverContent>
                      </Popover>
                    );
                  })}
                  </div>
                  )}
                    </>
                  )}
                  {/* 👥 residents stay OUTSIDE the fold like the ledger they
                      feed (M8) — a folded island still says who lives there. */}
                  <ResidentsBlock
                    island={name}
                    tiers={popTiers}
                    pop={pops}
                    cfg={data.popCfg || DEFAULT_POP_CFG}
                    game={game}
                    brief={shut}
                    open={!shut && !!popOpen[name]}
                    onToggle={() => {
                      // Folded, the headcount opens the island on its editor.
                      if (shut) {
                        toggleIsle(name);
                        setPopOpen((s) => ({ ...s, [name]: true }));
                      } else setPopOpen((s) => ({ ...s, [name]: !s[name] }));
                    }}
                    setIslandPop={setIslandPop}
                    setPopCfg={setPopCfg}
                    empire={empirePop(data.islandPop)}
                    region={REGION_NUM[(data.islandRegions || {})[name] || ""] || 0}
                    quarters={data.islandSetups?.[name]?.quarters}
                  />
                  {/* The ledger stays OUTSIDE the fold — a collapsed island is
                      exactly its header plus this production list (build 99). */}
                  {ledger.length > 0 && (
                    <div
                      className={"iledger productionLedger" + (lfold ? " shut" : "")}
                      title="Running buildings only, including productivity adjustments. Silo'd farms make double and use feed; ⚡/⛽ powered buildings make double. The 👥 resident counts eat at their need rates (rows they touch carry a 👥 chip). Greyed rows are end products (pop goods, construction materials) — the chain balance lives in the dark rows, which should net near 0."
                    >
                      <div className="iledgrow iledghead">
                        <span>
                          <Button
                            className="iledgtog"
                            aria-expanded={!lfold}
                            title={lfold ? "Open the ledger" : "Fold the ledger away — its count stays"}
                            onClick={() => (shut ? toggleIsle(name) : toggleLedg(name))}
                          >
                            {lfold ? "▸" : "▾"} Ledger
                            {lfold
                              ? ` · ${ledger.length} row${ledger.length === 1 ? "" : "s"}`
                              : " · t/min"}
                          </Button>
                          {lfold && shortN > 0 && (
                            <span
                              className="isleshort"
                              title="Open the ledger for what to build"
                            >
                              ⚠ {shortN} short: {ledger.filter((r) => r.fix).map((r) => r.name).join(", ")}
                            </span>
                          )}
                          {/* A SHORT final never hides — count only the healthy ones. */}
                          {!lfold && ledger.some((r) => r.final && r.net > -1e-9) && (
                            <Button
                              className="iledgtgl"
                              title="End products (pop goods, construction materials) — the greyed rows. Shorts always show."
                              onClick={toggleFin}
                            >
                              {hideFin
                                ? `show ${ledger.filter((r) => r.final && r.net > -1e-9).length} finals`
                                : "hide finals"}
                            </Button>
                          )}
                          {!lfold && ledger.some((r) => Math.abs(r.net) <= 1e-9) && (
                            <Button
                              className="iledgtgl"
                              title="Balanced rows (net 0) — hidden, the list is exactly your surpluses and shortfalls."
                              onClick={toggleZero}
                            >
                              {hideZero
                                ? `show ${ledger.filter((r) => Math.abs(r.net) <= 1e-9).length} balanced`
                                : "hide 0s"}
                            </Button>
                          )}
                        </span>
                      </div>
                      {/* Build 174: a tile per good, not a row — LedgerTiles.tsx. */}
                      {!lfold && (
                        <LedgerTiles
                          island={name}
                          game={game}
                          rows={ledger
                            .filter((r) => !hideFin || !r.final || r.net < -1e-9)
                            .filter((r) => !hideZero || Math.abs(r.net) > 1e-9)}
                        />
                      )}
                      {!lfold && (
                        <BuildList island={name} game={game} region={REGION_NUM[region] || 0} rows={fullLedgers[name] || ledger} all={allLedgers} />
                      )}
                    </div>
                  )}
                  {!shut && (
                    <>
                  {plan &&
                    (() => {
                      const pc = planCheck(plan.st, items, ledger);
                      const seed = planSeed(plan.st, items, pc).filter(c => canBuild(c.t));
                      return (
                        <div
                          className="iledger"
                          aria-label="Construction checklist"
                        >
                          <strong>Construction · {plan.name}</strong>
                          <div className="muted">Plan shows the original count. Left uses output after trade and assumes new buildings start at 100%. Edit productivity with ✎ in the inventory.</div>
                          <div className="constructionRow iledghead">
                            <span>Building</span><span>Built</span><span>Plan</span><span>Left</span>
                          </div>
                          {pc.rows.map(r => {
                            const line = inventoryLine(r.item);
                            const count = line?.done ? line.n || 1 : 0;
                            const paused = !!(line?.done && line.off);
                            const available = canBuild(r.item);
                            const record = (n: number) => recordBuilt(name, r.item, n);
                            return (
                              <div className="constructionRow" key={r.good}>
                                <Label>
                                  <Checkbox checked={!r.remaining}
                                    aria-label={`Complete ${r.item}`}
                                    disabled={paused || !available || (!r.remaining && !count)}
                                    onCheckedChange={v => record(v ? count + r.remaining : count - 1)}
                                    title={r.remaining ? "Record all remaining buildings" : "Undo one building"}
                                  />
                                  <GoodIcon name={r.good} game={game} />
                                  {r.item}{paused ? " · paused" : !available ? " · import" : ""}
                                </Label>
                                <span>
                                  <Button variant="step" aria-label={`One fewer ${r.item}`}
                                    disabled={!count} onClick={() => record(count - 1)}><Fa icon={faMinus} /></Button>
                                  {r.built}
                                  <Button variant="step" aria-label={`One more ${r.item}`}
                                    disabled={paused || !available} onClick={() => record(count + 1)}><Fa icon={faPlus} /></Button>
                                </span>
                                <span>{r.planned}</span>
                                <b className={r.remaining ? "surplus-warn" : "save"}>{r.remaining || "✓"}</b>
                              </div>
                            );
                          })}
                          {pc.short.length > 0 && (
                            <div className="iledgfix">
                              Remaining building equivalents —{" "}
                              {pc.short.map((s) => `${s.count}× ${s.building}`).join(" · ")}
                            </div>
                          )}
                          {seed.length > 0 && (
                            <div className="iseed">
                              <Button variant="outline"
                                className="linkbtn"
                                title={`Adds the plan's buildings that ${name} doesn't list yet as unticked items — red gaps to build, like a new island's starter tasks. Nothing already listed is touched: ${seed
                                  .map((s) => `${s.t} ×${s.n}`)
                                  .join(", ")}`}
                                onClick={() => seedIslandChecks(name, seed)}
                              >
                                ⤵ Add the plan&apos;s {seed.length} missing building
                                {seed.length > 1 ? "s" : ""} as gaps
                              </Button>
                            </div>
                          )}
                          {pc.extra.length > 0 && (
                            <div className="iplanextra">
                              ⤴ Beyond the plan —{" "}
                              {pc.extra.map((s) => `${s.building} ×${s.count}`).join(" · ")}
                            </div>
                          )}
                          {!pc.short.length && !pc.extra.length && (
                            <div className="iplanok">✓ Supply covers the plan.</div>
                          )}
                        </div>
                      );
                    })()}
                  {/* The full collection panel lives in the 🏛 Culture tab
                      now (build 101) — here just the score and a way there. */}
                  {cul.length > 0 && (
                    <Button
                      className="iledger culink"
                      title={
                        cul
                          .map(
                            (a) =>
                              `${a.b.label}: ${a.have}/${a.total} ${a.b.noun}s, ` +
                              `${a.complete}/${a.sets} sets done` +
                              (a.nearly ? `, ${a.nearly} one piece away` : "")
                          )
                          .join(" · ") + " — open the Culture tab to place pieces"
                      }
                      onClick={() => go?.("culture")}
                    >
                      {cul.map((a) => (
                        <span key={a.b.id}>
                          {CULTURE_EMOJI[a.b.id] || "🏛"} {a.have}/{a.total}
                          {a.nearly > 0 && <em className="cuflag">⚑{a.nearly}</em>}
                        </span>
                      ))}
                      <span className="muted">→ 🏛 Culture</span>
                    </Button>
                  )}
                  {/* Which deity the island is devoted to (M11c) — 117 only,
                      patronsFor returns null for 1800 and the block hides. */}
                  <PatronBlock island={name} game={game} />
                  {/* What the island came with (build 122) — the region's
                      fertilities and deposits as toggles. Feeds the 🌱 line
                      at the top of the card. */}
                  <FertilityBlock island={name} game={game} region={region} />
                  {/* Who's socketed in the island's item buildings (M11b) —
                      appears once a Trade Union / Town Hall / Harbourmaster's
                      Office / Arctic Lodge (1800) or Villa / Guesthouse (117,
                      M11c) is ticked above. */}
                  <ItemsBlock
                    island={name}
                    items={items}
                    game={game}
                    domId={isleDomId(name)}
                  />

                    </>
                  )}
                </div>
              );
            })
          ) : (
            <div className="empty">
              No islands yet — add your first above. The quest tracker&apos;s 🏝 dropdown shares
              this list.
            </div>
          )}
        </div>
      </div>
      )}
      {/* Build 101: the zoo/museum/garden panels, out from under the island
          fold. One island heading, buildings already open, sets one tap away —
          versus the three folds deep they sat on the Islands tab. Tracking is
          still per (island, building): that's what the game pays bonuses on. */}
      {section === "culture" && (
      <div className="card">
        <div className="hd">
          <h2>🏛 Culture Collections</h2>
          <span className="muted text-[12px]!">{savedLabel}</span>
        </div>
        <div className="bd doc">
          {cultureByIsle.size === 0 ? (
            <div className="empty">
              Nothing to curate yet — on the 🏝 Islands tab, tick a Zoo, Museum
              or Botanical Garden on an island and its collections appear here.
            </div>
          ) : (
            <>
              {cultureByIsle.size > 1 && (
                <p className="fleetsum cujumps">
                  {[...cultureByIsle].map(([isle, at]) => (
                    <Chip
                      key={isle}
                      className="cujump"
                      title={`Jump to ${isle}'s collections`}
                      onClick={() =>
                        cultRefs.current[isle]?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        })
                      }
                    >
                      <b>{isle}</b>
                      {at.map((a) => (
                        <span key={a.b.id}>
                          {CULTURE_EMOJI[a.b.id] || "🏛"} {a.have}/{a.total}
                          {a.nearly > 0 && <em className="cuflag">⚑{a.nearly}</em>}
                        </span>
                      ))}
                    </Chip>
                  ))}
                </p>
              )}
              {[...cultureByIsle.keys()].map((isle) => (
                <div
                  key={isle}
                  className="cuisle"
                  ref={(el) => {
                    cultRefs.current[isle] = el;
                  }}
                >
                  <h3 className="cuislehd">🏝 {isle}</h3>
                  <CultureBlock
                    island={isle}
                    items={(data.islandChecks || {})[isle] || []}
                    game={game}
                    flat
                  />
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      )}
      {section === "ships" && (
        <>
          <RouteBoardCard
            planner={<ShippingPlanner key={JSON.stringify([game, saveId])} board={routes} game={game} suggestions={suggestions} ledgers={allLedgers} />}
            board={routes}
            game={game}
            onShip={setFocusShip}
            onTime={(i, rt) => setShip(i, { rt })}
          />
          <FleetCard
            game={game}
            savedLabel={savedLabel}
            focus={focusShip}
            onFocused={() => setFocusShip(null)}
          />
        </>
      )}
    </div>
  );
}

// What a ship is on (build 76). Deliberately short and tap-only — the fleet
// list answers "where did I leave it and is it busy", not "what is in the hold".
// Game-agnostic: a trade route is a trade route in Rome too.
const TRADE_JOB = "Trade route";
// The one entry that isn't a job but an ending (build 85). A sunk ship stays on
// the list rather than being removed: it's a record of what the pirates took,
// and picking anything else brings it back if you were only marking it lost.
const DESTROYED = "Destroyed";
// …and the other way a ship leaves: sold, scrapped, paid off (build 88). It
// reads the same on the list — out of the fleet, still on the record — but it
// isn't a loss, so it doesn't wear the skull.
const DECOMMISSIONED = "Decommissioned";
const SHIP_JOBS = [
  TRADE_JOB,
  "Expedition",
  "Exploring",
  "Escort",
  // Build 91: the standing job an escort isn't — a warship left circling your
  // own waters rather than tied to a convoy.
  "Patrol",
  "Idle",
  "In for repairs",
  DESTROYED,
  DECOMMISSIONED,
];
const isLost = (s: ShipItem) => (s.doing || "") === DESTROYED;
const isRetired = (s: ShipItem) => (s.doing || "") === DECOMMISSIONED;
/** Off the fleet, however it went: nothing to count, nowhere to be. */
const isGone = (s: ShipItem) => isLost(s) || isRetired(s);
const CLEAR = "__none";

/** Job menu, keeping whatever is already stored even if it isn't one of ours —
 *  a ship that carried free text from build 75 shouldn't lose it silently. */
/** The one number in the app nothing can tell you (build 135): how long a ship
 *  takes to go there, unload and come back. It depends on where the two islands
 *  sit on YOUR map and on how fast this hull is, so no wiki, pack or extractor
 *  has it — you watch a lap once and type it in. "More or less" is the whole
 *  point: it only has to be close enough to tell one hull from three.
 *
 *  Shaped like M13's ⏱ teach chip, because it is the same bargain in the same
 *  place: a number only the player can see, typed once, after which the app
 *  can do arithmetic it otherwise can't. Accepts "4", "4.5" or "4:30". */
function LapChip({
  ship,
  onSave,
}: {
  ship: RouteShipRef;
  onSave: (rt: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  // "4:30" is how the game shows you a time, so take it as well as "4.5".
  const val = lapMinutes(v) ?? null;
  const save = () => {
    if (val === null) return;
    onSave(val);
    setOpen(false);
  };
  if (!open)
    return (
      <Chip
        on={ship.moves !== undefined} className="schip laptime"
        title={
          ship.moves !== undefined
            ? `${ship.name} laps this run in ${fmt(ship.rt!)} min, so it shifts ${fmt(
                ship.moves
              )} t/min. Press to change it.`
            : ship.holds === undefined
              ? `Time a lap and this could size the run — but ${
                  ship.type || "this hull"
                } isn't one whose cargo slots the app knows, so it can't.`
              : `How long ${ship.name} takes to get there, unload and come back. Watch one lap — near enough will do.`
        }
        onClick={() => {
          setV(ship.rt ? String(ship.rt) : "");
          setOpen(true);
        }}
      >
        {ship.moves !== undefined ? `⏱ ${fmt(ship.moves)} t/min` : "⏱ time a lap"}
      </Chip>
    );
  return (
    <Chip as="span" lit className="schip teachform laptime">
      one lap takes
      <Input
        placeholder="min"
        title="Minutes there and back, including loading — 4, 4.5 or 4:30"
        value={v}
        autoFocus
        inputMode="decimal"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setOpen(false);
        }}
        style={{ width: "4em" }}
      />
      min
      <Button disabled={val === null} title="Save this lap time" onClick={save}>
        ✓
      </Button>
      {ship.rt !== undefined && (
        <Button
          title="Forget it — the route has changed"
          onClick={() => {
            onSave(0);
            setOpen(false);
          }}
        >
          🗑
        </Button>
      )}
      <Button title="Never mind" onClick={() => setOpen(false)}>
        ✕
      </Button>
    </Chip>
  );
}

// ------------------------------------------------------- the route board
//
// Build 133: "can we have a trade route optimiser? I tend to get lost with all
// my trade routes and ships." Both halves of the trade story already existed
// and neither was ever shown whole — ticked links live on ledger rows over on
// the Islands card, ship routes live on ship rows down below, and the merged
// picture existed only inside `applyTrade`. This is that picture: one run per
// line, what's on it, which hull has it, and what's wrong with it.
//
// Read-only and stateless, like the 🧭 suggestions strip — `routeBoard` is a
// pure view of the links, the fleet and the settled ledgers. The one thing it
// DOES do is hand you the hull: tapping a ship opens its row in the manifest
// below, because "which ship was that?" is the question that started this.
function RouteBoardCard({
  planner,
  board,
  game,
  onShip,
  onTime,
}: {
  planner: React.ReactNode;
  board: RouteBoard;
  game: Game;
  onShip: (idx: number) => void;
  /** Record a hull's lap time (0 forgets it) — build 135. */
  onTime: (idx: number, rt: number) => void;
}) {
  // The runs that are fine fold away once anything needs attention — the
  // tidy-tracker rule (build 43): a list you scan for problems shouldn't make
  // you scroll past the things that aren't one.
  const [showFine, setShowFine] = useState(false);
  const flagged = board.legs.filter((l) => l.notes.length);
  const fine = board.legs.filter((l) => !l.notes.length);
  const shown = flagged.length ? (showFine ? [...flagged, ...fine] : flagged) : fine;
  const tally = [
    board.legs.length ? `${board.legs.length} run${board.legs.length === 1 ? "" : "s"}` : "",
    board.issues ? `${board.issues} to look at` : "",
    board.ideas ? `${board.ideas} idea${board.ideas === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="card">
      <div className="hd">
        <h2>🔀 Trade routes</h2>
        <span className="muted text-[12px]!">{tally || "nothing running yet"}</span>
      </div>
      <div className="bd doc">
        {planner}
        {!board.legs.length && !board.loose.length ? (
          <p className="muted">
            Every run you have going, in one list. Tick a spare good on an island&rsquo;s ledger to
            record where it goes, or give a ship below a route — both show up here.
          </p>
        ) : (
          <>
            {shown.map((l) => (
              <div
                className={
                  "routeleg" +
                  (l.notes.some((n) => !n.idea) ? " routebad" : l.notes.length ? " routeidea" : "")
                }
                key={`${l.from}\u0000${l.to}`}
              >
                <p className="routehd">
                  <b>{l.from}</b> <span className="routearrow">→</span> <b>{l.to}</b>
                </p>
                {l.goods.length > 0 && (
                  <p className="routegoods">
                    {l.goods.map((g) => (
                      <span
                        className={
                          "chip schip cargochip" +
                          (g.ships.length ? "" : " routeloose") +
                          // Construction materials read quieter (build 137):
                          // a late brick costs time, a late loaf costs people.
                          (g.urgency === "build" ? " routewait" : "")
                        }
                        key={g.good}
                        title={
                          (g.catLbl
                            ? `A ${g.catLbl} at ${l.to} — residents eat it. `
                            : g.urgency === "build"
                              ? `Construction material — nobody eats it, so it can wait. `
                              : g.urgency === "industry"
                                ? `Feeds a factory at ${l.to}. `
                                : "") +
                          (g.ships.length
                            ? `Carried by ${g.ships.join(", ")}`
                            : "Linked, but no ship on this run is carrying it")
                        }
                      >
                        <GoodIcon name={g.good} game={game} />
                        {g.good}
                        {g.tpm !== undefined && <em>{fmt(g.tpm)}</em>}
                      </span>
                    ))}
                  </p>
                )}
                {l.ships.length > 0 && (
                  <p className="routeships">
                    {l.ships.map((sh) => (
                      <React.Fragment key={sh.idx}>
                        <Chip
                          className="schip routeship"
                          title={`Open ${sh.name} in the manifest below${
                            sh.holds === undefined ? "" : ` — ${sh.type} holds ${sh.holds}`
                          }`}
                          onClick={() => onShip(sh.idx)}
                        >
                          🚢 {sh.name}
                          {sh.type && <em>{sh.type}</em>}
                        </Chip>
                        {/* Only worth asking for a lap time on a game that can
                            use one — no tons-per-slot, no arithmetic. */}
                        {!!GAME_CONTENT[game].slotTons && (
                          <LapChip ship={sh} onSave={(rt) => onTime(sh.idx, rt)} />
                        )}
                      </React.Fragment>
                    ))}
                  </p>
                )}
                {/* What it has to shift against what it can (build 135). Only
                    once every hull is timed — a part-timed figure is a floor,
                    and showing it as the answer would read as a shortfall that
                    isn't there. */}
                {l.needed > 0 && l.ships.length > 0 && !l.untimed.length && l.capacity > 0 && (
                  <p className="routecap">
                    shifts <b>{fmt(l.needed)}</b> t/min · {l.ships.length === 1 ? "hull moves" : "hulls move"}{" "}
                    <b>{fmt(l.capacity)}</b> at full load before slot rounding
                  </p>
                )}
                {l.notes.map((n, i) => (
                  <p className={"routenote" + (n.idea ? " routetip" : "")} key={i}>
                    {n.idea ? "💡" : "⚠"} {n.text}
                  </p>
                ))}
              </div>
            ))}
            {flagged.length > 0 && fine.length > 0 && (
              <Button variant="outline" className="linkbtn foldbtn" onClick={() => setShowFine(!showFine)}>
                {showFine ? "▾" : "▸"} {fine.length} running fine
              </Button>
            )}
            {board.loose.map((n, i) => (
              <p className="routenote routeloosenote" key={i}>
                ⚠ {n.text}
              </p>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function jobOptions(cur?: string): { value: string; label: string }[] {
  const out = SHIP_JOBS.map((j) => ({ value: j, label: j }));
  if (cur && !SHIP_JOBS.includes(cur)) out.unshift({ value: cur, label: cur });
  if (cur) out.push({ value: CLEAR, label: "— not saying" });
  return out;
}

/** Where menu: the game's regions, plus at sea for one mid-crossing (build 79).
 *  A region is the honest answer for most ships — you lose track of which ocean
 *  the salvager is on, not which quay it's tied to — and an island is only
 *  really a place a ship *is* when it's running a route between two of them.
 *  Ships that recorded an island before this keep showing it. */
function placeOptions(
  regions: Record<string, string>,
  cur?: string
): { value: string; label: string }[] {
  // Cape Trelawney is one of these now: it has its own island tag, so it is
  // its own place to sail to as well.
  const out = [
    { value: "At sea", label: "At sea" },
    ...Object.values(regions).map((n) => ({ value: n, label: n })),
  ];
  if (cur && !out.some((o) => o.value === cur)) out.unshift({ value: cur, label: cur });
  if (cur) out.push({ value: CLEAR, label: "— not saying" });
  return out;
}

// Sorting the fleet (build 82) — a display order, never the stored one.
const SHIP_SORTS = [
  { key: "added", label: "Added" },
  { key: "name", label: "Name" },
  { key: "type", label: "Type" },
  { key: "where", label: "Where" },
] as const;
type ShipSort = (typeof SHIP_SORTS)[number]["key"];
const FLEET_SORT_KEY = "anno_fleet_sort";
/** Filtering by status (build 91). The bucket for ships you've said nothing
 *  about — they're still a group you'd want to pull up ("what haven't I told
 *  it about?"), so they get a chip rather than being unreachable. */
const NO_JOB = "__nojob";
const shipJob = (s: ShipItem) => (s.doing || "").trim() || NO_JOB;

/** Where a ship counts as being, for sorting: the region you left it in, or
 *  for a trader the island it loads at — a route has no single place. */
function shipPlace(s: ShipItem): string {
  return s.at || s.from || "";
}

function cmpShips(
  sort: ShipSort,
  a: { s: ShipItem; i: number },
  b: { s: ShipItem; i: number }
): number {
  // Sunk ships sit at the bottom whichever way you sort — they're a record,
  // not part of the fleet you're looking through.
  if (isGone(a.s) !== isGone(b.s)) return isGone(a.s) ? 1 : -1;
  if (sort === "added") return a.i - b.i;
  const key = (x: ShipItem) =>
    sort === "name" ? x.name : sort === "type" ? x.type || "" : shipPlace(x);
  const ka = key(a.s);
  const kb = key(b.s);
  // Ships you haven't said anything about go last, whichever way you sort —
  // they're the ones with nothing to compare, not the first thing to read.
  if (!ka !== !kb) return ka ? -1 : 1;
  return ka.localeCompare(kb) || a.s.name.localeCompare(b.s.name) || a.i - b.i;
}

// The fleet (build 75). A card of its own rather than island inventory: ships
// move, and the one you're looking for is the one you can't remember where you
// left. Name is the identity — it's what the game shows you — with the type
// suggested from the game's common ships and a free-text "doing" for the rest
// ("Rum: Manola → Crown Falls", "idle at Ditchwater", "expedition").
function FleetCard({
  game,
  savedLabel,
  focus,
  onFocused,
}: {
  game: Game;
  savedLabel: string;
  /** A stored ship position the route board above asked us to open. */
  focus?: number | null;
  onFocused?: () => void;
}) {
  const { data, addShip, setShip, removeShip } = useCompanion();
  const ships = data.ships || [];
  const islands = data.islands || [];
  const [draft, setDraft] = useState("");
  const [draftType, setDraftType] = useState("");
  // Which row is open for editing, by position. One at a time: the point of
  // build 81 is that the list reads as a list. Adding a ship does NOT open it —
  // the add row already took the two things worth typing.
  const [editing, setEditing] = useState<number | null>(null);
  // Rows by STORED position, so the route board can point at a hull whatever
  // the list is sorted or filtered by (build 82's rule: the display order is
  // never the stored one).
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});
  // How the list is ordered on screen only (build 82). The stored order is
  // never touched, so every row keeps its real position — which is what the
  // edit and remove buttons work on. Remembered across visits, like the island
  // folds, and read after mount because localStorage isn't there on the server.
  const [sort, setSort] = useState<ShipSort>("added");
  useEffect(() => {
    const v = localStorage.getItem(FLEET_SORT_KEY);
    if (v && SHIP_SORTS.some((s) => s.key === v)) setSort(v as ShipSort);
  }, []);
  const sortBy = (k: ShipSort) => {
    setSort(k);
    try {
      localStorage.setItem(FLEET_SORT_KEY, k);
    } catch {}
  };
  // Which status the list is narrowed to, "" for all (build 91). Deliberately
  // NOT remembered across visits the way the sort is: a sort reorders the
  // fleet, a filter hides most of it, and coming back to a filtered list months
  // later reads as ships having gone missing.
  const [job, setJob] = useState("");
  // Tapped on a run up in the route board: open that hull and bring it into
  // view. The status filter is cleared first — the usual reason a flagged ship
  // isn't on screen is that the list is narrowed to some other status, and
  // scrolling to a row that isn't rendered does nothing. Cleared afterwards by
  // `onFocused` so tapping the same hull again works.
  useEffect(() => {
    if (focus == null) return;
    setJob("");
    setEditing(focus);
    onFocused?.();
    // A frame later: the row has to render (and un-filter) before it can be
    // scrolled to.
    const t = setTimeout(
      () => rowRefs.current[focus]?.scrollIntoView({ behavior: "smooth", block: "center" }),
      0
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  const types = GAME_CONTENT[game].shipTypes;
  const regions = GAME_CONTENT[game].regionLabels;
  // The ship-items pack (M11b), or null for a game with no list — 117 gets no
  // picker, same gate as the island sockets and the culture panel.
  const shipItems = shipSocket(game);
  // One chip per status actually in use, in the menu's own order so the list
  // reads the same way the picker does; anything free-typed follows, and the
  // ships with no status go last.
  const jobCounts = (() => {
    const by = new Map<string, number>();
    for (const s of ships) by.set(shipJob(s), (by.get(shipJob(s)) || 0) + 1);
    const rank = (k: string) => {
      if (k === NO_JOB) return SHIP_JOBS.length + 1;
      const i = SHIP_JOBS.indexOf(k);
      return i < 0 ? SHIP_JOBS.length : i;
    };
    return [...by.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  })();
  // Rows carry their stored position, so sorting can't send an edit to the
  // wrong ship. The row you have open stays on screen whatever the filter says
  // — changing a ship's status is the usual reason it stops matching, and a row
  // vanishing from under the tap that changed it reads as a bug.
  const shown = ships
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => !job || shipJob(s) === job || i === editing)
    .sort((a, b) => cmpShips(sort, a, b));
  const add = () => {
    if (!draft.trim()) return;
    addShip(draft, draftType);
    setDraft("");
    // The type stays: fleets come in batches of the same hull.
  };
  const known = new Set(ships.map((s) => s.name.trim().toLowerCase()));
  const dupe = !!draft.trim() && known.has(draft.trim().toLowerCase());
  // How many of each type, most first. Ships with no type counted together at
  // the end, so the tally still adds up to the fleet.
  const afloat = ships.filter((s) => !isGone(s));
  // Two ways off the list, counted apart: one is a loss, the other a decision.
  const gone = [
    [ships.filter(isLost).length, "lost"],
    [ships.filter(isRetired).length, "retired"],
  ]
    .filter(([n]) => n)
    .map(([n, w]) => `${n} ${w}`)
    .join(" · ");
  const typeCounts = (() => {
    const by = new Map<string, number>();
    // Ships off the fleet are off the tally: "how many clippers have I got"
    // means now, not counting the wrecks and the ones you sold.
    for (const s of afloat) {
      const t = (s.type || "").trim();
      by.set(t, (by.get(t) || 0) + 1);
    }
    return [...by.entries()].sort(
      (a, b) => (!a[0] ? 1 : 0) - (!b[0] ? 1 : 0) || b[1] - a[1] || a[0].localeCompare(b[0])
    );
  })();
  return (
    <div className="card">
      <div className="hd">
        <h2>🚢 Ship Manifest</h2>
        <span className="muted text-[12px]!">
          {ships.length
            ? `${afloat.length} ship${afloat.length === 1 ? "" : "s"}${gone ? ` · ${gone}` : ""}`
            : savedLabel}
        </span>
      </div>
      <div className="bd doc">
        {/* What you have, counted by type — the answer to "how many clippers
            have I got" without reading the list (build 83). */}
        {typeCounts.length > 0 && (
          <p className="fleetsum">
            {typeCounts.map(([t, n]) => (
              <span key={t || "?"}>
                {t || "No type"} ×{n}
              </span>
            ))}
          </p>
        )}
        {ships.length > 1 && (
          <div className="chips qfilter">
            <span className="muted fleetsortlbl">Sort by</span>
            {SHIP_SORTS.map((o) => (
              <Chip
                key={o.key}
                on={sort === o.key}
                title={
                  o.key === "added"
                    ? "The order you added them"
                    : o.key === "where"
                      ? "Which region they're in — a trader sorts by where it loads"
                      : `In order of ${o.label.toLowerCase()}`
                }
                onClick={() => sortBy(o.key)}
              >
                {o.label}
              </Chip>
            ))}
          </div>
        )}
        {/* Narrow the list to one status (build 91) — "show me the idle ones"
            is the question a manifest gets asked most. Only worth chips when
            there's more than one status to choose between — or a filter is on,
            since the last ship of a status changing job would otherwise take
            the row of chips away with it and strand you on an empty list. */}
        {(jobCounts.length > 1 || job) && (
          <div className="chips qfilter">
            <span className="muted fleetsortlbl">Show</span>
            <Chip
              on={job === ""}
              title="Every ship, whatever it's doing"
              onClick={() => setJob("")}
            >
              All {ships.length}
            </Chip>
            {jobCounts.map(([k, n]) => (
              <Chip
                key={k}
                on={job === k}
                title={
                  k === NO_JOB
                    ? "Ships you haven't said what they're doing"
                    : `Only the ships on ${k.toLowerCase()}`
                }
                onClick={() => setJob(job === k ? "" : k)}
              >
                {k === NO_JOB ? "Not saying" : k} {n}
              </Chip>
            ))}
          </div>
        )}
        {job && !shown.length && (
          <p className="muted">
            No ships on {job === NO_JOB ? "no status" : job.toLowerCase()}.{" "}
            <Button variant="outline" className="linkbtn" onClick={() => setJob("")}>
              Show all
            </Button>
          </p>
        )}
        {shown.map(({ s, i }) =>
          editing !== i ? (
            // Read view (build 81): a fleet is for scanning, so a ship is one
            // line of plain words until you ask to change it. Empty fields say
            // nothing rather than showing an empty box.
            <div
              className={
                "plitem shiprow shipread" +
                (isGone(s) ? " shipgone" : "") +
                (isLost(s) ? " shiplost" : "")
              }
              key={`${i}:${s.name}`}
              ref={(el) => {
                rowRefs.current[i] = el;
              }}
            >
              <Button
                className="shipsum"
                title={
                  isGone(s)
                    ? `${s.name} is off the fleet — press to put it back`
                    : `Edit ${s.name}`
                }
                onClick={() => setEditing(i)}
              >
                <b>{s.name}</b>
                {s.type && <span className="muted">{s.type}</span>}
                {s.doing && (
                  <span className="shipjob">
                    {isLost(s) ? "☠" : isRetired(s) ? "⚑" : s.doing === TRADE_JOB ? "🚢" : "⚓"}{" "}
                    {s.doing}
                  </span>
                )}
                {/* A ship at the bottom of the sea isn't anywhere and isn't
                    carrying anything, so a lost row says only what it was. The
                    route and hold are kept, and come back if you un-sink it. */}
                {isGone(s) ? null : s.doing === TRADE_JOB ? (
                  (s.from || s.to) && (
                    <span className="shipwhere">
                      🏝 {s.from || "?"} → {s.to || "?"}
                    </span>
                  )
                ) : (
                  s.at && <span className="shipwhere">🌍 {s.at}</span>
                )}
                {!isGone(s) &&
                  (s.cargo || []).map((c) => (
                    <Chip as="span" className="schip cargochip" key={c}>
                      <GoodIcon name={c} game={game} />
                      {c}
                    </Chip>
                  ))}
                {/* Socketed items (M11b) — kept apart from cargo: these are
                    the ship's slots, not its hold, so they show even on a
                    ship that isn't trading. */}
                {!isGone(s) &&
                  (s.items || []).map((n) => {
                    const it = shipItems ? itemIn(shipItems, n) : null;
                    return (
                      <span
                        className={
                          "chip schip cuitem" +
                          (it ? " rar" + it.r.replace(/\W+/g, "") : "")
                        }
                        title={it ? itemTitle(it) : undefined}
                        key={n}
                      >
                        🎖 {n}
                      </span>
                    );
                  })}
              </Button>
              <Button variant="ghost" className="plx" title={`Edit ${s.name}`} onClick={() => setEditing(i)}>
                ✎
              </Button>
              {/* One tap for the thing that happens in a hurry (build 87): a
                  ship goes down mid-session and you want it off the count
                  without opening the row and hunting the job menu. Tapping it
                  again puts the ship back — on its route if it still has one,
                  since that's the job whose details the row was hiding. */}
              <Button variant="ghost"
                className={"plx shipsink" + (isLost(s) ? " on" : "")}
                title={
                  isLost(s)
                    ? `${s.name} is marked lost — put it back in the fleet`
                    : `${s.name} was destroyed`
                }
                aria-pressed={isLost(s)}
                onClick={() =>
                  setShip(i, {
                    doing: !isLost(s)
                      ? DESTROYED
                      : // Back to its route if it still has one, since that's the
                        // job whose details the lost row was hiding.
                        s.from || s.to || (s.cargo || []).length
                        ? TRADE_JOB
                        : "",
                  })
                }
              >
                ☠
              </Button>
              <Button variant="ghost"
                className="plx"
                title={`Remove ${s.name} from the fleet`}
                onClick={() => {
                  if (window.confirm(`Remove ${s.name} from the fleet?`)) {
                    removeShip(i);
                    setEditing(null);
                  }
                }}
              >
                ✕
              </Button>
            </div>
          ) : (
          <div
            className="plitem shiprow"
            key={`${i}:${s.name}`}
            ref={(el) => {
              rowRefs.current[i] = el;
            }}
          >
            <Input
              className="shipname"
              defaultValue={s.name}
              aria-label={`Name of ship ${i + 1}`}
              title="What you called it in game"
              onBlur={(e) => setShip(i, { name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <Suggest
              options={types}
              className="shiptype"
              placeholder={types.length ? "type…" : "type… e.g. trireme"}
              defaultValue={s.type || ""}
              aria-label={`Type of ${s.name}`}
              title="Which ship it is. Free text — the list is only the common ones."
              onBlur={(e) => setShip(i, { type: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            {/* Both taps, not typing: what it's on and where you left it. The
                cargo isn't tracked on purpose — you don't need this list to
                tell you what a trader is carrying. */}
            <Dropdown
              className="shipdoing"
              ariaLabel={`What ${s.name} is doing`}
              title="What it's on. Nothing here means you haven't said."
              placeholder="⚓ doing…"
              value={s.doing || ""}
              onChange={(v) => setShip(i, { doing: v === CLEAR ? "" : v })}
              options={jobOptions(s.doing)}
            />
            {/* A trade route is the one job with a real manifest: which two
                islands it runs between and what it carries (build 79).
                Everything else answers with a region, which is the thing you
                actually lose track of. Switching back and forth keeps both —
                nothing is thrown away when the job changes. */}
            {(s.doing || "") === TRADE_JOB ? (
              <>
                {/* Typed, not picked (build 81): plenty of routes run to a
                    neutral trader's harbour or another player, not to an
                    island of yours. Your islands are suggested; anything else
                    you can just write. */}
                <Suggest
                  options={islands}
                  className="shipfrom"
                  placeholder="🏝 from…"
                  defaultValue={s.from || ""}
                  aria-label={`Where ${s.name} loads`}
                  title="Where it loads — one of your islands, a neutral trader, anyone."
                  onBlur={(e) => setShip(i, { from: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                <span className="shiparrow" aria-hidden="true">
                  →
                </span>
                <Suggest
                  options={islands}
                  className="shipto"
                  placeholder="🏝 to…"
                  defaultValue={s.to || ""}
                  aria-label={`Where ${s.name} delivers`}
                  title="Where it delivers — one of your islands, a neutral trader, anyone."
                  onBlur={(e) => setShip(i, { to: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                {/* One run usually hauls several goods, so cargo is a list of
                    chips with the good's picture on each — tap one to take it
                    off (build 80). */}
                {(s.cargo || []).map((c) => (
                  <Chip
                    key={c}
                    className="schip cargochip"
                    title={`${c} — press to take it off the run`}
                    onClick={() =>
                      setShip(i, { cargo: (s.cargo || []).filter((x) => x !== c) })
                    }
                  >
                    <GoodIcon name={c} game={game} />
                    {c} ✕
                  </Chip>
                ))}
                {(() => {
                  const carried = new Set((s.cargo || []).map((c) => c.toLowerCase()));
                  const opts = GOOD_NAMES_BY_GAME[game]
                    .filter((g) => !carried.has(g.toLowerCase()))
                    .map((g) => ({ value: g, label: g }));
                  return opts.length ? (
                    <Dropdown
                      className="shipcargo"
                      ariaLabel={`What ${s.name} is carrying`}
                      title="What's in the hold. Add as many goods as the run carries."
                      placeholder="📦 carrying…"
                      value=""
                      onChange={(v) => setShip(i, { cargo: [...(s.cargo || []), v] })}
                      options={opts}
                    />
                  ) : null;
                })()}
              </>
            ) : (
              <Dropdown
                className="shipat"
                ariaLabel={`Where ${s.name} is`}
                title="Which region you left it in — the thing you forget. Put it on a trade route and it asks for the two islands instead."
                placeholder="🌍 where…"
                value={s.at || ""}
                onChange={(v) => setShip(i, { at: v === CLEAR ? "" : v })}
                options={placeOptions(regions, s.at)}
              />
            )}
            {/* What's socketed aboard (M11b) — every ship has slots, whatever
                its job, so this sits outside the trade-route fork. Tap a chip
                to take the item out; the picker groups by rarity and puts the
                effect on the hover, since the name alone rarely says. */}
            {shipItems && (
              <>
                {(s.items || []).map((n) => {
                  const it = itemIn(shipItems, n);
                  return (
                    <Chip
                      key={n}
                      className={
                        "schip cuitem" +
                        (it ? " rar" + it.r.replace(/\W+/g, "") : "")
                      }
                      title={
                        (it ? itemTitle(it) + " — " : "") + "press to take it off the ship"
                      }
                      onClick={() =>
                        setShip(i, { items: (s.items || []).filter((x) => x !== n) })
                      }
                    >
                      🎖 {n} ✕
                    </Chip>
                  );
                })}
                {(() => {
                  const aboard = new Set((s.items || []).map((n) => n.toLowerCase()));
                  const byRarity = new Map<string, { value: string; label: string; title?: string }[]>();
                  for (const it of shipItems.items) {
                    if (aboard.has(it.n.toLowerCase())) continue;
                    const g = byRarity.get(it.r) || [];
                    g.push({ value: it.n, label: it.n, title: it.fx });
                    byRarity.set(it.r, g);
                  }
                  return byRarity.size ? (
                    <Dropdown
                      className="shipcargo"
                      ariaLabel={`Items socketed in ${s.name}`}
                      title="Who's socketed aboard — captains, navigators, ship items."
                      placeholder="🎖 item…"
                      value=""
                      onChange={(v) => setShip(i, { items: [...(s.items || []), v] })}
                      // Build 166: best level first, like the island pickers.
                      options={[...byRarity.entries()]
                        .sort(([a], [b]) => shipRank(b) - shipRank(a))
                        .map(([r, options]) => ({
                        group: r,
                        // Build 167: the heading wears its level's colour.
                        color: RARITY_COLOR[r],
                        options: options.sort((a, b) => a.label.localeCompare(b.label)),
                      }))}
                    />
                  ) : null;
                })()}
              </>
            )}
            <Button variant="outline"
              className="linkbtn shipdone"
              title="Done — back to the list"
              onClick={() => setEditing(null)}
            >
              ✓ Done
            </Button>
            <Button variant="ghost"
              className="plx"
              title={`Remove ${s.name} from the fleet`}
              onClick={() => {
                if (window.confirm(`Remove ${s.name} from the fleet?`)) {
                  removeShip(i);
                  setEditing(null);
                }
              }}
            >
              ✕
            </Button>
          </div>
          )
        )}
        <div className="plrow">
          <Suggest
            options={types}
            className="shiptype"
            placeholder="type…"
            value={draftType}
            onChange={(e) => setDraftType(e.target.value)}
          />
          <Input
            placeholder="Add ship… name it as the game does (Enter to add)"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add();
            }}
          />
          <Button variant="outline"
            className="linkbtn"
            disabled={!draft.trim() || dupe}
            title={dupe ? `You already have a ${draft.trim()}` : "Add it to the fleet"}
            onClick={add}
          >
            <Fa icon={faPlus} className="mr-1.5" />Add
          </Button>
        </div>
        {!ships.length && (
          <div className="empty">
            No ships yet. Add the ones you keep losing track of — traders on routes, the salvager,
            whatever is off on an expedition.
          </div>
        )}
      </div>
    </div>
  );
}
