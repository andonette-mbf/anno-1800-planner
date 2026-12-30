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
const { settledLedgers } = await import("./build/lib/settlement.js");
const { supplyAlerts } = await import("./build/lib/supplyAlerts.js");
const { islandPaused } = await import("./build/lib/islandSetup.js");
const { BUILD_TASK_NOTE } = await import("./build/lib/autotasks.js");
const sample = {islands:["A","B","C"],islandSetups:{A:{hold:true},B:{sleep:true}}};
const need = (name,net,used,cat=0)=>({name,net,used,produced:used+net,res:used,cat});
const rows = {A:[need("Bread",-1,1),need("Fish",-3,10),need("Beer",-2,2,1),
  {...need("Rum",-1,1),traded:true}, {...need("Iron",-1,1),res:0}],
  B:[need("Fish",-1,1)],C:[need("Sausages",-1,2)]};
const leg = {from:"C",to:"a",needed:8,capacity:5,untimed:[],goods:[{good:"fish",urgency:"pop"}],
  notes:[{kind:"short",text:"3 short"},{kind:"overloaded",text:"Too many goods"}]};
const board = {legs:[leg,{...leg,to:"B"},{...leg,notes:[{kind:"merge",idea:true}]}]};
const { repairAdvice, returnVisits } = await import("./build/lib/returnVisits.js");
const d = {islands:["Port","Capital"],islandRegions:{Port:"ow",Capital:"ct"},
  islandSetups:{Port:{hold:true,stocks:{Fish:{stock:8,reserve:10,committed:0,sales:"harbour",harbour:1}}},
    Capital:{capitalFor:"ow"}}};
const shipment = {from:"Port",to:"Capital",goods:[{good:"Fish",ships:["Swift"]}],
  ships:[{name:"Swift",goods:["Fish"],rt:5}],notes:[{kind:"covered"}],untimed:[]};
const supply = {Port:[{name:"Fish",net:0.5,produced:3,used:2.5}],
  Capital:[{name:"Fish",net:1,used:2,produced:3,imp:[{from:"Port",tpm:1}]}]};
const review = ()=>returnVisits(d,supply,{legs:[shipment]});
assert.match(review()[0].text,/8 t.*10 t/);
assert.equal(review()[1].leg,shipment);
d.islandSetups.Port.stocks.Fish.stock=30;
assert.match(review()[0].text,/0.5 t\/min/);
d.islandSetups.Port.sleep=true;
assert.equal(review().length,1);
supply.Capital[0].dockIn=1;
assert.equal(review().length,0,"Docklands cannot be counted as local production");
const deficit = need("Fish",-0.45,2);
supply.Capital[0]=deficit;
const advice = (staffed=deficit)=>repairAdvice(d,"Capital",deficit,staffed,{legs:[shipment]},[]);
assert.match(advice().text,/another 3 t of Fish/);
assert.match(advice({...deficit,net:0}).text,/staffing/);
shipment.untimed=["Swift"];
delete shipment.ships[0].rt;
assert.match(review()[0].text,/Time a round trip/);
assert.doesNotMatch(advice().text,/another 3 t/);
shipment.notes=[{kind:"short"}];
assert.equal(review().length,0);
const matches=[{good:"Fish",from:"Port",to:"Capital",tpm:0.45}];
const suggest = ()=>repairAdvice(d,"Capital",deficit,deficit,{legs:[]},matches);
assert(!suggest().stock,"A paused supplier stays out of repair advice");
d.islandSetups.Port.sleep=false;
assert.match(suggest().text,/Leave 10 t/);
d.islandSetups.Port.stocks.Fish.sales="none";
assert.equal(review().length,0,"The reminder clears once sales stop draining stock");
console.log("Verified stock protection, timed deliveries, capital handover and resolved visits");

