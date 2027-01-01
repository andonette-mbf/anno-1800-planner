// The fleet list (builds 75/76): renders the real Tracker in jsdom and keeps a
// fleet the way a player would — add a ship, say what it's on and where it is,
// rename it, lose one.
//
// Ships are named, so the name is the row's identity: what this pins down is
// that a duplicate name is refused rather than quietly making a second row, that
// a blanked name doesn't leave an unidentifiable ship behind, and that the fleet
// lands in the game's own storage key (it's synced state, unlike the island
// folds) without touching the 117 side.
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");

execSync("npx tsc -p tests/tsconfig.quests.json", { cwd: root, stdio: "inherit" });

const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return resolve.call(this, req.startsWith("@/") ? path.join(out, req.slice(2)) : req, ...rest);
};

const dom = new JSDOM("<!doctype html><div id=root></div>", { url: "https://x.test/" });
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.Element.prototype.scrollIntoView = function () {};
(await import("./radix-env.mjs")).radixEnv(dom);
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
global.localStorage = dom.window.localStorage;
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;
// Two islands, so a trade route has both ends to pick from.
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls", "Ditchwater"]));
// Removing a ship asks first.

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { offered } = (await import("./radix-env.mjs")).suggestTools(dom, act);
const S = await import(path.join(out, "lib/store.js"));
const E = await import(path.join(out, "lib/engine.js"));
const TV = await import(path.join(out, "components/TrackerView.js"));
const TrackerView = TV.TrackerView ?? TV.default?.TrackerView;

