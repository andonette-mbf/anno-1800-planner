// Drive the real store in disposable saves. Never read browser or synced saves.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
const A = await import(path.join(out, "lib/autotasks.js"));

const { growthLines, localOutputs } = await import("./build/lib/productionPlan.js");
const { buildingWorkforce } = await import("./build/lib/workforce.js");
const { POP } = await import("./build/lib/data.js");
const { localBuilding, constructionImports, canStartLine } = await import("./build/lib/localSupply.js");
const gates = (await import("./build/lib/unlocks-1800.json", { with: { type:"json" } })).default;
let api;
function Probe() {
  api = S.useCompanion();
  return null;
}
const app = createRoot(document.getElementById("root"));
await act(async () => app.render(React.createElement(S.AppProviders, null, React.createElement(Probe))));
const edit = fn => act(async () => { fn(); });
const game = "anno1800";
const names = { ow:"Oak", ct:"Cape", nw:"Palm", ar:"Frost", en:"Reed" };
let stages = 0;
for (const [region, tiers] of Object.entries(growthLines)) {
  const name = names[region];
  await edit(() => api.addSave(region));
  await edit(() => api.addIsland(name, [], region));
  assert.deepEqual(api.data.islands, [name]);
  const seen = new Set();
  let previous = new Set();
  for (;;) {
    const quests = api.data.quests.filter(q => !q.done);
    const growth = quests.find(q => q.note?.startsWith("Next unlock"));
    const pop = api.data.islandPop[name] ?? {};
    const stage = name + " " + JSON.stringify(pop);
    assert(!seen.has(stage), "Stalled at " + stage);
    seen.add(stage);
    stages++;
    const tasks = A.taskBuildSteps(api.data,game)[name] ?? {};
    const expected = Object.entries(tasks).map(([b,s]) => A.buildTaskText(name,b,s.count));
    const actual = quests.filter(q => q.note === A.BUILD_TASK_NOTE).map(q => q.t);
    assert.deepEqual(actual.sort(), expected.sort(), stage);
    for (const b of Object.keys(tasks)) {
      const job = buildingWorkforce(b,region,game);
      if (job) assert(pop[job.tier] > 0, stage + " cannot staff " + b);
      const required = gates.filter(([tier,,building]) => building === b && tiers.includes(tier));
      if (required.length) assert(required.some(([t,n]) => pop[t] >= Math.max(n,1)), stage + " locked " + b);
    }
    console.log(stage, Object.keys(tasks).filter(b => !previous.has(b)).join(", "));
    previous = new Set(Object.keys(tasks));
    if (!growth) break;
    await edit(() => api.toggleQuest(api.data.quests.indexOf(growth),true));
  }
  assert(api.data.islandPop[name][tiers.at(-1)] > 0);
}
// A new settlement in a late save must follow its own progression both
// forward and backward. Check the saved quests, including obsolete inputs.
await edit(() => api.addSave("Mixed"));
await edit(() => api.addIsland("Capital",[],"ow"));
await edit(() => api.setIslandPop("Capital","workers",500));
await edit(() => api.setIslandPop("Capital","artisans",1000));
await edit(() => api.setIslandPop("Capital","engineers",1000));
await edit(() => api.addIsland("Landing",[],"ct"));
await edit(() => api.setPopCfg({lifestyle:true}));
await edit(() => api.setIslandPop("Landing","farmers",200));
const open = () => api.data.quests.filter(q => !q.done && q.note === A.BUILD_TASK_NOTE &&
  q.t.startsWith("Landing: ")).map(q => q.t).join("|");
assert.match(open(), /ship in Soap/);
assert.doesNotMatch(open(), /Soap Factory|Rendering Works|Cannery/);
await edit(() => api.setIslandPop("Landing","workers",300));
assert.match(open(), /Soap Factory/);
assert.doesNotMatch(open(), /ship in Soap|Bicycle Factory|Cannery/);
await edit(() => api.setIslandPop("Landing","artisans",1));
assert.match(open(), /Cannery/);
await edit(() => api.setIslandPop("Landing","artisans",0));
assert.doesNotMatch(open(), /Cannery|Artisanal Kitchen|Red Pepper Farm/);
await edit(() => api.setIslandPop("Landing","workers",0));
assert.doesNotMatch(open(), /Soap Factory|Rendering Works/);
assert.match(open(), /ship in Soap/);
await act(async () => app.unmount());

// Enable every lifestyle need elsewhere, then advance the new island one
// tier at a time. Include the expansion bonus to distinguish jobs from homes.
let checks = 0;
for (const [region, tiers] of Object.entries(growthLines)) {
  const pop = {};
  for (const tier of tiers) {
    pop[tier] = 2000;
    const d = {
      islands:["Here","Late"], islandRegions:{Here:region,Late:"ow"}, workforceBonus:100,
      islandPop:{Here:{...pop}, Late:Object.fromEntries(Object.keys(POP).map(k => [k,5000]))},
      popCfg:{supply:{Here:{basic:true,wants:"all",lifestyle:"all"}, Late:{basic:false,wants:[],lifestyle:[]}}},
      islandTrade:{}, islandLinks:[], islandChecks:{}, islandSetups:{}, islandItems:{}, ships:[], quests:[]
    };
    const tasks = A.taskBuildSteps(d,game).Here ?? {};
    for (const b of Object.keys(tasks)) {
      const job = buildingWorkforce(b,region,game);
      if (job) assert(pop[job.tier], region + " " + tier + " cannot staff " + b);
    }
    if (region === "ow" || region === "ct") {
      assert(tasks[pop.workers ? "Soap Factory" : "Ship in Soap"]);
      if (pop.workers) assert(tasks[pop.engineers ? "Bicycle Factory" : "Ship in Penny-Farthings"]);
      if (!pop.artisans) assert(!tasks.Cannery && !tasks["Artisanal Kitchen"]);
    }
    for (const name of localOutputs(region)) {
      const b = localBuilding(d,"Here",name);
      const job = b && buildingWorkforce(b,region,game);
      const row = {name,net:-1,used:1,produced:0,res:1};
      const imported = constructionImports(d,"Here",game,[row]).includes(name);
      assert.equal(imported, !!job && !pop[job.tier], region + " " + tier + " " + name);
      checks++;
    }
  }
}
// Identically named buildings in different regions have independent gates.
const pair = {
  islands:["West","South"], islandRegions:{West:"ct",South:"nw"}, islandChecks:{},
  islandPop:{West:{farmers:500,workers:299},South:{jornaleros:200,obreros:1}}
};
assert(!canStartLine(pair,"West","Cattle Farm"));
assert(canStartLine(pair,"South","Cattle Farm (New World)"));
assert(!canStartLine(pair,"West","Soap Factory"));
pair.islandPop.West.workers++;
assert(canStartLine(pair,"West","Soap Factory"));
const pier = [{t:"Commuter pier",done:true}];
const commuter = {...pair, islandRegions:{West:"ct",South:"ct"},
  islandPop:{West:{workers:300},South:{artisans:200}}, islandChecks:{West:pier,South:pier}};
assert(canStartLine(commuter,"West","Cannery"));
assert(!canStartLine({...commuter,islandChecks:{West:pier}},"West","Cannery"));
const stale = {t:"West: build 2× Soap Factory",note:A.BUILD_TASK_NOTE,done:false};
const quiet = {...pair,islandPop:{West:{farmers:1}},islandSetups:{},islandLinks:[],ships:[],
  quests:[stale,{...stale,note:"Personal"}]};
assert.deepEqual(A.staleBuildTasks(quiet,game).drop,[stale]);
console.log(stages, "save stages and", checks, "regional production checks passed");
