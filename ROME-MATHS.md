# Anno 117 | Offline maths and specialist verification

Steam XML from Shadow, patch archive 302. This pass checks the original XML export and compares selected planner behaviour. It uses the earlier Cinis observations. No new gameplay session was required.

## Planner integration in build 266

New Rome plans and saves start with the base game. The calculator and each tracked save have independent switches for Ash, Hippodrome and Delta. Combined requirements need every named pack. Older calculator links without expansion settings retain the previous Ash and Hippodrome selection. Recheck their population entries because those numbers now mean houses. Tracked headcounts remain separate, and tiers without recorded houses contribute no current demand.

The calculator applies one selected specialist branch to matching production or consumption across the plan. The tracker uses the normal recipe for the number of buildings covered in the productivity editor. It keeps the ordinary recipe on uncovered buildings. Returned inputs reduce net demand. Unrelated by-products, upkeep, workforce, ship effects and supply rewards remain reference information. The model does not infer radius coverage, boost activation or stacking. Seven records under review remain excluded.

Regenerate the numerical data with the two audit output directories, then run the engine checks.

```sh
python3 scripts/build-rome.py "$HOME/Downloads/Anno117-XML-audit" "$HOME/Downloads/Anno117-maths"
npm run test:engine117
node tests/audit117-original.cjs "$HOME/Downloads/Anno117-XML-audit"
```

The eight pack combinations covered 2,590 regional chains and 1,437 specialist recipe cases. The independent 226-case comparison found zero differences in ordinary rates, fitted rates and chain demand.

## Findings before build 266

| Finding | Evidence and consequence |
|---|---|
| Ancharia 149292, Laevinus 160528 and Prokles 160531 | All three lack an Ash label in the shipped specialist pack. The original-file audit places them in Prophecies of Ash. |
| Nearsighted Knapper 156688 | Listed for The Hippodrome. Its unlock path also checks Ash. Treat this as a joint requirement. |
| Tiranna 160513 | The planner names Tyrian Purple as the bonus good. The game catalogue and original XML agree that Pigments replace Tyrian Purple and one tonne of Pigments returns every two cycles. |
| Iacchus 160060 | Honeycombs versus Honeycomb is a naming difference. Wine agrees. |
| Silos | The two-province engine sweep still finds six differences. Sheep and pigs should average 5⅓ t/min instead of 4 and horses 1⅓ instead of 1 under the original-file model. |

The label comparison covers eligibility and named normal-branch extra products for 172 shipped specialists. It does not judge every sentence in the planner. The 226 unmodified production and chain comparisons still pass. The audit changes no application code.

## How to use the files

Use the **base** folder alone for a base-only projection. Add the individual pack folders you own and every joint folder whose packs you own. For example, owning Ash and Delta means combining base, ash, delta and ash+delta. Never add a review folder to a playable projection. It holds seven unresolved or special items and derived cases. For a complete chain or population projection use just one folder under **scenarios**. Those eight folders already include base content.

| Minimum requirement | Specialist records | Factory cases | Workforce or upkeep rows | Consumption changes | Need unlocks, provision or rewards |
|---|---:|---:|---:|---:|---:|
| Base candidates | 392 | 686 | 931 | 12 | 306 |
| Prophecies of Ash | 54 | 96 | 118 | 266 | 8 |
| The Hippodrome | 32 | 29 | 20 | 0 | 26 |
| Dawn of the Delta | 59 | 564 | 676 | 4 | 163 |
| Ash + Delta | 0 | 39 | 54 | 172 | 3 |
| Ash + Hippodrome | 1 | 12 | 0 | 4 | 0 |
| Delta + Hippodrome | 0 | 11 | 8 | 0 | 2 |
| Review, including mixed cases | 7 | 394 | 0 | 0 | 6 |

An item appears once in specialists.csv. Its use on a DLC target can require a different folder. For example, Ash specialist Lucia Bella gives +3 Prestige for Statuettes supplied to Delta Potters or Chanters. Sabazius from The Hippodrome changes Delta Gymnasiarchs' Wine reward from 4 to 8 Money and adds −1 Health. Both are full-supply projections.

