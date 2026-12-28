"use client";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cultureFor } from "@/lib/culture";
import { datasetFor } from "@/lib/dataset";
import { CalcState, defaultStateFor, targets } from "@/lib/engine";
import { GAMES, GAME_CONTENT, type Game } from "@/lib/games";
import { decodeHash, encodeHash } from "@/lib/hash";
import {
  DEFAULT_SAVE_NAME,
  makeSaveExport,
  parseSaveExport,
  useAuth,
  useCompanion,
} from "@/lib/store";
import { LeftPanel } from "./calc/LeftPanel";
import { Results } from "./calc/Results";
import { QuickAdd, QuickTimer } from "./QuickAdd";
import { SaveHistory } from "./SaveHistory";
import { TrackerView } from "./TrackerView";
import { Dropdown } from "./ui/Dropdown";
import { Button } from "./ui/button";
import { Segmented } from "./ui/Segmented";

import {
  Fa, faLink, faPlus, faHouse, faShip, faListCheck, faLandmark, faCalculator, faUmbrellaBeach,
} from "@/lib/fa";

export type TrackerSection = "overview" | "islands" | "tasks" | "ships" | "culture";
type View = "calc" | TrackerSection;

function jumpTo(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: "start" });
}
const VIEW_KEY = "anno_view";
const SECTIONS: [TrackerSection, string, typeof faHouse][] = [
  ["overview", "Overview", faHouse],
  ["islands", "Islands", faUmbrellaBeach],
  ["tasks", "Tasks", faListCheck],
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
  const { game, setGame, saveId } = useCompanion();
  const [view, setView] = useState<View>("overview");
  const [quick, setQuick] = useState(false);
  const [states, setStates] = useState<Record<Game, CalcState>>(initialStates);
  const st = states[game];
  const [gen, setGen] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  // Load state from the URL hash once (legacy-compatible links) and restore
  // the last active view. A shared calc link should open on the calculator —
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
        const v = normalizeView(localStorage.getItem(VIEW_KEY));
        if (v) setView(v);
      } catch {}
    }
    setHydrated(true);
    // Runs once on mount; setGame is stable for the life of the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A saved position belongs to this game and playthrough only. The
  // calculator is independent of saves. Re-selecting a view goes to its top.
  const positions = useRef(new Map<string, number>());
  const pendingScroll = useRef<number | null>(null);
  const navigate = useCallback((v: View, back = false, reset = false) => {
    const key = (id: View) => JSON.stringify([game, id === "calc" ? null : saveId, id]);
    if (v === view) {
      window.scrollTo(0, 0);
      return;
    }
    positions.current.set(key(view), window.scrollY);
    pendingScroll.current = reset ? 0 : positions.current.get(key(v)) ?? 0;
    if (!back) {
      try { history.pushState({ plannerView: v }, "", location.href); } catch {}
    }
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  }, [game, saveId, view]);
  const go = useCallback((v: View) => navigate(v, false, true), [navigate]);
  useLayoutEffect(() => {
    if (pendingScroll.current !== null) {
      window.scrollTo(0, pendingScroll.current);
      pendingScroll.current = null;
    }
  }, [view]);
  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const restore = (event: PopStateEvent) => {
      const v = normalizeView(event.state?.plannerView);
      if (v) navigate(v, true);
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
        { ...history.state, plannerView: view, trackerHash: view === "calc" ? null : hash },
        "", location.pathname + location.search + hash
      );
    } catch {
      // Browsers can throttle history changes during rapid slider edits.
    }
  }, [st, game, view, hydrated]);

  const patch = useCallback(
    (p: Partial<CalcState>) => setStates((s) => ({ ...s, [game]: { ...s[game], ...p } })),
    [game]
  );
  const bumpGen = useCallback(() => setGen((g) => g + 1), []);
  const loadState = useCallback(
    (data: CalcState) => {
      const g = data.game ?? "anno1800";
      setStates((s) => ({ ...s, [g]: { ...defaultStateFor(g), ...data } }));
      if (g !== game) setGame(g);
      setGen((x) => x + 1);
      go("calc");
    },
    [go, game, setGame]
  );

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
    !hasCalc && view === "calc" ? "tasks" : !hasCulture && view === "culture" ? "islands" : view;
  const calculating = shown === "calc";
  return (
    <>
      {/* Build 89: one black bar across the top, and the game switch lives in
          it. Which game you're in changes every number on the page, so it
          belongs beside the title rather than in a row of chips below it. */}
      <header className="topbar">
        <div className="topbarin">
          <div className="logo">{C.logo}</div>
          <h1>
            {label} <span>Production Planner</span>
          </h1>
          {/* Each game keeps its own quests, islands and inventory. Hidden
              games (registered, unplayed) get no chip — see games.ts. */}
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
              label: g.short,
              title: `Switch to ${g.label} — separate quests, islands and inventory`,
            }))}
          />
          <span className="badge" id="verBadge">
            {datasetFor(st).version}
          </span>
          <AuthChip />
        </div>
      </header>
      <nav aria-label="Planner" id="appnav">
        <div className="playNav">
          <span className="navGroup">My Playthrough</span>
          {SECTIONS.filter(([id]) => id !== "culture" || hasCulture).map(([id, title, icon]) => (
            <Button key={id} variant="nav" aria-current={shown === id ? "page" : undefined}
              title={shown === id ? "Back to top" : title}
              onClick={() => navigate(id)}>
              <Fa icon={icon} />
              {id === "ships" ? <span><span className="tradePrefix">Trade &amp; </span>Ships</span> : title}
            </Button>
          ))}
          {hasCalc && (
            <Button variant="nav" className="calculatorNav" aria-current={calculating ? "page" : undefined}
              onClick={() => navigate("calc")}>
              <Fa icon={faCalculator} />Calculator
            </Button>
          )}
        </div>
      </nav>
      <div className={calculating ? "wrap calculatorWrap" : "wrap playthrough"}>
        <div className="workspaceTools">
          {calculating ? <ShareButton st={st} /> : <SaveMenu />}
          <Button variant="outline" className="ml-auto" aria-expanded={quick}
            aria-controls="quick-tools" onClick={() => setQuick(!quick)}>
            <Fa icon={faPlus} className="mr-1.5" />Quick add
          </Button>
          <QuickTimer />
        </div>
        <div id="quick-tools" hidden={!quick}>
          {calculating && <div className="quickSave">Editing playthrough <SaveMenu /></div>}
          <QuickAdd go={go} />
        </div>
        {calculating && (
          <div className="sub lead">
            Plan production without changing your islands. {C.lead}
          </div>
        )}
        <main>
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
            <TrackerView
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

