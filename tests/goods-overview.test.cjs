// Run with node tests/goods-overview.test.cjs.
const {execFileSync} = require("node:child_process");
const assert = require("node:assert/strict");
execFileSync("npx", ["tsc","-p","tests/tsconfig.quests.json"], {stdio:"inherit"});
const {goodsOverview,parseGoodsPlans,byUnlock} = require("./build/lib/goodsOverview");
const data = {
  islands:["Main","South"], islandPop:{Main:{farmers:50}}, islandChecks:{},
  islandSetups:{}, islandRegions:{Main:"ow",South:"ow"}
};
const row = (name,ledgers={}) => goodsOverview(data,ledgers).find(g=>g.name===name);
const ordered=goodsOverview(data,{}).sort(byUnlock).map(g=>g.name);
assert.deepEqual(ordered.slice(0,7),["Wood","Timber","Fish","Potatoes","Schnapps","Wool","Work Clothes"]);
assert.ok(ordered.indexOf("Iron")<ordered.indexOf("Steel"));
assert.ok(ordered.indexOf("Steel")<ordered.indexOf("Beer"));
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

const {collectionRoutes} = require("./build/lib/collectionRoutes");
const from = "Tally Ho", hub = "Manchester";
const goods = ["Soap","Bread","Bricks","Grain","Steel","Steel Beams","Sails","Schnapps","Work Clothes"];
const plan = {hubId:"ihub000",action:"Store"};
const save = {
  islands:[from,hub],islandRegions:{[from]:"ow",[hub]:"ow"},islandPop:{},islandChecks:{},
  islandSetups:{[hub]:{id:plan.hubId},[from]:{}},ships:[],islandLinks:[],
  goodsPlans:Object.fromEntries(goods.map(name=>[name,plan]))
};
const production = (name,used=0)=>({name,produced:used+2,used,net:2});
const live = {[from]:goods.map(name=>production(name,name==="Soap"?0.617:0))};
const ideas = (...args)=>collectionRoutes(save,goodsOverview(save,live),...args).routes;
assert.equal(ideas().length,5);
{
  const direct={Beer:{action:"Sell",traderId:"isabel"}};
  assert.deepEqual(parseGoodsPlans(JSON.parse(JSON.stringify(direct))),direct);
  assert.deepEqual(parseGoodsPlans({Beer:{action:"Passive sale",traderId:"eli"},Fish:{action:"Sell",traderId:"bad"}}),
    {Beer:{action:"Passive sale"},Fish:{action:"Sell"}});
  assert.deepEqual(parseGoodsPlans({Beer:{...direct.Beer,hubId:plan.hubId}}),direct);
  const d={...save,goodsPlans:parseGoodsPlans({Soap:{...plan,action:"Sell",traderId:"isabel"}})};
  assert.equal(collectionRoutes(d,goodsOverview(d,live)).routes.length,0);
}
assert.deepEqual(ideas()[0].cargo.map(c=>c.good),["Soap","Bread"]);
for (const {good,keep} of ideas().flatMap(r=>r.cargo))
  assert.equal(keep, ["Bricks","Steel Beams"].includes(good) ? 100 : 10, good);
save.islandSetups[from].stocks={Soap:{reserve:30,sales:"none",policy:"share"}};
assert.equal(ideas()[0].cargo[0].keep,30);
delete save.islandSetups[from].stocks;
assert.equal(ideas()[0].maxLap,25);
assert.equal(ideas()[0].trader,"Eli Bleakworth");
assert.equal(ideas("Clipper").length,3);
assert.equal(ideas("Cargo Ship").length,2);
save.ships=[{type:"Clipper",name:"Free",doing:"Idle"},{type:"Clipper",name:"Busy",from, to:hub,cargo:["Grain"]}];
assert.deepEqual(ideas().map(r=>r.ship),["Free",undefined,undefined]);
assert.equal(ideas().flatMap(r=>r.cargo).length,8);
save.goodsPlans={Soap:plan,Coal:plan,"Fur Coats":plan,Fish:{action:"Sell"},Bread:{...plan,action:"Keep locally"}};
live[from].push(production("Coal"),production("Fur Coats"),production("Fish"));
assert.deepEqual(ideas().map(r=>r.trader).sort(),["Eli Bleakworth","Madame Kahina","Sir Archibald Blake"]);
save.goodsPlans={Soap:plan};
live[hub]=[{name:"Soap",produced:0,used:1,net:-1}];
assert.equal(ideas().length,0);
live[hub]=[];
live[from][0].imp=[{from:"Other",tpm:2}];
assert.equal(ideas().length,0);
delete live[from][0].imp;
save.islandSetups[from].stocks={Soap:{sales:"trader",trader:10}};
assert.equal(ideas().length,0);
save.islandSetups[from].stocks.Soap.lap=10;
assert.equal(ideas()[0].cargo[0].rate,1);
save.islandLinks=[{good:"Soap",from,to:hub}];
assert.equal(ideas().length,0);
console.log("Collection routes verified");

