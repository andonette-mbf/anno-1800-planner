// Build 164: the 👥 Residents card on the Tasks page says when residents'
// goods are short or only just covered, counts houses, and carries the
// lifestyle switch. Rendered for real in jsdom, on the save that started it:
// Freddiesburg, 942 Farmers + 766 Workers, 3 Fisheries, 3 Schnapps Distilleries.
//   Fish     makes 6.0, eats 1708 × 0.0025    = 4.27   → +1.73 (40% spare)
//   Schnapps makes 6.0, eats 1708 × 0.0033333 = 5.6933 → +0.31 ( 5% spare)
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
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.localStorage = dom.window.localStorage;
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;

const ISLE = "Freddiesburg";
localStorage.setItem("anno_island_regions", JSON.stringify({ [ISLE]: "ow" }));
localStorage.setItem("anno_islands", JSON.stringify([ISLE]));
localStorage.setItem("anno_island_checks", JSON.stringify({
  [ISLE]: [{ t: "Fishery", n: 3, done: true }, { t: "Schnapps Distillery", n: 3, done: true }],
}));
localStorage.setItem("anno_island_pop", JSON.stringify({ [ISLE]: { farmers: 942, workers: 766 } }));

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "lib/store.js"));
const E = await import(path.join(out, "lib/engine.js"));
const TV = await import(path.join(out, "components/TrackerView.js"));
const TrackerView = TV.TrackerView ?? TV.default?.TrackerView;

const r = createRoot(document.getElementById("root"));
await act(async () => {
  r.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })));
});

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const text = (sel) => [...document.querySelectorAll(sel)].map((el) => el.textContent).join(" | ");
const click = (el) => act(async () => {
  el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
});
const nativeValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
const type = async (el, v) => {
  nativeValue.call(el, v);
  await act(async () => el.dispatchEvent(new dom.window.Event("input", { bubbles: true })));
};
const box = (label) => document.querySelector(`#taskpop input[aria-label="${label}"]`);


// --- thin: covered, but under a tenth to spare ----------------------------
check("Schnapps is flagged thin at 5% spare", /Schnapps \+0\.31 \(5% spare\)/.test(text(".taskpopthin")), text(".taskpopthin"));
check("Fish, at 40% spare, is not", !/Fish/.test(text(".taskpopthin")));
// 942 Farmers wear Work Clothes and nobody makes any.
check("what is actually short is named too", /Work Clothes/.test(text(".taskpopshort")), text(".taskpopshort"));

// The overview reads the same post-trade balances, and links back to the
// existing tools without discarding the save when the section changes.
let destination;
const show = section => act(async () => {
  r.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, {
      calcState: E.DEFAULT_STATE, section, go: view => { destination = view; },
    })));
});
await show("overview");
const supply = text(".supplyRow");
check("overview names the shortage on the right island",
  supply.includes(ISLE) && supply.includes("Work Clothes") && !/Fish|Schnapps/.test(supply), supply);
await click(document.querySelector(".supplySummary button"));
check("supply opens the island inventory", destination === "islands");
await show("tasks");
check("returning to tasks keeps the same shortage", /Work Clothes/.test(text(".taskpopshort")));

// --- build 179: no house counts yet → say demand may read low ----------------
// 942 Farmers need at least 95 houses of 10; 766 Workers at least 39 of 20.
check("with no house counts, the card says needs go by house", /per house, not per resident/.test(text(".taskpopnohouses")) && /Farmer houses \(at least 95\)/.test(text(".taskpopnohouses")) && /Worker houses \(at least 39\)/.test(text(".taskpopnohouses")), text(".taskpopnohouses"));

// --- build 177: the workforce line -----------------------------------------
// 3 Fisheries × 25 + 3 Schnapps Distilleries × 50 = 225 Farmers, 942 live here.
check("the card says who staffs the buildings", /Farmers 225 needed \/ 942 here/.test(text(".taskpopwork")), text(".taskpopwork"));
check("…and does not warn while there are enough", !/short/.test(text(".taskpopwork")));

