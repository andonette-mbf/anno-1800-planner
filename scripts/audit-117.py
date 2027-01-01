"""Rebuild the Rome audit with Python 3.9+. No game or app files are changed."""
import argparse
import csv
import hashlib
import json
from collections import Counter, defaultdict
from math import isclose
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
PINS = {
    "3.0": ("28969c3f92c1e93113bb743e66e9d321dd43fc15", "91bf043191a995451e8aa41c4f52434e82b8fb43957dab7dd47a319911533e15"),
    "5.1": ("8789d6306b7fe8a8c8cabc965092b1b7198ea1ec", "3629c3ea1f9e3c7716625aabf9c2e3e7c3a7a2bfa01b8aaf50b0a9a5a49bb4b4"),
}
ASH, HIP, DELTA = 67902, 67903, 67904
DLC = {ASH: "ash", HIP: "hippodrome", DELTA: "delta"}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("out", type=Path)
parser.add_argument("--offline", type=Path, help="Directory containing 3.0.js and 5.1.js")
args = parser.parse_args()
out = args.out
out.mkdir(parents=True, exist_ok=True)


def load(version):
    sha, digest = PINS[version]
    url = f"https://raw.githubusercontent.com/anno-mods/anno-117-calculator/{sha}/js/params.js"
    data = (args.offline / (version + ".js")).read_bytes() if args.offline else urlopen(url, timeout=45).read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected {version} source at {url}")
    return json.loads(data[data.index(b"{"):])


def dump(name, data):
    (out / (name + ".json")).write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf8")


def table(name, fields, rows):
    with (out / (name + ".csv")).open("w", newline="", encoding="utf8") as file:
        writer = csv.writer(file)
        writer.writerow(fields.split())
        writer.writerows(rows)


def label(i):
    return i.get("locaText", {}).get("english") or i["name"]


old, p = map(load, PINS)
packs = [json.loads((ROOT / f"src/lib/{k}-117.json").read_text()) for k in ("data", "items")]
assert all(pack["source"]["commit"] == PINS["3.0"][0] for pack in packs)
categories = [k for k, v in p.items() if isinstance(v, list) and v and isinstance(v[0], dict) and "dlcUnlocks" in v[0]]
assets = {i["guid"]: i for k in categories for i in p[k]}
kind = {i["guid"]: k for k in categories for i in p[k]}
assert len(assets) == sum(len(p[k]) for k in categories)
assert set(DLC) == {i["guid"] for i in p["dlcs"]}


def name(g):
    return label(assets[g]) if g in assets else f"#{g}"


def regions(i):
    return set(i.get("associatedRegions", i.get("regions", [])))


# Requirements are conjunctive within a use, alternatives across uses.
# Never propagate a DLC requirement backwards from an optional target to its owner.
gates = {g: set(i["dlcUnlocks"]) for g, i in assets.items()}
reasons = defaultdict(list)
for g, i in assets.items():
    if gates[g]:
        reasons[g].append("explicit")
    if regions(i) == {"Egyptian"} or i.get("region") == 149678:
        gates[g].add(DELTA)
        reasons[g].append("Egypt only")


def inherit(g, parents, why):
    if parents and all(x in gates for x in parents):
        common = set.intersection(*(gates[x] for x in parents))
        if common - gates[g]:
            gates[g].update(common)
            reasons[g].append(why)


residences = defaultdict(list)
uses = defaultdict(list)
for r in p["residenceBuildings"]:
    for n in r["needsList"]:
        residences[n["need"]].append(r["guid"])
        uses[n["need"]].append(gates[r["guid"]] | gates.get(n.get("requiresItem"), set()))
for n in p["needs"]:
    g = n["guid"]
    inherit(g, residences[g], "all residences")
    inherit(g, [n["needProduct"]], "needed product")
    extra = set.intersection(*uses[g]) - gates[g]
    if extra:
        gates[g].update(extra)
        reasons[g].append("all uses require expansion effect")
for f in p["factories"] + p["modules"]:
    for a in f["inputs"] + f["outputs"]:
        inherit(f["guid"], [a["product"]], "required good")
    if f["neededFertility"]:
        inherit(f["guid"], [f["neededFertility"]], "fertility")

# Reverse links let common buildings, effects and buffs keep their base uses.
owners = defaultdict(set)
edges = []
array_refs = ("buffs", "boostBuffs", "targets", "sourceGuids", "effects", "producers",
              "providedNeeds", "populationLevels", "additionalNeedsDemand", "blocksBuffs",
              "providedNeedUpgrade", "additionalWorkforces", "possibleUpgrades")
