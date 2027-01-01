"""Offline audit of the Anno 117 Steam XML export. See ROME-XML-AUDIT.md."""

import argparse
import csv
import hashlib
import json
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from functools import lru_cache
from itertools import product
from math import isclose
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("xml", type=Path, help="Extracted config.rda directory")
parser.add_argument("reference", type=Path, help="5.1 params.js or its JSON object")
parser.add_argument("out", type=Path, help="Fresh output directory")
args = parser.parse_args()
out = args.out
out.mkdir(parents=True, exist_ok=True)
tables = {}
checks, differences = Counter(), []


def table(filename, columns, rows):
    columns = columns.split()
    rows = list(rows)
    assert all(len(row) == len(columns) for row in rows), filename
    with (out / (filename + ".csv")).open("w", newline="", encoding="utf8") as f:
        w = csv.writer(f)
        w.writerow(columns)
        w.writerows(rows)
    tables[filename] = len(rows)


def dump(filename, obj):
    (out / (filename + ".json")).write_text(
        json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf8"
    )


def check(field, g, actual, ref):
    checks[field] += 1
    if actual != ref:
        differences.append([field, g, name(g), json.dumps(actual), json.dumps(ref)])


def ints(node, path):
    return [int(x.text) for x in node.findall(path) if x.text]


def num(node, path, default=0):
    t = node.findtext(path)
    return float(t) if t else default


def xml(node):
    return ET.tostring(node, encoding="unicode").strip() if node is not None else ""


def flat(node, key=""):
    """Preserve repeated rows and pair each numeric value with its own Percental flag."""
    if not len(node):
        if node.text and node.text.strip():
            yield key, node.text.strip()
        return
    counts = Counter(i.tag for i in node)
    index = Counter()
    for child in node:
        k = child.tag
        index[k] += 1
        suffix = f"[{index[k]}]" if counts[k] > 1 else ""
        yield from flat(child, (key + "/" if key else "") + k + suffix)


hashes = {}


def load(file):
    data = file.read_bytes()
    hashes[file.name] = hashlib.sha256(data).hexdigest()
    return data


doc, props, templates, locale = [
    ET.fromstring(load(args.xml / (k + ".xml")))
    for k in ("assets", "properties", "templates", "texts_english")
]
data = load(args.reference)
p = json.loads(data[data.index(b"{") :])
assert hashes[args.reference.name] in (
    "54471e502effac3497f98815b946a3d8da3cfd909789a832c599a2cb6a108e07",
    "3629c3ea1f9e3c7716625aabf9c2e3e7c3a7a2bfa01b8aaf50b0a9a5a49bb4b4",
)
dump("fingerprints", hashes)
texts = {x.findtext("LineId"): x.findtext("Text") for x in locale.findall("Texts/Text")}
defaults = {x.tag: x for x in props.findall(".//DefaultValues/*")}
tpl = {
    t.findtext("Name"): t.find("Properties")
    for t in templates.findall(".//Template")
    if t.find("Properties") is not None
}
nodes = doc.findall(".//Assets/Asset")
assets = {int(i.findtext("Values/Standard/GUID")): i for i in nodes}
assert len(assets) == len(nodes) == 42424
values = {g: i.find("Values") for g, i in assets.items()}
parents = {
    g: int(i.findtext("BaseAssetGUID")) for g, i in assets.items() if i.find("BaseAssetGUID") is not None
}
ref = {
    i["guid"]: i
    for group in p.values()
    if isinstance(group, list)
    for i in group
    if isinstance(i, dict) and "dlcUnlocks" in i
}
assert len(ref) == 1673 and ref.keys() <= assets.keys()


@lru_cache(None)
def lineage(g):
    path = [g]
    while g in parents:
        g = parents[g]
        assert g in assets and g not in path
        path.append(g)
    return tuple(path)


def kind(g):
    return assets[lineage(g)[-1]].findtext("Template")


def field(g, path, fallback=""):
    """Scalar override order. Repeated vectors are read separately, never flattened into scalars."""
    assert "/Item/" not in path and "[" not in path, path
    for i in lineage(g):
        v = values[i].findtext(path)
        if v:
            return v
    base = tpl.get(kind(g))
    if base is not None and base.findtext(path):
        return base.findtext(path)
    tag, _, rest = path.partition("/")
    if rest and tag in defaults:
        return defaults[tag].findtext(rest) or fallback
    return fallback


def internal(g):
    return values[g].findtext("Standard/Name") or ""


@lru_cache(None)
def name(g):
    if g not in values:
        return str(g)
    return (
        texts.get(field(g, "Text/OasisId"))
        or texts.get(field(g, "Tech/TechName"))
        or texts.get(field(g, "Patron/PatronName"))
        or internal(g)
        or str(g)
    ).strip()


# Physical package and gameplay requirements are separate dimensions.
packs = {
    67902: "ash",
    67903: "hippodrome",
    67904: "delta",
    67901: "year1",
    93584: "preorder",
    67906: "mosaic",
    67907: "bloom",
    67908: "kassandra",
}
group_ids = {
    x.findtext("DLCGroup"): int(x.findtext("DLC")) for x in values[410027].findall("DlcController/Dlcs/Item")
}
assert set(group_ids.values()) == set(packs)
physical = {}
for node in doc.iter("Group"):
    if node.findtext("GUID") in group_ids:
        for i in node.findall(".//Assets/Asset"):
            g = int(i.findtext("Values/Standard/GUID"))
            assert g not in physical
            physical[g] = packs[group_ids[node.findtext("GUID")]]
for g in assets:
    physical.setdefault(g, "base")
table(
    "assets",
    "id package template parent name internal",
    ([g, physical[g], kind(g), parents.get(g, ""), name(g), internal(g)] for g in assets),
)
table(
    "packages",
    "package product group name records",
    (
        [["base", "", "", "Outside DLC groups", Counter(physical.values())["base"]]]
        + [[packs[g], g, k, name(g), Counter(physical.values())[packs[g]]] for k, g in group_ids.items()]
    ),
)


@lru_cache(None)
def expand(g):
    if g not in assets or kind(g) != "AssetPool":
        return (g,)
    # An inherited pool with no own list uses the parent's list.
    for i in lineage(g):
        entries = values[i].findall("AssetPool/AssetList/Item")
        if entries:
            assert not any(e.find("VectorElement") is not None for e in entries), g
            return tuple(sorted({j for e in entries for j in expand(int(e.findtext("Asset")))}))
    return ()