const mount = async () => {
  const r = createRoot(document.getElementById("root"));
  await act(async () => {
    r.render(
      React.createElement(
        S.AppProviders,
        null,
        React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "ships" })
      )
    );
  });
  return r;
};
let app = await mount();

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const $ = (sel) => [...document.querySelectorAll(sel)];
const fire = async (el, type = "click") => {
  await act(async () => {
    el.dispatchEvent(
      new dom.window[type === "focusout" ? "FocusEvent" : "MouseEvent"](type, { bubbles: true })
    );
  });
};
// The add row's boxes are controlled by React, which tracks their value and
// ignores an event whose value it thinks it already has — so set through the
// native setter, the way a real keystroke does.
const nativeValue = Object.getOwnPropertyDescriptor(
  dom.window.HTMLInputElement.prototype,
  "value"
).set;
const setValue = async (el, v) => {
  nativeValue.call(el, v);
  await act(async () => {
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};
const rows = () => $(".shiprow");
// The manifest is the card with the add row — build 133 put the route board
// above it, so "the first card" is no longer the fleet.
const addRow = () => document.querySelector(".plrow");
// The manifest card, by the thing only it has — never by position, since the
// route board is a sibling above it now.
const fleetCard = () => $(".card").find((c) => c.querySelector(".plrow"));
const stored = () => JSON.parse(localStorage.getItem("anno_ships") || "[]");
const legs = () => $(".routeleg");
const notes = (sel = ".routenote") => $(sel).map((n) => n.textContent);

// --- an empty fleet -------------------------------------------------------
// Two cards since build 133: the route board, then the manifest.
check("the ship tab's two cards are there", $(".card").length === 2, String($(".card").length));
check(
  "the route board sits above the manifest",
  $(".card h2")[0].textContent.includes("Trade routes") &&
    ["Ship Manifest", "Fleet"].includes($(".card h2")[1].textContent.trim()),
  $(".card h2").map((h) => h.textContent).join(" | ")
);
check("nothing running yet, so no runs are drawn", legs().length === 0, String(legs().length));
check("no ships yet", rows().length === 0);
check(
  "the type box offers the game's ships",
  (await offered(addRow().querySelector(".shiptype"), "clip")).includes("Clipper"),
  (await offered(addRow().querySelector(".shiptype"), "")).join(" | ")
);

// --- add one --------------------------------------------------------------
const [typeBox, nameBox] = addRow().querySelectorAll("input");
await setValue(typeBox, "Clipper");
await setValue(nameBox, "Bessie");
await fire(addRow().querySelector("button"));
check("a ship is listed", rows().length === 1, String(rows().length));
// A ship added is a ship you read, not a form (build 81).
check(
  "it reads as one line, not a row of boxes",
  rows()[0].classList.contains("shipread") && !rows()[0].querySelector("input"),
  rows()[0].className
);
check(
  "saying its name and type",
  rows()[0].querySelector(".shipsum")?.textContent.includes("Bessie") &&
    rows()[0].querySelector(".shipsum")?.textContent.includes("Clipper"),
  rows()[0].querySelector(".shipsum")?.textContent
);
// ✎ opens the boxes; ✓ Done shuts them again.
const edit = async (row = 0) => {
  if (!rows()[row].querySelector("input"))
    await fire([...rows()[row].querySelectorAll("button")].find((b) => b.textContent.trim() === "✎"));
};
const done = async (row = 0) => {
  const b = [...rows()[row].querySelectorAll("button")].find((x) =>
    x.textContent.trim().startsWith("✓")
  );
  if (b) await fire(b);
};
await edit();
check(
  "editing shows the boxes, filled in",
  rows()[0].querySelector(".shipname")?.value === "Bessie" &&
    rows()[0].querySelector(".shiptype")?.value === "Clipper",
  rows()[0].querySelector(".shipname")?.value
);
check("the name box cleared for the next one", addRow().querySelectorAll("input")[1].value === "");
check(
  "the type stayed — fleets come in batches",
  addRow().querySelectorAll("input")[0].value === "Clipper"
);
check(
  "and it is saved",
  stored()[0]?.name === "Bessie" && stored()[0]?.type === "Clipper",
  JSON.stringify(stored())
);

// --- what it's on, and where (build 76: taps, not typing) -----------------
const menuOpen = () => $(".ddpop .ddopt").length > 0;
const pickFrom = async (row, cls, label) => {
  await edit(row);
  if (!menuOpen()) await fire(rows()[row].querySelector(cls));
  const opt = $(".ddpop .ddopt").find((el) => el.textContent.trim() === label);
  if (!opt)
    throw new Error(
      `no "${label}" in: ${$(".ddpop .ddopt").map((e) => e.textContent.trim()).join(" | ")}`
    );
  await fire(opt);
};
await edit();
await fire(rows()[0].querySelector(".shipdoing"));
const jobs = $(".ddpop .ddopt").map((el) => el.textContent.trim());
check(
  "the job menu offers the usual ones",
  jobs.includes("Trade route") && jobs.includes("Idle") && jobs.includes("Expedition"),
  jobs.join(" | ")
);
check("and no cargo to fill in", !rows()[0].querySelector("input.shipdoing"));
await pickFrom(0, ".shipdoing", "Expedition");
check("what it's on is saved", stored()[0]?.doing === "Expedition", JSON.stringify(stored()));

// --- where = the region, not the quay (build 79) --------------------------
await edit();
await fire(rows()[0].querySelector(".shipat"));
const places = $(".ddpop .ddopt").map((el) => el.textContent.trim());
check(
  "Cape Trelawney is offered as its own place",
  places.includes("Cape Trelawney"),
  places.join(" | ")
);
check(
  "the where menu offers the game's regions and at sea",
  places.includes("Old World") && places.includes("New World") && places.includes("At sea"),
  places.join(" | ")
);
check(
  "…and not your islands — that isn't what you forget",
  !places.includes("Crown Falls"),
  places.join(" | ")
);
await pickFrom(0, ".shipat", "New World");
check("where it is is saved", stored()[0]?.at === "New World", JSON.stringify(stored()));

await pickFrom(0, ".shipdoing", "— not saying");
check("a job can be taken back off", !stored()[0]?.doing, JSON.stringify(stored()));

// --- a trade route is the exception: two islands and a manifest -----------
await pickFrom(0, ".shipdoing", "Trade route");
check(
  "a trader asks for both ends and the hold, not a region",
  !!rows()[0].querySelector(".shipfrom") &&
    !!rows()[0].querySelector(".shipto") &&
    !!rows()[0].querySelector(".shipcargo") &&
    !rows()[0].querySelector(".shipat"),
  rows()[0].className
);
await edit();
// Let the job menu restore focus before focusing the port input.
await act(async () => new Promise(resolve=>setTimeout(resolve,0)));
const ends = await offered(rows()[0].querySelector(".shipfrom"), "");
check(
  "your islands are suggested for the route's ends",
  ends.includes("Crown Falls") && ends.includes("Ditchwater") && !ends.includes("Old World"),
  ends.join(" | ")
);
// Both ends are typed now (build 81) — a route often runs to a neutral
// trader, not to an island of yours.
await edit();
/** Shut the editor on one row, by position in the rendered list. The file's
 *  `closeEditor` looks for whichever row is open and is defined further down;
 *  these checks need it before then. */
const closeEditorAt = async (row) => {
  const b = [...rows()[row].querySelectorAll("button")].find((x) =>
    x.textContent.trim().startsWith("\u2713")
  );
  if (b) await fire(b);
};
const typeInto = async (cls, v) => {
  const box = rows()[0].querySelector(cls);
  box.value = v;
  await fire(box, "focusout");
};
await typeInto(".shipfrom", "Ditchwater");
await typeInto(".shipto", "Sir Archibald Blake");
// A run usually carries several goods, so the hold is a list of chips
// (build 80), each with the good's picture on it.
await edit();
await fire(rows()[0].querySelector(".shipcargo"));
const holdOpts = $(".ddpop .ddopt").map((el) => el.textContent.trim());
check("the hold offers the game's goods", holdOpts.includes("Rum"), String(holdOpts.length));
await pickFrom(0, ".shipcargo", "Rum");
await pickFrom(0, ".shipcargo", "Cotton");
check(
  "more than one good can ride the run",
  stored()[0]?.cargo?.join(" | ") === "Rum | Cotton",
  JSON.stringify(stored())
);
check(
  "each is a chip with the good's picture",
  rows()[0].querySelectorAll(".cargochip").length === 2 &&
    !!rows()[0].querySelector(".cargochip img.gicon"),
  String(rows()[0].querySelectorAll(".cargochip").length)
);
check(
  "and a good already aboard isn't offered twice",
  !(await (async () => {
    await fire(rows()[0].querySelector(".shipcargo"));
    const o = $(".ddpop .ddopt").map((el) => el.textContent.trim());
    await fire(document.querySelector(".shipcargo.open"));
    return o;
  })()).includes("Rum")
);
await fire(rows()[0].querySelectorAll(".cargochip")[1]);
check(
  "tapping a chip takes that good off",
  stored()[0]?.cargo?.join(" | ") === "Rum",
  JSON.stringify(stored())
);
await pickFrom(0, ".shipcargo", "Cotton");
check(
  "the whole manifest is saved",
  stored()[0]?.from === "Ditchwater" &&
    stored()[0]?.to === "Sir Archibald Blake" &&
    stored()[0]?.cargo?.join(" | ") === "Rum | Cotton",
  JSON.stringify(stored())
);
check(
  "…and the region it was in is kept, not thrown away by the change of job",
  stored()[0]?.at === "New World",
  JSON.stringify(stored())
);

// --- the route board above (build 133) ------------------------------------
// Bessie now runs Ditchwater → Sir Archibald Blake with Rum and Cotton. That
// is one run, and the far end is a trader rather than an island you hold, so
// the board should say so rather than listing it as a normal destination.
await closeEditorAt(0);
check("the run Bessie is on is drawn", legs().length === 1, String(legs().length));
check(
  "it reads from → to",
  legs()[0].querySelector(".routehd").textContent.replace(/\s+/g, " ").trim() ===
    "Ditchwater → Sir Archibald Blake",
  legs()[0].querySelector(".routehd").textContent
);
check(
  // Goods are listed A–Z, not in the order the hold was filled — the board is
  // scanned, and a stable order is what makes two runs comparable.
  "both goods are on it A\u2013Z, with their pictures",
  [...legs()[0].querySelectorAll(".routegoods .cargochip b")].map((c) => c.textContent).join("|") ===
    "Cotton|Rum" && !!legs()[0].querySelector(".routegoods img.gicon"),
  [...legs()[0].querySelectorAll(".routegoods .cargochip b")].map((c) => c.textContent).join("|")
);
check(
  "the hull is named with its type",
  legs()[0].querySelector(".routeship")?.textContent.includes("Bessie") &&
    legs()[0].querySelector(".routeship")?.textContent.includes("Clipper"),
  legs()[0].querySelector(".routeship")?.textContent
);
check(
  "a destination that isn't one of your islands is flagged",
  notes().some((t) => t.includes("Sir Archibald Blake") && t.includes("island list")),
  notes().join(" | ")
);
check(
  "2 goods in a 4-slot Clipper is not an overload",
  !notes().some((t) => t.includes("cargo slot")),
  notes().join(" | ")
);
// The point of the board: tapping the hull opens it in the manifest below.
check("Bessie's row is closed to start with", !rows()[0].querySelector("input"));
await fire(legs()[0].querySelector(".routeship"));
check(
  "tapping the hull on the board opens its row in the manifest",
  !!rows()[0].querySelector("input.shipname"),
  rows()[0].className
);
await closeEditorAt(0);

// --- typing a lap time in (build 135) -------------------------------------
// The one number nothing can tell you: how long Bessie takes to get there,
// unload and come back. Typed once, in the game's own mm:ss if you like, and
// the run is sized — a Clipper's 4 slots x 50 t, lapped every 4.5 minutes, is
// 4 x 50 / 4.5 = 44.44 t/min.
const lapChip = () => legs()[0].querySelector(".laptime");
check("storage cargo shows its timing control", lapChip()?.textContent==="+ Time");
await fire($(".routeBoard button").find(b=>b.textContent==="Show rates"));
check("an untimed hull offers a short time button", lapChip().textContent==="+ Time", lapChip().textContent);
await fire(lapChip());
const lapBox = () => document.querySelector(".laptime input");
check("it opens a box to type into", !!lapBox());
await setValue(lapBox(), "4:30");
await fire([...document.querySelectorAll(".laptime button")].find((b) => b.textContent === "\u2713"));
check(
  "4:30 is read as four and a half minutes",
  stored()[0]?.rt === 4.5,
  JSON.stringify(stored()[0])
);
check(
  "and the chip now says what the hull shifts",
  lapChip().textContent.includes("44.44") && lapChip().className.includes("on"),
  lapChip().textContent
);
// Clearing it is how you say the route has changed — back to untimed, not a
// stale figure left standing.
await fire(lapChip());
await fire([...document.querySelectorAll(".laptime button")].find((b) => b.textContent === "\uD83D\uDDD1"));
check("the bin forgets it", stored()[0]?.rt === undefined, JSON.stringify(stored()[0]));
check("and the chip goes back to asking", lapChip().textContent.includes("+ Time"), lapChip().textContent);

const reminder = () => document.querySelector('details[aria-label="Journey times"]');
check("no automatic prompt for a trader without residents", !reminder());

// --- a name you already own ----------------------------------------------
await setValue(addRow().querySelectorAll("input")[1], "bessie");
check(
  "a name you already have can't be added twice",
  addRow().querySelector("button").disabled,
  "add button should be disabled"
);
await setValue(addRow().querySelectorAll("input")[1], "The Gull");
await fire(addRow().querySelector("button"));
check("a new name adds", rows().length === 2, String(rows().length));

// --- renaming, and refusing to un-name ------------------------------------
await edit(1);
const nameCell = () => rows()[1].querySelector(".shipname");
nameCell().value = "  The Seagull ";
await fire(nameCell(), "focusout");
check("renaming works, trimmed", stored()[1]?.name === "The Seagull", JSON.stringify(stored()));
nameCell().value = "   ";
await fire(nameCell(), "focusout");
check(
  "a blanked name is refused — the row would be unidentifiable",
  stored()[1]?.name === "The Seagull",
  JSON.stringify(stored())
);

// --- it survives a reload -------------------------------------------------
await act(async () => app.unmount());
document.getElementById("root").innerHTML = "";
app = await mount();
check(
  "the fleet comes back, manifest and all",
  // Nothing is open for editing after a reload, so the read line is the proof.
  rows().length === 2 &&
    rows()[0].classList.contains("shipread") &&
    ["Bessie", "Clipper", "Trade route", "Ditchwater", "Sir Archibald Blake"].every((t) =>
      rows()[0].querySelector(".shipsum")?.textContent.includes(t)
    ) &&
    rows()[0].querySelectorAll(".cargochip").length === 2,
  rows()[0].querySelector(".shipsum")?.textContent
);
check(
  "and it never touched the Rome side",
  !localStorage.getItem("anno117_ships"),
  String(localStorage.getItem("anno117_ships"))
);

// --- the tally at the top (build 83) --------------------------------------
const tally = () => fleetCard().querySelector(".fleetsum")?.textContent || "";
// Both were added as Clippers — the add row keeps the type between adds.
check("it counts what you own by type", tally().includes("Clipper ×2"), tally());

// --- sorting (build 82) ---------------------------------------------------
// Bessie is a Clipper on a route out of Ditchwater; The Seagull has neither a
// type nor a place. Sorting must reorder what you SEE without sending an edit
// to the wrong ship.
const names = () => rows().map((r) => r.querySelector(".shipsum b")?.textContent);
// Give the second ship a type that sorts BEFORE the first one's, so sorting by
// type has to flip the order rather than leaving it as added.
await edit(1);
const t2 = rows()[1].querySelector(".shiptype");
t2.value = "Cargo Ship";
await fire(t2, "focusout");
await done(1);
const sortChip = (label) =>
  fleetCard().querySelectorAll(".qfilter .chip")
    ? [...fleetCard().querySelectorAll(".qfilter .chip")].find(
        (b) => b.textContent.trim() === label
      )
    : null;
check("a sort row appears once there are two ships", !!sortChip("Type"), "no Type chip");
check(
  "the tally follows a type being set",
  tally().includes("Cargo Ship ×1") && tally().includes("Clipper ×1"),
  tally()
);
await fire(sortChip("Name"));
check("by name", names().join(" | ") === "Bessie | The Seagull", names().join(" | "));
await fire(sortChip("Type"));
check(
  "by type — Cargo Ship before Clipper, so the order flips",
  names().join(" | ") === "The Seagull | Bessie",
  names().join(" | ")
);
// Still sorted by type, so the TOP row is now the ship added second. Editing
// it must reach that ship and not the one in stored position 0.
await edit(0);
check(
  "the top row edits the ship it shows, not the one it used to be",
  rows()[0].querySelector(".shipname")?.value === "The Seagull",
  rows()[0].querySelector(".shipname")?.value
);
await done(0);
await fire(sortChip("Where"));
check(
  "by where — Bessie loads at Ditchwater, the other has said nothing, so it's last",
  names().join(" | ") === "Bessie | The Seagull",
  names().join(" | ")
);
check(
  "the choice is remembered",
  localStorage.getItem("anno_fleet_sort") === "where",
  String(localStorage.getItem("anno_fleet_sort"))
);
await fire(sortChip("Added"));

// --- a ship you lost (build 85) -------------------------------------------
// Sunk by pirates: it stays on the list as a record, but it isn't part of the
// fleet any more — off the tally, at the bottom, and claiming nothing.
const header = () => fleetCard().querySelector(".hd .muted")?.textContent || "";
// Marking a ship lost moves its row to the bottom, so both the picking and the
// closing have to follow the ship rather than a fixed position.
const rowIdx = (name) =>
  rows().findIndex(
    (r) =>
      (r.querySelector(".shipsum b")?.textContent ?? r.querySelector(".shipname")?.value) === name
  );
const closeEditor = async () => {
  const open = rows().findIndex((r) => r.querySelector("input"));
  if (open >= 0) await done(open);
};
await pickFrom(rowIdx("Bessie"), ".shipdoing", "Destroyed");
await closeEditor();
check("it's saved as destroyed", stored()[0]?.doing === "Destroyed", JSON.stringify(stored()));
const lostRow = () => rows().find((r) => r.classList.contains("shiplost"));
check(
  "the row reads as lost",
  !!lostRow() && lostRow().querySelector(".shipjob")?.textContent.includes("☠"),
  rows().map((r) => r.className).join(" | ")
);
check(
  "a sunk ship claims no place and no cargo",
  !lostRow().querySelector(".shipwhere") && !lostRow().querySelector(".cargochip"),
  lostRow().querySelector(".shipsum")?.textContent
);
check(
  "…but its name and what it was are still there",
  ["Bessie", "Clipper"].every((t) => lostRow().querySelector(".shipsum")?.textContent.includes(t)),
  lostRow().querySelector(".shipsum")?.textContent
);
check(
  "it sinks to the bottom, though it was added first",
  names()[names().length - 1] === "Bessie",
  names().join(" | ")
);
check("it's off the type tally", !tally().includes("Clipper"), tally());
check(
  "and the count says what's left, and what isn't",
  /1 ship\b/.test(header()) && /1 lost/.test(header()),
  header()
);

// Marking one lost by mistake is undone by giving it any other job — the route
// and hold were kept, not thrown away.
await pickFrom(rowIdx("Bessie"), ".shipdoing", "Trade route");
await closeEditor();
check(
  "putting it back restores the route and the hold",
  names()[0] === "Bessie" &&
    rows()[0].querySelector(".shipwhere")?.textContent.includes("Ditchwater") &&
    rows()[0].querySelectorAll(".cargochip").length === 2,
  rows()[0].querySelector(".shipsum")?.textContent
);
check("and it's back on the tally", tally().includes("Clipper ×1"), tally());

// --- the one-tap ☠ (build 87) ---------------------------------------------
// Sinkings happen mid-session; opening the row and hunting the job menu is too
// much ceremony for "it's gone".
const skull = (name) =>
  [...rows()[rowIdx(name)].querySelectorAll("button")].find((b) => b.textContent.trim() === "☠");
check("every ship row has one", !!skull("Bessie") && !!skull("The Seagull"));
await fire(skull("Bessie"));
check(
  "one tap marks it lost, no editing",
  stored()[0]?.doing === "Destroyed" && !!rows()[rowIdx("Bessie")].classList.contains("shiplost"),
  JSON.stringify(stored()[0])
);
check("the button reads as pressed", skull("Bessie").classList.contains("on"));
await fire(skull("Bessie"));
check(
  "tapping again puts it back on its route, which is what the row was hiding",
  stored()[0]?.doing === "Trade route" &&
    rows()[rowIdx("Bessie")].querySelector(".shipwhere")?.textContent.includes("Ditchwater"),
  JSON.stringify(stored()[0])
);
// A ship with no route to go back to just comes back jobless.
await fire(skull("The Seagull"));
await fire(skull("The Seagull"));
check(
  "one with nothing to restore comes back with no job at all",
  !stored()[1]?.doing && !rows()[rowIdx("The Seagull")].classList.contains("shiplost"),
  JSON.stringify(stored()[1])
);

// --- sold, not sunk (build 88) --------------------------------------------
// Decommissioning leaves the fleet the same way, but it isn't a loss, so it
// counts apart and doesn't wear the skull.
await pickFrom(rowIdx("The Seagull"), ".shipdoing", "Decommissioned");
await closeEditor();
const retiredRow = () => rows()[rowIdx("The Seagull")];
check(
  "it's saved, and reads as off the fleet",
  stored()[1]?.doing === "Decommissioned" && retiredRow().classList.contains("shipgone"),
  JSON.stringify(stored()[1])
);
check(
  "…without the skull, which means lost",
  !retiredRow().classList.contains("shiplost") &&
    retiredRow().querySelector(".shipjob")?.textContent.includes("⚑"),
  retiredRow().querySelector(".shipjob")?.textContent
);
check(
  "it's off the tally too",
  !tally().includes("Cargo Ship"),
  tally()
);
check(
  "and counted apart from the ones you lost",
  /1 ship\b/.test(header()) && /1 retired/.test(header()) && !/lost/.test(header()),
  header()
);
check(
  "it sits at the bottom with the rest of the record",
  names()[names().length - 1] === "The Seagull",
  names().join(" | ")
);
// Both kinds gone at once: the count says which is which.
await fire(skull("Bessie"));
check(
  "one of each reads as one of each",
  /1 lost/.test(header()) && /1 retired/.test(header()) && /0 ships/.test(header()),
  header()
);
await fire(skull("Bessie"));

// --- filtering by status (build 91) ---------------------------------------
// "Show me the idle ones" is what a manifest gets asked. Give the two ships
// different jobs — one of them the new Patrol — and narrow to each in turn.
await pickFrom(0, ".shipdoing", "Patrol");
await done(0);
await pickFrom(1, ".shipdoing", "Idle");
await done(1);
const rowsFor = () => fleetCard().querySelectorAll(".qfilter");
const showChip = (label) =>
  [...(rowsFor()[rowsFor().length - 1]?.querySelectorAll(".chip") || [])].find((b) =>
    b.textContent.trim().startsWith(label)
  );
check("Patrol is one of the jobs on offer", !!showChip("Patrol"), "no Patrol chip");
check("a show row appears with two statuses in play", !!showChip("All"), "no All chip");
await fire(showChip("Patrol"));
check(
  "narrowing to Patrol leaves one ship",
  rows().length === 1 && names()[0] === "Bessie",
  names().join(" | ")
);
check(
  "the type tally still counts the whole fleet, not the filtered view",
  tally().includes("Cargo Ship ×1") && tally().includes("Clipper ×1"),
  tally()
);
// The usual reason a row stops matching is that you just changed its status —
// so the row you have open has to stay put rather than vanish under the tap.
await edit(0);
await pickFrom(0, ".shipdoing", "Idle");
check("the row you're editing stays on screen after its status changes", rows().length === 1);
await done(0);
check("…and drops out once you close it", rows().length === 0, String(rows().length));
// Nothing is on patrol any more, so the chips would ordinarily go — they stay
// while a filter is on, or the only way out of an empty list disappears.
check("the way back is still there", !!showChip("All") && !!fleetCard().querySelector(".linkbtn"));
await fire(fleetCard().querySelector(".linkbtn"));
check("show all brings both back", rows().length === 2, String(rows().length));
// Both idle now, so there is only one status and nothing to choose between.
check("the chips go away when every ship is doing the same thing", !showChip("All"));
await pickFrom(0, ".shipdoing", "— not saying");
await done(0);
check("ships with no status get their own chip", !!showChip("Not saying"), "no Not saying chip");

// --- losing one -----------------------------------------------------------
await fire([...rows()[0].querySelectorAll("button")].find((b) => b.textContent.trim() === "✕"));
await fire(document.querySelector('[role="dialog"] form button[type="button"]'));
check("saying no keeps it", rows().length === 2, String(rows().length));
await fire([...rows()[0].querySelectorAll("button")].find((b) => b.textContent.trim() === "✕"));
await fire(document.querySelector('[role="dialog"] form button[type="submit"]'));
check(
  "saying yes sinks it",
  rows().length === 1 && stored()[0]?.name === "The Seagull",
  JSON.stringify(stored())
);

await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["A", "B"]));
localStorage.setItem("anno_island_checks", JSON.stringify({
  A: [{ t: "Sheep Farm", done: true }], B: [{ t: "Framework Knitters", done: true }],
}));
localStorage.setItem("anno_ships", JSON.stringify([{ name: "Spare", type: "Schooner", doing: "Idle" }]));
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
await setValue(document.querySelector(".shipPlanner input"), "4:30");
check("shows planned route upkeep", document.querySelector(".shipment").textContent.includes("15 gold/min"));
const preview = document.querySelector(".shipLoad")?.textContent || "";
check("preview assigns the idle schooner 9 tonnes of wool", preview.includes("Spare") && preview.includes("9 t per lap"), preview);
await fire($(".shipPlanner button").find(b => b.textContent === "Set up route"));
const orders = () => document.querySelector(".portOrders")?.textContent || "";
check("guided setup repeats the cargo preview at the measured interval",
  orders().includes("Send every 4 min 30 sec") && orders().includes("Load 9 t") && orders().includes("Unload 9 t") &&
  orders().includes("Keep 0 t") && orders().includes("Keep 9 t") && orders().includes("Wool 9 t in stock"),orders());
