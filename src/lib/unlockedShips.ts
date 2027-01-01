import type { CompanionData } from "./store";

// Sailing trades start with the Schooner. Recognise ships already in
// the fleet even on saves with incomplete population records.
export function unlockedShips(data:CompanionData) {
  const reached=(tier:string,count:number)=>data.islands.some(name=>
    Math.max(data.islandPop?.[name]?.[tier] ?? 0,
      data.islandSetups?.[name]?.growth?.peak?.[tier] ?? 0)>=count);
  const owns=(type:string)=>data.ships.some(s=>s.type?.toLowerCase()===type.toLowerCase());
  const steam=owns("Cargo Ship") || reached("engineers",500) || reached("investors",1);
  const clipper=owns("Clipper") || reached("artisans",750) || reached("engineers",1) || steam;
  return ["Schooner",...(clipper?["Clipper"]:[]),...(steam?["Cargo Ship"]:[])];
}

// Quotes compare the same remaining freight. Unverified times are provisional behind verified fits.
export function compareHulls(a:{count:number;cost:number;verified:boolean},b:typeof a) {
  return Number(b.verified)-Number(a.verified) ||
    a.count*a.cost-b.count*b.cost || a.count-b.count;
}
