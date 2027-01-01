// Waiting tasks (builds 61/66): renders the real quest tracker in jsdom and
// drives it the way a player does — tap ⏳, name what you're stuck on, tick the
// blocker off.
//
// store-games.test.mjs already proves the ordering rules against the store.
// What this adds is the wiring: that ⏳ actually parks the row, that the box
// offers the other tasks, that naming one shows the link on BOTH rows, and
// that ticking the blocker really does put the parked task back on top.
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");

execSync("npx tsc -p tests/tsconfig.quests.json", { cwd: root, stdio: "inherit" });

// tsc checks the @/* alias but emits the specifier verbatim; resolve it here.
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return resolve.call(this, req.startsWith("@/") ? path.join(out, req.slice(2)) : req, ...rest);
};

const dom = new JSDOM("<!doctype html><div id=root></div>", { url: "https://x.test/" });
global.IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no layout, so it ships no scrollIntoView — the ⛓ blocker picker is
// a real Dropdown and calls it when the menu opens.
dom.window.Element.prototype.scrollIntoView = function () {};
(await import("./radix-env.mjs")).radixEnv(dom);
global.window = dom.window;
global.HTMLDetailsElement = dom.window.HTMLDetailsElement;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
global.localStorage = dom.window.localStorage;
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;

// Three ordinary tasks, in the order the player put them in.
const seed = (t) => ({ t, done: false, added: 1, sess: 0 });
localStorage.setItem(
  "anno_quests",
  JSON.stringify([seed("Build a brickworks"), seed("Raise the basilica"), seed("Plant an orchard")])
);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { offered: suggested, type: typeBuilding } = (await import("./radix-env.mjs")).suggestTools(dom, act);
const S = await import(path.join(out, "lib/store.js"));
const E = await import(path.join(out, "lib/engine.js"));
const TV = await import(path.join(out, "components/TrackerView.js"));
const TrackerView = TV.TrackerView ?? TV.default?.TrackerView;

const r = createRoot(document.getElementById("root"));
await act(async () => {
  r.render(
    React.createElement(
      S.AppProviders,
      null,
      React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })
    )
  );
});

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const $ = (sel) => [...document.querySelectorAll(sel)];
const openRows = () => $("#questList .questrow:not(.waiting):not(.done)");
const waitRows = () => $("#questList .questrow.waiting");
const rowText = (el) => (el.textContent || "").trim();
const fire = async (el, type) => {
  await act(async () => {
    el.dispatchEvent(
      new dom.window[type === "focusout" ? "FocusEvent" : "MouseEvent"](type, { bubbles: true })
    );
  });
};
// The one button in a row whose glyph is `g` (Resume unblock, ✕ remove).
const btn = (row, g) => [...row.querySelectorAll("button")].find((b) => b.textContent.trim() === g);
// ⏳ on an open row is a menu (build 73): park it plainly, or park it AND say
// what for — a good you're short of, or a stretch of time.
const wait = async (row, label) => {
  if (!row.querySelector(".qpark")) await fire(row.querySelector(".qmore"), "click");
  await fire(row.querySelector(".qpark"), "click");
  const opt = [...document.querySelectorAll(".ddpop .ddopt")].find(
    (el) => el.textContent.trim() === label
  );
  if (!opt) throw new Error(`no ⏳ option "${label}"`);
  await fire(opt, "click");
};
const PARK = "⏳ Park it — I'll say why later";
const rowFor = (t) => openRows().find((el) => rowText(el).startsWith(t));
// Build 171: an open row shows the tick, ⏳ and ⋯ — the rest (reorder, wait
// for, island, timer, skip, wiki, ✕) waits behind ⋯. Open it before reaching in.
const more = async (t) => {
  const b = rowFor(t)?.querySelector(".qmore");
  if (b && b.getAttribute("aria-expanded") !== "true") await fire(b, "click");
};

const openWaiting = async () => {
  const toggle = document.querySelector('#waitingTasks button[aria-expanded="false"]');
  if (toggle) await fire(toggle, "click");
};
const chooseFocus = async label => {
  await fire(document.querySelector('[aria-label="Task focus"]'), "click");
  await fire($(".ddpop .ddopt").find(el => el.textContent.trim() === label), "click");
};
const highlighted = () => openRows().filter(el => el.dataset.focused === "true");
const overview = () => document.querySelector('[aria-label="Next step"]');
const switchSection = async (root, section) => act(async () => {
  root.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section, go: () => {} })));
});
const originalOrder = localStorage.getItem("anno_quests");
await chooseFocus("Personal");
check("highlights every personal task", highlighted().length === 3);
await chooseFocus("Growth");
check("no matches keeps all tasks in order without a stray recommendation",
  !highlighted().length && !document.querySelector(".taskPriority") && openRows().length === 3);
await switchSection(r, "overview");
check("overview explains an empty focus", overview().textContent.includes("No ready tasks"));
await chooseFocus("No focus");
await fire(btn(overview(), "Something else"), "click");
check("previewing another task preserves order", overview().textContent.includes("Raise the basilica") &&
  originalOrder === localStorage.getItem("anno_quests"));
await switchSection(r, "tasks");
// --- the list starts as the player left it -------------------------------
check("three open tasks, in order", openRows().length === 3, String(openRows().length));
check("nothing parked yet", $(".waitblk").length === 0);

// --- ⏳ parks the middle one ---------------------------------------------
await wait(rowFor("Raise the basilica"), PARK);
check("waiting details start folded", !waitRows().length && !!document.querySelector("#waitingTasks"));
await openWaiting();
check(
  "⏳ moves it out of the open list",
  openRows().length === 2 && !openRows().some((el) => rowText(el).startsWith("Raise the basilica")),
  openRows().map(rowText).join(" | ")
);
check(
  "…and into the waiting block, counted",
  waitRows().length === 1 && $(".waitblk")[0].textContent.includes("1 waiting"),
  $(".waitblk")[0]?.textContent?.slice(0, 40)
);
check(
  "the rest keep their order",
  openRows()
    .map((el) => rowText(el).split("\n")[0])
    .join(" | ")
    .startsWith("Build a brickworks"),
  openRows().map(rowText).join(" | ")
);

// Search existing tasks, or explicitly create a new prerequisite.
const openPicker = async (row = 0) => {
  await fire(waitRows()[row].querySelector(".taskWait"), "click");
  return $(".dependencyOption").map(el => el.textContent.trim());
};
const closePicker = async () => {
  await fire(document.querySelector('.taskWait[aria-expanded="true"]'), "click");
};
const pickBlocker = async (label, row = 0) => {
  await openPicker(row);
  const opt = $(".dependencyOption").find(el => el.textContent.trim() === label);
  if (!opt) throw new Error(`no blocker option "${label}"`);
  await fire(opt, "click");
};
const offered = await openPicker();
check(
  "every other unfinished task is offered",
  offered.length === 2 &&
    offered.includes("Build a brickworks") &&
    offered.includes("Plant an orchard"),
  offered.join(" | ")
);
check("it isn't offered as its own blocker", !offered.includes("Raise the basilica"));
await closePicker();

// --- picking one links the two -------------------------------------------
await pickBlocker("Build a brickworks");
check(
  "the parked row shows the link",
  waitRows()[0].querySelector(".wqchip")?.textContent.includes("Build a brickworks"),
  waitRows()[0].querySelector(".wqchip")?.textContent
);
await more("Build a brickworks");
check(
  "the blocker's row says what frees up",
  rowFor("Build a brickworks")?.querySelector(".qdep")?.textContent.includes("1 task queued behind"),
  rowFor("Build a brickworks")?.querySelector(".qdep")?.textContent
);
// M14 stage 2b: a link is saved as the blocking task's ID, not its text.
const savedLinks = (text) => {
  const qs = JSON.parse(localStorage.getItem("anno_quests") || "[]");
  const name = new Map(qs.map((q) => [q.id, q.t]));
  const q = qs.find((x) => x.t === text);
  return { names: (q?.wb || []).map((b) => name.get(b)).join("|"), wq: q?.wq, w: q?.w };
};
check(
  "the link is saved — by the blocker's id, no text",
  savedLinks("Raise the basilica").names === "Build a brickworks" && !savedLinks("Raise the basilica").wq,
  String(localStorage.getItem("anno_quests"))
);

// --- a second blocker: it waits for BOTH (build 70) -----------------------
await pickBlocker("Plant an orchard");
check(
  "both blockers show on the parked row",
  waitRows()[0].querySelectorAll(".wqchip").length === 2 &&
    [...waitRows()[0].querySelectorAll(".wqchip")]
      .map((el) => el.textContent)
      .join(" ")
      .includes("Plant an orchard"),
  [...waitRows()[0].querySelectorAll(".wqchip")].map((el) => el.textContent.trim()).join(" | ")
);
check(
  "both are saved",
  savedLinks("Raise the basilica").names === "Build a brickworks|Plant an orchard",
  String(localStorage.getItem("anno_quests"))
);
await more("Build a brickworks");
const brickCount = rowFor("Build a brickworks")?.querySelector(".qdep")?.textContent;
await more("Plant an orchard");
check(
  "each blocker's row counts it",
  brickCount?.includes("1 task queued") &&
    rowFor("Plant an orchard")?.querySelector(".qdep")?.textContent.includes("1 task queued"),
  rowFor("Plant an orchard")?.querySelector(".qdep")?.textContent
);
check("already linked tasks are hidden, creation stays available", (await openPicker()).length === 0);
await closePicker();

