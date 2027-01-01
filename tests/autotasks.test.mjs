// Build 144: the to-do list writes itself from the island ledgers.
//
// Two layers. planBuildTasks is pure — every case below is a hand-written
// before/after pair of shortfalls, so the expectation is the comment. Then the
// real store is driven in jsdom the way a player would (add an island, type
// its residents, record a building) and the tasks are read back, checked
// against the ledger's own advice so the two can never disagree.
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

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });

{
  const name = "Crown Falls";
  const d = {
    islands:[name,"Capital"], islandRegions:{[name]:"ct",Capital:"ow"},
    islandPop:{[name]:{farmers:1000,workers:2400},Capital:{artisans:200}},
    islandSetups:{[name]:{purpose:{output:{good:"Windows",tpm:2}}}},
    islandChecks:{[name]:[{t:"Cattle Farm",done:true}]}, popCfg:{lifestyle:true},
    ships:[], islandLinks:[], islandTrade:{}, quests:[],
  };
  const {productionPlan} = await import(path.join(out,"lib/productionPlan.js"));
  const steps = A.taskBuildSteps(d,"anno1800")[name];
  const farm = steps["Cattle Farm"];
  // 2400 Workers eat 1.5 t/min. The existing 0.5 farm gains 0.5
  // from a silo. The balance needs one more plain farm.
  check("future Artisan jobs stay in the export forecast", productionPlan({...d,projectWorkforce:true},"anno1800",name).steps.some(s=>s.good==="Canned Food") &&
    !steps.Cannery && !steps["Artisanal Kitchen"] && farm?.root==="Beef" && farm.count===1 &&
    !farm.newSilos && steps["Silo on Cattle Farm"]?.count===1, farm);
  const quests = ["2× Cattle Farm","1× Cannery"].map(b=>({t:name+": build "+b,note:A.BUILD_TASK_NOTE,done:false}));
  const stale=A.staleBuildTasks({...d,quests},"anno1800");
  check("repair existing cattle count and withdraw the projected cannery",stale.retext[0]?.to===name+": build 1× Cattle Farm" && stale.drop.includes(quests[1]));
  check("local Artisans activate the canned food chain",!!A.taskBuildSteps({...d,islandPop:{...d.islandPop,[name]:{...d.islandPop[name],artisans:100}}},"anno1800")[name].Cannery);
}

{
  const old = {t:"Tallulaville: build 1× Red Pepper Farm",note:A.BUILD_TASK_NOTE,done:false};
  const town = ash => ({
    islands:["Tallulaville"], islandRegions:{Tallulaville:"ow"}, islandPop:{Tallulaville:{farmers:100}},
    islandItems:{Tallulaville:{tu:ash ? ["Red Pepper Seeds","Wood Ash"] : ["Red Pepper Seeds"]}},
    islandChecks:{Tallulaville:[
      {t:"Red Pepper Farm",n:2,done:true,productivity:{specialist:"Red Pepper Seeds",percent:85,covered:2}},
      {t:"Artisanal Kitchen",n:2,done:true}
    ]}, quests:[old],ships:[],islandLinks:[],islandTrade:{}
  });
  const row = A.settledLedgers(town(true),"anno1800",true).Tallulaville.find(r=>r.name==="Red Peppers");
  check("Wood Ash supplies both kitchens at full staffing",Math.abs(row.produced-1.15)<1e-9 && row.used===1);
  check("withdraw obsolete pepper task only while covered",
    A.staleBuildTasks(town(true),"anno1800").drop.includes(old) &&
    A.buildNeeds(town(false),"anno1800",true).Tallulaville["Red Pepper Farm"]===1);
}

// One Artisan residence can tip an exactly balanced wool supply over
// capacity. Only defer the optional part, never the running knitters.
{
  const town = (houses, wool = 2, lifestyle = "all") => ({
    islands:["Port"], islandRegions:{Port:"ow"}, islandPop:{Port:{workers:750,farmers:250,artisans:20}},
    islandSetups:{Port:{houses:{artisans:houses}}}, ships:[], islandLinks:[], islandTrade:{},
    islandChecks:{Port:[{t:"Framework Knitters",n:2,done:true},{t:"Sheep Farm",n:wool,done:true}]},
    popCfg:{supply:{Port:{basic:true,wants:"all",lifestyle}}}, quests:[]
  });
  const woolPlan = d => Object.values(A.taskBuildSteps(d,"anno1800").Port || {}).find(s=>s.good==="Wool");
  const one = town(1);
  const live = A.settledLedgers(one,"anno1800",true).Port.find(r=>r.name==="Wool");
  check("one house keeps optional Wool in the ledger without a build task",
    Math.abs(live.res - 0.06)<1e-8 && !woolPlan(one) && !woolPlan(town(1,2,"local")));
  check("one house still needs the knitters' wool",!!woolPlan(town(1,1)));
  check("specific Wool selection and a second house both allow a task",
    !!woolPlan(town(1,2,["Wool"])) && !!woolPlan(town(2)));
  const old = {t:"Port: build 1× Silo on Sheep Farm",note:A.BUILD_TASK_NOTE,done:false};
  const penny = {...town(1,2,"local"),islandPop:{Port:{farmers:684,workers:1020,artisans:1}},
    islandSetups:{Port:{houses:{farmers:57,workers:51}}},
    islandChecks:{Port:[{t:"Sheep Farm",n:2,s:2,done:true},{t:"Framework Knitters",n:3,done:true}]},
    quests:[{...old,t:"Port: build 1× Sheep Farm"}]};
  check("Pennytown milestone without recorded Artisan houses withdraws the spare Sheep Farm",
    !woolPlan(penny) && A.staleBuildTasks(penny,"anno1800").drop.includes(penny.quests[0]));
  const { supplyPriorities } = await import(path.join(out,"lib/taskPriority.js"));
  const woolRank = produced => supplyPriorities({}, {Port:[
    {name:"Wool",produced:8,used:8.002,net:-0.002,res:0.002,cat:2},
    {name:"Work Clothes",produced,used:4.89,net:produced-4.89,res:4.89,cat:0,inputs:["Wool"]}
  ]})("Port","Wool");
  check("Wool inherits Work Clothes priority only if the knitters cannot cover demand",
    woolRank(6).rank===2 && woolRank(4.89).rank===0);
  const stale = A.staleBuildTasks({...one,quests:[old,{...old,note:"Personal"}]},"anno1800");
  check("withdraws only the old automatic silo suggestion",stale.drop.length===1 && stale.drop[0]===old && !stale.done.length);
}