await setValue(document.querySelector('input[aria-label="Reserve minutes"]'), "6");
check("custom reserve uses destination consumption without changing the load",
  orders().includes("Keep 12 t") && orders().includes("Load 9 t"), orders());
await setValue(document.querySelector('input[aria-label="Estimated lap from A to B"]'), "");
check("no invented departure time without an estimate",!orders());
await setValue(document.querySelector('input[aria-label="Estimated lap from A to B"]'), "4:30");
check("preview does not edit fleet or links", stored()[0].doing === "Idle" && !JSON.parse(localStorage.getItem("anno_island_links") || "[]").length);

await act(async () => app.unmount());
app = await mount();
check("fleet skips the hidden cargo planner", !document.querySelector(".shipPlanner"));
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
check("lap estimate survives returning to Ships", document.querySelector(".shipPlanner input").value === "4:30");

await fire($(".shipsView nav button").find(b => b.textContent === "Route setup"));
check("route setup restores the reserve and lap",orders().includes("Keep 12 t") && orders().includes("Load 9 t"),orders());

// Reuse the same schooner on the way home. At 4:30, 4 Wood/min
// takes 18 t and the opposite 2 Wool/min takes 9 t.
await act(async () => app.unmount());
localStorage.setItem("anno_island_checks", JSON.stringify({
  A: [{t:"Sheep Farm",done:true},{t:"Sawmill",done:true}],
  B: [{t:"Framework Knitters",done:true},{t:"Lumberjack's Hut",done:true}],
}));
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
const round = document.querySelector(".shipLoad")?.textContent || "";
check("one ship carries both directions", $(".shipLoad").length===1 && round.includes("9 t per lap") &&
  round.includes("18 t per lap") && round.includes("Return"),round);
