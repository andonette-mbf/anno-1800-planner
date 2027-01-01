# Anno 117 Pax Romana | Original game data audit

See the [offline maths verification](ROME-MATHS.md) for chain balances, cross-pack specialist calculations and the Cinis results.

Steam installation on Shadow · 28 December 2026 · patch archive 302

**The planner agrees with the game files on all 226 unmodified production cases tested.** The largest calculation risks are using residents to scale household demand and omitting extra silo output. The shipped specialist list also leaves out all 75 ship records found in this installation.

Open `index.html` in the extracted audit folder to search by name or GUID and filter by pack. For the evidence behind an entry, use its GUID in the CSV files and the corresponding `specialists-*.json`. The raw archives remain local. This audit leaves the planner and saves unchanged.

## Which content belongs to which pack?

The game's DLC controller 410027 maps product IDs to asset groups. Each of the 42,424 unique assets appears once in the nine package files. Group membership describes where a record lives. The scenario and specialist tables additionally trace requirements through unlock actions and dependencies. A shared record can still be locked, internal, deprecated or tied to a quest.

| Physical group | Asset records | Production recipes |
|---|---:|---:|
| Outside named DLC groups | 31,845 | 140 |
| Prophecies of Ash | 1,600 | 4 |
| The Hippodrome | 1,319 | 0 |
| Dawn of the Delta | 7,542 | 89 |
| Year 1 Pass | 5 | 0 |
| Preorder bonus | 4 | 0 |
| Marvellous Mosaic Pack | 36 | 0 |
| Blooming Cities Pack | 31 | 0 |
| Echoes of Kassandra Pack | 42 | 0 |

All eight combinations of the three gameplay packs have separate projections in `scenarios.csv`. Base has 110 produced goods and nine housing tiers. With all three enabled, 233 recipes make 142 distinct goods across the provinces. Gathered Obsidian brings the goods total to 143. The Hippodrome changes needs and specialist availability without adding production recipes.

The Egyptian mine 152245 belongs to Delta. I found no explicit Ash requirement for this mine, so the projection includes it with Delta alone. This differs from the earlier community-based assumption and needs a Delta-only play check. The Roman and Celtic mines require Ash. Three Egyptian consumption links involving needs 151737 and 151753 also depend on Ash.

## Production and supply

The planner test requested one tonne per minute of each of 113 goods in Latium and Albion. All unmodified rates and upstream quantities matched, including fuel. This covers the shipped planner's two provinces. The separate XML model covers Egypt too. The 3,556 rows of `chains.csv` use a local producer first, then the first available import, at full utilisation without optional modules. Obsidian ends the chain. Dependency checks found no unresolved production cycles in the eight scenarios.

| Calculation | Finding |
|---|---|
| Cycle time | 198 recipes specify a time. The remaining 35 inherit 30 seconds from FactoryBase. Output per minute is quantity per cycle × 60 ÷ seconds. |
| Coal | 41 recipes use fuel, including 28 base recipes. One coal lasts 120 seconds of operation, or 0.5 t/min. Extending duration by 20% yields 60 ÷ 144 ≈ 0.4167 t/min. |
| Silos | Buff 77960 doubles cycles and adds one matching output every three cycles. Long-run output is 2 × 4/3 = 8/3 of base. One wheat per 300 seconds is 0.2 t/min. |
| Dovecotes | Buff 153822 gives 1.5 × 6/5 = 1.8 times base output. The module table covers ten silo and five dovecote attachments. |

**Six silo discrepancies** occur across the two planner provinces. For each province the planner gives 4 t/min for sheep and pigs where the XML model gives 5⅓, and 1 t/min for horses where it gives 1⅓. These are long-run averages. Extra output arrives in discrete cycles.

For the 11 seasonal production lines, the first 120 minutes of harvest and 120 of flood give (120 × 2 + 120 × 0.25) ÷ 240 = 1.125 times baseline. Later harvests last 180 minutes, giving (180 × 2 + 120 × 0.25) ÷ 300 = 1.3. This explains the community calculator's +30% steady average. A Reed Gatherer makes 4 t/min during harvest and 0.5 during flood. Sustaining 2.6 t/min through a full flood requires (2.6 − 0.5) × 120 = **252 tonnes in reserve** at flood onset, ignoring transport delays.

## Houses and services

The 14 tiers contain 307 links across 211 ordinary goods needs, 86 service links and ten conditional needs. `residences.csv` includes rates, weights, granting effects, eight attributes and demand per 100 houses at multipliers 1, 1.25, 1.5 and 1.75. The per-house interpretation follows the residence configuration and the earlier calculator documentation. A controlled occupancy test in Rome is still needed.

For example, at ordinary consumption, 100 Liberti houses with Sardines active use **100 × 0.01785 = 1.785 t/min**. Entering 300 residents gives 5.355 t/min under the planner's headcount formula. Holding active needs and modifiers constant is essential when testing this difference.

