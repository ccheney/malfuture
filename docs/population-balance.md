# Population balance in mixed armies

**At the 340 cap, the tested mixed army grew from 134 to 161 field units per side.** With a single Tier 4 Yard at 280, it grew from 110 to 134. Four harvesters and four salvagers now take four slots together, freeing four for the front line.

## Unit costs

Thirteen of the 21 trainable unit types cost less population. Prices, hull stats and damage are unchanged in this pass. Factions use the same population costs for equivalent roles. The [main roster](../src/game/config.ts) and [additional vehicles](../src/game/wave2Factions.ts) supply the base values.

| Role | Unit | Before | Now | Reason |
| --- | --- | ---: | ---: | --- |
| Economy | Harvester, Salvager | 1 | 0.5 | Unarmed workers spend much of the match in transit. |
| Expansion | Mobile Construction Vehicle | 4 | 1 | Occupies one slot until it deploys. A cost above zero keeps mobile hulls subject to the cap. |
| Utility | Sapper | 1 | 1 | Can take a structure or steal a Core on contact. |
| Infantry | Enforcer, Arc-Rocket, Purge | 1 | 1 | Keep the line infantry baseline and the existing price of specialist squads. The Chitin twin order still splits one slot between two units. |
| Recon | Scout | 1 | 1 | Speed, sight and anti-air fire already make it useful in a single slot. |
| Recovery | Tow-Rig | 2 | 1.5 | Its main work is recovery, with some direct fire and repair. |
| Air defense | Interceptor | 2 | 1.5 | Effective against flying units, unable to attack ground units. |
| Transport | Dropship | 4 | 2 | The four passengers still count separately. |
| Repair | Logistics rig | 3 | 2 | Three repair links, no attack and a running Alloy cost. The drones add no population. |
| Disruption | EMP walker | 3 | 2 | Strong temporary control, limited damage. |
| Assault | Flamer | 2 | 2 | High close-range damage and area coverage justify the full two slots. |
| Flanking | Skimmer | 3 | 2 | Excellent mobility with a lighter hull than the main battle tank. |
| Heavy combat | Tank, Gunship, Hive Carrier | 3 | 2.5 | Each contributes sustained damage with armor, aerial mobility or ranged swarm attacks. |
| Long-range fire | Railgun | 4 | 3 | Excellent against armor at range, vulnerable at close quarters. |
| Siege | Siege Strider | 3 | 3 | Its reach and wide splash already reward mass production. |
| Fleet command | Core-powered Leviathan | 0 | 0 | Installing a recoverable Core removes a vault bonus. [Production rules](../src/game/sim/commandCore.ts) cover its entire population cost. |
| Fleet command | Sealed Leviathan | 12 | 12 | The formation bonus grows with army size. No Core has to leave a vault in this ruleset. |

## Construction Yards

The highest completed Yard contributes 75, 130, 200 or 280 population. Each other completed Yard adds 30, up to 340. Upgrading a second Yard does not increase the bonus. A relay pylon extends placement range only.

At Tier 4 the [AI](../src/game/ai/economicSolver.ts) can grow beyond its earlier combat-unit count. It budgets for one MCV at a time, counting units already queued or on the road. It prioritizes emergency defense and worker replacement. The [site search](../src/game/ai/yardDeployment.ts) checks the route, threat and visibility of the footprint. Nomadic Yard limits and the Monolith defender restriction still apply.

Four of five stocked Hard opponents ordered and deployed both MCVs in 39 to 127 seconds, raising capacity from 280 to 310 and then 340. Aurelia won at 125 seconds with two Yards and 310 capacity. Each faction started on Rustbasin with a Tier 4 Yard, twelve extra tanks, production facilities and full storage. The [regression test](../tests/aiCapacity.test.ts) covers the Ironbloom case. Capacity measures the room available for new orders. It does not imply the AI filled every slot.

## AI logistics