const ranked = supplyAlerts(sample,rows,board,(n,g)=>g==="Sausages" ? g : undefined);
assert.deepEqual(ranked.map(a=>a.row?.name ?? a.kind),["Sausages","Bread","Fish","route","Beer"]);
assert.equal(ranked[3].reasons.length,2);
assert.equal(ranked[3].fraction,3/8);
assert.equal(supplyAlerts(sample,{}, {legs:[{...leg,untimed:["X"],notes:[]}]},()=>undefined).length,0);
console.log("Verified risk, relative need, route grouping, external purchases, pause and hold");
// The replay receives a read-only snapshot on stdin. Even the UI exercise
// runs entirely against local jsdom storage with network calls disabled.
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0,"utf8")) : {
  islands: ["Pennytown", "St Matthew", "Isla Del Islas", "Taborime"],
  islandRegions: { Pennytown:"ow", "St Matthew":"nw", "Isla Del Islas":"nw", Taborime:"en" },
  islandSetups: { Pennytown: { id:"ipenny123", sleep:true, growth:{paused:true} } },
  islandChecks: { Pennytown: [{ t:"Brick Factory", done:true, n:4 }] },
  islandPop: { Taborime:{shepherds:126}, Pennytown: { farmers:1320, workers:1804, artisans:700 } },
};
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
const ledgers = settledLedgers(api.data,"anno1800");
const active = api.data.islands.filter(n=>!islandPaused(api.data.islandSetups[n]));
const gaps = active.flatMap(n=>ledgers[n].filter(row=>row.res && !row.traded && row.net < -1e-9)
  .map(row=>n+" · "+row.name+" · "));
const panel = ()=>label("Supply priorities");
assert(!document.body.textContent.includes("Population risks come first"));
if (gaps.length) assert(panel().textContent.includes("How much do they need?"));
for (const name of gaps) assert(panel()?.textContent.includes(name),name);
console.log(panel()?.querySelector("p")?.textContent);
console.log("Resident gaps",gaps.length,"on",active.join(", "),panel()?.querySelector("strong")?.textContent);
const task = [...(panel()?.querySelectorAll("button") ?? [])].find(b=>b.textContent==="Review task");
if (task) {
  await act(async()=>task.click());
  assert(panel().querySelector(".focusContent"));
}
assert.equal(JSON.stringify(api.data),original);
if (gaps.length) {
  const link = [...panel().querySelectorAll("button")].find(b=>b.textContent.startsWith("Review production on "));
  await act(async()=>link.click());
  await render("islands");
  const ledger = document.querySelector(".isleblk .productionLedger:not(.shut)");
  assert(ledger && ledger.closest(".isleblk").textContent.includes(link.textContent.slice("Review production on ".length)));
  assert.equal(JSON.stringify(api.data),original);
}
await act(async()=>r.unmount());
// No real fleet edits. Use an isolated two-island fixture to check a hidden
// route, its exact ship and a live task on an unpaused island.
localStorage.clear();
seed({ islands:["North","South"],islandRegions:{North:"ow",South:"ow"},
  islandPop:{South:{farmers:600}},islandChecks:{},
  islandSetups:{South:{stocks:{Sails:{sales:"harbour",harbour:1,stock:8,reserve:10,committed:0}}}},
  quests:[{t:"South: build 1× Fishery",note:BUILD_TASK_NOTE,done:false}],
  ships:[{name:"Kestrel",doing:"Trade route",type:"Schooner",from:"North",to:"South",
    cargo:["Wood","Timber","Bricks"]}] });
r=createRoot(document.getElementById("root"));
await render("ships");
const saved = JSON.stringify(api.data);
const search = label("Search routes");
await act(async()=>{
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(search,"hidden");
  search.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
});
assert(!document.querySelector(".routeleg"));
await click("Cargo planner");
await render();
assert.match(panel().textContent,/Kestrel carries/);
assert.match(panel().textContent,/Build one Fishery on South/);
assert.match(label("Return visits").textContent,/last count was 8 t/);
await click("Review stock",label("Return visits"));
assert(label("Manage surplus good").textContent.includes("Sails"));
assert.equal(document.querySelector('[aria-label^="Edit Sails on "]').getAttribute("aria-label"),"Edit Sails on South");
assert.equal(JSON.stringify(api.data),saved);
await click("Review task",panel());
assert.match(panel().querySelector(".focusContent").textContent,/Fishery/);
await click("Review route",panel());
await render("ships");
assert.equal(document.activeElement.getAttribute("aria-label"),"North → South");
assert.equal(search.value,"");
await act(async()=>document.querySelector(".routeleg .routeship").click());
await act(async()=>new Promise(resolve=>setTimeout(resolve,10)));
assert.equal(document.activeElement.value,"Kestrel");
await render();
await click("Open Kestrel",panel());
await render("ships");
await act(async()=>new Promise(resolve=>setTimeout(resolve,10)));
assert.equal(document.activeElement.value,"Kestrel");
assert.equal(JSON.stringify(api.data),saved);
await act(async()=>r.unmount());
console.log("Verified repair task, production ledger, filtered route, fleet editor and unchanged save");

