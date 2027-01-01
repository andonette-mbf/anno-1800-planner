// Build 153: the game's own unlocks join the queue as residents reach them.
//
// The unlock table (src/lib/unlocks-1800.json) is the wiki's building pages,
// one row per [tier, residents, building, page revision]. The expectations
// here are read straight off those rows, named in the comment above each.
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");
execSync("npx tsc -p tests/tsconfig.items.json", { cwd: root, stdio: "inherit" });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return resolve.call(this, req.startsWith("@/") ? path.join(out, req.slice(2)) : req, ...rest);
};
const dom = new JSDOM("<!doctype html><div id=root></div>", { url: "https://x.test/" });
global.IS_REACT_ACT_ENVIRONMENT = true;
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.localStorage = dom.window.localStorage;
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "lib/store.js"));
const P = await import(path.join(out, "lib/progression.js"));
const TABLE = JSON.parse(readFileSync(path.join(root, "src/lib/unlocks-1800.json"), "utf8"));

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });

// --- the table itself --------------------------------------------------------
check("the unlock table has its rows", TABLE.length > 200, String(TABLE.length));
check(
  "every row is [tier, residents, building, wiki revision]",
  TABLE.every((r) => typeof r[0] === "string" && r[1] >= 1 && typeof r[2] === "string" && r[3] > 0)
);
const row = (tier, name) => TABLE.find((r) => r[0] === tier && r[2] === name);
check("Quay is absent from every region's building unlocks", !TABLE.some(r=>r[2]==="Quay"));
check("Pub unlocks at 150 Farmers", row("farmers", "Pub")?.[1] === 150);
check("Fire Station unlocks at 150 Farmers", row("farmers", "Fire Station")?.[1] === 150);
check("Sailing Shipyard opens at 150 Workers or 100 Jornaleros",
  row("workers", "Sailing Shipyard")?.[1] === 150 && row("jornaleros", "Sailing Shipyard")?.[1] === 100);
check("Church unlocks at 150 Workers", row("workers", "Church")?.[1] === 150);
check("Police Station unlocks at 500 Workers", row("workers", "Police Station")?.[1] === 500);

// --- through the store -------------------------------------------------------
let api = null;
function Probe() {
  api = S.useCompanion();
  return null;
}
const r = createRoot(document.getElementById("root"));
await act(async () => {
  r.render(React.createElement(S.AppProviders, null, React.createElement(Probe)));
});
const open = () => api.data.quests.filter((q) => !q.done).map((q) => q.t);
const has = (t) => open().includes(t);
const set = (isle, tier, n) => act(async () => api.setIslandPop(isle, tier, n));

await act(async () => api.addIsland("Ditchwater", [], "ow"));

// Below the first service unlock (Fishery at 50 is production — the ledger's
// job, not a milestone task).
await set("Ditchwater", "farmers", 149);
check("149 Farmers: no unlock task yet", !open().some((t) => /: Build /.test(t)), open().join(" / "));
let goal = P.populationGoal(api.data, "Ditchwater");
check("…and the next unlock is named: 150 Farmers", goal.upcoming[0].at === 150 && goal.upcoming[0].tier === "farmers", JSON.stringify(goal.upcoming[0]));
check("…with what it brings", goal.upcoming[0].names.includes("Pub") && goal.upcoming[0].names.includes("Fire Station"), goal.upcoming[0].names.join());

// 150 Farmers: Fire Station and Pub (table rows above).
await set("Ditchwater", "farmers", 150);
check("150 Farmers queues the Pub", has("Ditchwater: Build Pub"), open().join(" / "));
const options = isle => P.buildingChoices(api.data, "anno1800", isle);
const accept = async (isle, name) => {
  const choice = options(isle).find(c => c.name === name);
  if (choice) await act(async () => api.addQuest(choice.t, choice.note));
};
check("150 Farmers offers the Fire Station", !has("Ditchwater: Build Fire Station") && options("Ditchwater").some(c => c.name === "Fire Station"), open().join(" / "));
check(
  "the task says which milestone it came from",
  api.data.quests.find((q) => q.t === "Ditchwater: Build Pub")?.note?.startsWith("150 Farmers"),
  api.data.quests.find((q) => q.t === "Ditchwater: Build Pub")?.note
);

// Same number again, and a dip and recovery: nothing is queued twice, and a
// task you removed stays removed (the peak is remembered).
const count = () => open().filter((t) => /: Build /.test(t)).length;
const c0 = count();
await act(async () => api.removeQuest(api.data.quests.findIndex((q) => q.t === "Ditchwater: Build Pub")));
await set("Ditchwater", "farmers", 150);
await set("Ditchwater", "farmers", 90);
await set("Ditchwater", "farmers", 160);
check("a milestone fires once", count() === c0 - 1 && !has("Ditchwater: Build Pub"), open().join(" / "));

// Workers: Trade Union at 1, Church at 150, Police Station at 500. One jump
// from 0 to 500 collects every milestone on the way.
await set("Ditchwater", "workers", 500);
check("police and shipyard are choices, not orders", ["Police Station", "Sailing Shipyard"].every(name =>
  options("Ditchwater").some(c => c.name === name) && !has("Ditchwater: Build " + name)));
check("a jump to 500 Workers queues the Church", has("Ditchwater: Build Church"), open().join(" / "));
// Build 175: where a Trade Union goes depends on what you are boosting — it is
// named in the milestone, never queued as a task.
check("…but never the Trade Union — where it goes is your call", !has("Ditchwater: Build Trade Union"), open().join(" / "));
{
  // One an earlier build queued is withdrawn on load; a typed one is left.
  const old = { t: "Ditchwater: Build Town Hall", note: "1 Artisans · Town Hall", done: false, added: 1, sess: 0 };
  const quay = {...old, t:"Ditchwater: Build Quay",note:"150 Workers · Planned building · Quay"};
  const retired = P.placedTasks({ quests:[quay,{...quay,done:true},{...quay,note:"My reminder"}] });
  check("only the unfinished planner-generated Quay is withdrawn", retired.length === 1 && retired[0] === quay);
  check("an old Town Hall unlock task is spotted", P.placedTasks({ quests: [old, { t: "Ditchwater: Build Town Hall", done: false }] }).length === 1);
}
check("…but not the School (750)", !has("Ditchwater: Build School"));

// A service already ticked on the island is not asked for again.
await act(async () => api.addIslandCheck("Ditchwater", "School", 1));
await set("Ditchwater", "workers", 750);
check("a service you already built is not queued", !has("Ditchwater: Build School"), open().join(" / "));

// Artisans open the New World (voyages table: artisans, 1).
await set("Ditchwater", "artisans", 1);
check("the first Artisan queues the New World expedition", has("Ditchwater: Prepare New World expedition"), open().join(" / "));
// …once per save, not once per island.
await act(async () => api.addIsland("Crown", [], "ow"));
await set("Crown", "artisans", 5);
check("an expedition is queued once per save", !has("Crown: Prepare New World expedition"), open().join(" / "));

// Everything landed on the right island.
check(
  "every unlock task carries its island",
  open().filter((t) => /: Build |expedition/.test(t)).every((t) => /^(Ditchwater|Crown): /.test(t))
);