// Ticking only ONE of them leaves the task parked, minus that blocker.
await fire(rowFor("Plant an orchard").querySelector("[role=checkbox]"), "click");
check(
  "one down, still waiting",
  waitRows().length === 1 && rowText(waitRows()[0]).startsWith("Raise the basilica"),
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
check(
  "…and the finished one is off its list",
  waitRows()[0].querySelectorAll(".wqchip").length === 1 &&
    waitRows()[0].querySelector(".wqchip").textContent.includes("Build a brickworks"),
  [...waitRows()[0].querySelectorAll(".wqchip")].map((el) => el.textContent.trim()).join(" | ")
);

// --- ticking the LAST blocker frees it -----------------------------------
await fire(rowFor("Build a brickworks").querySelector("[role=checkbox]"), "click");
check(
  "the parked task comes back at the top",
  rowText(openRows()[0]).startsWith("Raise the basilica"),
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
check("nothing is left waiting", $(".waitblk").length === 0);
check(
  "and both blockers are in the completed fold",
  document.querySelector(".doneblk")?.textContent.includes("2 completed"),
  document.querySelector(".doneblk")?.textContent?.slice(0, 40)
);
check(
  "it says why it came back — same treatment as a rung timer",
  openRows()[0].querySelector(".qrang")?.textContent.includes("unblocked"),
  openRows()[0].querySelector(".qrang")?.textContent
);
check(
  "…and that is what got saved",
  !!localStorage.getItem("anno_quests")?.includes('"wr":"deps"'),
  String(localStorage.getItem("anno_quests"))
);
await fire(openRows()[0].querySelector(".qrang"), "click");

// --- free text is still just a note --------------------------------------
// Both of the other tasks went into the completed fold above, so this one
// carries the rest of the run.
await wait(rowFor("Raise the basilica"), PARK);
const box2 = waitRows()[0].querySelector(".wnote");
box2.value = "marble";
await fire(box2, "focusout");
check(
  "a note that names no task stays a note",
  !waitRows()[0].querySelector(".wqchip") &&
    waitRows()[0].querySelector(".wnote")?.value === "marble",
  waitRows()[0].querySelector(".wnote")?.value
);
// --- a wait is usually for a material (build 71) --------------------------
const waitBox = waitRows()[0].querySelector(".wnote");
const goods = [...(await suggested(waitBox, "bri")), ...(await suggested(waitBox, "timb"))];
check(
  "the box suggests the game's goods",
  goods.includes("Bricks") && goods.includes("Timber"),
  goods.join(" | ")
);
waitBox.value = "Bricks";
await fire(waitBox, "focusout");
check(
  "a material wait shows its picture",
  !!waitRows()[0].querySelector("img.gicon"),
  waitRows()[0].querySelector(".wnote")?.value
);
check(
  "…and it is still just a note, not a blocker",
  !waitRows()[0].querySelector(".wqchip") &&
    JSON.parse(localStorage.getItem("anno_quests") || "[]").some((q) => q.wn === "Bricks"),
  String(localStorage.getItem("anno_quests"))
);
// Put the note back for the timer checks below.
waitBox.value = "marble";
await fire(waitBox, "focusout");

check(
  "and nothing claims to be queued behind anything",
  $(".qdep").length === 0,
  $(".qdep").map((el) => el.textContent).join(" | ")
);

// --- a timer is the third kind of wait (build 68) -------------------------
// The orchard is still parked with its "marble" note; put it on the clock too.
const pick = waitRows()[0].querySelector(".tpick");
check("a parked row offers a timer", !!pick);
await fire(pick, "click");
const tenMin = [...document.querySelectorAll(".ddpop .ddopt")].find(
  (o) => o.textContent.trim() === "10 min"
);
await fire(tenMin, "click");
check(
  "picking a length starts a countdown on the row",
  /^⏱ (9|10):\d\d$/.test(waitRows()[0].querySelector(".qtimer")?.textContent.trim() || ""),
  waitRows()[0].querySelector(".qtimer")?.textContent
);
check(
  "the note it was already waiting on is untouched",
  waitRows()[0].querySelector(".wnote")?.value === "marble",
  waitRows()[0].querySelector(".wnote")?.value
);
const saved = JSON.parse(localStorage.getItem("anno_quests") || "[]");
const orchard = saved.find((q) => q.t === "Raise the basilica");
check(
  "the deadline is saved, ~10 minutes out",
  Math.abs(orchard?.wt - (Date.now() + 600000)) < 5000,
  String(orchard?.wt && orchard.wt - Date.now())
);

// --- Resume still works by hand -----------------------------------------------
await fire(btn(waitRows()[0], "Resume"), "click");
check(
  "Resume brings it back to the top",
  $(".waitblk").length === 0 && rowText(openRows()[0]).startsWith("Raise the basilica"),
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
check(
  "…and calls the timer off with it",
  !JSON.parse(localStorage.getItem("anno_quests") || "[]").some((q) => q.wt),
  localStorage.getItem("anno_quests")
);

// --- a timer that ran out while the app was shut --------------------------
// Rather than wait ten minutes, seed a deadline in the past and mount the app
// again: the task should be open, at the top, wearing the ⏰ mark.
localStorage.setItem(
  "anno_quests",
  JSON.stringify([
    { t: "Build a brickworks", done: false, added: 1, sess: 0 },
    { t: "Ship guns to Manola", done: false, added: 1, sess: 0, w: true, wt: Date.now() - 1000 },
  ])
);
await act(async () => r.unmount());
document.getElementById("root").innerHTML = "";
const r2 = createRoot(document.getElementById("root"));
await act(async () => {
  r2.render(
    React.createElement(
      S.AppProviders,
      null,
      React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })
    )
  );
});
check(
  "a timer that rang while you were away frees its task, at the top",
  $(".waitblk").length === 0 && rowText(openRows()[0]).startsWith("Ship guns to Manola"),
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
check(
  "…and says so, so you know why it moved",
  openRows()[0].querySelector(".qrang")?.textContent.includes("time"),
  openRows()[0].querySelector(".qrang")?.textContent
);
await fire(openRows()[0].querySelector(".qrang"), "click");
check(
  "tapping the mark clears it",
  !$(".qrang").length && rowText(openRows()[0]).startsWith("Ship guns to Manola"),
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);

// --- and one that runs out while you're looking at it ---------------------
// The real promise of the feature: nobody has to come back and unpark it. Two
// seconds of real clock, seeded through storage because the menu's shortest
// offer is a minute.
localStorage.setItem(
  "anno_quests",
  JSON.stringify([
    { t: "Build a brickworks", done: false, added: 1, sess: 0 },
    { t: "Sail to La Isla", done: false, added: 1, sess: 0, w: true, wt: Date.now() + 1500 },
  ])
);
await act(async () => r2.unmount());
document.getElementById("root").innerHTML = "";
const r3 = createRoot(document.getElementById("root"));
await act(async () => {
  r3.render(
    React.createElement(
      S.AppProviders,
      null,
      React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })
    )
  );
});
await openWaiting();
check(
  "it starts out parked, counting down",
  waitRows().length === 1 && !!waitRows()[0].querySelector(".qtimer"),
  waitRows()[0]?.querySelector(".qtimer")?.textContent
);
await act(async () => {
  await new Promise((res) => setTimeout(res, 2200));
});
check(
  "when the clock runs out it frees itself, no tap needed",
  $(".waitblk").length === 0 && rowText(openRows()[0]).startsWith("Sail to La Isla"),
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
check(
  "…and it's saved that way",
  !!localStorage.getItem("anno_quests")?.includes('"wr":"timer"'),
  String(localStorage.getItem("anno_quests"))
);

// --- ⛓ straight from an open row (build 70) -------------------------------
// The old way in was: press ⏳, then find the box on the parked row. Now the
// picker sits on the open row and parks the task for you.
await more("Build a brickworks");
const target = rowFor("Build a brickworks");
await fire(target.querySelector(".bpick"), "click");
const opt = $(".dependencyOption").find((el) => el.textContent.trim().startsWith("Sail to La Isla"));
await fire(opt, "click");
check(
  "⛓ on an open row parks it behind the task you pick",
  waitRows().length === 1 &&
    rowText(waitRows()[0]).startsWith("Build a brickworks") &&
    waitRows()[0].querySelector(".wqchip")?.textContent.includes("Sail to La Isla"),
  waitRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
await more("Sail to La Isla");
check(
  "…and the blocker's row says so",
  rowFor("Sail to La Isla")?.querySelector(".qdep")?.textContent.includes("1 task queued behind"),
  rowFor("Sail to La Isla")?.querySelector(".qdep")?.textContent
);

await fire(rowFor("Sail to La Isla").querySelector(".qmore"), "click");
// --- and the rest of "waiting on" from an open row (build 73) --------------
// Same complaint as ⛓ had: you shouldn't have to demote a task before you can
// say what it's stuck on. The ⏳ menu answers it where the task already is.
{
  const r = rowFor("Sail to La Isla");
  check("the closed task row offers completion, move to end and details", r.querySelectorAll("button:not(.qrang)").length === 3 && !!r.querySelector(".taskLater") &&
    r.querySelector("[role=checkbox]") && r.querySelector(".qmore") && !r.querySelector(".qpark"));
}
await more("Sail to La Isla");
const isle = rowFor("Sail to La Isla");
check("details offer all three moves, holding and timers", isle.querySelectorAll(".qmove").length === 3 &&
  !!isle.querySelector(".taskLater svg") && !!isle.querySelector(".qpark") && !!isle.querySelector(".tpick"));
await fire(isle.querySelector(".qpark"), "click");
const offers = [...document.querySelectorAll(".ddpop .ddopt")].map((el) => el.textContent.trim());
check(
  "⏳ offers goods, not just 'park it'",
  offers.includes(PARK) && offers.includes("Bricks"),
  `${offers.length} offered`
);
check(
  "…and doesn't repeat the timer, which has its own ⏱ on the row",
  !offers.includes("10 min") && !!isle.querySelector(".tpick"),
  offers.filter((o) => o.endsWith("min")).join(" | ")
);
const bricks = [...document.querySelectorAll(".ddpop .ddopt")].find(
  (el) => el.textContent.trim() === "Bricks"
);
await fire(bricks, "click");
check(
  "naming a good from the open list parks the task with that note",
  waitRows().some(
    (el) => rowText(el).startsWith("Sail to La Isla") && el.querySelector(".wnote")?.value === "Bricks"
  ),
  waitRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
check(
  "…picture and all, exactly as if it had been typed on the parked row",
  !!waitRows()
    .find((el) => rowText(el).startsWith("Sail to La Isla"))
    ?.querySelector("img.gicon"),
  String(waitRows().length)
);
check(
  "…and it's saved as a note, not a blocker",
  JSON.parse(localStorage.getItem("anno_quests") || "[]").some(
    (q) => q.t === "Sail to La Isla" && q.wn === "Bricks" && q.w && !q.wq
  ),
  String(localStorage.getItem("anno_quests"))
);

// --- ⏱ on an open row (build 77) ------------------------------------------
// A crossing is usually noticed while the task is still in the open list, so
// the timer lives on the row itself and parks the task on its own.
await fire(
  btn(
    waitRows().find((el) => rowText(el).startsWith("Sail to La Isla")),
    "Resume"
  ),
  "click"
);
await more("Sail to La Isla");
const openIsle = rowFor("Sail to La Isla");
check("every open row carries the timer, behind ⋯", !!openIsle.querySelector(".tpick"));
await fire(openIsle.querySelector(".tpick"), "click");
const twenty = [...document.querySelectorAll(".ddpop .ddopt")].find(
  (el) => el.textContent.trim() === "20 min"
);
await fire(twenty, "click");
check(
  "picking a length parks it and starts the countdown",
  waitRows().some(
    (el) =>
      rowText(el).startsWith("Sail to La Isla") &&
      /^⏱ (19|20):\d\d$/.test(el.querySelector(".qtimer")?.textContent.trim() || "")
  ),
  waitRows()
    .map((el) => `${rowText(el).split("\n")[0]} ${el.querySelector(".qtimer")?.textContent || ""}`)
    .join(" | ")
);

// --- the row is text, not a button (build 78) -----------------------------
// It used to be a <label>: reading a task on a phone completed it.
// Everything open is parked by now, so bring one back with Resume to poke at.
await fire(
  btn(
    waitRows().find((el) => rowText(el).startsWith("Build a brickworks")),
    "Resume"
  ),
  "click"
);
const readable = rowFor("Build a brickworks");
const beforeText = rowText(readable);
await fire(readable.querySelector(".qmain > span"), "click");
check(
  "touching the task text doesn't tick it off",
  openRows().some((el) => rowText(el) === beforeText) &&
    readable.querySelector("[role=checkbox]").getAttribute("aria-checked") === "false",
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);
await fire(readable.querySelector("[role=checkbox]"), "click");
check(
  "…but the box still does",
  !openRows().some((el) => rowText(el) === beforeText),
  openRows().map((el) => rowText(el).split("\n")[0]).join(" | ")
);

// --- clearing the completed fold (build 78) -------------------------------
// History cleanup stays inside the fold and requires confirmation.
const doneBtns = () => [...document.querySelectorAll(".doneblk .linkbtn")];
const clearBtn = () => doneBtns().find((el) => /clear/i.test(el.textContent || ""));
const doneCount = () =>
  JSON.parse(localStorage.getItem("anno_quests") || "[]").filter((q) => q.done).length;
check("clear stays hidden until completed history is opened", !clearBtn());
await fire(doneBtns()[0], "click");
check("history explains what clearing removes", !!clearBtn() && rowText(document.querySelector(".doneblk")).includes("permanently"));
const hadDone = doneCount();
check("there is something to clear", hadDone > 0, String(hadDone));
await fire(clearBtn(), "click");
check(
  "one tap only arms it — nothing is lost yet",
  doneCount() === hadDone && /Really clear/.test(clearBtn()?.textContent || ""),
  `${doneCount()} done, button: ${clearBtn()?.textContent}`
);
await fire(clearBtn(), "click");
check(
  "the second tap clears them",
  doneCount() === 0 && !document.querySelector(".doneblk"),
  String(localStorage.getItem("anno_quests"))
);

// --- the 🏝 picker stays picked (build 138) --------------------------------
// It used to type "Island: " into the box, which the add then wiped, so three
// tasks for one island meant picking it three times. Fresh mount with islands.
await act(async () => r3.unmount());
document.getElementById("root").innerHTML = "";
localStorage.setItem("anno_quests", "[]");
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls", "Ditchwater"]));
const r4 = createRoot(document.getElementById("root"));
await act(async () => {
  r4.render(
    React.createElement(
      S.AppProviders,
      null,
      React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })
    )
  );
});
const draft = () => document.querySelector('#newTask input[aria-label="New task"]');
const addTask = async (text) => {
  const el = draft();
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await act(async () => {
    el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
};
const pickIsle = async (label) => {
  await fire(document.querySelector('.qisle[aria-label="Tag with one of your islands"]'), "click");
  const opt = $(".ddpop .ddopt").find((el) => el.textContent.trim() === label);
  if (!opt) throw new Error(`no island option "${label}"`);
  await fire(opt, "click");
};
const stored = () => JSON.parse(localStorage.getItem("anno_quests") || "[]").map((q) => q.t);
const has = (t) => openRows().some((el) => rowText(el).startsWith(t));
await addTask("Scout the north");
check("with no island picked, a task is added bare", has("Scout the north"), openRows().map(rowText).join(" | "));
await pickIsle("Ditchwater");
await addTask("Build a brickworks");
await addTask("Plant an orchard");
check(
  "pick once — the next two tasks are both tagged",
  has("Ditchwater: Build a brickworks") && has("Ditchwater: Plant an orchard"),
  openRows().map(rowText).join(" | ")
);
check("the box is cleared, the picker still shows the island",
  draft().value === "" && document.querySelector('.qisle[aria-label="Tag with one of your islands"]').textContent.includes("Ditchwater"),
  document.querySelector('.qisle[aria-label="Tag with one of your islands"]').textContent
);
await addTask("Crown Falls: raise the palace");
check(
  "a tag typed by hand wins — no double prefix",
  has("Crown Falls: raise the palace") && !openRows().some((el) => rowText(el).startsWith("Ditchwater: Crown Falls")),
  openRows().map(rowText).join(" | ")
);
await pickIsle("No island");
await addTask("Buy a clipper");
check("“No island” switches it off again", has("Buy a clipper"), openRows().map(rowText).join(" | "));
// Tapping a filter chip moves the picker with it.
await fire(document.querySelector('[aria-controls="taskFilters"]'), "click");
const chip = $(".qfilter .chip").find((b) => b.textContent.includes("Crown Falls"));
await fire(chip, "click");
await addTask("Open the zoo");
check(
  "filtering to an island tags what you add there",
  has("Crown Falls: Open the zoo"),
  openRows().map(rowText).join(" | ")
);
// --- 🏝 on a row moves a task that landed on the wrong island (build 139) ---
const retag = async (text, label) => {
  await more(text);
  const row = openRows().find((el) => rowText(el).startsWith(text)) ||
    waitRows().find((el) => rowText(el).startsWith(text));
  await fire(row.querySelector(".ipick"), "click");
  const opt = $(".ddpop .ddopt").find((el) => el.textContent.trim() === label);
  if (!opt) throw new Error(`no 🏝 option "${label}" on ${text}`);
  await fire(opt, "click");
};
await fire($(".qfilter .chip").find((b) => b.textContent.trim() === "All"), "click");
// Queue one task behind the one about to move, so the link has to follow it.
await more("Ditchwater: Plant an orchard");
await fire(rowFor("Ditchwater: Plant an orchard").querySelector(".bpick:not(.ipick)"), "click");
await fire($(".dependencyOption").find((el) => el.textContent.trim() === "Ditchwater: Build a brickworks"), "click");
await openWaiting();
await retag("Ditchwater: Build a brickworks", "Crown Falls");
check(
  "the task moves to the other island, text intact",
  has("Crown Falls: Build a brickworks") && !has("Ditchwater: Build a brickworks"),
  stored().join(" | ")
);
const orchardQ = JSON.parse(localStorage.getItem("anno_quests")).find((q) => q.t.includes("orchard"));
check(
  "a task queued behind it still waits on it, under its new name",
  orchardQ.w && savedLinks(orchardQ.t).names === "Crown Falls: Build a brickworks",
  JSON.stringify(orchardQ)
);
check(
  "…and its chip shows the new name",
  $(".wqchip").some((el) => el.textContent.includes("Crown Falls: Build a brickworks")),
  $(".wqchip").map((el) => el.textContent).join(" | ")
);
await retag("Crown Falls: Build a brickworks", "No island");
check("“No island” takes the tag off", has("Build a brickworks"), stored().join(" | "));
await retag("Scout the north", "Ditchwater");
check("an untagged task can be given one", has("Ditchwater: Scout the north"), stored().join(" | "));
await retag("Ditchwater: Plant an orchard", "Crown Falls");
check(
  "parked tasks can be moved too",
  waitRows().some((el) => rowText(el).startsWith("Crown Falls: Plant an orchard")),
  stored().join(" | ")
);
// Deferring leaves the task actionable, with no timer or wait flag.
const firstTask = "Ditchwater: Scout the north";
await fire(rowFor(firstTask).querySelector(".taskLater"), "click");
check("move to end keeps it open, last and saved", rowText(openRows().at(-1)).startsWith(firstTask) &&
  JSON.parse(localStorage.getItem("anno_quests")).filter(q => !q.done && !q.w).at(-1).t === firstTask);
await more(firstTask);
await fire(rowFor(firstTask).querySelector(".taskWait"), "click");
const search = async value => {
  const input = document.querySelector(".dependencyMenu input");
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", {bubbles:true}));
  });
};
await search("brickworks");
check("search narrows existing tasks", $(".dependencyOption").length === 1);
await search("Get bricks");
await fire(document.querySelector(".dependencyCreate"), "click");
const prereq = "Ditchwater: Get bricks";
check("new prerequisite inherits island and parks original", has(prereq) && !has(firstTask) &&
  waitRows().some(row => rowText(row).startsWith(firstTask) && rowText(row).includes(prereq)));
await more(prereq);
await fire(rowFor(prereq).querySelector(".taskWait"), "click");
check("can't create circular waits", !$(".dependencyOption").some(el => rowText(el) === firstTask));
await closePicker();
await fire(rowFor(prereq).querySelector("[role=checkbox]"), "click");
check("ticking the new task puts the original first", rowText(openRows()[0]).startsWith(firstTask));
await act(async () => r4.unmount());

// --- build 198: the row's own "built ×N" counter ---------------------------
// "When it tells me to add a brick factory I should be able to add 2." The
// unlock queue's wording and note, seeded as the app would have written them.
document.getElementById("root").innerHTML = "";
localStorage.setItem("anno_islands", JSON.stringify(["Ditchwater"]));
localStorage.setItem("anno_island_checks", "{}");
localStorage.setItem(
  "anno_quests",
  JSON.stringify([
    { ...seed("Ditchwater: Build Brick Factory"), note: "1 Workers · Brick Factory, Sausages" },
    seed("Ditchwater: look at the harbour"),
  ])
);
const r5 = createRoot(document.getElementById("root"));
await act(async () => {
  r5.render(
    React.createElement(
      S.AppProviders,
      null,
      React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })
    )
  );
});
{
  const row = () => openRows().find(el => el.querySelector(".recordTask"));
  check("building count and completion are available without opening details", !!row()?.querySelector(".recordTask") && !!row().querySelector(".qbuilt") && !row().querySelector(".qpark"));
  await fire(row().querySelector(".qmore"), "click");
check("one Brick Factory shows its workforce gap", rowText(row()).includes("Need 25 more Workers"), rowText(row()));
  const previewButton = () => row().querySelector('[aria-haspopup="dialog"]');
  const savedBeforePreview = localStorage.getItem("anno_quests");
  await fire(previewButton(), "click");
  const previewBox = document.querySelector('[aria-label="Worker housing plan"]');
  check("the shortage opens a housing preview without recording anything",
    previewBox?.textContent.includes("Add at least 3 Worker houses") && previewBox.textContent.includes("First add 3 Farmer houses") && previewBox.querySelector("input").value === "3" &&
    localStorage.getItem("anno_quests") === savedBeforePreview, previewBox?.textContent);
  await fire(previewButton(), "click");
  check("an unlock task carries a built counter", !!row()?.querySelector(".qbuilt"));
  check("a typed task has none", !rowFor("Ditchwater: look at the harbour").querySelector(".qbuilt"));
  await fire(row().querySelector('[aria-label="One more Brick Factory built"]'), "click");
  check("＋ raises it to two", row().querySelector(".qbuilt").textContent === "2", row().querySelector(".qbuilt").textContent);
  check("the gap updates with the counter", rowText(row()).includes("Need 50 more Workers"), rowText(row()));
  check("the row and the checkbox reflect the edited quantity", row().querySelector(".taskText").textContent === "Build 2 Brick Factories" && rowText(row()).includes("Tick to record all 2") &&
    row().querySelector(".recordTask").getAttribute("aria-label").includes("2 × Brick Factory"));
  await fire(row().querySelector("[role=checkbox]"), "click");
  const lines = JSON.parse(localStorage.getItem("anno_island_checks") || "{}").Ditchwater || [];
  const bf = lines.find((c) => c.t === "Brick Factory");
  check("ticking records two Brick Factories on the island", bf?.done && bf.n === 2, JSON.stringify(lines));
  check("…and the task is ticked", !row());
}
await act(async () => r5.unmount());