The AI aims to keep **four to eight rigs** with an established army. With an online Factory and Radar, the [production planner](../src/game/ai/economicSolver.ts) counts paid rigs alongside surviving ones. It keeps 30 Alloy for repairs after the purchase. Worker replacement, the first response to a threat and urgent objectives can delay a purchase. Rigs spread out behind the fighting groups and retreat below 35% hull.

| Deployed fighters able to attack ground targets | 0–3 | 4 | 5 | 6 | 7–9 | 10–12 | 13–15 | 16–18 | 19+ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Target rigs | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |

The [skirmish harness](../tools/support-ai.mjs) ran Brutal opponents on Rustbasin with Cores enabled. Each series covers five faction pairings with the seats swapped on the same seed, for ten games and twenty AI players. The AI made every purchase and issued every order. Counts include players that built no rigs. A replacement counts as a new build. Peak is the most rigs a player had alive at the same time, averaged over players. Survivors are counted when the game ends or the test reaches its time limit.

| Starting conditions | Mean built | Mean peak | Mean survivors | Players reaching four at once |
| --- | ---: | ---: | ---: | ---: |
| Previous AI, same population prices, 15 minutes, initial seeds | 0.75 | 0.60 | 0.55 | 0/20 |
| 7,500 VTX, 15 minutes, initial seeds | 4.30 | 3.80 | 2.10 | 11/20 |
| 7,500 VTX, 15 minutes, fresh seeds | 2.60 | 2.45 | 1.25 | 5/20 |
| Both sets of openings at 15 minutes | 3.45 | 3.13 | 1.68 | 16/40 |
| Established bases, 200 seconds | 7.55 | 6.55 | 4.80 | 20/20 |

For the initial seeds, the comparison uses `7eb9b2f7`, which has the revised population prices and the previous AI. It averaged 0.75 builds. An intermediate run with Yard expansion in development averaged 0.95. That run predates the new rig targets.

With the revised AI, the 40 players in ordinary openings built 138 rigs in the first 15 minutes. Eight bought none and 16 had at least four together. None had deployed a Leviathan by that point. One game ended before 15 minutes. The AI still needs to reach Radar and fund production while defending its base.

The established bases received fourteen tanks, five extra harvesters, production and research facilities, 20,000 VTX, 5,500 Alloy and a socketed Core each. Every commander fielded four to eight rigs. Fourteen Core-powered Leviathans entered play, all unarmed and using zero population. Their fields reached 364 distinct armed units across the ten games. These conditions test what commanders buy once they can afford support. They do not measure how often a player reaches that point.

## Battle results

Each row shows 40 trials per version, split evenly across all five factions and both starting sides. Counts include the deployed support vehicles and exclude the home crew. Wins refer to the first force. Both sides filled the exact same population cap in each fight. No fight reached the 90-second limit.

| First force vs opponent | Cap | Previous counts | New counts | Previous wins | New wins | Previous mean | New mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Two rigs vs rocket replacements | 75 | 26 vs 30 | 34 vs 36 | 13 | 9 | 35.55 s | 37.19 s |
| Sealed Leviathan vs extra troops | 75 | 25 vs 26 | 28 vs 34 | 22 | 40 | 37.12 s | 33.10 s |
| Gunship wing vs ground column | 130 | 51 vs 51 | 60 vs 60 | 13 | 18 | 31.76 s | 32.44 s |
| Core Leviathan vs same escort | 130 | 52 vs 51 | 61 vs 60 | 40 | 40 | 23.97 s | 24.51 s |
| Sealed Leviathan vs extra troops | 130 | 45 vs 51 | 54 vs 60 | 40 | 40 | 26.59 s | 27.62 s |
| Identical Core fleets | 280 | 110 vs 110 | 134 vs 134 | 20 | 20 | 43.48 s | 41.22 s |
| Identical Core fleets, three Yards | 340 | 134 vs 134 | 161 vs 161 | 20 | 20 | 40.30 s | 38.61 s |