Liberti Bread requires Amphitheatre Splendour IV (159339). When enabled and fully supplied it costs 1.6185 t/min per 100 houses and contributes three people per house. The Hippodrome effect 156267 enables Horses for Equites and Patricians. Prokles 166495 enables Statuettes for Plebeians.

Supply weights and the 60 category upgrade thresholds serve different purposes. The oversupply bonus is 0.2. The 92 scenario and tier rows in `population.csv` sum raw attributes at full ordinary supply. They exclude conditional activations, oversupply and runtime rounding. They cannot predict actual occupancy on their own.

## Specialist effects

| Projected requirement | Villa or Guesthouse | Ship | Total |
|---|---:|---:|---:|
| Base candidates | 326 | 66 | 392 |
| Ash | 53 | 1 | 54 |
| Hippodrome | 32 | 0 | 32 |
| Delta | 51 | 8 | 59 |
| Ash and Hippodrome together | 1 | 0 | 1 |
| Unresolved or special | 7 | 0 | 7 |
| **Total** | **470** | **75** | **545** |

The 545 effect-bearing item records reference 907 distinct buffs. The exports trace 912 branches, 4,118 individual modifier fields and 73,789 target links. All direct specialist buff IDs and expanded targets resolved. The ship group includes 72 Captains and three Specialists. The 172 shipped planner entries map by unique name to 110 base candidates, 49 Ash, 12 Hippodrome and one joint requirement.

- Nearsighted Knapper 156688 sits in the Hippodrome group. Unlock action 174728 also checks Ash through 174727. Counting it separately avoids double counting.
- Unlock pools tie mythics 160081, 160494, 160528 and 160531 to Ash and 160525 to Hippodrome. Ancharia 149292 belongs to Ash.
- Four test records, quest record 157067 and Hall of Fame records 166523 and 172289 remain outside the playable projections. Delta-themed names or art alone are insufficient evidence of entitlement.
- Tiranna 160513 replaces Tyrian Purple with Pigments. In the normal example, 1.35 t/min of Togas consumes 1.35 Cloth and 1.35 Pigments, returning 0.675 Pigments. Boosted output is 1.5 and net Pigments use is 0.75 t/min. Keep gross input and returned product separate when planning startup stock.

Use `factory-effects.csv` for 1,831 individual production cases, `staff-effects.csv` for 1,807 unrounded workforce and upkeep cases, and `consumption-effects.csv` for 458 consumption cases. These isolate effects. They do not establish how every combination stacks. Check the raw branches and boost conditions for secondary, mythic or conditional modifiers. Where an input replacement lacks a successor, the model treats it as removal pending a play check.

## Other systems and reference differences

The export includes 709 construction cost rows, 505 maintenance rows, 39 services, 39 aqueduct records, 249 research records and 264 patron effect rows. Three Gambling House currency entries lack an explicit amount and remain blank. The eleven patrons have 242 local milestone rows, eleven dominant effects and eleven wonder effects. No interpolation is assumed between milestones.

Pyramid project 152976 links to effect 155860 with secondary buff 189166. Following the linked regional effects yields flat belief per island of 1,500 in Aegyptus, 800 in Latium and 500 in Albion. The similar unlinked 189165 is excluded.

Across 57 comparison categories against community release 5.1, **18,614 of 18,750 checks matched**. The 136 differences in `differences.csv` are review cases. They include 79 target-set differences outside items, 38 regular, boosted or mythic link differences, nine package assignments, four stacking flags, three scope differences and three interpretation differences. Some secondary effects are simply represented elsewhere. All 227 overlapping item target sets matched. The other 318 XML items include test and reward records.

The three interpretation cases concern Ceres 43610 increasing a module limit by 50% rather than directly increasing productivity, Epona 108018 with an unnamed product, and the seasonal average explained above. The wider XML reference scan found twelve dangling links to eight IDs in `dangling.csv`. These are separate from the earlier 265 community references resolved by the original files.

## Reproduce and verify

The source folder contains assets.xml, properties.xml, templates.xml and texts_english.xml extracted from the Shadow Steam installation. See `fingerprints.json` for SHA-256 fingerprints of the extracts and comparison data. The audit follows parent assets and relevant template and property defaults. It does not simulate the entire game engine or merge every inherited list in unrelated records.

Run from the planner repository with dependencies installed and the local extracts in Downloads.

```sh
python3 scripts/audit-117-original.py "$HOME/Downloads/Anno117-original" "$HOME/Downloads/Anno117-reference-5.1/params.json" "$HOME/Downloads/Anno117-XML-audit"
npm run test:engine117
node tests/audit117-original.cjs "$HOME/Downloads/Anno117-XML-audit"
```

The last command writes `engine-comparison.json` and exercises the offline viewer. The next verification step is a controlled game session measuring fixed-house occupancy changes, complete silo cycles, modifier stacking and rounding, and DLC-only unlocks. This snapshot covers the installed files. It cannot establish whether a later build has been released.