// Confirming one run should not hide other pickups on the same leg.
save.islandLinks=[];
save.goodsPlans={Schnapps:plan,"Work Clothes":plan,Bread:plan};
save.ships=[{name:"Schooner #1",type:"Schooner",doing:"Trade route",from,to:hub,
  cargo:["Schnapps","Work Clothes"],collection:{trader:"Eli Bleakworth",minimums:[49,45]}}];
const confirmed=collectionRoutes(save,goodsOverview(save,live));
assert.deepEqual(confirmed.routes.flatMap(r=>r.cargo.map(c=>c.good)),["Bread"]);
assert.deepEqual(confirmed.held,[]);

// One slot for Bread can handle a 25-minute circuit. Only the smaller
// ship has a verified lap below that limit on the exact overflow route.
save.goodsPlans={Bread:plan};
save.ships=[{name:"Slow",type:"Clipper"},{name:"Quick",type:"Schooner"}];
save.islandSetups[from].chart={site:"L13",laps:[
  {via:["L6"],to:"eli",type:"Clipper",minutes:30},
  {via:["L6"],to:"eli",type:"Schooner",minutes:20}
]};
save.islandSetups[hub].chart={site:"L6",laps:[]};
assert.equal(ideas()[0].ship,"Quick");
assert.equal(ideas()[0].minutes,20);
assert.equal(ideas("Schooner","kahina")[0].minutes,undefined);
console.log("Collection timing selection verified");

const {collectionReview}=require("./build/lib/collectionReview");
const running=(name,cargo)=>({name,cargo,from,to:hub,doing:"Trade route",collection:{trader:"Eli Bleakworth",minimums:[12,20]}});
const fleet={...save,ships:[running("#3",["Beer","Bricks"]),running("#5",["Steel Beams","Weapons"])],
  goodsPlans:{Beer:{action:"Sell"},Weapons:{action:"Sell"},Bricks:plan,"Steel Beams":plan}};
const reviews=collectionReview(fleet,{});
assert.deepEqual(reviews.map(r=>r.changes[0].slot),[0,1]);
assert.deepEqual(reviews.map(r=>r.patch.cargo),[["Bricks"],["Steel Beams"]]);
assert.deepEqual(reviews.map(r=>r.patch.collection.minimums),[[20],[12]]);
assert.equal(reviews[0].patch.collection.trader,"Eli Bleakworth");
assert.equal(fleet.ships[0].cargo.length,2);
assert.equal(collectionReview({...fleet,ships:reviews.map(r=>({...r.ship,...r.patch}))},{}).length,0);
assert.equal(collectionReview(fleet,{[hub]:[{name:"Beer",imp:[{from,tpm:2}],net:1}]})[0].patch,undefined);
fleet.goodsPlans.Beer={action:"Sell",hubId:plan.hubId};
fleet.goodsPlans.Weapons={action:"Keep locally",hubId:plan.hubId};
fleet.goodsPlans["Steel Beams"]={action:"Discard"};
assert.deepEqual(collectionReview(fleet,{}).map(r=>r.patch.doing),["Idle"]);
console.log("Shipping changes verified");
const {surplusTrades}=require("./build/lib/surplus");
const central={...save,islandSetups:{[hub]:{distribution:{enabled:true}}},goodsPlans:{Beer:{action:"Sell"}}};
const output={[from]:[production("Beer")]};
const passive=parseGoodsPlans({Beer:{...plan,action:"Passive sale",unlocked:true}});
assert.deepEqual(passive,{Beer:{action:"Passive sale",unlocked:true}});
assert.deepEqual(parseGoodsPlans(JSON.parse(JSON.stringify(passive))),passive);
const passiveSave={...central,goodsPlans:passive};
assert.deepEqual(surplusTrades(passiveSave,output,[]),[]);
assert.equal(surplusTrades(passiveSave,{...output,[hub]:[{name:"Beer",net:-1,imp:[{from:"Other",tpm:1}]}]},[])[0].tpm,1);
const passiveReview=collectionReview({...fleet,goodsPlans:passive},{})[0];
assert.match(passiveReview.changes[0].instruction,/passive trade/);
assert.deepEqual(passiveReview.patch.cargo,["Bricks"]);
console.log("Passive sales stay local after actual shortages are supplied");
assert.deepEqual(surplusTrades(central,output,[]),[]);
assert.equal(surplusTrades(central,{...output,[hub]:[{name:"Beer",net:-1,imp:[{from:"Other",tpm:1}]}]},[])[0].tpm,1);
assert.equal(surplusTrades({...central,goodsPlans:{}},output,[])[0].tpm,2);