Two rigs displaced six rocket droids before the change and four afterward. The rockets can target exposed repair drones. This test starts both forces at full health. The [regroup trials](support-balance.md) measure the value of healing between engagements.

The gunship wing replaced the first tank pair in each squad with two gunships. The new 18 wins included eight of eight for Glassbone and zero of eight for Ironbloom. Test more opponent compositions before adjusting aircraft costs based on that split.

The sealed command vehicle gained the most at 75 population. This is a hypothetical deployment with technology and production bypassed. The sealed vehicle still occupies 12 slots and an installed Singularity Core still covers the entire population cost. Both versions used these rules. The [equal-resource comparison](support-balance.md#buying-a-flagship-or-extra-tanks) gives the opposing army more tanks for the cost of a flagship. That trade favored extra tanks with small escorts.

## Simulation time

The 280-cap mirror included six rigs and one Core-powered Leviathan per side. Median tick time rose from 0.484 to 0.640 ms. The 95th percentile rose from 1.632 to 2.038 ms. Across the six single-Yard cases, 7 of 158,784 previous ticks and 13 of 156,870 new ticks exceeded the 50 ms simulation interval.

The separate three-Yard series raised the 95th percentile from 1.949 to 2.887 ms. Four of 32,242 previous ticks and five of 30,890 new ticks exceeded 50 ms.

These are wall-clock timings for the simulation step on one machine running both versions concurrently under Bun 1.4.5. Background work and garbage collection can affect individual stalls. Rendering, networking and strategic AI were outside the measurement. A six-player battle could put different demands on the game.

## Reproduce

The AI series starts at seed 2925 or 7321 and adds 97 per pairing. Each command prints a summary to standard error and saves the individual matches as JSON.

```sh
old_ai=$(mktemp -d)
git archive 7eb9b2f7 src tests/helpers.ts | tar -x -C "$old_ai"
mkdir "$old_ai/tools"
cp tools/support-ai.mjs "$old_ai/tools/"
bun "$old_ai/tools/support-ai.mjs" --series > "$old_ai/previous.json"
bun tools/support-ai.mjs --series > /tmp/rig-openings.json
bun tools/support-ai.mjs --series --seed=7321 > /tmp/rig-validation.json
bun tools/support-ai.mjs --series --stocked > /tmp/rig-established.json
```

The [harness](../tools/population-balance.mjs) compares the current tree against the roster in `d101da7d`. Each version ran 240 single-Yard and 40 three-Yard trials. Seeds 887, 934, 981 and 1028 vary starting separation. The teams share a faction, issue one attack-move each and fight until one side runs out of units capable of attacking ground targets.

Each home crew has four harvesters, four salvagers, two droids and a scout. The field force repeats squads of armor, droids, EMP, swarm, air defense and artillery. Rocket droids fill leftover slots. Each side takes two, three or six rigs at 75, 130 or 280 population, except the rocket replacement force. The [roster](../src/game/config.ts) and [faction units](../src/game/wave2Factions.ts) set the individual costs. Direct deployment on a flat field isolates army composition from build time, budget, Core acquisition and terrain.

```sh
prior=$(mktemp -d)
git archive d101da7d src | tar -x -C "$prior"
mkdir "$prior/tools"
cp tools/population-balance.mjs "$prior/tools/"
bun "$prior/tools/population-balance.mjs" --seeds 4 --json > "$prior/before.json" &
before_pid=$!
bun tools/population-balance.mjs --seeds 4 --json > "$prior/after.json"
wait "$before_pid"
bun "$prior/tools/population-balance.mjs" --seeds 4 --max &
before_pid=$!
bun tools/population-balance.mjs --seeds 4 --max
wait "$before_pid"
```

Omit `--json` and output redirection for a terminal summary. The JSON includes the faction, side, seed, elapsed game time and repair Alloy spent in every trial.
