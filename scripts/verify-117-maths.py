"""Cross-check original-file audit exports using exact rates and conservation of goods."""

import argparse
import csv
import hashlib
import json
import math
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from fractions import Fraction as F
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("original", type=Path)
parser.add_argument("audit", type=Path)
parser.add_argument("output", type=Path, help="New or empty directory")
args = parser.parse_args()
out = args.output
if not __debug__:
    raise RuntimeError("Checks require assertions")
out.mkdir(exist_ok=True, parents=True)
if any(out.iterdir()):
    parser.error("Use an empty output directory")
hashes = json.loads((args.audit / "fingerprints.json").read_text())


def original(file):
    data = (args.original / file).read_bytes()
    assert hashlib.sha256(data).hexdigest() == hashes[file]
    return ET.fromstring(data)


values = {
    i.findtext("Standard/GUID").strip(): i for i in original("assets.xml").findall(".//Assets/Asset/Values")
}
defaults = {x.tag: x for x in original("properties.xml").findall(".//DefaultValues/*")}


def read(key):
    with (args.audit / (key + ".csv")).open(newline="") as f:
        return list(csv.DictReader(f))


assets = {r["id"]: r for r in read("assets")}
assert assets.keys() == values.keys(), list(assets.keys() ^ values.keys())[:10]


def packages(*names):
    return "+".join(sorted(set("+".join(names).split("+")) - {"base", ""})) or "base"


def pack(g):
    return assets[g]["package"]


def name(g):
    return assets[g]["name"]


def num(v, path, default="0"):
    return F(v.findtext(path, default))


def vector(v, path):
    return {i.findtext("Product"): num(i, "Amount") for i in v.findall(path + "/Item")}


checks = Counter()


def match(key, value, expected):
    assert math.isclose(float(value), float(expected), rel_tol=1e-10, abs_tol=1e-12), (key, value, expected)
    checks[key] += 1


counts = defaultdict(Counter)


def write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)


def split(key, rows):
    by = defaultdict(list)
    for r in rows:
        group = r["requires"]
        assert set(group.split("+")) <= {"base", "ash", "hippodrome", "delta", "review"}, group
        by[group].append(r)
    for group, part in by.items():
        counts[group][key] = len(part)
        write(out / group / (key + ".csv"), part)


items = {r["id"]: r for r in read("specialists")}
recipes = {r["id"]: r for r in read("production")}
needs = read("residences")


def item_req(r):
    return items[r["item"]]["group"]


for key, col in [
    ("specialists", "group"),
    ("specialist-effects", "group"),
    ("trigger-conditions", "group"),
    ("production", "requires"),
    ("modules", "requires"),
    ("residences", "requires"),
    ("aqueducts", "package"),
    ("thresholds", "package"),
    ("patrons", "package"),
    ("research", "package"),
    ("services", "package"),
]:
    split(key, [dict(r, requires=r[col]) for r in read(key)])
for key in ("maintenance", "build-costs"):
    split(key, [dict(r, requires=packages(r["package"], pack(r["resource"]))) for r in read(key)])
split(
    "specialist-targets",
    [dict(r, requires=packages(item_req(r), r["package"])) for r in read("specialist-targets")],
)
split(
    "seasons",
    [dict(r, requires=packages("delta", recipes[r["factory"]]["requires"])) for r in read("seasons")],
)
# An independent cycle ledger counts whole extra-output events over their common period.
rates = {}
flows = []
fuel = next(
    v.find(".//Fuel/Products/Item") for v in values.values() if v.find(".//Fuel/Products/Item") is not None
)
coal = fuel.findtext("FuelProduct")