// A mill uses 2 Grain/min and a framework knitter 2 Wool/min.
// Recorded cargo can only take what remains after the proposed buildings.
{
  const P = await import(path.join(out,"lib/productionPlan.js"));
  const game="anno1800";
  const building=(t,n=1)=>({t,n,done:true});
  const row=(d,n,good)=>P.constructionRows(d,game,n,A.settledLedgers(d,game,true)[n]).find(r=>r.name===good);
  const old={t:"Home: build 2× Grain Farm",done:false,note:A.BUILD_TASK_NOTE};
  for (const hub of [false,true]) {
    const d={islands:["Home","Port"],islandRegions:{Home:"ow",Port:"ow"},
      islandChecks:{Home:[building("Grain Farm",3),building("Bakery"),building("Sheep Farm",2)]},
      islandPop:{Home:{farmers:200}},islandSetups:hub?{Port:{distribution:{enabled:true,extras:[]}}}:{},
      ships:[{from:"Home",to:"Port",cargo:["Grain","Wool"]}],islandLinks:[],islandTrade:{},popCfg:{},quests:[old]};
    const steps=A.taskBuildSteps(d,game).Home;
    check("an outgoing route leaves grain for a proposed mill, hub="+hub,
      steps["Flour Mill"]?.count===1 && !steps["Grain Farm"] && row(d,"Home","Grain").exp[0].tpm===1 &&
      row(d,"Port","Grain").produced===1 && A.staleBuildTasks(d,game).drop.includes(old),steps);
    check("planned knitters reserve wool too, hub="+hub,
      row(d,"Port","Wool").produced===2 && !steps["Sheep Farm"],steps);
    check("forecast leaves current exports untouched, hub="+hub,
      A.settledLedgers(d,game,true).Home.find(r=>r.name==="Grain").exp[0].tpm===3);
    const built={...d,islandChecks:{Home:[...d.islandChecks.Home,building("Flour Mill")]}};
    check("recording the mill takes its grain exactly once, hub="+hub,
      row(built,"Port","Grain").produced===1 && !A.taskBuildSteps(built,game).Home["Grain Farm"]);
    const short={...d,islandChecks:{Home:[building("Grain Farm"),building("Bakery")]}};
    check("only the real local deficit needs another farm, hub="+hub,
      A.taskBuildSteps(short,game).Home["Grain Farm"]?.count===1 && !row(short,"Port","Grain")?.produced);
  }
}

// Each furnace makes 2 Steel/min. Each sewing machine factory uses 2.
// Use full-staffing construction rates, independently of live deliveries.
{
  const home = {farmers:10};
  const factory = n => [{t:"Sewing Machine Factory",done:true,n}];
  const setup = {enabled:true,extras:[]};
  const localPlan = {
    islands:["Mill","Hub","Town","Cape"], islandRegions:{Mill:"ow",Hub:"ct",Town:"ow",Cape:"ct"},
    islandSetups:{Hub:{distribution:setup}}, islandPop:{Town:home,Cape:home}, ships:[], islandTrade:{},
    islandChecks:{Mill:[{t:"Furnace",done:true,n:4}],Town:factory(5)}, quests:[], islandLinks:[], popCfg:{}
  };
  const steps = data => A.taskBuildSteps(data,"anno1800");
  const localSteps=steps(localPlan);
  check("a hub and a remote furnace do not override local steel production",
    localSteps.Town.Furnace?.count===5 && !localSteps.Mill.Furnace && !localSteps.Town["Ship in Steel"]);
  const d={...localPlan,islandSetups:{...localPlan.islandSetups,Town:{importOnly:["Steel"]},Cape:{importOnly:["Steel"]}},
    islandLinks:[{good:"Steel",from:"Mill",to:"Hub"}]};
  check("an import preference alone cannot expand an unrelated producer",
    !steps({...d,islandLinks:[]}).Mill.Furnace);
  const partial = steps(d);
  check("8 spare against 10 expands the existing mill by one furnace",
    !partial.Town.Furnace && partial.Town["Ship in Steel"]?.tpm===10 &&
    partial.Mill.Furnace?.count===1 && partial.Mill["Iron Mine"]?.count===3,partial);
  const full = {...d,islandChecks:{...d.islandChecks,Town:factory(3)}};
  const alternate = {...full,islandLinks:[],islandSetups:{...d.islandSetups,Hub:{distribution:{...setup,hubs:{"ow/industry":"Cape"}}}}};
  const viaCape = steps(alternate).Town;
  check("steel can use a different industrial hub", !viaCape.Furnace && viaCape["Ship in Steel"]?.tpm===6);
  const covered = steps(full).Town;
  check("no furnace or furnace inputs when the pool covers the whole gap",
    !covered.Furnace && !covered["Iron Mine"] && !covered["Charcoal Kiln"] && covered["Ship in Steel"]?.tpm===6);
  check("no imaginary shipments in live ledger",A.settledLedgers(full,"anno1800",true).Town.find(r=>r.name==="Steel").net===-6);
  for (const extra of [{Hub:{distribution:{...setup,enabled:false}}},{Mill:{keepLocal:["Steel"]}},
    {Town:{noPool:["Steel"]}},{Mill:{stocks:{Steel:{policy:"local"}}}},
    {Mill:{stocks:{Steel:{reserve:5,stock:3,sales:"none"}}}}]) {
    const local = steps({...full,islandLinks:[],islandSetups:{...localPlan.islandSetups,...extra}}).Town;
    check("disabled mode or excluded steel stays local "+JSON.stringify(extra),local.Furnace?.count===3 && !local["Ship in Steel"]);
  }
  const shared = steps({...full,islandChecks:{...full.islandChecks,Cape:factory(3)}});
  check("two islands spend the eight tonnes once and expand by four",
    [shared.Town,shared.Cape].every(r=>r["Ship in Steel"]?.tpm===6 && !r.Furnace) &&
    shared.Mill.Furnace?.count===2);
  const P = await import(path.join(out,"lib/productionPlan.js"));
  const {deliveryLegs} = await import(path.join(out,"lib/productionOrders.js"));
  const linkedDemand = {...localPlan,islandLinks:[{good:"Steel",from:"Mill",to:"Hub"},{good:"Steel",from:"Hub",to:"Town"}]};
  const orders = P.productionOrders(linkedDemand,"anno1800");
  check("a loaded feeder and onward run only ask for the missing two",
    deliveryLegs(orders.deliveries).filter(l=>l.good==="Steel").map(l=>l.tpm).join(",")==="2,2" &&
    steps(linkedDemand).Mill.Furnace?.count===1);
  const capped = {...linkedDemand,islandLinks:linkedDemand.islandLinks.map(l=>({...l,tpm:8}))};
  check("a route at its limit cannot fund a remote expansion",
    !steps(capped).Mill.Furnace && steps(capped).Town.Furnace?.count===1);
  const upstream = {...d, islandSetups:{...d.islandSetups,Mill:{importOnly:["Iron"]}},
    islandLinks:[...d.islandLinks,{good:"Iron",from:"Mine",to:"Hub"}], islands:[...d.islands,"Mine"],islandRegions:{...d.islandRegions,Mine:"ow"},
    islandChecks:{...d.islandChecks,Mine:[{t:"Iron Mine",done:true}]}};
  const more = steps(upstream);
  check("unpopulated producers expand inputs across islands",
    more.Mine["Iron Mine"]?.count===2 && more.Mill["Ship in Iron"]?.tpm===10 && !more.Mill["Iron Mine"]);
  const expanded = {...upstream,islandChecks:{...upstream.islandChecks,Mill:[{t:"Furnace",done:true,n:5}]}};
  check("recording the extra furnace retires the build but keeps delivery and inputs",
    !steps(expanded).Mill.Furnace && steps(expanded).Town["Ship in Steel"]?.tpm===10 &&
    steps(expanded).Mine["Iron Mine"]?.count===2);
  const small = {...d,islandChecks:{...d.islandChecks,Town:factory(2),Cape:factory(2),
    Mill:[{t:"Furnace",done:true,n:4,productivity:{percent:90,covered:4}}]}};
  check("round only the combined deficit",steps(small).Mill.Furnace?.count===1);
  const off = {...localPlan,islandChecks:{...d.islandChecks,Mill:[{t:"Furnace",done:true,off:true}]}};
  check("a paused furnace is not an established supplier",steps(off).Town.Furnace?.count===5);
  const bought = {...d,islandTrade:{Town:["Steel"]}};
  check("external supply generates no expansion",!steps(bought).Mill.Furnace);
  const change = A.buildTaskPlan(full,d,"anno1800");
  check("a larger town creates the mill task",change?.add.some(q=>q.t==="Mill: build 1× Furnace"));
  const start = {...localPlan,islandChecks:{Town:factory(2),Cape:factory(1)}};
  const combined = steps(start);
  check("two islands without a supplier each start their own production",
    combined.Town.Furnace?.count===2 && combined.Cape.Furnace?.count===1 && !combined.Cape["Ship in Steel"]);
  const oreLimit = {...upstream,islandItems:{ Mine:{deposits:["Iron:1"]} }};
  check("an exhausted mine can send its output but cannot expand",
    !steps(oreLimit).Mine?.["Iron Mine"] && P.productionOrders(oreLimit,"anno1800").deliveries.find(o=>o.good==="Iron" && o.to==="Mill")?.tpm===4);
  const noDemand = {...d,islandChecks:{Mill:d.islandChecks.Mill}};
  check("no customers means no planned movement of surplus Steel",
    !P.productionOrders(noDemand,"anno1800").deliveries.some(o=>o.good==="Steel"));
  const cans = { ...d,islands:["Mill","Hub","Town"],islandRegions:{Mill:"ow",Hub:"ow",Town:"en"},
    islandChecks:{Mill:[{t:"Cannery",done:true}]},islandPop:{Town:{shepherds:1200},Mill:{artisans:700}},
    islandLinks:[{from:"Mill",to:"Hub",good:"Canned Food"}],popCfg:{lifestyle:true} };
  // 79 Shepherds need 0.079 t/min. A saved site and the +100 labour
  // bonus must not start a Cannery chain on a Workers-only island.
  const remote = {...cans, workforceBonus:100, islandLinks:[],
    islandRegions:{...cans.islandRegions,Mill:"ct"},
    islandSetups:{Hub:{distribution:setup},Town:{buildOn:{"Canned Food":"Mill"}}},
    islandPop:{Town:{shepherds:79},Mill:{farmers:540,workers:360},Hub:{artisans:200}},
    islandChecks:{Mill:[{t:"Cattle Farm",done:true}]}};
  const tasks = steps(remote);
  check("a remote preference cannot commission a new chain before the tier settles",
    !tasks.Mill.Cannery && !tasks.Mill["Artisanal Kitchen"] && !tasks.Mill["Cattle Farm"] &&
    tasks.Town["Ship in Canned Food"]?.tpm===0.079,tasks);
  const {startSupply}=await import(path.join(out,"lib/supplyStart.js"));
  const source=startSupply({...remote,islandItems:{}},A.settledLedgers(remote,"anno1800"),"Town","Canned Food");
  check("the first ingredient picker checks the final factory's tier",source.site?.from==="Hub",source);
  check("the site becomes available with local Artisans",!!steps({...remote,islandPop:{...remote.islandPop,
    Mill:{...remote.islandPop.Mill,artisans:50}}}).Mill.Cannery);
  const food = steps(cans);
  check("imported lifestyle demand expands a Cannery and its upstream farms",
    food.Mill.Cannery && food.Mill["Artisanal Kitchen"] && food.Mill["Red Pepper Farm"] &&
    food.Mill["Cattle Farm"] && food.Town["Ship in Canned Food"]?.tpm>1);
  check("opting out of lifestyle imports cancels that expansion",
    !steps({...cans,popCfg:{lifestyle:false}}).Mill.Cannery);
  const linked = steps({...full,islandLinks:[{good:"Steel",from:"Mill",to:"Hub"},{good:"Steel",from:"Hub",to:"Town"}]}).Town;
  check("recorded inbound and outbound settle once",!linked.Furnace && !linked["Ship in Steel"]);
  const goal = {...full,islandChecks:{Mill:d.islandChecks.Mill},
    islandSetups:{...d.islandSetups,Town:{importOnly:["Steel"],purpose:{output:{good:"Sewing Machines",tpm:4}}}}};
  const future = P.productionPlan({...goal,projectWorkforce:true},"anno1800","Town").steps;
  check("the staffing forecast includes future workforce demand",future.find(s=>s.building==="Sewing Machine Factory")?.count===3 &&
    !future.some(s=>s.building==="Furnace") && future.find(s=>s.good==="Steel")?.importTpm===6,future);
  const current = steps(goal).Town;
  check("tasks price only the explicit export and current residents",current["Sewing Machine Factory"]?.count===2 &&
    !current.Furnace && current["Ship in Steel"]?.tpm===4,current);
}

