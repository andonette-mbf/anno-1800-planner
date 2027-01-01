const assert = require("node:assert/strict");
require("node:child_process").execFileSync("npx",["tsc","-p","tests/tsconfig.quests.json"],{stdio:"inherit"});
const {maintenanceNeeds}=require("./build/lib/maintenanceNeeds");
const {catchUpPlan}=require("./build/lib/autotasks");
const name="Tally Ho";
const setup={id:"itally000",purpose:{through:"artisans/sewing_machines"},houses:{farmers:119,workers:100,artisans:29}};
const data={
  islands:[name], islandRegions:{[name]:"ow"}, islandSetups:{[name]:setup},
  islandPop:{[name]:{farmers:1428,workers:2200,artisans:754}},
  islandChecks:{[name]:[{t:"Pig Farm",n:3,s:2},{t:"Slaughterhouse",n:3},{t:"Rendering Works",n:2},
    {t:"Grain Farm",n:10}].map(c=>({...c,done:true}))},
  islandLinks:[],ships:[],quests:[],islandItems:{},islandTrade:{},
  popCfg:{cons:100,band:2,supply:{[name]:{basic:true,wants:"all",lifestyle:"all"}}}
};
assert.equal(catchUpPlan(data,"anno1800").add.length,0);
const gaps=maintenanceNeeds(data);
assert.ok(gaps.some(g=>g.good==="Sewing Machines"));
assert.ok(!gaps.some(g=>g.good==="Rum" || g.good==="Fur Coats"));
const sausages=gaps.find(g=>g.good==="Sausages");
assert.equal(sausages.short.toFixed(2),"0.16");
const tasks=sausages.plan.add;
assert.deepEqual(tasks.map(q=>q.t),["Tally Ho: build 1× Slaughterhouse"]);
assert.ok(!maintenanceNeeds({...data,quests:tasks}).some(g=>g.good==="Sausages"));
assert.deepEqual(maintenanceNeeds(data,"Manchester"),[]);
assert.deepEqual(maintenanceNeeds({...data,islandSetups:{[name]:{...setup,purpose:undefined}}}),[]);
console.log("Current supply at a growth stop verified");
const {growthWarnings,missedExpeditions,advancePopulation}=require("./build/lib/progression");
const at=(artisans,extra={})=>({...data,islandPop:{[name]:{artisans,...extra}}});
assert.deepEqual(growthWarnings(at(250)),[]);
assert.deepEqual(growthWarnings({...at(240),islandSetups:{[name]:{...setup,growth:{peak:{artisans:806}}}}}),[]);
assert.equal(growthWarnings(at(0,{engineers:10}))[0].current,"10 Engineers");
assert.equal(growthWarnings(data)[0].current,"754 Artisans");
assert.deepEqual(growthWarnings(data,"Manchester"),[]);
const cape=d=>missedExpeditions(d).find(t=>t.label.includes("Crown Falls"));
assert.ok(!cape(at(699)));
assert.ok(cape(at(700)));
assert.ok(!cape({...data,islandRegions:{[name]:"ow",Crown:"ct"}}));
assert.ok(!cape({...data,islandSetups:{[name]:{...setup,growth:{off:["Cape Trelawney"]}}}}));
const crossed=advancePopulation(at(699),at(700),"anno1800",name,"artisans",700);
assert.deepEqual(crossed.quests.map(q=>q.t),["Tally Ho: Prepare Cape Trelawney expedition"]);
assert.ok(!cape(crossed));
assert.ok(!cape({...data,quests:[{t:"Manchester: Prepare Cape Trelawney expedition",done:true}]}));
console.log("Growth warning and Cape expedition verified");
assert.equal(require("./build/lib/progression").aboveCap(crossed,name,crossed.quests[0]),false);
const {raisedTargetTasks}=require("./build/lib/maintenanceNeeds");
const old=at(962);
const raised={...old,islandSetups:{[name]:{...setup,purpose:{through:"artisans/fur_coats"}}}};
const added=raisedTargetTasks(old,raised,name);
assert.deepEqual(added.map(q=>q.t).sort(),["Tally Ho: build 1× Fur Dealer","Tally Ho: build 2× Hunting Cabin","Tally Ho: ship in Cotton Fabric","Tally Ho: ship in Rum"]);
assert.deepEqual(raisedTargetTasks(old,{...raised,quests:added},name),[]);
assert.deepEqual(raisedTargetTasks(raised,old,name),[]);
assert.ok(maintenanceNeeds(raised).some(g=>g.good==="Fur Coats"));
console.log("Raising a passed target queues only newly included chains");