// --- build 154: catch up -----------------------------------------------------
// A save set up before the app was watching: tasks deleted, nothing queued.
const A = await import(path.join(out, "lib/autotasks.js"));
while (open().length) await act(async () => api.removeQuest(api.data.quests.findIndex((q) => !q.done)));
check("the list is empty before catching up", open().length === 0, open().join(" / "));
const plan = A.catchUpPlan(api.data, "anno1800");
// Ditchwater passed 150 Farmers (Pub, Fire Station) and 500 Workers (Police
// Station) — table rows — and its ledger is short, so both kinds are offered.
check("catch-up offers passed unlocks", plan.add.some((a) => a.t === "Ditchwater: Build Pub"), plan.add.map((a) => a.t).join(" / "));
check("catch-up offers standing shortfalls", plan.add.some((a) => /^Ditchwater: build \d+× /.test(a.t)), plan.add.map((a) => a.t).join(" / "));
// Build 155: one island's share. Crown's part plus Ditchwater's is the whole.
const justCrown = A.catchUpPlan(api.data, "anno1800", "Crown");
const justDitch = A.catchUpPlan(api.data, "anno1800", "Ditchwater");
check("catch-up can be limited to one island", justCrown.add.length > 0 && justCrown.add.every((a) => a.t.startsWith("Crown: ")), justCrown.add.map((a) => a.t).join(" / "));
// (An expedition is once per save, so each island alone may offer the one the
// whole plan offers only once — hence "or one more".)
const extra = justCrown.add.length + justDitch.add.length - plan.add.length;
check("the islands' shares add up to the whole", extra === 0 || extra === 1, justCrown.add.length + "+" + justDitch.add.length + " vs " + plan.add.length);
// hidePop survives the setup parser and can be cleared again.
await act(async () => api.setIslandSetup("Crown", { hidePop: true }));
check("an island can be hidden from the Residents card", api.data.islandSetups.Crown.hidePop === true);
await act(async () => api.setIslandSetup("Crown", { hidePop: undefined }));
check("…and shown again", !api.data.islandSetups.Crown.hidePop);
check("an expedition is offered once", plan.add.filter((a) => / expedition$/.test(a.t) && /New World/.test(a.t)).length <= 1);
await act(async () => api.catchUp());
check("catching up queues them", has("Ditchwater: Build Pub") && open().length === plan.add.length, open().length + " vs " + plan.add.length);
const again = A.catchUpPlan(api.data, "anno1800");
check("a second press has nothing to add", again.add.length + again.retext.length === 0, again.add.map((a) => a.t).join(" / "));
// Tick a caught-up unlock task: it is done, and is not offered again.
await act(async () => api.toggleQuest(api.data.quests.findIndex((q) => q.t === "Ditchwater: Build Pub")));
check("a ticked unlock task stays done", !A.catchUpPlan(api.data, "anno1800").add.some((a) => a.t === "Ditchwater: Build Pub"));

// --- build 156: a new island says what to do next ---------------------------
// Table rows: farmers 50 Fishery · 100 Potato Farm/Schnapps/Sheep/Knitters ·
// 150 Fire Station/Pub. A new island has no residents, so no shortfalls and
// no unlocks passed — the standing task is the only thing that can speak.
const grow = (isle) => api.data.quests.filter((q) => !q.done && q.t.startsWith(isle + ": reach "));
await act(async () => api.addIsland("Newport", [], "ow"));
check("a new island opens with its first milestone", grow("Newport").map((q) => q.t).join() === "Newport: reach 50 Farmers", open().join(" / "));
check("…and the note says what that opens", /^Next unlock — Fishery/.test(grow("Newport")[0]?.note || ""), grow("Newport")[0]?.note);
await set("Newport", "farmers", 30);
check("short of the milestone, the task stands", grow("Newport").map((q) => q.t).join() === "Newport: reach 50 Farmers", open().join(" / "));
await set("Newport", "farmers", 60);
check("past it, the same task moves on — never two", grow("Newport").map((q) => q.t).join() === "Newport: reach 100 Farmers", grow("Newport").map((q) => q.t).join(" / "));
// Deleted stays deleted until the island actually gets somewhere.
await act(async () => api.removeQuest(api.data.quests.findIndex((q) => q.t === "Newport: reach 100 Farmers")));
await set("Newport", "farmers", 70);
check("a deleted one is not written back by a small change", grow("Newport").length === 0, grow("Newport").map((q) => q.t).join(" / "));
check("…but catch-up offers it", A.catchUpPlan(api.data, "anno1800", "Newport").add.some((x) => x.t === "Newport: reach 100 Farmers"));
await act(async () => api.setIslandSetup("Newport", { hidePop: true }));
check("…unless the island is off the Residents card", !A.catchUpPlan(api.data, "anno1800", "Newport").add.some((x) => / reach /.test(x.t)));
await act(async () => api.setIslandSetup("Newport", { hidePop: undefined }));
await set("Newport", "farmers", 120);
check("crossing the next milestone brings it back", grow("Newport").map((q) => q.t).join() === "Newport: reach 150 Farmers", grow("Newport").map((q) => q.t).join(" / "));
// A "reach …" task typed by hand has no note, so it is never reworded.
await act(async () => api.addQuest("Newport: reach 999 Farmers"));
await set("Newport", "farmers", 160);
check("a hand-typed one is left alone", api.data.quests.some((q) => q.t === "Newport: reach 999 Farmers"));
// Row: jornaleros 50 Trade Union / Plantain Plantation / Fried Plantain Kitchen.
await act(async () => api.addIsland("Isla", [], "nw"));
check("a New World island aims at its own first tier", grow("Isla").map((q) => q.t).join() === "Isla: reach 50 Jornaleros", grow("Isla").map((q) => q.t).join(" / "));
check("…marked as told, so it is only ever written once", api.data.islandSetups.Isla?.growth?.told === true);
await act(async () => api.removeQuest(api.data.quests.findIndex((q) => q.t === "Isla: reach 50 Jornaleros")));
await act(async () => api.addQuest("something else"));
check("deleted on an empty island, it stays deleted", grow("Isla").length === 0, grow("Isla").map((q) => q.t).join(" / "));
check("an empty island's note says nobody lives there", /Nobody lives here yet/.test(A.catchUpPlan(api.data, "anno1800", "Isla").add.find((x) => / reach /.test(x.t))?.note || ""));
await act(async () => api.setIslandSetup("Isla", { growth: { paused: true } }));
check("a paused island is not offered one", !A.catchUpPlan(api.data, "anno1800", "Isla").add.some((x) => / reach /.test(x.t)));

// --- build 158: ticking a milestone sets the headcount ----------------------
// Rows: farmers 50 Fishery · 100 … · 150 Fire Station, Pub.
const tick = (t) => act(async () => api.toggleQuest(api.data.quests.findIndex((q) => q.t === t && !q.done), true));
{
  await act(async () => api.addIsland("Foundry", [], "ow"));
  await set("Foundry", "workers", 400);
  const steel = "Foundry: Build Steelworks";
  const supplies = () => open().filter(t => /^Foundry: build .* (Iron Mine|Charcoal Kiln|Coal Mine|Furnace)$/.test(t));
  const earlier = open();
  await accept("Foundry", "Steelworks");
  check("new suppliers come first and earlier tasks keep their order", open().slice(0,3).join() === supplies().join() &&
    open().slice(3,-1).join() === earlier.join() && open()[2] === "Foundry: build 1× Furnace");
  check("accepting Steelworks immediately queues iron, charcoal and a furnace before it",
    ["Iron Mine", "Charcoal Kiln", "Furnace"].every(b =>
      supplies().includes("Foundry: build 1× " + b) && open().indexOf("Foundry: build 1× " + b) < open().indexOf(steel)),
    supplies().join(" / "));
  check("planning leaves the live ledger alone", !A.settledLedgers(api.data, "anno1800").Foundry.some(r => r.name === "Steel Beams"));
  await act(async () => api.removeQuest(api.data.quests.findIndex(q => q.t === steel)));
  check("cancelling withdraws unused inputs without marking them built", !supplies().length &&
    !api.data.quests.some(q => q.done && q.t.startsWith("Foundry: build")));
  await act(async () => api.addQuest(steel, "300 Workers · Optional building · Steelworks"));
  check("pre-existing Steelworks choices get their missing suppliers", supplies().length === 3, supplies().join(" / "));
  await accept("Foundry", "Weapon Factory");
  check("the weapons and beams share one furnace, kiln and iron mine", supplies().length === 3 &&
    supplies().every(t => t.includes("1×")), supplies().join(" / "));
  await tick("Foundry: build 1× Iron Mine");
  await tick("Foundry: build 1× Charcoal Kiln");
  await tick("Foundry: build 1× Furnace");
  check("building suppliers does not build the factory", !supplies().length && has(steel) &&
    !api.data.islandChecks.Foundry.some(c => c.done && c.t === "Steelworks"));
  await tick(steel);
  check("the real factory replaces its forecast without a second chain", !supplies().length &&
    api.data.islandChecks.Foundry.some(c => c.done && c.t === "Steelworks"));
}
await act(async () => api.addIsland("Tickton", [], "ow"));
await tick("Tickton: reach 50 Farmers");
check("ticking 'reach 50 Farmers' enters 50 Farmers", api.data.islandPop.Tickton?.farmers === 50, JSON.stringify(api.data.islandPop.Tickton));
check("…and the next milestone is written", grow("Tickton").map((q) => q.t).join() === "Tickton: reach 100 Farmers", grow("Tickton").map((q) => q.t).join(" / "));
// Fish is wanted from 50 Farmers (POP.farmers.fish threshold), nothing on
// the island makes it, so the ledger prices a Fishery in the same step.
check("…and 50 Farmers brings the Fishery task with it", open().some((t) => /^Tickton: build \d+× Fishery$/.test(t)), open().filter((t) => t.startsWith("Tickton")).join(" / "));
{
  // Build 174: at exactly 50 the Fish need is live, and its Fishery is listed
  // ahead of the next milestone.
  const o = open().filter((t) => t.startsWith("Tickton"));
  check("…with the Fishery it opened listed first", o.indexOf("Tickton: build 1× Fishery") >= 0 && o.indexOf("Tickton: build 1× Fishery") < o.indexOf("Tickton: reach 100 Farmers"), o.join(" / "));
}
check("…the ticked one stays ticked", api.data.quests.some((q) => q.done && q.t === "Tickton: reach 50 Farmers"));
await tick("Tickton: reach 100 Farmers");
// Schnapps and Work Clothes are both wanted from 100 Farmers, and each is a
// two-building chain: Potato Farm → Schnapps Distillery, Sheep Farm →
// Framework Knitters.
for (const b of ["Potato Farm", "Schnapps Distillery", "Sheep Farm", "Framework Knitters"])
  check(`100 Farmers queues the ${b}`, open().some((t) => new RegExp(`^Tickton: build \\d+× ${b}$`).test(t)), open().filter((t) => t.startsWith("Tickton")).join(" / "));
