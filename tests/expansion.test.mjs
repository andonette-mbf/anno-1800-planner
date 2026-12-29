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
const { compareGrowth, fleetEstimate } = await import("./build/lib/expansion.js");
const fixture = {
  islands:["Pennytown","St Matthew","Cape Jefferson","Queen Anne","Davidsdfarm"],
  islandRegions:{Pennytown:"ow","St Matthew":"nw","Cape Jefferson":"ow","Queen Anne":"ct",Davidsdfarm:"ct"},
  islandPop:{Pennytown:{farmers:1320,workers:1804,artisans:700},"St Matthew":{jornaleros:170,obreros:266},"Cape Jefferson":{farmers:90}},
  islandTrade:{Pennytown:["Rum"]},
  islandSetups:{Pennytown:{sleep:true,hold:true,houses:{farmers:110,workers:82,artisans:25}},
    "Cape Jefferson":{houses:{farmers:18}},"Queen Anne":{sleep:true},Davidsdfarm:{sleep:true}},
};
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0,"utf8")) : fixture;
function seed(snapshot) { for (const [key, value] of Object.entries(snapshot))
  localStorage.setItem("anno_" + key.replace(/[A-Z]/g, s => "_" + s.toLowerCase()), JSON.stringify(value));
}
seed(source);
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
dom.window.requestAnimationFrame = global.requestAnimationFrame = cb=>setTimeout(cb,0);
await render();
const original = JSON.stringify(api.data);
const d=api.data;
const options=compareGrowth(d,"farmers",100);
assert.deepEqual(options.map(o=>o.name),["Pennytown","Cape Jefferson","Queen Anne","Davidsdfarm"]);
assert.deepEqual(options.map(o=>o.housing.target),[1420,190,100,100]);
assert.equal(options[1].housing.count,19);
assert.equal(options[2].housing.count,13);
assert.equal(options[2].builds,5);
assert.equal(options[2].before.ledgers,options[1].before.ledgers);
assert.equal(compareGrowth(d,"farmers",1.25).length,0);
assert.equal(compareGrowth(d,"farmers",10000001).length,0);
// Thirteen new homes plus five buildings, each costing two Timber.
const queen=options[2].construction[0];
// Sheep 100/20, Knitters 400/50, Potatoes 100/20, Schnapps 100/40, Fishery 100/40.
assert.equal(queen.budget.credits,800);
assert.equal(queen.budget.upkeep,170);
assert.deepEqual(queen.budget.missing,[]);
assert.deepEqual(queen.materials,[{good:"Timber",required:36,available:undefined}]);
assert(options[0].construction[0].missing.includes("housing for Farmers"));
const stocked={...d,islandItems:{...d.islandItems,"Queen Anne":{fert:["Potatoes"]}},
  islandSetups:{...d.islandSetups,"Queen Anne":{stocks:{Timber:{
    stock:21,reserve:4,committed:2,sales:"trader",trader:3,lap:10}}}},
  quests:[{t:"Queen Anne: build 3× Fishery",done:false},{t:"Queen Anne: Build Potato Farm",done:false}]};