single_refs = ("additionalModule", "aqueductProductivityBuff", "heroicEffect", "functionalEffect",
               "needProduct", "populationLevel", "connectedWorkforce", "addedFertility", "neededFertility", "wonder")
nested_refs = {"inputs": ["product"], "outputs": ["product"], "maintenances": ["product"],
               "additionalOutputs": ["product"], "goodConsumptionUpgrade": ["product"],
               "replaceInputs": ["oldInput", "newInput"], "needsList": ["need", "requiresItem"],
               "localEffects": ["effect"], "dominantEffects": ["effect"], "attributeEffects": ["effect"]}


def edge(g, field, x):
    if x:
        edges.append((g, field, x))
        if field in ("buffs", "boostBuffs", "heroicEffect", "attributeEffects", "effects",
                     "localEffects", "dominantEffects", "aqueductProductivityBuff", "functionalEffect"):
            owners[x].add(g)


for g, i in assets.items():
    for key in array_refs:
        for x in i.get(key, []):
            edge(g, key, x)
    for key in single_refs:
        edge(g, key, i.get(key))
    for key, fields in nested_refs.items():
        for a in i.get(key, []):
            for field in fields:
                edge(g, key, a.get(field))
    for a in i.get("needAttributes", []) if kind[g] == "buildingBuffs" else []:
        for x in a["products"]:
            edge(g, "needAttributes", x)
    for x in i.get("replaceWorkforce", {}).values():
        edge(g, "replaceWorkforce", x)

while True:
    before = sum(map(len, gates.values()))
    for e in p["effects"]:
        inherit(e["guid"], e["sourceGuids"], "all sources")
        if not e["targetsIsAllProduction"]:
            inherit(e["guid"], e["targets"], "all effect targets")
    for g, parents in owners.items():
        if g in gates:
            inherit(g, parents, "all linked owners")
    if sum(map(len, gates.values())) == before:
        break


def group(req):
    return "+".join(DLC[x] for x in sorted(req)) or "base"


# Availability of an item is distinct from the DLC needed to use its targets.
review = {}
for g, i in assets.items():
    if gates[g] or kind[g] not in ("items", "effects", "buildingBuffs", "areaBuffs"):
        continue
    if kind[g] == "items" and not (i["buffs"] or i.get("boostBuffs") or i.get("heroicEffect")):
        review[g] = "no exported effect"
    if any(token in i["name"] for token in ("Egypt", "Greco", "DLC0")):
        review[g] = "region or DLC in internal name"
    if i.get("targets") and not any(x in gates and not gates[x] for x in i["targets"]):
        review[g] = "no resolved base target"
    if kind[g] in ("buildingBuffs", "areaBuffs") and not owners[g]:
        review[g] = "no linked owner"
    if any(gates.get(x) for x in i.get("additionalNeedsDemand", [])):
        review[g] = "expansion need"
for g, parents in owners.items():
    if g in assets and not gates[g] and parents and all(x in review or gates[x] for x in parents):
        review[g] = "no confirmed base owner"


def bucket(g):
    if g not in assets:
        return "missing"
    return "review" if g in review else group(gates[g])


def clean(i):
    result = {k: v for k, v in i.items() if k not in ("locaText", "iconPath", "boostHint")}
    result["english"] = label(i)
    if "boostHint" in i:
        result["boostHintEnglish"] = i["boostHint"].get("english")
    return result


groups = defaultdict(lambda: defaultdict(list))
for g, i in assets.items():
    groups[bucket(g)][kind[g]].append(clean(i))
for key, data in groups.items():
    dump("source-" + key, data)
dump("shared", {k: v for k, v in p.items() if k not in categories + ["icons", "texts", "languages"]})
dump("sources", PINS)
table("inventory", "type guid name group directDLC evidence regions internalName",
      ((kind[g], g, name(g), bucket(g), group(i["dlcUnlocks"]) if i["dlcUnlocks"] else "",
        review.get(g) or " + ".join(reasons[g]) or "no gate identified", "|".join(sorted(regions(i))), i["name"]) for g, i in assets.items()))
table("references", "owner ownerName ownerGroup field target targetName targetGroup",
      ((g, name(g), bucket(g), key, x, name(x), bucket(x)) for g, key, x in edges))
table("unresolved", "field target references",
      ((field, x, n) for (field, x), n in Counter((k, x) for _, k, x in edges if x not in assets).items()))
