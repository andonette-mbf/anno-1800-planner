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
const { objectives } = await import(path.join(out, "lib/milestones.js"));

// Optional in-memory replay of a companion snapshot. No connection to a real store.
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0, "utf8")) : {
  islands: ["Pennytown", "St Matthew"],
  islandRegions: { Pennytown: "ow", "St Matthew": "nw" },
  islandPop: { Pennytown: { farmers: 1356, workers: 1738, artisans: 700 } },
  islandSetups: {
    Pennytown: { id: "ipenny123", houses: { farmers: 113, workers: 79, artisans: 25 },
      growth: { cap: "artisans", peak: { artisans: 700 } } },
    "St Matthew": { id: "imatthew1" },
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
const ow = "Plan Old World & Cape Trelawney";
const policy = () => label("Population policy for Pennytown");
const home = () => api.data.islandSetups.Pennytown;
const plans = () => regionalPlans(api.data);
assert.equal(plans().length, 2);
assert(plans().every(p => !p.capital));
const paused = !!(home().sleep || home().growth?.paused);
const initialGoal = api.data.quests.find(q => !q.done && q.t === "Pennytown: reach 900 Artisans");
if (!paused) assert.equal(P.growthStep(api.data, "anno1800", "Pennytown").t, "Pennytown: reach 900 Artisans");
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
await act(async () => r.unmount());
console.log("Empire Advisor handover, policies, tasks and persistence verified");