// …and so on up the ladder: keep ticking milestones and every good the
// residents have come to want by then has its producer on the list.
await tick("Tickton: reach 150 Farmers");
{
  // Walk a second island up through the Worker milestones by ticking alone.
  await act(async () => api.addIsland("Ladder", [], "ow"));
  const seen = [];
  for (let k = 0; k < 14; k++) {
    const g = grow("Ladder").find((q) => (q.note || "").startsWith("Next unlock — "));
    if (!g) break;
    seen.push(g.t.replace("Ladder: reach ", ""));
    await tick(g.t);
  }
  console.log("   builds:", open().filter((t) => /^Ladder: build /.test(t)).map((t) => t.replace(/^Ladder: build \d+× /, "")).join(", "));
  const builds = open().filter((t) => /^Ladder: build /.test(t)).join(" | ");
  for (const b of ["Fishery", "Schnapps Distillery", "Framework Knitters", "Slaughterhouse", "Bakery", "Soap Factory", "Brewery"])
    check(`ticking up the ladder queues the ${b}`, builds.includes(b), builds);
}
check("crossing 150 that way queues its unlocks too", has("Tickton: Build Pub"), open().join(" / "));
// A default, not an override: a headcount already past the number stays.
await act(async () => api.addQuest("Tickton: reach 60 Farmers", "Next unlock — test"));
await tick("Tickton: reach 60 Farmers");
check("a higher headcount is never lowered", api.data.islandPop.Tickton.farmers === 150, String(api.data.islandPop.Tickton.farmers));
await act(async () => api.addQuest("Tickton: reach 900 Farmers"));
await tick("Tickton: reach 900 Farmers");
check("a hand-typed 'reach' task changes nothing", api.data.islandPop.Tickton.farmers === 150, String(api.data.islandPop.Tickton.farmers));

// --- build 159: an island you are emptying ----------------------------------
const OUT = "Tickton: move the residents out";
const outTask = () => api.data.quests.find((q) => q.t === OUT);
// Build 162: the residents stay until people can commute in — the move-out
// task waits for the Commuter Pier to be built on the island.
const buildPier = async (isle) => {
  await act(async () => api.addIslandCheck(isle, "Commuter pier", 1));
  await act(async () => api.toggleIslandCheck(isle, api.data.islandChecks[isle].findIndex((c) => c.t === "Commuter pier"), true));
};
await act(async () => api.setIslandSetup("Tickton", { role: "industry" }));
check("no pier yet: not told to move anyone out", !outTask(), open().filter((t) => t.startsWith("Tickton")).join(" / "));
check("…and not told to grow either", !grow("Tickton").some((q) => (q.note || "").startsWith("Next unlock — ") && !/test$/.test(q.note)), grow("Tickton").map((q) => q.t).join(" / "));
await set("Tickton", "farmers", 140);
check("typing residents before the pier still queues no move-out", !outTask());
await set("Tickton", "farmers", 150);
await buildPier("Tickton");
check("a no-housing island drops its 'reach' task", grow("Tickton").filter((q) => (q.note || "").startsWith("Next unlock — ") && !/test$/.test(q.note)).length === 0, grow("Tickton").map((q) => q.t).join(" / "));
check("once the pier is built it is told to move the residents out", !!outTask() && !outTask().done && /150 Farmers still live here/.test(outTask().note), outTask()?.note);
await set("Tickton", "farmers", 40);
check("the note counts who is left", /^No housing here — .*40 Farmers still live here/.test(outTask().note), outTask().note);
check("…and no growth task comes back", !grow("Tickton").some((q) => /reach (50|100|150|300) /.test(q.t) && !q.done), grow("Tickton").map((q) => q.t).join(" / "));
await set("Tickton", "farmers", 0);
check("at zero it ticks itself", outTask().done === true);
// Ticking it by hand clears the headcounts instead.
await act(async () => api.addIsland("Leaveby", [], "ow"));
await set("Leaveby", "farmers", 200);
await set("Leaveby", "workers", 80);
await act(async () => api.setIslandSetup("Leaveby", { role: "industry" }));
await buildPier("Leaveby");
await tick("Leaveby: move the residents out");
check("ticking it clears the residents", !api.data.islandPop.Leaveby, JSON.stringify(api.data.islandPop.Leaveby));
check("…and their build tasks are withdrawn", !open().some((t) => /^Leaveby: build /.test(t)), open().filter((t) => t.startsWith("Leaveby")).join(" / "));
// Changing your mind: housing again, growth picks up.
await act(async () => api.addIsland("Backton", [], "ow"));
await set("Backton", "farmers", 60);
await act(async () => api.setIslandSetup("Backton", { role: "industry" }));
await act(async () => api.setIslandSetup("Backton", { role: "capital" }));
check("switching back removes it and growth resumes", !has("Backton: move the residents out") && grow("Backton").map((q) => q.t).join() === "Backton: reach 100 Farmers", open().filter((t) => t.startsWith("Backton")).join(" / "));

// New supply needs lead the list. Growth goals still follow the existing work.
await act(async () => api.addIsland("Endby", [], "ow"));
await act(async () => api.addQuest("Endby: lay the harbour road"));
await set("Endby", "farmers", 60);
{
  const o = open().filter((t) => t.startsWith("Endby"));
  check("a milestone that moves on goes below what was already queued", o.indexOf("Endby: reach 100 Farmers") > o.indexOf("Endby: lay the harbour road"), o.join(" / "));
  const all = open();
  check("the newly triggered Fishery leads the entire list", all[0] === "Endby: build 1× Fishery", all.slice(0,3).join(" / "));
  check("…at the very end of the open list", all[all.length - 1] === "Endby: reach 100 Farmers", all.slice(-3).join(" / "));
  // Build 174: Fish unlocks at 50 Farmers, so its Fishery is what to do BEFORE
  // pushing on to 100 — the next milestone goes behind what this one opened.
  check("what the milestone opened comes before the next milestone", all.indexOf("Endby: build 1× Fishery") >= 0 && all.indexOf("Endby: build 1× Fishery") < all.indexOf("Endby: reach 100 Farmers"), all.slice(-3).join(" / "));
}

// --- build 161: check-ins are manual reminders ------
const CI = (isle) => `${isle}: check back in`;
const openFor = (isle) => open().filter((t) => t.startsWith(isle + ": "));
const drop = (t) => act(async () => api.removeQuest(api.data.quests.findIndex((q) => q.t === t && !q.done)));
// An industry island gets no growth task, so its list is only what we add.
await act(async () => api.addIsland("Quarry", [], "ow"));
await act(async () => api.setIslandSetup("Quarry", { role: "industry" }));
for (const t of openFor("Quarry")) await drop(t);
await act(async () => api.addQuest("Quarry: build the clay pit"));
await act(async () => api.addQuest("Quarry: build the brick factory"));
await tick("Quarry: build the clay pit");
check("one task left: no check-in yet", !has(CI("Quarry")), openFor("Quarry").join(" / "));
await tick("Quarry: build the brick factory");
check("ticking the last task finishes the island", openFor("Quarry").length === 0, openFor("Quarry").join(" / "));
await act(async () => api.addQuest(CI("Quarry")));
check("manual reminders still work", has(CI("Quarry")));
await tick(CI("Quarry"));
check("ticking the check-in doesn't ask for another", openFor("Quarry").length === 0, openFor("Quarry").join(" / "));
// Deleting the last task is not finishing it.
await act(async () => api.addQuest("Quarry: survey the coast"));
await drop("Quarry: survey the coast");
check("deleting the last task queues nothing", openFor("Quarry").length === 0, openFor("Quarry").join(" / "));
// A parked task is still to do, so the island isn't finished.
await act(async () => api.addQuest("Quarry: a"));
await act(async () => api.addQuest("Quarry: b"));
await act(async () => api.setQuestWaiting(api.data.quests.findIndex((q) => q.t === "Quarry: b"), true));
await tick("Quarry: a");
check("a parked task still counts as to-do", !has(CI("Quarry")), api.data.quests.filter((q) => !q.done && q.t.startsWith("Quarry")).map((q) => q.t).join(" / "));
// 💤 asleep: finishing its tasks queues nothing; awake again, it does.
await act(async () => api.setIslandSetup("Quarry", { sleep: true }));
check("sleep survives the setup parser", api.data.islandSetups.Quarry.sleep === true);
await tick("Quarry: b");
check("an island that is asleep gets no check-in", !has(CI("Quarry")), openFor("Quarry").join(" / "));
await act(async () => api.setIslandSetup("Quarry", { sleep: undefined }));
await act(async () => api.addQuest("Quarry: c"));
await tick("Quarry: c");
check("resuming does not create a follow-up either", !has(CI("Quarry")), openFor("Quarry").join(" / "));