- **coverage.csv** counts incremental records by requirement. **checks.csv** lists checks and derived rows. **planner-differences.csv** records the six specialist label comparisons above.
- **flows.csv** gives one row per good and case. Gross input, production and signed net output are in tonnes per minute. Exact fraction columns preserve recurring rates. Positive net output means a surplus. Blank item and module IDs with a blank branch mean unmodified production.
- **household-effects.csv** separates seven unlock links, 40 provision links and 467 full-supply reward adjustments. A provision link alone does not establish how much stock a house consumes. The gate column must still be respected.
- **consumption-effects.csv** shows adjusted rates for 100 fully covered houses at each difficulty. **staff-effects.csv** gives unrounded resource costs. **ship-modifiers.csv** preserves 296 fields across 75 ship items. A nominal percentage factor is shown only for explicit flags or percentage fields. Other values retain game units.
- **specialist-effects.csv** preserves all modifier fields by owning item. **specialist-targets.csv** adds the target's package. **trigger-conditions.csv** preserves boost conditions. Effects that originate from a secondary source require that source to be active. Do not sum normal and boosted alternatives.

## Numerical checks

The verifier used exact fractions to count whole bonus cycles and measured feed and fuel over the corresponding elapsed time. It compared numeric exports with a relative tolerance of 1e−10 and an absolute tolerance of 1e−12. The prior formatted goods lists use six significant digits and were checked at that precision.

- The verifier recalculated 233 base recipe rates across all packs, 15 module attachments, 39 water cases and 11 seasonal projections. All 1,492 scenario and recipe combinations balanced. Summing outputs, inputs and gathered supply across the chain produced one tonne of the requested good and zero net intermediates across 3,556 balances.
- All 1,831 specialist production cases and 15 module cases matched on input and output vectors. All 1,807 workforce or maintenance rows and 458 consumption adjustments matched. The checks include review cases for traceability.
- The verifier matched 4,118 fields to XML buff nodes on 912 effect branches for 545 items. It checked 884 household demand values across four difficulty settings, 736 full-supply attribute totals and 92 workforce projections. These are static model checks. Individual XML fields do not prove effective stacking or acquisition in play.

**Tiranna.** Two cycles of a Loom Weavery use two Cloth and two Pigments, produce two Togas and return one Pigment. At +35% productivity this gives 1.35 Togas/min and net Pigments usage of 0.675 t/min. Boosted, the figures are 1.5 and 0.75. Net consumption alone understates startup inputs.

**Ancharia.** For 100 covered Liberti homes at Medium, Sardines demand is 2.23125 t/min before modifiers, 2.1196875 at −5% and 2.008125 at −10%. For partial coverage apply the reduction only to covered homes. Her population bonus is separate from the consumption multiplier.

**Kollyrist.** The Egyptian recipe uses one Coal and one Lard every 90 seconds. With Macrobius at +20%, each input rises from ⅔ to 0.8 t/min. Coal here is a recipe input. Timed fuel consumption elsewhere follows working time at 0.5 t/min before duration modifiers.

## Limits and reproduction

The Cinis test held 52 Liberti homes fixed as residential population increased from 70.2 to 94.9. The Sardines and Tunics demand bars remained consistent with 1.16025 t/min each at Medium. The precise number is calculated from XML. The live display rounded it. Netter and Tiranna were checked in the catalogue only. Equipped effects, stacking, final rounding, partial supply, acquisition and the Delta-only mine remain open for live testing.

The verifier reuses the earlier audit's scope, resolved targets, eligibility rules and producer selections. It tests the supplied projections and does not independently establish every pool or entitlement. Package folders for research, patrons, services and other source tables follow the record's source group. The earlier physical asset inventory also includes cosmetic, preorder and pass groups. No separate gameplay projection was assumed for those groups.

From the planner repository, use Python 3.9+ and a new empty output directory. The original-file audit generates the intermediate CSVs. The verifier checks the XML fingerprints against that export.

```sh
python3 scripts/audit-117-original.py "$HOME/Downloads/Anno117-original" "$HOME/Downloads/Anno117-reference-5.1/params.json" "$HOME/Downloads/Anno117-XML-audit"
python3 scripts/verify-117-maths.py "$HOME/Downloads/Anno117-original" "$HOME/Downloads/Anno117-XML-audit" "$HOME/Downloads/Anno117-maths-new"
npm run test:engine117
node tests/audit117-original.cjs "$HOME/Downloads/Anno117-XML-audit"
```
