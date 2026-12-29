import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "lib/store.js"));
const E = await import(path.join(out, "lib/engine.js"));
const TV = await import(path.join(out, "components/TrackerView.js"));
const TrackerView = TV.TrackerView ?? TV.default?.TrackerView;

const P = await import(path.join(out, "lib/progression.js"));
const { regionalPlans } = await import(path.join(out, "lib/empire.js"));
const { settledLedgers } = await import(path.join(out, "lib/settlement.js"));
const { empireAdvice, supplyIdeas } = await import(path.join(out, "lib/advisor.js"));
const { productionPlan } = await import(path.join(out, "lib/productionPlan.js"));
const { IslandPurposePanel } = await import(path.join(out, "components/IslandPurpose.js"));
const { exportGoals, docklandsPlan } = await import(path.join(out, "lib/islandSetup.js"));
const { objectives } = await import(path.join(out, "lib/milestones.js"));

// Optional in-memory replay of a companion snapshot. No connection to a real store.
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0, "utf8")) : {
  islands: ["Pennytown", "St Matthew", "Isla Del Islas"],
  islandItems: { "St Matthew": { fert: ["Sugar Cane", "Plantains"] } },
  islandTrade: { Pennytown: ["Rum"] },
  islandRegions: { Pennytown: "ow", "St Matthew": "nw", "Isla Del Islas": "nw" },
  islandPop: { Pennytown: { farmers: 1356, workers: 1738, artisans: 700 } },
  islandSetups: {
    Pennytown: { id: "ipenny123", houses: { farmers: 113, workers: 79, artisans: 25 },
      growth: { cap: "artisans", peak: { artisans: 700 } } },
    "St Matthew": { id: "imatthew1" },
    "Isla Del Islas": { id: "iislas123" },
  },
  quests: [
    { t: "Pennytown: reach 900 Artisans", note: P.GROW_NOTE + "Test", done: false },
    { t: "Pennytown: ship in Rum", done: false },
    { t: "Pennytown: Plan Docklands harbour", done: false },
  ],
};
for (const [key, value] of Object.entries(source))
  localStorage.setItem("anno_" + key.replace(/[A-Z]/g, s => "_" + s.toLowerCase()), JSON.stringify(value));