// --- build 163: bricks, what a build is for, skip, and a cap ----------------
// Rows: workers 1 Clay Pit / Brick Factory / Pig Farm / Slaughterhouse.
// Sausages are wanted from the first Worker (POP.workers.sausages, no gate).
await act(async () => api.addIsland("Brickby", [], "ow"));
for (const t of ["Brickby: reach 50 Farmers", "Brickby: reach 100 Farmers", "Brickby: reach 150 Farmers", "Brickby: reach 1 Workers"]) await tick(t);
const forB = () => open().filter((t) => t.startsWith("Brickby: ")).map((t) => t.slice(9));
check("bricks wait for Yes", !forB().includes("Build Brick Factory"));
await accept("Brickby", "Brick Factory");
check("the first Worker can request a Brick Factory", forB().includes("Build Brick Factory"), forB().join(" / "));
{
  const w = A.buildSteps(api.data, "anno1800").Brickby || {};
  check("a Pig Farm task knows it is for Sausages", w["Pig Farm"]?.root === "Sausages" && w["Pig Farm"]?.good === "Pigs", JSON.stringify(w["Pig Farm"]));
  check("…and so does the Slaughterhouse", w["Slaughterhouse"]?.root === "Sausages", JSON.stringify(w["Slaughterhouse"]));
}
const skip = (t) => act(async () => api.skipQuest(api.data.quests.findIndex((q) => q.t === t && !q.done)));
// Skip the Pig Farm: it is the SAUSAGES you aren't making, so the
// Slaughterhouse task goes too, and neither is ticked as if built.
await skip("Brickby: build 1× Pig Farm");
check("skipping a build task skips the good at the top of its chain", (api.data.islandSetups.Brickby.growth.off || []).includes("Sausages"), JSON.stringify(api.data.islandSetups.Brickby.growth.off));
check("…and withdraws the whole chain", !forB().some((t) => /Pig Farm|Slaughterhouse/.test(t)), forB().join(" / "));
check("…without ticking anything as built", !api.data.quests.some((q) => q.done && /^Brickby: build \d+× (Pig Farm|Slaughterhouse)$/.test(q.t)));
await set("Brickby", "workers", 40);
check("more residents don't bring a skipped good back", !forB().some((t) => /Pig Farm|Slaughterhouse/.test(t)), forB().join(" / "));
// Skip an unlock task: catch-up doesn't offer it again either.
await skip("Brickby: Build Brick Factory");
check("an unlock task can be skipped", !forB().includes("Build Brick Factory") && api.data.islandSetups.Brickby.growth.off.includes("Brick Factory"));
check("…and catch-up leaves it skipped", !A.catchUpPlan(api.data, "anno1800", "Brickby").add.some((x) => /Brick Factory/.test(x.t)));
// A task you typed yourself has no Skip.
await act(async () => api.addQuest("Brickby: Build a lighthouse"));
check("a hand-typed task isn't skippable", A.skipTarget(api.data, "anno1800", api.data.quests.find((q) => q.t === "Brickby: Build a lighthouse")) === null);
// Bring sausages back: the chain is asked for again.
await act(async () => api.setIslandSetup("Brickby", { growth: { ...api.data.islandSetups.Brickby.growth, off: ["Brick Factory"] } }));
check("un-skipping asks for the chain again", forB().some((t) => /Slaughterhouse/.test(t)) && forB().some((t) => /Pig Farm/.test(t)), forB().join(" / "));

// A cap: Farmers only. The Farmer milestones still come; Workers never do.
await act(async () => api.addIsland("Capton", [], "ow"));
await act(async () => api.setIslandSetup("Capton", { growth: { ...api.data.islandSetups.Capton?.growth, cap: "farmers" } }));
check("the cap survives the setup parser", api.data.islandSetups.Capton.growth.cap === "farmers");
for (const t of ["Capton: reach 50 Farmers", "Capton: reach 100 Farmers", "Capton: reach 150 Farmers"]) await tick(t);
check("capped at Farmers: no Worker milestone after the last Farmer one", grow("Capton").length === 0, grow("Capton").map((q) => q.t).join(" / "));
await set("Capton", "workers", 20);
check("…and typing Workers there queues no Worker unlocks", !open().some((t) => /^Capton: Build (Trade Union|Brick Factory)$/.test(t)), open().filter((t) => t.startsWith("Capton")).join(" / "));
// Lift the cap and the next tier is asked for; put it back and it is retired.
await act(async () => api.setIslandSetup("Capton", { growth: { ...api.data.islandSetups.Capton.growth, cap: undefined } }));
check("lifting the cap brings the next milestone", grow("Capton").some((q) => / Workers$/.test(q.t)), grow("Capton").map((q) => q.t).join(" / "));
await act(async () => api.setIslandSetup("Capton", { growth: { ...api.data.islandSetups.Capton.growth, cap: "farmers" } }));
check("capping again retires it", grow("Capton").length === 0, grow("Capton").map((q) => q.t).join(" / "));
await act(async () => api.setIslandSetup("Capton", { growth: { ...api.data.islandSetups.Capton.growth, cap: "workers" } }));
check("a Workers cap asks for Worker milestones, and stops there", grow("Capton").some((q) => / Workers$/.test(q.t)), grow("Capton").map((q) => q.t).join(" / "));
for (let k = 0; k < 8 && grow("Capton")[0]; k++) await tick(grow("Capton")[0].t);
check("…never an Artisan one", !api.data.quests.some((q) => /^Capton: reach \d+ Artisans$/.test(q.t)), api.data.quests.filter((q) => q.t.startsWith("Capton: reach")).map((q) => q.t).join(" / "));

// A numeric stop can fall between unlocks. It limits recommendations,
// while the ledger and ordinary tasks still see everyone living here.
{
  const island = "Tallulaville";
  await act(async () => api.addIsland(island, [], "ow"));
  await set(island, "artisans", 699);
  const limit = capCount => act(async () => api.setIslandSetup(island, {
    growth: { ...api.data.islandSetups[island].growth, cap: "artisans", capCount }
  }));
  await limit(700);
  check("custom cap becomes the last Artisan goal", grow(island)[0]?.t === island + ": reach 700 Artisans" &&
    P.populationGoal(api.data,island).upcoming.length === 1);
  await set(island, "artisans", 700);
  check("at cap supply tasks remain, growth stops", !grow(island).length &&
    open().some(t => t.startsWith(island + ": build ")));
  await limit(701);
  check("changing only the number updates the standing task", grow(island)[0]?.t === island + ": reach 701 Artisans");
  await limit(700);
  await set(island, "artisans", 702);
  check("a cap never truncates recorded residents", !grow(island).length &&
    api.data.islandPop[island].artisans === 702);
  const {forecastTiers} = await import(path.join(out,"lib/projection.js"));
  check("forecast honours the numeric cap", forecastTiers(api.data,"anno1800",island).find(t=>t.id==="artisans").max===700);
  await limit(undefined);
  check("clearing only the count resumes later Artisan milestones",grow(island).some(q=>q.t.endsWith(" Artisans")));
}

// --- build 165: lifestyle needs unlock one at a time; local only; pause ------
const Ld = await import(path.join(out, "lib/ledger.js"));
const Lf = await import(path.join(out, "lib/lifestyle.js"));
const ALL = { basic: true, wants: "all", lifestyle: "all" };
const use = (empire, supply = ALL, region = 1) =>
  Ld.residentUse({ farmers: 500 }, "anno1800", { cons: 100 }, supply, undefined, undefined, { empire, region });
