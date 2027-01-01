// node tests/usage.test.cjs
const assert = require("node:assert/strict");
require("node:child_process").execFileSync("npx",["tsc","-p","tests/tsconfig.quests.json"],{stdio:"inherit"});
const A = require("./build/lib/autotasks");
const P = require("./build/lib/progression");
const game = "anno1800";
const save = (bakeries,mills,artisans=100) => ({
  islands:["Port"], islandRegions:{Port:"ow"}, islandPop:{Port:{farmers:1110,workers:2000,artisans}},
  islandChecks:{Port:[{t:"Bakery",done:true,n:bakeries},{t:"Flour Mill",done:true,n:mills}]},
  islandSetups:{Port:{purpose:{through:"artisans/sewing_machines"}}},popCfg:{lifestyle:true},
  islandLinks:[],islandTrade:{},ships:[],quests:[]
});
const flour = d=>A.settledLedgers(d,game).Port.find(r=>r.name==="Flour");
const two=save(2,1), three=save(3,1);
assert.equal(flour(two).fix.count,2);
assert.equal(flour(three).fix.count,2);
const task = "Port: build 2× Flour Mill";
assert(A.buildTaskPlan(two,three,game).add.some(q=>q.t===task));
assert(!A.buildTaskPlan(two,{...three,quests:[{t:task,done:false,note:A.BUILD_TASK_NOTE}]},game)?.add.some(q=>q.t===task));
assert(!A.buildTaskPlan(three,save(3,1),game)?.add.some(q=>q.t===task));
const live=flour(save(3,3));
assert.equal(live.produced,6);
assert.equal(Math.round(live.used/live.produced*100),94);
assert(!live.fix);
const trip = q=>q.t==="Port: Prepare Enbesa expedition";
const before=save(3,3,99);
assert(!P.passedUnlocks(before,game,"Port").some(trip));
assert(P.advancePopulation(before,save(3,3),game,"Port","artisans",100).quests.some(trip));
assert(A.catchUpPlan(three,game).add.some(trip));
assert(!A.catchUpPlan(save(3,3,250),game).add.some(trip));
console.log("Flour task, mill capacity and Enbesa unlock verified");
