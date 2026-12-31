const assert = require("node:assert/strict");
require("node:child_process").execFileSync("npx",["tsc","-p","tests/tsconfig.quests.json"],{stdio:"inherit"});
const {arrangedImports}=require("./build/lib/arrangedImports");
const {buildTaskPlan,staleBuildTasks,catchUpPlan,BUILD_TASK_NOTE}=require("./build/lib/autotasks");
const {supplyWatch}=require("./build/lib/maintenanceNeeds");
const from="Rio Verde",to="Tally Ho",good="Cotton Fabric";
const ship={name:"Wat of God",type:"Schooner",doing:"Trade route",from,to,cargo:["Rum",good]};
const task={t:to+": ship in "+good,done:false,note:BUILD_TASK_NOTE};
const data={islands:[from,to,"St James"],islandRegions:{[from]:"nw",[to]:"ow","St James":"nw"},
  islandSetups:{},islandItems:{},islandChecks:{},islandLinks:[],ships:[],islandTrade:{},
  islandPop:{[to]:{artisans:1200}},quests:[task],popCfg:{cons:100,lifestyle:false,band:2}};
const assigned={...data,ships:[ship]};
const linked={...data,islandLinks:[{from,to,good}]};
const saved={...data,islandLinks:[{from,to,good,make:true}]};
for(const d of [assigned,linked,saved]){
  assert.ok(arrangedImports(d).has(to,good));
  assert.deepEqual(staleBuildTasks(d,"anno1800").done,[task]);
  assert.ok(buildTaskPlan(data,d,"anno1800")?.done.includes(task));
  assert.ok(!catchUpPlan({...d,quests:[]},"anno1800").add.some(q=>q.t===task.t));
  assert.ok(!supplyWatch(d).some(r=>r.island===to&&r.good===good));
}
assert.ok(buildTaskPlan({...assigned,quests:[]},{...data,quests:[]},"anno1800")?.add.some(q=>q.t===task.t));
assert.ok(!staleBuildTasks({...assigned,quests:[{...task,note:"personal"}]},"anno1800").done.length);
assert.ok(!arrangedImports({...data,ships:[{...ship,doing:"Destroyed"}]}).has(to,good));
assert.ok(!arrangedImports({...data,ships:[{...ship,from:to,to:from}]}).has(to,good));
assert.ok(arrangedImports({...data,ships:[{...ship,from:to,to:from,cargo:[],returnCargo:[good]}]}).has(to,good));
assert.ok(!arrangedImports({...data,islandLinks:[{from,to,good,tpm:0}]}).has(to,good));
const live={...assigned,islandChecks:{[to]:[{t:"Fur Dealer",done:true}]}};
assert.ok(supplyWatch(live).some(r=>r.island===to && r.good===good && r.short));
const supplied={...live,islandChecks:{...live.islandChecks,[from]:[{t:"Cotton Mill",done:true}]}};
assert.ok(!supplyWatch(supplied).some(r=>r.island===to&&r.good===good));
console.log("Assigned imports close setup tasks, without hiding real shortfalls");
const slow={...supplied,ships:[{...ship,rt:50}]};
const gap=supplyWatch(slow).find(r=>r.island===to&&r.good===good);
assert.equal(gap.net,-1);
assert.equal(gap.delayed,1);
assert.ok(!supplyWatch({...slow,ships:[...slow.ships,{...ship,name:"Other",type:"Clipper"}]}).some(r=>r.island===to&&r.good===good));
