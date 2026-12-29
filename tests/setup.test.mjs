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
const { centralHub } = await import("./build/lib/distribution.js");
const { empireLocations, scouting, parseSites } = await import("./build/lib/empireSetup.js");
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0,"utf8")) : {};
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
async function pick(name, text) {
  await click(name);
  const el = [...document.querySelectorAll(".ddopt")].find(o => o.textContent.trim() === text);
  assert(el, text);
  await act(async () => el.dispatchEvent(new dom.window.MouseEvent("click",{ bubbles:true })));
}
async function enter(value) {
  const field=label("Future island name");
  await act(async()=>{
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(field,value);
    field.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
  });
  await click("Add to plan");
}
dom.window.requestAnimationFrame = global.requestAnimationFrame = cb=>setTimeout(cb,0);
await render();
const original=structuredClone(api.data);
const live=centralHub(original);
await click("Plan empire");
await enter("Cancel Harbour");
await click("Cancel setup");
assert(JSON.stringify(api.data)===JSON.stringify(original),"Preview changed save data");
await click("Plan empire");
await enter("Western Harbour");
await pick("Central hub","Western Harbour · planned");
await click("Industry",label("Responsibilities for Western Harbour"));
await click("Production",label("Responsibilities for Western Harbour"));
await click("Western Harbour seek Iron");
await pick("Future island region","Cape Trelawney");
await enter("Cape City");
await pick("Main capital","Cape City · planned");
await pick("Old World & Cape Trelawney capital","Cape City · planned");
assert(JSON.stringify(api.data)===JSON.stringify(original),"Preview changed save data");
await click("Save empire plan");
const saved=api.data;
assert.deepEqual([...saved.plannedSites[0].roles].sort(),["industry","production"]);
assert.equal(saved.plannedSites[0].hub,true);
assert.equal(saved.plannedSites[1].main,true);
assert.equal(saved.plannedSites[1].capital,true);
assert.equal(centralHub(saved),live);
for (const key of ["islands","islandSetups","islandLinks","islandChecks","islandPop","ships","quests"])
  assert(JSON.stringify(saved[key])===JSON.stringify(original[key]),key);
const exported=S.parseSaveExport(S.makeSaveExport("anno1800","Test",saved)).data;
assert.deepEqual(exported.plannedSites,saved.plannedSites);
assert.equal(parseSites([{},null,{name:"Crash",region:"fake"}]),undefined);
const order=scouting(saved,empireLocations(saved));
const farmers={name:"Food",region:"nw",roles:["agriculture"],seek:["Cocoa"],key:"a"};
const survey={...saved,islands:["Unknown"],islandRegions:{Unknown:"nw"},islandItems:{},islandChecks:{}};
const [first,second]=scouting(survey,[{...farmers,key:"b",seek:[]},farmers]);
assert.equal(first.site.name,"Food");
assert.equal(first.site.key,"a");
assert.equal(first.picks[0],"Cocoa");
assert.deepEqual(first.unchecked,["Unknown"]);
assert(!second.picks.includes("Cocoa"));
assert(!scouting({...survey,islandItems:{Unknown:{fert:["Cocoa"]}}},[farmers])[0].picks.includes("Cocoa"));
const shared=parseSites([{name:"Cape",region:"ct",main:true,capital:true,hub:true},
  {name:"West",region:"ow",main:true,capital:true,hub:true}]);
assert(shared[0].main && shared[0].capital && shared[0].hub);
assert(!shared[1].main && !shared[1].capital && !shared[1].hub);
console.log("Active hub",live,"suggestions",order.map(x=>[x.site.name,x.picks.slice(0,3),x.unchecked]));
if (!saved.islands.length) assert.equal(order[0].site.name,"Western Harbour");
assert.equal(!!order.find(x=>x.site.name==="Western Harbour").picks.includes("Iron"),!saved.islands.length);
await act(async()=>r.unmount());
r=createRoot(document.getElementById("root"));
await render();
assert.deepEqual(api.data.plannedSites,saved.plannedSites);
if (original.islands.includes("Pennytown")) {
  await click("Plan empire");
  await pick("Match Western Harbour to a settled island","Pennytown");
  await pick("Main capital","Pennytown");
  await pick("Old World & Cape Trelawney capital","Pennytown");
  assert.equal(centralHub(api.data),live);
  await click("Save and activate Pennytown");
  assert.equal(centralHub(api.data),"Pennytown");
  assert.equal(api.data.islandSetups.Pennytown.mainCapital,true);
  assert.equal(api.data.islandSetups.Pennytown.capitalFor,"ow");
  assert(api.data.islandSetups.Pennytown.responsibilities.includes("industry"));
  assert.deepEqual(api.data.islandLinks,original.islandLinks);
  assert.equal(api.data.plannedSites.length,1);
}
await act(async()=>r.unmount());
console.log("Setup preview, roles, ranking, save round trip and handover verified");