def targets(g):
    v = values[g]
    include = {i for x in ints(v, "Effect/Targets/Item/GUID") for i in expand(x)}
    exclude = {i for x in ints(v, "Effect/ExcludeFromTargets/Item/GUID") for i in expand(x)}
    return sorted(include - exclude)


def buffs(g):
    return ints(values[g], "Effect/Buffs/Item/GUID")


def boosted(g):
    return ints(values[g], "ItemWithBoost/BoostBuffs/Item/GUID")


def myth(g):
    return int(values[g].findtext("Item/MythicEffect", "0"))


def functional(g):
    return ints(values[g], "BuildingUpgrade/AdditionalFunctionalEffect")


# Only the simple positive trigger shape establishes a direct DLC unlock.
unlocks = defaultdict(list)
trigger_rows = []
for g, v in values.items():
    if v.find("Trigger") is None:
        continue
    cond = v.find("Trigger/TriggerCondition")
    gates = ints(v, "Trigger//ConditionIsDLCActive/DLCAssetList/Item/DLCAsset")
    for target in ints(
        v, "Trigger/TriggerActions/Item/TriggerAction/Values/ActionUnlockAsset/UnlockAssets/Item/Asset"
    ):
        trigger_rows.append([g, internal(g), target, name(target), str(gates), xml(v.find("Trigger"))])
        if (
            cond is not None
            and cond.findtext("Template") == "ConditionIsDLCActive"
            and len(gates) == 1
            and cond.find("Values/ConditionPropsNegatable/*") is None
            and kind(target) == "AssetPool"
        ):
            for item in expand(target):
                unlocks[item].append((g, target, packs[gates[0]]))
table("unlock-actions", "trigger internal target label dlcReferences triggerXML", trigger_rows)

items = [g for g in assets if kind(g) in ("Item", "ItemWithBoost") and buffs(g)]
assert len(items) == 545 and not set(items).intersection(parents)
groups = {}
evidence = {}
for g in items:
    origin = field(g, "Item/Origin")
    group, why = physical[g], "XML group" if physical[g] != "base" else "default origin"
    if origin == "Testing" or field(g, "Item/Rarity") == "Quest":
        group, why = "review", origin if origin == "Testing" else "quest item"
    elif unlocks[g]:
        (same,) = {u[2] for u in unlocks[g]}
        group = "+".join(sorted({same, group} - {"base"}))
        why = "unlock " + str(unlocks[g])
    elif group == "base" and ("DLC0" in internal(g) or origin != "BaseRelease"):
        group, why = "review", "DLC label without proven unlock"
    groups[g], evidence[g] = group, why
assert {g for g in items if physical[g] == "base" and groups[g] == "ash"} == {160081, 160494, 160528, 160531}
assert groups[160525] == "hippodrome"


# An effect can add another effect with a different radius and targets.
# Follow every branch separately, including boosts on an island-wide effect.
def paths(effect, branch="normal", trail=()):
    assert effect not in trail and effect not in parents
    for mode, ids in [(branch, buffs(effect)), (branch + "/boost", boosted(effect))]:
        for b in ids:
            assert b in assets and b not in parents
            yield mode, effect, b
            for nxt in functional(b):
                yield from paths(nxt, mode + "/secondary", trail + (effect,))
    if myth(effect):
        yield from paths(myth(effect), branch + "/mythic", trail + (effect,))


def payload(b):
    return {k: v for k, v in flat(values[b]) if k.split("/")[0] not in ("Text", "Standard")}


def inspect_effect(g):
    v = values[g]
    return dict(
        id=g,
        name=name(g),
        scope=field(g, "Effect/EffectScope"),
        targets=targets(g),
        raw=xml(v.find("Effect")),
        boost=xml(v.find("ItemWithBoost")),
    )


item_rows, effect_rows, target_rows = [], [], []
library = defaultdict(list)
all_buffs = set()
for g in items:
    v = values[g]
    allocation = field(g, "Item/Allocation")
    origin = field(g, "Item/Origin")
    hint = texts.get(v.findtext("ItemWithBoost/BoostHint"), "")
    detail = dict(
        id=g,
        name=name(g),
        allocation=allocation,
        group=groups[g],
        origin=origin,
        evidence=evidence[g],
        rarity=field(g, "Item/Rarity"),
        hint=hint,
        internal=internal(g),
        effects=[],
        item=xml(v.find("Item")),
    )
    for branch, effect, b in paths(g):
        info = inspect_effect(effect)
        info.update(branch=branch, buff=b, modifiers=payload(b), buffType=kind(b))
        detail["effects"].append(info)
        all_buffs.add(b)
        for t in info["targets"]:
            target_rows.append([g, groups[g], branch, effect, b, t, name(t), kind(t), physical[t]])
        for k, val in info["modifiers"].items():
            effect_rows.append([g, groups[g], name(g), allocation, branch, effect, info["scope"], b, k, val])
    library[groups[g]].append(detail)
    item_rows.append(
        [
            g,
            groups[g],
            physical[g],
            origin,
            evidence[g],
            allocation,
            field(g, "Item/ItemType"),
            detail["rarity"],
            name(g),
            internal(g),
            g in ref,
            len(targets(g)),
            str(buffs(g)),
            str(boosted(g)),
            myth(g) or "",
            v.findtext("Item/NeededPrestige", ""),
            hint,
        ]
    )
for group, records in library.items():
    dump("specialists-" + group, records)
table(
    "specialists",
    "id group package origin evidence allocation type rarity name internal inReference targets normal boosted mythic prestige boostHint",
    item_rows,
)
table("specialist-effects", "item group name allocation branch effect scope buff field value", effect_rows)
table("specialist-targets", "item group branch effect buff target name template package", target_rows)
print("Items", Counter((r[1], r[5]) for r in item_rows), "buffs", len(all_buffs))


# Check projected fields against the XML. Extra fields in XML are preserved
# independently, so a matching projection never implies full coverage.
def attributes(node, path, value="AmountOrPercent/Value"):
    return {x.tag: num(x, value) for x in node.findall(path + "/*")}