// A mill elsewhere is not an assignment. Keep even tiny lifestyle
// needs local, unless a route or a choice says to import the good.
{
  const g="anno1800";
  const d={islands:["Mill","Hub","Cape"],islandRegions:{Mill:"ow",Hub:"ow",Cape:"ct"},
    islandSetups:{Hub:{distribution:{enabled:true,extras:[]}}},
    islandChecks:{Mill:[{t:"Flour Mill",done:true,n:3}]},islandItems:{Cape:{fert:["Grain"]}},
    islandPop:{Mill:{farmers:1392,workers:1000},Hub:{farmers:100},Cape:{farmers:50}},
    popCfg:{lifestyle:true},islandTrade:{},quests:[],ships:[],islandLinks:[]};
  const steps=x=>A.taskBuildSteps(x,g);
  const local=steps(d);
  check("hub and Cape each mill flour for their own farmers",local.Hub["Flour Mill"] && local.Cape["Flour Mill"] &&
    !local.Mill["Flour Mill"] && !local.Cape["Ship in Flour"],local);
  const without={...d,islandItems:{Cape:{fert:["Hops"]}}};
  check("missing fertility imports grain but keeps the mill local",steps(without).Cape["Ship in Grain"] &&
    !steps(without).Cape["Grain Farm"] && steps(without).Cape["Flour Mill"]);
  const seeded={...d,islandItems:{Cape:{fert:["Hops"],tu:["Grain Seeds"]}}};
  check("seeds restore a local crop",steps(seeded).Cape["Grain Farm"] && !steps(seeded).Cape["Ship in Grain"]);
  const chosen=steps({...d,islandSetups:{...d.islandSetups,Cape:{importOnly:["Flour"]}}});
  check("import only overrides a local mill",chosen.Cape["Ship in Flour"] && !chosen.Cape["Flour Mill"]);
}

