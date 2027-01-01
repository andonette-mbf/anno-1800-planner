"use client";
import { useActionDialog } from "./ui/ActionDialog";
import { Empty } from "./ui/empty";
import { Card } from "./ui/card";
import { PageHeader, ScreenPanel, Disclosure, DisclosureTitle, PageTitle, PageStack } from "./ui/PageLayout";
import { IslandName } from "./IslandName";
import React, { useEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/data";
import { DATASETS } from "@/lib/dataset";
import { GAME_CONTENT, type Game } from "@/lib/games";
import { timingGroups } from "@/lib/journey";
import { TimingReminders } from "./TimingReminders";
import { MaintenanceNeeds } from "./MaintenanceNeeds";
import { BUILD_TASK_NOTE, SHIP_IN, taskBuildSteps, catchUpPlan, isAutoTask, skipTarget, taskBuilding } from "@/lib/autotasks";
import { growthTitle } from "@/lib/objectives";
import { firstSettlement, heldGrowth, CHECK_IN_NOTE, GROW_NOTE, LEAVE_NOTE, aboveCap, buildingChoices, construction, showSuggestion, checkInText, populationGoal, unlockWhy } from "@/lib/progression";
import { productionWaits, RecordSupplyBuild, BuildLocation, importProgress, BuildStaffing, StaffingCheck, TaskCalculation, grainPurpose, grainSupply, taskPurpose, flourDetails, sharedSupply, taskBalance } from "./TaskCalculation";
import { LookAhead } from "./LookAhead";
import { GrowthControls, ResidentExtras } from "./ResidentExtras";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Item, ItemActions, ItemGroup } from "./ui/item";
import { NeedBadge, taskLifestyles, windowSource, buildingPurpose, ConstructionRequirement, ExistingProduction, bricksFirst, buildTitle, residentFirst, checklistOrder, taskConstruction } from "./NextAction";
import { useMilestonePrompt } from "./MilestonePrompt";
import { TaskBuildings } from "./TaskBuildings";
import { TaskFocus, type Focus } from "./TaskFocus";
import { TaskFilters, taskCategory, type TaskFilter } from "./TaskFilters";
import { SupplyPickup } from "./SupplyPickup";
import { ImportsCard } from "./ImportsCard";
import { GOOD_NAMES_BY_GAME } from "./FleetCard";
import { queuedAt, serviceCategory } from "@/lib/taskPriority";
import { IslandPause } from "./IslandPause";
import { islandPaused, commutes, pier, running } from "@/lib/islandSetup";
import { localWorkforce, poolWorkforce } from "@/lib/workforce";
import { GoodIcon } from "./GoodIcon";
import {
  Fa,
  faAnglesDown,
  faArrowDown,
  faArrowUp,
  faArrowUpRightFromSquare,
  faChevronDown,
  faChevronRight,
  faEllipsis,
  faEye,
  faCoins, faForwardStep,
  faMinus,
  faPlus,
  faRotate,
  faShip,
  faTriangleExclamation,
  faUsers,
  faXmark,
} from "@/lib/fa";
import { Dropdown } from "./ui/Dropdown";

import { Suggest } from "./ui/Suggest";
import { availableBlockers, blockersOf, DEFAULT_POP_CFG, useAuth, useCompanion, type QuestItem } from "@/lib/store";
import { Chip } from "./ui/Chip";
import { Checkbox } from "./ui/checkbox";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { Label } from "./ui/label";
import { iconGoodName, siloLabel, savedLabelOf, growthTiers as tiersForSave, isShort, shortRate, houses, useCheckIn } from "./trackerShared";
import { centralHub, configuredHub, destination, distributes, usePoolFor } from "@/lib/distribution";
import type { Ledgers, TradeIdea } from "./trackerShared";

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
export function questIsland(t: string, islands: string[]): string | null {
  const m = /^([^:]+):/.exec(t);
  if (!m) return null;
  const p = m[1].trim().toLowerCase();
  return islands.find((n) => n.toLowerCase() === p) || null;
}

export function taskAboveCap(data: ReturnType<typeof useCompanion>["data"], why: ReturnType<typeof taskBuildSteps>, q: QuestItem) {
  const isle = questIsland(q.t, data.islands);
  if (!isle || !q.note) return false;
  const b = taskBuilding(q.t);
  return aboveCap(data, isle, q, q.note === BUILD_TASK_NOTE && b ? why[isle]?.[b]?.root : undefined);
}