// --- the lifestyle switch, where the residents are typed -------------------
const life = () => document.querySelector(`#taskpop [aria-label="Count lifestyle needs on ${ISLE}"]`);
check("populated islands start with unlocked lifestyle needs", life()?.getAttribute("aria-pressed") === "true");
check("Farmers count Flour once there are 150 Workers", /Flour/.test(text(".taskpopshort")), text(".taskpopshort"));
await click(life());
check("an explicit island opt-out leaves Flour out", !/Flour/.test(text(".taskpopshort")));
await click(life());
check("the island can opt back in", /Flour/.test(text(".taskpopshort")));
await click(life());

// --- houses: a residence eats for its full capacity ------------------------
// 100 Farmer houses (1,000) + 75 Worker houses (1,500) = 2,500 × 0.0025 = 6.25
// Fish against 6.0 made: short by 0.25, which is one more Fishery.
check("a houses box per tier that has residents", box(`Farmers houses on ${ISLE}`) && box(`Workers houses on ${ISLE}`));
// Build 197: plus ONE for the next tier up, so houses can be typed before any
// headcount — the app works the residents out from them.
check("…plus one for the next tier up, and none beyond", box(`Artisans houses on ${ISLE}`) && !box(`Engineers houses on ${ISLE}`));
// Build 185: hacienda quarters are a New World thing — Old World tiers get no box.
check("no hacienda box for Farmers or Workers", !box(`Farmers hacienda quarters on ${ISLE}`) && !box(`Workers hacienda quarters on ${ISLE}`));
const corrections = () => [...document.querySelectorAll("#taskpop button")].find(b=>b.textContent==="Correct totals");
await click(corrections());
await type(box(`Farmers houses on ${ISLE}`), "100");
await type(box(`Workers houses on ${ISLE}`), "75");
check("the card says who the houses eat for", /100 houses eat as 1000 Farmers\./.test(text(".taskpophouses")), text(".taskpophouses"));
check("Fish is now short by 0.25", /Fish -0\.25/.test(text(".taskpopshort")), text(".taskpopshort"));
const fishTask = () => [...document.querySelectorAll("#questList .checklistRow")].find(row =>
  row.querySelector(".taskText")?.textContent === "Build 1 Fishery" &&
  row.querySelector(".taskIsland")?.textContent.startsWith(ISLE));
check("…and the to-do list asks for one Fishery", fishTask()?.querySelector(".qbuilt")?.textContent === "1",
  text("#questList").slice(0, 300));
check("the count is saved with the island",
  JSON.stringify(JSON.parse(localStorage.getItem("anno_island_setups") || "{}")[ISLE]?.houses) ===
    JSON.stringify({ farmers: 100, workers: 75 }), localStorage.getItem("anno_island_setups"));
// Clearing the boxes goes back to the headcount — and withdraws the task.
await type(box(`Farmers houses on ${ISLE}`), "");
await type(box(`Workers houses on ${ISLE}`), "");
check("clearing the houses withdraws the Fishery task", !fishTask());
await click(corrections());

// Forty houses with a Market and Fish, without Work Clothes, hold 40 × 8.
await type(box(`Farmers houses on ${ISLE}`), "40");
check("houses automatically set the population without a Use button",
  box(`Farmers on ${ISLE}`).value === "320" && !document.querySelector(".taskpopuse"));
await type(box(`Farmers houses on ${ISLE}`), "");

const openForecast = async () => {
  const panel = [...document.querySelectorAll("#taskpop details")].find(d => d.querySelector("summary")?.textContent.includes("Look ahead"));
  await act(async () => {
    panel.open = true;
    panel.dispatchEvent(new dom.window.Event("toggle"));
  });
  const optional = [...panel.querySelectorAll("details")].find(d=>d.querySelector("summary")?.textContent.includes("Optional population"));
  check("objectives appear without population entry", panel.textContent.includes("What needs attention now") &&
    !panel.querySelector('input[aria-label^="Target "]'));
  await act(async () => {
    optional.open = true;
    optional.dispatchEvent(new dom.window.Event("toggle"));
  });
  return panel;
};
const panel = await openForecast();
const liveSnapshot = () => ["anno_island_pop","anno_island_checks","anno_quests"].map(k => localStorage.getItem(k)).join("|");
const original = liveSnapshot();
await type(box(`Target Investors on ${ISLE}`), "100000");
check("a large capital preview includes imports", panel.textContent.includes("Ship in Coffee"));
await click([...panel.querySelectorAll("button")].find(b => b.textContent === "Save capital targets"));
check("saving targets leaves live population, inventory and tasks untouched", original === liveSnapshot() &&
  JSON.stringify(JSON.parse(localStorage.getItem("anno_island_setups"))[ISLE].capitalGoal) === JSON.stringify({investors:100000}));