// Recommendations are a view of the existing queue. Search and category
// filters must not reorder it or change which stored task an action edits.
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Brighton"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Brighton: "ow" }));
localStorage.setItem("anno_island_pop", JSON.stringify({ Brighton: { farmers: 500 } }));
localStorage.setItem("anno_quests", JSON.stringify([seed("Brighton: buy a frigate")]));
const r6 = createRoot(document.getElementById("root"));
await act(async () => {
  r6.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })));
});
{
  const pick = label => fire($(".taskTypes button").find(el => rowText(el).startsWith(label)), "click");
  const searchTasks = async value => {
    const input = document.querySelector(".taskFilters input");
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  };
  const fish = "Brighton: Build 1 Fishery";
  check("preview names missing tasks without adding them", !has(fish) &&
    $(".recommendations li").some(li => rowText(li).includes("Brighton: build 1× Fishery")));
  await fire($(".catchup")[0], "click");
  const order = stored().join("|");
  await chooseFocus("Supply");
  check("supply highlights five steps without moving the personal task",
    highlighted().length === 5 && rowText(openRows()[0]).includes("frigate") && !openRows()[0].dataset.focused);
  await chooseFocus("Personal");
  await more("Brighton: buy a frigate");
check("personal focus highlights without extra instructions", highlighted().length === 1 && !openRows()[0].querySelector(".taskPriority"));
  check("the collapsed row shows only the purpose alongside the action", rowFor(fish).textContent.includes("Fish for Farmers") && !/covered|t\/min|Supply Fish/.test(rowText(rowFor(fish))));
  await chooseFocus("Old World");
  check("region includes tagged personal and supply tasks", highlighted().length === openRows().length);
  await chooseFocus("Brighton");
  check("island matches the same tasks without reordering", highlighted().length === openRows().length && order === stored().join("|"));
  await chooseFocus("No focus");
  await more("Brighton: buy a frigate");
check("the earlier personal task stays first when supply is first unlocked",
    !openRows()[0].querySelector(".taskPriority") && rowFor(fish) !== openRows()[0]);
  await fire(document.querySelector('[aria-controls="taskFilters"]'), "click");
  await pick("Personal");
  check("personal filter keeps the typed task", openRows().length === 1 && has("Brighton: buy a frigate"));
  await pick("Supply");
  await more(fish);
  check("500 Farmers need five supply steps, Fish is short 500 × 0.0025 t/min",
    openRows().length === 5 && rowText(rowFor(fish)).includes("1.25 t/min short"));
  await searchTasks("clothes");
  check("search finds both steps by the good they supply", openRows().length === 2 &&
    has("Brighton: Build 1 Sheep Farm") && has("Brighton: Build 1 Framework Knitters"));
  check("filtering never writes a new order", order === stored().join("|"));
  await searchTasks("fish");
  await more(fish);
  await fire(rowFor(fish).querySelector(".qskip"), "click");
  check("explains the demand and asks before muting", has(fish) && rowText(rowFor(fish)).includes("500 Farmers · 1.25 t/min") &&
    rowText(rowFor(fish)).includes("1.25 needed − 0 supplied") && document.querySelector(".confirmSkip"));
  await fire(document.querySelector(".confirmSkip"), "click");
  check("stop suggesting hides the matching task", !has(fish) && $(".mutedSuggestions button").length === 1);
  await fire($(".mutedSuggestions button")[0], "click");
  check("restore brings back the shortage", has(fish));
  await fire(rowFor(fish).querySelector(".recordTask[role=checkbox]"), "click");
  check("filtered completion records the correct building", !has(fish) &&
    JSON.parse(localStorage.getItem("anno_island_checks")).Brighton.some(x => x.t === "Fishery" && x.done));
  await pick("To do");
  await searchTasks("");
  await fire($(".clearauto")[0], "click");
  check("clearing recommendations needs confirmation", openRows().length > 1);
  await fire($(".clearauto")[0], "click");
  check("clearing recommendations keeps personal tasks and completed history",
    openRows().length === 1 && has("Brighton: buy a frigate") && doneCount() === 1);
}
await switchSection(r6, "overview");
await fire(btn(overview(), "Done"), "click");
await switchSection(r6, "tasks");
check("focus completes the displayed personal task", doneCount() === 2 &&
  JSON.parse(localStorage.getItem("anno_quests")).some(q => q.t === "Brighton: buy a frigate" && q.done));
await act(async () => r6.unmount());

// One click records the correct building even when a personal task was
// stored first. Covered resident goods must then leave the shortage list.
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Brighton"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Brighton: "ow" }));
localStorage.setItem("anno_island_pop", JSON.stringify({ Brighton: { farmers: 500 } }));
localStorage.setItem("anno_quests", JSON.stringify([seed("Take a walk")]));
const r7 = createRoot(document.getElementById("root"));
await act(async () => {
  r7.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })));
});
await fire($(".catchup")[0], "click");
await chooseFocus("Supply");
await switchSection(r7, "overview");
check("Overview keeps rates under more", overview().textContent.includes("Fish for Farmers") && !overview().textContent.includes("t/min"));
await fire(overview().querySelector('[aria-label^="More for "]'),"click");
check("overview shares supply focus and prioritises shortages", overview().textContent.includes("Fishery") &&
  overview().textContent.includes("Residents need Fish") && overview().textContent.includes("1.25 t/min"));
await fire(btn(overview(), "Mark as built"), "click");
check("overview records the supply step and advances without ticking the personal task",
  JSON.parse(localStorage.getItem("anno_island_checks")).Brighton.some(c => c.t === "Fishery" && c.done) &&
  !overview().textContent.includes("Fishery") &&
  JSON.parse(localStorage.getItem("anno_quests")).some(q => q.t === "Take a walk" && !q.done));
await act(async () => r7.unmount());

localStorage.clear();
const sequence = ["Steel", "Soap", "Grow to 500"];
localStorage.setItem("anno_quests", JSON.stringify(sequence.map(seed)));
const r8 = createRoot(document.getElementById("root"));
await act(async () => {
  r8.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })));
});
await fire(btn(document, "Chain tasks"), "click");
for (const name of sequence) {
  await fire(document.querySelector('[aria-label="Next task in chain"]'), "click");
  await fire($(".ddpop .ddopt").find(el => el.textContent.trim() === name), "click");
}
await fire(btn(document, "Create chain"), "click");
const chain = JSON.parse(localStorage.getItem("anno_quests"));
check("chain menu saves the order as prerequisites", chain.length === 3 && !chain[0].w &&
  chain[1].wb?.[0] === chain[0].id && chain[2].wb?.[0] === chain[1].id);
await act(async () => r8.unmount());

localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Mill"]));
localStorage.setItem("anno_island_regions", JSON.stringify({Mill:"ow"}));
localStorage.setItem("anno_island_setups", JSON.stringify({Mill:{purpose:{output:{good:"Steel",tpm:6}}}}));
const mill = createRoot(document.getElementById("root"));
await act(async () => {
  mill.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })));
});
if ($(".catchup")[0]) await fire($(".catchup")[0], "click");
for(let i=0;i<60;i++){
  let task=openRows()[0];if(!task)break;
  let box=task.querySelector("[role=checkbox]");
  if(!box)break;
  await fire(box,"click");
}
const pop = JSON.parse(localStorage.getItem("anno_island_pop")).Mill;
const jobs = JSON.parse(localStorage.getItem("anno_island_checks")).Mill;
check("the 6 t/min steel checklist staffs recorded demand without pre-building for projected homes",
  !openRows().length && pop.farmers === 640 && pop.workers === 830 &&
  jobs.find(c => c.t === "Framework Knitters")?.n === 3 &&
  document.querySelector("#questList")?.textContent.includes("All recorded jobs are staffed"), JSON.stringify(pop));
await act(async () => mill.unmount());