function TaskChain({ ready }: { ready: { q: QuestItem }[] }) {
  const { chainQuests } = useCompanion();
  const [ids, select] = useState<string[]>([]);
  const [open, show] = useState(false);
  const options = ready.flatMap(({ q }) => q.id ? [{ value: q.id, label: q.t }] : []);
  const selected = ids.filter(id => options.some(o => o.value === id));
  return (
    <Popover open={open} onOpenChange={v => { show(v); select([]); }}>
      <PopoverTrigger asChild><Button variant="outline">Chain tasks</Button></PopoverTrigger>
      <PopoverContent className="dependencyMenu" aria-label="Chain tasks">
        <strong>Choose tasks in order</strong>
        <p>Each step waits for the one before it. Dedicated suppliers move with their production chain.</p>
        <ol>{selected.map(id => <li key={id}>{options.find(o => o.value === id)?.label}</li>)}</ol>
        {selected.length < options.length && <Dropdown ariaLabel="Next task in chain" value=""
          placeholder={selected.length ? "Then…" : "First…"} onChange={id => select([...selected, id])}
          options={options.filter(o => !selected.includes(o.value))} />}
        <Button variant="ghost" disabled={!selected.length} onClick={() => select(selected.slice(0, -1))}>Undo last</Button>
        <Button variant="primary" disabled={selected.length < 2} onClick={() => {
          chainQuests(selected); select([]); show(false);
        }}>Create chain</Button>
      </PopoverContent>
    </Popover>
  );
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
        <p>Choose a task or create one. Dedicated suppliers wait too. Shared supplies stay available.</p>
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

// Transfers are available even when the hub has no producer or stock row.
// Keep an unmet import actionable after linking it to an empty hub.
function TaskTransfer({ island, good, all, suggestions }: {
  island: string; good: string; all: Ledgers; suggestions: TradeIdea[];
}) {
  const { data, setDistribution, makeOn, addIslandLink } = useCompanion();
  const hub = destination(data,good);
  if (!hub) {
    if (centralHub(data)) return null;
    const saved = configuredHub(data);
    const extras = saved ? data.islandSetups[saved].distribution!.extras : [];
    if (data.islands.length < 2 || (saved && !distributes(data,saved,good))) return null;
    if (saved && data.islandSetups[saved].distribution?.hubs) {
      const port = destination(data,good,saved);
      if (!port || island===port || data.islandSetups[island]?.noPool?.includes(good)) return null;
      return <Button variant="outline" onClick={()=>{
        setDistribution(saved,extras);
        makeOn(good,port,island);
      }}>Enable distribution and ship from {port}</Button>;
    }
    return <Dropdown className="w-auto! text-xs!" value="" placeholder="Choose a hub to ship from…"
      ariaLabel={`Set hub and ship ${good} to ${island}`}
      title="Enable central distribution for this save and record this shipment"
      options={data.islands.filter(n => n !== island).map(value => ({value,label:value}))}
      onChange={name => {
        setDistribution(name,extras);
        makeOn(good,name,island);
      }} />;
  }
  if (hub === island || !usePoolFor(data,island,good)) return null;
  const receipt = all[island]?.find(r => r.name === good)?.imp?.find(i => i.from === hub);
  const linked = receipt || data.islandLinks.some(l => !l.make && l.from === hub && l.to === island && l.good === good);
  const feeders = suggestions.filter(s => s.to === hub && s.good === good && s.from !== island);
  const pooled = suggestions.find(s => s.from === hub && s.to === island && s.good === good)?.tpm ?? 0;
  // Recording a delivery never confirms the suggested trips into its hub.
  if (linked && !feeders.length) return null;
  return <span className="inline-flex flex-wrap items-center gap-1 text-xs">
    {!linked && <Button variant="outline" aria-label={`Record shipment of ${good} from ${hub} to ${island}`}
      onClick={()=>makeOn(good,hub,island)}>Record shipment from {hub} to {island}</Button>}
    {!!feeders.length && <span>Suggested pickups{pooled>0 ? " · up to "+fmt(pooled,3)+" t/min for "+island : ""}</span>}
    {feeders.map(s=><Button key={s.from} variant="outline"
      aria-label={`Record pickup of ${good} from ${s.from} to ${hub}`}
      onClick={()=>addIslandLink(good,s.from,hub,data.islandSetups[s.from]?.stocks?.[good] ? s.tpm : undefined)}>
      Record pickup · {s.from} → {hub}
    </Button>)}
  </span>;
}

export function TasksTab({
  routeBoard,
  menuTool, taskIsland, selectDestination,
  focus,
  active,
  allLedgers,
  suggestions = [],
  screen, scopedIsland, working, choose,
  masterVisit,
  openMaster,
  reviewIsland,
}: {
  focus: Focus;
  reviewIsland?: (name: string) => void;
  active: boolean;
  /** Every island's settled ledger, worked out once in TrackerView. */
  routeBoard?: import("@/lib/routes").RouteBoard;
  allLedgers: Ledgers;
  suggestions?: TradeIdea[];
  screen?: import("./PlannerMenu").Screen | "";
  scopedIsland?: string;
  working?: string;
  choose?: (name: string) => void;
  taskIsland?: string;
  selectDestination?: (target:import("./PlannerMenu").Jump)=>void;
  menuTool?: "task" | "building";
  masterVisit?: number;
  openMaster?: () => void;
}) {
  const {
    data,
    game,
    saveId,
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
    setIslandPop,
    setIslandSetup,
    catchUp,
    setPopCfg,
    setNotes,
  } = useCompanion();
  const { regionNum: REGION_NUM } = GAME_CONTENT[game];
  // Draft in the 🗒 Notes add box, kept while you flip tabs like other drafts.
  const [noteDraft, setNoteDraft] = useState("");
  const { status } = useAuth();
  const GROWTH_TIERS = tiersForSave(game,data.popCfg?.romePacks);
  const GOOD_NAMES = GOOD_NAMES_BY_GAME[game];
  const islands = data.islands || [];
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [localTool, setTool] = useState<"task" | "building" | null>(null);
  const tool = selectDestination ? menuTool : localTool;
  const taskPage = (taskTool?: "building" | "task") => selectDestination?.({view:"tasks",taskIsland,taskTool});
  const adding = tool === "task";
  useEffect(()=>{
    if (!menuTool || !active) return;
    if (selectDestination) {
      document.getElementById("taskToolHeading")?.focus({preventScroll:true});
      return;
    }
    setTool(menuTool);
    setFiltersOpen(false);
    requestAnimationFrame(()=>{
      const target=document.getElementById(menuTool==="task" ? "newTask" : "menuBuilding");
      target?.scrollIntoView({block:"nearest"});
      (target?.querySelector<HTMLElement>('input[aria-label="New task"],input[aria-label="Add building"]') ?? target?.querySelector<HTMLElement>("button"))?.focus({preventScroll:true});
    });
  },[menuTool,active]);
  const [kind, setKind] = useState<TaskFilter>("all");
  const [query, setQuery] = useState("");
  const resetList = () => { setKind("all"); setQuery(""); };
  const [questDraft, setQuestDraft] = useState("");
  const quests = data.quests || [];
  // Done quests hide behind a "N completed" toggle instead of cluttering the
  // list; rows keep their index in the raw array so actions line up.
  const indexed = quests.map((q, i) => ({ q, i })).filter(({ q }) => !heldGrowth(data, q));
  // Three blocks, in the order you meet them: what you can do now, what's
  // blocked (build 61 — ⏳, waiting on bricks and the like), what's finished.
  const why = useMemo(() => taskBuildSteps(data, game), [data, game]);
  const lifestyleFor = useMemo(() => taskLifestyles(game, why, allLedgers), [game, why, allLedgers]);
  const waits = useMemo(()=>productionWaits(data,game,why),[data,game,why]);
  const openQuests = indexed.filter((x) => !x.q.done && !x.q.w && !waits.has(x.i));
  const waitQuests = indexed.filter((x) => !x.q.done && x.q.w);
  const doneQuests = indexed.filter((x) => x.q.done);
  const [showDone, setShowDone] = useState(false);
  const [showWait, setShowWait] = useState(false);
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
  const overCap = (q: QuestItem) => taskAboveCap(data, why, q);
  const openCounts = new Map<string, number>();
  const waitCounts = new Map<string, number>();
  const anyTagged = new Set<string>();
  for (const { q, i } of indexed) {
    if (waits.has(i)) continue;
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
  const catchPlan = useMemo(() => catchUpPlan(data, game), [data, game]);
  const owed = useMemo(() => new Set(
    [...catchPlan.add.map(a => a.t), ...catchPlan.retext.map(r => r.to)]
      .map(t => questIsland(t, data.islands))
  ), [catchPlan, data.islands]);
  const filterIslands = screen === undefined ? islands.filter((n) => anyTagged.has(n) || owed.has(n)) : islands;
  const residentPage = screen==="taskpop" && selectDestination;
  const resident = residentPage && taskIsland && islands.includes(taskIsland) ? taskIsland : "";
  const requestedIsland = selectDestination ? taskIsland : isleFilter;
  const effFilter = screen==="taskpop" ? null : scopedIsland ?? (requestedIsland && filterIslands.includes(requestedIsland) ? requestedIsland : null);
  const changes = useMemo(() => effFilter ? catchUpPlan(data, game, effFilter) : catchPlan, [data, game, effFilter, catchPlan]);
  const suggestedBadge = (text: string) => {
    const island = questIsland(text, islands);
    const building = taskBuilding(text);
    const step = island && building ? why[island]?.[building] : undefined;
    const grain = island && step && grainPurpose(data, game, island, step);
    return <>
      {grain && <small className="muted">{grain} </small>}
      <NeedBadge lifestyle={lifestyleFor(island, step?.good)} shownGood={step?.tpm ? step.good : undefined} />
    </>;
  };
  const catchN = changes.add.length + changes.retext.length;
  // The 🏝 picker on the add row STAYS picked (build 138). It used to type
  // "Island: " into the box, which the add then wiped — so a run of tasks for
  // one island meant re-picking it every time. Now the tag is applied as the
  // task is added and the picker keeps its island until you change it.
  // Tapping a filter chip moves it too: looking at one island's list is the
  // clearest sign of where the next task belongs.
  const {ask, dialog} = useActionDialog();
  const [questIsle, setQuestIsle] = useState("");
  const [addedTask,confirmTask] = useState("");
  useEffect(()=>{confirmTask("");},[menuTool,game,saveId]);
  useEffect(()=>{
    if (selectDestination && !menuTool) setQuestIsle(taskIsland ?? "");
  },[taskIsland,game,saveId]);
  const tagIsle = scopedIsland ?? (islands.includes(questIsle) ? questIsle : "");
  const addTagged = () => {
    const t = questDraft.trim();
    if (!t) return;
    // A tag typed by hand ("Crown Falls: …") wins — never double-prefix.
    const text = tagIsle && !questIsland(t, islands) ? `${tagIsle}: ${t}` : t;
    addQuest(text);
    confirmTask(text);
    setQuestDraft("");
    setTool("task");
    resetList();
  };
  // Switching islands changes what "clear" would take with it, so it disarms.
  useEffect(() => setArmClear(false), [effFilter, quests]);
  // Quantity drafts and the expanded row belong to the current save.
  const [builtN, setBuiltN] = useState<Record<string, number>>({});
  // A recalculated requirement can keep the same id but change its quantity.
  const counterKey = (q: QuestItem) => JSON.stringify([q.id, q.t]);
  const [moreTask, setMoreTask] = useState<string | null>(null);
  const [armAuto, setArmAuto] = useState(false);
  useEffect(() => {
    if (!armAuto) return;
    const id = setTimeout(() => setArmAuto(false), 4000);
    return () => clearTimeout(id);
  }, [armAuto]);
  useEffect(() => {
    resetList();
    setFiltersOpen(false);
    setShowWait(false);
    setShowDone(false);
    setTool(null);
    setMoreTask(null);
    setIsleFilter(null);
    setArmAuto(false);
    setArmClear(false);
    setBuiltN({});
  }, [game, saveId]);
  useEffect(() => setArmAuto(false), [effFilter, quests]);
  const restorable = (name: string) => (data.islandSetups?.[name]?.growth?.off || [])
    .filter(item => showSuggestion(item));
  const skipped = islands.filter(name => !effFilter || name === effFilter).flatMap(name =>
    restorable(name).map(good => ({ name, good })));
  const restoreSuggestion = (name: string, good: string) => {
    const growth = data.islandSetups?.[name]?.growth;
    setIslandSetup(name, { growth: { ...growth, off: (growth?.off || []).filter(x => x !== good) } });
  };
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
  const capHidden = onIsland([...openQuests, ...waitQuests]).filter(
    (x) => overCap(x.q) && (effFilter || !pausedIsles.has(questIsland(x.q.t, islands) || ""))
  );
  const capIsles = [...new Set(capHidden.map((x) => questIsland(x.q.t, islands) || ""))];
  const ready = awake(onIsland(openQuests));
  const visWait = awake(onIsland(waitQuests));
  const pendingSupply = awake(onIsland(indexed.filter(x=>waits.has(x.i))));
  const hiddenBy = new Map<string, number>();
  for (const x of [...openQuests, ...waitQuests]) {
    const isle = questIsland(x.q.t, islands) || "";
    if (pausedIsles.has(isle)) hiddenBy.set(isle, (hiddenBy.get(isle) || 0) + 1);
  }
  const hiddenN = effFilter ? 0 : [...hiddenBy.values()].reduce((a, b) => a + b, 0);
  const visDone = onIsland(doneQuests);
  // How many parked tasks are queued behind each task (build 66), keyed by its
  // id — the same handle the store links on. Shown on the blocker's row, so
  // "tick this and two things come back" is visible before you tick it. The
  // count ignores the island filter: a task on one island can block another's.
  const behind = new Map<string, number>();
  for (const { q } of indexed)
    if (!q.done && q.w)
      for (const b of blockersOf(q)) behind.set(b, (behind.get(b) || 0) + 1);
  // A blocker is stored as the blocking task's id; its chip shows the words.
  const textOf = new Map(data.quests.flatMap((q) => (q.id ? [[q.id, q.t] as const] : [])));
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
        placeholder="Island"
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
    if (w?.tpm) return `${w.tpm.toFixed(2).replace(/\.?0+$/, "")} t/min${w.good === w.root ? "" : `, for ${w.root}`} — ${w.pooled ? fmt(w.pooled,3) + " t/min via central distribution" : w.full ? "no free deposit here" : "can’t be made here"}${w.alt ? `. Or fit ${w.alt.item} in a ${w.alt.socket}: the ${w.alt.building} then takes ${w.alt.to} instead` : ""}`;
    if (!w || !isle) return "";
    if (w.grainUses) {
      const spare = taskBalance(data, game, isle, "Grain")?.net ?? 0;
      const gap = w.grainUses.reduce((sum, u) => sum + (u.planned ? u.tpm : 0), 0) - spare;
      const short = gap > 0 ? `Short by ${gap < 0.005 ? "<0.01" : fmt(gap)} tonnes of grain per minute. ` : "";
      return short + (spare > 0 ? `${fmt(spare)} t/min spare before new buildings. ` : "") + grainSupply(w);
    }
    const flour = flourDetails(data, game, isle, w);
    if (flour) return flour;
    if (w.shared) return w.good + " · " + sharedSupply(w, game);
    const deficit = taskBalance(data, game, isle, w.root);
    const reason = w.good === w.root ? w.root : `${w.good} for ${w.root}`;
    if (!deficit || !isShort(deficit)) return `For ${reason}`;
    return w.good === w.root
      ? `${w.root} · ${shortRate(deficit)} t/min short`
      : `${w.good} for ${w.root} · ${w.root} short by ${shortRate(deficit)} t/min`;
  };
  // The line under a task (build 203: a few words each — "all this preamble
  // is very confusing"). The app's stored notes carry instructions; the row
  // prints only the fact: what a build is for, what a milestone opens, who
  // still lives on an island being emptied. A note you chose (a questline's)
  // is shown as it is.
  const rowNote = (q: QuestItem): string => {
    const note = q.note || "";
    if (note === BUILD_TASK_NOTE) return whyOf(q);
    const unlock = unlockWhy(q);
    if (unlock) return unlock;
    // Docklands, Commuter Pier and expedition tasks: just when they opened.
    const at = /: (Plan|Prepare) /.test(q.t) ? /^(\d+ [^·]+?) · /.exec(note)?.[1] : undefined;
    if (at) return `Unlocked at ${at}.`;
    if (note.startsWith(GROW_NOTE + "Staff ")) return note.slice(GROW_NOTE.length);
    if (note.startsWith(GROW_NOTE)) return `Unlocks ${note.slice(GROW_NOTE.length).split(". ")[0].replace(/\.$/, "")}`;
    if (note.startsWith(LEAVE_NOTE)) return `${/([^.]*still live here)/.exec(note)?.[1]?.trim() || "Residents still live here"} — tick to clear them.`;
    if (note === CHECK_IN_NOTE) return "Everything else here is done.";
    return note;
  };
  // Keep the stored indices while filtering so reordering or completing a
  // filtered result always changes the task the player sees.
  const needle = query.trim().toLowerCase();
  // A stored shipment can appear as a build on a different island.
  // Search the action the player sees as well as the original task.
  const imports = new Map<number, ReturnType<typeof importProgress>>();
  const visible = ready.filter(({ q, i }) => {
    if (kind !== "all" && taskCategory(q) !== kind) return false;
    if (!needle || `${q.t} ${rowNote(q)}`.toLowerCase().includes(needle)) return true;
    const building = q.note === BUILD_TASK_NOTE && taskBuilding(q.t);
    const island = questIsland(q.t, islands);
    const step = island && building && building.startsWith(SHIP_IN) && why[island]?.[building];
    if (!island || !step) return false;
    const progress = importProgress(data, game, island, step);
    imports.set(i, progress);
    return !!progress && `${progress.title} ${progress.site?.from ?? ""}`.toLowerCase().includes(needle);
  });
  const jump = (id: string) => {
    if (id === "waitingTasks") setShowWait(true);
    if (id === "completedTasks") setShowDone(true);
    requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    });
  };
  // An explicit count overrides the suggested quantity for this task only.
  const countable = (q: QuestItem) => taskConstruction(q, questIsland(q.t, islands));
  const milestone = useMilestonePrompt();
  const complete = (i: number, q: QuestItem) => {
    milestone.complete(i, builtN[counterKey(q)]);
    setBuiltN(prev => {
      const next = { ...prev };
      delete next[counterKey(q)];
      return next;
    });
  };
  const builtCounter = (q: QuestItem) => {
    const c = countable(q);
    if (!c) return null;
    const n = builtN[counterKey(q)] ?? c.n;
    const set = (v: number) => setBuiltN((cur) => ({ ...cur, [counterKey(q)]: Math.max(1, v) }));
    return (
      <span
        className="qbuilt inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-medium"
        title={`How many ${c.name} you built. Ticking the task records this many on ${c.island}.`}
      >
        <Button variant="step" aria-label={`One fewer ${c.name} built`} disabled={n <= 1} onClick={() => set(n - 1)}>
          <Fa icon={faMinus} />
        </Button>
        <span>{n}</span>
        <Button variant="step" aria-label={`One more ${c.name} built`} onClick={() => set(n + 1)}>
          <Fa icon={faPlus} />
        </Button>
      </span>
    );
  };
  const dependencyCount = (q: QuestItem) => {
    const n = (q.id && behind.get(q.id)) || 0;
    return n > 0 ? (
      <small className="qdep" title="Completing this task helps release waiting tasks">
        {n} task{n > 1 ? "s" : ""} queued behind this
      </small>
    ) : null;
  };
  const taskTitle = (text: string) => {
    const name = questIsland(text, islands);
    if (name && scopedIsland === name) return linkify(text.slice(name.length + 1).trimStart());
    return name ? <><IslandName name={name} review={reviewIsland} />{linkify(text.slice(text.indexOf(":")))}</> : linkify(text);
  };
  const questBody = (q: QuestItem, includeTitle = true) => {
    const source = q.note === CHECK_IN_NOTE ? "Check-in" :
      { personal: "Personal", supply: "Supply", unlock: "Unlock", growth: "Growth" }[taskCategory(q)];
    const note = rowNote(q);
    const building = q.note === BUILD_TASK_NOTE && taskBuilding(q.t);
    const island = questIsland(q.t, islands);
    const step = island && building ? why[island]?.[building] : undefined;
    const fitted = step?.newSilos;
    const build = countable(q);
    const waiting = includeTitle && (step || build);
    const category = game==="anno1800" && island ? serviceCategory(q,data,island) ?? step?.priority : undefined;
    const purpose = waiting && (step && island ? taskPurpose(data, game, island, step)
      : build ? buildingPurpose(build.name, q, game) : undefined);
    const effect = q.w && fitted ? `Tick to record farms${siloLabel(fitted, fitted)}.` :
      q.w && countable(q) ? "Tick to record construction." :
      q.w && building && building.startsWith(SHIP_IN) ? "Tick to mark bought in." :
      building && /^silo on /i.test(building) ? "Tick to install silos." : "";
    return (
      <span style={{ flex: 1 }}>
        {includeTitle && <><strong className="taskText">{taskTitle(q.t)}</strong> <NeedBadge category={category} lifestyle={lifestyleFor(island, step?.good)} shownGood={step?.root} /></>}
        {purpose && <small className="muted text-[13px] ml-2">{purpose}</small>}
        {waiting && <Button variant="ghost" aria-label={`More for ${q.t}`} aria-expanded={moreTask === q.t}
          onClick={() => setMoreTask(moreTask === q.t ? null : q.t)}><Fa icon={faEllipsis} /></Button>}
        {(!waiting || moreTask === q.t) && <small className="qnote">
          <span className="taskOrigin">{source}</span>
          {(note || effect) && <span>{note} {effect}</span>}
        </small>}
        {includeTitle && dependencyCount(q)}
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
    resetList();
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
    resetList();
    setRouteWhat(""); // keep from/to: often several goods ride the same route
  };
  const { checkInQueued, addCheckIn } = useCheckIn();
  const [ciIsle, setCiIsle] = useState("");
  const hasImports = islands.some(name => (!effFilter || name === effFilter) &&
    (Object.keys(why[name] || {}).some(b => b.startsWith(SHIP_IN)) ||
      data.islandTrade?.[name]?.length || data.islandLinks?.some(link => link.make && link.to === name)));
  useEffect(() => {
    if (masterVisit) { setTool(null); resetList(); setIsleFilter(null); setFiltersOpen(false); setQuestIsle(""); }
  }, [masterVisit]);
  const choices = useMemo(() => islands
    .filter(n => !effFilter || n === effFilter)
    .flatMap(n => buildingChoices(data, game, n).filter(c => !why[n]?.[c.name]))
    .sort((a, b) => Number(b.island === focus.island) - Number(a.island === focus.island)),
    [data, game, islands, effFilter, focus.island, why]);
  if (!active) return null;
  // Compare the same ready queue as Overview before narrowing to this island.
  const master = openQuests.filter(({ q }) => !overCap(q) && !pausedIsles.has(questIsland(q.t, islands) || ""));
  const globalOrder = scopedIsland ? residentFirst(master, data, why, allLedgers, game) : [];
  const elsewhere = globalOrder.filter(x => x.island && x.island !== scopedIsland);
  const local = globalOrder.find(x => x.island === scopedIsland);
  const first = globalOrder[0];
  const ahead = game === "anno1800" && local && !local.settling && !local.risk && first?.island &&
    first.island !== scopedIsland && first.priorityTime < local.priorityTime ? first : undefined;
  const blockers = new Set(visWait.flatMap(({ q }) => blockersOf(q)));
  const urgent = elsewhere.find(x => x.risk);
  const blocker = elsewhere.find(x => x.q.id && blockers.has(x.q.id));
  // A standing growth target can stay open for hours while residents move in.
  const onlyGrowth = ready.every(({ q }) => q.note?.startsWith(GROW_NOTE) &&
    !(game === "anno1800" && scopedIsland && firstSettlement(data, scopedIsland, q)));
  const jumpTo = urgent || blocker || ahead || (onlyGrowth && elsewhere.find(x => x.settling || !x.q.note?.startsWith(GROW_NOTE)))
    || (!ready.length ? elsewhere[0] : undefined);
  const ranked = residentFirst(visible, data, why, allLedgers, game);
  const byIndex = new Map(ranked.map(x => [x.i, x]));
  // Show one checkbox for a supplier and its delivery when both are
  // visible. The producer keeps its own task in its island and search views.
  const represented = new Set<string>();
  const starts = new Set<string>();
  const repeats = new Set<number>();
  for (const row of ranked) {
    if (!row.step || !row.island || !row.building?.startsWith(SHIP_IN)) continue;
    const progress = imports.get(row.i) ?? importProgress(data,game,row.island,row.step);
    imports.set(row.i,progress);
    if (progress?.starting) {
      const key = JSON.stringify([progress.good,progress.site?.from,progress.site?.building]);
      if (starts.has(key)) repeats.add(row.i);
      starts.add(key);
    }
    if (progress?.site) represented.add(JSON.stringify([progress.site.from,progress.site.building]));
  }
  const separate = (x: typeof ranked[number]) => !repeats.has(x.i) && (x.risk || !represented.has(JSON.stringify([x.island,x.building])));
  const visOpen = game === "anno1800" ? bricksFirst(checklistOrder(ranked, visible).filter(separate), data, allLedgers, game) : visible;
  const pinned = ranked.filter(x => x.risk).length;
  const matches = scopedIsland ? visOpen : visOpen.filter(focus.matches);
  const highlighted = new Set(matches.map(x => x.i));
  const showFilters = filterIslands.length > 0 || ready.length > 0 || kind !== "all" || !!query;
  const materials = choices.filter(c => construction.has(c.name));
  if (game === "anno1800" && !windowSource(data))
    materials.sort((a,b) => Number(b.name === "Window Makers") - Number(a.name === "Window Makers"));
  const optional = choices.filter(c => !construction.has(c.name) && showSuggestion(c.name));
  const compactMaterials = !!effFilter || islands.length === 1;
  const materialLabel = (name:string) => name === "Steelworks" ? "Steel Beams · Steelworks" : name === "Window Makers" ? "Windows · Window Makers" : name;
  const askBuild = ({ island, name, t, note }: typeof choices[number]) => (
    <div className="flex flex-wrap items-center gap-2 py-1" key={t}>
      {!(compactMaterials && construction.has(name)) && <>
        <strong>{materialLabel(name)}{!scopedIsland && <> · <IslandName name={island} review={reviewIsland} /></>}</strong>
        <BuildStaffing island={island} name={name} n={1} />
      </>}
      <Button variant="outline" aria-label={`Add ${name} on ${island} to Tasks`}
        onClick={() => addQuest(t, note)}>
        {compactMaterials && construction.has(name) ? "+ " + materialLabel(name) : "Plan this building"}
      </Button>
      <Button variant="ghost" aria-label={`Hide ${name} on ${island}`} onClick={() => {
        const growth = data.islandSetups?.[island]?.growth;
        setIslandSetup(island, { growth: { ...growth, off: [...(growth?.off || []), name] } });
      }}>Hide</Button>
    </div>
  );
  const target = effFilter || working || focus.island || islands[0];
  const region = REGION_NUM[data.islandRegions?.[target] || ""];
  const housingTiers = region ? GROWTH_TIERS.filter(t => t.region === region) : GROWTH_TIERS;
  const quickHousing = !scopedIsland && islands.includes(target) && housingTiers.length > 0;
  const register = !scopedIsland && screen !== undefined && islands.length > 0;
  const filterCount = Number(!scopedIsland && !register && !!effFilter) + Number(kind !== "all");
  const labels = GAME_CONTENT[game].regionLabels;
  const byRegion = new Map<string, string[]>();
  if (register) {
    for (const name of islands) {
      const region = labels[data.islandRegions?.[name] || ""] || "Other islands";
      if (!byRegion.has(region)) byRegion.set(region, []);
      byRegion.get(region)!.push(name);
    }
  }
  const pickIsland = (name:string|null) => {
    selectDestination?.({view:"tasks",taskIsland:name || undefined});
    setIsleFilter(name);
    setQuestIsle(name || "");
    if (name) choose?.(name);
    setMoreTask(null);
    if (!selectDestination) document.getElementById("plannerTasks")?.scrollIntoView({block:"start"});
  };
  const taskRegion = effFilter ? labels[data.islandRegions?.[effFilter] || ""] : "";
  const taskCount = needle || kind !== "all" ? visible.length : ready.length;
  const currentIsland = scopedIsland || effFilter || (islands.length === 1 ? islands[0] : "");
  // Only group neighbouring steps. Preserve priority, dependency order and store indices.
  const chainAt = (index:number) => {
    const row = visOpen[index] && byIndex.get(visOpen[index].i);
    return currentIsland && row?.island === currentIsland && row.building && !row.building.startsWith(SHIP_IN)
      ? row.step?.grainUses?.length ? row.step.good : row.root : undefined;
  };
  const islandNav = register && <nav aria-label="Tasks by island" className="taskRegister">
    <Dropdown className="islandPicker" ariaLabel="Show tasks by island" value={effFilter || ""}
      onChange={name=>pickIsland(name || null)}
      options={[{value:"",label:"All islands · "+master.length}, ...Array.from(byRegion, ([group,names])=>({
        group, options:names.map(name=>({ value:name,
          label:name+" · "+(pausedIsles.has(name) ? "Paused" : openCounts.get(name) ?? 0)
            +(waitCounts.get(name) ? " · "+waitCounts.get(name)+" waiting" : "") }))
      }))]} />
    <Button aria-pressed={!effFilter} onClick={()=>pickIsland(null)}>All islands <span>{master.length}</span></Button>
    {Array.from(byRegion, ([region,names])=><div key={region}>
      <h3>{region}</h3>
      {names.map(name=><Button key={name} aria-pressed={name===effFilter} onClick={()=>pickIsland(name)}>
        <span>{name}</span>
        <span>{pausedIsles.has(name) ? "Paused" : openCounts.get(name) ?? 0}
          {!!waitCounts.get(name) && <small> · {waitCounts.get(name)} waiting</small>}
        </span>
      </Button>)}
    </div>)}
  </nav>;
  const taskForm = (
          <div id="newTask" hidden={!adding}>
          <div className="plrow">
            {!scopedIsland && <Dropdown
              className="qisle"
              ariaLabel="Tag with one of your islands"
              placeholder="Island…"
              title={
                tagIsle
                  ? `New tasks are tagged ${tagIsle} until you change this`
                  : "Pick an island and every task you add is tagged with it"
              }
              value={tagIsle}
              onChange={(v) => {
                if (v !== "__add") return setQuestIsle(v);
                ask({title:"Add an island",field:"Island name",action:"Add island",
                  regions:GAME_CONTENT[game].starters,
                  submit:(name,region)=>{
                    const existing = islands.find(n=>n.toLowerCase()===name.toLowerCase());
                    if (!existing) addIsland(name, undefined, region || undefined);
                    setQuestIsle(existing || name);
                  }});
              }}
              options={[
                ...(tagIsle ? [{ value: "", label: "No island" }] : []),
                ...islands.map((n) => ({ value: n, label: n })),
                { value: "__add", label: "＋ Add island…" },
              ]}
            />}
            <Suggest
              options={QUEST_SUGGESTIONS}
              aria-label="New task"
              placeholder={scopedIsland ? `What needs doing on ${scopedIsland}?` : "What needs doing?"}
              value={questDraft}
              onChange={(e) => setQuestDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addTagged();
              }}
            />
            <Button variant="outline"
              className="linkbtn"
              disabled={!questDraft.trim()}
              onClick={addTagged}
            >
              <Fa icon={faPlus} className="mr-1.5" />Add
            </Button>
          </div>
          {!scopedIsland && <Disclosure className="taskAddOptions">
            <DisclosureTitle>More task types</DisclosureTitle>
            <div className="chips qmoreadd mb-2 items-center">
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
                if (entry) { resetList(); addQuest(entry.t, entry.note); }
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
                  resetList();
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
          </Disclosure>}
          </div>
  );
  const toolbar = (
    <div className="taskFilters">
      {islands.length > 0 && <Button variant="outline" aria-expanded={tool === "building"}
        onClick={() => { setFiltersOpen(false); if (selectDestination) taskPage("building"); else setTool(tool === "building" ? null : "building"); }}>Record a building</Button>}
      {tool === "building" && <div className="min-w-0" id={scopedIsland ? undefined : "menuBuilding"}>
            <TaskBuildings fixed={!!scopedIsland || !!effFilter} key={JSON.stringify([game, saveId, target])}
              review={scopedIsland ? undefined : reviewIsland} preferred={quickHousing ? target : effFilter || focus.island} /></div>}
      <Button variant="outline" aria-expanded={adding} aria-controls="newTask"
        onClick={() => selectDestination ? taskPage("task") : setTool(adding ? null : "task")}>Add a task</Button>
      {!tool && !scopedIsland && (ready.length > 0 || query) && (
        <Input type="search" aria-label="Search to-do list" placeholder="Search tasks…"
          value={query} onChange={e => setQuery(e.target.value)} />
      )}
      {showFilters && <Button variant="ghost" aria-controls="taskFilters" aria-expanded={filtersOpen}
        onClick={() => {setTool(null); setFiltersOpen(!filtersOpen);}}>
        {scopedIsland ? "Search & tools" : "Filters"}{filterCount ? ` (${filterCount})` : ""}
      </Button>}
    </div>
  );
  return (
    <>
      {dialog}
      {selectDestination && (menuTool || screen) && <div>
        {resident ? <Button variant="ghost" onClick={()=>selectDestination({view:"tasks",anchor:"taskpop"})}>← All residents</Button> :
          <Button variant="ghost" onClick={()=>taskPage()}>← {taskIsland ? taskIsland + " tasks" : "All tasks"}</Button>}
      </div>}
      {selectDestination && menuTool ? <PageStack>
        <PageTitle id="taskToolHeading" tabIndex={-1}>{adding ? "Add a task" : "Record a building"}</PageTitle>
        {adding ? <>{taskForm}{addedTask && <p role="status">Added · {addedTask}</p>}</> :
          <div id="menuBuilding">{islands.length
            ? <TaskBuildings key={JSON.stringify([game,saveId])} preferred={target} review={reviewIsland}/>
            : <Button variant="outline" onClick={()=>selectDestination({view:"islands",addIsland:true})}>Add an island</Button>}</div>}
      </PageStack> : !screen && <>
      <div className={register ? "taskSpread" : "singleBoard"}>
      {islandNav}
      <Card id={scopedIsland ? undefined : "plannerTasks"} className="card taskBoard">
        <div className="hd taskHeading">
          {scopedIsland ? <>
            <h3 className="m-0!">To do ({ready.length})</h3>
            {(islands.length > 1 || quests.some(q => !questIsland(q.t, islands))) &&
              <Button variant="outline" onClick={openMaster}>All tasks ({master.length})</Button>}
            {toolbar}
          </> : <>
            <div className="taskMast">
              <PageTitle>{effFilter ? <IslandName name={effFilter} review={reviewIsland} /> : "All tasks"}</PageTitle>
              <span>{taskRegion && taskRegion+" · "}{taskCount} {taskCount===1?"task":"tasks"}{needle || kind!=="all" ? " shown" : " to do"}</span>
            </div>
            <span className="sr-only">{savedLabelOf(sync)}</span>
          </>}
        </div>
        <div className="bd doc">
          {scopedIsland && pausedIsles.has(scopedIsland) ? <p>Paused · These tasks are hidden from All tasks. Production and resources still count.</p> : jumpTo && jumpTo.island && <div className="mb-2 flex flex-wrap items-center gap-2 text-sm" role="status">
            <strong>{urgent ? `Residents at risk · ${urgent.risk}` : blocker ? "To unblock work here" : ahead && local ? (queuedAt(ahead.q) < queuedAt(local.q) ? "Waiting longer on another island" : "Next after waiting") : "Next island"}</strong>
            <Button variant="outline" onClick={() => { if (jumpTo.island) reviewIsland?.(jumpTo.island); }}>
              Go to {jumpTo.island} →
            </Button>
            <span>{jumpTo.step && jumpTo.building?.startsWith(SHIP_IN) ?
              importProgress(data,game,jumpTo.island,jumpTo.step)?.title ?? jumpTo.building :
              jumpTo.q.t.slice(jumpTo.island.length + 1).trim()}</span>
          </div>}
          {milestone.prompt(ready, i => {
            resetList();
            jump("ready-task-" + i);
          })}
          {quickHousing && <section className="housingFold" aria-label="Homes and residents">
            <h3 className="m-0! text-base font-semibold">Homes and residents · {target}</h3>
            <div className="taskHousing">
              {islands.length === 1 || effFilter ? null :
                <div className="flex flex-wrap gap-1" role="group" aria-label="Island to edit">
                  {islands.map(name => <Chip key={name} on={target === name} onClick={() => choose?.(name)}>{name}{pausedIsles.has(name) && " · Paused"}</Chip>)}
                </div>}
              <IslandPause name={target} showName />
              <ResidentExtras key={JSON.stringify([game, saveId, target, region])} compact housingOnly
                game={game} island={target} tiers={housingTiers} pop={data.islandPop?.[target] || {}}
                houses={data.islandSetups?.[target]?.houses || {}} quarters={data.islandSetups?.[target]?.quarters || {}}
                setHouses={houses => setIslandSetup(target, { houses })}
                cfg={data.popCfg || DEFAULT_POP_CFG} setPopCfg={setPopCfg} rows={allLedgers[target] || []} />
            </div>
          </section>}
          {!scopedIsland && toolbar}
          {taskForm}
          <div id="taskFilters" hidden={!filtersOpen || tool==="building"}>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            {scopedIsland ? <Input type="search" aria-label="Search island tasks" placeholder="Search tasks…"
              value={query} onChange={e => setQuery(e.target.value)} /> : <TaskFocus focus={focus} count={matches.length} />}
            {visOpen.length > 1 && <TaskChain ready={visOpen} />}
            {!!visWait.length && <Button variant="ghost" onClick={() => jump("waitingTasks")}>Waiting ({visWait.length})</Button>}
            {!!visDone.length && <Button variant="ghost" onClick={() => jump("completedTasks")}>Completed ({visDone.length})</Button>}
            {hasImports && <Button variant="ghost" onClick={() => jump("imports")}>Imports</Button>}
            {screen===undefined && !scopedIsland && !!islands.length && !!GROWTH_TIERS.length && <Button variant="ghost" onClick={() => jump("taskpop")}>Residents</Button>}
            {screen===undefined && !scopedIsland && <Button variant="ghost" onClick={() => jump("taskNotes")}>Notes</Button>}
          </div>
          {(ready.length > 0 || kind !== "all") && (
            <TaskFilters tasks={ready} selected={kind} select={setKind} />
          )}
          {!register && !scopedIsland && filterIslands.length > 0 && (
            <div className="chips qfilter" role="group" aria-label="Filter by island">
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
                  {pausedIsles.has(n) && "Paused · "}{n}
                  {(openCounts.get(n) || 0) > 0 && <> · {openCounts.get(n)}</>}
                  {(waitCounts.get(n) || 0) > 0 && <> ⏳{waitCounts.get(n)}</>}
                </Chip>
              ))}
            </div>
          )}
          {!scopedIsland && effFilter && !quickHousing && <IslandPause name={effFilter} showName />}
          </div>
          {!filtersOpen && (filterCount > 0 || (scopedIsland && query)) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="wrap-anywhere">{[scopedIsland ? query : effFilter, kind !== "all" && kind].filter(Boolean).join(" · ")}</span>
              <Button variant="ghost" onClick={() => { if (!register) setIsleFilter(null); resetList(); }}>Clear filters</Button>
            </div>
          )}
          {(filtersOpen || !visOpen.length) && (capHidden.length > 0 || hiddenN > 0) && (
            <p className="fleetsum">
              {capHidden.length > 0 && (
                <span className="qcapped" title="Tasks for tiers above an island's limit. Kept, just out of the list — raise the island's 'Grows to' under 👥 Residents and they come back.">
                  {capHidden.length} hidden — above {capIsles.join(", ")}'s limit
                </span>
              )}
              {hiddenN > 0 && (
                <span className="qpaused" title="Select a paused island above and press Resume to bring its tasks back.">
                  ⏸ {hiddenN} hidden — {[...hiddenBy.keys()].join(", ")} paused
                </span>
              )}
            </p>
          )}
          {compactMaterials && !!materials.length && <Disclosure className="materialFold"><DisclosureTitle>Construction materials · {effFilter || islands[0]}</DisclosureTitle><section aria-label="Construction materials" className="flex flex-wrap items-center gap-3">
            <strong className="sr-only">Plan materials · {effFilter || islands[0]}</strong>
            {materials.map(askBuild)}
          </section></Disclosure>}
          {game === "anno1800" && routeBoard && (kind === "all" || kind === "supply") &&
            <TimingReminders groups={timingGroups(routeBoard, allLedgers).filter(group =>
              (!effFilter || group.stops.includes(effFilter)) &&
              ["time a route", group.ship.type, ...group.names, ...group.stops, ...group.goods]
                .some(text => text?.toLowerCase().includes(needle))
            )}/>}
          <MaintenanceNeeds island={effFilter} search={needle} reset={resetList}/>
          <div id="questList">
            {visOpen.length ? (
              <ItemGroup aria-label="To do">
              {visOpen.map(({ q, i }, k) => {
                const id = q.id ?? `${i}:${q.t}`;
                const expanded = moreTask === id;
                const { risk, step, restoring, root, building, firstWindows, category, blocked } = byIndex.get(i)!;
                const here = questIsland(q.t, islands);
                const shipIn = !!here && q.note === BUILD_TASK_NOTE && taskBuilding(q.t)?.startsWith(SHIP_IN);
                const build = countable(q);
                const purpose = here && step ? taskPurpose(data, game, here, step, blocked ? root : undefined)
                  : build ? buildingPurpose(build.name, q, game) : undefined;
                const quantity = build && (builtN[counterKey(q)] ?? build.n);
                const title = here ? q.t.slice(q.t.indexOf(":") + 1).trimStart() : q.t;
                // Only the display changes. Timers and dependencies use the stored wording.
                const progress = imports.get(i);
                const output = progress?.site
                  ? iconGoodName(progress.site.building, game)
                  : build ? iconGoodName(build.name, game) ?? step?.good : step?.good;
                const chain = chainAt(k);
                const header = chain && chain !== chainAt(k - 1) &&
                  (chain === chainAt(k + 1) || chain !== output);
                const shortage = header && here && allLedgers[here]?.find(row => row.name === chain && isShort(row));
                const text = progress ? progress.title : build && quantity ? buildTitle(build.name, quantity, step?.newSilos) : growthTitle(q, title);
                const record = build ? `Record ${quantity} × ${build.name}${siloLabel(quantity ?? build.n, step?.newSilos)} built on ${build.island}` :
                  q.note?.startsWith(GROW_NOTE) ? `Mark milestone reached for ${q.t}` :
                  q.note?.startsWith(LEAVE_NOTE) ? `Clear residents for ${q.t}` : `Tick off ${q.t}`;
                return (
                <React.Fragment key={id}>
                {header && <div className="chainTitle" role="presentation">
                  <GoodIcon name={chain} game={game} size={40} />
                  <h3>{chain}</h3>
                  {shortage && <span>{shortRate(shortage)} t/min short</span>}
                </div>}
                <Collapsible asChild open={expanded} onOpenChange={open => setMoreTask(open ? id : null)}>
                <Item id={"ready-task-" + i} data-focused={!scopedIsland && focus.value && highlighted.has(i) ? "true" : undefined} className={"questrow checklistRow" + (expanded ? " expanded" : "")}>
                  <div className="qmain">
                    {progress?.site ? <RecordSupplyBuild site={progress.site} /> : shipIn && here && step?.tpm && GAME_CONTENT[game].slotTons ? (
                      <SupplyPickup island={here} good={step.good} rate={step.tpm} onBuy={()=>toggleQuest(i,true)} />
                    ) : shipIn ? (
                      <Button variant="outline" className="sourceChoice" aria-expanded={expanded}
                        onClick={() => setMoreTask(expanded ? null : id)}>Choose source</Button>
                    ) : scopedIsland && q.note?.startsWith(GROW_NOTE) ? (
                      <Button variant="outline" aria-label={record} title={record}
                        onClick={() => complete(i, q)}>Reached</Button>
                    ) : (
                      <Checkbox className={build ? "recordTask" : undefined} checked={false}
                        title={record} aria-label={record} onCheckedChange={() => complete(i, q)} />
                    )}
                    <GoodIcon name={output} game={game} size={34}/>
                    <span className="taskSummary">
                      {here && !scopedIsland && !progress?.site && <span className="taskIsland"><IslandName name={here} review={reviewIsland} /><span className="sr-only">: </span></span>}
                      <span className="taskText" aria-live="polite">{linkify(text)}</span>
                      <NeedBadge category={category} lifestyle={lifestyleFor(here, step?.good)} shownGood={blocked ? root : step?.root} />
                      {progress?.starting && progress.site && progress.good==="Rum" && here && step?.tpm &&
                        <SupplyPickup label="Buy instead" island={here} good={step.good} rate={step.tpm} onBuy={()=>toggleQuest(i,true)} />}
                      {progress && here && <BuildLocation island={here} progress={progress} />}
                      {!progress?.starting && !progress?.site && game === "anno1800" && shipIn && here && <TaskTransfer island={here}
                        good={taskBuilding(q.t)!.slice(SHIP_IN.length)} all={allLedgers} suggestions={suggestions} />}
                      {!expanded && build && quantity && <BuildStaffing compact {...build} n={quantity} />}
                      {risk && (category===0 || category===undefined) && <small className="font-semibold text-xs">⚠ Population at risk · {risk}</small>}
                      {purpose && !progress && <small className="muted text-[13px]">{purpose}</small>}
                    </span>
                  </div>
                  <ItemActions className="taskShortcuts">
                    {builtCounter(q)}
                    <Button variant="ghost"
                      className="plx qmove taskLater"
                      title={firstWindows ? "First Windows supply. Use Wait for… to pause this task." : risk ? "Defer this repair and its dependent steps despite the risk to residents." : "Move this task and its dependent steps to the end"}
                      aria-label={`Move ${q.t} to the end`}
                      disabled={firstWindows || k === visOpen.length - 1}
                      onClick={() => {
                        // The store inserts after a saved index. Priority can put
                        // the last saved task first on screen (e.g. Windows).
                        moveQuestAfter(i, visible[visible.length - 1].i);
                      }}
                    >
                      <Fa icon={faAnglesDown} />
                    </Button>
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
                        {q.wr === "deps" ? "unblocked" : "time's up"}
                      </Chip>
                    )}
                    <CollapsibleTrigger asChild>
                      <Button variant="ghost" className="qmore" aria-label={`More for ${q.t}`}
                        title={expanded ? "Close details" : "Task details and actions"}>
                        <Fa icon={expanded ? faXmark : faEllipsis} />
                      </Button>
                    </CollapsibleTrigger>
                  </ItemActions>
                  <CollapsibleContent className="taskDetail">
                    <div className="flex flex-wrap items-center gap-2">
                      {build && quantity && (quantity !== build.n || quantity > 1) && (
                        <small className="muted text-xs">{quantity < build.n
                          ? `Tick to record ${quantity} · ${build.n - quantity} left to build`
                          : `Tick to record all ${quantity}`}</small>
                      )}
                      {here && building && step && <ExistingProduction island={here} building={building} count={step.count} />}
                      {build && quantity && <ConstructionRequirement {...build} n={quantity} rows={allLedgers[build.island]} />}
                      {build && quantity && <BuildStaffing {...build} n={quantity} />}
                      {progress?.status && <small>{progress.status}</small>}
                      {progress?.timing && <small>{progress.timing}</small>}
                      {dependencyCount(q)}
                      {restoring && <small>Restores an existing supply of {root}</small>}
                    </div>
                    {!progress?.site && questBody(q, false)}
                    {expanded && here && q.note === BUILD_TASK_NOTE && (() => {
                      const step = why[here]?.[taskBuilding(q.t) || ""];
                      return step && <TaskCalculation island={here} step={step} review={reviewIsland} />;
                    })()}
                    <Disclosure className="text-sm">
                      <DisclosureTitle className="cursor-pointer font-medium">Task options</DisclosureTitle>
                      {progress?.site && !(progress.starting && progress.good==="Rum") && here && step?.tpm && <SupplyPickup label="Other sources" island={here} good={step.good} rate={step.tpm} onBuy={()=>toggleQuest(i,true)} />}
                    <div className="qacts flex flex-wrap items-center">
                  <Dropdown
                    className="qpark w-auto! flex-none px-2! py-1! text-[13px]! font-medium border-[var(--dim)]! *:data-[slot=select-value]:text-foreground!"
                    ariaLabel={`Park ${q.t}`}
                    title="Can't do it yet? Park it — it waits under the list until you bring it back. You can say what you're short of."
                    placeholder="Put on hold"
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
                  <span className="reorderTask">Order
                  <Button variant="ghost"
                    className="plx qmove"
                    title="Move up — do sooner"
                    aria-label={`Move ${q.t} up`}
                    disabled={firstWindows || k === 0 || k === pinned || (k > 0 && byIndex.get(visOpen[k - 1].i)?.firstWindows)}
                    onClick={() => swapQuests(i, visOpen[k - 1].i, visOpen.map(x => x.i))}
                  >
                    <Fa icon={faArrowUp} />
                  </Button>
                  <Button variant="ghost"
                    className="plx qmove"
                    title="Move down — do later"
                    aria-label={`Move ${q.t} down`}
                    disabled={firstWindows || k === visOpen.length - 1 || k === pinned - 1}
                    onClick={() => swapQuests(i, visOpen[k + 1].i, visOpen.map(x => x.i))}
                  >
                    <Fa icon={faArrowDown} />
                  </Button>
                  </span>
                  {/* Build 186: make it on another island — the task, and all
                      that feeds it, moves there. Not for a silo. */}
                  {(() => {
                    const b = taskBuilding(q.t);
                    const mine = !!here && !!b && !!q.note?.startsWith(BUILD_TASK_NOTE);
                    const others = islands.filter((n) => n !== here);
                    // A "ship in" task needs two answers and nothing else:
                    // which island it comes from, or that you buy it.
                    const ship = mine && !!b?.startsWith(SHIP_IN);
                    // Build 206: an open ship-in task ALWAYS has its two
                    // answers — also when nothing is short any more (the good
                    // is already marked bought in), where the row used to be
                    // left with no way to choose again.
                    const w = mine ? why[here!]?.[b!] ?? (ship ? { good: b!.slice(SHIP_IN.length) } : undefined) : undefined;
                    if (!w || !here || /^silo on /i.test(b || "")) return null;
                    if (ship && step?.tpm && GAME_CONTENT[game].slotTons) return null;
                    return (
                      <>
                        {others.length ? (
                          // Build 205: a boxed menu with its arrow — as faint
                          // text beside the Buy tick box it read as that
                          // box's label, and the box got pressed instead.
                          <Dropdown
                            className="qmakeon w-auto! flex-none px-2! py-1! text-[13px]! font-medium border-[var(--dim)]! *:data-[slot=select-value]:text-foreground!"
                            value=""
                            ariaLabel={ship ? `Import ${w.good} to ${here} from another island` : `Make ${w.good} for ${here} on another island`}
                            placeholder={ship ? "Import from…" : "Make on…"}
                            onChange={(v) => v && makeOn(w.good, v, here)}
                            options={others.map((o) => ({ value: o, label: o }))} />
                        ) : null}
                        {ship && (
                          <Button
                            variant="outline"
                            className="qbuy whitespace-nowrap"
                            aria-label={`Buy ${w.good} for ${here} from a trader`}
                            title="Completes this task and marks the good bought in. Reopen it to undo."
                            onClick={() => toggleQuest(i, true)}
                          >
                            <Fa icon={faCoins} /><span className="ml-1">Buy from trader</span>
                          </Button>
                        )}
                      </>
                    );
                  })()}
                    </div>
                  <div className="taskOptions">
                  <Button asChild variant="ghost" className="plx">
                    <a
                      href={wikiUrl(q.t, game)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Look up ${q.t}`}
                      title="Look up this task"
                    >
                      <Fa icon={faArrowUpRightFromSquare} /><span className="ml-1 text-[11px]">Wiki</span>
                    </a>
                  </Button>
                  <TaskDependency index={i} task={q} />
                  {islePick(i, q)}
                  {/* Timers belong on any task, not only parked ones (build
                      77): setting one parks the task, and it comes back to the
                      top when the clock runs out. */}
                  <Dropdown
                    className="tpick"
                    ariaLabel={`Set a timer on ${q.t}`}
                    title="Waiting on nothing but time — a ship crossing, a build finishing? Give it a rough length: the task parks itself and comes back to the top when the clock runs out."
                    placeholder="Timer"
                    value=""
                    onChange={(v) => setQuestTimer(i, Number(v))}
                    options={TIMER_MINS.map((m) => ({
                      value: String(m),
                      label: m === 60 ? "1 hour" : `${m} min`,
                    }))}
                  />
                  {reviewIsland && here && (
                    <Button variant="outline" onClick={() => reviewIsland(here)}>
                      View island
                    </Button>
                  )}
                  <div className="taskRemoval">
                  {/* Skip (build 163): an automatic task for something you
                      aren't making on this island — gone, and not asked again. */}
                  {(() => {
                    const sk = skipTarget(data, game, q, why);
                    return sk ? (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button variant="ghost" className="plx qskip" aria-label={`Stop suggesting ${sk.name} on ${sk.island}`}>
                            <Fa icon={faForwardStep} /><span className="ml-1">Stop suggesting {sk.name}…</span>
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="max-w-[90vw] text-sm">
                          <strong>Stop suggesting {sk.name} on {sk.island}?</strong>
                          <p>This stays off in this save until you restore it under Automatic recommendations.
                            {q.note === BUILD_TASK_NOTE && " The shortage still counts. Suggestions for its supply chain also stop."}</p>
                          <div className="flex flex-wrap gap-2">
                            <Button variant="outline" onClick={() => removeQuest(i)}>Remove just this task</Button>
                            <Button variant="ghost" className="confirmSkip" onClick={() => skipQuest(i)}>Turn off until restored</Button>
                          </div>
                        </PopoverContent>
                      </Popover>
                    ) : null;
                  })()}
                  <Button variant="ghost" className="plx" title="Remove this task once" aria-label={`Remove ${q.t}`} onClick={() => removeQuest(i)}>
                    <Fa icon={faXmark} /> Remove task
                  </Button>
                  </div>
                  </div>
                  </Disclosure>
                  </CollapsibleContent>
                </Item>
                </Collapsible>
                </React.Fragment>
                );
              })}
              </ItemGroup>
            ) : (
              <Empty className="empty">
                {kind !== "all" || needle ? (
                  <>No matching to-do items. <Button variant="outline" onClick={resetList}>Reset filters</Button></>
                ) : visWait.length
                  ? "All remaining tasks are on hold."
                  : effFilter
                    ? `No tasks left on ${effFilter}.`
                    : visDone.length
                      ? "No open tasks."
                      : hiddenN > 0
                        ? `Nothing to do — ${hiddenN} task${hiddenN > 1 ? "s" : ""} hidden while ${[...hiddenBy.keys()].join(", ")} ${hiddenBy.size > 1 ? "are" : "is"} paused.`
                        : "Add a task or enter houses on an island to see what it needs."}
                {kind === "all" && !needle && !visWait.length && <StaffingCheck filter={effFilter} review={reviewIsland} />}
              </Empty>
            )}
            {!!visOpen.length && <StaffingCheck compact filter={effFilter} />}
            {!!pendingSupply.length && <Disclosure className="waitblk">
              <DisclosureTitle className="cursor-pointer">Waiting for production ({pendingSupply.length})</DisclosureTitle>
              {pendingSupply.map(({i})=>{
                const w=waits.get(i)!;
                return <p key={i}>{w.good} for {w.island} · {w.reason}</p>;
              })}
            </Disclosure>}
            {visWait.length > 0 && (
              <div className="waitblk" id="waitingTasks">
                <Button variant="outline" aria-expanded={showWait} className="linkbtn" onClick={() => setShowWait((v) => !v)}>
                  {showWait ? "▾" : "▸"} {visWait.length} waiting
                </Button>
                {showWait &&
                  visWait.map(({ q, i }) => (
                    <div className="plitem questrow waiting" key={q.id ?? `${i}:${q.t}`}>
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
                      {blockersOf(q).filter((b) => textOf.has(b)).map((b) => (
                        <Chip
                          key={b}
                          className="schip wqchip"
                          title={`Waiting on “${textOf.get(b)}” — press to unlink. This task frees itself once every blocker is ticked off.`}
                          onClick={() => removeQuestBlocker(i, b)}
                        >
                          ⛓ {textOf.get(b)} ✕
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
                          placeholder="Timer"
                          value=""
                          onChange={(v) => setQuestTimer(i, Number(v))}
                          options={TIMER_MINS.map((m) => ({
                            value: String(m),
                            label: m === 60 ? "1 hour" : `${m} min`,
                          }))}
                        />
                      )}
                      <Button variant="ghost"
                        className="plx qwait"
                        aria-label={`Resume ${q.t}`} title="Unblocked — back to the top of the list"
                        onClick={() => setQuestWaiting(i, false)}
                      >
                        Resume
                      </Button>
                      <Button variant="ghost" className="plx" aria-label={`Remove ${q.t}`} title="Remove quest" onClick={() => removeQuest(i)}>
                        ✕
                      </Button>
                    </div>
                  ))}
              </div>
            )}
            {visDone.length > 0 && (
              <div className="doneblk" id="completedTasks">
                <Button variant="outline" aria-expanded={showDone} className="linkbtn" onClick={() => { setArmClear(false); setShowDone(v => !v); }}>
                  {showDone ? "▾" : "▸"} {visDone.length} completed
                </Button>
                {showDone && <>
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
                <p className="muted text-xs">Clear removes task history permanently. Your buildings and residents stay. Untick a task to reopen it. Reopening a purchase removes its trader mark.</p>
                </>}
                {showDone &&
                  visDone.map(({ q, i }) => (
                    <div className="plitem questrow done" key={q.id ?? `${i}:${q.t}`}>
                      <div className="qmain">
                        <Checkbox
                          checked={q.done}
                          title="Untick to reopen"
                          aria-label={`Reopen ${q.t}`}
                          onCheckedChange={(v) => toggleQuest(i, v === true)}
                        />
                        <span style={{ flex: 1 }}>{taskTitle(q.t)}</span>
                      </div>
                      <Button variant="ghost" className="plx" aria-label={`Remove ${q.t}`} title="Remove quest" onClick={() => removeQuest(i)}>
                        ✕
                      </Button>
                    </div>
                  ))}
              </div>
            )}
          </div>
          {!compactMaterials && !!materials.length && <section aria-label="Construction materials">
            <strong className="text-sm">Plan construction materials</strong>
            {askBuild(materials[0])}
            {materials.length > 1 && <Disclosure><DisclosureTitle>More materials ({materials.length - 1})</DisclosureTitle>
              {materials.slice(1).map(askBuild)}</Disclosure>}
          </section>}
          {!!optional.length && <Disclosure className="recommendations">
            <DisclosureTitle>Optional buildings ({optional.length})</DisclosureTitle>
            {optional.map(askBuild)}
          </Disclosure>}
          {(autoN > 0 || catchN > 0 || skipped.length > 0) && (
            <Disclosure className="recommendations" key={effFilter || ""} onToggle={e => {
              if (!e.currentTarget.open) setArmAuto(false);
            }}>
              <DisclosureTitle>Suggested tasks{catchN > 0 && ` · ${catchN} update${catchN === 1 ? "" : "s"} available`}{skipped.length > 0 && ` · ${skipped.length} off`}</DisclosureTitle>
              <p>Residents and inventory changes update supply tasks. Population milestones add unlocks and growth goals.</p>
              {skipped.length > 0 && (
                <div className="chips mutedSuggestions">
                  <strong>Suggestions turned off</strong>
                  {skipped.map(({ name, good }) => (
                    <Button key={JSON.stringify([name, good])} variant="outline"
                      onClick={() => restoreSuggestion(name, good)}>Restore {good} on {name}</Button>
                  ))}
                </div>
              )}
              {catchN > 0 && <>
                <strong>Suggested changes{effFilter && ` for ${effFilter}`}</strong>
                <ul>
                  {changes.add.map((x, i) => <li key={i}>Add · {x.t} {suggestedBadge(x.t)}</li>)}
                  {changes.retext.map((x, i) => <li key={`change-${i}`}>Update · {x.to} {suggestedBadge(x.to)}</li>)}
                </ul>
              </>}
              {autoN > 0 && <p>Clearing removes unfinished automatic tasks {effFilter ? `on ${effFilter}` : "across all islands"}, including waiting and hidden ones. Personal tasks stay.</p>}
              <div className="chips">
                {catchN > 0 && (
                  <Button
                    variant="outline"
                    className="linkbtn catchup"
                    title={`Add a task for every standing shortfall and every unlock ${effFilter || "your islands"} already passed`}
                    onClick={() => { resetList(); catchUp(effFilter); }}
                  >
                    <Fa icon={faRotate} className="mr-1.5" />Apply {catchN} update{catchN !== 1 && "s"}
                  </Button>
                )}
                {/* Build 171: "removing all of those generated tasks I don't want" —
                    every open task the app wrote, in two presses. Not lost for good:
                    ⟳ Catch up (above) offers back whatever is still owed. */}
                {autoN > 0 && (
                  <Button
                    variant="outline"
                    className={"linkbtn clearauto" + (armAuto ? " arm" : "")}
                    title={`Remove the ${autoN} task${autoN > 1 ? "s" : ""} the app added by itself${effFilter ? ` for ${effFilter}` : ""} — yours stay. Review suggested updates to restore those still needed.`}
                    onClick={() => {
                      if (!armAuto) return setArmAuto(true);
                      setArmAuto(false);
                      clearAutoQuests(effFilter ?? undefined);
                    }}
                  >
                    {armAuto ? `✕ Really remove ${autoN}?` : `Clear ${autoN} automatic tasks${effFilter ? ` on ${effFilter}` : ""}`}
                  </Button>
                )}
              </div>
            </Disclosure>
          )}
        </div>
      </Card>
      {/* 👥 Residents on the Tasks page (build 153): the number you read off
          the game is the thing that moves the queue — crossing an unlock
          writes its tasks, and the ledger's shortfalls follow — so it is
          editable here, beside the list it feeds, with the next unlock named.
          Same store call as the island card's editor; nothing new is stored. */}
      <ImportsCard review={reviewIsland} why={why} all={allLedgers} filter={effFilter || null} />
      </div>
      </>}
      {(screen===undefined || screen==="taskpop") && !scopedIsland && GROWTH_TIERS.length > 0 && islands.length > 0 && (
      <>
      {screen && <PageHeader title={resident || "Residents"} description="Updates supply and unlock tasks"/>}
      <ScreenPanel page={!!screen} id="taskpop" className="taskExtra p-0"
        summary={<>Residents <span>Updates supply and unlock tasks</span></>}>
        <div className="bd doc">
          {/* Build 155: pick which islands this card lists. Lit = listed. The
              choice rides the island's setup, so it syncs and survives renames. */}
          {residentPage && islands.length > 1 && <Dropdown ariaLabel="Residents by island" value={resident}
            onChange={name=>residentPage({view:"tasks",anchor:"taskpop",taskIsland:name || undefined})}
            options={[{value:"",label:"All residents"},...islands.map(name=>({value:name,label:name}))]} />}
          {!effFilter && !resident && islands.length > 1 && (
            <Disclosure open={!residentPage} className="my-2">
            <DisclosureTitle className="cursor-pointer">Islands shown in the list</DisclosureTitle>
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
            </div></Disclosure>
          )}
          {residentPage && !resident && islands.length>1 && islands.every(n=>data.islandSetups[n]?.hidePop) &&
            <p>All islands are hidden. Pick an island above to edit its residents.</p>}
          {((resident || effFilter)
            ? islands.filter((n) => n === (resident || effFilter))
            : islands.filter((n) => (residentPage && islands.length===1) || !data.islandSetups?.[n]?.hidePop)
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
            const open = residentPage && islands.length>1 ? resident===name : popRowOpen[name] ?? alone;
            const living = tiers.filter((t) => (pops[t.tid] || 0) > 0);
            const shortN = (allLedgers[name] || []).filter(
              (r) => r.res && !r.traded && r.net <= -0.005
            ).length;
            return (
              <div className={"taskpoprow border-t border-(color:--line)" + (open ? " pb-2" : " shut")} key={name}>
                <div className="flex items-center gap-3">
                  <strong className="text-[13px]"><IslandName name={name} review={reviewIsland} /></strong>
                  <Button
                    aria-label={`Toggle residents on ${name}`}
                    className="taskpoptog flex flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-left hover:bg-(--panel2)"
                    aria-expanded={open}
                    title={resident ? "All residents" : open ? `Fold ${name}` : `Open ${name} — residents, houses and its switches`}
                    onClick={() => residentPage && islands.length>1
                      ? residentPage({view:"tasks",anchor:"taskpop",taskIsland:open ? undefined : name})
                      : setPopRowOpen((o) => ({ ...o, [name]: !open }))}
                  >
                    <Fa icon={open ? faChevronDown : faChevronRight} className="w-3 text-[10px] text-(--dim)" />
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
                </div>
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
                <LookAhead key={JSON.stringify([game, saveId, name])} island={name} />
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
                  work={poolWorkforce(data, name, game)?.rows || localWorkforce(data, name, game)}
                  shared={poolWorkforce(data, name, game)?.members.filter((n) => n !== name)}
                  built={(data.islandChecks?.[name] || []).filter((c) => c.done && !c.off).map((c) => c.t)}

                  controls={
                    GAME_CONTENT[game].populationGoals ? (
                      <>
                        <IslandPause name={name} />
                        <GrowthControls name={name} tiers={GROWTH_TIERS} />
                      </>
                    ) : null
                  }
                />
                {/* Build 163: what you've skipped on it, one press to bring back. */}
                {GAME_CONTENT[game].populationGoals &&
                  restorable(name).length > 0 && (
                  <div className="chips taskpopskip mt-1.5 items-center">
                    <span className="muted text-[12px]">Suggestions off</span>
                    {restorable(name).map((x) => (
                      <Chip
                        key={x}
                        lit
                        title={`Ask for ${x} on ${name} again`}
                        onClick={() => restoreSuggestion(name, x)}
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
                ) : data.islandSetups[name]?.hold ? (
                  <p className="muted taskpopnext">Holding current housing · Supply and staffing checks remain active.</p>
                ) : next && nextLbl && (
                  <p className="muted taskpopnext text-[12px] mt-1.5 mb-3">
                    <strong>{next.names.join(", ")}</strong> · needs {fmt(next.at, 0)} {nextLbl}
                    {(pops[next.tier] || 0) > 0 &&
                      ` (${fmt(next.at - (pops[next.tier] || 0), 0)} to go)`}

                  </p>
                )}
                </>
                )}
              </div>
            );
          })}
        </div>
      </ScreenPanel></>
      )}
      {/* 🗒 Notes (asked for during M13): a plain notes-to-self list under the
          quests — "this run: don't over-build schnapps". The storage is the
          Playbook era's parking lot, which build 38 unlisted but storage and
          sync kept carrying, so old blobs surface their notes again here.
          Rides the save: a duplicated save keeps its notes, a fresh one
          starts clean. */}
      {(screen===undefined || screen==="taskNotes") && !scopedIsland && (
      <>
      {screen && <PageHeader title={"Notes"} description="Saved with this playthrough"/>}
      <ScreenPanel page={!!screen} id="taskNotes" className="taskExtra p-0"
        summary={<>Notes <span>Saved with this playthrough</span></>}>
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
      </ScreenPanel></>
      )}
    </>
  );
}