await click([...panel.querySelectorAll("button")].find(b => b.textContent === "Add steps to Tasks"));
check("the next unlock goes into Tasks with blockers, independent of the capital target",
  panel.textContent.includes("Added to Tasks") && JSON.parse(localStorage.getItem("anno_quests")).some(q =>
    q.note?.startsWith("Next unlock") && q.w && q.wb?.length && !q.t.includes("100000")));
const expandAdd = async () => {
  const panel = [...document.querySelectorAll("#taskpop details")].find(d => d.querySelector("summary")?.textContent.includes("Add houses"));
  await act(async () => {
    panel.open = true;
    panel.dispatchEvent(new dom.window.Event("toggle"));
  });
  return panel;
};
const housing = await expandAdd();
await type(box(`Farmers houses on ${ISLE}`), "40");
const prior = Number(box(`Farmers on ${ISLE}`).value);
await type(box(`New houses on ${ISLE}`), "10");
check("extra houses are a preview until added", Number(box(`Farmers on ${ISLE}`).value)===prior &&
  housing.textContent.includes("40 → 50 houses") && housing.textContent.includes("About +80 Farmers"), housing.textContent);
await click([...housing.querySelectorAll("button")].find(b=>b.textContent==="Add houses"));
check("one add updates both totals without another confirmation",
  box(`Farmers houses on ${ISLE}`).value==="50" && Number(box(`Farmers on ${ISLE}`).value)===prior+80 &&
  text("#taskpop").includes("Planned population"),housing.textContent);
await type(box(`Farmers on ${ISLE}`), String(prior+79));
check("manual correction replaces the estimate", !JSON.parse(localStorage.getItem("anno_island_setups"))[ISLE].estimatedPop?.farmers && box(`Farmers on ${ISLE}`).value===String(prior+79));
check("a low observed count prompts a supply check instead of a population edit",
  text(".taskpopest").includes("1 fewer Farmers") && !document.querySelector(".taskpopuse"));
await click(housing.querySelector('[aria-label="Residence tier on ' + ISLE + '"]'));
await click([...document.querySelectorAll(".ddpop .ddopt")].find(el => el.textContent.trim() === "Workers"));
const upgrade = () => [...housing.querySelectorAll("button")].find(b => b.textContent === "Upgrade houses");
await type(box(`New houses on ${ISLE}`), "51");
check("cannot upgrade more Farmers than are recorded", upgrade().disabled && housing.textContent.includes("Only 50"));
await type(box(`New houses on ${ISLE}`), "5");
await type(box(`Existing houses on ${ISLE}`), "40");
await type(box(`Average per house on ${ISLE}`), "20");
check("upgrade previews both counts without changing inventory", housing.textContent.includes("50 → 45 houses") &&
  housing.textContent.includes("40 → 45 houses") && box(`Farmers houses on ${ISLE}`).value === "50",housing.textContent);
await click(upgrade());
check("one upgrade moves five homes and updates both populations",
  box(`Farmers houses on ${ISLE}`).value === "45" && box(`Workers houses on ${ISLE}`).value === "45" &&
  Number(box(`Farmers on ${ISLE}`).value) === Math.round((prior+79)*0.9) && Number(box(`Workers on ${ISLE}`).value)===850);
await type(box(`New houses on ${ISLE}`), "3");
await click([...housing.querySelectorAll("button")].find(b => b.textContent === "Add houses"));
check("adding three new farmhouses after upgrades leaves the Worker total alone",
  box(`Farmers houses on ${ISLE}`).value === "48" && box(`Workers houses on ${ISLE}`).value === "45");
