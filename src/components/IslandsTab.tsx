"use client";
import { useActionDialog } from "./ui/ActionDialog";
import { Empty } from "./ui/empty";
import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/data";
import { CULTURE_EMOJI } from "@/lib/culture";
import { DATASETS, bandLabels } from "@/lib/dataset";
import { CalcState, DEFAULT_STATE } from "@/lib/engine";
import { GAME_CONTENT, gameKey, type Game } from "@/lib/games";
import { empirePop } from "@/lib/lifestyle";
import { localWorkforce, poolWorkforce } from "@/lib/workforce";
import { TasksTab } from "./TasksTab";
import type { Focus } from "./TaskFocus";
import {
  buildingOptionsFor,
  canBuildHere,
  powerKind,
  itemGood,
  irrigationCapable,
  siloCapable,
  userRate,
  type UserRecipe,
  lineOut,
} from "@/lib/ledger";
import { planCheck, planSeed } from "@/lib/plancheck";
import { SaveDrop } from "./SaveDrop";
import FertilityBlock from "./FertilityBlock";
import { SupplyPriorities } from "./SupplyPriorities";
import type { IslandVisit } from "@/lib/advisor";
import { SurplusPanel } from "./SurplusPanel";
import { IslandPurposePanel, PurposeFields, blankPurpose, purposeFrom, validPurpose } from "./IslandPurpose";
import { AirServices } from "./AirServices";
import { IslandSetupPanel } from "./IslandSetupPanel";
import { IslandAudit, auditAvailable } from "./IslandAudit";
import { BuildList } from "./BuildList";
import { rome,enabled,normalRun } from "@/lib/rome";
import { GrowthControls, ResidentExtras } from "./ResidentExtras";
import { LedgerTiles } from "./LedgerTiles";
import { GOOD_NAMES_BY_GAME } from "./FleetCard";
import { ProductivityEditor } from "./ProductivityEditor";
import ItemsBlock from "./ItemsBlock";
import { BuildingSpecialists } from "./BuildingSpecialists";
import PatronBlock from "./PatronBlock";
import { IslandPause } from "./IslandPause";
import { islandColour, islandSummary } from "./islandIdentity";
import { islandPaused } from "@/lib/islandSetup";
import { woodAshCoverage, islandSeeds, seedItem } from "@/lib/seeds";
import { FERT_SOCKET, missingFertilities, regionFertility, shortFertName } from "@/lib/fertility";
import { GoodIcon, hasGoodIcon } from "./GoodIcon";
import { Fa, faMinus, faPlus, faLandmark, faEllipsis, faXmark } from "@/lib/fa";
import { Dropdown } from "./ui/Dropdown";
import { Suggest } from "./ui/Suggest";
import { DEFAULT_POP_CFG, useAuth, useCompanion, type PopCfg } from "@/lib/store";
import { Chip } from "./ui/Chip";
import { Checkbox } from "./ui/checkbox";
import { Item, ItemGroup } from "./ui/item";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Disclosure, DisclosureTitle, SectionDisclosure, PageHeader, PageStack, PageTitle } from "./ui/PageLayout";
import { Button } from "./ui/button";
import { BuildingQuantity, validQuantity } from "./BuildingQuantity";
import { Input } from "./ui/input";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { Label } from "./ui/label";
import {
  growthTiers,
  iconGoodName,
  isShort,
  useCheckIn,
  useCultureByIsle,
  type GrowthTier,
} from "./trackerShared";
import type { Ledgers, RouteBoard, TradeIdea } from "./trackerShared";