// Retire old generated checks without losing a real prerequisite, a
// completed record, or reminders the player wrote in the same words.
localStorage.clear();
const oldNote = "Unlock preparation · Harbour · Unlock Soap";
const oldReview = "Everything queued for this island is done — look it over, or mark it 💤 asleep on its card.";
localStorage.setItem("anno_quests", JSON.stringify([
  {...seed("Miller: build a bakery"), id:"tbakery"},
  {...seed("Miller: verify Bread delivery to Harbour"), id:"tmanual"},
  {...seed("Harbour: check back in"), id:"tremind"},
  {...seed("Port: check back in"), id:"treview", note:oldReview},
  {...seed("Miller: verify Bread delivery to Harbour"), id:"tverify", note:oldNote, w:true, wb:["tbakery"]},
  {...seed("Harbour: check access to Market"), id:"tmarket", note:oldNote},
  {...seed("Harbour: grow"), id:"tgrowth", w:true, wb:["tverify","tmarket"]},
  {...seed("Port: check back in"), id:"tfinish", note:oldReview, done:true},
]));
const legacyRoot = createRoot(document.getElementById("root"));
await act(async () => legacyRoot.render(React.createElement(S.AppProviders, null,
  React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" }))));
const migrated = JSON.parse(localStorage.getItem("anno_quests"));
check("old generated checks disappear while the bakery still blocks growth",
  migrated.length === 5 && migrated.find(q=>q.id==="tgrowth")?.wb?.join() === "tbakery" &&
  ["tmanual","tremind","tfinish"].every(id=>migrated.some(q=>q.id===id)), JSON.stringify(migrated));
await act(async () => legacyRoot.unmount());

// Completion history never lets an optional good skip a basic need.
{
  const { residentFirst } = await import(path.join(out,"components/NextAction.js"));
  const { BUILD_TASK_NOTE: note } = await import(path.join(out,"lib/autotasks.js"));
  const goods = ["Flour", "Schnapps", "Fish"];
  const quests = goods.map((good,i) => ({ ...seed("Port: build 1× " + good), note, added:i+1 }));
  const ready = quests.map((q,i) => ({q,i}));
  const steps = { Port:Object.fromEntries(goods.map(good => [good,{good,root:good}])) };
  const rows = { Port:goods.map((name,i) => ({name,cat:2-i,res:1,net:-1})) };
  const rank = n => residentFirst(ready, { islands:["Port"],
    quests:[...quests,...Array(n).fill({...seed("Built"),note,done:true})] }, steps, rows, "anno1800");
  check("basics outrank wants then lifestyle without changing player order",
    rank(3).map(x => x.i).join("") === "210" && ready.map(x => x.i).join("") === "012");
  check("even on the fifth step Fish stays first", rank(4)[0].i === 2 && rank(5)[0].i === 2);
}

{
  const { residentFirst, checklistOrder } = await import(path.join(out,"components/NextAction.js"));
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  {
    const quests=["Manola: build 1× Brewery","Taborime: ship in Indigo"].map((t,i)=>({...seed(t),note:BUILD_TASK_NOTE,added:100+i}));
    const data={islands:["Manola","Taborime"],quests,islandRegions:{Manola:"nw",Taborime:"en"},islandPop:{Taborime:{elders:300}}};
    const steps={Manola:{Brewery:{good:"Beer",root:"Beer",priority:1}},Taborime:{"Ship in Indigo":{good:"Indigo",root:"Tapestries",priority:1}}};
    const order=(produced)=>residentFirst(quests.map((q,i)=>({q,i})),data,steps,{Manola:[],Taborime:[
      {name:"Ceramics",inputs:["Indigo"],produced:2,used:0.5,res:0.5,cat:0,net:1.5},
      {name:"Indigo",produced,used:2,net:produced-2}
    ]},"anno1800");
    check("blocked Ceramics beats older wants before first service",order(0)[0].i===1 && !order(0)[0].risk);
    check("enough Ceramics despite partial inputs preserves queue age",order(1)[0].i===0);
    quests[1].deferredAt=500;
    check("deliberately deferred ingredients stay deferred",order(0)[0].i===0);
    const {buildingChoices}=await import(path.join(out,"lib/progression.js"));
    const clay=items=>buildingChoices({...data,islandChecks:{Taborime:items}},"anno1800","Taborime").filter(c=>c.name.startsWith("Clay "));
    check("Clay Harvester replaces unlock alias and is offered only once",clay([])[0]?.name==="Clay Harvester" &&
      !clay([{t:"Clay Harvester",done:true}]).length);
  }
  const { GROW_NOTE } = await import(path.join(out,"lib/progression.js"));
  {
    const build = (t,added) => ({...seed(t),added,note:BUILD_TASK_NOTE});
    const quests = [
      build("Matthew: build 1× Alpaca Farm",2000),build("Matthew: build 1× Poncho Darner",2000),
      build("Islas: build 1× Fish Oil Factory",4000),build("Islas: build 1× Fried Plantain Kitchen",4000),
      build("Taborime: build 1× Goat Farm",6000),{...seed("Cape T mission"),added:100}
    ];
    const data = {islands:["Matthew","Islas","Taborime"],quests,
      islandRegions:{Matthew:"nw",Islas:"nw",Taborime:"en"},
      islandPop:{Matthew:{jornaleros:272},Islas:{jornaleros:90},Taborime:{shepherds:50}}};
    const steps = {
      Matthew:{"Alpaca Farm":{good:"Alpaca Wool",root:"Ponchos",forGoods:["Ponchos"]},
        "Poncho Darner":{good:"Ponchos",root:"Ponchos"}},
      Islas:{"Fish Oil Factory":{good:"Fish Oil",root:"Fried Plantains",forGoods:["Fried Plantains"]},
        "Fried Plantain Kitchen":{good:"Fried Plantains",root:"Fried Plantains"}},
      Taborime:{"Goat Farm":{good:"Goat Milk",root:"Goat Milk"}}
    };
    const rows = Object.fromEntries(data.islands.map((name,i)=>[name,[{name:["Ponchos","Fried Plantains","Goat Milk"][i],
      res:1,net:-1,cat:0}]]));
    const order = () => {
      const visible = quests.map((q,i)=>({q,i}));
      const ranked = residentFirst(visible,data,steps,rows,"anno1800");
      return [ranked,checklistOrder(ranked,visible)].map(list=>list.map(x=>x.i).join(""));
    };
    check("older mission and Ponchos stay ahead of newly unlocked food",order().every(x=>x==="501234"),order());
    const settled = data.islandPop;
    data.islandPop={Matthew:{jornaleros:272},Islas:{jornaleros:250},Taborime:{shepherds:160}};
    data.quests=[...quests,...[8000,10000,12000].map(added=>({...seed("Finished"),done:true,added}))];
    check("an older mission eventually leads ahead of fresh routine needs",order().every(x=>x.startsWith("5")),order());
    data.quests=quests;
    data.islandPop=settled;
    quests[5].deferredAt=6100;
    check("deferred mission stays behind whole chains",order().every(x=>x==="012345"),order());
    quests[5].deferredAt=undefined;
    quests[5].added=3500;
    check("mission takes its place between whole chains",order().every(x=>x==="015234"),order());
    quests[5].added=7000;
    check("Ponchos before Goat Milk, then later tasks",order().every(x=>x==="012345"),order());
    quests[0].added=quests[1].added=8000;
    check("waiting Goat Milk before a newly unlocked chain",order().every(x=>x==="234501"),order());
  }
  {
    const quests = ["Matthew: build 3× Corn Farm","Matthew: build 1× Cattle Farm (New World)",
      "Matthew: build 1× Tortilla Maker","Taborime: build 1× Wanza Woodcutter"]
      .map((t,i)=>({...seed(t),added:i===3?1000:740000,note:BUILD_TASK_NOTE}));
    const data = {islands:["Matthew","Taborime"],quests,islandRegions:{Matthew:"nw",Taborime:"en"},
      islandPop:{Matthew:{obreros:1,jornaleros:340},Taborime:{shepherds:108}}};
    const steps = {Matthew:{
      "Corn Farm":{good:"Corn",root:"Tortillas",forGoods:["Beef","Tortillas"]},
      "Cattle Farm (New World)":{good:"Beef",root:"Tortillas",forGoods:["Tortillas"]},
      "Tortilla Maker":{good:"Tortillas",root:"Tortillas"}},
      Taborime:{"Wanza Woodcutter":{good:"Wanza Timber",root:"Wanza Timber"}}};
    const rows = {Matthew:[{name:"Tortillas",cat:0,produced:0,res:0.0014,net:-0.0014,
      consumers:[{tier:"obreros",count:1,tpm:0.0014}]}],
      Taborime:[{name:"Wanza Timber",cat:2,produced:0,res:0.72,net:-0.72,
        consumers:[{tier:"shepherds",count:108,tpm:0.72}]}]};
    const order = () => {
      const visible = quests.map((q,i)=>({q,i}));
      const ranked = residentFirst(visible,data,steps,rows,"anno1800");
      return [ranked,checklistOrder(ranked,visible)].map(list=>list.map(x=>x.i).join(""));
    };
    check("waiting Wanza before corn for one Obrero in both queues",order().every(x=>x==="3012"),order());
    const { priorityTime } = await import(path.join(out,"lib/taskPriority.js"));
    check("one pass adds a typical 90-second task",priorityTime(100000,1)===10000 && priorityTime(200000,2)===20000);
    quests[2].passed=8;
    check("eight passes cannot close a gap of twelve minutes and nineteen seconds",order().every(x=>x==="3012"),order());
    quests[0].passed=8;
    check("shared overtakes count once per chain",order().every(x=>x==="3012"),order());
    quests[2].passed=9;
    check("nine passes move the whole newer chain up",order().every(x=>x==="0123"),order());
    delete quests[2].passed;
    delete quests[0].passed;
    quests.push({...seed("Taborime: ship in Ponchos"),added:740000,note:BUILD_TASK_NOTE});
    steps.Taborime["Ship in Ponchos"]={good:"Ponchos",root:"Ponchos"};
    rows.Taborime.push({name:"Ponchos",cat:2,res:1,net:-1});
    check("the new basic chain still precedes imports",order().every(x=>x==="30124"),order());
    quests.push({...seed("Matthew: reach 250 Obreros"),added:740001,note:GROW_NOTE+"test",passed:1});
    check("boosted growth follows its food chain and passes an unrelated import",order().every(x=>x==="301254"),order());
    quests[3].deferredAt=750000;
    check("explicitly deferred production gives way",order().every(x=>x.startsWith("012")),order());
  }
  const beer = { ...seed("Port: build 1× Brewery"), note:BUILD_TASK_NOTE };
  const school = { ...seed("Port: Build School"), note:"750 Workers · School" };
  const grow = t => ({ ...seed("Port: reach " + t), note:GROW_NOTE + "test" });
  const artisan = grow("1 Artisans"), engineer = grow("1 Engineers");
  const steps = {Port:{ Brewery:{good:"Beer",root:"Beer"} }};
  const rows = {Port:[{name:"Beer",cat:1,res:1,net:-1},...["Fish","Work Clothes","Sausages","Bread","Soap",
    "Canned Food","Sewing Machines","Fur Coats"].map(name => ({name,net:1,used:1,res:1}))]};
  function next(goal, built, history = []) {
    const tasks = [beer,goal];
    const data = {islands:["Port"],islandPop:{Port:{workers:750,artisans:1500}},
      islandChecks:{Port:built.map(t => ({t,done:true}))},quests:[...tasks,...history.map(q => ({...q,done:true}))]};
    return residentFirst(tasks.map((q,i) => ({q,i})),data,steps,rows,"anno1800")[0].q;
  }
  check("School before Beer, then Artisan upgrades", next(school,[]) === school &&
    next(artisan,[]) === beer && next(artisan,["School"]) === artisan);
  const build = name => ({...seed("Port: build " + (name === "Hop Farm" ? 2 : 1) + "× " + name), note:BUILD_TASK_NOTE});
  const factories = ["Sewing Machine Factory","Furnace","Cannery","Iron Mine"].map((name,i) =>
    ({...build(name),added:i<2 ? 2 : 1}));
  const factoryOrder = () => {
    const visible = factories.map((q,i)=>({q,i}));
    const data = {islands:["Port"],quests:factories,islandPop:{Port:{artisans:264}}};
    const steps = {Port:{
      "Sewing Machine Factory":{good:"Sewing Machines",root:"Sewing Machines"},
      Furnace:{good:"Steel",root:"Sewing Machines",forGoods:["Sewing Machines"]},
      Cannery:{good:"Canned Food",root:"Canned Food"},
      "Iron Mine":{good:"Iron",root:"Canned Food",forGoods:["Steel","Canned Food"]}}};
    const ledger = {Port:["Canned Food","Sewing Machines"].map(name=>({name,cat:0,res:1,net:-1}))};
    return checklistOrder(residentFirst(visible,data,steps,ledger,"anno1800"),visible).map(x=>x.i).join("");
  };
  check("older canned food stays ahead of newly unlocked sewing machines",factoryOrder()==="3210",factoryOrder());
  factories[2].deferredAt=3;
  check("deferring cans keeps shared iron ahead of the furnace",factoryOrder()==="3102",factoryOrder());
  {
    const qs = ["Cannery","Slaughterhouse","Pig Farm"].map((name,i)=>({...build(name),added:i+1}));
    const visible = qs.map((q,i)=>({q,i}));
    const data = {islands:["Port"],quests:qs,islandPop:{Port:{workers:1562,artisans:330}}};
    const steps = {Port:{Cannery:{good:"Canned Food",root:"Canned Food"},
      Slaughterhouse:{good:"Sausages",root:"Sausages"},
      "Pig Farm":{good:"Pigs",root:"Sausages",forGoods:["Sausages"]}}};
    const ledger = {Port:[
      {name:"Canned Food",cat:0,res:0.15,net:-0.15,consumers:[{tier:"artisans",tpm:0.15}]},
      {name:"Sausages",cat:0,res:2.02,net:-0.02,produced:2,consumers:[{tier:"workers",tpm:1.8},{tier:"artisans",tpm:0.22}]}]};
    const ranked = residentFirst(visible,data,steps,ledger,"anno1800");
    check("a new Worker sausage shortage precedes an older Cannery, with pigs first",
      checklistOrder(ranked,visible).map(x=>x.i).join("")==="210",ranked.map(x=>x.building).join(","));
  }
  const example = [build("Potato Farm"),school,build("Hop Farm"),build("Malthouse"),beer,build("Schnapps Distillery")];
  const plan = {Port:{...steps.Port,
    "Hop Farm":{good:"Hops",root:"Beer",forGoods:["Beer"]},
    Malthouse:{good:"Malt",root:"Beer",forGoods:["Beer"]},
    "Potato Farm":{good:"Potatoes",root:"Schnapps",forGoods:["Schnapps"]},
    "Schnapps Distillery":{good:"Schnapps",root:"Schnapps"}}};
  const demand = {Port:[...rows.Port,{name:"Schnapps",cat:1,res:3,produced:2,net:-1}]};
  const order = qs => {
    const visible = qs.map((q,i)=>({q,i}));
    const data = {islands:["Port","Cape"],quests:qs,islandPop:{Port:{workers:750}}};
    const ranked = residentFirst(visible,data,plan,demand,"anno1800");
    return checklistOrder(ranked,visible).map(x=>x.i).join("");
  };
  const earlyBeer = {...beer,added:10000,passed:2};
  const lateSchool = {...school,added:60000};
  check("a later School precedes the whole older Beer chain despite waiting credit",
    order([{...build("Hop Farm"),added:10000},earlyBeer,lateSchool])==="201");
  check("explicitly postponing School still works",order([earlyBeer,{...lateSchool,deferredAt:80000}])==="01");
  check("a later School on another island leaves the Brewery in place",
    order([earlyBeer,{...lateSchool,t:"Cape: Build School"}])==="01");
  check("School, existing Schnapps, new Beer in the reported split queue",order(example)==="105234",order(example));
  check("existing supply beats even a previously first brewery",order([beer,...example.slice(0,4),example[5]])==="215340");
  check("a school elsewhere leaves beer alone",order([beer,{...school,t:"Cape: Build School"}])==="01");
  check("basic services precede happiness services",order([{...school,t:"Port: Build Pub"},school])==="10");
  check("one existing chain stays together after School is built",order(example.filter(q=>q!==school))==="04123");
  check("beer advances when existing supply is covered",order(example.slice(2,5))==="012");
  localStorage.clear();
  localStorage.setItem("anno_islands",JSON.stringify(["Port"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Port:"ow"}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Port:{workers:750,farmers:200}}));
  localStorage.setItem("anno_island_checks",JSON.stringify({Port:["Schnapps Distillery","Potato Farm"].map(t=>({t,done:true}))}));
  localStorage.setItem("anno_island_setups",JSON.stringify({Port:{growth:{off:["Quay","Mounted Guns","Cannon Tower","Repair Crane","Pier"]}}}));
  localStorage.setItem("anno_quests",JSON.stringify(example));
  const mixed = createRoot(document.getElementById("root"));
  for (const view of ["tasks","islands"]) {
    await switchSection(mixed,view);
    const offer = name => document.querySelector(`[aria-label="Add ${name} on Port to Tasks"]`);
    const contextual = ["Trade Union","Weapon Factory","Harbourmaster's Office","Sailing Shipyard","Police Station","Fire Station"];
    check(view + " leaves location-specific choices to manual entry",
      contextual.every(name => !offer(name)),contextual.filter(offer).join(", "));
    check(view + " keeps construction materials above tasks",!!offer("Brick Factory") &&
      offer("Steelworks")?.textContent.includes("Steel Beams") &&
      !!(offer("Steelworks").compareDocumentPosition(document.getElementById("questList")) & 4));
    check(view + " omits obsolete restores",!document.body.textContent.includes("Suggestions turned off"));
    if (view === "islands") {
      check("no empty optional section on the island",!$("summary").some(el=>rowText(el).startsWith("Optional buildings")));
      await fire(btn(document,"Record a building"),"click");
      const input = document.querySelector('[aria-label="Record a building"] [aria-label="Add building"]');
      for (const name of contextual.slice(0,3)) {
        check(name + " can still be recorded on the island",(await suggested(input,name)).includes(name));
      }
      await fire(btn(document,"Record a building"),"click");
    }
    const titles = openRows().map(r=>r.querySelector(".taskText").textContent);
    check(view+" spells out basic and happiness badges",
      openRows()[0].querySelector('[aria-label="Need"]')?.textContent==="Need" &&
      openRows()[1].querySelector('[aria-label="Want"]')?.textContent==="Want" &&
      !rowText(openRows()[0]).includes("among the houses"));
    check(view + " keeps School, Schnapps and Beer in order with real production",
      titles.slice(0,6).join("|") === "Build 1 School|Build 1 Potato Farm|Build 1 Schnapps Distillery|Build 2 Hop Farms|Build 1 Malthouse|Build 1 Brewery",titles.join("|"));
  }
  await switchSection(mixed,"overview");
  check("Overview starts with School",overview().textContent.includes("Build 1 School"));
  await act(async()=>mixed.unmount());
  // An existing income shortage, the first Artisan and a newly planned
  // factory. The real Plan button prices its inputs but leaves inventory alone.
  localStorage.clear();
  localStorage.setItem("anno_islands",JSON.stringify(["Port"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Port:"ow"}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Port:{workers:750,farmers:250,artisans:1}}));
  localStorage.setItem("anno_island_checks",JSON.stringify({Port:["Schnapps Distillery","Potato Farm","School","Lumberjack's Hut"].map(t=>({t,done:true}))}));
  const voyage = {...seed("Port: Prepare New World expedition"), note:"1 Artisans · New World expedition"};
  localStorage.setItem("anno_quests",JSON.stringify([build("Cattle Farm"),build("Red Pepper Farm"),voyage,...["Artisanal Kitchen","Iron Mine","Cannery",
    "Hop Farm","Malthouse","Brewery","Potato Farm","Schnapps Distillery"].map(build)]));
  const projects = createRoot(document.getElementById("root"));
  await switchSection(projects,"islands");
  const actions = () => openRows().map(r=>r.querySelector(".taskText").textContent);
  check("existing Schnapps precedes the first Artisan's beef",actions()[0]==="Build 1 Potato Farm" && actions()[1]==="Build 1 Schnapps Distillery",actions().join("|"));
  await more("Build 1 Cannery");
  check("Cannery details offer to plan windows",!!btn(document,"Plan Window Makers"));
  const stockPanel = [...document.querySelectorAll("summary")].find(el=>el.textContent.includes("Spare goods")).parentElement;
  await act(async()=>{stockPanel.open=true;stockPanel.dispatchEvent(new dom.window.Event("toggle"));});
  await fire(btn(stockPanel,"Windows"),"click");
  check("Windows offers stock and planning separately",!!btn(stockPanel,"Record stock") && !!btn(stockPanel,"Plan Windows production") &&
    !!btn(document,"+ Windows · Window Makers"));
  await fire(btn(stockPanel,"Plan Windows production"),"click");
  check("planning Windows adds a task without recording stock or offering a duplicate",
    !!btn(stockPanel,"Record stock") && !btn(stockPanel,"Plan Windows production") && stockPanel.textContent.includes("Window Makers is in Tasks"));
  for (const view of ["islands","tasks"]) {
    await switchSection(projects,view);
    const titles = actions();
    const at = name => titles.findIndex(t=>t.split(" + ")[0].endsWith(name));
    check(view + " keeps sand, glass and windows together ahead of beef and the cannery",
      at("Sand Mine")===0 && at("Glassmakers")===at("Sand Mine")+1 && at("Window Makers")===at("Glassmakers")+1 &&
      at("Window Makers")<at("Cattle Farm") && at("Cattle Farm")<at("Cannery") && at("Cannery")<at("Brewery"),titles.join("|"));
    check(view + " shows what the glass is for",rowText(openRows()[at("Glassmakers")]).includes("Glass for Windows"));
  }
  const later = document.querySelector('[aria-label="Move Port: Prepare New World expedition to the end"]');
  await fire(later,"click");
  const activeAfterMove = JSON.parse(localStorage.getItem("anno_quests")).filter(q=>!q.done && !q.w);
  check("move to end puts New World last even when the last stored factory is pinned first",
    activeAfterMove.at(-1)?.t === voyage.t && actions().at(-1)==="Prepare New World expedition",actions().join("|"));
  await switchSection(projects,"islands");
  check("New World stays open at the end on the island", actions().at(-1)==="Prepare New World expedition" &&
    actions().filter(t=>t==="Prepare New World expedition").length===1,actions().join("|"));
  check("planning windows does not record a completed factory",!JSON.parse(localStorage.getItem("anno_island_checks")).Port.some(c=>c.t==="Window Makers"));
  await switchSection(projects,"overview");
  check("Overview leads with the first Windows supplier",overview().textContent.includes("Build 1 Sand Mine"));
  await switchSection(projects,"tasks");
  for (const name of ["Sand Mine","Glassmakers","Window Makers"]) {
    check("next Windows step is " + name,actions()[0]==="Build 1 "+name,actions().join("|"));
    await fire(document.querySelector(`[aria-label="Record 1 × ${name} built on Port"]`),"click");
  }
  check("recording the first Window Makers brings back Schnapps immediately",
    actions().slice(0,2).join("|")==="Build 1 Potato Farm|Build 1 Schnapps Distillery",actions().join("|"));
  const plannedWindows = {...seed("Port: Build Window Makers"), note:"1 Artisans · Planned building · Window Makers"};
  const already = {islands:["Port","Cape"],quests:[plannedWindows,example[5]],
    islandChecks:{Cape:[{t:"Window Makers",done:true}]},islandPop:{Port:{workers:750}}};
  const active = already.quests.map((q,i)=>({q,i}));
  check("an existing Window Makers on another island leaves Schnapps first",
    residentFirst(active,already,plan,demand,"anno1800")[0].q===example[5]);
  await act(async()=>projects.unmount());
  localStorage.clear();
  localStorage.setItem("anno_islands",JSON.stringify(["Port"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Port:"ow"}));
  localStorage.setItem("anno_island_setups",JSON.stringify({Port:{houses:{workers:50,artisans:9}}}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Port:{workers:1000,artisans:198}}));
  localStorage.setItem("anno_island_checks",JSON.stringify({Port:[
    {t:"Window Makers",n:2,done:true},{t:"Glassmakers",done:true}]}));
  localStorage.setItem("anno_quests",JSON.stringify([build("Cannery")]));
  const staffing = createRoot(document.getElementById("root"));
  await switchSection(staffing,"tasks");
  const gap = $("button").find(el=>el.textContent.includes("102 Artisans short"));
  check("existing jobs and new jobs show separate Artisan gaps",gap &&
    openRows().some(el=>rowText(el).includes("177 Artisans short if built")),openRows().map(rowText).join("|"));
  await fire(gap,"click");
  const preview = document.querySelector('[aria-label="Artisan housing plan"]');
  const count = Number(preview.querySelector("input").value);
  await fire(btn(preview,"Upgrade Worker houses"),"click");
  const totals = JSON.parse(localStorage.getItem("anno_island_setups")).Port.houses;
  check("Artisan housing converts Worker houses and clears the current gap",count>0 &&
    totals.artisans===9+count && totals.workers===50-count && !document.body.textContent.includes("102 Artisans short"),JSON.stringify(totals));
  await act(async()=>staffing.unmount());
  for (const active of [true,false]) {
    localStorage.clear();
    localStorage.setItem("anno_islands", JSON.stringify(["Pennytown","Cape"]));
    localStorage.setItem("anno_island_regions", JSON.stringify({Pennytown:"ow",Cape:"ct"}));
    localStorage.setItem("anno_island_setups", JSON.stringify({Pennytown:active ? {sleep:true} : {growth:{paused:true}}}));
    localStorage.setItem("anno_island_pop", JSON.stringify({Pennytown:{workers:48},Cape:{workers:40}}));
    localStorage.setItem("anno_island_checks", JSON.stringify({
      Pennytown:[{t:"Sailing Shipyard",done:true},{t:"Clay Pit",done:true}],
      Cape:[{t:"Clay Pit",done:true}],
    }));
    localStorage.setItem("anno_quests", JSON.stringify([seed("Pennytown: visit port"),seed("Pennytown: check sails"),
      ...(active ? [seed("Cape: review harbour")] : [])]));
    const paused = createRoot(document.getElementById("root"));
    await switchSection(paused,"tasks");
    const warnings = $("button").filter(b=>b.textContent.includes("Workers short")).map(rowText);
    check((active ? "busy" : "empty")+" queue hides paused shipyard staffing and keeps active gaps",
      (active ? !$(".qpaused").length : $(".qpaused").some(el=>el.textContent.includes("2 hidden"))) && warnings.some(t=>t.includes("10 Workers short")) &&
      !warnings.some(t=>t.includes("102 Workers short")),warnings.join("|"));
    if (active) {
      await fire(document.querySelector('[aria-controls="taskFilters"]'), "click");
      check("filters explain paused tasks", $(".qpaused").some(el=>el.textContent.includes("2 hidden")));
      await fire(document.querySelector(`[title="Only Pennytown's quests"]`),"click");
      await fire($("button").find(b=>b.textContent.includes("102 Workers short")),"click");
      await fire(btn(document,"Mark shipyard idle"),"click");
      const yard = JSON.parse(localStorage.getItem("anno_island_checks")).Pennytown[0];
      check("viewing a paused island allows marking the shipyard idle without adding homes",
        yard.done && yard.off && $("button").some(b=>b.textContent.includes("2 Workers short") && !b.textContent.includes("102 Workers short")));
    }
    await act(async()=>paused.unmount());
  }
  const { supplyPriorities, readyPromotion } = await import(path.join(out,"lib/taskPriority.js"));
  const needs = supplyPriorities({Port:{}},{Port:[
    {name:"Rum",cat:1,res:1,consumers:[{tier:"workers",tpm:1}]},
    {name:"Bread",cat:0,res:1,net:1,inputs:["Flour"]},
    {name:"Flour",net:0,inputs:["Grain"]},
    {name:"Grain",net:0},
    {name:"Schnapps",cat:1,res:1,produced:2,net:1,inputs:["Potatoes"]},
    {name:"Potatoes",net:-1}
  ]});
  check("Worker lifestyle Rum uses the consuming tier",needs("Port","Rum").rank===2);
  check("a supplied bakery does not raise the priority of extra grain",!needs("Port","Grain"));
  check("missing potatoes take the priority of an existing distillery",needs("Port","Potatoes").rank===0.75);
  const { growthLines } = await import(path.join(out,"lib/productionPlan.js"));
  const { POP } = await import(path.join(out,"lib/data.js"));
  const {default:influx} = await import(path.join(out,"lib/influx-1800.json"),{with:{type:"json"}});
  for (const [region,line] of Object.entries(growthLines)) for (let i=1;i<line.length;i++) {
    const source = line[i-1], dest = line[i];
    const basic = influx.rows.filter(r=>r[0]===source && r[2]==="basic");
    const d = {islandRegions:{Port:region},islandPop:{Port:{[source]:100}},
      islandChecks:{Port:basic.filter(r=>!r[4]).map(r=>({t:r[1],done:true}))}};
    const supplied = basic.filter(r=>r[4]).map(r=>({name:r[1],net:0,used:1,produced:1}));
    const goal = grow("1 " + POP[dest].lbl);
    check(region + " upgrade from " + source + " requires basics and no happiness goods",
      readyPromotion(d,goal,"Port",supplied) && !readyPromotion(d,goal,"Port",supplied.slice(1)));
  }
  check("older beer cannot overtake school on a rotation turn", next(school,[],[beer,beer,beer,beer]) === school);
  check("the first Engineer needs a University", next(engineer,["School"]) === beer &&
    next(engineer,["School","University"]) === engineer);
  check("a ready Engineer upgrade still precedes beer", next(engineer,["School","University"],
    [school,artisan,grow("100 Artisans"),grow("250 Artisans")]) === engineer);
}