await act(async () => r.unmount());

// The old save-wide false was the default. A per-island empty list is an opt-out.
let api;
function DefaultsProbe() { api=S.useCompanion(); return null; }
const probe = createRoot(document.getElementById("root"));
await act(async()=>probe.render(React.createElement(S.AppProviders,null,React.createElement(DefaultsProbe))));
check("an island opt-out survives reload",api.data.popCfg.supply[ISLE].lifestyle.length===0);
await act(async()=>api.addIsland("New Harbour",[],"ow"));
check("an uninhabited hub has no lifestyle policy",!api.data.popCfg.supply["New Harbour"]);
await act(async()=>api.setIslandPop("New Harbour","farmers",100));
check("first residents opt into unlocked needs without overriding another island",
  api.data.popCfg.supply["New Harbour"]?.lifestyle==="all" && api.data.popCfg.supply[ISLE].lifestyle.length===0);
await act(async()=>probe.unmount());

localStorage.clear();
// The ordinary Worker total box is a second way to upgrade, even when a
// milestone already put 10 Workers in the resident count.
localStorage.setItem("anno_islands", JSON.stringify(["Andonville"]));
localStorage.setItem("anno_island_regions", JSON.stringify({Andonville:"ow"}));
localStorage.setItem("anno_island_pop", JSON.stringify({Andonville:{farmers:460,workers:10}}));
localStorage.setItem("anno_island_setups", JSON.stringify({Andonville:{houses:{farmers:46}}}));
const direct = createRoot(document.getElementById("root"));
await act(async () => direct.render(React.createElement(S.AppProviders, null,
  React.createElement(TrackerView, { calcState:E.DEFAULT_STATE,section:"tasks" }))));
const farmers = () => box("Farmers houses on Andonville");
const workers = () => box("Workers houses on Andonville");
const finish = async el => act(async () => el.dispatchEvent(new dom.window.FocusEvent("focusout",{bubbles:true})));
await type(workers(),"1");
await type(workers(),"10");
check("multi-digit upgrade waits for commit",farmers().value==="46");
await finish(workers());
check("directly entering 10 Worker houses converts 46 Farmers to 36",farmers().value==="36" && workers().value==="10" &&
  box("Farmers on Andonville").value==="360");
check("ten Worker houses start at 100 without re-adding the earlier milestone", box("Workers on Andonville").value==="100");
// Bring in the pre-existing shortage from the seeded 10-worker save.
const catchup = document.querySelector(".catchup");
if (catchup) await click(catchup);
const slaughter = document.querySelector('[aria-label="Record 1 × Slaughterhouse built on Andonville"]');
check("the slaughterhouse is a checkable supply task", !!slaughter);
check("brick costs stay in details", !slaughter.closest(".questrow").textContent.includes("5 Bricks"));
await click(slaughter.closest(".questrow").querySelector(".qmore"));
const brickPlan = [...document.querySelectorAll("button")].find(b => b.textContent === "Plan Brick Factory");
check("a fresh Worker settlement can plan bricks from the Slaughterhouse",
  !!brickPlan && slaughter?.closest(".questrow").textContent.includes("5 Bricks"));
if (brickPlan) await click(brickPlan);
const builds = [...document.querySelectorAll(".recordTask")].map(b => b.getAttribute("aria-label"));
const position = name => builds.findIndex(label => label.includes(name));
check("clay and brick production precede the Slaughterhouse",
  position("Clay Pit") >= 0 && position("Clay Pit") < position("Brick Factory") &&
  position("Brick Factory") < position("Slaughterhouse"), builds.join(" / "));
if (slaughter) await click(slaughter);
check("ticking Slaughterhouse sets 130 Workers and keeps outstanding needs visible",
  box("Workers on Andonville").value==="130" && !document.querySelector(".taskpopuse") &&
  JSON.parse(localStorage.getItem("anno_island_pop")).Andonville.workers===130 &&
  JSON.parse(localStorage.getItem("anno_quests")).some(q => !q.done && q.t.endsWith("Pig Farm")));
