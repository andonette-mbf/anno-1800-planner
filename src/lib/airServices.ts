import { airshipClasses } from "./games";
import { commuteName, running } from "./islandSetup";
import type { CompanionData, ShipItem } from "./store";

export const airshipType=(type?:string)=>!!type && ["Airship",...airshipClasses].some(n=>
  n.toLowerCase()===type.trim().replace(/ \(Armed\)$/i,"").toLowerCase());

export function facilities(region:string) {
  if (!["ow","ct","nw","ar"].includes(region)) return [];
  return ["Post Office",...(region==="ar" ? [] : ["Post Box"]),"Airship platform","Airmail Module",
    ...(region==="ar" ? [] : ["Item Transfer",commuteName(region)]),
    "Airship Hangar"];
}

export function mailType(from:string,to:string) {
  if (!facilities(from).length || !facilities(to).length) return;
  const session=(r:string)=>r==="ct" ? "ow" : r;
  return session(from)===session(to) ? "Regional Mail" : "Overseas Mail";
}

export function mailFlight(d:Pick<CompanionData,"islandRegions"|"islandChecks">,s:ShipItem) {
  if (!airshipType(s.type)) return "Local Mail needs an airship.";
  const {from,to}=s;
  if (!from || !to || from===to) return "Choose two different islands for mail.";
  const type=mailType(d.islandRegions[from],d.islandRegions[to]);
  if (!type) return "Check the mail regions. Enbesa has no mail service.";
  if (s.via?.length) return "Mail unloads completely at the first delivery. Check each leg separately.";
  const missing:string[]=[];
  for (const island of [from,to]) {
    const items=d.islandChecks[island] ?? [];
    if (island===from && !running(items,"Post Office") && !running(items,"Post Box"))
      missing.push(island+" · Post Office or Post Box");
    for (const t of ["Airship platform","Airmail Module"]) if (!running(items,t)) missing.push(island+" · "+t);
  }
  return type+" at "+to+(missing.length ? ". Check "+missing.join(", ") : ". Check local mail surplus before loading.");
}

// Ubisoft's Empire of the Skies gate is on one settlement, never a pooled
// workforce. The building stages have their own temporary staffing costs.
export function hangarUnlocked(d:Pick<CompanionData,"islands"|"islandRegions"|"islandPop"|"islandSetups">) {
  return d.islands.some(n=>d.islandRegions?.[n]==="nw" &&
    Math.max(d.islandPop?.[n]?.obreros ?? 0,d.islandSetups?.[n]?.growth?.peak?.obreros ?? 0)>=250);
}

// https://anno.city/how-much-does-a-rigid-airship-hanger-cost-to-build-surprise-its-a-lot
export const hangarStages=[
  {phase:"Foundation",materials:"50,000 coins · 30 Timber · 10 Bricks · 10 Aluminium Profiles",workers:0},
  {phase:"Structure",materials:"50 Timber · 50 Bricks",workers:550},
  {phase:"Third phase",materials:"30 Bricks · 40 Aluminium Profiles",workers:600},
  {phase:"Final phase",materials:"40 Aluminium Profiles · 50 Sails",workers:250},
];
