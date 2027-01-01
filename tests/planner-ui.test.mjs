import assert from "node:assert/strict";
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
const { AppShell } = await import("./build/components/AppShell.js");
const { BUILD_TASK_NOTE } = await import("./build/lib/autotasks.js");
global.history = window.history;
global.location = window.location;
global.HTMLDetailsElement = window.HTMLDetailsElement;
window.scrollTo = () => {};
window.cancelAnimationFrame = clearTimeout;

const rootNode = createRoot(document.getElementById("root"));
const all = selector => [...document.querySelectorAll(selector)];
const view = () => document.querySelector("[data-view]").dataset.view;
async function click(node) {
  assert(node);
  await act(async () => node.click());
}
async function visit(section, item, expected) {
  const trigger = all("#appnav button").find(b => b.textContent === section);
  await act(async () => {
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key:"ArrowDown", bubbles:true }));
  });
  const entries = all('[role="menu"] [role="menuitem"]');
  const hit = entries.find(e => e.textContent === item);
  assert(hit, "Missing menu entry " + item);
  await click(hit);
  assert.equal(trigger.getAttribute("aria-current"), "page");
  assert.equal(view(), expected);
  return entries.map(e => e.textContent);
}
function expectIsland(name) {
  assert.equal(view(), "islands");
  assert.equal(all(".islandManager .isleblk").length, 1);
  assert.equal(document.querySelector(".islehd h2")?.textContent, name);
  assert(!document.querySelector(".islandStrip, #createIsland, .islandTotals, .foldall"));
  assert(document.querySelector(".isleblk .taskBoard"));
}
async function travel(direction) {
  await act(async () => {
    const changed = new Promise(resolve => window.addEventListener("popstate", resolve, {once:true}));
    history[direction]();
    await changed;
  });
}
const tasks = ["Corn Farm", "Cattle Farm (New World)", "Tortilla Maker"].map((name, i) =>
  ({ t:"St Matthew: build 3× " + name, note:BUILD_TASK_NOTE, done:false, added:i+1, sess:0 }));
tasks.push({t:"Manchester: check the harbour", done:false, added:4, sess:0});
localStorage.setItem("anno_islands", JSON.stringify(["St Matthew", "Manchester"]));
localStorage.setItem("anno_island_regions", JSON.stringify({"St Matthew":"nw", Manchester:"ow"}));
localStorage.setItem("anno_quests", JSON.stringify(tasks));
localStorage.setItem("anno_island_checks", JSON.stringify({Manchester:[{t:"Museum",done:true}],"St Matthew":[{t:"Zoo",done:true}]}));
localStorage.setItem("anno_ships", JSON.stringify([
  {name:"Rose",type:"Clipper",from:"Manchester",to:"St Matthew",doing:"Trade route",cargo:["Fish"]},
  {name:"Star",type:"Schooner",from:"St Matthew",to:"Manchester",doing:"Trade route",cargo:["Corn"]},
]));
await act(async () => rootNode.render(React.createElement(S.AppProviders, null, React.createElement(AppShell))));
assert.equal(view(), "tasks");
assert.deepEqual(all("#appnav button").map(b => b.textContent), ["Tasks","Islands","Trade","Tools"]);
function checkHousing() {
  const housing = document.querySelector('#plannerTasks .taskHousing');
  assert(housing && !housing.closest('details:not([open]), [hidden]'));
  assert(housing.querySelector('input'));
}
checkHousing();
await click(all(".taskRegister button").find(b => b.textContent.startsWith("St Matthew")));
assert.equal(document.querySelector(".taskMast h2").textContent, "St Matthew");
checkHousing();
assert.deepEqual(all(".taskSpread .checklistRow .qmain>.gicon").map(img => img.getAttribute("src")).sort(),
  ["/icons/goods/beef.png", "/icons/goods/corn.png", "/icons/goods/tortillas.png"]);
await visit("Tasks", "All tasks", "tasks");
assert.equal(document.querySelector(".taskMast h2").textContent, "All tasks");
checkHousing();
assert.match(document.querySelector(".taskSpread").textContent,/check the harbour/);
await click(document.querySelector('[aria-controls="quick-tools"]'));
assert(!document.querySelector("#quick-tools").hidden);
await click(document.querySelector('[aria-controls="quick-tools"]'));
await visit("Tasks","Residents","tasks");
assert.equal(all(".taskpoprow").length,2);
await click(document.querySelector(".taskpoptog"));
assert.equal(all(".taskpoprow").length,1);
assert(document.querySelector(".taskpoprow input"));
await travel("back");
assert.equal(all(".taskpoprow").length,2);
await visit("Tasks","Add a task","tasks");
assert(document.querySelector("#newTask:not([hidden])"));
assert(!document.querySelector(".taskSpread"));
await visit("Tasks","Record a building","tasks");
assert(document.querySelector("#menuBuilding"));
assert(!document.querySelector(".taskSpread"));
await travel("back");
assert(document.querySelector("#newTask:not([hidden])"));
await visit("Tools", "Playthrough overview", "overview");
await visit("Tools", "Island supply","overview");
assert(document.querySelector("#goto-supply"));
assert(!document.querySelector("#goto-advisor, #goto-import, #goto-coverage"));
await visit("Tools", "Import game save", "overview");
assert(document.querySelector('#goto-import[data-slot="panel"] input[type=file]'));
await visit("Islands","Add an island","islands");
assert.equal(document.querySelector(".islandManager h2").textContent,"Add an island");
assert(!document.querySelector(".islandManager .isleblk"));
assert(!document.querySelector("#createIsland").hidden);
await travel("back");
await travel("forward");
assert(!document.querySelector("#createIsland").hidden);
assert.deepEqual(await visit("Islands", "Manchester", "islands"),
  ["Manchester", "St Matthew", "All islands", "Add an island"]);