let api;
function Probe({ section }) {
  api = S.useCompanion();
  if (section === "purpose") return React.createElement(IslandPurposePanel, { island: "St Matthew", region: "nw" });
  return React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section, go: () => {} });
}
let r = createRoot(document.getElementById("root"));
const render = (section = "overview") => act(async () => {
  r.render(React.createElement(S.AppProviders, null, React.createElement(Probe, { section })));
});
const label = name => document.querySelector('[aria-label="' + name + '"]');
async function click(name, parent = document) {
  const button = [...parent.querySelectorAll("button")].find(el =>
    el.getAttribute("aria-label") === name || el.textContent === name);
  assert(button && !button.disabled, "Missing control " + name);
  await act(async () => button.click());
}
await render();
{
  const { resourcePlan } = await import(path.join(out,"lib/resourcePlan.js"));
  const sample = { islands:["Old","New","Cape","Ice"], islandRegions:{Old:"ow",New:"nw",Cape:"ct",Ice:"ar"},
    islandSetups:{Old:{sleep:true}}, islandChecks:{Old:[{t:"Iron Mine",done:true,n:2}]},
    islandItems:{Old:{deposits:["Oil:4","Iron:2"],fert:["Oil"]},New:{deposits:["Oil:22"]},
      Cape:{deposits:["Oil:0"],fert:["Grapes"]},Ice:{fert:["Gas"]}} };
  const { deposits, crops } = resourcePlan(sample,{});
  const [oil,gas] = deposits;
  assert.deepEqual([oil.owned,oil.target,oil.gap,oil.unknown.length],[26,47,21,0]);
  assert.deepEqual([gas.owned,gas.target,gas.unknown[0].island],[0,24,"Ice"]);
  assert.equal(deposits.find(r=>r.name==="Iron").target,3);
  assert(!crops.some(c=>c.missing.includes("Grapes")));
  assert.equal(resourcePlan(sample,{other:0,crown:2,fuel:0,buffer:0}).deposits[0].gap,0);
  const before = structuredClone(api.data);
  const field = label("Crown Falls oil plants");
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(field,"6");
    field.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
  });
  assert(document.body.textContent.includes("50 oil wells"));
  assert.equal(S.parseSaveExport(S.makeSaveExport("anno1800","Test",api.data)).data.resourceTargets.crown,6);
  assert.deepEqual(api.data.islandPop, before.islandPop);
  assert.deepEqual(api.data.quests, before.quests);
  await act(async () => api.setResourceTargets({}));
}
const ow = "Plan Old World & Cape Trelawney";
const policy = () => label("Population policy for Pennytown");
const home = () => api.data.islandSetups.Pennytown;
const plans = () => regionalPlans(api.data);
assert.equal(plans().length, 2);
assert(plans().every(p => !p.capital));
const paused = !!(home().sleep || home().growth?.paused);
const initialGoal = api.data.quests.find(q => !q.done && q.t === "Pennytown: reach 900 Artisans");
if (!paused) assert.equal(P.growthStep(api.data, "anno1800", "Pennytown").t, "Pennytown: reach 900 Artisans");
const noRoutes = { legs: [], loose: [], issues: 0, ideas: 0 };
const start = JSON.stringify(api.data);
const initial = empireAdvice(api.data, settledLedgers(api.data, "anno1800"), noRoutes);
if (paused) assert(!initial.some(a => a.island === "Pennytown"));
if (api.data.islands.includes("Isla Del Islas") && !api.data.islandItems["Isla Del Islas"]?.fert) {
  assert(initial.some(a => a.island === "Isla Del Islas" && a.title.includes("fertilities")));
  assert(document.body.textContent.includes("Record fertilities"));
  await click("Review resources");
  await render("islands");
  assert(document.querySelector("details.fertblk[open]")?.closest(".isleblk").textContent.includes("Isla Del Islas"));
  await render();
}
assert(JSON.stringify(api.data) === start, "Advice must not edit the save");
const original = structuredClone(home());
const ledger = settledLedgers(api.data, "anno1800").Pennytown;
await click("Plan New World");
await click("Capital St Matthew");
await click("Apply plan");
await click(ow);
await click("Capital Pennytown");
await click("Production");
await click("Trading port");
await click("Apply plan");
assert.equal(home().capitalFor, "ow");
assert.deepEqual(home().responsibilities, ["production", "trade"]);
await act(async () => api.addIsland("Crown Falls", [], "ct"));
assert.equal(plans().length, 2);
async function handover() {
  await click(ow);
  await click("Capital Crown Falls");
  await click("Hold", policy());
  if (paused) {
    assert(document.body.textContent.includes("Pause hides supply tasks"));
    await click("Resume tasks");
  }
  assert(document.body.textContent.includes("Pennytown → Crown Falls"));
  assert.equal(home().capitalFor, "ow");
  assert(!home().hold);
}
await handover();
await click("Cancel");
assert.equal(home().capitalFor, "ow");
assert(!home().hold);
assert.deepEqual(home().growth, original.growth);
await handover();
await click("Confirm handover");
assert.equal(home().capitalFor, undefined);
assert(home().hold && !home().sleep);
assert.equal(api.data.islandSetups["Crown Falls"].capitalFor, "ow");
assert.equal(api.data.islandSetups["St Matthew"].capitalFor, "nw");
const { hold, responsibilities, ...retained } = home();
if (paused) {
  delete original.sleep;
  delete original.growth.paused;
}
assert.deepEqual(retained, original);
assert.deepEqual(settledLedgers(api.data, "anno1800").Pennytown, ledger);
assert.equal(P.growthStep(api.data, "anno1800", "Pennytown"), null);
assert.deepEqual(objectives(api.data, "anno1800", "Pennytown"), []);
const prepared = { ...api.data, islandSetups: { ...api.data.islandSetups,
  Pennytown: { ...home(), prepare: "artisans-900" } } };