{
  const { BUILD_TASK_NOTE: note } = await import(path.join(out,"lib/autotasks.js"));
  const { populationRisks } = await import(path.join(out,"lib/taskPriority.js"));
  const { rememberSupply } = await import(path.join(out,"lib/taskPriority.js"));
  const { parseSetups } = await import(path.join(out,"lib/islandSetup.js"));
  const { settledLedgers } = await import(path.join(out,"lib/settlement.js"));
  const save = { islands:["Port"], islandRegions:{Port:"ow"}, islandPop:{Port:{workers:200,artisans:31}},
    islandSetups:{Port:{houses:{artisans:1},growth:{target:{artisans:31}}}},
    islandChecks:{Port:[{t:"Clay Pit",done:true},{t:"Brick Factory",n:2,done:true}]},
    popCfg:{lifestyle:true}, ships:[], islandLinks:[], islandTrade:{}, quests:[] };
  const previous = {...save,islandPop:{Port:{workers:200}}};
  const clay = rememberSupply(previous,save);
  const riskFor = (d,good) => populationRisks(d,{},settledLedgers(d,"anno1800"))("Port",good);
  check("the first Artisan does not inherit a Clay Pit used by brickworks",
    !clay.islandSetups.Port.servedNeeds?.["artisans|Clay"] && !riskFor(clay,"Clay"));
  const covered = rememberSupply(clay,{...clay,islandChecks:{Port:[{t:"Clay Pit",done:true}]}});
  const lost = rememberSupply(covered,{...covered,islandChecks:{Port:[]}});
  const loaded = {...lost,islandSetups:parseSetups(JSON.parse(JSON.stringify(lost.islandSetups)))};
  check("previously supplied Clay falling below a reached target survives reload",riskFor(loaded,"Clay")==="Clay");
  const goal = n => ({...lost,islandSetups:{Port:{...lost.islandSetups.Port,growth:{target:{artisans:n}}}}});
  check("exactly enough residents, surplus, and a future goal stay unpinned",
    !riskFor(goal(30),"Clay") && !riskFor(goal(28),"Clay") && !riskFor(goal(100),"Clay"));
  const d = {...save,islandPop:{Port:{workers:300}},islandSetups:{Port:{servedNeeds:{"workers|Bread":300},
    growth:{target:{workers:300}}}}};
  const live = [{name:"Bread",used:1,produced:1,net:0,inputs:["Flour"],consumers:[{tier:"workers",count:300,tpm:1}]},
    {name:"Flour",used:1,produced:1,net:0,inputs:["Grain"]},{name:"Grain",used:1,produced:0,net:-1}];
  check("missing grain can threaten established bread supply",
    populationRisks(d, {}, {Port:live})("Port","Grain") === "Bread");
  const fish = {...save,islandPop:{Port:{farmers:100}},islandSetups:{Port:{servedNeeds:{"farmers|Fish":100}}}};
  const jobs = n=>({...fish,islandChecks:{Port:[{t:"Potato Farm",done:true,n}]}});
  check("losing 30 of 100 Farmers threatens 80 jobs but leaves 60 covered",
    riskFor(jobs(4),"Fish")==="Fish" && !riskFor(jobs(3),"Fish"));

  {
    const {residentFirst,checklistOrder} = await import(path.join(out,"components/NextAction.js"));
    const build = (b,added) => ({...seed("Port: build 1× "+b),added,note});
    const quests = [{...build("Brewery",1000),passed:100},
      {...seed("Port: Build School"),added:2000,note:"750 Workers · School"},
      build("Slaughterhouse",4000),build("Fishery",5000)];
    const state = {...save,quests,islandChecks:{Port:[]},islandPop:{Port:{farmers:600,workers:880}},
      islandSetups:{Port:{servedNeeds:{"farmers|Fish":500,"workers|Sausages":800}}}};
    const demand = (name,tier,produced,used) => ({name,cat:0,produced,used,net:produced-used,res:used,
      consumers:[{tier,tpm:used,count:state.islandPop.Port[tier]}]});
    const ledger = {Port:[demand("Fish","farmers",4,4.35),demand("Sausages","workers",1,1.1),
      {...demand("Beer","workers",0,1),cat:1}]};
    const steps = {Port:{Fishery:{good:"Fish",root:"Fish"},Slaughterhouse:{good:"Sausages",root:"Sausages"},
      Brewery:{good:"Beer",root:"Beer"}}};
    const order = () => {
      const visible = quests.map((q,i)=>({q,i}));
      const ranked = residentFirst(visible,state,steps,ledger,"anno1800");
      return [ranked,checklistOrder(ranked,visible)].map(list=>list.map(x=>x.i).join(""));
    };
    check("Fish and Sausages protect residents before School and older Beer even with spare workers",
      order().every(x=>x==="3210"),order());
    quests[3].deferredAt=6000;
    check("explicitly deferred Fish gives way while Sausages stay urgent",order().every(x=>x==="2103"),order());
    check("previously supplied lifestyle goods count even with workforce to spare",
      populationRisks(goal(28),{},settledLedgers(goal(28),"anno1800"),"residents")("Port","Clay")==="Clay");
    check("a first-time lifestyle unlock is not a loss",
      !populationRisks(clay,{},settledLedgers(clay,"anno1800"),"residents")("Port","Clay"));
    check("upstream shortages inherit the resident repair",
      populationRisks({...d,islandSetups:{Port:{servedNeeds:{"workers|Bread":300}}}}, {}, {Port:live},"residents")("Port","Grain")==="Bread");
  }

  const pier = {t:"Commuter Pier",done:true};
  const network = spare => ({...fish,islands:["Port","Town"],islandRegions:{Port:"ow",Town:"ow"},
    islandChecks:{Port:[pier],Town:[pier,{t:"Potato Farm",done:true,n:4}]},
    islandPop:{Port:{farmers:100},Town:{farmers:spare}}});
  check("commuters covering the last ten jobs clear the risk",
    riskFor(network(9),"Fish")==="Fish" && !riskFor(network(10),"Fish"));
  const disabled = rememberSupply(lost,{...lost,popCfg:{lifestyle:false}});
  check("turning off a need clears its supply history", !disabled.islandSetups.Port.servedNeeds?.["artisans|Clay"]);

  localStorage.clear();
  localStorage.setItem("anno_islands", JSON.stringify(["Andonville"]));
  localStorage.setItem("anno_island_regions", JSON.stringify({Andonville:"ow"}));
  localStorage.setItem("anno_island_pop", JSON.stringify({Andonville:{farmers:900}}));
  localStorage.setItem("anno_island_setups", JSON.stringify({Andonville:{servedNeeds:{"farmers|Fish":900},growth:{target:{farmers:900}}}}));
  localStorage.setItem("anno_island_checks", JSON.stringify({Andonville:[{t:"Fishery",done:true}]}));
  localStorage.setItem("anno_quests", JSON.stringify([{...seed("Plan the zoo"),passed:100},
    {...seed("Andonville: build 1× Fishery"),note},
    ...Array.from({length:4},(_,i) => ({...seed("Past " + i),note,done:true}))]));
  const repairs = createRoot(document.getElementById("root"));
  await switchSection(repairs,"tasks");
  await chooseFocus("Personal");
  await fire(openRows()[0].querySelector(".qmore"), "click");
check("an established Fish shortage leads even under personal focus",
    rowText(openRows()[0]).includes("Population at risk · Fish") && !openRows()[0].querySelector(".taskPriority"),
    rowText(openRows()[0]));
  await switchSection(repairs,"overview");
  await fire(overview().querySelector('[aria-label^="More for "]'),"click");
  check("Overview recommends the same urgent repair", overview().textContent.includes("Population at risk · Fish"));
  await fire(btn(overview(), "Mark as built"), "click");
  check("restoring supply returns to the selected focus", overview().textContent.includes("Plan the zoo") &&
    !overview().textContent.includes("Population at risk"));
  await act(async () => repairs.unmount());
}

{
  const { BUILD_TASK_NOTE: note, buildSteps } = await import(path.join(out,"lib/autotasks.js"));
  const port = {islands:["Andonville"], islandRegions:{Andonville:"ow"}, islandPop:{Andonville:{workers:1520, artisans:110}},
    islandSetups:{Andonville:{houses:{workers:76, artisans:5}}}, islandChecks:{}, ships:[], islandTrade:{}, islandLinks:[], quests:[]};
  const cattle = lifestyle => buildSteps({...port,popCfg:{lifestyle}}, "anno1800").Andonville["Cattle Farm"];
  const split = cattle(true);
  check("one siloed Cattle Farm for Kitchens and one for Worker Beef",
    cattle(false).count === 1 && !cattle(false).shared && split.count === 2 && split.newSilos === 2 && split.shared?.homes === 1 &&
    Math.abs(split.shared.residentUse - 0.95) < 1e-8 && split.shared.plannedUse === 1 && split.shared.rate === 1, JSON.stringify(split));
  localStorage.clear();
  localStorage.setItem("anno_islands",JSON.stringify(port.islands));
  localStorage.setItem("anno_island_regions",JSON.stringify(port.islandRegions));
  localStorage.setItem("anno_island_pop",JSON.stringify(port.islandPop));
  localStorage.setItem("anno_island_setups",JSON.stringify(port.islandSetups));
  localStorage.setItem("anno_pop_cfg",JSON.stringify({lifestyle:true}));
  localStorage.setItem("anno_quests",JSON.stringify([
    {...seed("Andonville: build 4× Cattle Farm"),note,added:20},
    {...seed("Andonville: build 2× Brewery"),note,added:1},
    ...Array.from({length:5},(_,i)=>({...seed("Built "+i),note,done:true,added:i+2}))]));
  const older = createRoot(document.getElementById("root"));
  await switchSection(older,"tasks");
  await chooseFocus("Unlocks");
  check("a shared input for basic Canned Food stays ahead of an older Brewery",
    rowText(openRows()[0]).includes("Beef for Workers and Canned Food") &&
    rowText(openRows()[1]).includes("Build 2 Breweries"),openRows().map(rowText).join(" / "));
  const cattleRow = () => openRows().find(el => rowText(el).includes("Cattle Farm"));
  check("old four-farm task repriced and explicitly includes silos",rowText(cattleRow()).includes("Build 2 Cattle Farms + 2 silos"));
  await fire(cattleRow().querySelector('[aria-label="One fewer Cattle Farm built"]'),"click");
  check("partial farm order shows one silo",rowText(cattleRow()).includes("Build 1 Cattle Farm + 1 silo"));
  const builtCattle = () => JSON.parse(localStorage.getItem("anno_island_checks")).Andonville.find(c => c.t === "Cattle Farm");
  await fire(cattleRow().querySelector(".recordTask"),"click");
  await fire(cattleRow().querySelector(".qmore"), "click");
check("remaining work distinguishes the existing farm from the extra one",
    rowText(cattleRow()).includes("1 already built · 1 more needed · 2 total"));
  check("partial tick installs one silo on one farm",builtCattle()?.n === 1 && builtCattle()?.s === 1);
  await fire(cattleRow().querySelector(".recordTask"),"click");
  check("second tick leaves two farms and two silos",builtCattle()?.n === 2 && builtCattle()?.s === 2);
  await act(async () => older.unmount());
}