counts = {k: Counter(bucket(i["guid"]) for i in p[k]) for k in categories}
columns = sorted(groups)
table("counts", "type " + " ".join(columns) + " total",
      ([k, *(counts[k][c] for c in columns), len(p[k])] for k in categories))

# Keep every residence/need pair. A requiresItem GUID refers to an effect, including events.
rows = []
for r in p["residenceBuildings"]:
    for a in r["needsList"]:
        n = assets[a["need"]]
        effect = a.get("requiresItem")
        req = gates[r["guid"]] | gates[n["guid"]] | (gates[effect] if effect else set())
        rows.append([group(req), r["guid"], name(r["populationLevel"]), n["guid"], name(n["needProduct"]),
                     n["needCategory"], n["supplyWeight"], a["needConsumptionRate"], effect or "",
                     name(effect) if effect else "", *n["needAttributes"].values()])
        assert list(n["needAttributes"]) == list(p["needs"][0]["needAttributes"])
table("demand", "group house tier need product category weight tonsPerHouseMinute requiresEffect effect " +
      " ".join(p["needs"][0]["needAttributes"]), rows)


def amounts(entries):
    return " | ".join(f"{a['amount']} × {name(a['product'])}" for a in entries)


def production():
    for f in p["factories"]:
        assert f["cycleTime"] > 0 and len(f["outputs"]) == 1
        a = f["outputs"][0]
        yield [bucket(f["guid"]), f["guid"], label(f), "/".join(f["associatedRegions"]), name(a["product"]),
               f["cycleTime"], a["amount"] * 60 / f["cycleTime"], amounts(f["inputs"]), amounts(f["maintenances"]),
               name(f["neededFertility"]) if f["neededFertility"] else "", f.get("additionalModule", ""),
               60 / p["constants"]["fuelProductionTime"] if f["needsFuelInput"] else 0]


table("production", "group guid building region product seconds tonsPerMinute inputsPerCycle upkeep fertility module coalPerMinute", production())
table("specialists", "group guid name rarity allocation scope normalBuffs boostBuffs heroicEffect baseTargets expansionTargets reviewTargets missingTargets internalName",
      ([bucket(i["guid"]), i["guid"], label(i), i["rarity"], i["allocation"], i["effectScope"],
        str(i["buffs"]), str(i.get("boostBuffs", [])), i.get("heroicEffect", ""),
        sum(bucket(x) == "base" for x in i["targets"]),
        sum(bool(gates.get(x)) for x in i["targets"]), sum(bucket(x) == "review" for x in i["targets"]),
        sum(x not in assets for x in i["targets"]), i["name"]] for i in p["items"]))

changes = []
for k in categories:
    previous = {i["guid"]: i for i in old.get(k, [])}
    current = {i["guid"]: i for i in p[k]}
    for g in sorted(previous.keys() | current.keys()):
        a, b = previous.get(g), current.get(g)
        if not a or not b:
            changes.append([k, g, label(b or a), "added" if b else "removed", "", ""])
            continue
        for field in sorted((a.keys() | b.keys()) - {"locaText", "iconPath", "boostHint"}):
            if a.get(field) != b.get(field):
                changes.append([k, g, name(g), field, json.dumps(a.get(field)), json.dumps(b.get(field))])
        if label(a) != label(b):
            changes.append([k, g, name(g), "english", label(a), label(b)])
table("changes", "type guid name field release3 release5", changes)
print(len(assets), "records", len(edges), "references", len(rows), "residence links")

# A calculation view, separate from the source partitions. Keep unresolved
# and conditional links in references.csv and demand.csv for investigation.
def base_only(i):
    item = clean(i)
    for key in ("regions", "associatedRegions"):
        if key in item:
            item[key] = [r for r in item[key] if r != "Egyptian"]
    for key in array_refs:
        if key in item:
            item[key] = [x for x in item[key] if bucket(x) == "base"]
    for key in single_refs:
        if item.get(key) and bucket(item[key]) != "base":
            del item[key]
    for key, fields in nested_refs.items():
        if key in item:
            item[key] = [a for a in item[key] if not a.get("requiresItem")
                         and all(not a.get(field) or bucket(a[field]) == "base" for field in fields)]
    if kind[i["guid"]] == "buildingBuffs":
        item["needAttributes"] = [a for a in item["needAttributes"] if all(bucket(x) == "base" for x in a["products"])]
        if any(x and bucket(x) != "base" for x in item["replaceWorkforce"].values()):
            del item["replaceWorkforce"]
    return item


base = {k: [base_only(i) for i in p[k] if bucket(i["guid"]) == "base"] for k in categories}
base["constants"] = p["constants"]
base["needConsumptions"] = p["needConsumptions"]
dump("base", base)

