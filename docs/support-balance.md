# Combat logistics and fleet command balance

The artillery trials below use the orbiting drones in `006e1803`. The other trials measured the first implementation in `d101da7d`. See [population balance](population-balance.md) for the revised costs, AI production targets and later skirmishes.

**A repair rig paid off between fights. The new Leviathan paid off with a large escort.** Six fresh tanks and a rig beat seven fresh tanks in 6 of 30 trials. After a 30-second regroup with damaged tanks, the rig side won 27 of 30. Against an opponent spending the flagship budget on extra tanks, the new Leviathan lost every trial with 24 escorts and won all 30 with 40 escorts.

## Orbiting drones under artillery fire

Both players deployed 21 fighting vehicles and five rigs, with 30 armored drones available between them. The armies replaced zero, three or five tanks per side with Siege Striders. Every fight used two armies of the same faction on a flat field. Each row includes three seeds per faction for all five factions. Observation stopped at 60 seconds or when a side lost its last fighting vehicle.

| Striders per side | Mean bays taking damage | Mean drones destroyed | Battles with drone losses | Battles reaching 60 seconds |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 22.73 | 0 | 0/15 | 10/15 |
| 3 | 28.33 | 2.93 | 6/15 | 3/15 |
| 5 | 29.67 | 8.13 | 7/15 | 0/15 |

Each bay counts once if its drone took damage, including a hit the drone later repaired. Destructions count losses to damage, including any rebuilt drone lost again. Crashes after rig destruction are excluded. The three-Strider losses all came from the Ironbloom and Rustborn matchups. With five Striders, both of those factions averaged 20 losses across the two armies. Glassbone tanks fire prisms, so their tank-only matchup caused no shell damage to the drones.

Run `bun tools/support-balance.mjs --artillery --seeds 3 --json` to see the individual results.

## Repair under focus fire

Three tanks focused on a stationary mobile construction vehicle (MCV). Support held position behind it. Neither version of the Leviathan fired in these trials. The MCV died in every case.

| Support | Mean survival | Mean repair Alloy spent | Peak heavy beams on MCV |
| --- | ---: | ---: | ---: |
| None, either version | 22.13 s | 0.09 | 0 |
| Original Leviathan | 25.79 s | 0.24 | 0 |
| One rig | 27.88 s | 13.48 | 2 |
| Two rigs | 28.93 s | 19.94 | 2 |
| New Leviathan | 30.03 s | 0.12 | 0 |
| Two new Leviathans | 30.03 s | 0.12 | 0 |
| One rig and one new Leviathan | 40.60 s | 21.26 | 2 |

