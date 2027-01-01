// node tests/seed-chart.test.cjs
const {execFileSync}=require("node:child_process");
const assert=require("node:assert/strict");
execFileSync("npx",["tsc","-p","tests/tsconfig.quests.json"],{stdio:"inherit"});
const {shippingPlan}=require("./build/lib/shipping");
const {parseSetups}=require("./build/lib/islandSetup");
const {chartTimes,renameMappedIsland,detachSite}=require("./build/lib/seedChart");
const setups=parseSetups({
  A:{chart:{site:"L12R",laps:[
    {to:"L6",type:"Schooner",minutes:5},{to:"L6",type:"Clipper",minutes:8},
    {to:"M9R",type:"Schooner",minutes:4},{to:"M9R",type:"Clipper",minutes:15},
    {to:"eli",type:"Schooner",minutes:7},{to:"L6",type:"Cargo Ship",minutes:-3}]}},
  B:{chart:{site:"L6",laps:[]}},C:{chart:{site:"M9R",laps:[]}},
});
assert.equal(chartTimes(setups)("b","A").get("schooner"),5);
assert.equal(chartTimes(setups)("Wormways Prison","A").get("schooner"),7);
assert.equal(chartTimes(setups)("A","B").has("cargo ship"),false);
const fleet=[{name:"Wind",type:"Schooner"},{name:"Wave",type:"Clipper"}];
const plan=(patch={})=>shippingPlan({setups,board:{legs:[]},ledgers:{},fleet,
  holds:{Schooner:2,Clipper:4,"Cargo Ship":6},upkeep:{Schooner:15,Clipper:175},
  hub:"",tons:50,extraType:"Schooner",estimates:{},
  suggestions:[{from:"A",to:"B",good:"Soap",tpm:19},{from:"C",to:"A",good:"Beer",tpm:18}],...patch}).plans;
// Both runs prefer Wind on price, but Wave can carry 25 t/min to B
// and only 13.33 t/min from C. Wind must go to C to avoid an extra ship.
const [ab,ca]=plan();
assert.deepEqual([ab,ca].map(p=>p.loads.map(l=>[l.kind,l.name,l.minutes])),[[["idle","Wave",8]],[["idle","Wind",4]]]);
assert.equal(plan({fleet:[]})[0].loads[0].minutes,5);
assert.equal(plan({fleet:[],extraType:"Cargo Ship"})[0].needsEstimate,true);
const assigned=(ship,extra={})=>plan({suggestions:[],fleet:[{...fleet[0],...extra}],
  board:{legs:[{from:"B",to:"A",goods:[{good:"Soap",tpm:10,ships:["Wind"]}],
    ships:[{idx:0,...fleet[0],holds:2,...ship}]}]}})[0];
assert.equal(assigned({}).loads[0].minutes,5);
assert.equal(assigned({rt:3}).loads[0].minutes,3);
assert.equal(assigned({via:["C"]}).loads.length,0);
assert.equal(assigned({},{collection:{trader:"eli"}}).loads.length,0);
const d={islands:["A","B","C"],islandSetups:setups,islandChecks:{B:["Fish"]},islandTrade:{},
  islandPlans:{},islandPop:{},islandRegions:{B:"ow"},islandItems:{},islandCulture:{},popCfg:{},
  ships:[{from:"A",to:"B"}],islandLinks:[{from:"B",to:"A"}],quests:[{t:"B: reach 50 Farmers"}]};
const saved=renameMappedIsland(d,"B","South");
assert.equal(saved.ships[0].to,"South");
assert.equal(saved.islandLinks[0].from,"South");
assert.deepEqual(saved.islandChecks.South,["Fish"]);
assert.equal(chartTimes(saved.islandSetups)("South","A").get("schooner"),5);
assert.equal(renameMappedIsland(saved,"South","C"),saved);
assert.equal(detachSite(saved.islandSetups,"South").A.chart.laps.length,3);
console.log("Island links, timing persistence, mixed fleet competition and route exclusions passed");