await fire($(".shipsView nav button").find(b => b.textContent === "Route setup"));
check("both ports unload before reloading",orders().includes("Unload 9 t") && orders().includes("Load 18 t") &&
  orders().includes("Unload 18 t") && orders().includes("Load 9 t") && !orders().includes("Return empty"),orders());
const fleetButton = text => $(".fleetChecklist button").find(b => b.textContent.startsWith(text));
const fleetTick = () => document.querySelector('.fleetChecklist [role="checkbox"]');
const fleetQuests = () => JSON.parse(localStorage.getItem("anno_quests") || "[]").filter(q=>q.fleet);
await fire(fleetButton("Apply as tasks"));
check("apply queues an open task without pretending the ship has sailed",
  fleetQuests().length===1 && !fleetQuests()[0].done && stored()[0].doing==="Idle" &&
  fleetQuests()[0].note.includes("Wood 18 t") && fleetQuests()[0].note.includes("Wool 9 t"));
await act(async () => app.unmount());
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
check("pending orders survive reload and cannot be duplicated", fleetTick() && !fleetButton("Apply as tasks"));
await fire(fleetTick());
check("in-game confirmation records outbound and return without inventing a lap",
  stored()[0].cargo?.[0]===(stored()[0].from==="A" ? "Wool" : "Wood") &&
  stored()[0].returnCargo?.[0]===(stored()[0].to==="A" ? "Wool" : "Wood") &&
  !stored()[0].rt && fleetQuests()[0].done,
  JSON.stringify(stored()));