// --- the pure plan -----------------------------------------------------------
{
  const q = (t, extra = {}) => ({ t, done: false, added: 0, sess: 0, ...extra });
  const plan = (quests, before, after, demand) => A.planBuildTasks(quests, before, after, demand);

  // Nothing short before, a Bakery short now → one task, tagged with the island.
  let p = plan([], {}, { Ditchwater: { Bakery: 2 } });
  check("a new shortfall adds a tagged task", p.add.length === 1 && p.add[0].t === "Ditchwater: build 2× Bakery", JSON.stringify(p));

  // Already on the list (any capitalisation) → nothing added.
  p = plan([q("ditchwater: build 2× bakery")], {}, { Ditchwater: { Bakery: 2 } });
  check("a task that is already there is not added twice", !p.add.length && !p.retext.length, JSON.stringify(p));

  // The need grew 2 → 3 and the task is open → reword it, don't stack another.
  p = plan([q("Ditchwater: build 2× Bakery")], { Ditchwater: { Bakery: 2 } }, { Ditchwater: { Bakery: 3 } });
  check(
    "a grown shortfall rewords the open task",
    !p.add.length && p.retext[0]?.from === "Ditchwater: build 2× Bakery" && p.retext[0]?.to === "Ditchwater: build 3× Bakery",
    JSON.stringify(p)
  );

  // Unchanged shortfall whose task you deleted → stays deleted.
  p = plan([], { Ditchwater: { Bakery: 2 } }, { Ditchwater: { Bakery: 2 } });
  check("a deleted task is not re-added while nothing changed", !p.add.length, JSON.stringify(p));

  // Shrunk 3 → 1 with no open task: you're part-way through — nothing new.
  p = plan([], { Ditchwater: { Bakery: 3 } }, { Ditchwater: { Bakery: 1 } });
  check("a shrinking need with no open task adds nothing", !p.add.length && !p.retext.length, JSON.stringify(p));

  // Grown past a task you already ticked → a fresh one.
  p = plan([q("Ditchwater: build 1× Bakery", { done: true })], { Ditchwater: { Bakery: 1 } }, { Ditchwater: { Bakery: 2 } });
  check("growth past a ticked task adds a fresh one", p.add[0]?.t === "Ditchwater: build 2× Bakery", JSON.stringify(p));

  // The shortfall is gone because something was built → tick it.
  p = plan([q("Ditchwater: build 2× Bakery")], { Ditchwater: { Bakery: 2 } }, {});
  check("a met shortfall ticks its task", p.done[0]?.t === "Ditchwater: build 2× Bakery" && !p.drop.length, JSON.stringify(p));

  // …gone because the residents were removed → withdraw it, don't "complete" it.
  p = plan([q("Ditchwater: build 2× Bakery")], { Ditchwater: { Bakery: 2 } }, {}, true);
  check("a vanished demand withdraws its task instead", p.drop[0]?.t === "Ditchwater: build 2× Bakery" && !p.done.length, JSON.stringify(p));

  // The same building short on two islands → one task each, on the right one.
  p = plan([q("Ditchwater: build 1× Bakery")], {}, { Ditchwater: { Bakery: 1 }, Crown: { Bakery: 1 } });
  check("each island gets its own task", p.add.length === 1 && p.add[0].t === "Crown: build 1× Bakery", JSON.stringify(p));
}

// --- through the real store --------------------------------------------------
let api = null;
function Probe() {
  api = S.useCompanion();
  return null;
}
const r = createRoot(document.getElementById("root"));
await act(async () => {
  r.render(React.createElement(S.AppProviders, null, React.createElement(Probe)));
});
// Every island also keeps one standing "reach the next milestone" task
// (build 156, pinned in progression.test.mjs) — not what this file is about.
const open = () =>
  api.data.quests
    .filter((q) => !q.done && !(q.note || "").startsWith("Next unlock — "))
    .map((q) => q.t);
const needs = () => A.buildNeeds(api.data, "anno1800");
const expected = (isle) =>
  Object.entries(needs()[isle] || {})
    .map(([b, n]) => A.buildTaskText(isle, b, n))
    .sort();
const autoOpen = (isle) => open().filter((t) => t.startsWith(isle + ": build ")).sort();

await act(async () => api.addIsland("Ditchwater", [], "ow"));
await act(async () => api.addIsland("Ironside", [], "ow"));
check("an island with no residents gets no tasks", open().length === 0, open().join(" / "));

// An industry island: a Bakery with no flour is short, but nobody lives
// there, so it stays off the list.
await act(async () => api.addIslandCheck("Ironside", "Bakery", 1));
const bi = api.data.islandChecks.Ironside.findIndex((c) => c.t === "Bakery");
await act(async () => api.toggleIslandCheck("Ironside", bi, true));
check("an island without residents is left alone", open().length === 0, open().join(" / "));

// 400 workers move in. Workers eat fish, schnapps, work clothes, sausages,
// bread, soap, beer — none of it made here, so every one prices a fix.
await act(async () => api.setIslandPop("Ditchwater", "workers", 400));
const first = expected("Ditchwater");
check("entering residents creates tasks", first.length > 3, first.join(" / "));
check("…exactly the ledger's own advice", autoOpen("Ditchwater").join("|") === first.join("|"), autoOpen("Ditchwater").join(" / "));
check("…all on the right island", open().every((t) => t.startsWith("Ditchwater: ")), open().join(" / "));
check(
  "…each carrying the note that marks it automatic",
  // (Unlock tasks — "Build Church" at 150 Workers, build 153 — sit beside
  // them with their own note; only the ledger's "build N× …" carry this one.)
  api.data.quests.filter((q) => /: build \d+× /.test(q.t)).every((q) => q.note === A.BUILD_TASK_NOTE)
);

// Same number again: nothing changes, nothing duplicates.
const n1 = api.data.quests.length;
await act(async () => api.setIslandPop("Ditchwater", "workers", 400));
check("re-entering the same number adds nothing", api.data.quests.length === n1, String(api.data.quests.length));

// Delete one; an unrelated edit must not bring it back.
const gone = open()[0];
await act(async () => api.removeQuest(api.data.quests.findIndex((q) => q.t === gone)));
await act(async () => api.addQuest("Ditchwater: look at the harbour"));
await act(async () => api.addIslandCheck("Ironside", "Sawmill", 1));
check("a deleted task stays deleted", !open().includes(gone), gone);

// Build what one task asks for and it ticks itself — and whatever that
// building needs in turn joins the list.
const task = open().find((t) => /build \d+× Fishery$/.test(t));
check("the fish shortfall is a Fishery task", !!task, open().join(" / "));
const count = Number(/build (\d+)×/.exec(task)[1]);
const before = new Set(open());
await act(async () => api.addIslandCheck("Ditchwater", "Fishery", count));
const fi = api.data.islandChecks.Ditchwater.findIndex((c) => c.t === "Fishery");
if (!api.data.islandChecks.Ditchwater[fi].done)
  await act(async () => api.toggleIslandCheck("Ditchwater", fi, true));
check("recording the building ticks the task", api.data.quests.some((q) => q.t === task && q.done), open().join(" / "));

const slaughter = open().find((t) => /build \d+× Slaughterhouse$/.test(t));
const sc = Number(/build (\d+)×/.exec(slaughter)[1]);
await act(async () => api.addIslandCheck("Ditchwater", "Slaughterhouse", sc));
const si = api.data.islandChecks.Ditchwater.findIndex((c) => c.t === "Slaughterhouse");
if (!api.data.islandChecks.Ditchwater[si].done)
  await act(async () => api.toggleIslandCheck("Ditchwater", si, true));
// A Slaughterhouse eats pigs, which nothing here makes: the chain's next link.
check(
  "pig farms are planned up front and stay on the list after building the slaughterhouse",
  [...before].some(t => /Pig Farm$/.test(t) && open().includes(t)) &&
    open().filter(t => /Pig Farm$/.test(t)).length === 1,
  open().join(" / ")
);

