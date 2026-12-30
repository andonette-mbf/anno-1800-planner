"use client";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cultureFor } from "@/lib/culture";
import { datasetFor } from "@/lib/dataset";
import { CalcState, defaultStateFor, targets } from "@/lib/engine";
import { GAMES, GAME_CONTENT, type Game } from "@/lib/games";
import { decodeHash, encodeHash } from "@/lib/hash";
import { useCompanion } from "@/lib/store";
import { DLC } from "@/lib/rome";
import { Chip } from "./ui/Chip";
import { LeftPanel } from "./calc/LeftPanel";
import { Results } from "./calc/Results";
import { QuickAdd, QuickTimer } from "./QuickAdd";
import { SaveManager, SaveButton, SyncButton, type SavePage } from "./SaveManager";
import { GoTo } from "./GoTo";
import { TrackerView } from "./TrackerView";
import { Button } from "./ui/button";
import { PlannerMenu, screenFor, type Screen, type Jump, type Target } from "./PlannerMenu";
import { Segmented } from "./ui/Segmented";

import {
  Fa, faWheatAwn, faLink, faScaleBalanced, faPlus, faHouse, faShip, faListCheck, faLandmark, faCalculator, faUmbrellaBeach,
} from "@/lib/fa";

export type TrackerSection = "goods" | "overview" | "islands" | "tasks" | "ships" | "distribution" | "culture";
type View = "calc" | TrackerSection;

function jumpTo(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: "start" });
}
const SECTIONS: [TrackerSection, string, typeof faHouse][] = [
  ["overview", "Overview", faHouse],
  ["islands", "Islands", faUmbrellaBeach],
  ["goods", "Goods", faWheatAwn],
  ["tasks", "Tasks", faListCheck],
  ["distribution", "Distribution", faScaleBalanced],
  ["ships", "Trade & Ships", faShip],
  ["culture", "Culture", faLandmark],
];

// Stored ids from tabs that no longer exist fall through to the default view.
// "session" was the Playbook-era id and "tracker" the one-page Tracker; both
// land on Tasks, which is the card that used to be at the top of it.
function normalizeView(v: string | null): View | null {
  if (v === "session" || v === "tracker") return "tasks";
  return v === "calc" || SECTIONS.some(([id]) => id === v) ? (v as View) : null;
}

// M10 phase 3: each game keeps its OWN calculator state. A 117 plan's `sel`
// holds 117 good ids, which mean nothing in 1800 — switching games has to swap
// the whole plan, not carry selections across.
function initialStates(): Record<Game, CalcState> {
  return Object.fromEntries(
    GAMES.map(({ id }) => [id, { ...defaultStateFor(id), tab: "whole" }])
  ) as Record<Game, CalcState>;
}