await fire(fleetTick());
check("unticking restores the former assignment",stored()[0].doing==="Idle" && !stored()[0].cargo);
await fire(fleetTick());
await act(async () => app.unmount());
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
await fire(fleetButton("Undo fleet plan"));
check("undo restores the ship and removes only the fleet batch across reload",
  !fleetQuests().length && stored()[0].doing==="Idle" && !stored()[0].returnCargo);
await act(async () => app.unmount());
localStorage.setItem("anno_ships","[]");
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
await fire(fleetButton("Apply as tasks"));
check("no existing fleet still produces a build task", !stored().length && fleetQuests()[0].t.includes("Build or buy and assign Cargo Ship #1"));
await fire(fleetButton("Log as bought"));
check("buying adds an idle hull and leaves its route pending",stored()[0].bought && stored()[0].doing==="Idle" &&
  !stored()[0].from && !fleetQuests()[0].done && fleetQuests()[0].t.includes("(bought)"));
await act(async () => app.unmount());
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
await fire(fleetButton("Undo purchase"));
check("a purchase can be undone across reload", !stored().length && fleetQuests()[0].t.startsWith("Build or buy"));
await fire(fleetButton("Log as bought"));
await fire(fleetTick());
check("assignment reuses the purchased hull",stored().length===1 && stored()[0].bought &&
  stored()[0].doing==="Trade route" && !!stored()[0].cargo && fleetQuests()[0].done);