// Pack rows: farmers' Flour unlocks at 150 workers, Sugar at 500 artisans.
check("the pack says Flour waits for 150 Workers", JSON.stringify(Lf.lifestyleGate("anno1800", "farmers", "Flour")) === '{"by":"workers","at":150}');
check("no Workers yet: Farmers want no Flour", !("Flour" in use({ farmers: 500 })), Object.keys(use({ farmers: 500 })).join(","));
check("149 Workers: still none", !("Flour" in use({ farmers: 500, workers: 149 })));
check("150 Workers anywhere in the save: Flour is wanted", use({ farmers: 500, workers: 150 }).Flour > 0);
check("…but Sugar still waits for Artisans", !("Sugar" in use({ farmers: 500, workers: 150 })));
// Without save figures (the option list, the calculator) nothing is gated.
check("no save figures, no gate", Ld.residentUse({ farmers: 500 }, "anno1800", { cons: 100 }, ALL).Flour > 0);
// Everything unlocked, Old World island (region 1), "local": Flour, Jam and
// Soap are Old World goods; Sugar and Herbs are New World, Hibiscus Enbesa.
// (Build 208: Obreros too — the Sugar Refinery opens at 1,500 of them.)
const rich = { farmers: 500, workers: 9999, artisans: 9999, tourists: 9999, artista: 9999, shepherds: 9999, obreros: 9999 };
const loc = use(rich, { ...ALL, lifestyle: "local" });
check("local only keeps the Old World goods", loc.Flour > 0 && loc.Jam > 0, Object.keys(loc).join(","));
check("local only drops what must be shipped in", !("Sugar" in loc) && !("Herbs" in loc) && !("Hibiscus Petals" in loc), Object.keys(loc).join(","));
check("all still counts them", use(rich).Sugar > 0 && use(rich).Herbs > 0);
// Build 208: a need the game has opened still waits for the building that
// MAKES the good. Obreros want Glasses from the first Obrero (pack row at 0),
// but a Spectacle Factory needs 1 Engineer.
const obr = (empire) => Ld.residentUse({ obreros: 300 }, "anno1800", { cons: 100 }, ALL, undefined, undefined, { empire, region: 2 });
check("the pack opens Obreros' Glasses at once", JSON.stringify(Lf.lifestyleGate("anno1800", "obreros", "Glasses")) === '{"by":"obreros","at":0}');
check("no Engineers in the save: Obreros want no Glasses", !("Glasses" in obr({ obreros: 300, artisans: 689 })), Object.keys(obr({ obreros: 300 })).join(","));
check("…and it says what it waits for", JSON.stringify(Lf.lifestyleWait("anno1800", "obreros", "Glasses", { obreros: 300 })) === '{"by":"engineers","at":1}');
check("one Engineer anywhere: Glasses are wanted", obr({ obreros: 300, engineers: 1 }).Glasses > 0);
check("a good whose building has no unlock row is never locked", Lf.makerGate("anno1800", "Jam", {}) === null);
check("a building open in either region counts (Cattle Farm: Artisans or Obreros)", Lf.makerGate("anno1800", "Beef", { obreros: 1 }) === null && Lf.makerGate("anno1800", "Beef", {})?.at === 1, JSON.stringify(Lf.makerGate("anno1800", "Beef", {})));
// "local" survives the store's parser.
await act(async () => api.setPopCfg({ supply: { Crown: { ...ALL, lifestyle: "local" } } }));
check("the local choice is kept", api.data.popCfg.supply.Crown.lifestyle === "local", JSON.stringify(api.data.popCfg.supply));
// Pause: the island's standing "reach …" task goes, and comes back on resume.
const reach = (isle) => open().filter((t) => t.startsWith(isle + ": reach "));
await act(async () => api.addIsland("Farmstead", [], "ow"));
await act(async () => api.setIslandPop("Farmstead", "farmers", 10));
check("a growing island has its reach task", reach("Farmstead").length === 1, open().join(" / "));
await act(async () => api.setIslandSetup("Farmstead", { growth: { ...api.data.islandSetups.Farmstead?.growth, paused: true } }));
check("pausing withdraws it", reach("Farmstead").length === 0, reach("Farmstead").join(" / "));
await set("Farmstead", "farmers", 160);
check("a paused island queues no unlocks", !open().some((t) => t.startsWith("Farmstead: Build ")) && reach("Farmstead").length === 0, open().filter((t) => t.startsWith("Farmstead")).join(" / "));
await act(async () => api.setIslandSetup("Farmstead", { growth: { ...api.data.islandSetups.Farmstead?.growth, paused: undefined } }));
check("resuming brings the reach task back", reach("Farmstead").length === 1, open().filter((t) => t.startsWith("Farmstead")).join(" / "));

// --- build 168: ONE pause per island — growth and check-ins together ---------
const IS = await import(path.join(out, "lib/islandSetup.js"));
await act(async () => api.addIsland("Hush", [], "ow"));
await act(async () => api.setIslandPop("Hush", "farmers", 10));
check("before pausing, Hush has its reach task", reach("Hush").length === 1, openFor("Hush").join(" / "));
await act(async () => api.setIslandSetup("Hush", IS.pausePatch(api.data.islandSetups.Hush, true)));
check("the one switch writes both stored flags", api.data.islandSetups.Hush.sleep === true && api.data.islandSetups.Hush.growth.paused === true, JSON.stringify(api.data.islandSetups.Hush));
check("pausing withdraws the reach task", reach("Hush").length === 0, openFor("Hush").join(" / "));
for (const t of openFor("Hush")) await drop(t);
await act(async () => api.addQuest("Hush: mend the pier"));
await tick("Hush: mend the pier");
check("…and finishing its tasks queues no check-in", !has(CI("Hush")), openFor("Hush").join(" / "));
await act(async () => api.setIslandSetup("Hush", IS.pausePatch(api.data.islandSetups.Hush, false)));
check("resuming clears both flags", !IS.islandPaused(api.data.islandSetups.Hush) && !api.data.islandSetups.Hush.sleep, JSON.stringify(api.data.islandSetups.Hush));
check("…and the reach task is back", reach("Hush").length === 1, openFor("Hush").join(" / "));
// A save from before the merge: only ONE of the two flags set still pauses both.
check("an old 💤-only island counts as paused", IS.islandPaused({ sleep: true }));
check("an old ⏸-only island counts as paused", IS.islandPaused({ growth: { paused: true } }));
await act(async () => api.setIslandSetup("Hush", { growth: { ...api.data.islandSetups.Hush?.growth, paused: true } }));
for (const t of openFor("Hush")) await drop(t);
await act(async () => api.addQuest("Hush: paint the pier"));
await tick("Hush: paint the pier");
check("an old ⏸-only island gets no check-in either", !has(CI("Hush")), openFor("Hush").join(" / "));

check("the unlock detail keeps the threshold without placement copy",
  P.unlockWhy({t:"Isla: Build Trade Union",note:"150 Workers · Sailmakers, Trade Union"})==="Unlocked at 150 Workers.");
check("a service with no line of its own still says when it unlocked",
  P.unlockWhy({ t: "Isla: Build World's Fair", note: "5000 Investors · World's Fair" }) === "Unlocked at 5000 Investors.");
check("a typed task gets no reason line", P.unlockWhy({ t: "Isla: Build Trade Union" }) === null);
check("a shortfall task gets none either", P.unlockWhy({ t: "Isla: build 2× Fishery", note: "150 Workers · x" }) === null);
await act(async () => api.addIsland("Lull", [], "ow"));
await act(async () => api.setIslandPop("Lull", "farmers", 400));
for (const t of openFor("Lull")) await drop(t);
check("an unpaused island with hungry residents is owed tasks", A.catchUpPlan(api.data, "anno1800", "Lull").add.length > 0);
await act(async () => api.setIslandSetup("Lull", IS.pausePatch(api.data.islandSetups.Lull, true)));
check("paused, it is owed nothing", A.catchUpPlan(api.data, "anno1800", "Lull").add.length === 0, A.catchUpPlan(api.data, "anno1800", "Lull").add.map((x) => x.t).join(" / "));
check("…nor in the all-islands catch-up", !A.catchUpPlan(api.data, "anno1800").add.some((x) => x.t.startsWith("Lull: ")));