# Compare each *shipped* demand path to its original record, then classify
# that same pair in 5.1. A text-only specialist description cannot do this.
pack = packs[0]
goods = {a[0]: a[1] for a in pack["_C"]["g"]}
tiers = {t["lbl"]: t for t in pack["_C"]["POP"].values()}
old_names = {i["guid"]: label(i) for i in old["products"] + old["populationLevels"]}
old_needs = {i["guid"]: i for i in old["needs"]}
audit = []
for r in old["residenceBuildings"]:
    tier = old_names[r["populationLevel"]]
    shipped = tiers[tier]
    rates = {goods[k]: v[0] for k, v in shipped["n"].items()}
    for a in r["needsList"]:
        product = old_names[old_needs[a["need"]]["needProduct"]]
        rate = a["needConsumptionRate"]
        if rate is None:
            assert product in [s["lbl"] for s in shipped["services"]]
        else:
            assert rates[product] == rate
        match, = [row for row in rows if row[1] == r["guid"] and row[3] == a["need"]]
        assert match[7] == rate
        audit.append([tier, product, rate, match[0], match[9], a["need"]])
table("planner-demand", "tier product shippedRate group requiredEffect need", audit)

# Sweep all base chains for missing producers and cycles, including module feed
# and fuel. Province-specific alternatives are checked even if never preferred.
recipes = defaultdict(list)
for f in base["factories"]:
    assert f["outputs"] and len(f["outputs"]) == 1
    recipes[f["outputs"][0]["product"]].append(f)
seen = set()


def walk(g, path):
    assert g not in path and recipes.get(g), (name(g), path)
    if g in seen:
        return
    for f in recipes[g]:
        assert len(f["inputs"]) == len(assets[f["guid"]]["inputs"])
        deps = list(f["inputs"])
        if f["needsFuelInput"]:
            deps.append({"product": p["constants"]["fuelProduct"]})
        if f.get("additionalModule"):
            deps.extend(assets[f["additionalModule"]]["inputs"])
        for dep in deps:
            walk(dep["product"], path + [g])
    seen.add(g)


for g in list(recipes):
    walk(g, [])
for r in base["residenceBuildings"]:
    for a in r["needsList"]:
        assert not a.get("requiresItem")
        if a["needConsumptionRate"] is not None:
            walk(assets[a["need"]]["needProduct"], [])
assert len(seen) == 110 and len(base["factories"]) == 140
assert all(bucket(g) != "base" for g in (145102, 145220, 145221, 152719))
assert all(not gates[x] for i in base["items"] for x in i["targets"] + i["buffs"])
assert all(i["targets"] and (i["buffs"] or i.get("boostBuffs") or i.get("heroicEffect")) for i in base["items"])
assert sum(len(r["needsList"]) for r in base["residenceBuildings"]) == 174
assert len(audit) == 191 and sum(bool(row[4]) for row in audit) == 10
assert sum(i["needsFuelInput"] for i in base["factories"]) == 28
assert sum(bool(i.get("additionalModule")) for i in base["factories"]) == 6
print("Shipped demand:", Counter((x[3], bool(x[4])) for x in audit))

# Expand merged province masks before comparing. Identical display names
# can conceal different recipes and labour/fertility requirements.
planner_rows = []
for f in old["factories"]:
    bit = {"Roman": 1, "Celtic": 2}[f["associatedRegions"][0]]
    product = old_names[f["outputs"][0]["product"]]
    candidates = [v for k, variants in pack["producers"].items() if goods[k] == product
                  for v in variants if v["region"] & bit and v["building"] == label(f)]
    v, = candidates
    inputs = [goods[key] for key in v["inputs"].split("|") if key]
    assert inputs == [old_names[x["product"]] for x in f["inputs"]]
    assert v["time"] == f["cycleTime"]
    now = assets[f["guid"]]
    assert all(now.get(k) == f.get(k) for k in ("cycleTime", "inputs", "outputs", "needsFuelInput", "additionalModule"))
    issues = [key for key, flag in [("fuel", "needsFuelInput"), ("silo", "additionalModule")]
              if bool(v.get(key)) != bool(f.get(flag))]
    planner_rows.append([bucket(f["guid"]), f["guid"], label(f), product, bit, v["time"], "|".join(issues)])
table("planner-production", "group guid building product regionBit seconds flagMismatch", planner_rows)
assert len(planner_rows) == 144
assert not any(r[-1] for r in planner_rows)