export function AppShell() {
  const { game, setGame, saveId, data:saveData, setPopCfg } = useCompanion();
  const [screen,setScreen] = useState<Screen>();
  const [jump,setJump] = useState<Jump>();
  const [view, setView] = useState<View>("islands");
  const [savePage, setSavePage] = useState<SavePage | null>(null);
  const [workingIsland, setWorkingIsland] = useState("");
  const [quick, setQuick] = useState(false);
  const [states, setStates] = useState<Record<Game, CalcState>>(initialStates);
  const st = states[game];
  const [gen, setGen] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  // Load state from the URL hash once (legacy-compatible links) and restore
  // the current history entry. Fresh visits start on Islands. A shared calc link should open on the calculator —
  // and, since the hash carries a game marker now, on that game.
  useEffect(() => {
    const fromHash = decodeHash(window.location.hash);
    if (fromHash) {
      const g = fromHash.game ?? "anno1800";
      setStates((s) => ({ ...s, [g]: fromHash }));
      setGame(g);
      setGen((x) => x + 1);
    }
    // Reloading a tracker page with a calculation in the URL should resume
    // the tracker. A link opened in a new history entry belongs to Calculator.
    if (fromHash && history.state?.trackerHash !== location.hash) {
      setView("calc");
    } else {
      try {
        const v = normalizeView(history.state?.plannerView ?? null);
        if (v) { setView(v); setScreen(screenFor(v,history.state?.plannerScreen)); }
      } catch {}
    }
    setHydrated(true);
    // Runs once on mount; setGame is stable for the life of the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Title, logo and lead wording are the game's own (M12).
  const C = GAME_CONTENT[game];
  const label = GAMES.find((g) => g.id === game)?.label ?? game;
  // A game whose culture pack is null has no 🏛 tab (M12) — the rule, not a
  // game check: 117 has no set-collection mechanic, so its tab stays hidden
  // honestly, and any future game earns the tab by shipping a pack.
  const hasCulture = cultureFor(game) !== null;
  // Same rule for the calculator (M12): a Tracker-only game — registered with
  // no data pack yet — has no 🧮 tab, exactly how 117 ran before its pack.
  const hasCalc = datasetFor(st).hasCalc;
  // What actually renders: the stored tab may be one this game hides (you
  // switched games while on it) — calc falls to Tasks, culture to Islands,
  // where that tab's things live.
  const shown: View =
    (view === "goods" || view === "distribution") && game !== "anno1800" ? "islands" :
    !hasCalc && view === "calc" ? "tasks" : !hasCulture && view === "culture" ? "islands" : view;
  const calculating = shown === "calc";
  const destinations: [View, string, typeof faHouse][] = SECTIONS.filter(([id]) =>
    (id !== "culture" || hasCulture) && ((id !== "goods" && id !== "distribution") || game === "anno1800"));
  if (hasCalc) destinations.push(["calc", "Calculator", faCalculator]);

  // A saved position belongs to this game and playthrough only. The
  // calculator is independent of saves. Re-selecting a view goes to its top.
  const positions = useRef(new Map<string, number>());
  const pendingScroll = useRef<number | null>(null);
  const navigate = useCallback((v: View, back = false, reset = false, next?:Screen) => {
    const key = (id: View, page?:Screen) => JSON.stringify([game, id === "calc" ? null : saveId, id, page]);
    if (v === shown && next === screen) {
      window.scrollTo(0, 0);
      return;
    }
    positions.current.set(key(shown,screen), window.scrollY);
    pendingScroll.current = reset ? 0 : positions.current.get(key(v,next)) ?? 0;
    if (!back) {
      try { history.pushState({ plannerView: v, plannerScreen:next }, "", location.href); } catch {}
    }
    setScreen(next);
    setView(v);
  }, [game, saveId, shown, screen]);
  function selectDestination(target:Target) {
    if (typeof target==="string") { setSavePage(target); return; }
    if (target.view==="calc") {
      go("calc");
      if (target.anchor) requestAnimationFrame(()=>jumpTo(target.anchor!));
      return;
    }
    if (!target.island && !target.route && !target.panel && !target.anchor && !target.taskTool &&
        !target.addIsland && target.collection===undefined) {
      navigate(target.view);
      return;
    }
    navigate(target.view,false,true,screenFor(target.view,target.anchor));
    setJump({...target});
  }
  const go = useCallback((v: View) => navigate(v, false, true), [navigate]);
  useLayoutEffect(() => {
    if (pendingScroll.current !== null) {
      window.scrollTo(0, pendingScroll.current);
      pendingScroll.current = null;
    }
  }, [view,screen]);
  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const restore = (event: PopStateEvent) => {
      const v = normalizeView(event.state?.plannerView);
      if (v) navigate(v, true, false, screenFor(v,event.state?.plannerScreen));
    };
    window.addEventListener("popstate", restore);
    return () => {
      history.scrollRestoration = previous;
      window.removeEventListener("popstate", restore);
    };
  }, [navigate]);

  useEffect(() => {
    if (!hydrated) return;
    const h = encodeHash(st);
    const hash = h === encodeHash(initialStates()[game]) ? "" : "#" + h;
    try {
      history.replaceState(
        { ...history.state, plannerView: view, plannerScreen:screen, trackerHash: view === "calc" ? null : hash },
        "", location.pathname + location.search + hash
      );
    } catch {
      // Browsers can throttle history changes during rapid slider edits.
    }
  }, [st, game, view, screen, hydrated]);

  const patch = useCallback(
    (p: Partial<CalcState>) => setStates((s) => ({ ...s, [game]: { ...s[game], ...p } })),
    [game]
  );
  const bumpGen = useCallback(() => setGen((g) => g + 1), []);
  const loadState = useCallback(
    (data: CalcState) => {
      const g = data.game ?? "anno1800";
      setStates((s) => ({ ...s, [g]: { ...defaultStateFor(g), ...data, ...(g==="anno117" && !data.rome ? {rome:{packs:3}} : {}) } }));
      if (g !== game) setGame(g);
      setGen((x) => x + 1);
      go("calc");
    },
    [go, game, setGame]
  );

  return (
    <>
      <header className="topbar">
        <div className="topbarin mx-auto grid! min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4">
          <div className="logo">{C.logo}</div>
          <h1>
            {label} <span>Production Planner</span>
          </h1>
          {/* Each game keeps its own quests, islands and inventory. Hidden
              games (registered, unplayed) get no chip — see games.ts. */}
          <div className="flex min-w-0 items-center gap-2">
            <Segmented
              id="gamenav"
              aria-label="Game"
              variant="bar"
              className="gameswitch shrink-0"
              value={game}
              onPick={(g) => {
                setGame(g);
                window.scrollTo(0, 0);
              }}
              options={GAMES.filter((g) => !g.hidden).map((g) => ({
                value: g.id,
                label: g.label.replace(/^Anno /, ""),
                title: `Switch to ${g.label} — separate quests, islands and inventory`,
              }))}
            />
            <span className="badge" id="verBadge">
              {datasetFor(st).version}
            </span>
            <SyncButton open={() => setSavePage("sync")} />
          </div>
        </div>
      </header>
      <SaveManager page={savePage} change={setSavePage} />
      <PlannerMenu shown={shown} pages={destinations} working={workingIsland} select={selectDestination}/>
      <div className="wrap">
        <div className="workspaceTools flex-wrap">
          <GoTo pages={destinations.map(([v,title])=>[v,title])} manage={setSavePage}
            pick={selectDestination} />
          <SaveButton open={() => setSavePage("saves")} />
          <Button variant="outline" className="ml-auto" aria-expanded={quick}
            aria-controls="quick-tools" onClick={() => setQuick(!quick)}>
            <Fa icon={faPlus} className="mr-1.5" />Quick add
          </Button>
          <div className="timerSlot"><QuickTimer /></div>
        </div>
        <div id="quick-tools" hidden={!quick}>
          <QuickAdd go={go} preferred={workingIsland} />
        </div>
        <main>
          {!calculating && game === "anno117" && <div className="chips mb-3 items-center">
            <strong>Save expansions</strong>
            {DLC.map(([bit,name])=>{
              const packs=saveData.popCfg?.romePacks??0;
              return <Chip key={bit} on={!!(packs&bit)} onClick={()=>setPopCfg({romePacks:packs^bit})}>{name}</Chip>;
            })}
          </div>}
          {calculating && (
            <div className="calcIntro">
              <div className="sub">Plan production without changing your islands. {C.lead}</div>
              <ShareButton st={st} />
            </div>
          )}
          <div
            className="grid"
            id="view-calc"
            style={{ display: shown === "calc" ? undefined : "none" }}
          >
            {calculating && <nav className="calcJump" aria-label="Calculator sections">
              <Button variant="outline" onClick={() => jumpTo("calc-inputs")}>Edit inputs</Button>
              <Button variant="primary" onClick={() => jumpTo("calc-results")}>
                {Object.keys(targets(st)).length ? "View results" : "Try an example"}
              </Button>
            </nav>}
            <LeftPanel key={game} st={st} patch={patch} gen={gen} bumpGen={bumpGen} loadState={loadState} />
            <Results key={"results-" + game} st={st} patch={patch} bumpGen={bumpGen} />
          </div>
          {/* Kept mounted rather than swapped, so the boxes you were half way
              through typing in survive a tab change. */}
          <div style={{ display: shown === "calc" ? "none" : "block" }}>
            <TrackerView screen={screen ?? ""} selectDestination={selectDestination} jump={jump} onJump={()=>setJump(undefined)}
              onWorkingIsland={setWorkingIsland}
              calcState={st}
              section={shown}
              go={go}
            />
          </div>
        </main>
      </div>
    </>
  );
}

function ShareButton({ st }: { st: CalcState }) {
  const [label, setLabel] = useState("Copy calculator link");
  return (
    <Button variant="outline"
      className="linkbtn"
      id="shareBtn"
      onClick={() => {
        navigator.clipboard
          ?.writeText(location.href.split("#")[0] + "#" + encodeHash(st))
          .then(() => {
            setLabel("✓ Link copied");
            setTimeout(() => setLabel("Copy calculator link"), 1600);
          })
          .catch(() => {});
      }}
    >
      <Fa icon={faLink} className="mr-1.5" />
      {label}
    </Button>
  );
}