await type(workers(),"");
await type(workers(),"13");
await finish(workers());
check("changing 10 to 13 deducts only three",farmers().value==="33" && workers().value==="13");
check("13 houses with sausages reach 169 Workers and unlock the bread chain",
  box("Workers on Andonville").value==="169" && !!document.querySelector('[aria-label="Record 1 × Bakery built on Andonville"]'));
await click(document.querySelector('[aria-label="Record 1 × Bakery built on Andonville"]'));
check("the Bakery raises 13 houses to 208 Workers without counting locked Soap",
  box("Workers on Andonville").value==="208" && !text(".taskpopest").includes("Soap"));
await type(workers(),"50");
await finish(workers());
check("insufficient homes leaves both totals unchanged",farmers().value==="33" && workers().value==="13");
await click(corrections());
await type(workers(),"14");
await finish(workers());
check("correcting historical totals never upgrades houses",farmers().value==="33" && workers().value==="14");
await act(async () => direct.unmount());
localStorage.clear();
localStorage.setItem("anno_game", "anno117");
localStorage.setItem("anno117_islands", JSON.stringify(["Roma"]));
localStorage.setItem("anno117_island_regions", JSON.stringify({Roma:"la"}));
const romanRoot = createRoot(document.getElementById("root"));
await act(async () => {
  romanRoot.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: {...E.DEFAULT_STATE,game:"anno117"}, section: "tasks" })));
});
const romanPanel = await openForecast();
await type(box("Target Patricians on Roma"), "100000");
check("Latium displays the Rome forecast with the selected supply band",
  romanPanel.textContent.includes("refined") && romanPanel.textContent.includes("100000"));
await click([...romanPanel.querySelectorAll("button")].find(b => b.textContent === "Add steps to Tasks"));
check("117 queues actual builds without a confirmation task",
  !JSON.parse(localStorage.getItem("anno117_quests")).some(q => q.t.includes("confirm ")) &&
  JSON.parse(localStorage.getItem("anno117_quests")).some(q => q.t.includes("build ")));
const romanAdd = await expandAdd();
await type(box("New houses on Roma"), "10");
await type(box("Average per house on Roma"), "3.5");
await click([...romanAdd.querySelectorAll("button")].find(b=>b.textContent==="Add houses"));
check("Rome can use a known average when supply is unrecorded",box("Liberti on Roma").value==="35");
await act(async () => romanRoot.unmount());

const { houseAddition, workerHousingPlan } = await import(path.join(out, "lib/houseAddition.js"));
const testTown = {islands:["Port"],islandRegions:{Port:"ow"},islandPop:{Port:{farmers:560}},
  islandSetups:{Port:{houses:{farmers:70}}},islandChecks:{Port:[{t:"Fishery",done:true}]}};