// Which island blocks are folded up, per game. Presentation only — never
// synced. Without a saved preference, show a summary list for multiple islands.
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
const isleDomId = (name: string) => "isle-" + encodeURIComponent(name);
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
  housing,
}: {
  housing: React.ReactNode;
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
    return (
      <div className="ipop">
        <Button
          className="ipoptgl"
          aria-expanded={false}
          title={total ? `${tierLine} — open the island to change them` : `Add residents on ${island}`}
          onClick={onToggle}
        >
          {total ? `${fmt(total, 0)} residents` : "Add residents"}
        </Button>
      </div>
    );
  return (
    <div className="ipop">
      {!open && housing}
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
        {open ? "▾" : "▸"}{" "}
        {total > 0
          ? `${fmt(total, 0)} residents${open ? " · " + tierLine : " · Edit details"}`
          : "Resident details"}
      </Button>
      {open && housing}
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
                aria-label={`${t.lbl} on ${island}`}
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
          <Disclosure className="col-span-full text-sm">
          <DisclosureTitle>Supply priorities and consumption</DisclosureTitle>
          {DATASETS[game].needsModel === "thresholds" && (
            <SupplyPriorities game={game} island={island} pop={pop} cfg={cfg} setPopCfg={setPopCfg}
              empire={empire} region={region} quarters={quarters} />
          )}
          <span className="ipopcfg">
            <strong>All islands</strong>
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
              Consumption
              <Input
                type="number"
                min={50}
                max={game==="anno117"?175:150}
                step={5}
                value={cfg.cons}
                onChange={(e) =>
                  setPopCfg({ ...(game==="anno117"?{romePacks:cfg.romePacks??0}:{}), cons: Math.floor(Number(e.target.value)) || 100 })
                }
              />
              %
            </Label>
          </span>
          </Disclosure>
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

/** The 🏝 Islands tab: every island's inventory, residents and ledger. Kept
 *  mounted while another tab shows, like TasksTab. */
export function IslandsTab({
  detail, visitIsland, addFromMenu, createIsland, importSave,
  active,
  calcState,
  go,
  openCulture,
  working, choose, openUsage,
  focusIsland,
  onFocused,
  focus,
  openMaster,
  allLedgers,
  fullLedgers,
  taskRoutes,
  suggestions,
  routes,
}: {
  /** The planner routes islands individually. Standalone embeds retain their accordion. */
  detail?: string;
  visitIsland?: (name: string, panel?: IslandVisit["panel"]) => void;
  addFromMenu?: boolean;
  createIsland?: ()=>void;
  importSave?: ()=>void;
  active: boolean;
  calcState: CalcState;
  go?: (v: "tasks" | "islands" | "culture" | "ships") => void;
  openCulture?: (name: string) => void;
  working: string;
  choose: (name: string) => void;
  openUsage?: (name:string) => void;
  focusIsland?: IslandVisit | null;
  onFocused?: () => void;
  focus: Focus;
  openMaster: () => void;
  allLedgers: Ledgers;
  fullLedgers: Ledgers;
  taskRoutes: TradeIdea[];
  suggestions: TradeIdea[];
  routes: RouteBoard;
}) {
  const {
    data,
    game,
    saveId,
    addIsland,
    removeIsland,
    addIslandCheck,
    toggleIslandCheck,
    removeIslandCheck,
    bumpIslandCheck,
    recordBuilt,
    setProductivity,
    setIrrigated,
    setIslandSilo,
    setIslandElec,
    setIslandOff,
    seedIslandChecks,
    setIslandPlan,
    setIslandRegion,
    setIslandPop,
    setIslandSetup,
    setPopCfg,
    addIslandLink,
    saveUserRecipe,
    removeUserRecipe,
  } = useCompanion();
  const { starters: ISLAND_STARTERS, suggestions: ISLAND_SUGGESTIONS, services: ISLAND_SERVICES, regionNum: REGION_NUM, regionLabels: REGION_LABELS } = GAME_CONTENT[game];
  const { status } = useAuth();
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
        ...buildingOptionsFor(REGION_NUM[region], game).filter(label=>game!=="anno117" ||
          Object.values(rome.factories).some(f=>f.b===label.replace(/ \(.*\)$/,"") && (!region || f.r===REGION_NUM[region]) && enabled(data.popCfg?.romePacks??0,f.p))),
        ...[...ISLAND_SUGGESTIONS, ...ISLAND_SERVICES].filter(inRegion).filter(s=>game!=="anno117" || s.t!=="Hippodrome" || ((data.popCfg?.romePacks??0)&2)).map((s) => s.t),
      ]),
    ].sort();
  };
  const GROWTH_TIERS = growthTiers(game,data.popCfg?.romePacks);
  const GOOD_NAMES = GOOD_NAMES_BY_GAME[game];
  const islands = data.islands || [];
  const islandStyle = (name: string) => ({
    "--island-colour": islandColour(islands.indexOf(name)),
  } as React.CSSProperties);
  useLayoutEffect(() => setPopOpen({}), [game, saveId]);
  const {ask, dialog} = useActionDialog();
  const [importing, setImporting] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useLayoutEffect(()=>{
    if (addFromMenu && active) document.querySelector<HTMLInputElement>("#createIsland input")?.focus({preventScroll:true});
  },[addFromMenu,active]);
  const [purpose, setPurpose] = useState(blankPurpose);
  const [isleDraft, setIsleDraft] = useState("");
  const [isleRegion, setIsleRegion] = useState(ISLAND_STARTERS[0].key);
  // Switching game switches the region vocabulary — "ow" is meaningless in
  // Rome, so fall back to that game's first starter.
  useEffect(() => {
    setPurpose(blankPurpose);
    setIsleRegion(GAME_CONTENT[game].starters[0].key);
    setManaging(null);
    setImporting(false);
    setAdding(false);
  }, [game, saveId]);
  // New islands start blank — the region choice is only the 🌍 tag (typing
  // suggestions, chips, ledger pricing). The inventory is a production ledger,
  // not a settle-up checklist, so nothing is seeded.
  const addIslandTagged = () => {
    if (!isleDraft.trim() || !validPurpose(purpose)) return;
    const name = isleDraft.trim();
    const existing = islands.find(n => n.toLowerCase() === name.toLowerCase());
    (visitIsland ?? openIsle)(existing || name);
    addIsland(isleDraft, undefined, isleRegion === "none" ? undefined : isleRegion, game === "anno1800" ? purposeFrom(purpose) : undefined, game === "anno1800" ? purpose.roles : undefined);
    setPurpose(blankPurpose);
    setIsleDraft("");
    setAdding(false);
  };
  const [quantities, setQuantities] = useState<Record<string, string>>({});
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
  const { checkInQueued, addCheckIn } = useCheckIn();
  // M9 — suggested trade flows: pair one island's leftover with another's
  // shortfall, on the POST-trade ledgers, so accepted links and ship routes
  // are already subtracted and a spent surplus isn't offered twice. With the
  // working island selected, only its arrivals/departures show.
  const tradeIsland = visitIsland ? detail : working;
  const tradeIdeas = suggestions.filter(
    (s) => !tradeIsland || s.from === tradeIsland || s.to === tradeIsland
  );
  // How many islands are missing something. The per-island block works this out
  // again for its own header; doing it here too keeps the tally at the top of
  // the card honest when every island is folded away.
  const islesShort = islands.filter(n => (allLedgers[n] || []).some(isShort)).length;
  const singleShort = islands.length === 1 ? (allLedgers[islands[0]] || []).filter(isShort).length : 0;
  // 🌱 (build 122) — per region, the fertilities and deposits no island you
  // hold there has. Cape Trelawney folds into the Old World (same list, and
  // the two trade freely). Silent for a region until something is ticked.
  const fertGaps = useMemo(
    () =>
      missingFertilities(
        game,
        islands,
        (n) => (data.islandRegions || {})[n] || "",
        (n) => [...(data.islandItems?.[n]?.[FERT_SOCKET] || []),
          ...(game === "anno1800" ? [...islandSeeds(data,n).values()].map(seed => seed.crop) : [])]
      ),
    [game, islands, data.islandRegions, data.islandItems, data.islandChecks]
  );
  // Landmark quick-add chips, collapsed per island until asked for.
  // Which islands' 👥 resident editors are unfolded. Session-local, like the
  // chips row — the counts themselves live in CompanionData and sync.
  const [popOpen, setPopOpen] = useState<Record<string, boolean>>({});
  // Folded-up islands (build 72). A settled island's block runs to a screenful
  // once it has an inventory, a ledger and a plan check, and you are usually
  // only looking at one of them. Which are folded is remembered per game, and
  // read after mount rather than during render — localStorage isn't there when
  // this component is prerendered on the server.
  const [savedFolds, setIsleShut] = useState<Record<string, boolean> | null>(null);
  const defaultFolds = useMemo(() => islands.length > 1
    ? Object.fromEntries(islands.map(n => [n, true])) : {}, [islands]);
  const isleShut = savedFolds ?? defaultFolds;
  const allFolded = islands.every(n => isleShut[n]);
  useLayoutEffect(() => {
    let shut: Record<string, boolean> | null = null;
    try {
      const raw = JSON.parse(localStorage.getItem(ISLE_SHUT_KEY(game)) || "null");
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
      const next = { ...(cur ?? defaultFolds) };
      if (next[name]) delete next[name];
      else next[name] = true;
      return writeShut(next);
    });
  // Unfold an island and go to it — what the collections roll-up does when you
  // tap an island. Unfolding alone isn't enough: with several islands the one
  // you asked for can open below the fold and look like nothing happened.
  const [jumpIsland, setJumpIsland] = useState<IslandVisit | null>(null);
  useLayoutEffect(() => {
    if (!active || !jumpIsland) return;
    const { name, panel } = jumpIsland;
    if (islands.includes(name) && working !== name) {
      choose(name);
      return;
    }
    const card = document.getElementById(isleDomId(name));
    const panels:Record<NonNullable<IslandVisit["panel"]>,string>={
      stock:"details.stockPanel", ledger:".productionLedger", resources:"details.fertblk",
      purpose:"details.islandPurpose", inventory:".isletuck", residents:".islandHousing",
    };
    const target = panel && card?.querySelector<HTMLElement>(panels[panel]);
    if (target && "open" in target) target.open = true;
    const destination = target || card?.querySelector<HTMLElement>(".islehd h2") || card;
    if (destination) {
      if (destination.tabIndex<0) destination.tabIndex=-1;
      destination.focus({preventScroll:true});
      if (target || !visitIsland) destination.scrollIntoView({block:"start"});
    }
    setJumpIsland(null);
  }, [active, jumpIsland, working]);
  const openIsle = (name: string, panel?: IslandVisit["panel"]) => {
    if (!visitIsland) setIsleShut((cur) => {
      const next = { ...(cur ?? defaultFolds) };
      if (!next[name]) return next;
      delete next[name];
      return writeShut(next);
    });
    setManaging(null);
    setAdding(false);
    setPopOpen({});
    setJumpIsland({ name, panel });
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
  const focusPanel = (name: string, panel?: IslandVisit["panel"]) => {
    openIsle(name, panel);
    if (panel==="residents") setPopOpen({[name]:true});
    if ((!panel || panel==="inventory") && isleTuck[name]) toggleTuck(name);
    if (ledgShut[name]) toggleLedg(name);
  };
  useLayoutEffect(() => {
    if (!active || !focusIsland) return;
    focusPanel(focusIsland.name, focusIsland.panel);
    onFocused?.();
  }, [active, focusIsland]);
  // What each island's zoo / museum / botanical garden holds (build 91). The
  // panel itself is inside the island fold and then inside the building fold,
  // so the answer to "what's on what island" needed to live outside both.
  const cultureByIsle = useCultureByIsle();
  if (!active) return null;
  const reviewIsland = visitIsland ?? focusPanel;
  const visible = detail ? [detail]
    : visitIsland || !working ? islands
    : [working, ...islands.filter(n => n !== working)];

  return (
    <PageStack className="islandManager">
      {dialog}
      {addFromMenu && <PageHeader title="Add an island" actions={<Button variant="outline" onClick={()=>go?.("islands")}>Cancel</Button>}/>}
      {!detail && !addFromMenu && <PageHeader title={visitIsland ? "All islands" : "Islands"}
        description={islands.length > 0 && (
              <span>
                {islands.length === 1
                  ? (singleShort ? `${singleShort} shortage${singleShort === 1 ? "" : "s"}` : "No shortages")
                  : `${islands.length} islands · ${islesShort} with shortages`}
              </span>
        )}
        actions={<>
            {go && (visitIsland || !working || isleShut[working]) && <Button variant="outline" onClick={openMaster}>All tasks</Button>}
            {/* Build 171: every island down to its summary line, or back. */}
            {!visitIsland && islands.length > 1 && (
              <Button variant="ghost"
                className="linkbtn foldall"
                title={allFolded ? "Open every island" : "Fold every island down to its summary"}
                onClick={() =>
                  setIsleShut(writeShut(
                    allFolded ? {} : Object.fromEntries(islands.map((n) => [n, true]))
                  ))
                }
              >
                {allFolded ? "Expand all" : "Collapse all"}
              </Button>
            )}
            {game === "anno1800" && (
              <Button variant="outline" aria-expanded={importing} aria-controls="islandImport"
                onClick={importSave ?? (() => setImporting(!importing))}>Import save</Button>
            )}
            {islands.length > 0 && (
              <Button variant="primary" aria-expanded={adding} aria-controls="createIsland" onClick={createIsland ?? (() => setAdding(!adding))}>
                {adding ? "Cancel" : "+ Add island"}
              </Button>
            )}
        </>}/>}
      <div className="doc">
          {detail ? (
            <nav aria-label="Island navigation" className="flex items-center gap-3 flex-wrap mb-2">
              <Button variant="ghost" onClick={() => go?.("islands")}>← All islands</Button>
              {islands.length > 1 && <Dropdown ariaLabel="Switch island" value="" placeholder="Switch island"
                options={islands.filter(n=>n!==detail).map(n=>({value:n,label:n}))}
                onChange={name=>reviewIsland(name)} />}
            </nav>
          ) : <>
          {game === "anno1800" && <div id="islandImport" hidden={!importing}><SaveDrop key={saveId} /></div>}
          <div id="createIsland" hidden={!!islands.length && !adding && !addFromMenu}>
          <div className="plrow islandCreate">
            {ISLAND_STARTERS.length > 1 && <div className="qisle flex flex-wrap items-center gap-1" role="group" aria-label="Region of the new island">
              {ISLAND_STARTERS.map(({ key, label }) => <Chip key={key} on={isleRegion === key}
                onClick={() => { if (key !== isleRegion) { setIsleRegion(key); setPurpose(blankPurpose); } }}>{label}</Chip>)}
            </div>}
            <Input
              aria-label="New island name"
              placeholder="Island name"
              value={isleDraft}
              onChange={(e) => setIsleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  addIslandTagged();
                }
              }}
            />
            {game === "anno1800" && REGION_NUM[isleRegion] > 0 && <Disclosure className="createPurpose">
              <DisclosureTitle>Island purpose (optional){purpose.roles.length > 0 && " · " + purpose.roles.length + " selected"}</DisclosureTitle>
              <PurposeFields region={isleRegion} draft={purpose} change={setPurpose} />
            </Disclosure>}
            <Button variant="primary" className="linkbtn" disabled={!isleDraft.trim() || !validPurpose(purpose)} onClick={addIslandTagged}>
              Create island
            </Button>
          </div>
          </div>
          </>}
          {!visitIsland && islands.length > 1 && <nav aria-label="Choose an island" className="islandStrip">
            {islands.map(name => {
              const n = (allLedgers[name] || []).filter(isShort).length;
              return <Chip key={name} style={islandStyle(name)} on={working === name && !isleShut[name]} onClick={() => reviewIsland(name)}>
                {name}{islandPaused(data.islandSetups[name]) ? " · Paused" : n > 0 && <span> · {n} short</span>}
              </Chip>;
            })}
          </nav>}
          {addFromMenu ? null : islands.length ? (
            <ItemGroup aria-label={detail || "Your islands"}>
            {visible.map(name => {
              const items = (data.islandChecks || {})[name] || [];
              const ash = game === "anno1800" ? woodAshCoverage(items, data.islandItems?.[name]?.tu) : undefined;
              const builtCount = items.reduce((sum,c)=>sum+(c.done ? c.n || 1 : 0),0);
              const plannedCount = items.reduce((sum,c)=>sum+(c.done ? 0 : c.n || 1),0);
              const inventorySummary = items.length ? `${builtCount} built${plannedCount ? " · "+plannedCount+" planned" : ""}` : "No buildings recorded";
              const region = (data.islandRegions || {})[name] || "";
              const chipRegion = REGION_ALIAS[region] || region;
              const chips = ISLAND_SUGGESTIONS.filter(
                (s) =>
                  (game!=="anno117" || s.t!=="Hippodrome" || ((data.popCfg?.romePacks??0)&2)) &&
                  (!s.regions || !chipRegion || s.regions.includes(chipRegion)) &&
                  !items.some((c) => c.t.toLowerCase() === s.t.toLowerCase())
              ).map((s) => s.t);
              const ledger = allLedgers[name] || [];
              const canBuild = (t: string) => canBuildHere(t, REGION_NUM[region], game);
              const inventoryLine = (t: string) =>
                items.find(c => c.t.trim().toLowerCase() === t.toLowerCase());
              const plan = (data.islandPlans || {})[name];
              const shut = visitIsland ? !detail : !!isleShut[name];
              const quantity = quantities[name] ?? "1";
              const changeQuantity = (value: string) => setQuantities(s => ({ ...s, [name]: value }));
              const addBuilding = () => {
                if (!itemDrafts[name]?.trim() || !validQuantity(quantity)) return;
                addIslandCheck(name, itemDrafts[name], Number(quantity));
                setItemDrafts(s => ({ ...s, [name]: "" }));
                changeQuantity("1");
              };
              const tuck = !!isleTuck[name];
              const lshut = !!ledgShut[name];
              // Folding the island leaves the independent ledger preference intact.
              const lfold = lshut || shut;
              const shortages = ledger.filter(isShort);
              const shortN = shortages.length;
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
              const current = !shut && name === (detail || working);
              const showPop = !!popOpen[name];
              const pool = !shut && showPop ? poolWorkforce(data, name, game) : undefined;
              const popTiers = REGION_NUM[region]
                ? GROWTH_TIERS.filter((t) => t.region === REGION_NUM[region])
                : GROWTH_TIERS;
              return (
                <Item
                  className={"isleblk" + (shut ? " shut" : "")}
                  key={name}
                  id={isleDomId(name)}
                  style={islandStyle(name)}
                >
                  <div className="islehd">
                    {detail ? <PageTitle>{name}</PageTitle> : <h4>
                      <Button
                        className="isletog"
                        aria-expanded={visitIsland ? undefined : !shut}
                        title={shut ? `Open ${name}` : `Fold ${name} away`}
                        onClick={() => {
                          if (visitIsland) visitIsland(name);
                          else if (shut) openIsle(name);
                          else toggleIsle(name);
                        }}
                      >
                        {visitIsland ? name : (shut ? "▸ " : "▾ ") + name}
                      </Button>
                    </h4>}
                    <span className="islandRegion">{REGION_LABELS[region] || "Region unset"}</span>
                    {!shut && game === "anno1800" && <span className="islandSummary">
                      {islandSummary(data.islandSetups[name])}
                    </span>}
                    {shut && <span className="islandCount">{items.length
                      ? <span className="muted">{inventorySummary}</span>
                      : "No entries"}</span>}
                    <Collapsible className="manageIsland" open={managing === name}
                      onOpenChange={open => setManaging(open ? name : null)}>
                      <div className="islandTools ml-auto flex items-center gap-1">
                        <IslandPause name={name} />
                        <CollapsibleTrigger asChild>
                          <Button className="islandMore" variant="ghost" title="Manage island"
                            aria-label={`Manage ${name}`}>
                            <Fa icon={managing === name ? faXmark : faEllipsis} />
                          </Button>
                        </CollapsibleTrigger>
                      </div>
                      <CollapsibleContent className="managementControls">
                        {shut && fertHave > 0 && fertList && (
                          <span
                            className="isleculture"
                            title={`${fertHave} of the ${
                              fertList.fert.length + fertList.deposits.length
                            } fertilities and deposits this region can have`}
                          >
                            Resources {fertHave}/{fertList.fert.length + fertList.deposits.length}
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
                        {auditAvailable[game] && (
                          <IslandAudit key={JSON.stringify([game, saveId, name])} island={name}
                            region={REGION_LABELS[region]} options={itemSuggestions(region)} />
                        )}
                          <Dropdown
                            className="planlink"
                            ariaLabel={`Region of ${name}`}
                            title="Which world this island is in — building suggestions only offer that world's buildings. Amend any time; you can still type any name."
                            value={region}
                            onChange={(v) => setIslandRegion(name, v || null)}
                            options={[
                              { value: "", label: "🌍 region…" },
                              ...Object.entries(REGION_LABELS).filter(([k])=>game!=="anno117"||k!=="eg"||((data.popCfg?.romePacks??0)&4)).map(([k, l]) => ({
                                value: k,
                                label: l as string,
                              })),
                            ]}
                          />
                          {plan ? (
                            <Chip
                              lit className="schip"
                              title={`Linked plan “${plan.name}” — built vs planned below. Press to unlink.`}
                              onClick={() => ask({title:`Unlink plan “${plan.name}” from ${name}?`, action:"Unlink", submit:()=>setIslandPlan(name, null)})}
                            >
                              🎯 {plan.name}
                            </Chip>
                          ) : (
                            <Dropdown
                              className="planlink"
                              ariaLabel={`Link a calculator plan to ${name}`}
                              placeholder="Attach plan copy…"
                              title="Link a calculator plan — the island block then shows built vs planned"
                              value=""
                              onChange={(v) => {
                                if (v === "__cur") {
                                  ask({title:"Save calculator snapshot",field:"Snapshot name",initial:"Calc snapshot",
                                    action:"Link plan",submit:title=>setIslandPlan(name,{name:title,st:calcState})});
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
                          <Button variant="ghost"
                            className={"qeye" + (checkInQueued(name) ? " on" : "")}
                            title={
                              checkInQueued(name)
                                ? `${name} is already on the quest list to check back in`
                                : `Leaving ${name}? Add a task to come back and look it over`
                            }
                            disabled={checkInQueued(name)}
                            onClick={() => addCheckIn(name)}
                          >
                            Check back later
                          </Button>
                          <Button variant="ghost"
                            className="text-xs underline"
                            title="Remove island and its checklist"
                            onClick={() => ask({title:`Remove ${name} and its checklist?`, action:"Remove", submit:()=>removeIsland(name)})}
                          >
                            Remove island
                          </Button>
                      </CollapsibleContent>
                    </Collapsible>
                  </div>
                  {!shut && <FertilityBlock island={name} game={game} region={region} />}
                  {/* 👥 residents stay OUTSIDE the fold like the ledger they
                      feed (M8) — a folded island still says who lives there. */}
                  {!shut && !current && <Button variant="outline" onClick={() => reviewIsland(name)}>View island</Button>}
                  <ResidentsBlock
                    island={name}
                    tiers={popTiers}
                    pop={pops}
                    cfg={data.popCfg || DEFAULT_POP_CFG}
                    game={game}
                    housing={(current || showPop) && DATASETS[game].hasCalc && (
                      <div className="islandHousing" data-compact={!showPop} role="group" aria-label={`House counts on ${name}`}>
                        <ResidentExtras key={JSON.stringify([game, saveId, name, region])} housingOnly compact={!showPop} game={game} island={name} tiers={popTiers} pop={pops}
                          houses={data.islandSetups?.[name]?.houses || {}}
                          setHouses={houses => setIslandSetup(name, { houses })}
                          quarters={data.islandSetups?.[name]?.quarters || {}}
                          setQuarters={quarters => setIslandSetup(name, { quarters })}
                          cfg={data.popCfg || DEFAULT_POP_CFG} setPopCfg={setPopCfg} rows={ledger}
                          work={showPop ? pool?.rows || localWorkforce(data, name, game) : undefined}
                          shared={pool?.members.filter(n => n !== name)}
                          built={items.filter(c => c.done && !c.off).map(c => c.t)} />
                      </div>
                    )}
                    brief={shut}
                    open={!shut && showPop}
                    onToggle={() => {
                      // Folded, the headcount opens the island on its editor.
                      if (shut && visitIsland) visitIsland(name,"residents");
                      else if (shut) {
                        openIsle(name);
                        setPopOpen({ [name]: true });
                      } else setPopOpen((s) => ({ ...s, [name]: !showPop }));
                    }}
                    setIslandPop={setIslandPop}
                    setPopCfg={setPopCfg}
                    empire={empirePop(data.islandPop)}
                    region={REGION_NUM[(data.islandRegions || {})[name] || ""] || 0}
                    quarters={data.islandSetups?.[name]?.quarters}
                  />
                  {current && showPop && <div className="flex flex-wrap items-center gap-2 text-sm mt-2">
                    {GAME_CONTENT[game].populationGoals && <GrowthControls name={name} tiers={GROWTH_TIERS} />}
                  </div>}
                  {game === "anno1800" && REGION_NUM[region] > 0 && !shut &&
                    <IslandPurposePanel key={JSON.stringify([saveId, name, region])} island={name} region={region} />}
                  {game === "anno1800" && current && <SurplusPanel key={JSON.stringify([saveId,name])} island={name} ledgers={allLedgers} />}
                  {!shut && (
                    <div className="islandLinks">
                      <Button variant="ghost" onClick={e => {
                        const target = e.currentTarget.closest(".isleblk")?.querySelector(".isletuck");
                        if (tuck) toggleTuck(name);
                        requestAnimationFrame(() => target?.scrollIntoView({ block: "start" }));
                      }}>Building inventory ↓</Button>
                      {openUsage && <Button variant="ghost" onClick={()=>openUsage(name)}>Usage</Button>}
                      {fertList && <Button variant="ghost" aria-label={`Edit fertilities on ${name}`}
                        onClick={e => {
                          const panel = e.currentTarget.closest(".isleblk")?.querySelector<HTMLDetailsElement>("details.fertblk");
                          if (panel) {
                            panel.open = true;
                            panel.scrollIntoView({ block: "start" });
                          }
                        }}>Fertilities ↑</Button>}
                      {!!ledger.length && <Button variant="ghost" onClick={e => {
                        const block = e.currentTarget.closest(".isleblk");
                        if (lshut) toggleLedg(name);
                        requestAnimationFrame(() => block?.querySelector(".iledghead")?.scrollIntoView({ block: "start" }));
                      }}>Production ↓</Button>}
                    </div>
                  )}
                  {!shut && (
                    <>
                  <SectionDisclosure className="isletuck" title="Building inventory"
                    summary={inventorySummary}
                    open={!tuck} onToggle={e => {
                      if (e.currentTarget.open === tuck) toggleTuck(name);
                    }}>
                  {!tuck && <div className="flex flex-wrap items-center gap-3">
                  <div className="plrow m-0! min-w-0 flex-1 basis-96 flex-wrap items-center">
                    <Suggest
                      aria-label={`Building or good on ${name}`}
                      // The good rides as the hint, so the list also matches
                      // what a building MAKES — typing "Sausages" offers the
                      // Slaughterhouse. Picking still inserts the building,
                      // which is what parses.
                      options={itemSuggestions(region).map((b) => {
                        const g = iconGoodName(b, game);
                        return g && g !== b ? { value: b, hint: g } : b;
                      })}
                      className="flex-1 basis-48" placeholder="Add building or search by good…"
                      value={itemDrafts[name] || ""}
                      onChange={(e) => setItemDrafts((s) => ({ ...s, [name]: e.target.value }))}
                      onKeyDown={e => { if (e.key === "Enter") addBuilding(); }}
                    />
                    <BuildingQuantity island={name} value={quantity} change={changeQuantity} submit={addBuilding} />
                    <Button variant="outline" disabled={!itemDrafts[name]?.trim() || !validQuantity(quantity)}
                      onClick={addBuilding}>Add</Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {chips.length > 0 && <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="gap-2"><Fa icon={faLandmark}/> Landmarks &amp; facilities</Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="grid max-h-[60dvh] max-w-[90vw] gap-1 overflow-y-auto">
                        <strong className="px-2 text-sm">Record a building on {name}</strong>
                        {chips.map(s => <Button key={s} variant="ghost" className="gap-2 text-left"
                          onClick={() => addIslandCheck(name,s)}><Fa icon={faPlus}/> {s}</Button>)}
                      </PopoverContent>
                    </Popover>}
                    {items.length > 1 && <Button variant="outline" className="linkbtn aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                      aria-pressed={sortAZ} aria-label="Sort building inventory A to Z"
                      title={sortAZ ? "Restore entry order" : "Sort buildings by name"} onClick={toggleSort}>A→Z</Button>}
                  </div>
                  </div>}
                  {/* Building tiles (build 173): a whole row per building was a
                      lot. Each is now a small rectangle — picture and count —
                      and pressing one opens a popover with everything the row
                      used to carry. One open at a time (editItem). */}
                  {!tuck && items.length > 0 && (
                  <div className="invtiles grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {(sortAZ
                    ? items
                        .map((c, i) => ({ c, i }))
                        .sort((a, b) => a.c.t.localeCompare(b.c.t))
                    : items.map((c, i) => ({ c, i }))
                  ).map(({ c, i }) => {
                    const open = editItem?.isle === name && editItem.i === i;
                    const nb = c.n || 1;
                    const sc = Math.min(c.s || 0, nb);
                    const pasture = irrigationCapable(c.t, game);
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
                    // Build 210: a typed total shows as the t/min the line makes.
                    const typedOut = bonus && !bonus.specialist ? Number(lineOut(c, game).toFixed(2)) : 0;
                    if (bonus) mods.push((bonus.specialist
                      ? `${bonus.specialist} ${bonus.percent >= 100 ? "+" : ""}${bonus.percent - 100}%`
                      : `${typedOut} t/min typed (${Number(bonus.percent.toFixed(1))}% total)`) + ` · ${bonus.covered}/${nb}`);
                    const ashCount = ash?.get(c);
                    if (ashCount) mods.push(`Wood Ash +30% · ${ashCount}/${nb}`);
                    if (pasture && c.irrigated) mods.push(nb === 1 ? "Irrigated" : `Irrigated ${c.irrigated}/${nb}`);
                    if (silos && sc > 0) mods.push(nb === 1 ? "silo" : `silos ${sc}/${nb}`);
                    if (powered && ec > 0) mods.push(nb === 1 ? sym : `${sym} ${ec}/${nb}`);
                    const pic = iconGoodName(c.t, game);
                    const state = !c.done ? "not built yet" : c.off ? "switched off" : "";
                    const tileLabel =
                      c.t + (nb > 1 ? ` ×${nb}` : "") +
                      (mods.length ? ` — ${mods.join(" · ")}` : "") +
                      (state ? ` — ${state}` : "");
                    const under = [!c.done ? "Planned" : c.off ? "Paused" : "", ...mods.map((m) => m.replace(/^.* \+/, "+").replace(/ typed \(.*$/, " ✎").replace(/ · .*$/, ""))]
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
                        <span className="flex min-w-0 items-center gap-2 border-b border-(color:--line) py-1">
                        <PopoverTrigger asChild>
                          <Button variant="ghost"
                            className={"invtile min-w-0 flex-1 gap-2 py-2 text-left text-foreground " +
                              (!c.done ? "todo" : c.off ? "off" : "")}
                            aria-label={tileLabel}
                            title={tileLabel + " · press to change"}
                          >
                            <span className="grid size-6 shrink-0 place-items-center text-muted-foreground">
                              {hasGoodIcon(pic,game) ? <GoodIcon name={pic} game={game} size={24}/> : <Fa icon={faLandmark}/>}
                            </span>
                            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                              {c.t}
                              {under && <span className="block text-xs text-muted-foreground">{under}</span>}
                            </span>
                            <b className="tabular-nums">×{nb}</b>
                          </Button>
                        </PopoverTrigger>
                          <Button variant="step" className="invadd size-8"
                            title={c.done ? `Add another ${c.t}` : `${c.t} is built — tick it off`}
                            aria-label={c.done ? `Add another ${c.t}` : `Mark ${c.t} built`}
                            onClick={() =>
                              c.done ? bumpIslandCheck(name, i, 1) : toggleIslandCheck(name, i, true)
                            }
                          >
                            {c.done ? <Fa icon={faPlus} /> : "✓"}
                          </Button>
                        </span>
                        {/* No focus hand-back on close: Radix returns focus to
                            the tile on a timer, and when the close came from
                            pressing ANOTHER tile that late focus move reads as
                            "focus left the new popover" and shuts it. */}
                        <PopoverContent align="start" className="invpop w-[min(92vw,30rem)] max-h-[min(80dvh,var(--radix-popover-content-available-height))] overflow-y-auto"
                          onCloseAutoFocus={(e) => e.preventDefault()}>
                      <div className="questrow invopen grid min-w-0 gap-3 text-sm">
                        <div className="flex items-center gap-2">
                          <GoodIcon name={pic} game={game} />
                          <strong className="min-w-0 flex-1 text-base [overflow-wrap:anywhere]">{c.t}</strong>
                            <Button variant="outline"
                              className="linkbtn shipdone"
                              title="Done — close"
                              onClick={() => setEditItem(null)}
                            >
                              ✓ Done
                            </Button>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <Label className="flex items-center gap-2">
                            <Checkbox checked={c.done} onCheckedChange={v=>toggleIslandCheck(name,i,v===true)} />
                            Built
                          </Label>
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
                            {c.off ? "Resume" : "Pause"}
                          </Button>
                        )}
                          <div className="ml-auto flex items-center gap-2">
                            <Button variant="step"
                              className="plx qmove size-8! text-[14px]"
                              title="One fewer"
                              aria-label="One fewer"
                              disabled={(c.n || 1) <= 1}
                              onClick={() => bumpIslandCheck(name, i, -1)}
                            >
                              <Fa icon={faMinus} />
                            </Button>
                            <b className="tabular-nums">{nb}</b>
                            <Button variant="step"
                              className="plx qmove size-8! text-[14px]"
                              title="One more"
                              aria-label="One more"
                              onClick={() => bumpIslandCheck(name, i, 1)}
                            >
                              <Fa icon={faPlus} />
                            </Button>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 empty:hidden">
                        {/* A typed total is shown by the box below, not repeated here. */}
                        {mods.some((m) => !/ typed \(/.test(m)) && (
                          <span className="invmods">{mods.filter((m) => !/ typed \(/.test(m)).join(" · ")}</span>
                        )}
                        {open && pasture && <>
                          <ModChip n={nb} count={c.irrigated ?? 0} unit="irrigated farm"
                            one="Irrigated" many="Irrigated"
                            title="Irrigated pasture adds 100% of base output per farm. No extra feed required."
                            onSet={v => setIrrigated(name,i,v)} />
                          {c.irrigated && bonus && !bonus.specialist ?
                            <small>Typed totals already include irrigation. Reset productivity to use automatic output.</small> : null}
                        </>}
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
                        </div>
                        {open && itemGood(c.t, game) && (
                          <ProductivityEditor ashCount={ashCount} packs={data.popCfg?.romePacks} line={c} game={game} region={chipRegion}
                            placed={data.islandItems?.[name] || {}}
                            onChange={mod => setProductivity(name, i, mod)} />
                        )}
                        {open && c.done && itemGood(c.t, game) && (
                          <BuildingSpecialists island={name} building={c.t} game={game}
                            region={chipRegion} goods={GOOD_NAMES}
                            onFit={(item, fx) => {
                              if (game==="anno117") {
                                const r=normalRun(item,c.t,REGION_NUM[region],data.popCfg?.romePacks??0);
                                if (r && !c.productivity) setProductivity(name,i,{specialist:item,covered:c.n||1,percent:100*r[3]*rome.factories[r[2]].s/60});
                                return;
                              }
                              if (game === "anno1800" && seedItem(item)) return;
                              const m = fx.match(/productivity:?\s*\+(\d+)\s*%|\+(\d+)\s*%\s*productivity/i);
                              if (m && !c.productivity)
                                setProductivity(name, i, { specialist: item, covered: c.n || 1, percent: 100 + Number(m[1] || m[2]) });
                            }} />
                        )}
                        <div className="border-t border-(color:--line) pt-2">
                            <Button variant="ghost"
                              className="text-destructive"
                              title="Remove item"
                              onClick={() => {
                                removeIslandCheck(name, i);
                                setEditItem(null);
                              }}
                            >
                              Remove building
                            </Button>
                        </div>
                      </div>
                        </PopoverContent>
                      </Popover>
                    );
                  })}
                  </div>
                  )}
                  </SectionDisclosure>
                    </>
                  )}
                  {/* The ledger stays OUTSIDE the fold — a collapsed island is
                      exactly its header plus this production list (build 99). */}
                  {ledger.length > 0 && (
                    <div
                      className={"iledger productionLedger" + (lfold ? " shut" : "")}
                      title="Tonnes per minute after production, local use and trade. Paused buildings are excluded."
                    >
                      {!lfold && (
                        <Disclosure className="productionFold" key={JSON.stringify([game, saveId, name])}>
                          <DisclosureTitle>Production chains and imports{shortN > 0 ? " · "+shortN+" short" : ""}</DisclosureTitle>
                          <BuildList island={name} game={game} region={REGION_NUM[region] || 0} rows={fullLedgers[name] || ledger} all={allLedgers} />
                        </Disclosure>
                      )}
                      <div className="iledgrow iledghead">
                        <span>
                          <Button
                            className="iledgtog"
                            aria-expanded={!lfold}
                            title={lfold ? "Show production" : "Hide production details"}
                            onClick={() => (shut ? visitIsland ? visitIsland(name,"ledger") : toggleIsle(name) : toggleLedg(name))}
                          >
                            {lfold ? "▸" : "▾"} Production
                            {lfold
                              ? ` · ${ledger.length} row${ledger.length === 1 ? "" : "s"}`
                              : " · t/min"}
                          </Button>
                          {!lfold && <span className="balanceStatus">{shortN ? `${shortN} ${shortN === 1 ? "good" : "goods"} short` : "No shortages"}</span>}
                          {shut && !shortN && <span className="balanceStatus">No shortages</span>}
                          {lfold && shortN > 0 && (
                            <span
                              className="isleshort"
                              title={shortages.map(r => r.name).join(", ")}
                            >
                              <Button variant="bare" onClick={() => reviewIsland(name)}
                                aria-label={`Review shortages on ${name}`}>
                                {shortN} short · {shortages.slice(0, 3).map(r => r.name).join(", ")}
                                {shortN > 3 && ` +${shortN - 3} more`}
                              </Button>
                            </span>
                          )}
                          {/* A SHORT final never hides — count only the healthy ones. */}
                          {!lfold && ledger.some((r) => r.final && r.net > -1e-9) && (
                            <Button
                              className="iledgtgl"
                              title="Finished goods include resident needs and building materials. Shortages always show."
                              onClick={toggleFin}
                            >
                              {hideFin
                                ? `show ${ledger.filter((r) => r.final && r.net > -1e-9).length} finished goods`
                                : "Hide finished goods"}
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
                                : "Hide balanced goods"}
                            </Button>
                          )}
                        </span>
                      </div>
                      {/* Build 174: a tile per good, not a row — LedgerTiles.tsx. */}
                      {!lfold && (
                        <LedgerTiles
                          island={name}
                          game={game}
                          rows={ledger.slice().sort((a, b) => Number(isShort(b)) - Number(isShort(a)))
                            .filter((r) => !hideFin || !r.final || r.net < -1e-9)
                            .filter((r) => !hideZero || Math.abs(r.net) > 1e-9)}
                        />
                      )}
                    </div>
                  )}
                  {!shut && game==="anno1800" && <AirServices island={name}/>}
                  {!shut && GAME_CONTENT[game].portRegions?.includes(region) && (
                    <IslandSetupPanel island={name} goods={GOOD_NAMES} ledger={ledger} />
                  )}
                  {!shut && (
                    <>
                  {plan &&
                    (() => {
                      const pc = planCheck(plan.st, items, ledger, data.islandItems?.[name]?.tu);
                      const seed = planSeed(plan.st, items, pc).filter(c => canBuild(c.t));
                      return (
                        <div
                          className="iledger"
                          aria-label="Construction checklist"
                        >
                          <strong>Construction · {plan.name}</strong>
                          <div className="muted">Plan shows the original count. Left accounts for trade and any Trade Union seeds on new farms.</div>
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
                      onClick={() => openCulture ? openCulture(name) : go?.("culture")}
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
                  {current && <details className="clear-both pt-2" key={JSON.stringify([game, saveId, name])}>
                    <summary className="cursor-pointer py-2 font-semibold">Tasks on {name}</summary>
                    <TasksTab suggestions={taskRoutes} active scopedIsland={name}
                      focus={focus} allLedgers={allLedgers} reviewIsland={reviewIsland} openMaster={openMaster} />
                  </details>}

                    </>
                  )}
                </Item>
              );
            })}
            </ItemGroup>
          ) : (
            <Empty className="empty">
              Start with the island you’re playing. You can add the others later.
            </Empty>
          )}
          {!addFromMenu && tradeIdeas.length > 0 && (
            <Disclosure className="mb-2">
            <DisclosureTitle className="cursor-pointer text-[13px] font-medium">
              {tradeIdeas.length} suggested trade{tradeIdeas.length > 1 ? "s" : ""}
            </DisclosureTitle>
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
                  title={`Link ${fmt(s.tpm)} t/min of spare ${s.good} from ${s.from} to ${s.to}`}
                  onClick={() => addIslandLink(s.good, s.from, s.to, data.islandSetups[s.from]?.stocks?.[s.good] ? s.tpm : undefined)}
                >
                  <GoodIcon name={s.good} game={game} />
                  {s.good} {fmt(s.tpm)} · {s.from} → {s.to}
                </Button>
              ))}
            </div>
            </Disclosure>
          )}
          {!detail && !addFromMenu && fertGaps.length > 0 && (
          <Disclosure className="fertsummary">
            <DisclosureTitle className="fertsumhd cursor-pointer mb-1.5!" title="Per region, the fertilities and deposits your islands there cover — ✓ when every one the region can have is on some island. Record an island's own under its 🌱 block.">
              🌱 Region fertilities
              {(() => {
                const n = fertGaps.reduce((t, g) => t + g.missing.fert.length + g.missing.deposits.length, 0);
                return n > 0 ? ` · ${n} missing` : " · full set ✓";
              })()}
            </DisclosureTitle>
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
          </Disclosure>
          )}
      </div>
    </PageStack>
  );
}