def extra(v):
    return [
        dict(
            product=int(num(i, "Product")),
            amount=num(i, "Amount"),
            forceProductSameAsFactoryOutput=i.findtext("ForceProductSameAsFactoryOutput") == "1",
            additionalOutputCycle=num(i, "AdditionalOutputCycle"),
        )
        for i in v.findall("FactoryUpgrade/AdditionalOutput/Item")
    ]


def replacements(v):
    return {
        int(x.findtext("OldInput")): int(x.findtext("NewInput", "0"))
        for x in v.findall("FactoryUpgrade/ReplaceInputs/Item")
    }


def compare_buff(r):
    g = r["guid"]
    v = values[g]
    attrs = attributes(v, "BuildingUpgrade/AdditionalAttributes")
    pairs = {
        "attributes": attrs,
        "population": attrs.get("Population", 0),
        "isStackable": v.findtext("Buff/IsStackable") == "1",
        "additionalOutputs": extra(v),
        "replaceInputs": [dict(oldInput=x, newInput=y) for x, y in replacements(v).items()],
        "replaceWorkforce": {
            k: num(v, ".//ReplaceWorkforce/" + k[0].upper() + k[1:]) for k in ("oldWorkforce", "newWorkforce")
        },
        "goodConsumptionUpgrade": [
            dict(product=num(i, "ProvidedNeedProduct"), amountInPercent=num(i, "AmountInPercent"))
            for i in v.findall("ResidenceUpgrade/GoodConsumptionUpgrade/Item")
        ],
        "needAttributes": [
            dict(
                products=ints(i, "ChangeNeedAttributesOf/Item/ProvidedProduct"),
                attributes=attributes(i, "AdditionalNeedAttributes"),
            )
            for i in v.findall("ResidenceUpgrade/NeedProvidedNeedAttributes")
        ],
    }
    for k, tag in [
        ("blocksBuffs", "BlockedBuff"),
        ("additionalNeedsDemand", "Need"),
        ("providedNeedUpgrade", "ProvidedNeed"),
        ("additionalWorkforces", "WorkforceGUID"),
    ]:
        pairs[k] = ints(v, ".//" + tag)
    for k, tag in [
        ("productivityUpgrade", "ProductivityUpgrade/Value"),
        ("workforceMaintenanceFactorUpgrade", "WorkforceMaintenanceFactorUpgrade/Value"),
        ("workforceModifierInPercent", "WorkforceModifierInPercent"),
        ("fuelDurationPercent", "FuelDurationPercent"),
        ("addedFertility", "AddedFertility"),
        ("consumptionModifierInPercent", "ConsumptionModifierInPercent"),
        ("functionalEffect", "AdditionalFunctionalEffect"),
    ]:
        pairs[k] = num(v, ".//" + tag)
    pairs["fertilityPercent"] = float(field(g, "FactoryUpgrade/FertilityPercent", "100"))
    pairs["baseProductivityUpgrade"] = num(v, "FactoryUpgrade/BaseProductivityUpgrade/Value")
    for k, actual in pairs.items():
        check("buff." + k, g, actual, r.get(k, {} if k == "attributes" else None))


for row in p["buildingBuffs"]:
    compare_buff(row)
for row in p["items"] + p["effects"]:
    g = row["guid"]
    for k, value in [
        ("buffs", sorted(buffs(g))),
        ("boostBuffs", sorted(boosted(g))),
        ("targets", targets(g)),
        ("effectScope", field(g, "Effect/EffectScope")),
        ("excludeEffectSourceGUID", field(g, "Effect/ExcludeEffectSourceGUID") == "1"),
    ]:
        check("effect." + k, g, value, sorted(row.get(k, [])) if isinstance(value, list) else row[k])
    if g in groups:
        check("item.rarity", g, field(g, "Item/Rarity"), row["rarity"])
        check("item.allocation", g, field(g, "Item/Allocation"), row["allocation"])
        check("item.mythic", g, myth(g), row.get("heroicEffect", 0))
        check("item.package", g, groups[g], "+".join(packs[x] for x in row["dlcUnlocks"]) or "base")


# Physical parentage is retained for all 42,424 records. Additional requirements
# apply to a particular use, not to every asset which happens to reference it.
def package(g):
    return set() if physical[g] == "base" else {physical[g]}


def label(required):
    return "+".join(sorted(required)) or "base"


def quantities(v, path):
    return {int(i.findtext("Product")): int(i.findtext("Amount")) for i in v.findall(path + "/Item")}


def describe(d):
    return " | ".join(f"{n:g} × {name(k)}" for k, n in d.items())


def building_effects(g):
    return ints(values[g], "Building/FunctionalEffects/Item/FunctionalEffect")


fuel = doc.find(".//Fuel/Products/Item")
coal = int(fuel.findtext("FuelProduct"))
fuel_sec = num(fuel, "ProductionTime") / 1000
assert coal == p["constants"]["fuelProduct"] and fuel_sec == p["constants"]["fuelProductionTime"] == 120
recipes = {}
production = []
modules = {}
for g, v in values.items():
    if v.find("FactoryBase/FactoryOutputs/Item") is None and kind(g) not in ("ProductionModuleSilo",):
        if g not in {i["guid"] for i in p["modules"]}:
            continue
    assert g not in parents
    r = ref[g]
    seconds = float(field(g, "FactoryBase/CycleTime"))
    inputs = quantities(v, "FactoryBase/FactoryInputs")
    outputs = quantities(v, "FactoryBase/FactoryOutputs")
    upkeep = quantities(v, "Maintenance/Maintenances")
    burns = field(g, "FactoryBase/NeedsFuelInput") == "1"
    module = int(field(g, "ModuleOwner/AdditionalModule", "0"))
    fertility = int(field(g, "Factory7/NeededFertility", "0"))
    limit = int(field(g, "ModuleOwner/ModuleLimits/Main/Limit", "0"))
    for k, amounts in [("inputs", inputs), ("outputs", outputs), ("maintenances", upkeep)]:
        check("factory." + k, g, sorted(amounts.items()), sorted((i["product"], i["amount"]) for i in r[k]))
    for k, value in [
        ("cycleTime", seconds),
        ("needsFuelInput", burns),
        ("additionalModule", module),
        ("neededFertility", fertility),
        ("modulesLimit", limit),
    ]:
        check("factory." + k, g, value, r.get(k, 0))
    required = package(g)
    for dep in list(inputs) + list(outputs) + [x for x in (fertility, coal if burns else 0) if x]:
        required |= package(dep)
    if not outputs:
        bonus = [b for e in building_effects(g) for b in buffs(e)]
        check("module.buffs", g, bonus, r["buffs"])
        modules[g] = (inputs, seconds, bonus)
        continue
    assert len(outputs) == 1 and seconds > 0
    good, amount = next(iter(outputs.items()))
    assert (
        float(field(g, "FactoryBase/BaseProductivity"))
        == float(field(g, "FactoryBase/OutputAmountFactor"))
        == 100
    )
    region = field(g, "Building/AssociatedRegions")
    check("factory.regions", g, region.split(";"), r["associatedRegions"])
    recipes[g] = (required, region, good, amount, seconds, inputs, burns, module, upkeep)
    production.append(
        [
            g,
            name(g),
            physical[g],
            label(required),
            region,
            good,
            name(good),
            seconds,
            "explicit" if v.find("FactoryBase/CycleTime") is not None else "default",
            amount * 60 / seconds,
            describe(inputs),
            describe(upkeep),
            60 / fuel_sec if burns else 0,
            module or "",
            limit,
            name(fertility) if fertility else "",
        ]
    )