await fire(fleetButton("Undo fleet plan"));
check("undoing assignments keeps a purchased ship idle",stored().length===1 && stored()[0].doing==="Idle" &&
  stored()[0].bought && !fleetQuests().length);
await act(async () => app.unmount());
localStorage.setItem("anno_ships","[]");
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
await fire(fleetButton("Apply as tasks"));
await fire(fleetTick());
check("only a confirmed build creates a ship", stored().length===1 && stored()[0].name==="Cargo Ship #1");
await fire(fleetButton("Undo fleet plan"));
check("undo removes the confirmed new hull", !stored().length && !fleetQuests().length);
// At 180 minutes the larger direction needs 720 t, or 15 slots
// across three six-slot Cargo Ships. Confirming one leaves two pending.
await setValue(document.querySelector(".shipPlanner input"), "180");
await fire(fleetButton("Apply as tasks"));
check("a grouped load creates separate named builds",fleetQuests().length===3 &&
  new Set(fleetQuests().map(q=>q.fleet.after.name)).size===3 && stored().length===0);
await fire(fleetTick());
check("partial builds only count confirmed hulls",stored().length===1 && fleetQuests().filter(q=>!q.done).length===2);
await fire(fleetButton("Undo fleet plan"));
check("one undo clears confirmed and pending builds",!stored().length && !fleetQuests().length);
await setValue(document.querySelector(".shipPlanner input"), "4:30");
await fire(fleetButton("Apply as tasks"));
await fire(fleetTick());
await act(async () => app.unmount());
localStorage.setItem("anno_ships", JSON.stringify([{...stored()[0], items:["Later edit"]}]));
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Cargo planner"));
check("batch undo protects later ship edits",fleetButton("Undo fleet plan").disabled && fleetTick().disabled);
await fire(fleetButton("Finish plan"));
check("finishing leaves edits and the completed task in place",stored()[0].items[0]==="Later edit" &&
  JSON.parse(localStorage.getItem("anno_quests")).some(q=>q.done && q.t.includes("Build or buy and assign Cargo Ship #1") && !q.fleet));