expectIsland("Manchester");
await click(document.querySelector('[aria-label="Switch island"]'));
await click(all('[role="option"]').find(row => row.textContent === "St Matthew"));
expectIsland("St Matthew");
await travel("back");
expectIsland("Manchester");
await travel("forward");
expectIsland("St Matthew");
await click(document.querySelector('[aria-label="Island navigation"] button'));
assert.equal(all(".isleblk.shut").length, 2);
assert(!document.querySelector(".isleblk .taskBoard"));
await click(all(".isletog").find(b => b.textContent.includes("Manchester")));
expectIsland("Manchester");
await click(document.querySelector('[aria-label="Go to"]'));
await click(all('[cmdk-item]').find(row => row.textContent === "View St Matthew"));
expectIsland("St Matthew");
await visit("Islands", "All islands", "islands");
assert.equal(all(".isleblk.shut").length, 2);
await visit("Tasks", "All tasks", "tasks");
await click(document.querySelector('[aria-label="View island Manchester"]'));
expectIsland("Manchester");
async function shortcut(name) {
  await click(document.querySelector('[aria-label="Go to"]'));
  await click(all('[cmdk-item]').find(row => row.textContent === name));
}
global.self=dom.window;
assert.deepEqual(await visit("Trade","Goods overview","goods"),
  ["Usage","Goods overview","Collection routes","Hubs","Fleet","Trade routes","Shipping Optimiser"]);
await visit("Trade","Usage","goods");
assert(document.getElementById("goto-usage"));
await visit("Trade","Collection routes","goods");
assert(document.querySelector(".goods-collections"));
await visit("Trade","Hubs","distribution");
await visit("Trade","Shipping Optimiser","ships");
await shortcut("Distribution overview");
assert.equal(document.querySelector('main [data-slot="page-title"]').textContent,"Distribution");
assert(!document.querySelector('details[aria-label="Journey times"]'));
await click(all("main [role=listitem] button").find(b=>b.textContent.includes("Manchester → St Matthew")));
assert.equal(all(".routeleg").length,1);
await travel("back");
assert.equal(view(),"distribution");
await click(all("main [role=listitem] button").find(b=>b.textContent.includes("Journey times")));
assert(document.querySelector("#goto-journeys"));
await travel("back");
assert.equal(view(),"distribution");
await visit("Trade", "Trade routes", "ships");
assert.equal(all(".routeleg").length,2);
await shortcut("Manchester → St Matthew");
assert.equal(all(".routeleg").length,1);
await click(document.querySelector(".routeleg .routeship"));
assert.equal(document.querySelector(".shipname").value,"Rose");
assert.equal(all(".shiprow").length,1);
const shipName = document.querySelector(".shipname");
await act(async()=>{
  shipName.focus();
  shipName.value="Compass";
  shipName.blur();
});
assert.equal(document.querySelector(".fleetBoard h2").textContent,"Compass");
await travel("back");
assert.equal(all(".routeleg").length,1);
await travel("back");
assert.equal(all(".routeleg").length,2);
await shortcut("Route setup");
await shortcut("Cargo planner");
await travel("back");
assert.equal(document.querySelector('nav[aria-label="Ships"] [aria-pressed=true]').textContent,"Route setup");
await visit("Tools", "Calculator inputs", "calc");
await visit("Tools","Calculation results","calc");
assert.equal(document.querySelector("#view-calc").dataset.resultsOnly,"true");
await travel("back");
assert.equal(document.querySelector("#view-calc").dataset.resultsOnly,"false");
await visit("Tools", "All collections", "culture");
await visit("Tools","Manchester","culture");
assert.equal(all(".cuisle").length,1);
assert.equal(document.querySelector(".cultureBoard h2").textContent,"Manchester collections");
await travel("back");
assert.equal(all(".cuisle").length,2);
const switchGame = year => click(all("#gamenav button").find(b => b.textContent === year));
// The tracker adds its automatic growth milestones on first load.
const beforeSwitch = JSON.parse(localStorage.getItem("anno_quests"));
for (const task of tasks) assert(beforeSwitch.some(q => q.t === task.t && !q.done));
await switchGame("117");
assert.equal(view(), "islands");
assert(!(await visit("Tools", "Calculation results", "calc")).includes("All collections"));
assert(!(await visit("Trade", "Fleet", "ships")).includes("Distribution overview"));
await visit("Tasks", "All tasks", "tasks");
assert.equal(document.querySelector(".taskRegister"), null);
await switchGame("1800");
assert.deepEqual(JSON.parse(localStorage.getItem("anno_quests")), beforeSwitch);
assert.match(document.querySelector(".taskSpread").textContent,/check the harbour/);
await act(async () => rootNode.unmount());
// A first-time player must stay in island setup when the first island is added.
localStorage.clear();
history.replaceState(null, "", "/");
const fresh = createRoot(document.getElementById("root"));
await act(async () => fresh.render(React.createElement(S.AppProviders, null, React.createElement(AppShell))));
assert.equal(view(), "islands");
const input = document.querySelector('[aria-label="New island name"]');
await act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Port");
  input.dispatchEvent(new Event("input", { bubbles:true }));
});
await click(document.querySelector("#createIsland .linkbtn"));
assert.deepEqual(JSON.parse(localStorage.getItem("anno_islands")), ["Port"]);
assert.equal(view(), "islands");
expectIsland("Port");
await act(async () => fresh.unmount());
const reload = createRoot(document.getElementById("root"));
await act(async () => reload.render(React.createElement(S.AppProviders, null, React.createElement(AppShell))));
expectIsland("Port");
await act(async () => reload.unmount());
dom.window.close();
console.log("Planner navigation, island filters, output icons and game switching passed.");