const {shippingChecklist}=require("./build/lib/shippingChecklist");
const checklistSave={...save,goodsPlans:{Beer:{action:"Sell"},Weapons:{action:"Sell"}},ships:fleet.ships};
const firstList=shippingChecklist(checklistSave,{},[],()=>assert.fail());
assert.deepEqual(firstList.tasks.map(t=>t.after.cargo),[["Bricks"],["Steel Beams"]]);
const combined={...checklistSave,ships:firstList.tasks.map(t=>t.after)};
const leg={from,to:hub,ships:combined.ships.map((s,idx)=>({idx,name:s.name,holds:2,rt:10})),
  goods:["Bricks","Steel Beams"].map(good=>({good,rate:1})),unknown:[],returns:[],unsized:[],loads:[],released:[]};
const list=()=>shippingChecklist(combined,{},[leg],()=>assert.fail()).tasks;
assert.deepEqual(list().map(t=>t.after.cargo),[["Bricks","Steel Beams"],undefined]);
assert.deepEqual(list()[0].after.collection.minimums,[20,12]);
assert.equal(list()[1].after.doing,"Idle");
leg.goods[0].rate=6;
assert.equal(list().length,0);
leg.goods[0].rate=1;
combined.ships[0].collection.trader="Other";
assert.equal(list().length,0);
console.log("Shipping checklist verified");

const {inputUses}=require("./build/lib/goodsOverview");
const early=goodsOverview({...data,islandPop:{Main:{workers:150}},islandSetups:{},islandChecks:{},goodsPlans:{}},{});
const grain=inputUses("Grain",early);
assert.deepEqual(grain.outputs.map(g=>[g.name,g.unlocked]),[["Flour",true],["Malt",false]]);
assert.equal(grain.outputs[1].milestone,"500 Workers");
assert.deepEqual(grain.outputs[1].next.map(g=>g.name),["Beer"]);
assert.ok(grain.silos.includes("Pig Farm"));
assert.equal(inputUses("Wood",early).outputs.filter(g=>g.name==="Timber").length,1);
for (const g of early.filter(g=>g.uses.includes("Input"))) {
  const uses=inputUses(g.name,early);
  assert.ok(uses.outputs.length || uses.silos.length,g.name);
}
console.log("Current and future inputs verified");