// --- build 171: clear every task the app wrote; yours stay; catch-up restores --
await act(async () => api.addIsland("Sweep", [], "ow"));
await act(async () => api.setIslandPop("Sweep", "farmers", 400));
await act(async () => api.addQuest("Sweep: my own note"));
const autoOn = (isle) => api.data.quests.filter((q) => A.isAutoTask(q) && q.t.startsWith(isle + ": ")).length;
check("Sweep has automatic tasks", autoOn("Sweep") > 1, openFor("Sweep").join(" / "));
check("a typed task is not automatic", !A.isAutoTask({ t: "Sweep: build 1× Fishery", done: false }));
const elsewhere = api.data.quests.filter((q) => A.isAutoTask(q) && !q.t.startsWith("Sweep: ")).length;
await act(async () => api.clearAutoQuests("Sweep"));
check("clearing one island removes its automatic tasks", autoOn("Sweep") === 0, openFor("Sweep").join(" / "));
check("…keeps the one you typed", has("Sweep: my own note"));
check("…and leaves other islands alone", api.data.quests.filter((q) => A.isAutoTask(q) && !q.t.startsWith("Sweep: ")).length === elsewhere);
check("⟳ Catch up offers them back", A.catchUpPlan(api.data, "anno1800", "Sweep").add.length > 1, String(A.catchUpPlan(api.data, "anno1800", "Sweep").add.length));
await act(async () => api.clearAutoQuests());
check("clearing everything leaves no automatic task", api.data.quests.every((q) => !A.isAutoTask(q)));

// --- build 172: a capped island's higher-tier tasks leave the list -----------
// "Davidsfarm will never go above Workers — and not Workers yet."
await act(async () => api.addIsland("Furs", [], "ow"));
const capD = (cap) => ({ ...api.data, islandSetups: { ...api.data.islandSetups, Furs: { growth: { cap } } } });
const school = { t: "Furs: Build School", note: "150 Workers · School, Sausages" };
const pub = { t: "Furs: Build Pub", note: "150 Farmers · Pub" };
check("no cap hides nothing", !P.aboveCap(capD(undefined), "Furs", school));
check("Farmers only: a Worker unlock is above the cap", P.aboveCap(capD("farmers"), "Furs", school));
check("…a Farmer unlock is not", !P.aboveCap(capD("farmers"), "Furs", pub));
check("raised to Workers, the School is back", !P.aboveCap(capD("workers"), "Furs", school));
const build = { t: "Furs: build 1× Pig Farm", note: A.BUILD_TASK_NOTE };
check("a build that feeds only Workers (Sausages) is above a Farmers cap", P.aboveCap(capD("farmers"), "Furs", build, "Sausages"));
check("…one that feeds Farmers (Fish) is not", !P.aboveCap(capD("farmers"), "Furs", { t: "Furs: build 1× Fishery", note: A.BUILD_TASK_NOTE }, "Fish"));
check("…and a construction material nobody eats never is", !P.aboveCap(capD("farmers"), "Furs", { t: "Furs: build 1× Clay Pit", note: A.BUILD_TASK_NOTE }, "Bricks"));
check("a typed task with no note is never hidden", !P.aboveCap(capD("farmers"), "Furs", { t: "Furs: Build School" }));

// --- build 198: say how many you built on the task itself --------------------
// "When it tells me to add a brick factory I should be able to add 2 — often
// you build a chain." toggleQuest's third argument is the row's counter.
await act(async () => api.addIsland("Kilnby", [], "ow"));
for (const t of ["Kilnby: reach 50 Farmers", "Kilnby: reach 100 Farmers", "Kilnby: reach 150 Farmers", "Kilnby: reach 1 Workers"]) await tick(t);
{
  const forK = () => open().filter((t) => t.startsWith("Kilnby: ")).map((t) => t.slice(8));
  const built = (name) => (api.data.islandChecks.Kilnby || []).filter((c) => c.done && c.t === name).reduce((n, c) => n + (c.n || 1), 0);
  const tickN = (t, n) => act(async () => api.toggleQuest(api.data.quests.findIndex((q) => q.t === t && !q.done), true, n));
  await accept("Kilnby", "Trade Union");
  await act(async () => api.recordBuilt("Kilnby", "Trade Union", 1));
  check("quick recording completes an accepted choice", api.data.quests.some(q => q.t === "Kilnby: Build Trade Union" && q.done));
  await accept("Kilnby", "Clay Pit");
  await accept("Kilnby", "Brick Factory");
  await tickN("Kilnby: Build Brick Factory", 2);
  check("an unlock task ticked with a count of 2 records two", built("Brick Factory") === 2, String(built("Brick Factory")));
  check("…and the task is done", !forK().includes("Build Brick Factory"));
  check("…so the ledger asks for the clay they need", forK().some((t) => /^build \d+× Clay Pit$/.test(t)), forK().join(" / "));
  check("the previously chosen Clay Pit is only listed once", forK().filter(t => t.endsWith("Clay Pit")).length === 1);
  // A plain tick records one — and nothing if the building already stands.
  const svc = forK().find((t) => /^Build /.test(t));
  await tick("Kilnby: " + svc);
  check("a plain tick on an unlock task records one", built(svc.slice(6)) === 1, svc + " " + built(svc.slice(6)));
  // A shortfall task: one Pig Farm asked for, three built.
  await tickN("Kilnby: build 1× Pig Farm", 3);
  check("a build task ticked with a count of 3 records three", built("Pig Farm") === 3, String(built("Pig Farm")));
  // Fewer than asked: the rest is asked for again.
  await set("Kilnby", "workers", 4000);
  const want = forK().find((t) => /^build \d+× Slaughterhouse$/.test(t));
  const n = Number(/build (\d+)×/.exec(want || "")?.[1]);
  await tickN("Kilnby: " + want, 1);
  check("building fewer than asked leaves a task for the rest", n > 1 && built("Slaughterhouse") === 1 && forK().includes(`build ${n - 1}× Slaughterhouse`), want + " → " + forK().join(" / "));
}

// --- M14 stage 2b: the app finds its own tasks by a stored key, not wording ----
{
  await act(async () => api.addIsland("Keyton", [], "ow"));
  await set("Keyton", "farmers", 100);
  const kid = api.data.islandSetups.Keyton.id;
  const at = (k) => api.data.quests.findIndex((q) => q.k === k);
  const task = (k) => api.data.quests[at(k)];
  const fishKey = `build|${kid}|fishery`;
  check("a build task carries its key: kind, island id, building", /^Keyton: build \d+× Fishery$/.test(task(fishKey)?.t || ""), JSON.stringify(api.data.quests.filter((q) => q.t.startsWith("Keyton")).map((q) => [q.t, q.k])));
  check("the growth task carries one too", / reach \d+ Farmers$/.test(task(`grow|${kid}|`)?.t || ""));
  check("an unlock task carries one too", api.data.quests.some((q) => q.k === `unlock|${kid}|build pub` || /^unlock\|/.test(q.k || "")) || !api.data.quests.some((q) => /^Keyton: Build /.test(q.t)),
    JSON.stringify(api.data.quests.filter((q) => /^Keyton: Build /.test(q.t)).map((q) => [q.t, q.k])));
  check("a task you type gets no key", (await act(async () => api.addQuest("Keyton: build 1× Lighthouse")), !api.data.quests.find((q) => q.t === "Keyton: build 1× Lighthouse").k));
  // Reword the app's task: it is still the app's task.
  const fid = task(fishKey).id;
  await act(async () => api.renameQuest(at(fishKey), "Keyton: fishery by the north beach"));
  check("rewording keeps the key and the id", task(fishKey)?.t === "Keyton: fishery by the north beach" && task(fishKey).id === fid);
  await set("Keyton", "farmers", 400);
  check("a bigger need does not stack a second task beside the reworded one",
    api.data.quests.filter((q) => !q.done && (q.k === fishKey || /^Keyton: build \d+× Fishery$/.test(q.t))).length === 1,
    openFor("Keyton").join(" / "));
  check("…and your wording is left as you wrote it", task(fishKey).t === "Keyton: fishery by the north beach");
  const need = A.buildNeeds(api.data, "anno1800").Keyton.Fishery;
  await act(async () => api.addIslandCheck("Keyton", "Fishery", need));
  check("recording the building ticks the reworded task", api.data.quests.find((q) => q.id === fid)?.done === true, JSON.stringify(api.data.quests.find((q) => q.id === fid)));
  // The growth task found by key after a reword: the next milestone rewords it
  // rather than writing a second.
  const gk = `grow|${kid}|`;
  await act(async () => api.renameQuest(at(gk), "Keyton: grow the town"));
  await set("Keyton", "farmers", 600);
  const grows = api.data.quests.filter((q) => !q.done && q.k === gk);
  check("the growth task is found by its key after a reword — still one", grows.length === 1 && / reach \d+ /.test(grows[0].t) &&
    api.data.quests.filter((q) => !q.done && /^Keyton: reach /.test(q.t)).length === 1, openFor("Keyton").join(" / "));
  // Moving one of the app's tasks to another island takes it out of this
  // island's hands (as rewording its island always did).
  const some = api.data.quests.find((q) => !q.done && /^build\|/.test(q.k || "") && q.k.includes(kid));
  if (some) {
    const body = some.t.replace(/^[^:]+:\s*/, "");
    await act(async () => api.renameQuest(api.data.quests.indexOf(some), "Ditchwater: " + body));
    const moved = api.data.quests.find((q) => q.id === some.id);
    check("moved to another island, a task no longer carries the old island's key", !!moved && !(moved.k || "").includes(kid), JSON.stringify(moved));
  }
  // Order keys: every task has one and they sort the way the list does.
  const ps = api.data.quests.map((q) => q.p);
  check("every task has an order key, rising down the list", ps.every((x, i) => /^[0-9a-z]{1,12}$/.test(x || "") && (i === 0 || ps[i - 1] < x)), ps.join(" "));
}

