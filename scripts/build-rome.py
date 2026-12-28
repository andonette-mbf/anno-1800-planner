"""Build the planner's compact numerical overlay from the verified local audit."""

import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "src/lib"
src = Path(sys.argv[1])


def rows(key):
    with (src / (key + ".csv")).open() as f:
        return list(csv.DictReader(f))


def slug(s):
    return re.sub("[^a-z0-9]+", "_", s.lower()).strip("_")


def mask(s):
    return sum({"base": 0, "ash": 1, "hippodrome": 2, "delta": 4}[k] for k in s.split("+"))


def tidy(s):
    return re.sub("([a-z])([A-Z])", r"\1 \2", s).replace("_", " ")


assets = {r["id"]: r["name"] for r in rows("assets")}
legacy = json.loads((root / "data-117.json").read_text())["_C"]
ids = {g[1]: g[0] for g in legacy["g"]}
ids["Honeycomb"] = ids["Honeycombs"]


def gid(n):
    return ids.get(n, slug(n))


goods = {"obsidian": "Obsidian"}
factories = {}


def vector(s):
    return {gid(n): float(q) for q, n in (pair.split(" × ", 1) for pair in s.split(" | ") if pair)}


modules = {r["factory"]: float(r["factor"]) for r in rows("modules")}
for r in rows("production"):
    g = gid(r["output"])
    goods[g] = r["output"]
    factories[r["id"]] = dict(
        g=g,
        b=r["building"],
        p=mask(r["requires"]),
        r={"Roman": 1, "Celtic": 2, "Egyptian": 4}[r["province"]],
        s=float(r["seconds"]),
        i=vector(r["inputsPerCycle"]),
        fuel=float(r["coalPerMin"]),
        module=modules.get(r["id"], 0),
    )
assert len(goods) == 143 and set(ids.values()) <= goods.keys()
assert all(i in goods for f in factories.values() for i in f["i"])
needs = []
for r in rows("residences"):
    tid = slug(r["tier"])
    if r["tpmPerHouse"]:
        needs.append(
            [
                mask(r["requires"]),
                tid,
                r["tier"],
                legacy["POP"].get(tid, {}).get("region", 4),
                gid(r["name"]),
                float(r["tpmPerHouse"]),
                [1, 2, 4, 8].index(float(r["weight"])),
                r["gate"],
                r["source"],
                int(float(r["Population"])),
            ]
        )
assert all(n[4] in goods for n in needs)
items = {}
for r in rows("specialists"):
    if r["group"] == "review":
        continue
    items[r["id"]] = dict(
        n=r["name"] + (" (weakened)" if r["id"] == "159270" else ""),
        r=r["rarity"],
        p=mask(r["group"]),
        ship=r["allocation"] == "Ship",
        hint=r["boostHint"],
        effects=[],
        runs=[],
        cons=[],
    )
assert len(items) == 538 and len({r["n"] for r in items.values()}) == 538
groups = {}
targets = defaultdict(set)
for r in rows("specialist-targets"):
    if r["item"] in items:
        targets[r["item"], r["buff"]].add((mask(r["package"]), r["name"]))
fields = defaultdict(dict)
for r in rows("specialist-effects"):
    if r["item"] in items:
        fields[r["item"], r["branch"], r["buff"], r["scope"]][r["field"]] = r["value"]
for (id, branch, buff, scope), fs in fields.items():
    fx = []
    for path, v in fs.items():
        tag = path.split("/")[-1]
        prefix = path.rsplit("/", 1)[0]
        if tag in [
            "Percental",
            "SourceCategory",
            "AdditionalFunctionalEffect",
            "NewInput",
            "AdditionalOutputCycle",
            "ForceProductSameAsFactoryOutput",
        ]:
            continue
        if "/AdditionalOutput/" in path:
            if tag == "Amount":
                product = assets.get(fs.get(prefix + "/Product"), "main product")
                fx.append(f"+{v} {product} every {fs[prefix + '/AdditionalOutputCycle']} cycles")
        elif tag == "OldInput":
            fx.append(assets[v] + " → " + assets.get(fs.get(prefix + "/NewInput"), "removed"))
        elif tag in [
            "OldWorkforce",
            "NewWorkforce",
            "ProvidedProduct",
            "ProvidedNeedProduct",
            "ProvidedNeed",
            "Need",
            "AddedFertility",
            "Product",
            "Workforce",
        ]:
            fx.append(tidy(tag) + " " + assets.get(v, v))
        else:
            label = prefix.split("/")[-1] if tag == "Value" else tag
            if label == "AmountOrPercent":
                label = prefix.split("/")[-2]
            unit = (
                "%"
                if fs.get(prefix + "/Percental") == "1"
                or "Percent" in label
                or label == "ProductivityUpgrade"
                else ""
            )
            fx.append(
                ("+" if v.isdigit() else "")
                + v
                + unit
                + " "
                + tidy(
                    label.removesuffix("Upgrade")
                    .removesuffix("InPercent")
                    .removesuffix("Percent")
                    .removeprefix("Buff")
                )
            )
    ts = tuple(sorted(targets[id, buff]))
    if fx:
        items[id]["effects"].append(
            [
                branch,
                scope,
                groups.setdefault(ts, len(groups)),
                ", ".join(fx),
            ]
        )
exact = defaultdict(dict)
for file in sorted(Path(sys.argv[2]).glob("*/flows.csv")):
    with file.open() as fh:
        for x in csv.DictReader(fh):
            if x["item"]:
                exact[x["item"], x["branch"], x["factory"]][gid(x["product"])] = float(x["netOutput"])
for r in rows("factory-effects"):
    if "review" in r["requires"]:
        continue
    f = factories[r["factory"]]
    ledger = exact[r["item"], r["branch"], r["factory"]]
    rate = ledger[f["g"]]
    inputs = {g: -v for g, v in ledger.items() if v < 0}
    outputs = {g: v for g, v in ledger.items() if v > 0 and g != f["g"]}
    fuel = inputs.pop("coal", 0) if f["fuel"] else 0
    items[r["item"]]["runs"].append(
        [
            mask(r["requires"]),
            r["branch"],
            r["factory"],
            rate,
            {g: n / rate for g, n in inputs.items() if n},
            fuel,
            {g: n for g, n in outputs.items() if n},
        ]
    )
homes = {r["house"]: slug(r["tier"]) for r in rows("residences")}
for r in rows("consumption-effects"):
    items[r["item"]]["cons"].append(
        [r["branch"], homes[r["house"]], gid(r["good"]), float(r["modifierPct"])]
    )
data = dict(
    season=[r["factory"] for r in rows("seasons")],
    water=[r["id"] for r in rows("aqueducts")],
    goods=goods,
    factories=factories,
    needs=needs,
    services=[
        [
            mask(r["requires"]),
            slug(r["tier"]),
            r["name"],
            [1, 2, 4, 8].index(float(r["weight"])),
            int(float(r["Population"])),
        ]
        for r in rows("residences")
        if not r["tpmPerHouse"]
    ],
    groups=list(groups),
    items=items,
    source=json.loads((src / "fingerprints.json").read_text())["assets.xml"],
)
(root / "rome-verified.json").write_text(
    json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
)