// Follow a fresh island through the first two milestones with the real checkboxes.
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Andonville"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Andonville: "ow" }));
const starter = createRoot(document.getElementById("root"));
await switchSection(starter, "tasks");
const reach = n => fire(document.querySelector('[aria-label="Mark milestone reached for Andonville: reach ' + n + ' Farmers"]'), "click");
const record = building => document.querySelector('[aria-label="Record 1 × ' + building + ' built on Andonville"]');
await chooseFocus("Growth");
await fire(document.querySelector('[aria-controls="taskFilters"]'), "click");
await fire($(".taskTypes button").find(el => rowText(el).startsWith("Growth")), "click");
await reach(50);
check("50 Farmers explicitly prompts the Fishery even behind a Growth filter",
  !record("Fishery") && $('[role=status]').some(el => rowText(el).includes("build 1× Fishery")));
await fire(btn(document, "Show tasks"), "click");
check("show tasks reveals one checkable Fishery before the next milestone",
  !!record("Fishery") && openRows().length === 2 && openRows()[0].contains(record("Fishery")));
await fire(openRows()[0].querySelector(".qmore"), "click");
check("the Fishery shows the crew is covered", rowText(openRows()[0]).includes("25 Farmers covered"), rowText(openRows()[0]));
await fire(record("Fishery"), "click");
check("recording Fishery clears its prompt and adds exactly one building",
  !btn(document, "Show tasks") && JSON.parse(localStorage.getItem("anno_island_checks")).Andonville
    .filter(c => c.done && c.t === "Fishery").reduce((n,c) => n + (c.n || 1), 0) === 1);
await reach(100);
check("100 Farmers prompts both production chains without repeating the Fishery",
  !record("Fishery") && ["Potato Farm","Schnapps Distillery","Sheep Farm","Framework Knitters"].every(b =>
    record(b) && $('[role=status]').some(el => rowText(el).includes(b))));
check("work clothes and their supplier come before Schnapps",
  openRows().findIndex(el => el.contains(record("Framework Knitters"))) <
  openRows().findIndex(el => el.contains(record("Potato Farm"))));
await fire(btn(document,"Record a building"),"click");
const builtOn = document.querySelector('[aria-label="Record a building"]');
const pits = () => JSON.parse(localStorage.getItem("anno_island_checks")).Andonville.filter(c => c.done && c.t === "Clay Pit");
const building = builtOn.querySelector('[aria-label="Add building"]');
check("Recording a building shows the building search and quantity", !!building &&
  !document.querySelector('[aria-label="Search to-do list"]') &&
  builtOn.closest(".taskFilters")?.firstElementChild.nextElementSibling.contains(building) &&
  !builtOn.querySelector('[aria-label="Build houses for Farmers on Andonville"]') && !rowText(builtOn).includes("Clay Pit"));