// The first supplier for an import is a build action, even before a route exists.
localStorage.clear();
for (const [key,value] of Object.entries({
  islands:["Tallulaville","Manola"],
  island_regions:{Tallulaville:"ow",Manola:"nw"},
  island_pop:{Tallulaville:{workers:220},Manola:{jornaleros:630,obreros:1}},
  island_checks:{Manola:[{t:"Hacienda",done:true,n:1}]},
  pop_cfg:{supply:{Tallulaville:{basic:true,wants:"all",lifestyle:"all"}}},
  quests:[{t:"Tallulaville: ship in Hot Sauce",done:false,note:BUILD_TASK_NOTE}]
})) localStorage.setItem("anno_"+key,JSON.stringify(value));
r=createRoot(document.getElementById("root"));
await render("tasks");
const farm="Hacienda Spice Farm";
await click(`One more ${farm} built`);
await click(`Record 2 × ${farm} built on Manola`);
assert.equal(api.data.islandChecks.Manola.find(c=>c.t===farm && c.done)?.n,2);
assert(label("Record 1 × Hacienda Hot Sauce Factory built on Manola"));
await act(async()=>r.unmount());
console.log("Verified two supplier farms and a fresh count for the next factory");

// A workforce gap is actionable before shipping or recording the farm.
localStorage.clear();
seed({
  islands:["Taborime","Mufasa"],islandRegions:{Taborime:"en",Mufasa:"en"},
  islandItems:{Taborime:{fert:["Teff","Clay"]},Mufasa:{fert:["Indigo"]}},
  islandChecks:{Taborime:[{t:"Ceramics Workshop",done:true}],
    Mufasa:[{t:"Goat Farm",done:true},{t:"Wanza Woodcutter",done:true}]},
  islandPop:{Taborime:{shepherds:561,elders:462},Mufasa:{shepherds:50}},
  quests:[{t:"Taborime: ship in Indigo",done:false,note:BUILD_TASK_NOTE}]
});
r=createRoot(document.getElementById("root"));
await render("tasks");
const indigo=()=>[...document.querySelectorAll("#questList .checklistRow")].find(el=>el.textContent.includes("Indigo"));
assert(indigo()?.textContent.includes("Build an Indigo Farm"));
assert(indigo().textContent.includes("for Taborime · Ceramics"));
assert(indigo().textContent.includes("15 Shepherds short if built"));
assert(!indigo().querySelector(".sourceChoice"));
await click("One more Indigo Farm built",indigo());
assert(indigo().textContent.includes("35 Shepherds short if built"));
await click("One fewer Indigo Farm built",indigo());
await click("Record 1 × Indigo Farm built on Mufasa",indigo());
assert(api.data.islandChecks.Mufasa.some(c=>c.t==="Indigo Farm" && c.done && c.n===1));
assert.equal(api.data.islandPop.Mufasa.shepherds,50);
assert(!api.data.islandLinks.length);
await act(async()=>r.unmount());
console.log("Verified ordinary supplier construction with a workforce shortage");

// An existing route can supply the next factory from spare stock at its source.
const { taskBuildSteps } = await import("./build/lib/autotasks.js");
const { importProgress } = await import("./build/components/TaskCalculation.js");
const linked = structuredClone(api.data);
linked.islandSetups.Mufasa = {distribution:{enabled:true,extras:[],hubs:{en:"Mufasa"}}};
linked.islandChecks.Mufasa.find(c=>c.t==="Indigo Farm").n=4;
linked.islandLinks=[{from:"Mufasa",to:"Taborime",good:"Indigo"}];
const indigoStep = state=>taskBuildSteps(state,"anno1800").Taborime["Ship in Indigo"];
assert.equal(importProgress(linked,"anno1800","Taborime",indigoStep(linked)).title,"Add 75 Shepherds on Mufasa");
const staffed=structuredClone(linked);
staffed.islandPop.Mufasa.shepherds=125;
assert(!indigoStep(staffed));
assert(indigoStep({...staffed,islandLinks:[]}));
assert(indigoStep({...staffed,islandLinks:[{...staffed.islandLinks[0],tpm:2}]}));
console.log("Verified staffing, covered future imports, absent route and capped route");
