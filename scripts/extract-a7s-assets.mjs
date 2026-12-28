// Offline GUID joins for .a7s. Only public asset labels are inputs.
import { readFileSync, writeFileSync } from "node:fs";
const assetsRev = "da83cd72dfed496abd7f2cca8eb8ddc6227396dc";
const calcRev = "61ab6df27af3338a01fde759dd51d4c795ed73c2";
const get = async url => {
  const response = await fetch("https://raw.githubusercontent.com/" + url);
  if (!response.ok) throw Error(response.statusText);
  return response.text();
};
const assets = JSON.parse(await get("anno-mods/vscode-anno/" + assetsRev + "/generated/assets.json"));
const calc = JSON.parse((await get("NiHoel/Anno1800Calculator/" + calcRev + "/js/params.js")).split("window.params=")[1]);
const pack = file => JSON.parse(readFileSync("src/lib/" + file + ".json", "utf8"));
const items = pack("items-1800").sockets.flatMap(s => s.items.map(i => i.n));
const goods = pack("data")._C.g.map(row => row[1]);
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function canonical(name, names) {
  const match = names.filter(n => name.endsWith("[..]") ?
    norm(n).startsWith(norm(name)) : norm(n) === norm(name));
  return match.length === 1 ? match[0] : name;
}
const hulls = { 103108: "Clipper" }, products = {}, equipment = {};
for (const [id, { template, english }] of Object.entries(assets)) {
  if (!english) continue;
  if (/^(WarShip|TradeShip|TradeShipPermit|AirShip|WarAirShip|DivingBellShip)$/.test(template))
    hulls[id] = english.replace(/^The Great Eastern$/, "Great Eastern");
  if (template === "Product") products[id] = canonical(english, goods);
  if (/^(GuildhouseItem|TownhallItem|HarborOfficeItem|ShipSpecialist|VehicleItem|ItemSpecialAction|ActiveItem)$/.test(template))
    equipment[id] = canonical(english, items);
}
for (const item of [...calc.items, ...calc.residenceEffects]) {
  if (item.name && items.includes(item.name)) equipment[item.guid] = item.name;
}
for (const item of calc.products) if (item.name) products[item.guid] = canonical(item.name, goods);
// The tracker uses the plural while the save labels use the singular.
products[118728] = "Lobsters";
writeFileSync("src/lib/a7s-assets.json", JSON.stringify({ assetsRev, calcRev, hulls, products, equipment }, null, 1) + "\n");