const {supplyWatch}=require("./build/lib/maintenanceNeeds");
const hub="Manchester";
const actual={...data,islands:[name,hub],islandRegions:{[name]:"ow",[hub]:"ow"},
  islandSetups:{[name]:{...setup,purpose:{through:"artisans/fur_coats"},houses:{farmers:151,workers:119,artisans:43}},
    [hub]:{growth:{paused:true},houses:{farmers:24}}},
  islandPop:{[name]:{farmers:1812,workers:2618,artisans:1204},[hub]:{farmers:264}},
  islandChecks:{[name]:[["Clay Pit",3],["Brick Factory",4],["Cattle Farm",3,2],["Artisanal Kitchen",4],
    ["Flour Mill",4],["Bakery",4],["Grain Farm",14]].map(([t,n,s])=>({t,n,s,done:true}))},
  popCfg:{...data.popCfg,supply:{[name]:{basic:true,wants:"all",lifestyle:["Clay","Flour","Beef"]},
    [hub]:{basic:true,wants:"all",lifestyle:["Flour"]}}}};
const active=supplyWatch(actual,name);
const clay=active.find(r=>r.good==="Clay");
assert.ok(clay.short && clay.net.toFixed(2)==="-1.44");
for(const [good,n] of [["Flour","0.38"]]){
  const row=active.find(r=>r.good===good);
  assert.ok(!row.short && row.net.toFixed(2)===n);
}
const flour=supplyWatch(actual).find(r=>r.good==="Flour" && r.island===hub);
assert.ok(flour.paused && flour.short && flour.net.toFixed(2)==="-0.58");
assert.deepEqual(maintenanceNeeds(actual,hub),[]);
const fixClay=maintenanceNeeds(actual,name).find(r=>r.good==="Clay");
assert.deepEqual(fixClay.plan.add.map(q=>q.t),["Tally Ho: build 1× Clay Pit"]);
const queued={...actual,quests:fixClay.plan.add};
assert.ok(!maintenanceNeeds(queued).some(r=>r.good==="Clay"));
assert.ok(supplyWatch(queued).some(r=>r.good==="Clay"));
console.log("Live lifestyle shortages, paused island warnings and low margins verified");

const {supplyOrders}=require("./build/lib/maintenanceNeeds");
const {parseSetups}=require("./build/lib/islandSetup");
const orders=supplyOrders(actual);
assert.deepEqual(orders.add.filter(q=>q.t.includes("Clay Pit")),fixClay.plan.add);
assert.ok(!orders.add.some(q=>/Manchester|Flour Mill/.test(q.t)));
assert.ok(!supplyOrders(queued).add.some(q=>q.t.includes("Clay Pit")));
const dismissed={...actual,islandSetups:parseSetups(JSON.parse(JSON.stringify(orders.setups)))};
assert.equal(supplyOrders(dismissed),null);
const changed=patch=>({...dismissed,islandSetups:{...dismissed.islandSetups,
  [name]:{...dismissed.islandSetups[name],...patch}}});
const skipped=supplyOrders(changed({growth:{off:["Clay"]}}));
assert.ok(!skipped.setups[name].supplyOrders?.["Clay Pit"]);
const fixed=supplyOrders({...dismissed,islandChecks:{[name]:actual.islandChecks[name].map(c=>
  c.t==="Clay Pit" ? {...c,n:4} : c)}});
assert.ok(!fixed.setups[name].supplyOrders?.["Clay Pit"]);
assert.ok(supplyOrders({...actual,islandSetups:fixed.setups}).add.some(q=>q.t.includes("Clay Pit")));
const missing=supplyOrders({...dismissed,islandChecks:{[name]:actual.islandChecks[name].filter(c=>
  !["Cattle Farm","Flour Mill","Grain Farm"].includes(c.t))}});
for (const building of ["Cattle Farm","Flour Mill","Grain Farm"])
  assert.equal(missing.add.filter(q=>q.t.endsWith(building)).length,1);
const beef=active.find(r=>r.good==="Beef");
assert.ok(Math.abs(beef.supply-19/6)<1e-9);
assert.equal(beef.used,2+119/80);
assert.ok(beef.short && beef.net.toFixed(2)==="-0.32");
assert.deepEqual(orders.add.filter(q=>q.t.includes("Cattle Farm")).map(q=>q.t),
  ["Tally Ho: build 1× Silo on Cattle Farm"]);
const fitted={...dismissed,islandChecks:{[name]:actual.islandChecks[name].map(c=>
  c.t==="Cattle Farm" ? {...c,s:3} : c)}};
const {settledLedgers}=require("./build/lib/autotasks");
const supplied=settledLedgers(fitted,"anno1800")[name].find(r=>r.name==="Beef");
assert.equal(supplied.produced,4);
assert.ok(supplied.net>0 && !supplyOrders(fitted).setups[name].supplyOrders?.["Silo on Cattle Farm"]);
console.log("Tally Ho with four kitchens, two silos short, three supplied");

// Four mills, two malthouses and eleven silos use 14.2 Grain.
// Keep the standing production chain supplied even after growth stops.
const running={...fitted, islandChecks:{[name]:[...fitted.islandChecks[name],
  ...[["Sheep Farm",5,4],["Pig Farm",5,4],["Malthouse",2],["Cannery",3],["Iron Mine",2],
      ["Furnace",3],["Brewery",4]].map(([t,n,s])=>({t,n,s,done:true}))]}};