// Reuse both slots only if the existing delivery can be cleared at a trader.
const pepperShip={name:"Schooner #5",type:"Schooner",doing:"Trade route",from:hub,to:from,cargo:["Red Peppers"],rt:8};
const backhaul={...save,ships:[pepperShip],goodsPlans:{Bread:plan,Soap:plan,"Red Peppers":{action:"Sell"}}};
const entries={[from]:[production("Bread"),production("Soap")],[hub]:[{...production("Red Peppers"),net:0,exp:[{to:from,tpm:2}]}]};
const pickups=()=>collectionRoutes(backhaul,goodsOverview(backhaul,entries)).routes;
assert.equal(pickups().length,1);
assert.equal(pickups()[0].returnTrader,"Sir Archibald Blake");
backhaul.goodsPlans["Red Peppers"].traderId="eli";
assert.equal(pickups()[0].returnTrader,"Eli Bleakworth");
delete backhaul.goodsPlans["Red Peppers"].traderId;
assert.equal(pickups()[0].minutes,undefined);
assert.equal(pickups()[0].maxLap,50);
const changed=shippingChecklist(backhaul,entries,[],()=>assert.fail()).tasks[0];
assert.deepEqual(changed.after.returnCargo,["Red Peppers"]);
assert.deepEqual(changed.after.cargo,["Soap","Bread"]);
assert.equal(changed.after.rt,undefined);
assert.equal(changed.after.collection.returnTrader,"Sir Archibald Blake");
assert.equal(pepperShip.rt,8);
backhaul.goodsPlans["Red Peppers"]={action:"Keep locally"};
assert.equal(pickups()[0].cargo.length,1);
assert.equal(pickups()[1].ship,undefined);
pepperShip.via=["Other"];
assert.equal(pickups()[0].ship,undefined);
console.log("Return collection slots verified");

const {deliveryCheck}=require("./build/lib/twoWay");
const pepperSource={name:"Red Peppers",net:0,exp:[{to:from,tpm:2}]};
const pepperTarget={name:"Red Peppers",net:1.6,imp:[{from:hub,tpm:2}]};
const timing=(lap)=>deliveryCheck(pepperSource,pepperTarget,hub,from,"Red Peppers",{},100,lap);
assert.equal(timing(30).required,12);
assert.equal(timing(30).status,"Delivery keeps up");
assert.equal(timing(251).status,"Delivery too slow");
const returnSave={...backhaul,ships:[{...pepperShip,via:undefined}],goodsPlans:{"Red Peppers":{action:"Sell"},Glass:plan,Windows:plan,Clay:plan}};
const loads={[from]:[pepperTarget,production("Glass"),production("Windows"),production("Clay")],[hub]:[pepperSource]};
const trip=collectionRoutes(returnSave,goodsOverview(returnSave,loads)).routes[0];
assert.deepEqual(trip.cargo.map(c=>c.good),["Glass","Windows"]);
assert.ok(Math.abs(trip.maxLap-250)<1e-6);
console.log("Two-way delivery timing verified");

// The pepper delivery clears both slots. Reserve one on the way back,
// choose a compatible extra and preserve both buyers and the timed lap.
const pinned={...changed.after,rt:12,cargo:["Glass","Windows"],
  collection:{...changed.after.collection,minimums:[19,33],permanent:["Red Peppers","Canned Food"]}};
const pinnedData={...returnSave,ships:[pinned],goodsPlans:{...returnSave.goodsPlans,
  "Canned Food":plan,Iron:plan,Coal:plan}};
const pinnedRows={...loads,[from]:[pepperTarget,production("Canned Food"),production("Iron"),production("Coal")]};
const order=shippingChecklist(pinnedData,pinnedRows,[],()=>assert.fail()).tasks;
assert.equal(order.length,1);
assert.deepEqual(order[0].after.cargo,["Canned Food","Iron"]);
assert.deepEqual(order[0].after.returnCargo,["Red Peppers"]);
assert.equal(order[0].after.collection.trader,pinned.collection.trader);
assert.equal(order[0].after.collection.returnTrader,pinned.collection.returnTrader);
assert.equal(order[0].after.rt,12);
assert.deepEqual(pinned.cargo,["Glass","Windows"]);
const {permanentPlan}=require("./build/lib/permanentCargo");
const candidates=collectionRoutes(pinnedData,goodsOverview(pinnedData,pinnedRows)).routes;
const timed=permanentPlan(pinnedData,{...pinned,rt:30},pinnedRows,candidates);
assert.deepEqual(timed.after.cargo,["Canned Food"]);
assert.equal(timed.limits[0].max,25);
assert.match(timed.warning,/Canned Food/);
const both={...pinned,collection:{...pinned.collection,permanent:["Red Peppers","Windows","Canned Food"]}};
const fixed=permanentPlan(pinnedData,both,pinnedRows,candidates);
assert.deepEqual(fixed.after.cargo,["Windows","Canned Food"]);
assert.deepEqual(fixed.after.collection.minimums,[33,10]);
assert.ok(!permanentPlan(pinnedData,both,pinnedRows,[]).after);
assert.deepEqual(collectionReview({...pinnedData,ships:[fixed.after],goodsPlans:{Windows:{action:"Discard"}}},{}),[]);
console.log("Permanent cargo and flexible return slots verified");