// More residents: the open tasks reword rather than stack.
const openBefore = open().length;
await act(async () => api.setIslandPop("Ditchwater", "workers", 4000));
const perBuilding = autoOpen("Ditchwater").map((t) => t.replace(/build \d+× /, ""));
check("a bigger population rewords, never duplicates", new Set(perBuilding).size === perBuilding.length, autoOpen("Ditchwater").join(" / "));
check("…and the counts follow the ledger", expected("Ditchwater").every((t) => open().includes(t) || t.replace(/build \d+× /, "") === gone.replace(/build \d+× /, "")), expected("Ditchwater").join(" / "));
check("(something actually changed)", open().length >= openBefore);

// Clear the residents box to retype it: the automatic tasks are withdrawn, not
// marked done, and the hand-typed one survives.
const doneBefore = api.data.quests.filter((q) => q.done).length;
await act(async () => api.setIslandPop("Ditchwater", "workers", 0));
check("clearing the residents withdraws the automatic tasks", autoOpen("Ditchwater").length === 0, autoOpen("Ditchwater").join(" / "));
check("…without ticking any of them", api.data.quests.filter((q) => q.done).length === doneBefore);
check("…and a task you typed yourself stays", open().includes("Ditchwater: look at the harbour"), open().join(" / "));

// Completing an automatic task in Tasks must update the same inventory as
// ticking its construction step on Islands. Resident inputs save per keystroke.
const town = "Crown Falls";
await act(async () => api.addIsland(town, [], "ct"));
await act(async () => api.seedIslandChecks(town, [{ t: "Fishery", n: 4 }]));
const population = async n => act(async () => api.setIslandPop(town, "farmers", n));
const fishTasks = () => autoOpen(town).filter(t => t.endsWith("× Fishery"));
const builtFish = () => api.data.islandChecks[town].reduce((sum, c) =>
  sum + (c.done && c.t === "Fishery" ? c.n || 1 : 0), 0);
const complete = async text => {
  const i = api.data.quests.findIndex(q => !q.done && q.t === text);
  if (i < 0) throw new Error("Missing task " + text);
  await act(async () => api.toggleQuest(i, true));
};
await population(50);
await complete("Crown Falls: build 1× Fishery");
check("task completion records exactly one fishery over an unticked gap", builtFish() === 1);
for (const n of [0, 1, 10, 100]) await population(n);
check("retyping 100 residents does not bring the fishery back", fishTasks().length === 0, fishTasks().join());
await population(4000);
const additional = Number(/build (\d+)×/.exec(fishTasks()[0])[1]);
await complete(fishTasks()[0]);
check("higher demand adds only the extra fisheries requested", additional > 1 && builtFish() === 1 + additional && !fishTasks().length);
await act(async () => api.addQuest("Crown Falls: build 2× Fishery"));
await complete("Crown Falls: build 2× Fishery");
check("a handwritten build task never mutates inventory", builtFish() === 1 + additional);

// --- build 176: a silo before another farm -----------------------------------
// Siloton: two Slaughterhouses use 2 Pigs/min. One Soap Factory
// needs two Rendering Works using another 2 Pigs/min in total.
await act(async () => api.addIsland("Siloton", [], "ow"));
await act(async () => api.addIslandCheck("Siloton", "Pig Farm", 1));
await act(async () => api.setIslandPop("Siloton", "workers", 1500));
await act(async () => api.addIslandCheck("Siloton", "Slaughterhouse", 2));
{
  const mine = () => open().filter((t) => t.startsWith("Siloton: build "));
  check("short of pigs with a bare farm: the task is a silo", mine().includes("Siloton: build 1× Silo on Pig Farm"), mine().join(" / "));
  // Both the existing farm and the new farm take one silo.
  check("one more farm with a silo covers the remaining 2 Pigs", mine().includes("Siloton: build 1× Pig Farm"), mine().join(" / "));
  const lines = api.data.islandChecks.Siloton.length;
  await act(async () => api.toggleQuest(api.data.quests.findIndex((q) => q.t === "Siloton: build 1× Silo on Pig Farm" && !q.done), true));
  const farm = api.data.islandChecks.Siloton.find((c) => c.t === "Pig Farm");
  check("ticking it fits the silo to the farm", farm?.s === 1, JSON.stringify(farm));
  check("…without adding a building called Silo", api.data.islandChecks.Siloton.length === lines, String(api.data.islandChecks.Siloton.map((c) => c.t)));
  check("…and no silo task is left", !mine().some((t) => t.includes("Silo on")), mine().join(" / "));
}

// --- build 180: short of workers, the buildings run slow ---------------------
// Two Schnapps Distilleries (50 Farmers each) and two Potato Farms (20 each)
// need 140 Farmers. With 70 living there everything Farmer-staffed runs at
// 50%: Schnapps 2 × 2 t/min × 0.5 = 2, not 4. Build advice stays on FULL
// output, so the answer is houses — never another distillery to staff.
{
  const base = {
    islands: ["Thinby"], islandRegions: { Thinby: "ow" }, islandLinks: [], ships: [], quests: [], islandTrade: {},
    islandChecks: { Thinby: [{ t: "Schnapps Distillery", n: 2, done: true }, { t: "Potato Farm", n: 2, done: true }] },
    popCfg: { cons: 100, lifestyle: false, band: 2 },
  };
  const made = (d, full) => A.settledLedgers(d, "anno1800", full).Thinby.find((r) => r.name === "Schnapps")?.produced;
  const half = { ...base, islandPop: { Thinby: { farmers: 70 } } };
  check("half the workers, half the schnapps", Math.abs(made(half) - 2) < 1e-9, String(made(half)));
  check("…the fully-staffed picture is still 4", Math.abs(made(half, true) - 4) < 1e-9, String(made(half, true)));
  check("enough workers: full output", Math.abs(made({ ...base, islandPop: { Thinby: { farmers: 140 } } }) - 4) < 1e-9);
  check("no residents typed is not 'nobody works here'", Math.abs(made({ ...base, islandPop: {} }) - 4) < 1e-9);
  // Build 215: commuting islands are ADDED UP. Thinby (70 Farmers, needs 140)
  // and Homeby (houses only) share one pool when both have a pier and the
  // same region tag.
  const net = (link, homeFarmers, homeRegion = "ow", homeLink = link) => ({
    ...half,
    islands: ["Thinby", "Homeby"],
    islandRegions: { Thinby: "ow", Homeby: homeRegion },
    islandPop: { Thinby: { farmers: 70 }, Homeby: { farmers: homeFarmers } },
    islandChecks: {
      Thinby: [...base.islandChecks.Thinby, { t: link, done: true }],
      Homeby: homeLink ? [{ t: homeLink, done: true }] : [],
    },
  });
  check("two piers, 70 + 70 Farmers for 140 jobs: full output", Math.abs(made(net("Commuter pier", 70)) - 4) < 1e-9, String(made(net("Commuter pier", 70))));
  // 70 + 35 = 105 for 140 jobs: 75%, so 3 t/min.
  check("a network that is short runs slow together", Math.abs(made(net("Commuter pier", 35)) - 3) < 1e-9, String(made(net("Commuter pier", 35))));
  check("the other island has no pier: nothing is shared", Math.abs(made(net("Commuter pier", 70, "ow", "")) - 2) < 1e-9);
  check("another region's pier is another network", Math.abs(made(net("Commuter pier", 70, "ct")) - 2) < 1e-9);
  // Build 212: the New World's Commuter Station (on an Airship Platform) does the same.
  check("a Commuter Station shares workforce too", Math.abs(made(net("Commuter station", 70)) - 4) < 1e-9);
  const lone = { ...half, islandChecks: { Thinby: [...base.islandChecks.Thinby, { t: "Commuter pier", done: true }] } };
  check("one pier alone shares nothing", Math.abs(made(lone) - 2) < 1e-9, String(made(lone)));
  {
    const W = await import(path.join(out, "lib/workforce.js"));
    const forecast = (n, count = 1) => W.buildStaffing(net("Commuter pier", n), "Homeby", "Fishery", count, "anno1800");
    check("existing commuter deficit plus a Fishery", forecast(35).extra === 60);
    check("spare commuters cover one Fishery but not two", forecast(100).extra === 0 && forecast(100, 2).extra === 20);
    const yard = { islands: ["Dock"], islandRegions: { Dock: "ct" }, islandPop: { Dock: { workers: 180 } },
      islandChecks: { Dock: [{ t: "Sailing Shipyard", done: true }, { t: "Clay Pit", done: true, off: true }] } };
    check("count the running yard but ignore the paused pit", W.buildStaffing(yard, "Dock", "Sailing Shipyard", 1, "anno1800").extra === 20);
    check("a tier with no current jobs still supplies residents", W.buildStaffing({...yard, islandChecks:{}}, "Dock", "Sailing Shipyard", 1, "anno1800").extra === 0);
    check("unknown buildings do not claim a workforce figure", !W.buildStaffing(yard, "Dock", "Unknown", 1, "anno1800"));
    const pool = W.poolWorkforce(net("Commuter pier", 35), "Homeby", "anno1800");
    check("the pool names its islands and adds them up", !!pool && pool.members.join() === "Thinby,Homeby" &&
      pool.rows.find((r) => r.tier === "farmers")?.need === 140 && pool.rows.find((r) => r.tier === "farmers")?.have === 105, JSON.stringify(pool));
  }
  check("being short of workers asks for no extra distillery", !Object.keys(A.buildNeeds(half, "anno1800").Thinby || {}).includes("Schnapps Distillery"), JSON.stringify(A.buildNeeds(half, "anno1800")));
}