const qty = builtOn.querySelector('[aria-label="Building quantity on Andonville"]');
await typeBuilding(qty, "1.5");
await typeBuilding(building, "Clay Pit");
await act(async () => building.dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
check("fractional buildings are rejected", !pits().length);
await typeBuilding(qty, "4");
await act(async () => qty.dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
check("one entry records four buildings and resets quantity", pits().length===1 && pits()[0].n===4 && qty.value==="1");
await fire(btn(builtOn,"Undo"), "click");
check("undo removes the batch", !pits().length);
await typeBuilding(building, "Clay Pit");
await act(async () => building.dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
check("building search records a Clay Pit directly in Tasks", pits().length === 1 && pits()[0].n === 1);
await fire(builtOn.querySelector('[aria-label="Add another Clay Pit on Andonville"]'), "click");
check("another click increments the same inventory entry", pits().length === 1 && pits()[0].n === 2);
await fire(btn(builtOn,"Undo"), "click");
check("undo restores just the previous Clay Pit count", pits().length === 1 && pits()[0].n === 1);
check("building search recognises claypit without spaces", (await suggested(building,"claypit")).some(t=>t.includes("Clay Pit")));
await typeBuilding(building, "claypit");
await act(async () => building.dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
check("Enter records one more Clay Pit", pits()[0].n === 2);
await reach(150);
const answer = label => document.querySelector('[aria-label="' + label + '"]');
check("fire protection is a local decision",!answer("Hide Fire Station on Andonville"));
for (const n of [1,150]) await fire(answer("Mark milestone reached for Andonville: reach " + n + " Workers"), "click");
check("Trade Union stays out of suggestions and bricks are visible",
  !answer("Add Trade Union on Andonville to Tasks") &&
  answer("Add Brick Factory on Andonville to Tasks")?.closest('[aria-label="Construction materials"]'));
check("shipyards and existing clay pits are not suggested", !answer("Add Sailing Shipyard on Andonville to Tasks") &&
  !answer("Hide Clay Pit on Andonville") && !record("Sailing Shipyard"));
check("Quay and Depot are absent from one-off choices",
  !answer("Add Depot on Andonville to Tasks") && !answer("Add Quay on Andonville to Tasks"));
await typeBuilding(building, "Depot");
await act(async () => building.dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
await fire(answer("Add another Depot on Andonville"), "click");
const depots = JSON.parse(localStorage.getItem("anno_island_checks")).Andonville.filter(c=>c.done && c.t==="Depot");
check("depots accumulate as they are built", depots.length === 1 && depots[0].n === 2);
await fire(answer("Hide Brick Factory on Andonville"), "click");
await fire(btn(document, "Restore Brick Factory on Andonville"), "click");
check("a declined material can be restored", !!answer("Hide Brick Factory on Andonville"));
await fire(answer("Add Brick Factory on Andonville to Tasks"), "click");
check("planning leaves inventory untouched", !!record("Brick Factory"));
await fire(record("Brick Factory"), "click");
check("completion records the factory", !record("Brick Factory") &&
  JSON.parse(localStorage.getItem("anno_island_checks")).Andonville.some(c => c.done && c.t === "Brick Factory"));
await act(async () => starter.unmount());

localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Andonville"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Andonville: "ow" }));
localStorage.setItem("anno_island_setups", JSON.stringify({ Andonville: { houses: { farmers: 36, workers: 10 } } }));
localStorage.setItem("anno_island_pop", JSON.stringify({ Andonville: { farmers: 180, workers: 100 } }));
localStorage.setItem("anno_quests", JSON.stringify([
  { ...seed("Andonville: Build Furnace"), note: "1 Workers · Furnace" },
]));
const housing = createRoot(document.getElementById("root"));
await switchSection(housing, "tasks");
const homes = () => JSON.parse(localStorage.getItem("anno_island_setups")).Andonville.houses;
const newHomes = answer("Quantity for Farmers on Andonville");
const addHomes = answer("Build houses for Farmers on Andonville");
await fire(addHomes, "click");
check("one click in Tasks adds one Farmer house without changing Workers", homes().farmers === 37 && homes().workers === 10);
await typeBuilding(newHomes, "2.5");
check("partial house additions are blocked", addHomes.disabled);
await typeBuilding(newHomes, "8");
await act(async () => newHomes.dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
check("Enter adds the batch and updates population and the visible total", homes().farmers === 45 && newHomes.value === "1" &&
  JSON.parse(localStorage.getItem("anno_island_pop")).Andonville.farmers === 225 && rowText(newHomes.parentElement).includes("45"));
const furnace = () => openRows().find(el => rowText(el).includes("Furnace"));
await fire(furnace().querySelector('[aria-label="One more Furnace built"]'), "click");
await fire(furnace().querySelector(".qmore"), "click");
await fire(furnace().querySelector('[aria-haspopup="dialog"]'), "click");
const workerQty = answer("Worker houses to add on Andonville");
const upgrade = [...answer("Worker housing plan").querySelectorAll("button")].find(el => el.textContent === "Upgrade Farmer houses");
await typeBuilding(workerQty, "1.5");
check("partial upgrades are blocked", upgrade.disabled);
await typeBuilding(workerQty, "3");
await fire(upgrade, "click");
check("recording the edited quantity converts exactly three houses and closes the box",
  homes().farmers === 42 && homes().workers === 13 && !answer("Worker housing plan"), JSON.stringify(homes()));
const quickUpgrade = answer("Upgrade from Farmers to Workers on Andonville");
await typeBuilding(answer("Quantity for Workers on Andonville"), "43");
await fire(quickUpgrade, "click");
check("quick menu blocks upgrading more than the available Farmers", homes().farmers === 42 && homes().workers === 13);
await typeBuilding(answer("Quantity for Workers on Andonville"), "2");
await fire(quickUpgrade, "click");
check("quick menu upgrades the chosen tier", homes().farmers === 40 && homes().workers === 15);
await act(async () => housing.unmount());

// The 61st farmhouse pushes Schnapps over 2 t/min. Existing tasks stay
// in their own order, behind the two new steps.
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Andonville"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Andonville: "ow" }));
localStorage.setItem("anno_island_setups", JSON.stringify({ Andonville: { houses: { farmers: 60 } } }));
localStorage.setItem("anno_island_pop", JSON.stringify({ Andonville: { farmers: 600 } }));
localStorage.setItem("anno_island_checks", JSON.stringify({ Andonville: [
  "Potato Farm", "Schnapps Distillery", "Fishery", "Sheep Farm", "Framework Knitters", "Flour Mill"
].map(t => ({t, done:true})) }));
localStorage.setItem("anno_quests", JSON.stringify([seed("Check the harbour"), seed("Plan the zoo")]));
const schnapps = createRoot(document.getElementById("root"));
await switchSection(schnapps, "tasks");
await fire(answer("Build houses for Farmers on Andonville"), "click");
const titles = () => openRows().map(el => el.querySelector(".taskText").textContent);
check("a new Schnapps chain follows the waiting personal tasks",
  titles().slice(0,4).join("|") === "Check the harbour|Plan the zoo|Build 1 Potato Farm|Build 1 Schnapps Distillery", titles().join("|"));
await fire($(".catchup")[0], "click");
const grainRow = () => openRows().find(el => el.querySelector('[aria-label="One fewer Grain Farm built"]'));
check("Grain Farm task names the quantity without rates",
  rowText(grainRow()).includes("Build 2 Grain Farms") && !rowText(grainRow()).includes("t/min"));
check("grain names the running mill without inventing beer demand",
  rowText(grainRow()).includes("For the Flour Mill") && !rowText(grainRow()).includes("Malthouse"), rowText(grainRow()));
await fire(grainRow().querySelector('[aria-label="One fewer Grain Farm built"]'), "click");
await fire(grainRow().querySelector(".qmore"), "click");
check("partial count previews what will remain", rowText(grainRow()).includes("Build 1 Grain Farm") &&
  rowText(grainRow()).includes("Tick to record 1 · 1 left to build"));
await fire(record("Grain Farm"), "click");
check("one farm is recorded and one remains", !!record("Grain Farm") &&
  JSON.parse(localStorage.getItem("anno_island_checks")).Andonville.find(c => c.t === "Grain Farm")?.n === 1);
await act(async () => schnapps.unmount());

localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Andonville"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Andonville: "ow" }));
localStorage.setItem("anno_island_pop", JSON.stringify({ Andonville: { farmers: 260, workers: 500 } }));
localStorage.setItem("anno_island_checks", JSON.stringify({ Andonville: [{t:"Flour Mill", done:true}] }));
const { BUILD_TASK_NOTE: grainNote } = await import(path.join(out, "lib/autotasks.js"));
localStorage.setItem("anno_quests", JSON.stringify([{...seed("Andonville: build 5× Grain Farm"), note:grainNote}]));
const grain = createRoot(document.getElementById("root"));
await switchSection(grain, "tasks");
check("before the Brewery joins the list the standing grain task excludes beer",
  rowText(grainRow()).includes("Build 3 Grain Farms") && !rowText(grainRow()).includes("Malthouse"), rowText(grainRow()));
await fire($(".catchup")[0], "click");
const grainText = () => rowText(grainRow());
check("shared grain names consumers without a list of rates",
  ["Flour Mill", "Malthouse", "Pig Farm silo", "Sheep Farm silo"].every(t=>grainText().includes(t)) && !grainText().includes("Planned ·"), grainText());
await fire(answer("More for Andonville: build 5× Grain Farm"),"click");
check("grain details show the standing mill, planned malt and both silos",
  ["Build 5 Grain Farms", "Grain use 4.4 t/min", "Built · Flour Mill (2 t/min)", "Planned · Malthouse (2 t/min)", "Pig Farm silo (0.2 t/min)", "Sheep Farm silo (0.2 t/min)"]
    .every(label => grainText().includes(label)), grainText());
await switchSection(grain, "islands");
check("island tasks share the grain breakdown", grainText().includes("Malthouse") && !grainText().includes("t/min"), grainText());
await act(async () => grain.unmount());

// The slaughterhouse depends on pigs, but only the silo and mill use grain.
for (const flour of [true, false]) {
  localStorage.clear();
  const data = {
    islands:["Crown Falls","Port"], island_regions:{"Crown Falls":"ct",Port:"ow"},
    island_pop:{"Crown Falls":{farmers:270,workers:60},Port:{workers:500}},
    pop_cfg:{supply:{"Crown Falls":{basic:true,wants:[],lifestyle:flour ? ["Flour"] : []}}},
    island_checks:{"Crown Falls":[{t:"Pig Farm",done:true,n:2,s:1},{t:"Slaughterhouse",done:true}]},
    quests:[{...seed("Crown Falls: build "+(flour ? 3 : 1)+"× Grain Farm"),note:grainNote}]
  };
  for (const [key,value] of Object.entries(data)) localStorage.setItem("anno_"+key,JSON.stringify(value));
  const root = createRoot(document.getElementById("root"));
  await switchSection(root,"tasks");
  check("grain names the silo and only an active mill (flour "+flour+")",
    grainText().includes("Pig Farm silo") && grainText().includes("Flour Mill") === flour &&
    !grainText().includes("Grain for Sausages"), grainText());
  await act(async()=>root.unmount());
}

// The three existing farms cover the running mill and both silos. The
// extra two are only needed if the new mill runs at full speed.
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Andonville"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Andonville: "ow" }));
localStorage.setItem("anno_island_pop", JSON.stringify({ Andonville: { farmers: 594, workers: 432 } }));
localStorage.setItem("anno_island_setups", JSON.stringify({ Andonville: { houses: { farmers: 54, workers: 27 } } }));
localStorage.setItem("anno_pop_cfg", JSON.stringify({lifestyle:true}));
localStorage.setItem("anno_island_checks", JSON.stringify({ Andonville: [
  {t:"Grain Farm",n:3}, {t:"Flour Mill"}, {t:"Bakery"}, {t:"Pig Farm",n:2,s:1}, {t:"Sheep Farm",s:1}
].map(c=>({...c,done:true})) }));
localStorage.setItem("anno_quests", JSON.stringify(["build 2× Grain Farm","build 1× Flour Mill"]
  .map(t=>({...seed("Andonville: "+t),note:grainNote}))));
const flourCase = createRoot(document.getElementById("root"));
for (const view of ["islands","tasks"]) {
  await switchSection(flourCase, view);
  const flourText = rowText(record("Flour Mill").closest(".questrow"));
  check(view + " explains the extra grain without repeating the inventory",
    grainText().includes("For the new Flour Mill") && !grainText().includes("t/min") &&
    !/already built|Farmers covered/.test(grainText()), grainText());
  check(view + " shows only the purpose of the Flour Mill", flourText.includes("Flour for Farmers") && !flourText.includes("t/min"), flourText);
  const mill = record("Flour Mill").closest(".questrow");
  await fire(mill.querySelector(".qmore"),"click");
  check(view + " distinguishes the bakery from optional lifestyle flour",
    ["2 t/min of flour", "Baking bread uses 1", "Farmers want 1.3 for lifestyle needs", "0.3 t/min short"]
      .every(t=>rowText(mill).includes(t)), rowText(mill));
}
await fire(answer("More for Andonville: build 2× Grain Farm"),"click");
check("expanded grain details retain the figures", grainText().includes("Short by 1.4 tonnes of grain per minute") && grainText().includes("0.6 t/min spare") && grainText().includes("3 already built") &&
  grainText().includes("40 Farmers covered") && grainText().includes("Sheep Farm silo (0.2 t/min)"),grainText());
await act(async () => flourCase.unmount());

{
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  for (const lifestyle of [["Soap"], []]) {
    localStorage.clear();
    const data = {
      islands:["Crown Falls","Port"], island_regions:{"Crown Falls":"ct",Port:"ow"},
      island_pop:{"Crown Falls":{farmers:270,workers:60},Port:{workers:500}},
      pop_cfg:{supply:{"Crown Falls":{basic:true,wants:[],lifestyle}}},
      quests:[{...seed("Crown Falls: build 2× Pig Farm"),note:BUILD_TASK_NOTE}]
    };
    for (const [key,value] of Object.entries(data)) localStorage.setItem("anno_"+key,JSON.stringify(value));
    const root = createRoot(document.getElementById("root"));
    await switchSection(root,"tasks");
    const farm = openRows().find(row => row.textContent.includes("Pig Farm"));
    const mill = $(".recommendations li").find(el=>el.textContent.includes("Soap Factory"));
    check("suggested Soap Factory shows the same Farmer marker: "+lifestyle.length,
      !!mill?.querySelector('[aria-label="Soap · Farmers · Lifestyle"]') === !!lifestyle.length);
    const soap = farm?.querySelector('[aria-label="Soap · Farmers · Lifestyle"]');
    check("Pig Farm shows Farmer lifestyle Soap only when enabled: "+lifestyle.length,
      farm && (lifestyle.length ? soap?.textContent==="SoapL" &&
        soap.querySelector("img")?.src.endsWith("/farmers.webp") && soap.querySelector(".rounded-full") : !soap), farm?.textContent);
    await act(async()=>root.unmount());
  }
}

{
  localStorage.clear();
  localStorage.setItem("anno_islands",JSON.stringify(["Pennytown","Cape"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Pennytown:"ow",Cape:"ct"}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Pennytown:{farmers:1008,workers:1188,artisans:154},Cape:{farmers:150}}));
  localStorage.setItem("anno_pop_cfg",JSON.stringify({supply:{Pennytown:{basic:true,wants:"all",lifestyle:"local"}}}));
  localStorage.setItem("anno_island_checks",JSON.stringify({Pennytown:[{t:"Clay Pit",done:true}]}));
  const life = createRoot(document.getElementById("root"));
  let initialConfig;
  for (const section of ["islands","tasks"]) {
    await switchSection(life,section);
    if (section === "islands") await fire($(".islandStrip button").find(b=>rowText(b).startsWith("Pennytown")),"click");
    initialConfig ??= localStorage.getItem("anno_pop_cfg");
    const toggle = answer("Lifestyle needs on Pennytown");
    await fire(toggle,"click");
    const panel = answer("Active lifestyle needs on Pennytown");
    const tier = name => rowText(panel.querySelector('section[aria-label="'+name+'"]'));
    check(section+" shows active local goods by consuming tier",panel.textContent.includes("Local only") &&
      tier("Farmers").includes("Flour") && tier("Farmers").includes("Soap") && tier("Workers").includes("Beef") &&
      !tier("Workers").includes("Soap") && tier("Artisans").includes("ClayCovered") && tier("Artisans").includes("WoolShort"),rowText(panel));
    await fire(toggle,"click");
  }
  await fire(btn(answer("Island to edit"),"Cape"),"click");
  check("Lifestyle follows the working island without changing settings",answer("Lifestyle needs on Cape").textContent.includes("Off") &&
    !answer("Lifestyle needs on Pennytown") && localStorage.getItem("anno_pop_cfg")===initialConfig);
  await act(async()=>life.unmount());
}

localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Andonville", "Crown Falls"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Andonville: "ow", "Crown Falls": "ct" }));
localStorage.setItem("anno_island_setups", JSON.stringify({ "Crown Falls": { role: "industry" } }));
localStorage.setItem("anno_isle_shut", JSON.stringify(["Crown Falls"]));
localStorage.setItem("anno_isle_ledger", JSON.stringify(["Crown Falls"]));
localStorage.setItem("anno_quests", JSON.stringify([seed("Crown Falls: check the harbour"), seed("Andonville: visit the port"), seed("Check the fleet")]));
const navigation = createRoot(document.getElementById("root"));
function Navigator() {
  const [section, go] = React.useState("tasks");
  return React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section, go });
}
let scrolledIsland;
dom.window.Element.prototype.scrollIntoView = function () { scrolledIsland = this.id; };
await act(async () => navigation.render(React.createElement(S.AppProviders, null, React.createElement(Navigator))));
const beforeVisit = localStorage.getItem("anno_quests");
await fire(rowFor("Crown Falls: check the harbour").querySelector('[aria-label="View island Crown Falls"]'), "click");
check("clicking the name opens and scrolls to the correct folded island", scrolledIsland === "isle-Crown%20Falls" &&
  document.getElementById(scrolledIsland)?.querySelector('.isletog[aria-expanded="true"]') &&
  !JSON.parse(localStorage.getItem("anno_isle_ledger")).includes("Crown Falls"), scrolledIsland);
check("visiting an island leaves tasks untouched", beforeVisit === localStorage.getItem("anno_quests"));
const currentBoard = () => document.querySelector(".isleblk .taskBoard");
const islandTasks = currentBoard().closest("details");
check("island tasks start folded below inventory", !islandTasks.open &&
  islandTasks.querySelector("summary").textContent.includes("Crown Falls") &&
  !!(islandTasks.closest(".isleblk").querySelector(".isletuck").compareDocumentPosition(islandTasks) & 4));
await fire(islandTasks.querySelector("summary"), "click");
check("the island task list opens on request", islandTasks.open);
check("only the visited island's task is actionable", openRows().length === 1 &&
  currentBoard().closest(".isleblk") === document.querySelector(".isleblk") &&
  answer("Tick off Crown Falls: check the harbour") && !answer("Tick off Andonville: visit the port"));
await fire(answer("Tick off Crown Falls: check the harbour"), "click");
const nextJump = btn(currentBoard(), "Go to Andonville →");
check("finishing local work suggests the next island", !!nextJump);
await fire(nextJump, "click");
check("jumping changes both housing and task context", !!answer("Tick off Andonville: visit the port") &&
  !!answer("Quantity for Farmers on Andonville") && !answer("Quantity for Farmers on Crown Falls"));
check("the island starts with direct actions and no visible task menus", !currentBoard().querySelector(".taskSections") &&
  !currentBoard().querySelector('[aria-label="Record a building"]') && !!btn(currentBoard(),"Add a task") &&
  !!btn(currentBoard(),"Record a building") && !btn(currentBoard(),"Add or upgrade houses"));
const toggleResidents = document.querySelector(".isleblk .ipoptgl");
check("housing is visible with the rest of Residents folded", toggleResidents.getAttribute("aria-expanded") === "false" &&
  !answer("Farmers on Andonville") && !!answer("Quantity for Farmers on Andonville"));
await fire(toggleResidents, "click");
check("expanding restores headcounts", !!answer("Farmers on Andonville"));
await fire(toggleResidents, "click");
const housesAt = name => JSON.parse(localStorage.getItem("anno_island_setups"))[name]?.houses || {};
const pressEnter = async input => act(async () => input.dispatchEvent(
  new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
await pressEnter(answer("Quantity for Farmers on Andonville"));
await fire(answer("Upgrade from Farmers to Workers on Andonville"), "click");
check("one click upgrades one house on the working island only",
  housesAt("Andonville").workers === 1 && !housesAt("Andonville").farmers && !housesAt("Crown Falls").workers);
await fire(btn(document, "Show other tiers"), "click");
await pressEnter(answer("Quantity for Farmers on Andonville"));
check("other tiers include empty lower tiers", housesAt("Andonville").farmers === 1);
const batch = answer("Quantity for Farmers on Andonville");
const upgrades = answer("Quantity for Workers on Andonville");
await typeBuilding(upgrades, "11");
await typeBuilding(batch, "9");
await fire(answer("Build houses for Farmers on Andonville"), "click");
check("one click adds nine and resets only that tier",
  housesAt("Andonville").farmers === 10 && batch.value === "1" && upgrades.value === "11");
await pressEnter(upgrades);
check("an oversized batch preserves both tiers and the amount",
  housesAt("Andonville").farmers === 10 && housesAt("Andonville").workers === 1 && upgrades.value === "11");
await typeBuilding(upgrades, "9");
await pressEnter(upgrades);
check("a single upgrade transfers nine houses and resets the quantity",
  housesAt("Andonville").farmers === 1 && housesAt("Andonville").workers === 10 && upgrades.value === "1");
await fire([...currentBoard().querySelectorAll("button")].find(b => b.textContent.startsWith("All tasks")), "click");
check("master list includes personal work and reflects local completion", !!rowFor("Check the fleet") &&
  !!rowFor("Andonville: visit the port") && !rowFor("Crown Falls: check the harbour"));
check("master keeps the working island", !!answer("Quantity for Workers on Andonville"));
await fire(btn(document, "Correct totals"), "click");
await typeBuilding(answer("Correct Workers houses on Andonville"), "12");
check("correction waits for save", housesAt("Andonville").workers === 10);
await fire(btn(document, "Save totals"), "click");
check("master corrects Workers without converting Farmers", housesAt("Andonville").workers === 12 && housesAt("Andonville").farmers === 1);
await fire(btn(answer("Island to edit"), "Crown Falls"), "click");
check("switching housing keeps the master list", !!answer("Quantity for Farmers on Crown Falls") && !!rowFor("Andonville: visit the port") && !!rowFor("Check the fleet"));
await fire(answer("View island Andonville"), "click");
await fire(btn(document, "+ Add island"), "click");
await typeBuilding(answer("New island name"), "Pennytown");
await fire(document.querySelector("#createIsland button.linkbtn"), "click");
check("a new island opens at the top with its own residents and tasks",
  document.querySelector(".isleblk").id === "isle-Pennytown" && !!answer("Quantity for Farmers on Pennytown") &&
  currentBoard()?.closest(".isleblk")?.id === "isle-Pennytown" && !answer("Tick off Andonville: visit the port"));
const farmers = answer("Quantity for Farmers on Pennytown");
await typeBuilding(farmers, "54");
await pressEnter(farmers);
const workers = answer("Quantity for Workers on Pennytown");
await typeBuilding(workers, "20");
await pressEnter(workers);
const housingRows = () => [...answer("Housing on Pennytown").querySelectorAll(".houseTier")];
check("Pennytown shows occupied tiers and Artisans only", housingRows().map(r => r.querySelector(".houseName").textContent).join() === "Farmers,Workers,Artisans" &&
  housingRows().map(r => r.querySelector(".houseCount").textContent).join() === "34 built,20 built,0 built");
check("local portraits identify each tier beside the build and upgrade buttons",
  housingRows().every((r,i)=>r.querySelector(".houseLabel img")?.getAttribute("src") === "/icons/tiers/anno1800/" + ["farmers","workers","artisans"][i] + ".webp") &&
  housingRows().map(r=>r.querySelector("button svg")?.getAttribute("data-icon")).join() === "plus,arrow-up,arrow-up");
await typeBuilding(farmers, "9");
check("typing a batch leaves the built total alone", housesAt("Pennytown").farmers === 34);
await pressEnter(farmers);
check("Enter takes 34 Farmer houses to 43 without moving Workers", housesAt("Pennytown").farmers === 43 &&
  housesAt("Pennytown").workers === 20 && farmers.value === "1");
await fire(btn(document, "Correct totals"), "click");
await typeBuilding(answer("Correct Farmers houses on Pennytown"), "60");
await typeBuilding(answer("Correct Workers houses on Pennytown"), "39");
await fire(btn(document, "Save totals"), "click");
const workerArrow = () => answer("Upgrade from Farmers to Workers on Pennytown");
const preview = () => document.getElementById(workerArrow().getAttribute("aria-describedby")).textContent;
check("Worker arrow previews both totals", preview().includes("Farmers 60 → 59 · Workers 39 → 40"),preview());
await fire(workerArrow(), "click");
check("one Worker upgrade moves one of the 60 Farmer houses", housesAt("Pennytown").farmers === 59 && housesAt("Pennytown").workers === 40);
await typeBuilding(answer("Quantity for Workers on Pennytown"), "9");
check("preview follows the chosen batch", preview().includes("Farmers 59 → 50 · Workers 40 → 49"));
await fire(workerArrow(), "click");
check("batch upgrades conserve the 99 houses", housesAt("Pennytown").farmers === 50 && housesAt("Pennytown").workers === 49);
await act(async () => navigation.unmount());
{
  localStorage.clear();
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  const { GROW_NOTE, firstSettlement } = await import(path.join(out,"lib/progression.js"));
  const first = {...seed("Islas: reach 50 Jornaleros"), note:GROW_NOTE + "test"};
  const data = {islands:["Matthew","Islas"], islandRegions:{Matthew:"nw",Islas:"nw"},
    islandPop:{Matthew:{jornaleros:268},Islas:{jornaleros:20}},
    quests:[{...seed("Matthew: build 1× Alpaca Farm"),note:BUILD_TASK_NOTE}, first]};
  check("first settlement ends at 50 and respects deferral",firstSettlement(data,"Islas",first) &&
    !firstSettlement(data,"Islas",{...first,deferredAt:2}) &&
    !firstSettlement({...data,islandPop:{Islas:{jornaleros:50}}},"Islas",first));
  for (const [key,value] of Object.entries(data))
    localStorage.setItem("anno_"+key.replace(/[A-Z]/g,s=>"_"+s.toLowerCase()),JSON.stringify(value));
  const newIsland = createRoot(document.getElementById("root"));
  await act(async () => newIsland.render(React.createElement(S.AppProviders,null,React.createElement(Navigator))));
  check("first 50 Jornaleros before another island’s Alpacas",!!openRows()[0]?.querySelector('[aria-label="View island Islas"]'));
  const taskPause = () => document.querySelector(".taskHousing .qsleep");
  check("the task toolbar names its pause target",taskPause()?.textContent.includes("Pause "));
  const activeIsland = taskPause().getAttribute("aria-label").slice(6);
  await fire(taskPause(),"click");
  check("paused tasks leave the master list",taskPause().textContent.includes("Resume "+activeIsland) &&
    !openRows().some(el=>el.textContent.includes(activeIsland+":")));
  await fire(taskPause(),"click");
  await fire(answer("View island Islas"),"click");
  check("stay until the first local milestone",!!answer("Mark milestone reached for "+first.t) &&
    !btn(currentBoard(),"Go to Matthew →"));
  await fire(answer("Mark milestone reached for "+first.t),"click");
  check("after settlement the older island gets its turn before newly unlocked food",
    !!btn(currentBoard(),"Go to Matthew →") && currentBoard().textContent.includes("Waiting longer"),currentBoard().textContent.slice(0,170));
  await act(async () => newIsland.unmount());
}


{
  localStorage.clear();
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  const { pickupOrder, pickupTime } = await import(path.join(out,"lib/pickup.js"));
  check("a measured lap already includes ship items",pickupTime("10","","","",["Sailor"])===10);
  check("gear affects only relevant portions of an estimated lap",
    Math.abs(pickupTime("","10:30","1:09","1:00",["Sailor","Lader","Handler"]) - (11+0.8/1.05))<1e-8);
  const split = pickupOrder(14,2,50,10);
  check("a heavy run uses two ships five minutes apart",split.ships===2 &&
    split.interval===5 && split.slots.join()==="50,20");
  localStorage.setItem("anno_islands",JSON.stringify(["Pennytown","St Matthew"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Pennytown:"ow","St Matthew":"nw"}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Pennytown:{artisans:700}}));
  localStorage.setItem("anno_island_setups",JSON.stringify({Pennytown:{houses:{artisans:25}}}));
  localStorage.setItem("anno_quests",JSON.stringify([{...seed("Pennytown: ship in Rum"),note:BUILD_TASK_NOTE}]));
  localStorage.setItem("anno_ships",JSON.stringify([{name:"Harriet",type:"Schooner",items:["Sailor"],doing:"Idle"}]));
  const root = createRoot(document.getElementById("root"));
  await switchSection(root,"tasks");
  await fire(answer("Plan Rum for Pennytown"),"click");
  const pickup = () => document.querySelector(".pickupPlan");
  check("Rum offers Kahina and the New World from the task",pickup().textContent.includes("Madame Kahina") &&
    pickup().textContent.includes("St Matthew") && pickup().textContent.includes("34:59"),pickup().textContent);
  await fire(answer("Ship for pickup"),"click");
  await fire($(".ddpop .ddopt").find(el=>el.textContent.includes("Harriet")),"click");
  check("the selected ship brings its equipment",pickup().textContent.includes("Movement 5%"),pickup().textContent);
  await typeBuilding(pickup().querySelector("input"),"10");
  check("preview gives both stops and leaves the task open",pickup().textContent.includes("Buy 15 t") &&
    pickup().textContent.includes("Unload 15 t") && !JSON.parse(localStorage.getItem("anno_island_trade")||"{}").Pennytown,pickup().textContent);
  await fire(btn(pickup(),"I’ve arranged this purchase"),"click");
  check("only confirmation records the purchase",JSON.parse(localStorage.getItem("anno_island_trade")).Pennytown.includes("Rum"));
  await switchSection(root,"ships");
  await fire(btn(document,"Route setup"),"click");
  await fire(document.querySelector('.shipPlanner [aria-label="Plan Rum for Pennytown"]'),"click");
  check("arranged imports retain the selected ship and quantities in Route setup",
    pickup().textContent.includes("Harriet") && pickup().textContent.includes("Buy 15 t"),pickup().textContent);
  await act(async()=>root.unmount());
}

for (const onward of [true,false]) {
  localStorage.clear();
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  localStorage.setItem("anno_islands",JSON.stringify(["Taborime","Rio Verde","St Matthew","St James"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Taborime:"en","Rio Verde":"nw","St Matthew":"nw","St James":"nw"}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Taborime:{shepherds:300},"St Matthew":{jornaleros:260},"St James":{jornaleros:260}}));
  localStorage.setItem("anno_pop_cfg",JSON.stringify({supply:{Taborime:{basic:true,wants:"all",lifestyle:"all"}}}));
  localStorage.setItem("anno_island_setups",JSON.stringify({"Rio Verde":{distribution:{enabled:true,extras:[]}},Taborime:{houses:{shepherds:26}}}));
  const lines=[{t:"Poncho Darner",done:true,n:3}];
  localStorage.setItem("anno_island_checks",JSON.stringify({"St Matthew":lines,"St James":lines}));
  localStorage.setItem("anno_quests",JSON.stringify([{...seed("Taborime: ship in Ponchos"),note:BUILD_TASK_NOTE}]));
  const root = createRoot(document.getElementById("root"));
  await switchSection(root,"tasks");
  const links=()=>JSON.parse(localStorage.getItem("anno_island_links") || "[]");
  const record=()=>answer("Record shipment of Ponchos from Rio Verde to Taborime");
  const pickup=name=>answer("Record pickup of Ponchos from "+name+" to Rio Verde");
  check("both Poncho suppliers are suggestions",record() && pickup("St James") && pickup("St Matthew"));
  if (onward) {
    if (record()) await fire(record(),"click");
    check("recording the onward leg saves no pickups",links().length===1 && links()[0].from==="Rio Verde" && links()[0].to==="Taborime",links());
  } else {
    if (pickup("St James")) await fire(pickup("St James"),"click");
    check("selecting St James records just that pickup",links().length===1 &&
      links()[0].from==="St James" && links()[0].to==="Rio Verde",links());
  }
  await act(async()=>root.unmount());
}

{
  localStorage.clear();
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  localStorage.setItem("anno_islands",JSON.stringify(["Taborime","Queen Anne","St Matthew"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Taborime:"en","Queen Anne":"ct","St Matthew":"nw"}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Taborime:{shepherds:300},"St Matthew":{jornaleros:260}}));
  localStorage.setItem("anno_pop_cfg",JSON.stringify({supply:{Taborime:{basic:true,wants:"all",lifestyle:"all"}}}));
  localStorage.setItem("anno_island_setups",JSON.stringify({"Queen Anne":{sleep:true},Taborime:{houses:{shepherds:26}}}));
  localStorage.setItem("anno_island_checks",JSON.stringify({"St Matthew":[{t:"Poncho Darner",done:true,n:3}]}));
  localStorage.setItem("anno_quests",JSON.stringify([{...seed("Taborime: ship in Ponchos"),note:BUILD_TASK_NOTE}]));
  const root = createRoot(document.getElementById("root"));
  await switchSection(root,"tasks");
  await fire(answer("Set hub and ship Ponchos to Taborime"),"click");
  await fire($(".ddpop .ddopt").find(el=>el.textContent.trim()==="Queen Anne"),"click");
  const links = () => JSON.parse(localStorage.getItem("anno_island_links") || "[]");
  check("ship in Ponchos can select an empty Queen Anne as hub directly on the task",
    links().some(l=>l.from==="Queen Anne" && l.to==="Taborime" && l.good==="Ponchos" && !l.make),links());
  const sourceButton = () => answer("Plan Ponchos for Taborime");
  check("saved hub replaces Choose source on a still-short task",sourceButton()?.textContent==="From Queen Anne");
  await fire(sourceButton(),"click");
  const sourcePanel = () => document.querySelector(".pickupPlan");
  check("the saved link is distinct from extra supply",sourcePanel().textContent.includes("Source saved.") &&
    sourcePanel().textContent.includes("0 t/min extra") && !sourcePanel().textContent.includes("no surplus"));
  await typeBuilding(answer("Ponchos stock at Queen Anne"),"50");
  await fire(btn(sourcePanel(),"Save stock"),"click");
  check("stock gives temporary cover without creating a second link",sourcePanel().textContent.includes("50 t recorded") &&
    sourcePanel().textContent.includes("min if used only") && links().length===1,sourcePanel().textContent);
  await fire(btn(sourcePanel(),"Done · source saved"),"click");
  await fire(sourceButton(),"click");
  check("reopening keeps warehouse stock and ongoing shortage",sourcePanel().textContent.includes("50 t in stock") &&
    sourcePanel().textContent.includes("still needs"));
  await fire(btn(sourcePanel(),"Done · source saved"),"click");
  check("the onward shipment did not assume a St Matthew pickup",links().length===1 &&
    !links().some(l=>l.from==="St Matthew"),links());
  await act(async()=>root.unmount());
}

{
  localStorage.clear();
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  localStorage.setItem("anno_islands", JSON.stringify(["Tallulaville","Manchester","Manola"]));
  localStorage.setItem("anno_island_regions",JSON.stringify({Tallulaville:"ow",Manchester:"ow",Manola:"nw"}));
  localStorage.setItem("anno_island_pop",JSON.stringify({Manola:{jornaleros:630},Tallulaville:{farmers:500}}));
  localStorage.setItem("anno_pop_cfg",JSON.stringify({supply:{Manola:{basic:true,wants:"all",lifestyle:"all"}}}));
  localStorage.setItem("anno_island_setups",JSON.stringify({Manchester:{distribution:{enabled:true,extras:[]}},
    Manola:{houses:{jornaleros:63}}}));
  localStorage.setItem("anno_island_checks",JSON.stringify({Tallulaville:[{t:"Framework Knitters",done:true,n:3}]}));
  localStorage.setItem("anno_island_links",JSON.stringify([
    {from:"Tallulaville",to:"Manchester",good:"Work Clothes",tpm:0.585},
    {from:"Manchester",to:"Manola",good:"Work Clothes"}]));
  localStorage.setItem("anno_quests",JSON.stringify([{...seed("Manola: ship in Work Clothes"),note:BUILD_TASK_NOTE}]));
  const root = createRoot(document.getElementById("root"));
  await switchSection(root,"tasks");
  await fire(answer("Plan Work Clothes for Manola"),"click");
  const panel = document.querySelector(".pickupPlan");
  check("a partial hub delivery sizes the full load once",panel.textContent.includes("0.585 t/min allocated") &&
    panel.textContent.includes("still needs 0.36 t/min") && panel.textContent.includes("Plan for 0.945 t/min"),panel.textContent);
  await act(async()=>root.unmount());
}

{
  localStorage.clear();
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  const task="Taborime: ship in Ponchos";
  const data={
    islands:["Manola","St Matthew","Taborime"],
    island_regions:{Manola:"nw","St Matthew":"nw",Taborime:"en"},
    island_pop:{Manola:{jornaleros:630,obreros:1},"St Matthew":{jornaleros:530,obreros:20},Taborime:{shepherds:400}},
    pop_cfg:{supply:{Taborime:{basic:true,wants:"all",lifestyle:"all"}}},
    island_setups:{"St Matthew":{distribution:{enabled:true,extras:[]}}},
    island_checks:{Manola:[{t:"Alpaca Farm",n:2,done:true},{t:"Poncho Darner",n:2,done:true}]},
    island_links:[{from:"Manola",to:"St Matthew",good:"Ponchos"},{from:"St Matthew",to:"Taborime",good:"Ponchos"}],
    quests:[{...seed(task),note:BUILD_TASK_NOTE}]
  };
  for (const [key,value] of Object.entries(data)) localStorage.setItem("anno_"+key,JSON.stringify(value));
  const root=createRoot(document.getElementById("root"));
  await switchSection(root,"tasks");
  const searchTasks=answer("Search to-do list");
  await typeBuilding(searchTasks,"Poncho Darner");
  check("search finds the displayed supplier building",!!answer("Choose where to build for Taborime · Ponchos"));
  await typeBuilding(searchTasks,"");
  const location=()=>answer("Choose where to build for Taborime · Ponchos");
  const row=location()?.closest(".questrow");
  check("Ponchos shows the build and suggested island without shipment maths",
    row?.textContent.includes("Build a Poncho Darner") && location().textContent.includes("Manola") &&
    row.textContent.includes("Ponchos running low on Taborime") && !row.textContent.includes("t/min") &&
    row.querySelector('[aria-label="Ponchos · Shepherds · Lifestyle"]')?.textContent==="L",row?.textContent);
  await fire(answer("More for "+task),"click");
  check("shipment details omit queue commentary and keep alternatives tucked away",
    !/Choose source|Do this next|extra minutes waiting/.test(row.textContent) &&
    row.querySelector(".sourceChoice")?.closest("details")?.open === false);
  check("shipment figures and capacity stay available in details",
    row?.textContent.includes("Assign a ship in Fleet to check capacity.") &&
    row.textContent.includes("1.0475 of 1.28 t/min · 0.2325 short"));
  await fire(location(),"click");
  await fire($(".ddpop .ddopt").find(el=>el.textContent.includes("St Matthew")),"click");
  check("override moves production, leaving the route intact",
    location()?.textContent.includes("St Matthew") &&
    JSON.parse(localStorage.getItem("anno_island_setups")).Taborime.buildOn.Ponchos==="St Matthew" &&
    JSON.parse(localStorage.getItem("anno_island_links")).length===2 &&
    JSON.parse(localStorage.getItem("anno_quests")).some(q=>!q.done && q.t==="St Matthew: build 1× Poncho Darner"));
  await fire(location(),"click");
  await fire($(".ddpop .ddopt").find(el=>el.textContent.includes("Use recommendation")),"click");
  check("automatic choice restores Manola",location()?.textContent.includes("Manola"));
  check("the same Darner appears just once in All tasks",
    openRows().filter(r=>r.textContent.includes("Poncho Darner")).length===1);
  await fire(location().closest(".questrow").querySelector(".recordTask"),"click");
  const recorded = JSON.parse(localStorage.getItem("anno_island_checks"));
  check("checking the shipment build adds one Darner and never buys Ponchos",
    recorded.Manola.find(c=>c.t==="Poncho Darner").n===3 && !location() &&
    !JSON.parse(localStorage.getItem("anno_island_trade")||"{}").Taborime?.includes("Ponchos") &&
    !JSON.parse(localStorage.getItem("anno_quests")).some(q=>!q.done && q.t==="Manola: build 1× Poncho Darner") &&
    JSON.parse(localStorage.getItem("anno_island_links")).length===2);
  await act(async()=>root.unmount());
}

{
  localStorage.clear();
  const { BUILD_TASK_NOTE } = await import(path.join(out,"lib/autotasks.js"));
  const data={
    islands:["Tallulaville","St Matthew","Manola","Taborime"],
    island_regions:{Tallulaville:"ow","St Matthew":"nw",Manola:"nw",Taborime:"en"},
    island_pop:{Tallulaville:{workers:220},Manola:{jornaleros:630,obreros:1},Taborime:{shepherds:400}},
    pop_cfg:{supply:{Tallulaville:{basic:true,wants:"all",lifestyle:"all"},Taborime:{basic:true,wants:"all",lifestyle:"all"}}},
    island_setups:{"St Matthew":{distribution:{enabled:true,extras:[]},hold:true}},
    quests:["Tallulaville","Taborime"].map(n=>({...seed(n+": ship in Hot Sauce"),note:BUILD_TASK_NOTE}))
  };
  for (const [key,value] of Object.entries(data)) localStorage.setItem("anno_"+key,JSON.stringify(value));
  const root=createRoot(document.getElementById("root"));
  await switchSection(root,"tasks");
  const sauce=()=>openRows().filter(r=>r.textContent.includes("Hot Sauce"));
  for(const name of ["Hacienda","Hacienda Spice Farm","Hacienda Hot Sauce Factory"]) {
    const rows=sauce();
    check("one prerequisite before shipping Hot Sauce: "+name,
      rows.length===1 && rows[0].textContent.includes("Build a "+name) &&
      rows[0].textContent.includes("Manola") && !rows[0].textContent.includes("Ship in") &&
      !rows[0].querySelector(".sourceChoice"),rows.map(r=>r.textContent));
    await fire(rows[0].querySelector(".recordTask"),"click");
    check("records "+name+" only on the supplier",JSON.parse(localStorage.getItem("anno_island_checks")).Manola
      .some(c=>c.t===name && c.done && c.n===1));
  }
  check("delivery prompts return after actual production without buying or assigning a route",
    sauce().length===2 && sauce().every(r=>r.querySelector(".sourceChoice")) &&
    !JSON.parse(localStorage.getItem("anno_island_links")||"[]").length &&
    !JSON.parse(localStorage.getItem("anno_island_trade")||"{}").Taborime?.includes("Hot Sauce"),sauce().map(r=>r.textContent));
  await act(async()=>root.unmount());
}

{
  const {startSupply}=await import(path.join(out,"lib/supplyStart.js"));
  const d={islands:["Taborime","Mufasa"],islandRegions:{Taborime:"en",Mufasa:"en"},
    islandSetups:{},islandChecks:{},islandItems:{Mufasa:{fert:["Indigo","Lobster"]}},islandLinks:[],
    islandPop:{Taborime:{elders:315},Mufasa:{shepherds:0}}};
  const lobster=()=>startSupply(d,{},"Taborime","Lobsters");
  check("an empty island waits for settlement despite unlocked lobster",lobster().wait?.includes("50 Shepherds"));
  d.islandPop.Mufasa.shepherds=40;
  check("enough labour alone cannot skip the first settlement goal",!!lobster().wait);
  d.islandPop.Mufasa.shepherds=50;
  d.islandPop.Taborime.elders=299;
  check("settlement cannot skip an empire unlock",lobster().wait?.includes("300 Elders"));
  d.islandPop.Taborime.elders=300;
  check("unlocked fishery becomes ready with local workers",lobster().site?.building==="Lobster Fishery");
  d.islandChecks.Mufasa=[{t:"Indigo Farm",done:true}];
  check("jobs already filled leave too few Shepherds for lobster",lobster().wait?.includes("5 more Shepherds"));
  d.islandSetups.Mufasa={stocks:{Lobsters:{stock:8,reserve:5}}};
  check("spare warehouse goods permit a delivery without a new building",!lobster());
}

let bad = 0;
for (const x of results) {
  console.log(`${x.ok ? "ok  " : "FAIL"} - ${x.name}${x.ok || !x.detail ? "" : "  << " + x.detail}`);
  if (!x.ok) bad++;
}
if (bad) {
  console.error(`\n${bad} check(s) failed`);
  process.exit(1);
}
console.log("\nQUEST WAITING UI VERIFIED");