table(
    "production",
    "id building package requires province good output seconds source tonsPerMin inputsPerCycle maintenance coalPerMin module limit fertility",
    production,
)
assert len(recipes) == 233 and len(modules) == 4


# Marginal runs at full utilisation. One enhancement at a time. A free output
# does not consume extra inputs. A faster production cycle does.
def run(g, b=None):
    required, region, good, amount, seconds, inputs, burns, module, upkeep = recipes[g]
    v = values[b] if b else ET.Element("empty")
    speed = 1 + num(v, "FactoryUpgrade/ProductivityUpgrade/Value") / 100
    cycles = 60 / seconds * speed
    output = defaultdict(float, {good: amount * cycles})
    usage = defaultdict(float)
    swap = replacements(v)
    for k, n in inputs.items():
        if swap.get(k, k):
            usage[swap.get(k, k)] += n * cycles
    if burns:
        usage[coal] += 60 / (fuel_sec * (1 + num(v, "FactoryUpgrade/FuelDurationPercent") / 100))
    for x in extra(v):
        extra_good = good if x["forceProductSameAsFactoryOutput"] else x["product"]
        assert extra_good in assets and x["additionalOutputCycle"] > 0
        output[extra_good] += cycles * x["amount"] / x["additionalOutputCycle"]
    assert cycles > 0 and all(x >= 0 for x in [*output.values(), *usage.values()])
    return cycles, output, usage


module_rows = []
for g, (required, region, good, amount, seconds, inputs, burns, m, upkeep) in recipes.items():
    if not m:
        continue
    feed, period, (b,) = modules[m]
    cycles, made, used = run(g, b)
    for k, n in feed.items():
        used[k] += 60 * n / period
    module_rows.append(
        [
            g,
            name(g),
            region,
            m,
            name(m),
            label(required | package(m)),
            b,
            amount * 60 / seconds,
            made[good],
            made[good] * seconds / (60 * amount),
            describe(used),
        ]
    )
table(
    "modules",
    "factory building region module name requires buff plainTpm fittedTpm factor totalInputsPerMin",
    module_rows,
)
assert isclose(run(2786, 77960)[1][recipes[2786][2]], 16 / 3)

boost_rows = []
for item in items:
    for branch, effect, b in paths(item):
        v = values[b]
        if not any(
            v.find("FactoryUpgrade/" + key) is not None
            for key in ("ProductivityUpgrade", "ReplaceInputs", "AdditionalOutput", "FuelDurationPercent")
        ):
            continue
        for g in targets(effect):
            if g not in recipes:
                continue
            required, region, good = recipes[g][:3]
            cycles, output, usage = run(g, b)
            req = required | (set(groups[item].split("+")) - {"base"})
            for k in set(output) | set(usage):
                req |= package(k)
            boost_rows.append(
                [
                    item,
                    name(item),
                    branch,
                    b,
                    g,
                    name(g),
                    region,
                    label(req),
                    cycles,
                    run(g)[1][good],
                    output[good],
                    describe(output),
                    describe(usage),
                ]
            )
table(
    "factory-effects",
    "item name branch buff factory building province requires cyclesPerMin plainTpm mainTpm outputsPerMin inputsPerMin",
    boost_rows,
)


# Determine gate sources directly from the buffs which add a need. One effect
# can apply to multiple residences. A supply weight is not a transition gate.
effect_owners = {myth(g): g for g in items if myth(g)}
need_effects = defaultdict(set)
for g, v in values.items():
    for b in buffs(g):
        if b not in values:
            continue
        for n in ints(values[b], "ResidenceUpgrade/AdditionalNeedsDemand/Needs/Item/Need"):
            need_effects[n].add(g)