// A partial Fish supply still plans for Market 5 + Fish 3.
{
  // 60 houses at 11 Farmers, 31 at 16 Workers. A mill, 2 Fisheries,
  // 2 Knitters and 43 Sawmills use 590 Farmers. Workers inherit 10,
  // then get 3 each from Sausages and Bread.
  const town = { ...testTown, ships:[], islandLinks:[], islandTrade:{}, popCfg:{cons:100,lifestyle:true},
    islandPop:{Port:{farmers:660,workers:496}}, islandSetups:{Port:{houses:{farmers:60,workers:31}}},
    islandChecks:{Port:[["Flour Mill",1],["Fishery",2],["Framework Knitters",2],["Sawmill",43],
      ["Slaughterhouse",1],["Bakery",1]].map(([t,n])=>({t,n,done:true}))} };
  const before = JSON.stringify(town);
  const small = workerHousingPlan(town,"Port",74);
  check("74 Workers take 5 upgrades, leaving 605 Farmers for 590 jobs", small?.upgrades===5 &&
    small.gain===80 && small.lost===55 && small.left===605 && small.farmerJobs===590 && !small.missing && !small.replacements, JSON.stringify(small));
  const big = workerHousingPlan(town,"Port",174);
  check("11 upgrades leave 51 Farmers short, so build 5 houses at 11 each",
    big?.upgrades===11 && big.missing===51 && big.replacements===5, JSON.stringify(big));
  const pier={t:"Commuter pier",done:true};
  const network={...town,islands:["Port","Coast"],islandRegions:{Port:"ow",Coast:"ow"},
    islandChecks:{Port:[...town.islandChecks.Port,pier],Coast:[pier]},islandPop:{...town.islandPop,Coast:{farmers:60}}};
  check("commuting Farmers cover the gap", workerHousingPlan(network,"Port",174)?.missing===0);
  check("housing previews never change the save", before===JSON.stringify(town));
  const few = workerHousingPlan({...town,islandPop:{Port:{farmers:22,workers:496}},
    islandSetups:{Port:{houses:{farmers:2,workers:31}}}},"Port",74);
  check("insufficient houses distinguish new upgrade stock from replacement Farmers", few?.before===3 && few.left===0 && few.missing===590, JSON.stringify(few));
}
{
  const setup = {houses:{jornaleros:19,obreros:17},estimatedPop:{obreros:225}};
  const island = {...testTown,islandRegions:{Port:"nw"},workforceBonus:100,
    islandPop:{Port:{jornaleros:190,obreros:225}},islandSetups:{Port:setup},
    islandChecks:{Port:[{t:"Tortilla Maker",done:true}]}};
  const next = houseAddition(island,"anno1800","Port","obreros",1);
  check("18 estimated Obrero homes at 14 reach 252 without counting bonus labour",
    next?.residents===252 && next.increase===27 && next.perHouse===14, JSON.stringify(next));
  const measured = {...island,islandSetups:{Port:{houses:setup.houses}}};
  check("measured Obreros retain their existing headcount on upgrade",
    houseAddition(measured,"anno1800","Port","obreros",1)?.residents===239);
}
const extra = houseAddition(testTown,"anno1800","Port","farmers",30);
check("partial supply keeps planned occupancy, preserving earlier residents", extra.perHouse===8 && extra.residents===800 && extra.total===100);
{
  const missing = {...testTown,islandSetups:{}};
  const first = houseAddition(missing,"anno1800","Port","farmers",10);
  check("unrecorded houses never come from headcount", first?.total===10 && first.previous===0 && !first.inferred);
  check("unrecorded houses cannot be converted into upgrades", !houseAddition(missing,"anno1800","Port","workers",1));
  const manola = {...testTown,islandRegions:{Port:"nw"},islandPop:{Port:{jornaleros:756,obreros:1}},
    islandSetups:{Port:{houses:{jornaleros:63}}}};
  const up = houseAddition(manola,"anno1800","Port","obreros",9);
  check("one milestone resident cannot add a house to nine upgrades",
    up?.total===9 && up.state.islandSetups.Port.houses.jornaleros===54 && up.residents>1);
}
for (const [region, line] of Object.entries({ow:["farmers","workers","artisans","engineers","investors"],
  ct:["farmers","workers","artisans","engineers","investors"],nw:["jornaleros","obreros","artista"],
  en:["shepherds","elders"],ar:["explorers","technicians"]})) {
  for (let i=1; i<line.length; i++) {
    const from=line[i-1], to=line[i];
    const town={...testTown,islandRegions:{Port:region},islandPop:{Port:{[from]:30}},
      islandSetups:{Port:{houses:{[from]:3}}}};
    const step=houseAddition(town,"anno1800","Port",to,2,undefined,12);
    check(region+" upgrades "+from+" to "+to+" without mutating the preview source",
      step?.state.islandSetups.Port.houses[from]===1 && step.state.islandPop.Port[from]===10 &&
      step.total===2 && step.residents===24 && town.islandSetups.Port.houses[from]===3);
  }
}
const hacienda={...testTown,islandRegions:{Port:"nw"},islandPop:{Port:{jornaleros:60}},
  islandSetups:{Port:{houses:{jornaleros:2},quarters:{jornaleros:2}}}};