// A full lap is independent of the first port, but never of stop order.
setups.B.chart.laps.push(
  {via:["L12R"],to:"eli",type:"Schooner",minutes:9},
  {via:["M9R"],to:"L12R",type:"Schooner",minutes:6}
);
const circuits=parseSetups(JSON.parse(JSON.stringify(setups)));
const read=chartTimes(circuits);
assert.equal(read("B","A",[],"Eli Bleakworth").get("schooner"),9);
assert.equal(read("A","B",["Eli Bleakworth"]).get("schooner"),9);
assert.equal(read("A","B",[],"Eli Bleakworth"),undefined);
assert.equal(read("B","A").get("schooner"),5);
assert.equal(read("B","A",["C"]).get("clipper"),undefined);
assert.equal(assigned({via:["C"]}).loads[0].minutes,6);
assert.equal(assigned({},{collection:{trader:"Eli Bleakworth"}}).loads[0].minutes,9);
assert.equal(assigned({rt:4},{collection:{trader:"Eli Bleakworth"}}).loads[0].minutes,4);
assert.equal(assigned({},{collection:{trader:"Madame Kahina"}}).loads.length,0);
assert.equal(detachSite(circuits,"C").B.chart.laps.length,1);
console.log("Ordered full-lap timings and trader stops verified");

const {pickupTask,syncPickupLinks,parsePickups}=require("./build/lib/mapPickups");
const {recordOrder}=require("./build/lib/fleetOrders");
const {collectionRoutes}=require("./build/lib/collectionRoutes");
const {routeBoard}=require("./build/lib/routes");
const stops=[{from:"B",goods:["Bricks"]},{from:"C",goods:["Steel"]}];
const task=pickupTask("Wind","Schooner",stops,"A","",fleet[0]);
assert.deepEqual(parsePickups(stops,"B","A",["Bricks"]),stops);
assert.equal(parsePickups(stops,"B","C",["Bricks"]),undefined);
const base={...d,islandLinks:[],ships:[fleet[0]]};
const live=syncPickupLinks(recordOrder(base,task,true));
assert.deepEqual(live.islandLinks,[{good:"Steel",from:"C",to:"A",mapPickup:true}]);
assert.deepEqual(syncPickupLinks(recordOrder(live,task,false)),base);
const ledgers={B:[{name:"Bricks",exp:[{to:"A",tpm:2}]}],C:[{name:"Steel",exp:[{to:"A",tpm:1}]}],A:[]};
const board=routeBoard({links:live.islandLinks,ships:live.ships,islands:d.islands,ledgers,
  holds:{Schooner:2},slotTons:50,tradeJob:"Trade route"});
const result=plan({board,ledgers,suggestions:[],fleet:live.ships});
assert.equal(result.length,1);
assert.deepEqual(result[0].loads[0].cargo.map(c=>c.good).sort(),["Bricks","Steel"]);
assert.equal(result[0].loads[0].minutes,6);
const other={...base,ships:[{name:"Regular",from:"B",to:"A",cargo:["Bricks","Steel"]}],
  islandSetups:{A:{id:"ihub0000"}},islandRegions:{A:"ow",B:"ow"}};
const overview=["Bricks","Steel"].map(name=>({name,unlocked:true,plan:{action:"Store",hubId:"ihub0000"},
  total:{entries:[{island:"B",row:{net:0,produced:3,used:1,exp:[{to:"A",tpm:2}]}}]}}));
const review=collectionRoutes(other,overview);
assert.deepEqual(review.deliveries.map(r=>r.good),["Bricks","Steel"]);
assert.deepEqual([review.routes,review.held,review.details],[[],[],[]]);
console.log("Multi-source collection, undo, and ordinary trade visibility verified");

const draft=parseSetups({...setups,B:{chart:{site:"L6",laps:[
  {via:["L12R"],to:"eli",type:"Clipper"},
  {via:["L12R"],to:"eli",type:"Schooner",minutes:0}
]}}});
assert.equal(draft.B.chart.laps.length,1);
assert.equal(chartTimes(draft)("B","A",[],"Eli Bleakworth"),undefined);
console.log("Untimed stops persist without contributing a fleet speed");

const newWorld=[{from:"St Matthew",goods:["Rum"],tons:100},{from:"St James",goods:["Cotton Fabric"],tons:100}];
assert.deepEqual(parsePickups(newWorld,"St Matthew","Rio Verde",["Rum"]),newWorld);
const collector=pickupTask("Wave","Clipper",newWorld,"Rio Verde","Isabel Sarmento").after;
const world=syncPickupLinks({ships:[collector],islands:["St Matthew","St James","Rio Verde"],islandLinks:[]});
assert.deepEqual(world.islandLinks,[{from:"St James",to:"Rio Verde",good:"Cotton Fabric",mapPickup:true}]);
assert.deepEqual(collector.cargo,["Rum"]);
