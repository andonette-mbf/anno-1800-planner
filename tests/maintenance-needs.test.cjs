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
assert.deepEqual(gaps.map(g=>g.good),["Sausages"]);
assert.equal(gaps[0].short.toFixed(2),"0.16");
const tasks=gaps[0].plan.add;
assert.deepEqual(tasks.map(q=>q.t),["Tally Ho: build 1× Silo on Pig Farm","Tally Ho: build 1× Slaughterhouse"]);
assert.deepEqual(maintenanceNeeds({...data,quests:tasks}),[]);
assert.deepEqual(maintenanceNeeds(data,"Manchester"),[]);
assert.deepEqual(maintenanceNeeds({...data,islandSetups:{[name]:{...setup,purpose:undefined}}}),[]);
console.log("Current supply at a growth stop verified");