factors = {
    x.tag: num(x, "ConsumptionFactor")
    for x in values[2002450].findall(".//NeedConsumption/*")
    if x.find("ConsumptionFactor") is not None
}
assert factors == {r["id"]: r["consumptionFactor"] for r in p["needConsumptions"]}
attr_keys = list(p["needs"][0]["needAttributes"])
demand, thresholds, levels = [], [], {}
for r in p["residenceBuildings"]:
    g = r["guid"]
    v = values[g].find("Residence7")
    tier = int(v.findtext("PopulationLevel"))
    check("house.tier", g, tier, r["populationLevel"])
    factor = float(field(tier, "PopulationLevel/PopulationToWorkforceFactor"))
    check("house.workforceFactor", tier, factor, ref[tier]["populationToWorkforceFactor"])
    check(
        "house.workforce",
        tier,
        int(field(tier, "PopulationLevel/ConnectedWorkforce")),
        ref[tier]["connectedWorkforce"],
    )
    levels[g] = (tier, factor)
    for attr in v.findall("UpgradeThreshold/*"):
        bonus = defaults["Residence7"].find("OverSupplyBonus/" + attr.tag)
        thresholds.append(
            [
                physical[g],
                g,
                name(tier),
                attr.tag,
                num(attr, "Value"),
                factor,
                bonus.findtext("BonusAttribute", ""),
                num(bonus, "BonusPerSupplyWeight"),
            ]
        )
    expected = {i["need"]: i for i in r["needsList"]}
    check("house.needs", g, sorted(ints(v, "NeedsList/Item/Need")), sorted(expected))
    for i in v.findall("NeedsList/Item"):
        n = int(i.findtext("Need"))
        nv = values[n].find("Need")
        good = int(nv.findtext("NeedProduct"))
        category = field(n, "Need/NeedCategoryType")
        weight = num(nv, "SupplyWeight")
        attrs = attributes(nv, "NeedAttributes", "Value")
        rate = num(i, "NeedConsumptionRate", None)
        gated = i.findtext("IsOnlyAvailableThroughBuff") == "1"
        gates = [e for e in need_effects[n] if g in targets(e) or not targets(e)] if gated else []
        assert len(gates) == int(gated), (n, g, gates)
        effect = gates[0] if gated else None
        owner = effect_owners.get(effect, effect)
        required = package(g) | package(n) | package(good)
        if effect:
            required |= package(effect) | (set(groups.get(owner, physical[owner]).split("+")) - {"base"})
        check("house.rate", g, rate, expected[n]["needConsumptionRate"])
        check("house.gate", g, effect, expected[n].get("requiresItem"))
        check("need.product", n, good, ref[n]["needProduct"])
        check("need.weight", n, weight, ref[n]["supplyWeight"])
        check("need.category", n, category, ref[n]["needCategory"])
        check("need.service", n, rate is None, ref[n]["isBuilding"])
        check("need.attributes", n, {k: attrs.get(k, 0) for k in attr_keys}, ref[n]["needAttributes"])
        demand.append(
            [
                label(required),
                g,
                name(tier),
                n,
                good,
                name(good),
                category,
                weight,
                rate,
                effect or "",
                name(owner) if owner else "",
                *[attrs.get(k, 0) for k in attr_keys],
                *[rate * f * 100 if rate is not None else "" for f in factors.values()],
            ]
        )
table(
    "residences",
    "requires house tier need product name category weight tpmPerHouse gate source "
    + " ".join(attr_keys)
    + " "
    + " ".join("per100" + k for k in factors),
    demand,
)
table(
    "thresholds",
    "package house tier category requiredWeight workforceFactor oversupplyAttribute bonusPerWeight",
    thresholds,
)
assert len(demand) == 307 and sum(bool(i[9]) for i in demand) == 10

# Patron effects, including military and other non-economic effects absent from
# params.js. Preserve every devotion knot without assuming interpolation.
patron_rows, tech_rows, service_rows = [], [], []
for g, v in values.items():
    if kind(g) == "Patron":
        for scope in ("LocalEffects", "DominantEffects"):
            for x in v.findall("Patron/" + scope + "/Item"):
                e = int(x.findtext("GUID"))
                points = [
                    dict(devotion=num(k, "Devotion"), buffScaling=num(k, "BuffScaling"))
                    for k in x.findall("Milestones/Item")
                ]
                assert all(a["devotion"] < b["devotion"] for a, b in zip(points, points[1:]))
                expected = next((z for z in ref[g][scope[0].lower() + scope[1:]] if z["effect"] == e), None)
                if expected:
                    check("patron.milestones", e, points, expected.get("milestones", []))
                for point in points or [{}]:
                    patron_rows.append(
                        [
                            physical[g],
                            g,
                            name(g),
                            scope,
                            e,
                            name(e),
                            bool(expected),
                            point.get("devotion", ""),
                            point.get("buffScaling", ""),
                            str(buffs(e)),
                        ]
                    )
        e = int(v.findtext("Patron/Wonder", "0"))
        if e:
            patron_rows.append(
                [
                    physical[g],
                    g,
                    name(g),
                    "Wonder",
                    e,
                    name(e),
                    ref[g].get("wonder") == e,
                    "",
                    "",
                    str(buffs(e)),
                ]
            )
    if kind(g) == "Tech":
        links = ints(v, "Tech/Rewards/Effects/Item/EffectAsset")
        if g in ref:
            check("tech.effects", g, sorted(links), sorted(ref[g]["effects"]))
        tech_rows.append(
            [
                physical[g],
                g,
                name(g),
                internal(g),
                v.findtext("Tech/KnowledgeNeeded", ""),
                str(links),
                g in ref,
                xml(v.find("Tech/Rewards")),
            ]
        )
    if v.find("PublicService/PublicServiceEffect") is not None:
        e = int(v.findtext("PublicService/PublicServiceEffect"))
        provided = sorted({n for b in buffs(e) for n in ints(values[b], ".//ProvidedNeed")})
        scope = field(e, "Effect/EffectScope")
        radius = field(g, "EffectSource/" + scope)
        if g in ref and "providedNeeds" in ref[g]:
            check("service.needs", g, provided, sorted(ref[g]["providedNeeds"]))
        if g in ref and "radius" in ref[g]:
            check("service.scope", g, scope, ref[g]["radius"]["type"])
            check("service.distance", g, float(radius) if radius else None, ref[g]["radius"]["value"])
        service_rows.append(
            [physical[g], g, name(g), e, scope, radius, str(provided), str(building_effects(g))]
        )
table("patrons", "package patron name scope effect label inReference devotion scaling buffs", patron_rows)
table("research", "package id name internal knowledge effects inReference rewards", tech_rows)
table("services", "package id building effect scope distance needs otherEffects", service_rows)

# Store full XML leaves for other systems too, including ship, military,
# building, module, area, service and season buffs not projected by 5.1.
table(
    "buffs",
    "package id template name inReference specialist path value",
    (
        [physical[g], g, kind(g), name(g), g in ref, g in all_buffs, k, value]
        for g, v in values.items()
        if v.find("Buff") is not None
        for k, value in payload(g).items()
    ),
)
table(
    "effects",
    "package id name scope buffs targets exclusions durationXML",
    (
        [
            physical[g],
            g,
            name(g),
            field(g, "Effect/EffectScope"),
            str(buffs(g)),
            str(targets(g)),
            str(ints(v, "Effect/ExcludeFromTargets/Item/GUID")),
            xml(v.find("Effect/TimedEffect")),
        ]
        for g, v in values.items()
        if v.find("Effect/Buffs/Item") is not None
    ),
)
pyramids = []
for item in values[152976].findall("SectorProject/SectorProjectFinishedEffects/Item"):
    e = int(item.findtext("Effect"))
    for b in buffs(e):
        attr = values[b].find("AreaNeedAttributeBuff/BonusAttributes/Belief/ValueOrPercent")
        if attr is not None:
            assert attr.findtext("Percental") == "0"
            pyramids.append(
                [internal(b).split()[-1], e, b, num(attr, "Value"), field(e, "Effect/EffectScope")]
            )