const ledger=settledLedgers(running,"anno1800")[name];
const balance=good=>ledger.find(row=>row.name===good);
assert.ok(Math.abs(balance("Grain").net+0.2)<1e-9);
assert.equal(balance("Goulash").net,0);
assert.equal(balance("Canned Food").produced,2);
assert.equal(balance("Iron").net,0);
assert.deepEqual(supplyOrders(running).add.filter(q=>q.t.includes("Grain Farm")).map(q=>q.t),
  ["Tally Ho: build 1× Grain Farm"]);

// Open a populated save with no island override and the legacy toggle off.
async function verifyChecklist() {
  const {JSDOM}=require("jsdom");
  const dom=new JSDOM("<div id=root></div>",{url:"https://x.test/"});
  global.IS_REACT_ACT_ENVIRONMENT=true;
  global.window=dom.window;
  global.document=window.document;
  global.localStorage=window.localStorage;
  global.fetch=window.fetch=()=>Promise.reject(new Error("offline"));
  for (const [key,value] of Object.entries({
    islands:actual.islands,island_pop:actual.islandPop,island_checks:{[name]:running.islandChecks[name].map(c=>c.t==="Cattle Farm"?{...c,s:2}:c)},
    island_regions:actual.islandRegions,island_setups:actual.islandSetups,pop_cfg:{cons:100,lifestyle:false}
  })) localStorage.setItem("anno_"+key,JSON.stringify(value));
  const React=require("react");
  const {createRoot}=require("react-dom/client");
  const {AppProviders,useCompanion}=require("./build/lib/store");
  let api;
  function Probe(){api=useCompanion();return null;}
  const root=createRoot(document.getElementById("root"));
  await React.act(async()=>root.render(React.createElement(AppProviders,null,React.createElement(Probe))));
  assert.equal(api.data.popCfg.supply[name].lifestyle,"all");
  const open=()=>api.data.quests.filter(q=>!q.done && q.t.endsWith("Clay Pit"));
  assert.deepEqual(open().map(q=>q.t),["Tally Ho: build 1× Clay Pit"]);
  await React.act(async()=>api.setPopCfg({supply:{[name]:{basic:true,wants:"all",lifestyle:[]}}}));
  assert.equal(open().length,0);
  await React.act(async()=>api.setPopCfg({supply:actual.popCfg.supply}));
  assert.equal(open().length,1);
  const tasksFor=building=>api.data.quests.filter(q=>!q.done && q.t.endsWith(building)).map(q=>q.t);
  const indexOf=building=>api.data.islandChecks[name].findIndex(c=>c.t===building);
  assert.deepEqual(tasksFor("Silo on Cattle Farm"),["Tally Ho: build 1× Silo on Cattle Farm"]);
  await React.act(async()=>api.setIslandSilo(name,indexOf("Cattle Farm"),3));
  assert.deepEqual(tasksFor("Silo on Cattle Farm"),[]);
  assert.deepEqual(tasksFor("Grain Farm"),["Tally Ho: build 1× Grain Farm"]);
  await React.act(async()=>api.bumpIslandCheck(name,indexOf("Grain Farm"),1));
  assert.deepEqual(tasksFor("Grain Farm"),[]);
  assert.ok(Math.abs(settledLedgers(api.data,"anno1800")[name].find(r=>r.name==="Grain").net-0.8)<1e-9);
  await React.act(async()=>root.unmount());
  dom.window.close();
  console.log("Populated save defaults and live checklist verified");
}
verifyChecklist().catch(error=>{console.error(error);process.exitCode=1;});

// Tally Ho sends spare Bread to Manchester. The route can't commission a
// fifth Bakery. Recording a real fifth Bakery does change Flour demand.
const pickup={...running,
  islandPop:{...running.islandPop,[name]:{farmers:1788,workers:2618,artisans:1288}},
  islandSetups:{...running.islandSetups,[name]:{...running.islandSetups[name],
    houses:{farmers:149,workers:119,artisans:46}}},
  islandLinks:[{from:name,to:hub,good:"Bread"}]};
const bread=settledLedgers(pickup,"anno1800")[name].find(r=>r.name==="Bread");
assert.equal(bread.produced,4);
assert.equal(bread.res.toFixed(2),"3.84");
assert.equal(bread.exp[0].tpm.toFixed(2),"0.16");
assert.ok(!require("./build/lib/autotasks").taskBuildSteps(pickup,"anno1800")[name].Bakery);
const fifth={...pickup,islandChecks:{[name]:pickup.islandChecks[name].map(c=>c.t==="Bakery"?{...c,n:5}:c)}};
assert.equal(settledLedgers(fifth,"anno1800")[name].find(r=>r.name==="Flour").net.toFixed(2),"-0.58");
