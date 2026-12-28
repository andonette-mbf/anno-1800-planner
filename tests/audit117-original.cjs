// Run after test:engine117 compiles the actual planner. No proprietary data
// in source control. The XML audit supplies the cross-checks at run time.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const eng = require('./build/engine.js');
const { JSDOM } = require('jsdom');
const out = process.argv[2];
const read = file => fs.readFileSync(path.join(out,file),'utf8');
const cases = JSON.parse(read('engine-inputs.json'));
const close = (x,y) => Math.abs(x-y) < 0.000003 * Math.max(1,Math.abs(y));
const records = [];
const goods = new Set(cases.map(r=>r.good));
goods.add('obsidian');

for (const regionFilter of [1,2]) {
  const st = {...eng.defaultStateFor('anno117'), rome:{packs:3}, regionFilter};
  function pick(good) {
    const choices = cases.filter(r=>r.good===good);
    return choices.find(r=>r.region===regionFilter) || choices[0];
  }
  function add(good,rate,acc) {
    acc[good]=(acc[good]||0)+rate;
    if(good==='obsidian') return;
    const r=pick(good);
    for(const [input,n] of Object.entries(r.inputs)) add(input,rate*n,acc);
    if(r.coal) add('coal',rate/r.rate*r.coal,acc);
  }
  for (const good of goods) {
    const r=pick(good);
    const actual=eng.compute({...st,sel:{[good]:{mode:'tpm',val:1}}}).demand;
    const expected={};
    add(good,1,expected);
    const mismatch=[...new Set([...Object.keys(actual),...Object.keys(expected)])]
      .filter(id=>!close(actual[id]||0,expected[id]||0));
    const plain=eng.effRate(st,good);
    const silo=eng.effRate({...st,silo:true},good);
    records.push({regionFilter,good,actual,expected,mismatch,plain,reference:r?.rate||0,
      silo,referenceSilo:r?.fitted?.rate??r?.rate??0});
  }
}
fs.writeFileSync(path.join(out,'engine-comparison.json'),JSON.stringify(records,null,1));
console.log('Cases',records.length,'plain rate differences',records.filter(r=>!close(r.plain,r.reference)).length,
  'chain differences',records.filter(r=>r.mismatch.length).map(r=>r.good),
  'silo differences',records.filter(r=>!close(r.silo,r.referenceSilo)).map(r=>r.good));
assert.equal(records.length,226);
assert.equal(records.filter(r=>r.mismatch.length||!close(r.plain,r.reference)||!close(r.silo,r.referenceSilo)).length,0);
const doc=new JSDOM(read('index.html'),{runScripts:'dangerously'}).window.document;
const byId=id=>doc.getElementById(id);
assert.equal(byId('rows').children.length,545);
byId('q').value='Tiranna';
byId('q').oninput();
assert.match(byId('detail').textContent,/Tyrian Purple → Pigments/);
byId('q').value='';
byId('pack').value='ash+hippodrome';
byId('pack').onchange();
assert.match(byId('detail').textContent,/Nearsighted Knapper/);
for (const option of byId('view').options) {
  byId('view').value=option.value;
  byId('view').onchange();
  assert.ok(byId('rows').children.length,option.value);
}
console.log('Viewer filters and tables passed');
