# Anno 117 economy audit · 28 December 2026

**Updated findings** — See the [original XML audit](ROME-XML-AUDIT.md) for revised DLC assignments, specialist effects, seasonal calculations and planner comparisons. This first pass preserves the earlier classification.

**Use houses to calculate demand.** The planner currently multiplies a per-house rate by headcount. This affects the calculator, island shortages and any tasks derived from them. The versioned 3.0 and 5.1 sources agree on all 191 existing residence rates and service markers. Changing the rates alone will leave the unit error in place.

This is an audit of the community calculator's exported economy data against our shipped packs. The tables below preserve the original community classification. The subsequent Shadow comparison checks those records against the Steam installation. Treat ownership as provisional. No planner behaviour or saves changed.

## Coverage

The [5.1 release](https://github.com/anno-mods/anno-117-calculator/releases/tag/5.1) matches [Ubisoft patch 3.0.2](https://www.anno-union.com/updates/anno-117-pax-romana-patch-3-0-2/) from December 10. It covers the three Year 1 gameplay expansions. Cosmetic packs are outside this data set. [Ascent to Power](https://www.anno-union.com/happy-holidays-2026-and-a-brief-look-into-the-future/) is planned for 2027.

| Record type | Base candidate | Prophecies of Ash | The Hippodrome | Dawn of the Delta | Ash + Delta | Review | Total |
|---|---:|---:|---:|---:|---:|---:|---:|
| All records | 1,013 | 134 | 56 | 408 | 3 | 59 | 1,673 |
| Production buildings | 140 | 4 | 0 | 88 | 1 | 0 | 233 |
| Product records | 142 | 3 | 1 | 35 | 0 | 0 | 181 |
| Needs | 81 | 5 | 2 | 61 | 2 | 0 | 151 |
| Tiers | 9 | 0 | 0 | 5 | 0 | 0 | 14 |
| Public services | 25 | 0 | 1 | 13 | 0 | 0 | 39 |
| Specialists | 121 | 46 | 16 | 30 | 0 | 14 | 227 |
| Building buffs | 296 | 68 | 28 | 93 | 0 | 39 | 524 |
| Effects | 124 | 7 | 8 | 53 | 0 | 6 | 198 |
| Deities | 7 | 1 | 0 | 3 | 0 | 0 | 11 |
| Technologies | 10 | 0 | 0 | 7 | 0 | 0 | 17 |

Totals include additional categories listed in counts.csv. Product records include abstract services, currency and permits. The 140 base recipes produce 110 distinct goods. The full set produces 142, plus gathered Obsidian. A production building in two provinces counts as two records. A need can apply to several tiers at different rates.

### What belongs where

- Empty DLC flags alone admit 48 Egyptian factories. The audit checks province, recipe dependencies, consumers, effect sources, targets and owners. Shared assets stay available wherever they have a base use. An item's optional expansion targets do not force the whole item into that expansion.
- Coal is a base good. Charcoal Burners make it in both starting provinces. Coal Mines require Ash, including the Egyptian variant that also needs Delta. The latter and the Egyptian Statuettes and Greco-Roman board game needs are the three combined records.
- Horses are a base good. Their two Roman residence links require the Hippodrome event Privilege of the Public Horse. Delta adds 19 links to existing Latium and Albion tiers.
- The nine existing tiers contain 119 ordinary goods links, 55 services, seven conditional base links and ten expansion links. Three of those ten also require effects. Ordinary means no extra DLC or event gate identified. Tier unlocks, supply choices, coverage and availability still apply.
- Of 135 specialists without an explicit DLC gate, 12 have only unresolved targets, Theudan Ingaeuon has no exported effect and Prokles targets Ash buildings despite lacking an Ash flag. Prokles' Plebeian Statuettes effect stays pending. Other campaign, rival, mythic and Hall of Fame entries may have acquisition requirements. A base candidate need not be available in every save.
- All 227 item rows have Villa allocation. Their 215 distinct normal buff IDs resolve. [Ubisoft also describes ship specialists](https://www.anno-union.com/devblog-an-empire-built-on-specialists/). This export cannot establish the complete ship roster. Across all tables 265 distinct referenced IDs are missing, including targets and functional effects. Missing values must remain unknown.

## Maths and planner impact

### 1. Separate demand from population

[Reference implementation](https://github.com/anno-mods/anno-117-calculator/blob/5.1/src/consumption.ts#L265-L300) uses houses × rate × consumption setting × (1 + applicable percentage modifiers / 100) × share, zero when inactive. Goods have share 1. Service coverage contributes to attributes. [Ubisoft's needs guide](https://www.anno-union.com/devblog-fulfil-needs-your-way/) distinguishes gains per residence from population-based unlocks. The four consumption factors in 5.1 are 1, 1.25, 1.5 and 1.75. The planner's 50–150% range misses 175%.

| Liberti houses | Residents | Sardines at 100%, t/min | Planner today, t/min |
|---:|---:|---:|---:|
| 100 | 100 | 1.785 | 1.785 |
| 100 | 300 | 1.785 | 5.355 |
| 50 | 300 | 0.8925 | 5.355 |

These are controlled examples with sardines active. Keep headcounts for workforce and unlocks. Collect actual house counts by tier for consumption. Preserve old saves as headcounts and flag estimates when house counts are missing. Anno 1800's full-house scaling would multiply the Rome rate twice. See src/lib/engine.ts popTargets, src/lib/ledger.ts houseScale and src/lib/dataset.ts.

### 2. Apply conditions before summing

The shipped pack loses requiresItem during extraction. Liberti bread requires Amphitheatre Splendour IV. With 100 houses the difference is 0 versus 1.6185 t/min and up to 300 extra population. The current supply band alone cannot encode the event. Preserve separate gates for owning the DLC, activating an effect and supplying a need. Keep public-service coverage and need attributes separate. Supply weight alone does not establish unlock thresholds.

### 3. Preserve production units

All 144 shipped province recipes match the original cycles, inputs, fuel and module flags. The 5.1 source preserves those cycles and inputs. All 110 base output chains resolve without cycles, including fuel and feed. Latium leather uses pigs and salt, Albion leather uses pigs and wood. Each Tannery takes 60 seconds. Costs and labour differ by province.

- Base tons/minute = 60 × output amount ÷ cycle seconds. The [5.1 factory model](https://github.com/anno-mods/anno-117-calculator/blob/5.1/src/factories.ts#L216-L234) combines base productivity and ordinary productivity as separate factors, with fertility applied separately.
- Six regional farms accept silos. The Sheep Farm makes 2 t/min. Buff 77960 doubles cycle speed and adds one extra output every third cycle. The [extra output calculation](https://github.com/anno-mods/anno-117-calculator/blob/5.1/src/factories.ts#L655-L664) gives 2 × 2 × 4/3 = 5.333 t/min averaged over whole cycles. Our engine returns 4. A fitted silo takes one wheat every 300 seconds, or 0.2 t/min.
- 28 base factory records burn coal. The data constant is 120 seconds, yielding 0.5 t/min per working building before duration buffs. An [upstream comment](https://github.com/anno-mods/anno-117-calculator/blob/5.1/src/factories.ts#L294-L310) says three minutes. Confirm by timing a continuous run before changing it.
- Workforce factors run from 0.5 for Liberti and Waders to 0.1 for Patricians. Retain the separate maintenance entries for labour and Denarii. Rounding and partial staffing still need game verification.

### 4. Keep specialist effects structured

The shipped 172 specialists include 46 Ash and 13 Hippodrome rows. Release 5.1 adds 55 specialists and changes 92 existing target lists. Some changes add Egyptian targets. Preserve GUIDs, normal and boosted effects, island effects, stackability, exclusions, scope, replacement inputs, additional output cycles and devotion milestones. Avoid deriving calculations from display prose.

Tiranna's newer buff replaces Tyrian Purple with Pigments and supplies extra Pigments every second cycle. The old data gave extra Tyrian Purple. Delta's Consentia Stolata has +50% and +75% variants and an island effect. The audit checks her boosted value and scope. The new Pyramids belief bonus described in patch 3.0.2 has no named match in the export. Confirm its region scaling from game assets.

## Reproduce and inspect

Run `python3 scripts/audit-117.py /tmp/rome-audit-output` from the project. Python 3.9+ with the standard library suffices. Use a fresh output directory. For offline use append `--offline /path/to/sources` with the two upstream params.js files named 3.0.js and 5.1.js. Both commits and file digests are pinned. The script reads JSON without executing downloaded JavaScript. Game data © Ubisoft. [Upstream calculator](https://github.com/anno-mods/anno-117-calculator) tooling is MIT licensed.

| File | How to use it |
|---|---|
| base.json | Filtered candidate data. Optional expansion, effect-gated residence and unresolved links are omitted. Do not install as a planner pack. |
| source-*.json | English record partitions preserving cross-references, including conditional links. Combine with shared.json and consult references.csv. |
| inventory.csv, counts.csv, scenarios.csv | Classification evidence, category totals and eight ownership combinations. Scenarios exclude review rows and count conditional links separately. |
| production.csv, demand.csv | Every recipe and residence link, with upkeep, rates, effect names and need attributes. |
| specialists.csv, specialist-effects.json | Short index and full target and buff trees. A missing ID identifies an extraction gap. |
| planner-demand.csv, planner-production.csv, occupancy.csv | Comparison with shipped pack and worked examples. |
| references.csv, unresolved.csv, changes.csv | Cross-record links, missing references and field differences across releases. Localisation comparison covers English names only. |

## Original game files checked on Shadow

On 28 December 2026 we copied config.rda and zz_patchfiles_302.rda from the Steam installation through Shadow’s direct transfer. The original files and extracts stay outside Git. The local Anno117-original folder in Downloads holds the directories of both archives, SHA256SUMS, assets.xml, properties.xml, templates.xml, texts_english.xml, CSV comparisons and compare.py. The script also reads the two earlier reference and audit folders in Downloads. Patch 302 contained no replacement configuration XML. Earlier patch archives were not copied.

- The assets.xml index has 42,424 distinct GUIDs. All 1,673 audited IDs and all 265 formerly missing references exist. A matching ID establishes identity only. Some entries inherit from other assets, and some are deprecated.
- All 233 exported production rows match on inputs, outputs, cycle time, maintenance and fuel flag. The 35 rows with omitted cycle time inherit the 30-second FactoryBase default in properties.xml. Fuel product 2085 has ProductionTime 120000 ms. Buff 77960 includes +100 productivity and one extra matching product every three cycles.
- All 307 exported residence links match the raw rates or service markers and the IsOnlyAvailableThroughBuff flag. Verify the actual triggering effects and demand behaviour in play separately.
- The original game contains 75 ship allocation records with English names, including eight with DLC03 origin. These are absent from the calculator item export. This count includes special rewards and does not imply all are obtainable in sandbox play.
- Preserve the Item/Origin field independently of ownership. IDs 160081, 160494, 160528 and 160531 have DLC01 origin and 160525 has DLC02 origin despite empty calculator gates. Two were counted as base candidates and three as review. Check unlock conditions before changing eligibility.
- Pyramid service effect 155860 and buff 155857 are present. These alone do not establish the new regional belief scaling.

Remaining verification covers inherited effects, actual entitlement checks, monuments and live production statistics. No save was needed.