def demand(houses, rate, consumption=1, modifier=0, active=True):
    return houses * rate * consumption * (1 + modifier / 100) if active else 0


sardines, = [a for r in base["residenceBuildings"] if r["guid"] == 3087 for a in r["needsList"] if a["need"] == 2665]
rate = sardines["needConsumptionRate"]
examples = []
for houses, residents in [(100, 100), (100, 300), (50, 300)]:
    examples.append([houses, residents, demand(houses, rate), residents * tiers["Liberti"]["n"]["sardines"][0]])
assert isclose(examples[0][2], 1.785) and examples[0][2] == examples[1][2] == 2 * examples[2][2]
assert isclose(demand(100, rate, 1.25, -20), 1.785)
assert demand(100, rate, active=False) == 0
table("occupancy", "houses residents referenceTonsPerMin plannerTonsPerMin", examples)
farm = assets[2786]
silo = assets[farm["additionalModule"]]
buff, = [assets[x] for x in silo["buffs"]]
bonus, = buff["additionalOutputs"]
assert bonus["forceProductSameAsFactoryOutput"]
output = 60 / farm["cycleTime"] * (1 + buff["productivityUpgrade"] / 100)
output *= 1 + bonus["amount"] / bonus["additionalOutputCycle"]
assert isclose(output, 16 / 3) and isclose(60 / silo["cycleTime"] * silo["inputs"][0]["amount"], 0.2)
assert p["constants"] == {"fuelProductionTime": 120, "fuelProduct": 2085}
assert len(assets) == sum(len(items) for data in groups.values() for items in data.values())
print("Reference checks passed. Sheep/min with silo:", round(output, 6))

# All eight ownership combinations. Filter the residence link, not just
# the product. Horses are a base good with a Hippodrome-only consumption use.
scenarios = []
for mask in range(8):
    enabled = {g for j, g in enumerate(DLC) if mask & (1 << j)}
    eligible = {g for g in assets if gates[g] <= enabled and g not in review}
    factories = [f for f in p["factories"] if f["guid"] in eligible]
    for f in factories:
        assert all(a["product"] in eligible for a in f["inputs"] + f["outputs"])
    links = [r for r in rows if r[1] in eligible and r[3] in eligible and (not r[8] or r[8] in eligible)]
    pending = [r for r in rows if r[1] in eligible and r[3] in eligible and r[8] in review and gates[r[8]] <= enabled]
    scenarios.append([group(enabled), len(factories), len({f["outputs"][0]["product"] for f in factories}),
                      sum(i["guid"] in eligible for i in p["populationLevels"]),
                      sum(i["guid"] in eligible for i in p["items"]),
                      sum(r[7] is not None and not r[8] for r in links), sum(r[7] is None for r in links),
                      sum(bool(r[8]) for r in links), len(pending)])
    assert all((r[3] != 151737 or {ASH, DELTA} <= enabled) and (r[3] != 174983 or HIP in enabled) for r in links)
table("scenarios", "enabled factories distinctOutputs tiers specialists goodsLinks serviceLinks conditionalLinks pendingEffects", scenarios)
assert scenarios[-1][-2:] == [9, 1] and pending[0][8] == 166495
assert bucket(185162) == "delta" and assets[185164]["productivityUpgrade"] == 75
assert assets[185162]["heroicEffect"] == 185165 and assets[185165]["effectScope"] == "ObjectsInArea"

# Show the actual numerical payloads behind specialist names. Keep normal,
# enhanced and island effects separate. Follow functional effect links once
# per path, recording missing references instead of assigning a zero.
def effect_tree(g, path=()):
    if g not in assets or g in path:
        return {"guid": g, "status": "missing" if g not in assets else "cycle"}
    i = assets[g]
    result = {"group": bucket(g), **clean(i)}
    for field in ("buffs", "boostBuffs"):
        if field in i:
            result[field] = [effect_tree(x, path + (g,)) for x in i[field]]
    for field in ("heroicEffect", "functionalEffect"):
        if i.get(field):
            result[field] = effect_tree(i[field], path + (g,))
    if "targets" in i:
        result["targets"] = [{"guid": x, "name": name(x), "group": bucket(x)} for x in i["targets"]]
    return result


dump("specialist-effects", [effect_tree(i["guid"]) for i in p["items"]])
assert Counter(bucket(g) for g in assets) == {
    "base": 1013, "ash": 134, "hippodrome": 56, "delta": 408, "ash+delta": 3, "review": 59}
print("Verified all eight DLC scenarios and 227 specialist records.")