assert.deepEqual(objectives(prepared, "anno1800", "Pennytown").map(o => o.id), ["artisans-900"]);
assert.equal(P.missingGrowth(api.data, "anno1800", "Pennytown"), null);
assert.deepEqual(api.data.islandPop.Pennytown, source.islandPop.Pennytown);
const goal = initialGoal ?? { t: "Pennytown: reach 900 Artisans", note: P.GROW_NOTE + "Test", done: false };
assert(P.heldGrowth(api.data, goal));
assert(!P.heldGrowth(api.data, { t: goal.t, done: false }));
assert(!P.heldGrowth(api.data, { ...goal, done: true }));
const backup = S.parseSaveExport(S.makeSaveExport("anno1800", "Test", api.data));
assert.equal(backup.data.islandSetups.Pennytown.hold, true);
assert.equal(backup.data.islandSetups["Crown Falls"].capitalFor, "ow");
await render("tasks");
assert(!/reach 900 Artisans/i.test(document.body.textContent));
if (source.quests.some(q => !q.done && /ship in Rum/.test(q.t))) assert.match(document.body.textContent, /Rum/);
assert.match(document.body.textContent, /Docklands/);
await act(async () => r.unmount());
r = createRoot(document.getElementById("root"));
await render();
assert(home().hold);
assert.equal(api.data.islandSetups["Crown Falls"].capitalFor, "ow");
await click(ow);
await click("Grow", policy());
await click("Apply plan");
const resumed = api.data.quests.filter(q => !q.done && q.t === goal.t);
assert.equal(resumed.length, 1);
if (initialGoal) assert.equal(resumed[0].id, goal.id);
assert(!P.heldGrowth(api.data, goal));
// An existing pause survives selecting Hold. Resuming still respects Hold.
const { pausePatch } = await import(path.join(out, "lib/islandSetup.js"));
await act(async () => api.setIslandSetup("Pennytown", pausePatch(home(), true)));
await click(ow);
await click("Hold", policy());
await click("Apply plan");
assert(home().hold && home().sleep);
await click(ow);
await click("Resume tasks");
await click("Apply plan");
assert(home().hold && !home().sleep && !home().growth.paused);
assert(!P.growthStep(api.data, "anno1800", "Pennytown"));
await act(async () => api.setIslandRegion("Crown Falls", "nw"));
assert(!api.data.islandSetups["Crown Falls"].capitalFor);
assert.equal(api.data.islandSetups["St Matthew"].capitalFor, "nw");
// Replay the same save through the real purpose panel in isolation.
await render("purpose");
const panel = document.querySelector(".purposePlan");
await act(async () => {
  panel.open = true;
  panel.dispatchEvent(new dom.window.Event("toggle"));
});
const matthew = () => api.data.islandSetups["St Matthew"];
const oldTasks = structuredClone(api.data.quests);
await click("Agriculture");
await click("Production");
assert.match(panel.textContent, /Sugar Cane/);
assert.match(panel.textContent, /marked for external supply · demand 1.43 t/);
assert(!matthew().responsibilities);
await click("Save purpose");
assert.deepEqual(new Set(matthew().responsibilities), new Set(["agriculture", "production"]));
assert(!matthew().purpose);
assert.deepEqual(api.data.quests, oldTasks);
await click("Preview Rum · 1.43 t/min");
assert.match(panel.textContent, /Estimated workforce/);
assert(!matthew().purpose);
await click("Save purpose");
assert.deepEqual(matthew().purpose, { output: { good: "Rum", tpm: 1.43 } });
assert.deepEqual(api.data.islandTrade.Pennytown, ["Rum"]);
assert.deepEqual(api.data.ships, source.ships || []);
assert.deepEqual(api.data.islandLinks, source.islandLinks || []);
await click("Add another good");
await click("Production goal 2");
await act(async () => {
  const item = [...document.querySelectorAll(".ddopt")].find(el => el.textContent.trim() === "Sugar Cane");
  assert(item);
  item.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
});
await click("Save purpose");
const targets = [{ good: "Rum", tpm: 1.43 }, { good: "Sugar Cane", tpm: 1 }];
assert.deepEqual(exportGoals(matthew().purpose), targets);
const joint = productionPlan(api.data, "anno1800", "St Matthew");
assert(joint.steps.some(s => s.building === "Rum Distillery"));
assert.equal(joint.steps.find(s => s.building === "Sugar Cane Plantation")?.count, 2);
const saved = S.parseSaveExport(S.makeSaveExport("anno1800", "Test", api.data));
assert.deepEqual(exportGoals(saved.data.islandSetups["St Matthew"].purpose), targets);
const dock = docklandsPlan([{ name: "Sugar Cane", net: 2, produced: 2, used: 0 }], matthew(), []);
assert.equal(dock.exports[0].tpm, 1);
const live = settledLedgers(api.data, "anno1800");
const synthetic = { ...live, Pennytown: [{ name: "Rum", net: -0.75, res: 1, produced: 0.25, used: 1 }],
  "St Matthew": [{ name: "Rum", net: 0, produced: 1, used: 1, exp: [{ to: "Pennytown", tpm: 0.25 }] }] };
const [idea] = supplyIdeas(api.data, "St Matthew", "nw", ["production"], [], synthetic);
assert.equal(idea.target.tpm, 1);
assert.equal(idea.replacement, false);
const second = { ...api.data, islandItems: { ...api.data.islandItems, "Isla Del Islas": { fert: ["Sugar Cane"] } } };
assert(!supplyIdeas(second, "Isla Del Islas", "nw", ["production"], [], synthetic).some(i => i.target.good === "Rum"));
assert.equal(empireAdvice(api.data, synthetic, noRoutes)[0].island, "Pennytown");
const broken = { ...noRoutes, legs: [{ from: "St Matthew", to: "Pennytown",
  notes: [{ kind: "short", text: "Run short" }], untimed: [] }] };
const held = empireAdvice(api.data, { ...synthetic, Pennytown: [] }, broken);
assert(held.some(a => a.island === "Pennytown" && a.ships && a.why === "Run short"));
await click("Remove target Rum");
await click("Save purpose");
assert.deepEqual(exportGoals(matthew().purpose), targets.slice(1));
console.log("Purpose preview, shared inputs, trade reserves and visit priorities verified");
await act(async () => r.unmount());
console.log("Empire Advisor handover, policies, tasks and persistence verified");