// Each proposed Brewery uses 1 Hops/min, so two farms at 2/3 are
// needed. The Malthouse and Flour Mill each reserve 2 Grain/min.
{
  const d = {
    islands: ["Hopton"], islandRegions: { Hopton: "ow" }, islandLinks: [], ships: [], islandTrade: {},
    islandChecks: { Hopton: [] }, islandPop: { Hopton: { workers: 580 } },
    islandSetups: { Hopton: { houses: { workers: 29 } } },
    popCfg: { cons: 100, lifestyle: false, band: 2 },
    quests: [
      { t: "Hopton: build 1× Hop Farm", done: false, note: A.BUILD_TASK_NOTE },
      { t: "Hopton: build 9× Coffee Roaster", done: false, note: A.BUILD_TASK_NOTE },
      { t: "Hopton: build 5× Hop Farm for fun", done: false },
      { t: "Hopton: build 1× Brewery", done: false, note: A.BUILD_TASK_NOTE },
    ],
  };
  const need = A.buildNeeds(d, "anno1800").Hopton;
  check("beer for 29 houses: 1 Brewery, 2 Hop Farms, 1 Malthouse and 5 Grain Farms including Flour and silo feed",
    need.Brewery === 1 && need["Hop Farm"] === 2 && need.Malthouse === 1 && need["Grain Farm"] === 5, JSON.stringify(need));
  const later = { ...d, quests: [...d.quests.slice(0,-1), {t:"Hopton: build 5× Grain Farm", done:false, note:A.BUILD_TASK_NOTE}] };
  const parked = { ...later, quests:[...later.quests,{ ...d.quests.at(-1), w:true }] };
  const ready = { ...later, quests:[...later.quests,d.quests.at(-1)] };
  const grain = save => A.taskBuildSteps(save,"anno1800").Hopton["Grain Farm"];
  check("unlisted or waiting Brewery contributes no extra grain", grain(later).count === 3 && grain(parked).count === 3 &&
    !grain(later).grainUses.some(u => u.building === "Malthouse"));
  check("an old shared grain count is corrected without beer", A.staleBuildTasks(later,"anno1800").retext.some(r=>r.to==="Hopton: build 3× Grain Farm"));
  check("resuming beer restores the full grain order", grain(ready).count === 5 &&
    A.buildTaskPlan({...parked,quests:[{...parked.quests.at(-2),t:"Hopton: build 3× Grain Farm"},parked.quests.at(-1)]},
      {...ready,quests:[{...ready.quests.at(-2),t:"Hopton: build 3× Grain Farm"},ready.quests.at(-1)]},"anno1800")?.retext.some(r=>r.to==="Hopton: build 5× Grain Farm"));
  const built = {...later,islandChecks:{Hopton:[{t:"Malthouse",done:true}]}};
  check("a running Malthouse still uses grain", grain(built).count === 5 && grain(built).grainUses.some(u=>u.building==="Malthouse" && !u.planned));
  const lifestyle = {...later,islandPop:{Hopton:{farmers:510,workers:340}},islandSetups:{},popCfg:{...d.popCfg,lifestyle:true}};
  check("five farms with one Bakery and no beer can feed two mills and silos", grain(lifestyle).count === 5 &&
    grain(lifestyle).grainUses.some(u=>u.building==="Flour Mill" && u.count===2 && u.tpm===4) &&
    !grain(lifestyle).grainUses.some(u=>u.building==="Malthouse"));
  const plan = A.staleBuildTasks(d, "anno1800");
  check("an old count is reworded", plan.retext.length === 1 && plan.retext[0].to === "Hopton: build 2× Hop Farm", JSON.stringify(plan));
  check("a task nothing asks for is taken back", plan.drop.map((x) => x.t).join() === "Hopton: build 9× Coffee Roaster", JSON.stringify(plan));
  check("…and nothing is ever added", plan.add.length === 0 && plan.done.length === 0);
}