const {unlockedShips}=require("./build/lib/unlockedShips");
const {shippingPlan}=require("./build/lib/shipping");
const autoData={...save,ships:[],islandPop:{[from]:{artisans:750}},islandSetups:{[from]:{},[hub]:{id:plan.hubId}},
  goodsPlans:{Glass:plan,Windows:plan,Iron:plan,Wood:plan}};
const autos=unlockedShips(autoData);
assert.deepEqual(autos,["Schooner","Clipper"]);
assert.deepEqual(unlockedShips({...autoData,islandPop:{[from]:{artisans:749}}}),["Schooner"]);
assert.deepEqual(unlockedShips({...autoData,islandPop:{},islandSetups:{[from]:{growth:{peak:{artisans:800}}}}}),autos);
const rows4={[from]:Object.keys(autoData.goodsPlans).map(g=>production(g))};
const optimise=d=>collectionRoutes(d,goodsOverview(d,rows4),unlockedShips(d)).routes;
const cheapRuns=optimise(autoData);
assert.deepEqual(cheapRuns.map(r=>r.type),["Schooner","Schooner"]);
assert.match(cheapRuns[0].comparison,/30 gold.*175 gold/);
assert.equal(optimise({...autoData,ships:[{name:"Hood",type:"Clipper"}]})[0].ship,"Hood");
const timedData={...autoData,islandSetups:{[from]:{chart:{site:"L13",laps:[
  {via:["L6"],to:"eli",type:"Clipper",minutes:20},{via:["L6"],to:"eli",type:"Schooner",minutes:30}]}},
  [hub]:{id:plan.hubId,chart:{site:"L6",laps:[]}}}};
assert.deepEqual(optimise(timedData).map(r=>r.type),["Clipper"]);
const shippingInput={board:{legs:[]},ledgers:{},fleet:[],hub:"",extraType:"Schooner",newShips:autos,
  suggestions:Object.keys(autoData.goodsPlans).map(good=>({good,from,to:hub,tpm:2})),
  estimates:{[JSON.stringify([from.toLowerCase(),hub.toLowerCase()])]:"12"},holds:{Schooner:2,Clipper:4},tons:50,upkeep:{Schooner:15,Clipper:175}};
assert.equal(shippingPlan(shippingInput).plans[0].upkeepPerMinute,30);
assert.equal(shippingPlan({...shippingInput,upkeep:{Schooner:15,Clipper:25}}).plans[0].upkeepPerMinute,25);
console.log("Unlocked hulls, idle reuse, timed collections and automatic freight prices verified");

const {harbourTraffic,harbourOrders}=require("./build/lib/harbourTraffic");
const first={type:"Schooner",...running("One",["Soap","Bread"]),rt:12};
const second={type:"Schooner",...running("Two",["Schnapps","Work Clothes"]),rt:12};
const harbour={...autoData,goodsPlans:{},ships:[first,second,{name:"Hood",type:"Clipper"}]};
const exports4={[from]:[...first.cargo,...second.cargo].map(name=>({name,exp:[{to:hub,tpm:2}]}))};
const traffic=(d=harbour)=>harbourTraffic(d,exports4);
const swap=traffic();
assert.equal(swap.visits,10);
assert.equal(swap.minLap,6);
assert.equal(swap.maxLap,25);
const planSwap=harbourOrders(swap,()=>assert.fail());
assert.equal(planSwap[0].after.name,"Hood");
assert.deepEqual(planSwap[0].after.collection.minimums,[12,20,12,20]);
assert.deepEqual(planSwap[0].after.cargo,["Soap","Bread","Schnapps","Work Clothes"]);
assert.ok(planSwap.slice(1).every(o=>o.after.doing==="Idle" && !o.after.rt && !o.after.cargo && !o.after.collection));
assert.equal(traffic({...harbour,ships:[first,second]}).idle,undefined);
for (const change of [{rt:undefined},{a7sRoute:"game"},{returnCargo:["Red Peppers"]},{via:["Other"]},
    {collection:{...first.collection,permanent:["Soap"]}},{collection:{...first.collection,trader:"Sir Archibald Blake"}}])
  assert.equal(traffic({...harbour,ships:[{...first,...change},second]}),undefined);