Overlapping command fields gave the same survival as a single field. Heavy repairs on the MCV peaked at 30 HP/s with either one or two rigs. Only Glassbone gained time from the second rig, rising from 35.05 to 40.30 seconds. [Split beams](../src/game/sim/factionMechanics.ts#L1555) also hit the rigs. Two rigs could repair each other and keep the MCV covered longer.

A separate host check exercised [fog updates for nonlocal rigs](../src/game/sim/logistics.ts). All five faction pairs matched on survival time, repair Alloy and peak beam count when the rig changed sides. Both sides averaged 27.88 seconds of survival and 13.48 Alloy spent.

Adding one enemy interceptor gave the opponent a way to remove the drones. In ten single-rig trials the interceptor destroyed all three drones every time. Mean MCV survival fell to 24.14 seconds with a rig and 33.69 seconds with both roles. The unassisted MCV still lasted 22.13 seconds.

## Armor engagements

Each side issued one attack-move across a flat lane. A fight ended when one side lost its last armed unit. Deaths count armed units on the supported side. The original Leviathan counted as armed. Against 12 tanks the original Leviathan fired 294 shots across 30 battles. The new one fired zero shots across all trials. The six-tank mirrors without support produced 13 wins, 13 losses and 4 draws in both versions. No trial hit the 120-second limit.

| Tested force | Enemy tanks | Wins in 30 | Mean fight | Mean deaths | Mean repair Alloy |
| --- | ---: | ---: | ---: | ---: | ---: |
| 6 tanks | 6 | 13 | 43.34 s | 5.03 | 0.00 |
| 6 tanks + rig | 6 | 30 | 37.27 s | 2.20 | 25.25 |
| 6 tanks + rig | 7 | 6 | 42.64 s | 5.53 | 27.58 |
| 6 tanks + rig after regroup | 7 | 27 | 33.30 s | 2.60 | 53.33 |
| 12 tanks + 2 rigs | 14 | 8 | 45.84 s | 10.90 | 56.18 |
| 12 tanks + original Leviathan | 12 | 30 | 20.93 s | 1.97 | 2.15 |
| 12 tanks + new Leviathan | 12 | 30 | 23.57 s | 1.40 | 2.40 |
| 40 tanks + new Leviathan + 6 rigs | 61 | 26 | 49.46 s | 28.83 | 158.83 |

The regroup trial started six tanks on each side at 70% hull. One side received a rig, the other a fresh tank. Both held for 30 seconds before advancing. Aurelia accounted for all three losses after regrouping. The clock excludes the wait. Repair Alloy includes the wait, ordinary self-repair and repairs to any allied unit.

## Buying a flagship or extra tanks

The opponent bought as many whole tanks as the same VTX and Alloy budget allowed, using faction prices. That budget covered three extra tanks against the original Leviathan and fourteen against the new one. The opponent left any excess unspent. The test omits the value of the Core itself.

| Escort tanks | Original wins in 30 | New wins in 30 | Mean fight with new flagship | Mean armed losses with new flagship |
| ---: | ---: | ---: | ---: | ---: |
| 12 | 30 | 0 | 22.98 s | 12.00 |
| 24 | 30 | 0 | 35.57 s | 24.00 |
| 40 | 30 | 30 | 41.76 s | 26.43 |
| 60 | 28 | 30 | 32.52 s | 29.90 |

The AI waits for at least twelve armed ground vehicles and favors expanding the army first when it has room for fourteen more tanks. It considers command at 36 combat units, at its combat limit or when population is tight. A Core-powered Leviathan takes zero population in the queue and in the field. The sealed version still needs twelve.

## AI skirmishes

The [AI harness](../tools/support-ai.mjs) observed two Brutal opponents on Rustbasin with seed 2925. Both made all their own production and movement decisions. In a 15-minute game starting with 7,500 VTX, Glassbone deployed three rigs and Ironbloom deployed one. Across repeated launches, 42 distinct drone IDs performed repairs. Neither player produced a Leviathan during the observation period.

In a separate 200-second test, both sides started with factories, research facilities, fourteen tanks, extra harvesters, a banked Core and resources. Glassbone deployed two rigs. Ironbloom deployed a Core-powered Leviathan at 33.2 seconds. Its field reached 26 distinct armed units over the run. Neither observation reached victory. These checks establish that the AI can buy and use both roles. They cannot estimate a faction win rate.

## Reproduce the trials

Run the [field harness](../tools/support-balance.mjs) from the repository root. Each row covers five same-faction pairings, three seeds (1337, 1434, 1531) and two starting sides. Seeds vary formation spacing and separation. The focus-fire layout stays fixed. The first archive contains the original armed unit and simulation. The second contains the initial support release.

```sh
prior=$(mktemp -d)
git archive 70e192ad src | tar -x -C "$prior"
support=$(mktemp -d)
git archive d101da7d src tests/helpers.ts tools/support-balance.mjs tools/support-ai.mjs | tar -x -C "$support"
mkdir "$prior/tools"
cp "$support/tools/support-balance.mjs" "$prior/tools/"
bun "$prior/tools/support-balance.mjs" --seeds 3
bun "$support/tools/support-balance.mjs" --seeds 3
bun "$support/tools/support-balance.mjs" --filter 'Focus / rig' --host
bun "$support/tools/support-balance.mjs" --air-cover
bun "$support/tools/support-ai.mjs"
```

Add `--json` to the field harness for the individual trials. The original version skips cases needing rigs. The main comparison covers 270 original and 510 new trials. The host check adds ten and the interceptor scenarios add sixty.

The field harness uses normal simulation ticks, visibility, movement and damage. It deploys units directly and disables strategic AI, weather, disasters and caches. Production time, population limits, Core capture, terrain and player decisions can change the result in a match.