// --- build 182: "ship in" for what the island cannot make --------------------
// Rumby (Old World): 900 Artisans in 30 houses, past the 500 that unlock Rum.
// Nothing in the Old World distils it, so the need is a task with no
// building: "Rumby: ship in Rum". A trade link carrying Rum ticks it; ticking
// it by hand marks Rum bought in and records no building.
await act(async () => api.addIsland("Rumby", [], "ow"));
await act(async () => api.setIslandPop("Rumby", "artisans", 900));
{
  const mine = () => open().filter((t) => t.startsWith("Rumby: "));
  check("a good the island can't make is a ship-in task", mine().includes("Rumby: ship in Rum"), mine().join(" / "));
  check("…worded without an amount, so it is never reworded per house", !mine().some((t) => /ship in .*\d/.test(t)));
  const lines = (api.data.islandChecks.Rumby || []).length;
  await act(async () => api.toggleQuest(api.data.quests.findIndex((q) => q.t === "Rumby: ship in Rum" && !q.done), true));
  check("ticking it marks the good bought in", (api.data.islandTrade.Rumby || []).includes("Rum"), JSON.stringify(api.data.islandTrade));
  check("…and records no building", (api.data.islandChecks.Rumby || []).length === lines);
  check("…and it is not asked for again", !mine().includes("Rumby: ship in Rum"), mine().join(" / "));
  // Build 205: unticking takes the "bought in" mark back — a wrong press of
  // Buy from trader is undone on the same row.
  await act(async () => api.toggleQuest(api.data.quests.findIndex((q) => q.t === "Rumby: ship in Rum" && q.done), false));
  check("unticking it takes back bought in", !(api.data.islandTrade.Rumby || []).includes("Rum"), JSON.stringify(api.data.islandTrade));
  check("…and the task is open once, not twice", mine().filter((t) => t === "Rumby: ship in Rum").length === 1, mine().join(" / "));
  check("…with none left ticked", !api.data.quests.some((q) => q.t === "Rumby: ship in Rum" && q.done));
  // Build 206: choosing an island to import from replaces "bought from a trader".
  await act(async () => api.toggleIslandTrade("Rumby", "Rum"));
  check("marked bought in again", (api.data.islandTrade.Rumby || []).includes("Rum"));
  await act(async () => api.addIsland("Rumsource", [], "nw"));
  await act(async () => api.makeOn("Rum", "Rumsource", "Rumby"));
  check("picking an island clears bought in", !(api.data.islandTrade.Rumby || []).includes("Rum"), JSON.stringify(api.data.islandTrade));
  check("…and the source island gets the build task", open().some((t) => t.startsWith("Rumsource: build ") && /Rum Distillery/.test(t)), open().filter((t) => t.startsWith("Rumsource")).join(" / "));
  await act(async () => api.removeIslandLink("Rum", "Rumsource", "Rumby"));
}

// --- build 183: a specialist that changes what a building eats ---------------
// Furton (Old World): 900 Artisans in 30 houses want Fur Coats. A Fur Dealer
// eats Furs + Cotton Fabric, and nothing in the Old World makes Cotton Fabric,
// so it is a ship-in — whose row names the Costume Designer (items pack: Fur
// Dealer, "Instead of Cotton Fabric, the building processes Wool"). Fit it and
// the dealer eats Wool: the ship-in goes and a Sheep Farm is asked for.
await act(async () => api.addIsland("Furton", [], "ow"));
await act(async () => api.setIslandPop("Furton", "artisans", 900));
{
  const mine = () => open().filter((t) => t.startsWith("Furton: "));
  const why = () => A.buildSteps(api.data, "anno1800").Furton || {};
  check("cotton fabric for the Fur Dealer is a ship-in", mine().includes("Furton: ship in Cotton Fabric"), mine().join(" / "));
  const alt = why()["Ship in Cotton Fabric"]?.alt;
  check("…that names the Costume Designer as the other way",
    alt?.item === "Costume Designer" && alt.to === "Wool" && alt.building === "Fur Dealer" && alt.socket === "Trade Union",
    JSON.stringify(alt));
  check("no sheep are asked for yet", !mine().some((t) => /Sheep Farm/.test(t)), mine().join(" / "));
  await act(async () => api.setIslandItem("Furton", "tu", "Costume Designer", true));
  check("fitted, the ship-in is no longer open", !mine().includes("Furton: ship in Cotton Fabric"), mine().join(" / "));
  check("…nor priced", !why()["Ship in Cotton Fabric"], Object.keys(why()).join(" / "));
  check("…and the dealer's wool is asked for", mine().some((t) => /build \d+× Sheep Farm/.test(t)), mine().join(" / "));
  check("an unfitted island is untouched", !A.buildSteps(api.data, "anno1800").Rumby?.["Sheep Farm"]);
}

// --- build 216: the same swap typed by hand ----------------------------------
// Typeby is Furton again, but the specialist is not on the list: the player
// says "the Fur Dealer takes Wool instead of Cotton Fabric" on the building.
await act(async () => api.addIsland("Typeby", [], "ow"));
await act(async () => api.setIslandPop("Typeby", "artisans", 900));
{
  const I = await import(path.join(out, "lib/items.js"));
  const mine = () => open().filter((t) => t.startsWith("Typeby: "));
  check("before: cotton fabric is a ship-in", mine().includes("Typeby: ship in Cotton Fabric"), mine().join(" / "));
  const row = I.swapRow("Fur Dealer", "Cotton Fabric", "Wool");
  await act(async () => api.setIslandItem("Typeby", I.SWAP_SOCKET, row, true));
  check("a typed swap withdraws the ship-in", !mine().includes("Typeby: ship in Cotton Fabric"), mine().join(" / "));
  check("…and asks for the wool", mine().some((t) => /build \d+× Sheep Farm/.test(t)), mine().join(" / "));
  await act(async () => api.setIslandItem("Typeby", I.SWAP_SOCKET, row, false));
  check("removing it brings the ship-in back", mine().includes("Typeby: ship in Cotton Fabric"), mine().join(" / "));
  check("the Baker is offered on a Bakery, and nothing unrelated is",
    I.itemsTouching("anno1800", "Bakery", "ow").some((t) => t.item.n === "Baker" && t.socket.id === "tu") &&
    !I.itemsTouching("anno1800", "Bakery", "ow").some((t) => t.item.n === "Costume Designer"));
}

// --- build 217: the hacienda's Dietary Education policy ----------------------
// Platby (New World): 1,000 Jornaleros eat Fried Plantains at 1000 × 2/700 =
// 2.857 t/min — two kitchens (2 t/min each). With the policy they eat 30%
// less: 2.0, which ONE kitchen covers.
await act(async () => api.addIsland("Platby", [], "nw"));
await act(async () => api.setIslandPop("Platby", "jornaleros", 1000));
{
  const P = await import(path.join(out, "lib/policies.js"));
  const mine = () => open().filter((t) => t.startsWith("Platby: "));
  const used = () => A.settledLedgers(api.data, "anno1800").Platby.find((r) => r.name === "Fried Plantains")?.used;
  check("without the policy two kitchens are asked for", mine().includes("Platby: build 2× Fried Plantain Kitchen"), mine().join(" / "));
  check("…for 2.857 t/min", Math.abs(used() - 2000 / 700) < 1e-3, String(used()));
  const before = api.data.quests.filter((q) => q.done).length;
  await act(async () => api.setIslandItem("Platby", P.POLICY_SOCKET, "Dietary Education Initiative", true));
  check("with it residents eat 30% less", Math.abs(used() - 2000 / 700 * 0.7) < 1e-3, String(used()));
  check("…so one kitchen is enough", mine().includes("Platby: build 1× Fried Plantain Kitchen") && !mine().includes("Platby: build 2× Fried Plantain Kitchen"), mine().join(" / "));
  check("…and nothing was ticked", api.data.quests.filter((q) => q.done).length === before);
  check("the policy is offered in the New World only",
    P.policiesFor("anno1800", "nw").length === 1 && !P.policiesFor("anno1800", "ow").length && !P.policiesFor("anno117", "nw").length);
}