const measuredTraffic=minutes=>traffic({...harbour,islandSetups:{...timedData.islandSetups,
  [from]:{chart:{site:"L13",laps:[{via:["L6"],to:"eli",type:"Clipper",minutes}]}}}});
assert.equal(measuredTraffic(6),undefined);
assert.equal(measuredTraffic(26),undefined);
assert.equal(measuredTraffic(12).saved,5);
console.log("Harbour visits, slot limits and protected routes verified");

const {editableCollection,editCollection}=require("./build/lib/collectionEdit");
const edit=(names,target,reserves={},trader="Eli Bleakworth")=>
  editCollection(harbour,exports4,names,target,trader,reserves,type=>type+" #9");
const moved=edit(["One"],"idle:Hood");
assert.equal(moved.tasks.length,2);
assert.equal(moved.tasks[0].after.name,"Hood");
assert.equal(moved.tasks[0].after.rt,undefined);
assert.equal(moved.tasks[1].after.doing,"Idle");
const mergedRoutes=edit(["One","Two"],"new:Clipper",{Soap:"45"});
assert.equal(mergedRoutes.tasks.length,3);
assert.deepEqual(mergedRoutes.tasks[0].after.collection.minimums,[45,20,12,20]);
assert.equal(mergedRoutes.tasks[0].after.name,"Clipper #9");
assert.equal(mergedRoutes.maxLap,25);
assert.equal(first.collection.minimums[0],12);
assert.ok(edit(["One","Two"],"new:Schooner").error);
assert.ok(edit(["One"],"new:Cargo Ship").error);
assert.ok(edit(["One"],"keep:Two").error);
assert.ok(edit(["One"],"keep:One").error);
assert.ok(edit(["One"],"keep:One",{Soap:"-1"}).error);
const sameHull=edit(["One"],"keep:One",{Soap:"30"});
assert.equal(sameHull.tasks.length,1);
assert.equal(sameHull.tasks[0].after.rt,12);
assert.equal(edit(["One"],"keep:One",{},"Sir Archibald Blake").tasks[0].after.rt,undefined);
assert.equal(editableCollection(pinned),false);
assert.ok(editCollection({...harbour,ships:[first,{...second,to:"Other"}]},exports4,
  ["One","Two"],"new:Clipper","Eli Bleakworth",{},()=>assert.fail()).error);
console.log("Collection editing, safe transfers, merges and timing resets verified");

const {cargoBoard,moveSlot,cargoOrders}=require("./build/lib/cargoMoves");
const moveFleet={...autoData,ships:[{...pinned,collection:{...pinned.collection,permanent:["Red Peppers"]}},
  {name:"Hood",type:"Clipper"}],goodsPlans:{"Canned Food":plan,Coal:plan}};
const moves=cargoBoard(moveFleet,pinnedRows,from,hub);
const food=[0,moves.rows[0].findIndex(p=>p.good==="Canned Food")];
assert.ok(food[1]>=0);
const replaced=moveSlot(moves.rows,food,[1,0]);
assert.match(cargoOrders(moves,replaced).error,/Glass/);
const completed=moveSlot(replaced,food,[2,0]);
const assignments=cargoOrders(moves,completed).tasks;
assert.equal(assignments.length,2);
assert.equal(assignments[0].after.name,"Hood");
assert.deepEqual(assignments[0].after.cargo,["Glass"]);
assert.deepEqual(assignments[0].after.collection.minimums,[19]);
assert.deepEqual(assignments[1].after.cargo,["Canned Food","Windows"]);
assert.deepEqual(assignments[1].after.collection.minimums,[10,33]);
assert.deepEqual(assignments[1].after.returnCargo,["Red Peppers"]);
assert.equal(assignments[1].after.collection.returnTrader,"Sir Archibald Blake");
assert.deepEqual(assignments[1].after.collection.permanent,["Red Peppers"]);
assert.deepEqual(moveSlot(moveSlot(moves.rows,[1,0],[2,0]),food,[1,0]),completed);
const protectedSlots=cargoBoard({...moveFleet,ships:[both]},pinnedRows,from,hub).rows;
assert.equal(moveSlot(protectedSlots,[1,1],[1,0]),protectedSlots);
assert.ok(!cargoBoard({...moveFleet,islandSetups:{...moveFleet.islandSetups,[from]:{keepLocal:["Coal"]}}},
  pinnedRows,from,hub).rows[0].some(p=>p.good==="Coal"));