def cycle(g, b="", module="", item="", branch=""):
    v = values[g]
    mod = values[b] if b else ET.Element("Plain")
    sec = num(v, "FactoryBase/CycleTime", defaults["FactoryBase"].findtext("CycleTime"))
    rate = (100 + num(mod, "FactoryUpgrade/ProductivityUpgrade/Value")) * F(3, 5) / sec
    extras = mod.findall("FactoryUpgrade/AdditionalOutput/Item")
    period = math.lcm(*(int(i.findtext("AdditionalOutputCycle")) for i in extras))
    minutes = period / rate
    made = Counter(vector(v, "FactoryBase/FactoryOutputs"))
    (main,) = made
    made[main] *= period
    used = Counter()
    swaps = {
        i.findtext("OldInput"): i.findtext("NewInput")
        for i in mod.findall("FactoryUpgrade/ReplaceInputs/Item")
    }
    for good, n in vector(v, "FactoryBase/FactoryInputs").items():
        dest = swaps.get(good, good)
        if dest:
            used[dest] += n * period
    for i in extras:
        dest = main if i.findtext("ForceProductSameAsFactoryOutput") == "1" else i.findtext("Product")
        made[dest] += num(i, "Amount") * (period // int(i.findtext("AdditionalOutputCycle")))
    if v.findtext("FactoryBase/NeedsFuelInput") == "1":
        duration = num(fuel, "ProductionTime") * (100 + num(mod, "FactoryUpgrade/FuelDurationPercent")) / 100
        used[coal] += minutes * 60000 / duration
    if module:
        for good, n in vector(values[module], "FactoryBase/FactoryInputs").items():
            used[good] += minutes * 60 * n / num(values[module], "FactoryBase/CycleTime")
    req = packages(
        recipes[g]["requires"],
        items[item]["group"] if item else "",
        pack(module) if module else "",
        *(pack(k) for k in set(used) | set(made)),
    )
    assert rate > 0 and made[main] > 0
    for good in sorted(set(used) | set(made)):
        gross = used[good] / minutes
        output = made[good] / minutes
        flows.append(
            {
                "requires": req,
                "factory": g,
                "building": name(g),
                "item": item,
                "specialist": name(item) if item else "",
                "branch": branch,
                "buff": b,
                "module": module,
                "cycles": period,
                "minutesExact": str(minutes),
                "good": good,
                "product": name(good),
                "grossInput": float(gross),
                "produced": float(output),
                "netOutput": float(output - gross),
                "exactNetPerMinute": str(output - gross),
                "netPerMainTon": str((made[good] - used[good]) / made[main]),
            }
        )
    if item or module:
        # Compare formatted input/output vectors too, including side products.
        def rendered(vector):
            return sorted(f"{float(n / minutes):g} × {name(k)}" for k, n in vector.items())

        def components(text):
            return sorted(text.split(" | ")) if text else []

        source = case_rows[(g, b, item, branch)]
        assert rendered(used) == components(source["inputsPerMin" if item else "totalInputsPerMin"])
        if item:
            assert rendered(made) == components(source["outputsPerMin"])
        checks["cycle vectors"] += 1
    return rate, made[main] / minutes, {k: n / minutes for k, n in used.items()}, req


case_rows = {
    (r["factory"], r["buff"], r.get("item", ""), r.get("branch", "")): r
    for r in read("factory-effects") + read("modules")
}
for g, r in recipes.items():
    speed, n, inputs, _ = cycle(g)
    match("plain output", n, r["tonsPerMin"])
    match(
        "plain coal",
        inputs.get(coal, 0) - vector(values[g], "FactoryBase/FactoryInputs").get(coal, 0) * speed,
        r["coalPerMin"],
    )
    rates[g] = (n, inputs)
for r in read("modules"):
    _, n, inputs, req = cycle(r["factory"], r["buff"], r["module"])
    match("module output", n, r["fittedTpm"])
    match("module factor", n / rates[r["factory"]][0], r["factor"])
    assert req == r["requires"]
for r in read("factory-effects"):
    speed, n, inputs, req = cycle(r["factory"], r["buff"], item=r["item"], branch=r["branch"])
    match("specialist speed", speed, r["cyclesPerMin"])
    match("specialist output", n, r["mainTpm"])
    assert req == r["requires"]
for r in read("aqueducts"):
    if r["withWaterTpm"]:
        match("aqueduct", cycle(r["id"], r["buff"], branch="water")[1], r["withWaterTpm"])
split("flows", flows)
split("factory-effects", read("factory-effects"))
# Verify every published chain by summing all positive and negative flows,
# without repeating the producer selection or the recursive walk.
chains = defaultdict(Counter)
for r in read("chains"):
    scenario, g, src = r["enabled"], r["factory"], r["source"]
    ledger = chains[scenario, g]
    minutes = F(r["buildingMinutesOrGatheredTonsPerTon"])
    assert minutes > 0
    if r["sourceRegion"] == "gathered":
        assert src == "145102" and "ash" in scenario
        ledger[src] += minutes
    else:
        assert packages(scenario, recipes[src]["requires"]) == scenario
        n, inputs = rates[src]
        ledger[recipes[src]["good"]] += n * minutes
        for good, qty in inputs.items():
            ledger[good] -= qty * minutes
for r in read("scenarios"):
    scenario = r["enabled"]
    assert {g for s, g in chains if s == scenario} == {
        g for g, r in recipes.items() if packages(scenario, r["requires"]) == scenario
    }
for (scenario, g), ledger in chains.items():
    target = recipes[g]["good"]
    assert target in ledger
    for good, qty in ledger.items():
        match("chain balance", qty, int(good == target))
checks["complete chains"] = len(chains)
for r in read("seasons"):
    high, low = F(r["harvestTpm"]), F(r["floodTpm"])
    match("first season", (high + low) / 2, r["openingTpm"])
    match("steady season", (3 * high + 2 * low) / 5, r["steadyTpm"])
    match("reserve", (high - low) * 72, r["floodReserveAtSteadyDemand"])
# Check residence rates directly against tier lists. A missing rate is a service.
multipliers = {"Low": F(1), "Medium": F(5, 4), "High": F(3, 2), "VeryHigh": F(7, 4)}
index = {(r["house"], r["name"]): r for r in needs}
assert len(index) == len(needs)
for r in needs:
    v = values[r["house"]]
    rate = next(
        i.findtext("NeedConsumptionRate")
        for i in v.findall("Residence7/NeedsList/Item")
        if i.findtext("Need") == r["need"]
    )
    for level, factor in multipliers.items():
        if rate is None:
            assert not r["per100" + level] and not r["tpmPerHouse"]
        else:
            match("household rate", 100 * factor * F(rate), r["per100" + level])
costs = {(r["id"], r["name"]): r for r in read("maintenance")}
staff = []
for r in read("staff-effects"):
    g = r["factory"]
    a = costs[g, r["before"]]
    v = values[r["buff"]].find("MaintenanceUpgrade")
    key = "MaintenanceFactorUpgrade" if r["before"] == "Denarii" else "WorkforceMaintenanceFactorUpgrade"
    pct = num(v, key + "/Value")
    src = a["resource"]
    dest = (
        v.findtext("ReplaceWorkforce/NewWorkforce")
        if v.findtext("ReplaceWorkforce/OldWorkforce") == src
        else src
    )
    assert name(dest) == r["after"]
    match("staff base", a["amount"], r["base"])
    match("staff change", F(a["amount"]) * (100 + pct) / 100, r["adjusted"])
    staff.append(dict(r, requires=packages(item_req(r), recipes[g]["requires"], pack(src), pack(dest))))
split("staff-effects", staff)
cons = []
for r in read("consumption-effects"):
    need = index[r["house"], r["good"]]
    assert need["gate"] == r["gate"]
    v = values[r["buff"]].find("ResidenceUpgrade")
    pct = num(v, "ConsumptionModifierInPercent") + sum(
        num(i, "AmountInPercent")
        for i in v.findall("GoodConsumptionUpgrade/Item")
        if i.findtext("ProvidedNeedProduct") == need["product"]
    )
    change = F(need["tpmPerHouse"]) * (100 + pct) / 100
    match("adjusted consumption", change, r["adjustedRate"])
    cons.append(
        dict(
            r,
            requires=packages(item_req(r), need["requires"]),
            need=need["need"],
            **{"per100" + key: float(change * 100 * f) for key, f in multipliers.items()},
        )
    )
split("consumption-effects", cons)
# A specialist can grant a need, provide it locally, or change its reward.
# Keep these distinct. A provided need does not establish a change in stock usage.
by_house = defaultdict(list)
for n in needs:
    by_house[n["house"]].append(n)
# Scenario totals are complete loadouts, kept apart from incremental DLC folders.
for r in read("population"):
    links = [
        n
        for n in by_house[r["house"]]
        if not n["gate"] and packages(n["requires"], r["enabled"]) == r["enabled"]
    ]
    assert len(links) == int(r["ordinaryLinks"])
    for attr in (
        "Belief",
        "FireSafety",
        "Happiness",
        "Health",
        "Knowledge",
        "Money",
        "Population",
        "Prestige",
    ):
        expected = sum(num(values[n["need"]], "Need/NeedAttributes/" + attr + "/Value") for n in links)
        match("tier attributes", expected, r[attr])
    match(
        "tier workforce",
        F(r["Population"]) * F(r["workforceFactor"]),
        r["unroundedWorkforceFromNeedPopulation"],
    )
for key in ("chains", "population", "scenarios"):
    for scenario in read("scenarios"):
        group = scenario["enabled"]
        write(
            out / "scenarios" / group / (key + ".csv"), [row for row in read(key) if row["enabled"] == group]
        )
home = []
for r in read("specialist-targets"):
    if r["target"] not in by_house:
        continue
    v = values[r["buff"]].find("ResidenceUpgrade")
    if v is None:
        continue
    granted = {i.text for i in v.findall("AdditionalNeedsDemand/Needs/Item/Need")}
    provided = {i.text for i in v.findall("ProvidedNeedUpgrade/Item/ProvidedNeed")}
    affected = {
        i.text for i in v.findall("NeedProvidedNeedAttributes/ChangeNeedAttributesOf/Item/ProvidedProduct")
    }
    for n in by_house[r["target"]]:
        common = {
            "requires": packages(item_req(r), n["requires"]),
            "item": r["item"],
            "specialist": items[r["item"]]["name"],
            "branch": r["branch"],
            "effect": r["effect"],
            "buff": r["buff"],
            "scope": values[r["effect"]].findtext("Effect/EffectScope", ""),
            "tier": n["tier"],
            "need": n["need"],
            "good": n["name"],
            "gate": n["gate"],
            "per100MediumIfActive": n["per100Medium"],
        }
        if n["need"] in granted:
            assert r["effect"] == n["gate"]
            home.append(dict(common, action="unlock", attribute="", base="", change="", result=""))
        if n["need"] in provided:
            home.append(dict(common, action="provide", attribute="", base="", change="", result=""))
        if n["product"] in affected:
            for attr in v.findall("NeedProvidedNeedAttributes/AdditionalNeedAttributes/*"):
                delta = num(attr, "AmountOrPercent/Value")
                assert not num(attr, "AmountOrPercent/Percental")
                base = F(n[attr.tag])
                home.append(
                    dict(
                        common,
                        action="reward at full supply",
                        attribute=attr.tag,
                        base=float(base),
                        change=float(delta),
                        result=float(base + delta),
                    )
                )
split("household-effects", home)
checks.update(Counter(x["action"] for x in home))
# Preserve the actual flags. Some movement values are already expressed in
# game-specific units even with Percental set to zero.
ships = []
for r in read("specialist-effects"):
    if r["allocation"] != "Ship":
        continue
    path = r["field"]
    if path.endswith("/Percental") or path == "Buff/SourceCategory":
        continue
    v = values[r["buff"]]
    assert v.findtext(path) == r["value"]
    flag = v.findtext(path.rsplit("/", 1)[0] + "/Percental", "")
    factor = ""
    if flag == "1" or path.endswith("InPercent"):
        factor = str(1 + F(r["value"]) / 100)
    ships.append(dict(r, requires=item_req(r), percentalFlag=flag, nominalFactorIfPercent=factor))
assert {r["item"] for r in ships} == {i for i, r in items.items() if r["allocation"] == "Ship"}
split("ship-modifiers", ships)
checks["ship fields"] = len(ships)
# Check all leaf fields against original buff nodes, including nested variants.
branches = defaultdict(dict)
for r in read("specialist-effects"):
    group = branches[r["item"], r["branch"], r["effect"], r["buff"]]
    assert r["field"] not in group
    group[r["field"]] = r["value"]
for (item, branch, e, b), fields in branches.items():
    path = "ItemWithBoost/BoostBuffs" if branch.endswith("/boost") else "Effect/Buffs"
    assert b in {i.text for i in values[e].findall(path + "/Item/GUID")}
    wanted = [
        node.text.strip()
        for section in values[b]
        if section.tag not in {"Standard", "Text"}
        for node in section.iter()
        if len(node) == 0 and node.text and node.text.strip()
    ]
    assert len(wanted) == len(fields)
    for key, val in fields.items():
        assert values[b].findtext(key, "").strip() == val, (item, b, key)
        checks["XML modifier fields"] += 1
assert {x[0] for x in branches} == items.keys()
checks["effect branches"] = len(branches)
# Verify the shipped normal-branch product labels without treating omitted
# enhanced/secondary text as a contradiction.
dlc = {"": "base", "Prophecies of Ash": "ash", "The Hippodrome": "hippodrome", "Dawn of the Delta": "delta"}
diff = []
planner = read("planner-specialists")
for r in planner:
    i = r["id"]
    assert items[i]["group"] == r["group"]

    def flag(field, old, new, r=r, i=i):
        if old != new:
            diff.append(
                {
                    "requires": r["group"],
                    "id": i,
                    "name": r["name"],
                    "field": field,
                    "planner": old,
                    "original": new,
                }
            )

    flag("eligibility", dlc[r["plannerDlc"]], r["group"])
    printed = re.findall(r"extra output every \d+ cycles \(([^)]+)\)", r["plannerEffect"])
    actual = sorted(
        name(o.findtext("Product"))
        for b in values[i].findall("Effect/Buffs/Item/GUID")
        for o in values[b.text].findall("FactoryUpgrade/AdditionalOutput/Item")
        if o.findtext("Product") and o.findtext("ForceProductSameAsFactoryOutput") != "1"
    )
    flag("named additional products", sorted(printed), actual)
split("planner-specialists", [dict(r, requires=r["group"]) for r in planner])
for row in diff:
    row["classification"] = (
        "wording"
        if row["id"] == "160060"
        and row["planner"] == ["Honeycombs", "Wine"]
        and row["original"] == ["Honeycomb", "Wine"]
        else row["field"]
    )
write(out / "planner-differences.csv", diff)
assert any(r["id"] == "160513" and r["original"] == ["Pigments"] for r in diff)
# Live Cinis was on Medium. Compare exact reference values, not a rounded UI reading.
for tier in ["Sardines", "Tunics"]:
    rate = F(index["3087", tier]["tpmPerHouse"]) * multipliers["Medium"]
    assert rate * 52 == F("1.16025")
    assert abs(float(rate * 52) - 1 / 0.86) < 0.01
    assert rate * F("94.9") > 2
assert any(
    r["item"] == "160513"
    and r["branch"] == "normal"
    and r["good"] == "2124"
    and r["exactNetPerMinute"] == "-27/40"
    for r in flows
)
assert any(
    r["item"] == "44075" and r["factory"] == "2955" and r["exactNetPerMinute"] == "11/10" for r in flows
)
assert any(
    r["item"] == "149292"
    and r["house"] == "3087"
    and r["good"] == "Sardines"
    and r["branch"] == "normal"
    and r["per100Medium"] == 2.1196875
    for r in cons
)
keys = sorted(set().union(*counts.values()))
write(
    out / "coverage.csv",
    [dict(requires=group, **{key: counts[group][key] for key in keys}) for group in sorted(counts)],
)
write(out / "checks.csv", [{"check": k, "rows": n} for k, n in sorted(checks.items())])
(out / "fingerprints.json").write_text(json.dumps(hashes, indent=2) + "\n")
print(
    len(items), "items,", len(branches), "branches,", len(chains), "chains,", len(diff), "planner differences"
)