// --- build 186: make it on another island ------------------------------------
// Homeby (Old World): 200 Farmers in 20 houses eat Fish (200 × 0.0025 = 0.5
// t/min; a Fishery makes 2) and drink Schnapps (0.6667; a distillery makes 2,
// from Potatoes). Worksby has nobody living on it. Asking Worksby to make the
// Schnapps moves the whole chain there — distillery AND potato farm — and
// leaves the Fishery at home.
await act(async () => api.addIsland("Homeby", [], "ow"));
await act(async () => api.addIsland("Worksby", [], "ow"));
await act(async () => api.setIslandPop("Homeby", "farmers", 200));
{
  const of = (isle) => open().filter((t) => t.startsWith(isle + ": "));
  check("first the chain is asked for at home", of("Homeby").includes("Homeby: build 1× Schnapps Distillery") && of("Homeby").includes("Homeby: build 1× Potato Farm"), of("Homeby").join(" / "));
  const doneBefore = api.data.quests.filter((q) => q.done).length;
  await act(async () => api.makeOn("Schnapps", "Worksby", "Homeby"));
  check("the distillery task moves to the other island", of("Worksby").includes("Worksby: build 1× Schnapps Distillery"), of("Worksby").join(" / "));
  check("…with what feeds it", of("Worksby").includes("Worksby: build 1× Potato Farm"), of("Worksby").join(" / "));
  check("…and leaves home", !of("Homeby").some((t) => /Schnapps Distillery|Potato Farm/.test(t)), of("Homeby").join(" / "));
  check("…withdrawn, not ticked — nothing was built", api.data.quests.filter((q) => q.done).length === doneBefore);
  check("the Fishery stays at home", of("Homeby").includes("Homeby: build 1× Fishery"), of("Homeby").join(" / "));
  // Built there: the tasks tick, and the ledgers agree — Worksby ships 0.6667.
  await act(async () => api.recordBuilt("Worksby", "Potato Farm", 1));
  await act(async () => api.recordBuilt("Worksby", "Schnapps Distillery", 1));
  check("built there, nothing is left to ask", !of("Worksby").some((t) => /Schnapps|Potato/.test(t)) && !of("Homeby").some((t) => /Schnapps|Potato/.test(t)), [...of("Worksby"), ...of("Homeby")].join(" / "));
  const led = A.settledLedgers(api.data, "anno1800");
  const home = led.Homeby.find((r) => r.name === "Schnapps"), away = led.Worksby.find((r) => r.name === "Schnapps");
  check("home shows Schnapps covered from Worksby", Math.abs(home.net) < 1e-6 && home.imp?.[0]?.from === "Worksby", JSON.stringify(home));
  check("Worksby makes 2 and sends 0.6667", Math.abs(away.produced - 2) < 1e-6 && Math.abs(away.net - (2 - 200 * 0.0033333)) < 1e-3, JSON.stringify(away));
}

// --- build 187: …also for a good in the MIDDLE of a chain --------------------
// Homeby's Fishery task is a root. Bring the Schnapps home again, then hand
// over only the POTATOES: the distillery stays at home, the Potato Farm goes.
{
  const of = (isle) => open().filter((t) => t.startsWith(isle + ": "));
  await act(async () => api.addIsland("Midby", [], "ow"));
  await act(async () => api.addIsland("Spudby", [], "ow"));
  await act(async () => api.setIslandPop("Midby", "farmers", 200));
  check("the chain starts at home", of("Midby").includes("Midby: build 1× Potato Farm") && of("Midby").includes("Midby: build 1× Schnapps Distillery"), of("Midby").join(" / "));
  await act(async () => api.makeOn("Potatoes", "Spudby", "Midby"));
  check("the Potato Farm alone moves", of("Spudby").includes("Spudby: build 1× Potato Farm") && !of("Midby").includes("Midby: build 1× Potato Farm"), [...of("Spudby"), ...of("Midby")].join(" / "));
  check("…the distillery stays", of("Midby").includes("Midby: build 1× Schnapps Distillery") && !of("Spudby").some((t) => /Distillery/.test(t)), [...of("Spudby"), ...of("Midby")].join(" / "));
}

// --- build 209: how many deposits an island has ----------------------------
// Minby (Old World), 9,000 Artisans: Sewing Machines want steel, so the ledger
// asks for Iron Mines and Coal Mines. A typed deposit count caps those tasks:
// iron beyond the deposits is shipped in, coal beyond them is a Charcoal Kiln.
{
  const of = () => open().filter((t) => t.startsWith("Minby: "));
  const n = (re) => { const m = of().map((t) => re.exec(t)).find(Boolean); return m ? +m[1] : 0; };
  await act(async () => api.addIsland("Minby", [], "ow"));
  await act(async () => api.setIslandPop("Minby", "artisans", 9000));
  const iron = n(/build (\d+)× Iron Mine$/), coal = n(/build (\d+)× Coal Mine$/);
  check("no count typed: mines are asked for as before", iron >= 2 && coal >= 1 && !of().includes("Minby: ship in Iron"), of().join(" / "));
  await act(async () => api.setIslandItem("Minby", "deposits", "Iron:1", true));
  check("one iron deposit: one Iron Mine", n(/build (\d+)× Iron Mine$/) === 1, of().join(" / "));
  check("…and the rest is shipped in", of().includes("Minby: ship in Iron"), of().join(" / "));
  check("no task was ticked by the change", !api.data.quests.some((q) => q.done && /^Minby: .*Iron/.test(q.t)));
  await act(async () => api.setIslandItem("Minby", "deposits", "Iron:0", true));
  await act(async () => api.setIslandItem("Minby", "deposits", "Iron:1", false));
  check("no iron deposit: no Iron Mine at all", n(/build (\d+)× Iron Mine$/) === 0 && of().includes("Minby: ship in Iron"), of().join(" / "));
  await act(async () => api.setIslandItem("Minby", "deposits", "Coal:0", true));
  check("no coal deposit: Charcoal Kilns, not a ship-in", n(/build (\d+)× Coal Mine$/) === 0 && n(/build (\d+)× Charcoal Kiln$/) >= coal && !of().includes("Minby: ship in Coal"), of().join(" / "));
  // A mine already standing uses a deposit.
  await act(async () => api.setIslandItem("Minby", "deposits", `Iron:${iron}`, true));
  await act(async () => api.setIslandItem("Minby", "deposits", "Iron:0", false));
  check("enough deposits: back to mines, nothing shipped", n(/build (\d+)× Iron Mine$/) === iron && !of().includes("Minby: ship in Iron"), of().join(" / "));
  const Fe = await import(path.join(out, "lib/fertility.js"));
  const room = Fe.depositRoom("anno1800", { deposits: ["Iron:3"] }, [{ t: "Iron Mine", n: 2, done: true }, { t: "Iron Mine", n: 5 }]);
  check("built mines use deposits; unbuilt lines do not", room["iron mine"] === 1, JSON.stringify(room));
  check("a deposit with no building is counted but never capped", Fe.depositRoom("anno1800", { deposits: ["Oil:2"] }, []) === undefined && Fe.depositUse("anno1800", { deposits: ["Oil:2"] }, [])[0].total === 2);
  check("no count typed: nothing is capped", Fe.depositRoom("anno1800", { fert: ["Iron"] }, []) === undefined);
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
console.log("\nAUTOMATIC BUILD TASKS VERIFIED");