console.log("Individual moves, protected outbound cargo and local-only goods verified");

const {pickupReview}=require("./build/lib/pickupReview");
const lex={name:"Lexington",type:"Clipper",doing:"Trade route",from,to:hub,
  cargo:["Schnapps","Work Clothes","Grain","Steel"],collection:{trader:"Eli Bleakworth",minimums:[50,46,25,7]}};
const lowData={...autoData,goodsPlans:{...save.goodsPlans,Coal:plan},ships:[lex,{name:"Hood",type:"Clipper"}],
  islandSetups:{[from]:{},[hub]:{id:plan.hubId,stocks:{"Work Clothes":{stock:325,sales:"none"}}}}};
const outgoing=(name,produced,tpm)=>({name,produced,used:produced,net:0,exp:[{to:hub,tpm}]});
const lowLedger={[from]:[outgoing("Grain",14,0),outgoing("Work Clothes",12,.031),outgoing("Steel",6,1.333),production("Coal")],
  [hub]:[{name:"Work Clothes",produced:2.031,used:.738,net:1.293,imp:[{from,tpm:.031}]}]};
const lowPlan=shippingChecklist(lowData,lowLedger,[],()=>assert.fail());
assert.deepEqual(lowPlan.pickups.map(i=>i.good),["Grain","Work Clothes"]);
assert.equal(lowPlan.pickups[1].hubOutput,2);
assert.equal(lowPlan.pickups[1].hubStock,325);
assert.equal(lowPlan.pickups[1].replacement,undefined);
assert.equal(lowPlan.tasks.length,1);
assert.deepEqual(lowPlan.tasks[0].after.cargo,["Schnapps","Work Clothes","Coal","Steel"]);
assert.deepEqual(lowPlan.tasks[0].after.collection.minimums,[50,46,10,7]);
assert.equal(lowPlan.tasks[0].after.collection.trader,"Eli Bleakworth");
const lowRoutes=collectionRoutes(lowData,goodsOverview(lowData,lowLedger)).routes;
const examine=(ship,ledger=lowLedger)=>pickupReview({...lowData,ships:[ship]},ledger,lowRoutes)[0];
assert.equal(examine({...lex,rt:26}).replacement,undefined);
assert.equal(examine({...lex,collection:{...lex.collection,permanent:["Grain"]}}).replacement,undefined);
assert.equal(examine(lex,{...lowLedger,[hub]:[{name:"Grain",net:-1,produced:0,used:1}]}).replacement,undefined);
const stocked=pickupReview({...lowData,islandSetups:{...lowData.islandSetups,[from]:{stocks:{Grain:{stock:60}}}}},lowLedger,lowRoutes);
assert.equal(stocked[0].ready,35);
assert.equal(stocked[0].task,undefined);
assert.equal(stocked[1].replacement.good,"Coal");
assert.deepEqual(lex.cargo,["Schnapps","Work Clothes","Grain","Steel"]);
console.log("Collection surplus, warehouse stock, slot replacements and hub production verified");

const {beforeShipping}=require("./build/lib/beforeShipping");
assert.equal(beforeShipping(outgoing("Steel Beams",4/3,4/3)).spare,4/3);
assert.equal(beforeShipping(outgoing("Grain",14,0)).spare,0);
assert.equal(beforeShipping(outgoing("Glass",4,1)).spare,1);
assert.equal(beforeShipping(lowLedger[hub][0]).spare,1.262);
assert.deepEqual(beforeShipping({name:"Wood",produced:13,used:12,net:1,
  imp:[{from:"A",tpm:2}],exp:[{to:"B",tpm:3},{to:"C",tpm:1}],dockIn:1,dockOut:2}),
  {made:10,used:6,incoming:3,outgoing:6,spare:4});
