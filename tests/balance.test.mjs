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
const { empireBalance } = await import("./build/lib/empireBalance.js");
const { settledLedgers } = await import("./build/lib/settlement.js");
const pier = {t:"Commuter pier",done:true};
const fishery = {t:"Fishery",done:true};
const sample = {
  islands:["A","B","C"],islandRegions:{A:"ow",B:"ow",C:"ct"},
  islandChecks:{A:[pier,fishery], B:[pier,fishery], C:[pier,fishery]},
  islandPop:{A:{farmers:30},B:{farmers:15}},
  islandSetups:{A:{sleep:true,stocks:{Fish:{sales:"harbour",harbour:1},Bread:{sales:"trader",trader:20}}}},
};
const { labourPool, buildStaffing, poolWorkforce } = await import("./build/lib/workforce.js");
const bonus = { ...sample, workforceBonus:100, islandRegions:{...sample.islandRegions,N:"nw",E:"en",I:"ar"} };
assert.equal(poolWorkforce(bonus,"A","anno1800").have.farmers,245);
assert.equal(buildStaffing(bonus,"C","Fishery",4,"anno1800").extra,25);
assert.equal(buildStaffing(bonus,"A","Furnace",2,"anno1800").extra,0);
assert.deepEqual(labourPool(bonus,"N","anno1800"),{jornaleros:100,obreros:100,artista:100});
for (const island of ["E","I","Unknown"]) assert.deepEqual(labourPool(bonus,island,"anno1800"),{});
assert.deepEqual(labourPool(bonus,"A","anno117"),{farmers:30});
assert.equal(empireBalance(bonus,{}).population,45);
assert.equal(empireBalance(bonus,{}).gap,0);
const report = empireBalance(sample,{
  A:[{name:"Fish",produced:10,used:6,net:4,exp:[{to:"B",tpm:4}]}],
  B:[{name:"Fish",produced:4,used:6,net:-2,imp:[{from:"A",tpm:4}]}],
  C:[{name:"Rum",produced:0,used:3,net:-3,traded:true}],
});
assert.equal(report.population,45);
assert.equal(report.gap,5);
assert.equal(report.unchecked,1);
assert.deepEqual(report.islands[0].members,["A","B"]);
assert.deepEqual(report.islands[2].members,["C"]);
const [fish] = report.goods;
assert.equal(fish.net,2);
assert.equal(fish.short,2);
assert.equal(fish.afterSales,1);
assert.equal(report.goods.find(g=>g.name==="Bread").afterSales,undefined);
const rum = report.goods.find(g=>g.name==="Rum");
assert.equal(rum.external,3);
assert.equal(rum.short,0);
console.log("Verified shared jobs, missing counts, transfers, external purchases and sales");
// The replay receives a read-only snapshot on stdin. Even the UI exercise
// runs entirely against local jsdom storage with network calls disabled.
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0,"utf8")) : {
  islands: ["Pennytown", "St Matthew", "Isla Del Islas", "Taborime"],
  islandRegions: { Pennytown:"ow", "St Matthew":"nw", "Isla Del Islas":"nw", Taborime:"en" },
  islandSetups: { Pennytown: { id:"ipenny123", sleep:true, growth:{paused:true} } },
  islandChecks: { Pennytown: [{ t:"Brick Factory", done:true, n:4 }] },
  islandPop: { Taborime:{shepherds:126}, Pennytown: { farmers:1320, workers:1804, artisans:700 } },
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
dom.window.requestAnimationFrame = global.requestAnimationFrame = cb=>setTimeout(cb,0);
await render();
const before = JSON.stringify(api.data);
const ledgers = settledLedgers(api.data,"anno1800");
const result = empireBalance(api.data,ledgers);
const residents = source.islands.flatMap(n=>Object.values(source.islandPop[n] || {})).reduce((n,x)=>n+x,0);
assert.equal(result.population,residents);
assert.equal(result.islands.length,source.islands.length);
for (const good of result.goods) {
  const expected = source.islands.reduce((n,island)=>n+(ledgers[island]?.find(r=>r.name===good.name)?.net ?? 0),0);
  assert.equal(good.net,expected);
}
const summary = [...document.querySelectorAll("summary")].find(s=>s.textContent.startsWith("Empire balance"));
assert(summary);
console.log(summary.textContent,result.goods.length,"goods");
await act(async()=>{
  summary.parentElement.open = true;
  summary.parentElement.dispatchEvent(new dom.window.Event("toggle"));
});
const other = result.goods[1].name;
await click("Compare empire good");
const option = [...document.querySelectorAll(".ddopt")].find(o=>o.textContent.trim().startsWith(other+" · "));
assert(option);
await act(async()=>option.dispatchEvent(new dom.window.MouseEvent("click",{bubbles:true})));
assert(label("Compare empire good").textContent.includes(other));
assert([...document.querySelectorAll("button")].some(b=>b.textContent==="Edit Taborime fertilities"));
console.log(result.islands.flatMap(i=>i.staffing.filter(w=>w.missing && i.members[0]===i.island)
  .map(w=>[i.members.join(", "),w.lbl,w.missing])));
assert.equal(JSON.stringify(api.data),before);
const originalPop = structuredClone(api.data.islandPop);
await click("+100",label("Expansion workforce bonus"));
assert.equal(api.data.workforceBonus,100);
assert(summary.textContent.includes("Workforce +100"));
await click("+200",label("Expansion workforce bonus"));
assert.equal(api.data.workforceBonus,200);
assert.equal(S.parseSaveExport(S.makeSaveExport("anno1800","Bonus",api.data)).data.workforceBonus,200);
assert.deepEqual(api.data.islandPop,originalPop);
assert.equal(empireBalance(api.data,settledLedgers(api.data,"anno1800")).population,residents);
await click("Off",label("Expansion workforce bonus"));
assert(!api.data.workforceBonus);
await click("+100",label("Expansion workforce bonus"));
const link = label("Record fertilities on Taborime");
assert(link);
await act(async()=>{link.closest("details").open = true;});
await click("Record fertilities on Taborime");
await render("islands");
const shortcut = label("Edit fertilities on Taborime");
assert(shortcut);
const card = shortcut.closest(".isleblk");
const panel = card.querySelector("details.fertblk");
assert(panel?.open);
assert(panel.compareDocumentPosition(card.querySelector(".ipop")) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
assert.deepEqual([...panel.querySelectorAll(".fertchip")].map(e=>e.textContent),
  ["Linseed","Hibiscus","Teff","Indigo","Spices","Lobster","Bees","Clay"]);
await act(async()=>{panel.open = false;});
await click("Edit fertilities on Taborime");
assert(panel.open);
const was = api.data.islandItems.Taborime?.fert?.includes("Teff") ?? false;
await click("Teff",panel);
assert.equal(api.data.islandItems.Taborime.fert.includes("Teff"),!was);
await act(async()=>r.unmount());
await act(async()=>{r=createRoot(document.getElementById("root"));});
await render();
assert.equal(api.data.workforceBonus,100);
assert.equal(api.data.islandItems.Taborime.fert.includes("Teff"),!was);
await act(async()=>r.unmount());
console.log("Verified Taborime navigation, seven Enbesa fertilities, Clay, edit and isolated reload");