// One save per Anno save game (build 67). Saves belong to the game you're on,
// so an 1800 playthrough and a 117 one never appear in the same list. The
// calculator is deliberately outside this: its plans are blueprints you reuse
// across playthroughs, not part of one.
function SaveMenu() {
  const {
    saves,
    saveId,
    setSave,
    addSave,
    duplicateSave,
    renameSave,
    deleteSave,
    importSave,
    data,
    game,
  } = useCompanion();
  const fileRef = useRef<HTMLInputElement>(null);
  const name = saves.find((s) => s.id === saveId)?.name ?? DEFAULT_SAVE_NAME;
  const ask = (q: string, fallback: string, run: (v: string) => void) => {
    const v = window.prompt(q, fallback);
    if (v !== null && v.trim()) run(v);
  };
  // One save = one JSON file (M6). A Blob URL download, so it works offline
  // and never touches the server.
  const doExport = () => {
    const json = JSON.stringify(makeSaveExport(game, name, data), null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    const slug =
      name
        .toLowerCase()
        .replace(/[^\w]+/g, "-")
        .replace(/^-+|-+$/g, "") || "save";
    a.download = `anno-${GAME_CONTENT[game].fileSlug}-${slug}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };
  const onImportFile = async (f: File | null) => {
    if (!f) return;
    let parsed = null;
    try {
      parsed = parseSaveExport(JSON.parse(await f.text()));
    } catch {}
    if (!parsed) {
      window.alert(
        "That file isn't a backup made by this app — expected a JSON export from the save menu."
      );
      return;
    }
    // A 117 blob imported into 1800 would show ids nothing can parse, so a
    // mismatch imports into ITS game (switching to it) or not at all.
    if (parsed.game !== game) {
      const label = GAMES.find((g) => g.id === parsed.game)?.label ?? parsed.game;
      if (
        !window.confirm(
          `This backup is from ${label}. Switch to ${label} and import it there?`
        )
      )
        return;
    }
    importSave(parsed);
  };
  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          // Cleared before the async read, so picking the same file again
          // still fires a change event. The File handle stays readable.
          e.target.value = "";
          onImportFile(f);
        }}
      />
      <Dropdown
      className="savemenu"
      ariaLabel="Active playthrough save"
      title="One save per Anno save game — each keeps its own quests, islands and inventory. Saves belong to the game above; the calculator is shared."
      placeholder={`📖 ${name}`}
      value={saveId}
      onChange={(v) => {
        if (v === "__new") ask("Name the new save:", `Save ${saves.length + 1}`, addSave);
        else if (v === "__dup") ask("Name the copy:", `${name} copy`, duplicateSave);
        else if (v === "__export") doExport();
        else if (v === "__import") fileRef.current?.click();
        else if (v === "__rename")
          ask("Rename this save:", name, (n) => renameSave(saveId, n));
        else if (v === "__delete") {
          // Deleting your only save isn't refused — it clears the tracker for
          // the next playthrough, which is what "delete" means when there's
          // one of them.
          const last = saves.length < 2;
          if (
            window.confirm(
              `Delete “${name}” — its quests, islands and inventory?` +
                (last ? " You'll be left with an empty tracker." : "") +
                " This can't be undone."
            )
          )
            deleteSave(saveId);
        } else if (v !== saveId) {
          setSave(v);
          window.scrollTo(0, 0);
        }
      }}
      options={[
        {
          group: "Switch to",
          options: saves.map((s) => ({ value: s.id, label: `📖 ${s.name}` })),
        },
        {
          group: name,
          options: [
            { value: "__new", label: "＋ New save…", title: "An empty tracker for a new game" },
            { value: "__dup", label: "⧉ Duplicate…", title: "Copy this save's quests and islands" },
            { value: "__rename", label: "✎ Rename…" },
            {
              value: "__export",
              label: "⬇ Export…",
              title: "Download this save as a JSON backup file",
            },
            {
              value: "__import",
              label: "⬆ Import…",
              title: "Load a backup file as a NEW save — never over this one",
            },
            {
              value: "__delete",
              label: "✕ Delete…",
              title:
                saves.length > 1
                  ? "Removes it and its contents"
                  : "Clears this save — quests, islands and inventory — ready for a new game",
            },
          ],
        },
      ]}
      />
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

function AuthChip() {
  const { status, login, logout } = useAuth();
  if (status === "loading" || status === "off") return null;
  if (status === "anon")
    return (
      <Button variant="outline"
        className="linkbtn"
        onClick={async () => {
          const pw = window.prompt("Passphrase to enable sync:");
          if (pw && !(await login(pw))) window.alert("Wrong passphrase.");
        }}
      >
        ☁️ Sign in to sync
      </Button>
    );
  return (
    <>
      <SaveHistory />
      <Button variant="outline" className="linkbtn" title="Signed in — click to sign out" onClick={() => logout()}>
        ☁️ Synced ✓
      </Button>
    </>
  );
}