localStorage.setItem("anno_ships", JSON.stringify([{ name: "Spare", type: "Schooner", doing: "Idle" }]));
await act(async () => app.unmount());
localStorage.setItem("anno_island_setups", JSON.stringify({
  A:{distribution:{enabled:true,extras:[]},traderStops:[{to:"B",trader:"ketema"}]},
}));
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent === "Route setup"));
check("final stop sells only the remaining outbound load",orders().includes("Emperor Ketema") &&
  orders().includes("Slot 1 · Sell remaining Wool") && orders().includes("Slot 2 · Keep Wood aboard for A") &&
  !orders().includes("Sell remaining Wood"),orders());
localStorage.removeItem("anno_island_setups");
localStorage.setItem("anno_island_checks", JSON.stringify({
  A: [{ t: "Sheep Farm", done: true }], B: [{ t: "Framework Knitters", done: true }],
}));

// Assign a new ship without opening Fleet or entering a name.
await act(async () => app.unmount());
localStorage.setItem("anno_island_links", JSON.stringify(["Rum","Wool","Fish"].map(good=>({from:"A",to:"B",good}))));
localStorage.setItem("anno_ships","[]");
app = await mount();
const addByType = () => document.querySelector('[aria-label="Add ship by type from A to B"]');
check("unassigned goods have one short warning and an inline action",addByType() &&
  !legs()[0].textContent.includes("linked but") && !legs()[0].textContent.includes("Manage ships") &&
  legs()[0].textContent.includes("No ship"));
const addSchooner = async () => {
  await fire(addByType());
  await fire($(".ddpop .ddopt").find(b=>b.textContent.startsWith("Schooner")));
};
await addSchooner();
check("a type-only ship fills two slots and stays on the route", stored().length===1 &&
  stored()[0].name==="Schooner #1" && stored()[0].doing==="Trade route" &&
  stored()[0].from==="A" && stored()[0].to==="B" && stored()[0].cargo.length===2 && !!addByType());
await addSchooner();
check("another ship takes only the remaining good", stored()[1].name==="Schooner #2" &&
  stored()[1].cargo.length===1 && stored().flatMap(s=>s.cargo).sort().join()==="Fish,Rum,Wool" &&
  !addByType() && !legs()[0].textContent.includes("No ship"));

// The route shortcut must never replace an existing assignment or saved time.
await act(async () => app.unmount());
localStorage.setItem("anno_island_links", JSON.stringify([{ from: "A", to: "B", good: "Wool" }]));
localStorage.setItem("anno_ships", JSON.stringify([
  { name: "Timed", doing: "Idle", rt: 3 },
  { name: "Spare", type: "Schooner", doing: "Idle" },
  { name: "Busy", doing: "Patrol" },
  { name: "Stored", from: "B", doing: "Idle" },
]));
app = await mount();
const current = () => $(".shipsView nav button[aria-pressed=true]")[0]?.textContent;
check("routes open first when a shipment needs a ship", current()?.startsWith("Trade routes"));
const search = $(".routeTools input")[0];
await setValue(search, "cotton");
check("route search hides other goods", !legs().length);
await setValue(search, "wOoL");
check("cargo search ignores case", legs().length === 1);
await fire($(".carrierTools .ddbtn")[0]);
const available = $(".ddpop .ddopt");
check("adding by type is available alongside unused ships", !!addByType());
check("only an unused ship is offered", available.length === 1 && available[0].textContent.includes("Spare"));
await fire(available[0]);
check("choosing a carrier is a preview", stored()[1].doing === "Idle");
await fire($(".carrierTools button").find(b => b.textContent === "Assign ship"));
const assigned = stored()[1];
check("assigning transfers the linked cargo to the chosen ship",
  assigned.doing === "Trade route" && assigned.from === "A" && assigned.to === "B" &&
  assigned.cargo.join() === "Wool" && stored()[0].rt === 3 && stored()[3].from === "B");
await fire($(".routeship")[0]);
check("the ship opens in Fleet", current()?.startsWith("Fleet") && $(".shipname")[0]?.value === "Spare");
await fire($(".shipEditor button").find(b => b.textContent === "Back to routes"));
check("return preserves the route search", current()?.startsWith("Trade routes") && search.value === "wOoL");
await fire($(".shipsView nav button")[0]);
await setValue($(".fleetSearch")[0], "wool");
check("fleet search can find a ship by cargo", rows().length === 1 && names()[0] === "Spare");