const glassLedger={[from]:[outgoing("Glass",4,1)],[hub]:[{name:"Glass",produced:1,used:0,net:1,imp:[{from,tpm:1}]}]};
const glassReport=goodsOverview(save,glassLedger).find(g=>g.name==="Glass");
assert.equal(glassReport.local.find(r=>r.island===from).spare,1);
assert.equal(glassReport.local.find(r=>r.island===hub).spare,0);
assert.equal(glassReport.balance,1);
console.log("Before-shipping figures exclude route and Docklands imports and exports");

const warehouse={...lowData,islandSetups:{...lowData.islandSetups,[hub]:{...lowData.islandSetups[hub],responsibilities:["hub"]}}};
const {distributionPorts}=require("./build/lib/distributionPorts");
assert.ok(distributionPorts({...warehouse,goodsPlans:{},ships:[]}).has(hub));
const noGrain={...lowLedger,[from]:lowLedger[from].filter(r=>r.name!=="Grain")};
const warehousePlan=shippingChecklist(warehouse,noGrain,[],()=>assert.fail());
assert.equal(warehousePlan.tasks.length,0);
assert.deepEqual(warehousePlan.optional[0].after.cargo,["Coal"]);
assert.equal(warehousePlan.pickups[0].task,undefined);
assert.equal(warehousePlan.pickups[0].hubStock,325);
assert.equal(warehousePlan.pickups[0].rate,.031);
assert.equal(shippingChecklist(warehouse,lowLedger,[],()=>assert.fail()).tasks[0].after.cargo[2],"Coal");
console.log("Distribution stock stays on its ship and optional pickups are separate from the checklist");

{
  const {goodsDecisions}=require("./build/lib/goodsDecisions");
  const {distributionStrategy}=require("./build/lib/distributionStrategy");
  const {destination:port}=require("./build/lib/distribution");
  const d={...save,islands:["Manola","Rio Verde","Manchester"],ships:[],islandLinks:[],
    islandSetups:{"Rio Verde":{id:"rio"},Manchester:{id:"manc",distribution:{enabled:true}}},
    islandRegions:{Manola:"nw","Rio Verde":"nw",Manchester:"ow"},
    goodsPlans:{Ponchos:{action:"Store",hubId:"rio"},Beer:{action:"Sell",traderId:"isabel"},Fish:{action:"Passive sale"}}};
  const ledger={Manola:["Beer","Fish","Ponchos"].map(g=>production(g))};
  const decisions=()=>goodsDecisions(d,goodsOverview(d,ledger));
  assert.equal(port(d,"Ponchos"),"Rio Verde");
  const offers=surplusTrades(d,ledger,[]);
  assert.deepEqual(offers.map(l=>[l.good,l.to,l.tpm]),[["Ponchos","Rio Verde",2]]);
  assert.equal(distributionStrategy(d,ledger,{legs:[]},offers).recommended[0].to,"Rio Verde");
  assert(decisions().some(g=>g.label==="Passive sale · Manola"));
  assert(decisions().some(g=>g.label==="Collect · Manola → Rio Verde"));
  d.ships=[{name:"Seller",from:"Manola",to:"El Puerto",doing:"Trade route",cargo:["Beer"]},
    {name:"Pickup",from:"St Matthew",to:"Rio Verde",doing:"Trade route",collection:{pickups:[{from:"Manola",goods:["Ponchos"]}]}}];
  assert(decisions().some(g=>g.label.includes("Seller assigned")));
  assert(!decisions().some(g=>g.label.startsWith("Direct sale")||g.label.startsWith("Collect")));
  ledger.Manchester=[{name:"Fish",net:-1,used:1,produced:0}];
  assert(!decisions().some(g=>g.label.startsWith("Passive sale")));
  assert.match(decisions().find(g=>g.label.startsWith("Cover demand")).items[0],/Manchester 1 t\/min short/);
  delete d.islandSetups.Manchester.distribution;
  assert.equal(surplusTrades(d,ledger,[]).find(x=>x.good==="Ponchos").to,"Rio Verde");
  delete d.islandSetups["Rio Verde"];
  assert.equal(port(d,"Ponchos"),undefined);
  console.log("Goods decisions, specific hubs, passive sales and existing ships verified");
}