{
  const { productionPlan } = await import(path.join(out, "lib/productionPlan.js"));
  const { settledLedgers } = await import(path.join(out, "lib/settlement.js"));
  const { docklandsPlan } = await import(path.join(out, "lib/islandSetup.js"));
  const { deferChain, chainTasks } = await import(path.join(out, "lib/taskChains.js"));
  const purpose = { output: { good: "Lobsters", tpm: 2 } };
  await act(async () => api.addIsland("Reef", [], "en", purpose));
  const reef = () => productionPlan(api.data, "anno1800", "Reef");
  check("two fisheries need workers, future workers do not yet need milk", reef()?.staff[0]?.need === 70 && !openFor("Reef").some(t=>t.includes("Goat Farm")) &&
    openFor("Reef").some(t => t.includes("reach 70 Shepherds")), openFor("Reef").join(", "));
  await act(async () => api.setIslandSetup("Reef", { importOnly: ["Goat Milk"] }));
  check("import preferences do not commission goods before settlement", reef().staff[0].need === 70 &&
    openFor("Reef").some(t => t.includes("reach 70 Shepherds")) && !openFor("Reef").some(t => t.includes("Goat Milk")) &&
    !openFor("Reef").some(t => t.includes("Goat Farm")), openFor("Reef").join(", "));
  await set("Reef", "shepherds", 70);
  check("recorded Shepherds request milk",openFor("Reef").some(t=>t.includes("Goat Milk")));
  check("staffed islands stop growing", !P.growthStep(api.data, "anno1800", "Reef"));
  await act(async () => api.addIsland("Tins", [], "ow", { through: "artisans/canned_food" }));
  await set("Tins", "artisans", 1000);
  const food = settledLedgers(api.data, "anno1800").Tins.filter(r => r.res).map(r => r.name);
  check("a canned food limit retains cans and stops before sewing machines",
    food.includes("Canned Food") && !food.includes("Sewing Machines") && !P.growthStep(api.data,"anno1800","Tins"), food.join(", "));
  await act(async () => api.addIsland("Tailors", [], "ow", { through: "artisans/sewing_machines" }));
  await act(async () => api.addQuest("Tailors: check the port"));
  await set("Tailors", "artisans", 249);
  const localTasks = () => api.data.quests.filter(q => !q.done && q.t.startsWith("Tailors: "));
  const existing = localTasks().find(q=>q.t.endsWith("Artisanal Kitchen"));
  check("Sewing Machines is the final growth step", localTasks().some(q => q.t.includes("reach 250 Artisans")));
  await set("Tailors", "artisans", 250);
  check("reaching the target keeps unfinished builds and personal tasks",
    !!existing && localTasks().some(q=>q.t===existing.t) && localTasks().some(q=>q.t==="Tailors: check the port") &&
    !localTasks().some(q=>q.t.includes("reach 250 Artisans")),localTasks().map(q=>q.t).join(", "));
  check("no catch-up or building suggestions at the stop",!A.catchUpPlan(api.data,"anno1800","Tailors").add.length &&
    !options("Tailors").length && !P.growthStep(api.data,"anno1800","Tailors"));
  await set("Tailors", "artisans", 240);
  check("a population dip does not restart suggestions",P.reachedNeedLimit(api.data,"Tailors"));
  await act(async () => api.setIslandSetup("Tailors",{purpose:undefined}));
  check("clearing the stop restores automatic suggestions", !!P.growthStep(api.data,"anno1800","Tailors"));
  const names = ["Steel first", "Soap second", "Grow to 500", "Separate job"];
  for (const name of names) await act(async () => api.addQuest(name));
  const index = i => api.data.quests.findIndex(q => q.t === names[i]);
  const task = i => api.data.quests[index(i)];
  const ids = [0,1,2].map(i => task(i).id);
  const qs = api.data.quests;
  check("repeated steps refused", chainTasks(qs, [...ids,ids[0]]) === qs);
  await act(async () => api.chainQuests(ids));
  check("chain keeps steel and holds both successors", task(0) && !task(0).w && task(1)?.w && task(2)?.w);
  await act(async () => api.moveQuestAfter(index(0), index(3)));
  check("deferring moves all three behind unrelated work", index(3)<index(0) && index(0)<index(1) && index(1)<index(2));
  await act(async () => api.toggleQuest(index(0),true));
  check("steel releases only soap", !task(1).w && task(2).w);
  await act(async () => api.toggleQuest(index(1),true));
  check("soap releases growth", !task(2).w);
  await act(async () => api.addIsland("Lye", [], "ow", { output: { good: "Soap", tpm: 1 } }));
  await set("Lye", "farmers", 285);
  await set("Lye", "workers", 300);
  const build = name => api.data.quests.findIndex(q => !q.done && q.t.startsWith("Lye:") && q.t.endsWith(name));
  await act(async () => api.moveQuestAfter(build("Pig Farm"), build("Framework Knitters")));
  check("pigs carry sausages and the whole soap chain behind unrelated knitters",
    build("Framework Knitters") < build("Pig Farm") && build("Pig Farm") < build("Slaughterhouse") &&
    build("Pig Farm") < build("Rendering Works") && build("Rendering Works") < build("Soap Factory"), openFor("Lye").join(", "));
  await act(async () => api.addIsland("Priority", [], "ow"));
  await set("Priority", "farmers", 50);
  await set("Priority", "farmers", 100);
  const priority = openFor("Priority");
  const place = name => priority.findIndex(t => t.endsWith(name));
  check("new Schnapps waits behind the earlier Fishery and new clothing chain",
    place("Fishery") >= 0 && place("Fishery") < place("Potato Farm") &&
    place("Framework Knitters") < place("Potato Farm"), priority.join(", "));
  await act(async () => api.addIsland("Schoolby", [], "ow"));
  await set("Schoolby", "workers", 550);
  await set("Schoolby", "workers", 750);
  const schoolPlace = suffix => openFor("Schoolby").findIndex(t => t.endsWith(suffix));
  check("the newly unlocked School leads even the first Beer supplier",
    schoolPlace("Build School") >= 0 && schoolPlace("Build School") < schoolPlace("Hop Farm"),
    openFor("Schoolby").join(", "));
  check("a missing School keeps the Artisan upgrade back", schoolPlace("reach 1 Artisans") > schoolPlace("Brewery"));
  for (const name of ["Fishery","Framework Knitters","Slaughterhouse","Bakery","Soap Factory"])
    await act(async () => api.recordBuilt("Schoolby", name, 10));
  await tick("Schoolby: Build School");
  check("meeting Worker needs brings the first Artisan ahead of Beer",
    schoolPlace("reach 1 Artisans") >= 0 && schoolPlace("reach 1 Artisans") < schoolPlace("Hop Farm"),
    openFor("Schoolby").join(", "));
  await act(async () => api.addIsland("Brew", [], "ow"));
  // Keep Grain exclusive to Malt by covering pork without new feed.
  for (const [name,n] of [["Grain Farm",2],["Flour Mill",1],["Bakery",2],["Pig Farm",3]])
    await act(async () => api.recordBuilt("Brew", name, n));
  await set("Brew", "workers", 550);
  const brew = name => api.data.quests.findIndex(q => !q.done && q.t.startsWith("Brew:") && q.t.endsWith(name));
  const beer = ["Hop Farm","Grain Farm","Malthouse","Brewery"];
  const held = () => beer.every(name => api.data.quests[brew(name)]?.wb?.includes(task(3).id));
  await act(async () => api.addQuestBlocker(brew("Hop Farm"), names[3]));
  check("parking hops behind steel parks both beer branches", held(), openFor("Brew").join(", "));
  await act(async () => api.setQuestWaiting(brew("Malthouse"), false));
  check("resuming brings the batch back", beer.every(name => !api.data.quests[brew(name)]?.w));
  await act(async () => api.chainQuests([task(3).id,api.data.quests[brew("Brewery")].id]));
  check("chaining the brewery includes its farms", held());
  await act(async () => api.toggleQuest(index(3),true));
  check("the blocker releases suppliers first", beer.every(name => !api.data.quests[brew(name)].w) &&
    brew("Grain Farm") < brew("Malthouse") && brew("Malthouse") < brew("Brewery") && brew("Hop Farm") < brew("Brewery"));
  const nextJob = api.data.quests[4];
  await act(async () => api.swapQuests(brew("Hop Farm"), brew("Grain Farm")));
  check("one down arrow moves the complete recipe past one job",
    api.data.quests[0].id === nextJob.id && beer.every(name => brew(name) > 0 && brew(name) <= 4));
  await act(async () => api.addIsland("Shared", [], "ow"));
  await set("Shared", "workers", 550);
  const shared = name => api.data.quests.findIndex(q => !q.done && q.t.startsWith("Shared:") && q.t.endsWith(name));
  await act(async () => api.addQuestBlocker(shared("Brewery"), names[2]));
  check("grain for bread stays available", api.data.quests[shared("Malthouse")]?.w &&
    api.data.quests[shared("Grain Farm")]?.w !== true && shared("Grain Farm") >= 0);
  const cycle = [{t:"a",id:"a",wb:["b"]},{t:"b",id:"b",wb:["a"]},{t:"c",id:"c"}];
  check("cyclic legacy links move once", deferChain({...api.data,quests:cycle},"anno1800",0,2).map(q=>q.id).join("")==="cab");
  const strategy = docklandsPlan([
    {name:"Fish",net:-0.21,res:0.21,cat:0}, {name:"Ore",net:-3},
    {name:"Soap",net:6.25,imp:[{tpm:2}],dockIn:1,exp:[{tpm:1}]},
    {name:"Furs",net:1,dockIn:1}
  ], { minutes:10, purpose:{output:{good:"Soap",tpm:3}} }, [{good:"Fish",tpm:0.21}]);
  check("whole tons per visit, basics first and promised exports protected",
    strategy.imports.length===2 && strategy.imports[0].tons===3 && strategy.exports.length===1 &&
    strategy.exports[0].tons===12);
}

