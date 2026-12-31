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
assert.deepEqual(tasks.map(q=>q.t),["Tally Ho: build 1× Silo on Pig Farm","Tally Ho: build 1× Slaughterhouse"]);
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