const converted=houseAddition(hacienda,"anno1800","Port","obreros",2,undefined,12);
check("converting all ordinary homes preserves the two Hacienda quarters and their 40 residents",
  converted.state.islandSetups.Port.quarters.jornaleros===2 && !converted.state.islandSetups.Port.houses.jornaleros &&
  converted.state.islandPop.Port.jornaleros===40);
check("upgrades cannot draw from Hacienda quarters", !houseAddition(hacienda,"anno1800","Port","obreros",3) &&
  !houseAddition(converted.state,"anno1800","Port","obreros",1));
const { mergeIslands } = await import(path.join(out, "lib/a7sMerge.js"));
const corrected = mergeIslands({...testTown,islandItems:{},islandSetups:{Port:{houses:{farmers:100},estimatedPop:{farmers:782}}}},
  [{target:"Port",source:{name:"Port",region:"ow",pop:{farmers:761},counts:{},silos:{}}}],new Set());
check("a save replaces the estimate while keeping recorded houses",corrected.islandPop.Port.farmers===761 &&
  !corrected.islandSetups.Port.estimatedPop && corrected.islandSetups.Port.houses.farmers===100);
const latium = {...testTown,islandRegions:{Port:"la"},islandPop:{},islandSetups:{},islandChecks:{Port:[{t:"Market",done:true},{t:"Tavern",done:true}]}};
check("117 counts recorded services within the active band", houseAddition(latium,"anno117","Port","liberti",10).increase===20);
check("partial houses are rejected", !houseAddition(testTown,"anno1800","Port","farmers",2.5));

const { lookAhead, nextForecast } = await import(path.join(out, "lib/lookAhead.js"));
const { parseSetups } = await import(path.join(out, "lib/islandSetup.js"));
const scenario = { islands:["Cape","Coffee"], islandRegions:{Cape:"ct",Coffee:"nw"}, islandSetups:{}, islandChecks:{},
  islandPop:{}, islandLinks:[{good:"Coffee",from:"Coffee",to:"Cape",make:true}], popCfg:{band:0,cons:100,lifestyle:false} };
const { objectives, currentWork, supplyCoverage } = await import(path.join(out, "lib/objectives.js"));
const snapshot = JSON.stringify(scenario);
const coverage = supplyCoverage({...scenario,islandChecks:{Cape:[{t:"Fishery",done:true}]},islandTrade:{Cape:["Soap"]}},"anno1800");
check("production and purchases count once across the empire", !coverage.missing.some(([name]) => ["Fish","Soap"].includes(name)) &&
  coverage.missing.some(([name,sources]) => name==="Coffee" && sources.has("New World · Coffee Roaster")));
const production = objectives(scenario,"anno1800","Cape");
check("first goal names Fish, and Soap and Steelworks share one worker gate",
  production[0].title.startsWith("Unlock Fish") && production.some(o=>o.title.includes("Steelworks") && o.title.includes("Soap") && o.targets.workers === 300));
check("a reached service can be caught up after an import", currentWork({...scenario,islandPop:{Cape:{farmers:150}}},"anno1800","Cape").services.includes("Pub"));
const capital = lookAhead(scenario,"anno1800","Cape",{investors:100000});
check("100k investors need 2000 standard houses and 188.24 coffee/min from the supplier",
  capital.housing[0].count===2000 && capital.shipments.some(s => s.from==="Coffee" && Math.abs(s.extra-188.24)<1e-6) &&
  capital.changes.find(c=>c.name==="Coffee").additions.some(a=>a.building==="Coffee Roaster" && a.extra===95));
check("supplier workforce is forecast", capital.labour.some(w=>w.members.includes("Coffee") && w.tier==="obreros" && w.jobs===14250));
check("forecast is pure", JSON.stringify(scenario)===snapshot);
const first = lookAhead(scenario,"anno1800","Cape",{farmers:50});
check("first 50 Farmers rely on Market before Fish unlocks", first.housing[0].count===10 && first.demand[0].good==="Fish");
const capped = {...scenario,islandSetups:{Cape:{purpose:{through:"artisans/canned_food"}}}};
check("later tiers and later Artisan needs respect the stop", !lookAhead(capped,"anno1800","Cape",{artisans:250,investors:5000}));
check("paused island gets no automatic preview", !nextForecast({...scenario,islandSetups:{Cape:{sleep:true}}},"anno1800","Cape"));
const rome = {...scenario,islandRegions:{Cape:"la",Coffee:"al"},islandLinks:[],islandPop:{Cape:{patricians:1000},Coffee:{nobles:300}}};
check("Rome respects regional producers", supplyCoverage(rome,"anno117").missing.some(([name,sources]) =>
  name==="Flour" && sources.has("Latium · Grain Mill") && sources.has("Albion · Donkey Mill")));