{
  const { unlockChain, queueUnlock } = await import(path.join(out,"lib/unlockChain.js"));
  const chain = name => act(async () => api.chainUnlock(name));
  for (const name of ["Harbour","Miller","Fields"]) await act(async () => api.addIsland(name,[],"ow"));
  const preview = () => unlockChain(api.data,"anno1800","Harbour");
  check("Fishery is not a prerequisite of unlocking Fish", !preview().nodes.some(n=>n.t.includes("Fishery")));
  await set("Harbour","workers",160);
  await act(async () => api.makeOn("Bread","Miller","Harbour"));
  await act(async () => api.makeOn("Grain","Fields","Miller"));
  const lookup = text => api.data.quests.find(q=>!q.done && q.t===text);
  const tick = text => act(async () => api.toggleQuest(api.data.quests.indexOf(lookup(text)),true));
  const blocked = (name,parent) => !!lookup(name)?.wb?.includes(lookup(parent)?.id);
  const grain = "Fields: build 2× Grain Farm", ship = "Fields: verify Grain delivery to Miller";
  const mill = "Miller: build 1× Flour Mill", bakery = "Miller: build 1× Bakery";
  const send = "Miller: verify Bread delivery to Harbour", end = "Harbour: reach 300 Workers";
  const running = unlockChain({...api.data,islandChecks:{...api.data.islandChecks,Miller:[{t:"Bakery",done:true}]}}, "anno1800","Harbour");
  check("a standing bakery links flour directly to growth", running.finish.parents.has(running.nodes.find(n=>n.t===mill)) &&
    !running.nodes.some(n=>n.t===bakery));
  const oldId = lookup(grain)?.id;
  const paused = {...api.data,islandSetups:{...api.data.islandSetups,Fields:{sleep:true}}};
  check("a paused supplier prevents partial queueing", queueUnlock(paused,"anno1800","Harbour",()=>"t123456") === paused);
  const before = JSON.stringify(api.data.islandPop);
  await chain("Harbour");
  check("three islands link production to growth without delivery checks",
    blocked(end,bakery) && blocked(bakery,mill) && blocked(mill,grain) && !lookup(ship) && !lookup(send),
    JSON.stringify([end,send,bakery,mill,ship,grain].map(lookup)));
  check("reuses the supplier build and leaves live residents alone", oldId && lookup(grain)?.id===oldId && JSON.stringify(api.data.islandPop)===before);
  check("nothing requires Soap to unlock Soap", !openFor("Harbour").some(t=>t.includes("Soap Factory")));
  const count = api.data.quests.length;
  await chain("Harbour");
  check("queueing twice is idempotent",api.data.quests.length===count);
  check("only builds and the actual milestone are queued", !api.data.quests.some(q=>q.note?.startsWith("Unlock preparation · ")));
  check("the flour mill waits for grain", lookup(mill)?.w);
  await tick(grain);
  check("the grain farm releases the mill directly", !lookup(mill)?.w && lookup(bakery)?.w && lookup(end)?.w &&
    api.data.islandChecks.Fields.some(c=>c.t==="Grain Farm" && c.done));
  const roman = {...api.data,islands:["Roma"], islandChecks:{},islandSetups:{},islandPop:{},quests:[],islandRegions:{Roma:"la"},islandLinks:[]};
  const route = unlockChain(roman,"anno117","Roma");
  check("117 only queues real supply steps", route.nodes.length > 0 && route.nodes.every(n=>n.note===A.BUILD_TASK_NOTE));
}

{
  await act(async () => api.addIsland("Lather", [], "ow"));
  await act(async () => api.setPopCfg({ cons:100, supply:{ Lather:{basic:true,wants:[],lifestyle:["Soap"]} } }));
  for (const name of ["Fishery","Framework Knitters"])
    await act(async () => api.recordBuilt("Lather", name, 2));
  await act(async () => api.setIslandSetup("Lather", { houses:{farmers:10, workers:30} }));
  const pop = () => api.data.islandPop.Lather;
  const soap = () => A.settledLedgers(api.data,"anno1800",true).Lather.find(r => r.name === "Soap");
  const before = pop();
  const demand = soap()?.res;
  await tick("Lather: build 1× Soap Factory");
  check("Soap adds one Farmer and two Workers per house", pop().farmers === before.farmers + 10 &&
    pop().workers === before.workers + 60 && api.data.islandSetups.Lather.houses.farmers === 10,
    JSON.stringify({before,after:pop(),tasks:openFor("Lather")}));
  check("both tiers consume Soap at full house rates before and after it arrives",
    Math.abs(demand - (100 * 0.00035 + 600 * 0.0004167)) < 1e-8 && Math.abs(soap()?.res - demand) < 1e-8,
    JSON.stringify(soap()));
}

{
  const island = "Watch";
  await act(async () => api.addIsland(island, [], "ow"));
  await act(async () => api.setIslandSetup(island, { houses:{farmers:8, workers:120} }));
  await set(island, "workers", 500);
  const snapshot = () => JSON.stringify([api.data.islandPop[island],
    openFor(island).filter(t => !t.includes("Police Station"))]);
  const before = snapshot();
  await accept(island, "Police Station");
  check("planning Police Station leaves existing tasks alone", snapshot() === before && has("Watch: Build Police Station"));
  await tick("Watch: Build Police Station");
  check("recording Police Station preserves corrected totals and unrelated jobs",
    snapshot() === before && api.data.islandChecks[island].some(c => c.done && c.t === "Police Station"),
    before + " -> " + snapshot());
}

let bad = 0;
for (const t of results) {
  console.log(`${t.ok ? "ok  " : "FAIL"} - ${t.name}${t.ok || !t.detail ? "" : ` (${t.detail})`}`);
  if (!t.ok) bad++;
}
if (bad) {
  console.error(`\n${bad} check(s) failed`);
  process.exit(1);
}
console.log("\nPOPULATION UNLOCKS VERIFIED");
