// Run with node tests/goods-overview.test.cjs.
const {execFileSync} = require("node:child_process");
const assert = require("node:assert/strict");
execFileSync("npx", ["tsc","-p","tests/tsconfig.quests.json"], {stdio:"inherit"});
const {goodsOverview,parseGoodsPlans} = require("./build/lib/goodsOverview");
const data = {
  islands:["Main","South"], islandPop:{Main:{farmers:50}}, islandChecks:{},
  islandSetups:{}, islandRegions:{Main:"ow",South:"ow"}
};
const row = (name,ledgers={}) => goodsOverview(data,ledgers).find(g=>g.name===name);
assert.equal(row("Timber").unlocked,true);
assert.equal(row("Fish").unlocked,true);
assert.equal(row("Fish").built,false);
assert.equal(row("Potatoes").unlocked,false);
data.islandSetups.Main={growth:{peak:{farmers:100}}};
assert.equal(row("Potatoes").unlocked,true);
assert.deepEqual(row("Potatoes").uses,["Input"]);
assert.deepEqual(row("Schnapps").tiers,[["Jornaleros (Hacienda quarters only)","Explorers","Technicians"],["Farmers","Workers"],[]]);
assert.deepEqual(row("Hot Sauce").tiers[0],["Jornaleros (Hacienda quarters only)","Obreros (Hacienda quarters only)"]);
assert.deepEqual(row("Atole").tiers[0],["Obreros (Hacienda quarters only)"]);
assert.deepEqual(row("Work Clothes").tiers[2],["Jornaleros"]);
assert.deepEqual(row("Soap").tiers[2],["Farmers","Engineers","Elders"]);
assert.ok(row("Work Clothes").uses.includes("Lifestyle"));
assert.ok(row("Work Clothes").uses.includes("Need"));
data.islandChecks.Main=[{t:"Fishery",done:true,n:1}];
assert.equal(row("Fish").built,true);
data.goodsPlans=parseGoodsPlans({Beer:{unlocked:true,action:"Sell",hubId:"inorth00"},Bad:{action:"Store"},Fish:{action:"invalid"}});
assert.deepEqual(Object.keys(data.goodsPlans),["Beer"]);
assert.equal(row("Beer").unlocked,true);
assert.equal(row("Beer").plan.hubId,"inorth00");
// Main made 6, used 2 and shipped 1. South received 1 but needed 1.5.
const ledgers={Main:[{name:"Fish",produced:6,used:3,net:3}],
  South:[{name:"Fish",produced:1,used:1.5,net:-0.5}]};
assert.equal(row("Fish",ledgers).balance,2.5);
assert.equal(row("Fish",ledgers).total.short,0.5);
data.islandSetups.Main.stocks={Fish:{sales:"trader",trader:5,lap:5}};
assert.equal(row("Fish",ledgers).balance,1.5);
delete data.islandSetups.Main.stocks.Fish.lap;
assert.equal(row("Fish",ledgers).balance,2.5);
assert.equal(row("Fish",ledgers).total.afterSales,undefined);
console.log("Goods overview verified");