const priced=compareGrowth(stocked,"farmers",100)[2].construction[0];
assert.equal(priced.materials[0].available,12);
assert(priced.resources.includes("Potatoes fertility"));
assert(priced.tasks.some(t=>t.existing==="Queen Anne: build 3× Fishery"));
assert(priced.tasks.some(t=>t.existing==="Queen Anne: Build Potato Farm"));
const unclear={...stocked,islandItems:{...stocked.islandItems,"Queen Anne":{}}};
assert(compareGrowth(unclear,"farmers",100)[2].construction[0].warnings.some(w=>w.includes("Potatoes")));
const mines={...d,islandLinks:[],islandItems:{"Queen Anne":{deposits:["Iron:0","Coal:5"]}},islandChecks:{}};
const industry=compareGrowth(mines,"artisans",2000).find(o=>o.name==="Queen Anne").construction[0];
assert(industry.warnings.includes("No free deposit for Iron."));
assert(industry.resources.some(x=>x.startsWith("Coal · 5 free")));
console.log("Construction preview",options.map(o=>[o.name,JSON.stringify(o.construction[0].materials)]));
const limited={...d,islandSetups:{...d.islandSetups,"Queen Anne":{role:"industry"}}};
assert(!compareGrowth(limited,"farmers",100).some(o=>o.name==="Queen Anne"));
const rum=compareGrowth(d,"artisans",100).find(o=>o.name==="Pennytown").demand.find(g=>g.good==="Rum");
assert(rum.bought && rum.gap>0 && Math.abs(rum.gap-rum.more)<1e-9);
console.log("100 Farmers",options.map(o=>[o.name,o.housing.count,o.builds,o.short]),"Additional Rum for 100 Artisans",rum.gap);
const summary=[...document.querySelectorAll("summary")].find(e=>e.textContent==="Compare population growth");
assert(summary);
const panel=summary.parentElement;
await act(async()=>{panel.open=true;panel.dispatchEvent(new dom.window.Event("toggle"));});
async function input(el,value) {
  await act(async()=>{
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(el,value);
    el.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
  });
}
const amount=label("Additional residents");
assert.match(panel.textContent,/Queen Anne/);
assert.match(panel.textContent,/800 coins to build · 170 coins\/min/);
assert.match(panel.textContent,/Tasks paused/);
await input(label("Queen Anne free Timber"),"12");
assert.match(panel.textContent,/Make or ship 24 t more/);
assert.equal(JSON.stringify(api.data),original);
await input(amount,"-1");
assert(panel.querySelector('[role="alert"]'));
assert.equal(panel.querySelectorAll("details").length,0);
await input(amount,"100");
await click("Resident tier to compare");
await act(async()=>[...document.querySelectorAll(".ddopt")].find(e=>e.textContent==="Artisans").click());
assert.match(panel.textContent,/Rum · residents use .* · buy another/);
assert.equal(JSON.stringify(api.data),original);
// Only the isolated jsdom provider receives the selected tasks.
await click("Resident tier to compare");
await act(async()=>[...document.querySelectorAll(".ddopt")].find(e=>e.textContent==="Farmers").click());
const choose=["Queen Anne: build 1× Sheep Farm","Queen Anne: build 1× Framework Knitters"];
const box=label(choose[0]).closest("details");
for (const text of choose) await click(text,box);
assert.equal(JSON.stringify(api.data),original);
await click("Add selected tasks (2)",box);
assert.equal(api.data.quests.length,d.quests.length+2);
for (const text of choose) {
  assert.equal(api.data.quests.filter(q=>q.t===text).length,1);
  assert(!label(text));
}
assert(box.querySelector("button:not([role=checkbox])").disabled);
for (const k of ["islandPop","islandChecks","islandSetups","islandLinks","ships"])
  assert.deepEqual(api.data[k],d[k]);
await act(async()=>r.unmount());

// A separate make-to-order route. At 5 t/min a 30 minute lap needs
// three 50 t slots. A Schooner has two slots, a Clipper has four.
const link={from:"Pennytown",to:"Queen Anne",good:"Fish",make:true};
const empty={...d,islandChecks:{},islandLinks:[link],ships:[]};
const missing=compareGrowth(empty,"farmers",2000).find(o=>o.name===link.to);
assert.equal(missing.runs[0].goods[0].was,undefined);
assert.equal(fleetEstimate(empty,missing.before,"30","Schooner"),undefined);
const trial={...d,islandPop:{...d.islandPop,"Queen Anne":{farmers:100}},islandChecks:{Pennytown:[{t:"Fishery",done:true}]},islandLinks:[link],ships:[]};
const run=compareGrowth(trial,"farmers",1900).find(o=>o.name===link.to);
assert.equal(run.runs[0].goods[0].now,5);
assert.equal(fleetEstimate(trial,run.before,"30","Schooner"),1);
assert.equal(fleetEstimate(trial,run.after,"","Schooner"),undefined);
assert.equal(fleetEstimate(trial,run.after,"30","Schooner"),2);
assert.equal(fleetEstimate(trial,run.after,"30","Clipper"),1);
assert.equal(fleetEstimate({...trial,ships:[{name:"Idle",type:"Schooner"}]},run.after,"30","Schooner"),1);
const timed={...trial,ships:[{name:"Carrier",type:"Schooner",doing:"Trade route",from:link.from,to:link.to,cargo:["Fish"],rt:10}]};
const scheduled=compareGrowth(timed,"farmers",1900).find(o=>o.name===link.to);
assert.equal(fleetEstimate(timed,scheduled.after,"30","Schooner"),0);
assert.equal(JSON.stringify(d),original);
console.log("Growth comparison, fleet estimates and unchanged snapshot verified");
