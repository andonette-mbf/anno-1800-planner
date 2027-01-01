// Run from the repository root with node scripts/extract-construction.mjs.
// Bump pack on refresh. Only accept unambiguous regional material columns.
import { readFileSync, writeFileSync } from "node:fs";
const workforce = JSON.parse(readFileSync("src/lib/workforce-1800.json")).rows;
const pages = new Set(workforce.map(([name])=>name.replace(/:.*| \(.*$/,"").replace(/^(Bootmaker|Clockmaker|Coachmaker|Goldsmith|Jeweller)'s$/,"$1s").replace("Oil Lamps Factory","Oil Lamp Factory")));
for (const name of ["Farmer Residence","Worker Residence","Artisan Residence","Engineer Residence",
  "Investor Residence","Jornalero Residence","Obrero Residence","Artista Residence",
  "Explorer Shelter","Technician Shelter","Shepherd Residence","Elder Residence","Silo"]) pages.add(name);
const materials = ["Timber","Bricks","Wanza Timber","Mud Bricks","Steel Beams","Windows","Concrete",
  "Aluminium Profiles","Weapons","Advanced Weapons","Steam Motors"];
const regions = {"Old World":"ow","New World":"nw","The Arctic":"ar","Arctic":"ar","Enbesa":"en"};
const rows = [];
for (let i=0;i<pages.size;i+=35) {
  const titles = [...pages].slice(i,i+35);
  const url="https://anno1800.fandom.com/api.php?action=query&format=json&redirects=1&prop=revisions&rvprop=content|ids&rvslots=main&titles="+encodeURIComponent(titles.join("|"));
  const {query} = await (await fetch(url,{headers:{"User-Agent":"anno-1800-planner/1.0 (data extraction; contact via repo)"}})).json();
  for (const page of Object.values(query.pages)) {
    const rev=page.revisions?.[0];
    if (!rev) continue;
    const name=query.redirects?.find(r=>r.to===page.title)?.from ?? page.title;
    const w=rev.slots.main["*"];
    for (const tab of ["A","B","C","D"]) {
      const field=k=>new RegExp("\\|"+k+" "+tab+"[ \\t]*=[ \\t]*(.*)").exec(w)?.[1].trim() || "";
      const tier=field("Workforce Type").toLowerCase().replace(/s$/,"");
      const region=regions[field("Tab")] || workforce.find(r=>r[2].replace(/s$/,"")===tier)?.[1];
      if (!region || [1,2,3,4,5,6].some(n=>field("Material"+n+"Amount"))) continue;
      if (materials.some(m=>field(m) && !/^\d+$/.test(field(m)))) continue;
      const cost=Object.fromEntries(materials.filter(m=>Number(field(m))>0).map(m=>[m==="Concrete"?"Reinforced Concrete":m,Number(field(m))]));
      // The two starter timber buildings can be built with coins alone.
      const starter=["Lumberjack's Hut","Sawmill"].includes(name) && Number(field("Credits"))>0;
      // A blank cell is not a verified zero. Keep credits and upkeep independent.
      const credits=field("Credits"), upkeep=field("Maintenance");
      if (starter || Object.keys(cost).length) rows.push([name,region,cost,rev.revid,
        /^\d+$/.test(credits) ? Number(credits) : null,
        /^-\d+$|^0$/.test(upkeep) ? Math.abs(Number(upkeep)) : null]);
    }
  }
}
rows.sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));
if (rows.length<100) throw new Error("Incomplete construction pack");
writeFileSync("src/lib/construction-1800.json",'{"pack":2,"source":"https://anno1800.fandom.com/wiki/ · Infobox Building · page, region, materials, revision, credits, upkeep per minute","rows":[\n'+rows.map(r=>JSON.stringify(r)).join(",\n")+"\n]}\n");
