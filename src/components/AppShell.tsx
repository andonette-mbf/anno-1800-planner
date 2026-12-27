"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { cultureFor } from "@/lib/culture";
import { datasetFor } from "@/lib/dataset";
import { CalcState, defaultStateFor } from "@/lib/engine";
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
import { QuickAdd } from "./QuickAdd";
import { SaveHistory } from "./SaveHistory";
import { TrackerView } from "./TrackerView";
import { Dropdown } from "./ui/Dropdown";
import { Button } from "./ui/button";
import { Segmented } from "./ui/Segmented";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import {
  Fa, faCalculator, faLandmark, faLink, faListCheck, faShip, faUmbrellaBeach,
} from "@/lib/fa";

// The Tracker's three cards are three tabs of their own (build 84) — one page
// of all three was a long scroll, and you are only ever in one of them.
// Culture got its own tab in build 101: inside the island block it sat three
// folds deep (island → building → set), which made it unusable mid-game.
type View = "calc" | "tasks" | "islands" | "culture" | "ships";
export type TrackerSection = "tasks" | "islands" | "culture" | "ships";

const VIEW_KEY = "anno_view";
const VIEWS: [View, string, typeof faShip][] = [
  ["calc", "Calculator", faCalculator],
  ["tasks", "Tasks", faListCheck],
  ["islands", "Islands", faUmbrellaBeach],
  ["culture", "Culture", faLandmark],
  ["ships", "Ships", faShip],
];

// Stored ids from tabs that no longer exist fall through to the default view.
// "session" was the Playbook-era id and "tracker" the one-page Tracker; both
// land on Tasks, which is the card that used to be at the top of it.
function normalizeView(v: string | null): View | null {
  if (v === "session" || v === "tracker") return "tasks";
  return VIEWS.some(([id]) => id === v) ? (v as View) : null;
}

const LEGACY_DEFAULT: Partial<CalcState> = {
  sel: { steel_beams: { mode: "fac", val: 2 }, weapons: { mode: "fac", val: 2 } },
  tab: "whole",
};

// M10 phase 3: each game keeps its OWN calculator state. A 117 plan's `sel`
// holds 117 good ids, which mean nothing in 1800 — switching games has to swap
// the whole plan, not carry selections across.
function initialStates(): Record<Game, CalcState> {
  return Object.fromEntries(
    GAMES.map((g) => [
      g.id,
      // 1800 keeps the demo plan a fresh visit has always shown.
      g.id === "anno1800"
        ? { ...defaultStateFor(g.id), ...LEGACY_DEFAULT }
        : defaultStateFor(g.id),
    ])
  ) as Record<Game, CalcState>;
}

export function AppShell() {
  const { game, setGame } = useCompanion();
  const [view, setView] = useState<View>("calc");
  const [states, setStates] = useState<Record<Game, CalcState>>(initialStates);
  const st = states[game];
  const [gen, setGen] = useState(0);
  const hydrated = useRef(false);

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
    try {
      const v = normalizeView(localStorage.getItem(VIEW_KEY));
      if (v) setView(v);
    } catch {}
    hydrated.current = true;
    // Runs once on mount; setGame is stable for the life of the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = useCallback((v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  }, []);

  // Reflect the ACTIVE game's state into the hash (same format as the legacy
  // app; the game marker is only written for 117, so 1800 links are unchanged).
  // An UNTOUCHED default plan writes no hash at all — a fresh visit shouldn't
  // stamp the demo plan into the address bar (build 95), and resetting back to
  // the default cleans an existing hash away.
  useEffect(() => {
    if (!hydrated.current) return;
    try {
      const h = encodeHash(st);
      if (h === encodeHash(initialStates()[game])) {
        if (window.location.hash)
          history.replaceState(null, "", window.location.pathname + window.location.search);
      } else {
        history.replaceState(null, "", "#" + h);
      }
    } catch {}
  }, [st, game]);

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
  // Build 191: "it's all just so wide" — build 189 had let the tracker tabs
  // run the full 1560px. Everything but the calculator (which needs the room
  // for its two panes) is one 1040px column, top bar included so the logo
  // lines up with the cards.
  const narrow = shown === "calc" ? "" : " max-w-[1040px]!";
  return (
    <>
      {/* Build 89: one black bar across the top, and the game switch lives in
          it. Which game you're in changes every number on the page, so it
          belongs beside the title rather than in a row of chips below it. */}
      <header className="topbar">
        <div className={"topbarin" + narrow}>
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
          <ShareButton />
          <AuthChip />
        </div>
      </header>
      <div className={"wrap" + narrow}>
        {/* Build 189: the standfirst describes the calculator, so it shows
            there only — on the other tabs it was two lines of someone else's
            introduction above your islands. */}
        {shown === "calc" ? (
          <div className="sub lead">
            Set your target output — get exact building counts, shared-resource savings &
            whole-building layouts.
            {C.lead && ` ${C.lead}`}
          </div>
        ) : (
          <div className="h-3.5" />
        )}
        {/* shadcn Tabs (build 142). The panes below stay as they were — always
            mounted, shown and hidden by class — so only the row itself is here. */}
        <Tabs asChild value={shown} onValueChange={(v) => go(v as typeof view)}>
          <nav className="appnav" id="appnav">
            <TabsList>
              {/* No culture pack (cultureFor null) means the tab would be
                  permanently empty — hide it for that game. Same for the
                  calculator of a game with no data pack (hasCalc false). */}
              {VIEWS.filter(
                ([v]) => (v !== "culture" || hasCulture) && (v !== "calc" || hasCalc)
              ).map(([v, label, icon]) => (
                // `shown`, not the stored view, is what's lit — a hidden tab's
                // id can be stored while its fallback tab is what renders.
                <TabsTrigger
                  key={v}
                  value={v}
                  className={"chip" + (shown === v ? " on" : "")}
                  onClick={() => window.scrollTo(0, 0)}
                >
                  <Fa icon={icon} className="mr-1.5 opacity-70" />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            {/* Not on the calculator: a save is a playthrough's tasks, islands and
                ships, not a calculator setting. */}
            {view !== "calc" && <SaveMenu />}
          </nav>
        </Tabs>
        {/* Above every view, not just the calculator (build 86 had it calc-only):
            "I've built X on Y" strikes wherever you happen to be looking, and
            hunting through the island cards for the right add box was the
            tedious part. One instance, always mounted, so a half-typed name
            survives a tab change. */}
        <QuickAdd go={go} />
        <div
          className="grid"
          id="view-calc"
          style={{ display: shown === "calc" ? undefined : "none" }}
        >
          <LeftPanel st={st} patch={patch} gen={gen} bumpGen={bumpGen} loadState={loadState} />
          <Results st={st} patch={patch} />
        </div>
        {/* Kept mounted rather than swapped, so the boxes you were half way
            through typing in survive a tab change. */}
        <div style={{ display: shown === "calc" ? "none" : "block" }}>
          <TrackerView
            calcState={st}
            section={shown === "calc" ? "tasks" : shown}
            go={go}
          />
        </div>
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
      ariaLabel="Which save the Tracker is showing"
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

function ShareButton() {
  const [label, setLabel] = useState("Copy shareable link");
  return (
    <Button variant="outline"
      className="linkbtn"
      id="shareBtn"
      onClick={() => {
        navigator.clipboard
          ?.writeText(location.href)
          .then(() => {
            setLabel("✓ Link copied");
            setTimeout(() => setLabel("Copy shareable link"), 1600);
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