assert [r[3] for r in pyramids] == [1500, 800, 500]
table("pyramids", "province effect buff belief scope", pyramids)


# Normal Egypt cycle and first-cycle override are different.
pool = values[int(values[150493].findtext("SeasonConfig/DefaultSeasonPool"))].find("SeasonPool")
dry, wet = ints(pool, "Seasons/Item/Season")
assert int(pool.findtext("StartSeason")) == dry and pool.findtext("LoopAfterLastSeason") == "1"
first = num(pool, "StartSeasonDuration") / 60000
summer, flood = [num(values[g], "Season/SeasonDuration") / 60000 for g in (dry, wet)]
assert (first, summer, flood) == (120, 180, 120)
season_rows = []
season_effects = {}
for g in (dry, wet):
    for e in ints(values[g], "Season/SeasonEffects/Effects/Item/SeasonEffect/SeasonEffectAsset"):
        for b in buffs(e):
            if len(values[b].findall("FactoryUpgrade/*")):
                season_effects[g] = e, b
harvest, dry_buff = season_effects[dry]
inundation, wet_buff = season_effects[wet]
assert targets(harvest) == targets(inundation)
for g in targets(harvest):
    assert g in recipes
    good = recipes[g][2]
    plain, high, low = [run(g, b)[1][good] for b in (None, dry_buff, wet_buff)]
    normal = (summer * high + flood * low) / (summer + flood)
    opening = (first * high + flood * low) / (first + flood)
    assert isclose(normal / plain, 1.3) and isclose(opening / plain, 1.125)
    season_rows.append([g, name(g), name(good), plain, high, low, opening, normal, (normal - low) * flood])
table(
    "seasons",
    "factory name good baseTpm harvestTpm floodTpm openingTpm steadyTpm floodReserveAtSteadyDemand",
    season_rows,
)

# Cost vectors can inherit an ingredient by index. Keep an unpriced slot
# visible when a cost is present but cannot be resolved.
cost_rows, water_rows, operation_rows = [], [], []
for g in sorted(set(recipes) | set(modules) | set(levels) | {r[1] for r in service_rows}):
    v = values[g]
    for x in v.findall("Cost/Costs/Item"):
        n = num(x, "Amount")
        if not n:
            continue
        ingredient = x.findtext("Ingredient")
        if ingredient is None:
            idx = int(x.findtext("VectorElement/InheritedIndex"))
            ingredient = defaults["Cost"].findall("Costs/Item")[idx].findtext("Ingredient")
        assert ingredient and int(ingredient) in assets
        cost_rows.append([physical[g], g, name(g), int(ingredient), name(int(ingredient)), n])
    for line in v.findall("Maintenance/Maintenances/Item"):
        k, n = line.findtext("Product"), line.findtext("Amount", "")
        assert k, (g, xml(line))
        k = int(k)
        operation_rows.append([physical[g], g, name(g), k, name(k), n])
    if g not in recipes:
        continue
    water = ints(v, "AqueductConsumer/AqueductConsumptionBuffEffect/Item/ProductivityBuff")
    check(
        "factory.water",
        g,
        water,
        [ref[g]["aqueductProductivityBuff"]] if ref[g].get("aqueductProductivityBuff") else [],
    )
    for b in water:
        good = recipes[g][2]
        water_rows.append(
            [
                physical[g],
                g,
                name(g),
                field(g, "AqueductConsumer/AqueductConsumptionType"),
                num(v, "AqueductConsumer/AqueductConsumedWaterSupply"),
                b,
                run(g)[1][good],
                run(g, b)[1][good],
            ]
        )
table("aqueducts", "package id building type water buff plainTpm withWaterTpm", water_rows)
table("build-costs", "package id building resource name amount", cost_rows)
table("maintenance", "package id building resource name amount", operation_rows)

# Eight ownership combinations. Sweep every production alternative and
# recursively check dependencies. Only Obsidian can terminate without a recipe.
scenario_rows, scenario_tiers, chains = [], [], []
for flags in product((False, True), repeat=3):
    enabled = {s for s, on in zip(("ash", "hippodrome", "delta"), flags) if on}
    scenario = label(enabled)

    def active(group):
        return set(group.split("+")) - {"base"} <= enabled

    available = [g for g, r in recipes.items() if r[0] <= enabled]
    by_good = defaultdict(list)
    for g in available:
        by_good[recipes[g][2]].append(g)
    if "ash" in enabled:
        by_good[145102] = []
    links = [r for r in demand if active(r[0])]
    eligible = [g for g in items if active(groups[g])]
    # This is availability of a record, not inventory, reachability or active effects.
    scenario_rows.append(
        [
            scenario,
            len(available),
            len(by_good),
            len(eligible),
            sum(field(g, "Item/Allocation") == "Ship" for g in eligible),
            sum(r[8] is not None and not r[9] for r in links),
            sum(r[8] is None for r in links),
            sum(bool(r[9]) for r in links),
        ]
    )
    for h, (level, factor) in levels.items():
        if not active(physical[h]):
            continue
        ordinary = [r for r in links if r[1] == h and not r[9]]
        for r in ordinary:
            if r[8] is not None:
                assert r[4] in by_good, r
        totals = [sum(r[11 + i] for r in ordinary) for i in range(len(attr_keys))]
        scenario_tiers.append(
            [
                scenario,
                h,
                name(level),
                len(ordinary),
                *totals,
                factor,
                totals[attr_keys.index("Population")] * factor,
            ]
        )

    seen = set()

    def walk(good, ancestors):
        assert good not in ancestors and good in by_good, (scenario, good, ancestors)
        if good in seen:
            return
        for factory in by_good[good]:
            for dep in run(factory)[2]:
                walk(dep, ancestors + [good])
        seen.add(good)

    for good in by_good:
        walk(good, [])

    # Per tonne of main output, direct and indirect building-minutes. Choose
    # the first local input producer, then the first import. No free inventory.
    @lru_cache(None)
    def chain(g):
        region, good = recipes[g][1:3]
        _, made, used = run(g)
        tally = Counter({g: 1 / made[good]})
        for dep, n in used.items():
            choices = by_good[dep]
            if not choices:
                tally[-dep] += n / made[good]
            else:
                candidate = next((x for x in choices if recipes[x][1] == region), choices[0])
                for source, qty in chain(candidate).items():
                    tally[source] += qty * n / made[good]
        return tally

    for g in available:
        for source, qty in chain(g).items():
            assert qty > 0
            chains.append(
                [
                    scenario,
                    g,
                    name(g),
                    recipes[g][1],
                    name(recipes[g][2]),
                    abs(source),
                    name(abs(source)),
                    recipes[source][1] if source > 0 else "gathered",
                    qty,
                ]
            )
