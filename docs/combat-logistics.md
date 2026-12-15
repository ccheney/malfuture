# Combat logistics and fleet command

**MALFUTURE design proposal · Five new repair rigs and a new role for the Apex Leviathan**

Give every faction two unarmed support vehicles. A **combat logistics rig** sends three heavy drones to save individual units under fire. A **fleet command vehicle** gives an entire formation more firepower and staying power. Convert the existing tier 4 Apex Leviathan into the command vehicle. Keep each faction's current name for it.

The rig rewards close positioning. The Leviathan asks a harder question. Is this push worth pulling a Singularity Core out of the vault and putting it on the road?

[Midjourney prompts for all five factions](combat-logistics-prompts.md) · [Fleet command specifications](#7-the-apex-leviathan-as-fleet-command) · [Command rings](#8-five-command-hulls-and-fields)

See the [support matchups](support-balance.md) and the [population and AI trials](population-balance.md) for measured results. Chapter 9 records the game behavior the design started from.

## 1. The moment to build around

Three damaged vehicles push through an intersection. One drone settles above each. The scout breaks away at 18% hull. Three enemies turn on a tank that's still at 55%. The scout keeps its drone. The third drone leaves a lightly damaged hauler, banks across the road and starts a second repair on the tank.

A hit cracks the casing of the first drone over the tank. As the pressure eases, the second drone repairs the casing while the first keeps working. If the tank dies, its drone takes another job. **If the rig dies, every beam cuts out together.** The three drones tumble out of the air and explode in separate impacts on the street.

The commander decides how much risk to take with the rig. Moving closer gets help there sooner. Holding back reduces the risk of losing all three drones at once. The player never needs to click through a stack of wounded units.

## 2. Five different ways to rebuild a hull

| Faction | Combat logistics rig | Heavy drone | Repair effect and sound |
| --- | --- | --- | --- |
| Ironbloom Syndicate | **Slagjaw**. A tracked union rolling mill with twin flues and three exposed stamping presses. | **Hammerhead**. Two slabs of blast plate slide apart on a steel crosshead. | White-hot rivets race down twin orange rails. They hammer a split seam shut in three heavy knocks. |
| Glassbone Collective | **Shardspine**. A fork of floating cobalt glass grown around an arcology cable splicer. | **Splinter**. A black diamond suspends two detached triangular blades of glass. | A hairline ray splits through a moving prism. A fan of cold facets tessellates over the break with a sharp glass chime. |
| Chitin Covenant | **Goreweaver**. A six-legged forge organism with three breathing cysts between violet ribs. | **Marrow Tick**. A plated scarab with six hooked limbs and a pulsing acid-green abdomen. | Tendons ferry bright beads of resin into the wound. Branching veins tighten, then harden into shell with a wet crack. |
| Aurelia Directorate | **Praetor**. Three porcelain spires rise from an open annular hover deck. | **Lictor**. Three heavy ivory arcs rotate independently around a gold seal. | A fine guide ray places a point above the ally. Gold hoops descend vertically, compress around the hull and stamp it with a low bell tone. |
| Rustborn Nomads | **Pit Boss**. A six-wheel diesel workshop with an offset cab, a bent hoist and three mismatched cradles. | **Chain Dog**. An armored flying winch with unequal ducted lift fans and one exposed flywheel. | A sagging chain runs a scrap plate to the breach. A blue-white weld flashes, the ratchet skips and the chain reels in. |

The silhouettes should still identify the faction in black and white. A Hammerhead brakes hard, a Splinter snaps to a new angle, a Marrow Tick scuttles through the air, a Lictor glides and a Chain Dog swings under its load. All five share the same flight speed and repair timing. The chain never pulls or slows an ally.

Apply normal faction costs, speed and hull bonuses. Give Glassbone and Aurelia hover movement over water. Keep the other three rigs on ground routes. Test these differences before adding faction-specific repair bonuses.

## 3. Place in the roster

Build the rig at the **Factory** with **Radar**, at tier 2. Put it alongside the Hive Carrier in the vehicle drone category. Show the three drone positions in each portrait. Leave the turret and launch tubes off every chassis.

| Base specification | Proposed value | Gameplay consequence |
| --- | --- | --- |
| Repair rig | 1,000 HP, speed 5.4, sight 10 | Keeps pace with a tank column. Medium durability comes from hull HP, with no special damage reduction. |
| Production | 1,000 VTX, 280 Alloy, 2 population, 15 seconds | Occupies a Factory slot that could produce another fighting vehicle. The price includes three drones. |
| Heavy drone | 180 HP, 20% damage reduction against ordinary hits, speed 20 | 225 effective HP against those hits. Each is a separate flying target. Armor bypass still works. |
| Reach | 12 world units from rig to patient, 4 from drone to patient, both measured horizontally | Both limits apply during repair. A direct flight from the deck to beam range at the outer edge takes 0.4 seconds after launch. |
| Repair | 18 HP/s on the first beam, 12 more on the second | 54 HP/s across three patients or 30 plus 18 across two. A single patient can never take a third beam. |
| Upkeep | 0.018 Alloy per HP restored | Three fully occupied beams cost 0.972 Alloy/s. Charge the rig's player only for actual HP delivered. |

A base tank deals about 42.8 damage per second before modifiers. Two drones can buy time against one such tank. Even uninterrupted repairs leave a deficit of about 12.8 HP/s. This estimate ignores volleys, travel, other repair sources and upgrades. See the source values in ch. 9.

> **Three independent locks**
>
> Three craft let the player see a loss of capacity and follow a handoff. A larger flight could cover more patients, at the cost of more targets and overlapping beams. If the screen gets crowded, simplify the effects at distance and keep all three bodies.

## 4. Orders and eligibility

A mixed attack-move puts the rig about four world units behind the group's fighting vehicles. It stops when they engage and resumes with them. Direct movement overrides formation placement. Hold keeps the chassis still while drones work. Stop clears movement. The rig never pursues an enemy or chases a patient on its own.

Computer commanders aim for **four to eight active rigs** in an established army. They order the first at four deployed fighters, reach a target of four at seven fighters and add one for each additional three fighters up to eight at nineteen. Ground-capable infantry and aircraft count alongside armor. Workers, decoys, support vehicles and passengers do not count. Each rig in production counts toward the target. Replacements can bring total purchases above eight over the course of a match.

The AI keeps enough Alloy for repairs, covers immediate threats first and spreads rigs across fighting groups. Rigs withdraw below 35% hull. They contribute nothing to combat strength or minimum attack counts. Neither chassis nor drones can fire, ram for damage, capture, salvage or apply hostile effects.

A heavy drone can repair a damaged unit belonging to its player or a current ally. Check that the patient is alive, in play and visible to that player before every transfer.

| Eligible | Excluded |
| --- | --- |
| Droids, vehicles, harvesters, deployed aircraft, Leviathans and other rigs | The drone itself, its own rig, transported or garrisoned units, enemies, neutral parties and ceasefire partners |
| Other heavy drones, including siblings, plus deployed self-repair and Repair Depot drones | Docked craft, falling bodies, wrecks, cosmetic drones and Hive sorties that have no individual HP |
| A mobile construction vehicle while it is a unit | Every structure, including that vehicle's deployed yard, walls, turrets, Wonders and unfinished buildings |

Restore hull HP only. Leave shields, ammunition, drone counts and status effects alone. Keep existing Depot, Sapper, Tow-Rig and vehicle repair rules intact. The rig trades the usual micro-drones for the three drone bays. It depends on other sources for its own repairs.

> **Shared repair limits**
>
> Count assignments from every allied rig against the same patient. Other rigs and all repair drones accept just one drone each. When a beam breaks, the remaining active beam immediately receives the full first-beam rate. Mutual aid stays possible, including two damaged siblings repairing each other. A per-owner limit would let several rigs concentrate on a single Leviathan. The shared limit favors spreading them across a formation. If support pairs still stall battles, halve the rate on support recipients first.

## 5. Triage under fire

Every two simulation ticks (100 ms), reassess the local fight. If no damaged allies need it, a spare drone can move toward a full-health unit under fire from three or more enemies. It spends no Alloy and lights no beam until HP drops. Count distinct **visible** hostiles actively engaging each patient in range. Ignore queued orders, hidden sources and stale targets. Measure actual hull damage taken within reach of an allied rig over the last second, before healing. A burst from fog can raise urgency through lost HP without revealing who fired.

1. **Cover emergencies first.** A patient qualifies at or below 25% hull, under fire from at least three enemies, or within two seconds of destruction at the recent damage rate. For competing emergencies, serve the shortest estimated survival first, then the lowest HP fraction. Estimate survival by dividing remaining HP by recent damage per second. Treat zero damage as infinite survival time. Assign the nearest available drone to each emergency in that order.
2. **Use spare drones where they change the outcome.** Give an endangered patient still taking fire a second beam before topping up a safe unit. Assign routine first beams by lowest HP fraction, then higher attacker count, then shorter travel time. Once everyone has coverage, double up on the most damaged eligible patient. Break remaining ties by stable patient and drone IDs. Count inbound assignments. Recalculate after each reservation.
3. **Keep a useful lock.** Hold routine assignments for at least 0.4 seconds. After that, switch routinely only when another patient has at least ten percentage points less hull remaining. A new emergency can interrupt immediately at the next evaluation. Reuse the closest available drone, including one already in flight. No return to the rig between jobs.
4. **Stop invalid transfers immediately.** Full HP, death, loss of vision, changed allegiance or either range limit cuts the beam that tick. A moving drone can retain its approach while its patient remains inside the rig's radius. A failed approach expires after 0.6 seconds without progress.

When a patient leaves the 12-unit radius, the drone switches to an ally in range or returns home. Once repairs finish and focus fire ends, return to the deck. No Alloy means no repair or lit beam. Pay for the last fractional HP that available Alloy covers. Recall after one second without funds, then resume automatically when funded.

> **Emergency handoffs**
>
> Lowest HP alone would send the spare drone to the retreating scout in ch. 1. The emergency rules protect both units when two drones are available. Recent damage can overstate danger after a single hit. If that causes false switches, shorten the damage window and keep the immediate response to visible focus fire.

## 6. Drone life and loss

Each rig owns three permanent slots. Each slot remembers its drone's HP through docking. A damaged idle drone can stay out for a sibling to repair. Docking never heals it for free. Losing a drone removes one lock. Rebuild one empty bay at a time in 15 seconds, starting after four seconds without damage to the rig or its flight. Pause progress under renewed fire. Replacements cost time only.

While repairing, drones circle the patient at varying heights, radii and speeds. A second drone uses the opposite arc. Two drones repairing each other circle their shared midpoint. The game derives flight paths from the match seed, simulation clock and entity IDs so the same flight continues after a save or replay.

Enemy units that can hit air can select and destroy individual drones. A ground blast can also catch a low-flying rig drone inside its splash radius. Mortars and artillery pass along 25% of the splash damage and tank shells pass along 16%. Distance falloff, drone armor and command protection still apply. A direct anti-air hit follows the normal air damage rules. EMP on one drone stops its work. EMP on the rig suspends all three beams and fabrication until recovery. Pulling the rig back draws its flight away from hostile air defenses.

On rig death, invalidate its three slots **before any further repair**. Remove deployed drones from targeting and release their reservations immediately. Carry each last pose and velocity into a visual fall. Docked drones burn inside the wreck. Cancel replacements. Another rig cannot adopt a falling drone. A crash deals zero damage, creates no salvage and grants no additional kills.

Offset two repair effects to opposite sides of the same hull. During a handoff, cut the old link before the drone banks. Play one repair loop per rig, with a distinct pickup for each new link. The rig's death cuts the loop mid-note. Its drones keep their last direction as they fall for roughly half a second. Impact bursts follow the faction's materials, from molten slag to shattered porcelain.

At battle zoom, simplify each effect to its characteristic shape and a bright closing mark. Reduced motion keeps a steady link, short fall and dim impact. On selection, three bay marks distinguish docked, working, disabled and rebuilding drones. Show rebuild time in the inspector. Suggested production copy reads *Three armored drones repair allied units and drones under fire. Uses Alloy.*

## 7. The Apex Leviathan as fleet command

Turn the most expensive tank into the unit the fleet commander personally positions. It moves with the column and projects its bonuses continuously. Alone, it can survive a long time and win no firefight. Remove its guns, automated attacks, damaging collision, interception and defensive abilities. Its durability comes from the hull. It cannot capture objectives or salvage.

| Tier 4 specification | Proposed base value | Reason |
| --- | --- | --- |
| Factory with Tech | 12,000 VTX, 3,400 Alloy, one socketed Singularity Core | 3.75 times the current VTX, four times the Alloy, plus a contested objective. |
| Commitment | 72 seconds, zero population with a Core, 12 with a sealed reactor | A reserved Core pays the full population cost, even at the cap. |
| Hull | 12,000 HP, speed 4.4, sight 14 | 2.5 times the current base hull. About 15% slower than a base tank. Keep normal faction modifiers. |
| Field | Radius 30 world units, or 15 tiles, centered on the hull | 2.5 times the current live radius and 6.25 times the area on open ground. |
| Fire control | +30% outgoing weapon damage | Apply once at firing. A 100-damage hit becomes 130 before the target's modifiers. |
| Armor coordination | 25% less incoming damage that respects armor | Apply at impact. Divide by 4/3 so 100 becomes 75. Preserve radiation and armor bypass. |
| Logistics coordination | +20% flight speed for heavy repair drones in the field | Speed rises from 20 to 24. Repair throughput and Alloy cost stay fixed. |

Use three physical emitters on every command hull. Each powers one of these bonuses automatically. Show a count of boosted allies when selected. On a mixed attack-move, keep the Leviathan eight world units behind the fighting line. It never drives toward an attack target. Direct movement always takes precedence.

Count living, deployed friendly and allied units, including air units, workers, rigs and individual drones. Apply only bonuses the recipient can use. A worker gains protection and remains unarmed. Exclude structures, cargo, swarms without individual bodies and all command vehicles, including the source. Distance is horizontal, measured center to center. The boundary counts as inside.

Apply one field per recipient, even across allied players. Choose the nearest active command vehicle, breaking ties by ID. Recheck on movement, death, EMP and diplomacy changes. EMP stops the affected source for the full disable. The next valid source takes over immediately. Losing coverage never cancels damage already assigned to a shot.

> **One flagship by choice**
>
> Skip a hard cap. A second command vehicle can lead a separate front, but overlapping fields give no extra bonus. At equal base prices, the first costs almost 15 tanks in VTX alone. Ten tanks inside gain the firepower of three more and can absorb one third more ordinary damage. Small groups should prefer buying vehicles.

### 7.1. One recoverable Singularity Core

Reserve one specific Core in the player's own Yard or Tech vault when the order enters the queue. It still grants vault benefits and can be stolen. Block voluntary spending and duplicate reservations. Cancellation releases the reservation. If the Core is stolen or its socket destroyed, cancel the order and refund the paid resources once. Never recreate a lost Core.

On deployment, transfer that same Core into the command hull. Remove its vault bonuses and socket credit. Show the loss of a vault tier or an active Ascendance countdown in the order preview. The mobile Core retains its public objective marker. Keep the surrounding army hidden by normal fog rules.

The installed Core powers the hull. Skip the ordinary carrier speed penalty and automatic socketing. Prohibit picking up a second Core. On destruction, collapse the field immediately and drop the same Core at the nearest safe location for either side to recover. Omit the usual damaging drop shockwave. No extra Core spawns.

Provide a voluntary **Decommission** order beside a valid friendly socket with capacity. Retire the vehicle, return the Core to that socket and refund no VTX or Alloy. This lets the commander pursue Ascendance without sacrificing the hull to an enemy. Validate the socket and transaction together on the host.

> **Core access**
>
> Installing the Core puts a recoverable prize on the battlefield. A permanent sacrifice would remove the chance to steal it back. In matches configured without obtainable Cores, offer a sealed reactor for 16,000 VTX and 4,500 Alloy total, with identical stats and no drop. Set that rule at match creation. A player who lacks a Core in a Core-enabled match cannot buy the substitute. Use a sealed, dark housing on the model so opponents can see there is no prize to recover.

### 7.2. Interaction with combat logistics

A Leviathan can receive the normal two repair beams. At 30 HP/s it takes 200 seconds and 108 Alloy to restore half its base hull. No command field protects the Leviathan itself. A rig inside its field takes less damage, and a heavy drone inside can reach the next ally sooner.

The tightest balance check is a regular tank under both systems. One base tank's 42.8 damage per second falls to roughly 32.1 against a boosted target. Two heavy drones still leave about 2.1 HP/s of damage before other modifiers. Other repair sources can erase that margin. Measure this combination first.

For the AI, budget for one Leviathan after a force of twelve armed vehicles can escort it. Keep the Core socketed during a winning Ascendance countdown. Withdraw command below 40% HP. Keep it out of siege and attack counts.

## 8. Five command hulls and fields

Keep the [existing Leviathan names](../src/game/factionLore.ts#L358). Replace the offensive silhouette with an exposed Singularity Core suspended in its gyroscope and three large emitters. The command field has a precise ground edge and an open center. It never blocks movement or projectiles.

| Faction and flagship | Command hull | Field at full power |
| --- | --- | --- |
| Ironbloom · **Ironclad Juggernaut** | Four track blocks carry a blast furnace bridge. Three vertical flywheels turn above the Core between four exhaust stacks. | Red steel gear teeth strike the pavement in sequence. A hot orange line joins their tips and cools behind each sweep. |
| Glassbone · **Monolith Apex-Arc** | Two obsidian crescent hulls float apart. Three tall mirrored prisms orbit the Core in the gap. | A blue caustic travels along a fine circle, opening a fringe of transparent triangular facets that fold back into the line. |
| Chitin · **Sovereign Hive-Titan** | Eight load-bearing legs under a ridged carapace. Three branching sensory fans cradle a translucent Core sac. | A violet vein beats at the boundary. Acid-green roots grow inward beneath allies, pulse once and retract without changing terrain. |
| Aurelia · **Sovereign Dreadnought** | A white orbital citadel skims above the street. Three gilded arches frame the Core beneath a suspended imperial crown. | A gold outer dial holds the true edge. Cyan meridians rotate just inside it. Tiny seals close beneath recipients. |
| Rustborn · **Rust-Crown War-Rig** | A six-wheel land fortress carries three unequal radio masts lashed together above a caged Core dynamo. | Amber work lamps chase around a projected chain. A skipping band of radio static briefly fills each link. |

Trace a thin line at the exact gameplay radius beneath every effect. Selection shows the complete visible boundary and recipient marks. Otherwise use a quiet edge with a short pulse on entry. When EMP lands, the three emitters go dark and the field breaks into gaps. On death, cut the bonuses instantly, then collapse the visual toward the dropped Core.

A reduced-motion setting retains the static edge and one symbol per boosted unit. Keep all effects on visible terrain. The public Core marker never grants sight of the command vehicle, its field or its escorts.

## 9. Current game references

Checked against `3f443191`. These are existing rules and assets. Chapters 1 through 8 describe the proposal.

| Existing behavior | Source |
| --- | --- |
| Base scout and tank have 560 and 1,450 HP. The tank deals 62 damage every 1.45 seconds. The tier 2 Hive Carrier costs 980 VTX and 280 Alloy. | [Scout](../src/game/config.ts#L1595), [tank](../src/game/config.ts#L1687), [Hive Carrier](../src/game/config.ts#L1889) |
| A vehicle micro-drone has 22 HP. A Depot drone has 65 HP and repairs at 44 HP/s. The Depot can serve buildings. | [Repair settings](../src/game/config.ts#L393), [Depot](../src/game/config.ts#L1114), [dispatch](../src/game/sim/repairDrones.ts#L311) |
| The Tow-Rig repairs one nearby allied ground vehicle at 18 HP/s. Field repairs charge the provider and respect the remaining balance. | [Tow-Rig](../src/game/wave2Factions.ts#L266), [target selection](../src/game/strategySystem.ts#L2212), [Alloy tests](../tests/fieldRepair.test.ts) |
| Hive sorties track a count. Individual repair drones have IDs and HP. The Depot uses rotors and a multicolor helix. | [Drone state](../src/game/simulation.ts#L346), [sortie logic](../src/game/sim/repairDrones.ts#L100), [Depot visuals](../src/engine/render/repairDroneFx.ts) |
| Factions share unit roles with distinct names and models. The game runs at 20 simulation ticks per second. | [Lore](../src/game/factionLore.ts), [models](../src/assets/factionUnits.ts), [tick rate](../src/game/config.ts#L181) |

The current [tier 4 unit definition](../src/game/wave2Factions.ts#L354) lists 3,200 VTX, 850 Alloy, 4,800 HP, speed 3.3, a rail attack and radius 11. The [live radius is 12 world units](../src/game/strategySystem.ts#L465), or six [two-unit tiles](../src/engine/math.ts#L6). The [current field](../src/game/strategySystem.ts#L2289) multiplies damage and armor by 1.15. Armor is a [divisor](../src/game/sim/combatDamage.ts#L435).

A [carried Core is a public objective](../src/engine/expansionRenderer.ts#L1862). Cores currently grant [socket bonuses](../src/game/relicSystem.ts#L168). [Ascendance](../src/game/relicSystem.ts#L1122) checks that an alliance holds all active Cores in sockets. The ordinary [carrier slowdown](../src/game/relicSystem.ts#L473), [drop shockwave](../src/game/relicSystem.ts#L577) and [automatic socketing](../src/game/relicSystem.ts#L1247) need explicit exceptions for an installed Core.

## 10. Prototype and acceptance

Start with the intersection in ch. 1, one rig and three patients. Run the same scene with two allied rigs, then play equal-budget matches on all five factions. Compare a rig with an extra tank, especially inside Depot coverage, near a Tow-Rig and on Chitin crystal fields.

| Check | Passing result |
| --- | --- |
| Focus shifts while the scout is critical | The scout keeps a beam. The spare drone changes course within two ticks. No healing occurs in transit beyond beam range. |
| A sibling loses HP while repairing | The sibling receives one beam and continues its own job. Docking, relaunch and load preserve HP. |
| A nearby wall is at 1 HP and a construction vehicle deploys | The wall receives zero. The yard loses its lock at deployment. Neither consumes repair Alloy. |
| Two allies support one Leviathan | Combined heavy drone output stays at or below 30 HP/s. Partial funds, full HP and diplomacy changes never overcharge either provider. |
| Only the unit receiving repair dies | Its drone takes a new assignment within two ticks if a patient is in reach. The other beams stay lit. |
| A rig dies with one drone inbound and two working | All three stop repairing on the death tick. Three visible impacts do zero damage. No replacement appears. |
| One ally at radius 30, another at 30.01 | Only the first gets the bonuses. The ring, inspector and simulation agree. |
| Two overlapping command fields | An unboosted 100-point hit deals 75 to a covered basic unit. A boosted 100-point shot hits an uncovered target for 130 before other modifiers. Neither bonus stacks. |
| Command alone, under EMP or destroyed | No attacks or defensive casts. EMP cuts the field. Death drops exactly one installed Core with no damaging shockwave. |
| Two factories queue against one Core | Only one reserves it. Theft and cancellation cannot duplicate a Core or refund. A reactor in a Core-free match drops nothing. |
| Save, reconnect or seek mid-handoff | Slot HP, target, phase, repair totals, Alloy and subsequent choices agree. Hidden activity produces no visible trail, sound or inspector detail. |

**Balance review.** Can two rigs sustain a boosted column indefinitely alongside existing repair sources? Track time to kill, HP restored by source and Alloy per engagement. **Art review.** Can a player distinguish a drone from a Depot quadrotor and count active locks at standard battle zoom without selecting the rig?

Repeat with one flagship, two on the same front and two on separate fronts. Compare against the same resources spent on fighting units. If one flagship dominates every late game, test a radius of 24 before reducing its bonuses. If buying extra tanks wins even with a full escort, test a shorter production time first.

The cost includes three more targetable entities per rig, fifteen faction models and ten effect sets. Measure frame time, simulation time and snapshot size in a large battle before setting production limits.

## Appendix A. Implementation boundaries

- Register one shared `logistics` definition, its roster order and five lore entries. Provide faction models, portrait, inspector values and copy across all eight locales. Keep the chassis weapon null. Use separate bay state so the [swarm reserve defaults](../src/game/sim/production.ts#L1010) never apply.
- Put triage, motion and repair accounting in `src/game/sim/`. Use [the existing Alloy helper](../src/game/sim/repairCost.ts). Add an individually addressable drone kind to targeting, damage, EMP and selection. Index visible pressure once per team and use local queries. Keep gameplay decisions out of rendering.
- Persist owner, slot, HP, timers, pose, lock, recent damage and formation state through [saves](../src/game/sim/serialization.ts), [snapshot packing](../src/net/netSync.ts) and [application](../src/game/sim/netSnapshotApply.ts). Rebuild reservations deterministically. Reuse movement orders. Route any new command through [guest validation](../src/net/netSync.ts) and [host handling](../src/game/sim/netCommands.ts).
- Build the five repair effects, command fields and falling shells in `src/engine/render/`. Avoid [aircraft crash damage](../src/game/sim/airCrash.ts#L99). Gate effects, audio and [observer views](../src/game/observerGate.ts) by the viewer's visibility. Suppress links when either endpoint is hidden. Run the scenarios above and `bun run verify:all` before release.
- Unify the Leviathan radius in [strategy](../src/game/strategySystem.ts#L465), [unit data](../src/game/wave2Factions.ts#L354), [inspector](../src/game/entityStats.ts#L1088), localized lore, AI and effects. Apply bonuses in firing, damage and flight logic. Remove stale siege classifications in [attack planning](../src/game/ai/timedAssault.ts#L62) and [production](../src/game/ai/combatProduction.ts). Reuse [escort assignments](../src/game/ai/squadCommander.ts#L4514).
- Persist the Core reservation, installed Core ID and reactor choice across queues, saves, replays and network snapshots. Wire Decommission through host handling and the guest allowlist. Update production affordability, cancellation, heists, AI, older saves and replay version checks together. Test both systems with the same alliance, fog and EMP cases.
