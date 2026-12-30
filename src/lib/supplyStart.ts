import { POP } from "./data";
import { empirePop } from "./lifestyle";
import { firstSettlement, growthStep } from "./progression";
import unlocks from "./unlocks-1800.json";
import { depositRoom } from "./fertility";
import { islandPaused } from "./islandSetup";
import { lineInputs, type LedgerRow } from "./ledger";
import { localBuilding, requiredImports } from "./localSupply";
import { protectedStock } from "./stock";
import type { CompanionData } from "./store";
import { buildStaffing, poolWorkforce } from "./workforce";

type Ledgers = Record<string, LedgerRow[]>;

const gates = unlocks as [string,number,string,number][];
function prerequisite(d: CompanionData, island: string, building: string) {
  const setup = d.islandSetups[island];
  const staff = buildStaffing(d,island,building,1,"anno1800");
  const populated = Object.values(d.islandPop[island] ?? {}).some(n=>n>0);
  const shared = poolWorkforce(d,island,"anno1800");
  if (!shared && setup?.role!=="industry" && !setup?.hold) {
    const first = growthStep(d,"anno1800",island);
    if (first && firstSettlement(d,island,{...first,done:false})) return first.t;
  }
  if (!populated && !shared && !(staff && staff.have && !staff.extra))
    return `Settle ${island}`;
  const empire = empirePop(d.islandPop);
  const required = gates.filter(([, , b])=>b===building);
  if (building.startsWith("Hacienda")) required.push(["obreros",1,building,0]);
  if (required.length && !required.some(([tier,n])=>(empire[tier]??0)>=Math.max(1,n))) {
    const [tier,n] = required[0];
    return `Reach ${Math.max(1,n)} ${POP[tier]?.lbl ?? tier} to unlock ${building}`;
  }
  if (staff?.extra) return staff;
}

// Production and ready-to-export stock are independent ways to supply a
// shipment. An empty link or a future construction plan provides neither.
export function startSupply(d: CompanionData, rows: Ledgers, to: string, good: string) {
  const row = (n:string, product:string) => rows[n]?.find(r=>r.name===product);
  const stock = (n:string, product:string) => {
    const s = d.islandSetups[n]?.stocks?.[product];
    return s && s.policy !== "local" && (s.stock ?? 0) > protectedStock(s);
  };
  const eligible = d.islands.filter(n=>n!==to && !d.islandSetups[n]?.keepLocal?.includes(good));
  if (eligible.some(n=>stock(n,good) || (row(n,good)?.produced ?? 0)>1e-9)) return;

  const sites = eligible.flatMap(name=>{
    const setup = d.islandSetups[name];
    if (islandPaused(setup) || requiredImports(d,name).includes(good)) return [];
    const checks = d.islandChecks[name] ?? [];
    const built = (b:string) => checks.some(c=>c.done && c.t.toLowerCase()===b.toLowerCase());
    const factory = localBuilding(d,name,good);
    if (!factory || built(factory)) return [];
    const room = depositRoom("anno1800",d.islandItems[name],checks);
    if (room?.[factory.toLowerCase()]===0 && good!=="Coal") return [];

    // Start with the first missing ingredient that can be made on site.
    // Imported inputs and their own tasks remain separate.
    const seen = new Set<string>();
    function first(b:string):string | undefined {
      if (seen.has(b)) return;
      seen.add(b);
      if (b.startsWith("Hacienda ") && !built("Hacienda")) return "Hacienda";
      for (const input of lineInputs(b)) {
        if ((row(name,input)?.produced ?? 0)>0 || stock(name,input)) continue;
        const source = b.startsWith("Hacienda ") && input==="Spices" ?
          "Hacienda Spice Farm" : localBuilding(d,name,input);
        if (!source || requiredImports(d,name).includes(input) || built(source) ||
          room?.[source.toLowerCase()]===0) continue;
        const next = first(source);
        if (next) return next;
      }
      return b;
    }
    const building = first(factory);
    if (!building) return [];
    const gate = prerequisite(d,name,building);
    const staffing = typeof gate === "object" ? gate : undefined;
    const wait = staffing ? `${name} needs ${staffing.extra} more ${staffing.label}` :
      typeof gate === "string" ? gate : undefined;
    const staff = buildStaffing(d,name,building,1,"anno1800");
    const free = staff ? staff.have - staff.employed - staff.jobs : 0;
    const started = factory.startsWith("Hacienda ") && built("Hacienda");
    const linked = d.islandLinks.some(l=>l.from===name && l.to===to && l.good===good);
    const reason = wait || (started ? "Hacienda already built" : setup?.hold ? "Maintenance" :
      free < 0 ? "Needs more "+staff!.label : staff ? "Workers available" : "Can produce here");
    return [{name, building, wait, staffing, reason, linked, started, free, hold:!!setup?.hold}];
  }).sort((a,b)=>Number(!!a.wait)-Number(!!b.wait) || Number(b.linked)-Number(a.linked) || Number(b.started)-Number(a.started) ||
    Number(a.hold)-Number(b.hold) || b.free-a.free);
  // A first production line serves every destination requesting this good.
  const preferred = d.islandSetups[to]?.buildOn?.[good] ??
    d.islands.map(n=>d.islandSetups[n]?.buildOn?.[good]).find(Boolean);
  const selected = sites.find(s=>s.name===preferred) ?? sites[0];
  // A shortage affects staffing, but an unlocked building can still be built.
  if (selected?.wait && !selected.staffing) return {wait:selected.wait, title:selected.wait, site:undefined};
  if (!selected) return {title:`Find a source of ${good}`, site:undefined};
  const {building, name:from} = selected;
  const title = "Build " + (/^[aeiou]/i.test(building) ? "an " : "a ") + building;
  return {title, wait:selected.wait, site:{from,building,sites:sites.filter(s=>!s.wait || s.staffing),step:{count:1,newSilos:undefined}}};
}