table("scenarios", "enabled recipes goods items ships ordinaryGoods services conditional", scenario_rows)
table(
    "population",
    "enabled house tier ordinaryLinks "
    + " ".join(attr_keys)
    + " workforceFactor unroundedWorkforceFromNeedPopulation",
    scenario_tiers,
)
table(
    "chains",
    "enabled factory building province output source producer sourceRegion buildingMinutesOrGatheredTonsPerTon",
    chains,
)


# Trace each specialist variant, not just projected production modifiers.
def descriptive(row):
    k, g, _, x, y = row
    if k == "effect.boostBuffs" and kind(g) == "Effect":
        return "Reference folds a separate boosted secondary effect into this record"
    if k == "effect.targets":
        return "XML-only targets" if set(json.loads(x)) - set(json.loads(y)) else "Check target exclusion"
    return {
        "buff.additionalOutputs": "Seasonal average vs per-cycle",
        "buff.isStackable": "Reference marks repeatable, no explicit true in XML",
        "buff.baseProductivityUpgrade": "Module field limit modelled as productivity",
        "buff.needAttributes": "Attribute without a named product",
        "effect.effectScope": "Area vs meta scope",
        "item.package": "Compare unlock pool, package and test flag",
    }.get(k, "Check projected effect")


table(
    "differences",
    "field id name xmlOrDerived calculator explanation",
    ([*r, descriptive(r)] for r in differences),
)
discrepancies = Counter(r[0] for r in differences)
table(
    "checks",
    "field checked matched different",
    ([k, n, n - discrepancies[k], discrepancies[k]] for k, n in sorted(checks.items())),
)
missing = []
for g, v in values.items():
    for path in [
        "Effect/Buffs/Item/GUID",
        "Effect/Targets/Item/GUID",
        "AssetPool/AssetList/Item/Asset",
        "ItemWithBoost/BoostBuffs/Item/GUID",
        "BuildingUpgrade/AdditionalFunctionalEffect",
        "Item/MythicEffect",
    ]:
        for x in ints(v, path):
            if x not in assets:
                missing.append([g, name(g), path, x])
table("dangling", "source name path missing", missing)
assert not any(r[0] in items or r[0] in all_buffs for r in missing)
assert all(t[5] in assets for t in target_rows)
assert len(season_rows) > 0 and len(levels) == 14 and len(service_rows) == 39
assert len(all_buffs) == 907 and sum(g in ref for g in items) == 227
assert all(not discrepancies[k] for k in checks if k.startswith(("house.", "need.", "service.", "patron.")))
assert all(isclose(row[-2], 1.8 if row[6] == 153822 else 8 / 3) for row in module_rows)

print("Final checks", sum(checks.values()), len(differences), discrepancies)

# Keep the shipped item wording alongside the verified effects for review.
root = Path(__file__).resolve().parents[1]
shipped = json.loads((root / "src/lib/items-117.json").read_text())["items"]
names = defaultdict(list)
for g in items:
    names[name(g).strip()].append(g)
shipped_rows = []
for i in shipped:
    ids = names[i["n"].strip()]
    if len(ids) != 1:
        ids = [r["guid"] for r in p["items"] if r["locaText"]["english"].strip() == i["n"].strip()]
    assert len(ids) == 1, (i["n"], ids)
    (g,) = ids
    shipped_rows.append(
        [
            g,
            name(g),
            groups[g],
            i.get("dlc", ""),
            i.get("fx", ""),
            i.get("tgt", ""),
            len(targets(g)),
            str(buffs(g)),
            str(boosted(g)),
            myth(g) or "",
        ]
    )
table(
    "planner-specialists",
    "id name group plannerDlc plannerEffect plannerTargets targetCount normal boosted mythic",
    shipped_rows,
)

# Boundary tests for the worked examples. Test the free output separately
# from the raw input stream and the per-building edges.
assert groups[156688] == "ash+hippodrome" and groups[149292] == "ash"
assert isclose(run(3191, 160514)[2][2124], 1.35) and 2180 not in run(3191, 160514)[2]
assert isclose(run(3191, 160514)[1][2124], 0.675)
assert isclose(run(3191, 160515)[1][2124], 0.75)
fuel_cases = [g for g in targets(71202) if g in recipes and recipes[g][6]]
assert fuel_cases and all(isclose(run(g, 71203)[2][coal], 5 / 12) for g in fuel_cases)
assert all(r[0] == "ash+delta" for r in demand if r[3] in (151753, 151737))
assert not any(g in parents for g in set(recipes) | set(levels) | all_buffs)
assert sum(len(v) for v in library.values()) == len(items)
assert not any(r[0].startswith("factory.") for r in differences)
assert len(shipped_rows) == 172
print("Shipped records", Counter(r[2] for r in shipped_rows))

# Unrounded, one buff at a time. Never apply a workforce modifier to money.
staff_rows, consumption_rows = [], []
workforces = {x["guid"] for x in p["workforce"]}
for item in items:
    for branch, e, b in paths(item):
        v = values[b]
        upkeep = num(v, "MaintenanceUpgrade/MaintenanceFactorUpgrade/Value")
        staff = num(v, "MaintenanceUpgrade/WorkforceMaintenanceFactorUpgrade/Value")
        old = int(num(v, "MaintenanceUpgrade/ReplaceWorkforce/OldWorkforce"))
        new = int(num(v, "MaintenanceUpgrade/ReplaceWorkforce/NewWorkforce"))
        general = num(v, "ResidenceUpgrade/ConsumptionModifierInPercent")
        per_good = {
            int(i.findtext("ProvidedNeedProduct")): num(i, "AmountInPercent")
            for i in v.findall("ResidenceUpgrade/GoodConsumptionUpgrade/Item")
            if i.find("ProvidedNeedProduct") is not None
        }
        if not any((upkeep, staff, old, general, per_good)):
            continue
        for t in targets(e):
            if t in recipes:
                for resource, base in recipes[t][8].items():
                    modifier = staff if resource in workforces else upkeep
                    destination = new if old == resource else resource
                    if modifier or resource != destination:
                        staff_rows.append(
                            [
                                item,
                                name(item),
                                branch,
                                b,
                                t,
                                name(t),
                                name(resource),
                                name(destination),
                                base,
                                modifier,
                                base * (1 + modifier / 100),
                            ]
                        )
            if t in levels and (general or per_good):
                for row in demand:
                    pct = general + per_good.get(row[4], 0)
                    if row[1] == t and row[8] is not None and pct:
                        consumption_rows.append(
                            [
                                item,
                                name(item),
                                branch,
                                b,
                                t,
                                name(t),
                                row[5],
                                row[9],
                                row[8],
                                pct,
                                row[8] * (1 + pct / 100),
                            ]
                        )