await act(async () => app.unmount());
localStorage.setItem("anno_ships", JSON.stringify([
  { ...assigned, name: "Big", type: "Clipper", rt: 5 },
  { name: "Spare", type: "Schooner", doing: "Idle" },
]));
app = await mount();
await fire($(".shipsView nav button").find(b => b.textContent.startsWith("Trade routes")));
check("planned load shows both limits", legs()[0].textContent.includes("10 t/lap · 5% by weight · 1/4 slots"), legs()[0].textContent);
check("a cheaper ship needs a timed trial", notes().some(t => /Spare.*50:00.*160 gold/.test(t)), notes().join(" | "));
check("suggesting a ship leaves it idle", stored()[1].doing === "Idle");

await act(async()=>app.unmount()); localStorage.clear();
localStorage.setItem("anno_islands",JSON.stringify(["Home","Town"]));
localStorage.setItem("anno_island_regions",JSON.stringify({Home:"ow",Town:"ow"}));
localStorage.setItem("anno_island_pop",JSON.stringify({Town:{farmers:200}}));
localStorage.setItem("anno_ships",JSON.stringify([{name:"Bessie",type:"Clipper",from:"Home",to:"Town",doing:"Trade route",cargo:["Fish","Timber"]}]));
app=await mount();
check("reminder names the ship and its cargo", reminder()?.textContent.includes("Bessie") && reminder().textContent.includes("Fish") && !reminder().textContent.includes("Timber"));
await fire(reminder().querySelector("summary"));
const previous = reminder().querySelector('input[aria-label="Bessie previous drop"]');
const latest = reminder().querySelector('input[aria-label="Bessie latest drop"]');
const record = reminder().querySelector("button");
await setValue(previous, "4:30");
check("one drop leaves the trip pending", record.disabled && !stored()[0].rt);
await setValue(latest, "5");
check("reversed ages cannot be saved", record.disabled);
await setValue(latest, "0:60");
check("invalid seconds cannot be saved", record.disabled);
await setValue(latest, "1:15");
check("the preview subtracts the latest age", record.textContent.includes("3.25"));
await setValue(latest, "0");
await fire(record);
check("a drop just now is valid and clears the reminder", stored()[0].rt === 4.5 && !reminder());
await fire(lapChip());
await fire(document.querySelector('.laptime button[title^="Forget"]'));
check("clearing a trip restores the prompt", !!reminder());
await setValue(reminder().querySelector('[aria-label="Bessie oldest drop"]'),"97");
await setValue(reminder().querySelector('[aria-label="Bessie previous drop"]'),"54");
await setValue(reminder().querySelector('[aria-label="Bessie latest drop"]'),"5");
await fire(reminder().querySelector("button"));
check("three observations save the average and both intervals",stored()[0].rt===46 && stored()[0].laps.join()==="43,49");

await act(async()=>app.unmount());
localStorage.setItem("anno_island_checks",JSON.stringify({Home:[{t:"Fishery",done:true},{t:"Sawmill",done:true}]}));
localStorage.setItem("anno_ships",JSON.stringify([
  {name:"Rio Grande",type:"Clipper",from:"Home",to:"Town",doing:"Trade route",cargo:["Fish"]},
  {name:"Ganges",type:"Clipper",from:"Home",to:"Town",doing:"Trade route",cargo:["Timber","Wood"]},
]));
app=await mount();
const manifest=name=>document.querySelector('.carrierPair[aria-label="'+name+'"]');
check("cargo is grouped by hull with timing for each ship",
  manifest("Rio Grande")?.textContent.includes("Fish") && !manifest("Rio Grande").textContent.includes("Wood") &&
  manifest("Rio Grande").textContent.includes("+ Time") && manifest("Ganges").textContent.includes("+ Time"));
check("plain supply states come before rates",manifest("Ganges").textContent.includes("No surplus") &&
  manifest("Ganges").textContent.includes("For storage") && !manifest("Ganges").textContent.includes("t/min"));
await fire($(".routeBoard button").find(b=>b.textContent==="Show rates"));
check("rates and optional timing are available together",manifest("Ganges").textContent.includes("t/min") &&
  manifest("Ganges").textContent.includes("+ Time"));

await act(async()=>app.unmount());
localStorage.clear();
localStorage.setItem("anno_islands",JSON.stringify(["Manchester","Manola","St Matthew"]));
localStorage.setItem("anno_island_regions",JSON.stringify({Manchester:"ow",Manola:"nw","St Matthew":"nw"}));
localStorage.setItem("anno_island_pop",JSON.stringify({Manola:{jornaleros:100}}));
localStorage.setItem("anno_island_links",JSON.stringify([{from:"Manchester",to:"Manola",good:"Work Clothes"}]));
localStorage.setItem("anno_ships",JSON.stringify([{name:"New World",type:"Schooner",doing:"Trade route",
  from:"Manchester",via:["Manola"],to:"St Matthew",cargo:["Work Clothes"],rt:46}]));
app=await mount();
const stopTime=to=>document.querySelector('.routeleg[aria-label="Manchester → '+to+'"] .laptime');
check("both stops show the same round trip without a No flags label",
  ["Manola","St Matthew"].every(to=>stopTime(to)?.textContent.includes("46 min round trip")) &&
  !legs().some(l=>l.textContent.includes("No flags")));
await fire(stopTime("Manola"));
await setValue(document.querySelector(".laptime input"),"42");
await fire(document.querySelector('.laptime button[title="Save this lap time"]'));
check("editing an intermediate stop updates one hull and both times",stored().length===1 &&
  stored()[0].rt===42 && ["Manola","St Matthew"].every(to=>stopTime(to)?.textContent.includes("42 min")));
await act(async()=>app.unmount());
let bad = 0;
for (const x of results) {
  console.log(`${x.ok ? "ok  " : "FAIL"} - ${x.name}${x.ok || !x.detail ? "" : "  << " + x.detail}`);
  if (!x.ok) bad++;
}
if (bad) {
  console.error(`\n${bad} check(s) failed`);
  process.exit(1);
}
console.log("\nFLEET LIST VERIFIED");