const startRome = objectives({...rome,islandPop:{}},"anno117","Cape")[0];
check("Rome starts with one supplied house, including goods with no influx", startRome.targets.liberti === 5 && startRome.names.includes("Tunics"));
check("settled Rome previews next supply band without a population goal", objectives(rome,"anno117","Cape")[0].id === "band-1");
check("a capped island stops after cans", !objectives(capped,"anno1800","Cape").some(o=>o.targets.engineers || o.targets.artisans>1));
const high = lookAhead(rome,"anno117","Cape",{patricians:100000},100,3);
const low = lookAhead(rome,"anno117","Cape",{patricians:100000},100,0);
check("117 base luxury yields 35 per house in Latium and adds goods only in the capital",
  high.housing[0].count===2858 && high.demand.length>low.demand.length && high.changes.every(c=>c.name==="Cape") && !high.labour.length);
const stage = lookAhead(rome,"anno117","Coffee",{nobles:10300},25,3);
check("Albion stage is 25% of remaining growth", stage.housing[0].target===2800 && stage.housing[0].per===21);
check("invalid targets are discarded", JSON.stringify(parseSetups({x:{capitalGoal:{patricians:100000,a:-1,b:1.5},capitalBand:3}}).x) ===
  JSON.stringify({capitalGoal:{patricians:100000},capitalBand:3}));

// Build 177 — workforce. Rows are the wiki's building infoboxes
// (src/lib/workforce-1800.json): Fishery 25, Sheep Farm 10, Framework Knitters
// 50, Potato Farm 20, Schnapps Distillery 50, Pig Farm 30 Farmers;
// Slaughterhouse 50, Brick Factory 25, Clay Pit 50 Workers.
{
  const W = await import(path.join(out, "lib/workforce.js"));
  const isle = ["Fishery", "Sheep Farm", "Framework Knitters", "Potato Farm", "Schnapps Distillery", "Pig Farm", "Slaughterhouse", "Clay Pit"]
    .map(t => ({ t, done: true }));
  isle.push({ t: "Brick Factory", n: 2, done: true }, { t: "Bakery", done: false }, { t: "Sawmill", done: true, off: true });
  const got = W.islandWorkforce(isle, { farmers: 230, workers: 100 }, "ow", "anno1800");
  // Farmers 25+10+50+20+50+30 = 185; Workers 50 + 50 + 2×25 = 150. The
  // unbuilt Bakery and the switched-off Sawmill employ nobody.
  check("workforce needed beside living here", got.map(w => `${w.tier} ${w.need}/${w.have}`).join() === "farmers 185/230,workers 150/100", JSON.stringify(got));
  check("New World Brick Factory: 50 Obreros", !(W.buildingWorkforce("Brick Factory", "nw", "anno1800")?.n !== 50));
  check("Cape Trelawney uses the Old World row", !(W.buildingWorkforce("Brick Factory", "ct", "anno1800")?.tier !== "workers"));
  check("no row, no figure", !(W.buildingWorkforce("Marketplace", "ow", "anno1800") !== null));
  check("1800 only", !(W.buildingWorkforce("Fishery", "ow", "anno117") !== null));
}

let bad = 0;
for (const x of results) {
  console.log(`${x.ok ? "ok  " : "FAIL"} - ${x.name}${x.ok || !x.detail ? "" : "  << " + x.detail}`);
  if (!x.ok) bad++;
}
if (bad) { console.error(`\n${bad} check(s) failed`); process.exit(1); }
console.log("\nRESIDENTS CARD VERIFIED");