table(
    "staff-effects",
    "item name branch buff factory building before after base modifierPct adjusted",
    staff_rows,
)
table(
    "consumption-effects",
    "item name branch buff house tier good gate plainRate modifierPct adjustedRate",
    consumption_rows,
)


# Human-facing summaries are derived from the same checked rows as the CSVs.
# The interactive file works from disk without a server or network requests.
def summarize(b):
    v = values[b]
    parts = []
    for key, text, unit in [
        ("FactoryUpgrade/ProductivityUpgrade/Value", "productivity", "%"),
        ("MaintenanceUpgrade/MaintenanceFactorUpgrade/Value", "maintenance", "%"),
        ("MaintenanceUpgrade/WorkforceMaintenanceFactorUpgrade/Value", "workforce cost", "%"),
        ("FactoryUpgrade/FuelDurationPercent", "fuel duration", "%"),
        ("BuildingUpgrade/WorkforceModifierInPercent", "workforce", "%"),
        ("ResidenceUpgrade/ConsumptionModifierInPercent", "consumption", "%"),
    ]:
        if v.find(key) is not None:
            parts.append(f"{num(v, key):+g}{unit} {text}")
    for o in extra(v):
        good = "main product" if o["forceProductSameAsFactoryOutput"] else name(o["product"])
        parts.append(f"+{o['amount']:g} {good} every {o['additionalOutputCycle']:g} cycles")
    for old, new in replacements(v).items():
        parts.append(f"{name(old)} → {name(new) if new else 'no replacement listed'}")
    raw = payload(b)
    for k, val in raw.items():
        if k.endswith("/Value") and k.startswith(
            (
                "MovementUpgrade/",
                "HealthUpgrade/",
                "BuildingUpgrade/AdditionalAttributes/",
                "TradeShipUpgrade/",
            )
        ):
            tag = (
                k.split("/")[2 if "AdditionalAttributes" in k else 1]
                .removeprefix("Buff")
                .removesuffix("Upgrade")
            )
            unit = "%" if v.findtext(k[:-5] + "Percental") == "1" else ""
            parts.append(f"{float(val):+g}{unit} {tag}")
    return " · ".join(parts)


table(
    "effect-guide",
    "item name branch buff summary",
    ([g, name(g), branch, b, summarize(b)] for g in items for branch, e, b in paths(g)),
)
for package_id in sorted(set(physical.values())):
    subset = [[g, kind(g), name(g), internal(g)] for g in assets if physical[g] == package_id]
    table("package-" + package_id, "id template name internal", subset)
# Characterise all XML memberships separately from resolved usability.
# Transitive effects keep the gate of their owning item.
table(
    "trigger-conditions",
    "item name group hint condition",
    (
        [
            g,
            name(g),
            groups[g],
            texts.get(values[g].findtext("ItemWithBoost/BoostHint"), ""),
            xml(values[g].find("ItemWithBoost/BoostCondition")),
        ]
        for g in items
        if boosted(g)
    ),
)
table("coverage", "type rows", sorted(tables.items()))
viewer = {}
for key in [
    "specialists",
    "production",
    "factory-effects",
    "residences",
    "thresholds",
    "modules",
    "seasons",
    "scenarios",
    "aqueducts",
    "staff-effects",
    "consumption-effects",
    "patrons",
    "services",
    "pyramids",
    "checks",
    "differences",
    "planner-specialists",
    "packages",
]:
    with (out / (key + ".csv")).open(encoding="utf8", newline="") as f:
        viewer[key] = list(csv.reader(f))
lookup = {}
for records in library.values():
    for obj in records:
        lookup[obj["id"]] = [
            [i["branch"], i["scope"], i["buff"], summarize(i["buff"]), i["modifiers"], i["targets"]]
            for i in obj["effects"]
        ]
target_names = {
    g: [name(g), physical[g], field(g, "Building/AssociatedRegions")] for g in {r[5] for r in target_rows}
}
page = Path(__file__).with_name("rome-audit.html").read_text()
embedded = json.dumps([viewer, lookup, target_names], ensure_ascii=False, separators=(",", ":")).replace(
    "<", r"\u003c"
)
(out / "index.html").write_text(page.replace("/*DATA*/", embedded), encoding="utf8")

# Compare the planner's actual compiled engine with an independent recipe map.
# The game calls the product Honeycomb now, but saved plans retain the plural.
pack = json.loads((root / "src/lib/data-117.json").read_text())
slugs = {r[1]: r[0] for r in pack["_C"]["g"]}
slugs["Honeycomb"] = slugs["Honeycombs"]
cases = []
for g, (requires, region, good, amount, seconds, inputs, burns, m, upkeep) in recipes.items():
    if region not in ("Roman", "Celtic"):
        continue
    fitted = None
    if m:
        feed, period, (b,) = modules[m]
        fitted = dict(
            rate=run(g, b)[1][good], feed={slugs[name(x)]: n * 60 / period for x, n in feed.items()}
        )
    cases.append(
        dict(
            id=g,
            region=1 if region == "Roman" else 2,
            good=slugs[name(good)],
            building=name(g),
            inputs={slugs[name(k)]: v / amount for k, v in inputs.items()},
            rate=amount * 60 / seconds,
            coal=60 / fuel_sec if burns else 0,
            fitted=fitted,
        )
    )
assert len(cases) == 144
dump("engine-inputs", cases)
