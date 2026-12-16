# The Last District | Field operations

A unit can find an address by driving there. What happens when it arrives is the interesting part. In *Picket*, one crew holds the platform while an Arc-Welder Spider gets the motor running upstairs. Once the motor catches, the Spider can leave. The player chooses whether to build another Spider, split the escort, or risk taking the first one across the tracks.

Two design references informed this pass. Erin Daly and Josh Mosqueira discuss how to turn a mission outline into specific playable moments in their [Company of Heroes design talk](https://media.gdcvault.com/gdc07/slides/S4607i1.pdf). Dustin Browder describes the value of letting the player choose how much time to spend with the people back at base in his [StarCraft II interview](https://www.shacknews.com/article/59379/starcraft-2-interview-reaction-and). Here, the action on the street should make sense even to someone who skipped the film. Visiting home gives the player time to meet the people who will help on the next job.

## Start a fresh command

[Guide](../../src/ui/campaignFactionGuide.ts) follows the selected command across all nine chapters. The first lesson covers selecting one unit, dragging a box around a group and sending them out with the right mouse button. The next lesson follows the player's actual base. Experienced players can skip a lesson and return to Guide.

Each second chapter starts with a Yard. The [site planner](../../src/game/sim/operations/basePlan.ts) checks legal footprints in explored ground near it. The crew can put a building elsewhere and keep playing. The next suggestion accounts for what they actually built.

**Ironbloom.** Leave room by the Blast-Stack Turbine for the UGV Assembly Bunker. The furnace reaches three tiles from the edges of the buildings. Diagonal distance counts. One online turbine increases training speed by 20%. Two give 35%. The placement guide previews the connection, then reports what the completed base earned. The furnace calculation in other modes uses the same distance and outage rules.

In *Keeping heat*, the two-minute clock runs only when separate guards hold both beds clear of enemies. The three raids leave at 0:06, 0:44 and 1:31 of protected time. The bath attendant can send two more guards. The other fifteen [defense schedules](../../src/game/campaign/runtime/fieldRules.ts) retain their existing durations.

## Opposition and field orders

[Chapter opposition](../../src/game/campaign/runtime/opposition.ts) determines the opposing team when the field loads. The [encounter scripts](../../src/game/sim/operations/setup.ts) place patrols, vehicles, buildings and reinforcements. Ordinary unit behavior still handles combat. The campaign no longer starts a Skirmish base that can send unrelated units into a scene. A civil dispute can put the same faction on both sides.

There are 99 objectives. The [field tests](../../tests/campaignFieldOps.test.ts) check that every objective has a live rule and that every chapter-specific operation has a route using player commands. The table identifies the opposing group and the action to verify on each street. Some groups can be avoided. The optional weigh office belongs to Bast.

### Returning to a saved campaign

A checkpoint made before the new field actors existed cannot supply them on restore. Affected chapters offer **Restart Chapter** at the briefing. Returning to the desk keeps the old checkpoint. Restarting replaces that chapter’s checkpoint and preserves completed chapters. Ironbloom 01 and 02, home visits and endings retain their existing restore path.

### The Weight of a Ship

The [quarry](../../src/game/sim/operations/quarry.ts) and the [rescue on the other bank](../../src/game/sim/operations/chitinRescues.ts) cover the same incident. In Ironbloom, occupy a marked terrace to gain local sight. The player can anchor a Rail-Howitzer, give a direct order against a loader, and see the gantry break apart. An Arc-Welder Spider can also seize the controls. Killing escorts and driving through the two sites leaves both loaders active.

The second disabled loader releases the cutter wagons. One wagon must work in the spillway with North scale guarded. The 24 seconds of cutting stop while a position is contested. A west-bank Crusher leads the counterattack. On Standard and Hard, a timely reply to the colony turns back the eastern Stingers. On the opposite bank, Chitin can capture the field radar or repel the surveyors, then get three wards out before the flood.

The [loader tests](../../tests/campaignQuarry.test.ts) check the actual targets and sight lines under the desk seeds, progress after a save with one loader down, a surviving spare, and defeat if both wagons die. In Chrome, the western survey camera revealed the gantry while the east bank remained hidden. The visible loader lost health and collapsed before the counter advanced.

### Ironbloom

| Chapter | Opposition | What to verify |
| --- | --- | --- |
| [01 · Six minutes past](operations/ironbloom/01.md) | Rustborn · Scrap gang | Free Brother by clearing the pit or trading the wheel. Both buses and a member of the search party have to reach Gate 47. |
| [02 · Keeping heat](operations/ironbloom/02.md) | Rustborn · Foundry raiders | Post separate guards at both casting beds. Three attacks approach from the west, east and both banks. The clock pauses while a bed is contested. |
| [03 · Time and a half](operations/ironbloom/03.md) | Rustborn · Mold shed crew and collectors | Recover the half-mold from the occupied shed. Bast’s office is a separate building. Saving it is optional and losing it leaves the main route open. |
| [04 · Picket](operations/ironbloom/04.md) | Glassbone · Freight escort | Identify the platforms with a sweep or a scout. A Spider at each office needs a matching picket. Cover the train through a full circuit. |
| [05 · The rolling mill](operations/ironbloom/05.md) | Ironbloom · Union mill guards | Capture the east power house and hold an approach. A ruined plant can be bypassed with the loan lab. Carry a worker to the mill and choose a doctrine. |
| [06 · The weight of a ship](operations/ironbloom/06.md) | Chitin · Quarry colony | The west and east loaders are separate structures with health. A staffed terrace reveals the matching bank. Disable both, then cover one of the two marked cutter wagons while an armed escort holds North scale. |
| [07 · A show of hands](operations/ironbloom/07.md) | Ironbloom · Venn’s guards | Extend a connected power line along Pole Avenue. Bring each delegation to the proper hall. A lost escort frees the group for pickup at its own shelter. |
| [08 · Walk the line](operations/ironbloom/08.md) | Ironbloom · Rod guards | Park a marked cutter on each cleared rod. Only a Spider can rescue Venn at the old cab. Cutting the third rod first costs him his life. |
| [09 · A gate's work](operations/ironbloom/09.md) | Aurelia · Company receivers | Use a K-9 to carry the Bell. Staff both hinge pedals, enter the gate cab and keep a separate armed escort at the white line. |

### Glassbone

| Chapter | Opposition | What to verify |
| --- | --- | --- |
| [01 · The long way round](operations/glassbone/01.md) | Glassbone · District marshals | A bike carries the medicine through the crossing. Switch bikes at the ramen sign or use the alternate route. The marshals inspect the packet on Standard and Hard. |
| [02 · Night pharmacy](operations/glassbone/02.md) | Glassbone · Index collectors | Two pairs of Shard Skimmers staff separate pharmacies. Collectors contest counters, so a visit alone cannot keep a pharmacy open. |
| [03 · A city in arrears](operations/glassbone/03.md) | Glassbone · Freight escorts | Pay for the rib racks through a registered bidder or intercept the guarded shipment. A receipt protects a lost load. |
| [04 · Signed in passing](operations/glassbone/04.md) | Glassbone · Track pursuit | Locate the archive car. Hold the west post or enlist the projectionist, then get a Gyro-Node and the print clear before the train comes around. |
| [05 · Side effects](operations/glassbone/05.md) | Glassbone · Impound patrols | Staff each switch while a vehicle collects a witness. The right car has to deliver the testimony to Dispatch. |
| [06 · Where the streets are gone](operations/glassbone/06.md) | Glassbone · Index pursuit | Pair a Dart with a shore observer or use the diver’s print. Take the photograph at the well and recover the lens if its carrier falls. |
| [07 · Damages](operations/glassbone/07.md) | Glassbone · Recovery crew | Keep all three signals staffed until the train stops. Hold the turntable and board the rear car with a Gyro-Node. |
| [08 · The address on the back](operations/glassbone/08.md) | Glassbone · Receivership guards | The stair lights need working circuits. Pell and a surviving Gyro-Node must reach the freight office together. Pell’s Street Eye can hold one lamp. |
| [09 · Hand to hand](operations/glassbone/09.md) | Glassbone · Receivers | Take custody with a Gyro-Node, open three shutter crossings, and meet the Mantis at the filter plate. A dropped case can be seized. |

### Chitin

| Chapter | Opposition | What to verify |
| --- | --- | --- |
| [01 · The bitter patch](operations/chitin/01.md) | Ironbloom · Survey guards | Mend an injured Stalker on living crystal. At the pegs, fight or go around. A member of the original party must reach the spring. |
| [02 · Supper](operations/chitin/02.md) | Rustborn · Nursery cutters | Feed the field and post Stalkers to turn actual Grazer families inland. Protect the nursery as the cutters approach. |
| [03 · Milk teeth](operations/chitin/03.md) | Aurelia · Harvest column | Use Locust Skimmers to evacuate clutches. Rescue two loads and visit the white bed. |
| [04 · Forty hooks](operations/chitin/04.md) | Rustborn · Lease cutters | Scan the shafts, open the three fans with a Mite and escort, and keep a passage open for Tik’s carrier. |
| [05 · A body for the journey](operations/chitin/05.md) | Aurelia · Samplers | Choose a doctrine, guard the Heart and feeding beds and divert real Grazer loads. The first two molts bring attacks. |
| [06 · The weight of a ship](operations/chitin/06.md) | Ironbloom · Survey column | Repel the Ironbloom surveyors or take their radar with a Mite. The first ward pickup starts the flood deadline. Bring all three wards to high ground. |
| [07 · A hole in the choir](operations/chitin/07.md) | Chitin · Long Mother’s collectors | Establish and feed working nests on opposite banks. Both need local supplies and protection through the severed link. |
| [08 · What the mouth is for](operations/chitin/08.md) | Chitin · Long Mother’s escorts | Rescue three gangs. A Hive-Titan or four ground fighters can collect the middle group. Brace both side galleries, hold the outer gates and clear the middle. |
| [09 · The length of a breath](operations/chitin/09.md) | Aurelia · Receivers and inspectors | Put the Bell on a Stalker. Harvest a crossing through the roots and clear the upper ramp for the handoff. |

### Aurelia

| Chapter | Opposition | What to verify |
| --- | --- | --- |
| [01 · Welcome home](operations/aurelia/01.md) | Rustborn · Salvage crews | Escort Soma’s shore party. The pier bell diverts the salvage crews. On Gentle they stay away. Continue to the sea gate with the same passenger. |
| [02 · Cost of living](operations/aurelia/02.md) | Aurelia · Battery creditors | Staff two glasshouses with newly trained Enforcers and keep the lamps powered. A prolonged blackout freezes a nursery. |
| [03 · The second column](operations/aurelia/03.md) | Chitin · Garden brood | Buy the reserve shortfall to recall the convoy peacefully. Stripping the last garden instead brings out the brood and requires holding the gate. |
| [04 · High water mark](operations/aurelia/04.md) | Rustborn · Toll guards | Intercept the moving deed office at a stop with an Auditor. Keep the certified print safe from the collectors. |
| [05 · Risk pool](operations/aurelia/05.md) | Aurelia · Company repossession crews | Use the switch and watch both platforms. The same maglev makes five scheduled stops. Unlisted passengers need a luggage lift. |
| [06 · An independent survey](operations/aurelia/06.md) | Aurelia · Private appraisers | Launch an actual Starshield survey. Recover the stages, get the three photographs and verify a boundary on foot. |
| [07 · The draw](operations/aurelia/07.md) | Aurelia · Pier guards | Raise and power all three Spire stages, deliver the vote roll and protect the nursery trays from the pier guards. |
| [08 · Going concern](operations/aurelia/08.md) | Aurelia · Receivers and tow crews | Fly Auditors in or staff the lift. Capture both offices or recover backup records after destruction. Keep the last cradle from being towed away. |
| [09 · Eleven seconds of gold](operations/aurelia/09.md) | Aurelia · Orris’s fleet | Staff both shore projectors. A Valkyrie carries the Bell through an eleven-second shield window. A missed crossing can be retried. |

### Rustborn

| Chapter | Opposition | What to verify |
| --- | --- | --- |
| [01 · Cash on collection](operations/rustborn/01.md) | Rustborn · Toll gang | Use the tow tether on the survey wreck. Bring it and the Technical to the garage, then draw off the toll gang or take the ford. |
| [02 · Roadside attractions](operations/rustborn/02.md) | Rustborn · Repossession crew | A Gunner turns the sign. Guide three separate paying trucks through the gate and recover the stolen sign. |
| [03 · Everything goes](operations/rustborn/03.md) | Ironbloom · Crossing crew | Recover twelve tonnes from distinct salvage lots. Each tag must reach the scales with its carrier before the crew is paid. |
| [04 · The free span](operations/rustborn/04.md) | Aurelia · Upper road patrols | Ping the bluff with the Rig-Mast Dish. Keep both lifting drums staffed until all three house lots have crossed. |
| [05 · The thing under the floor](operations/rustborn/05.md) | Rustborn · Bidders | Choose a doctrine and move Sunday’s original Yard through the saddle to the oasis. A replacement Yard cannot stand in for it. |
| [06 · A house call](operations/rustborn/06.md) | Rustborn · Survey bidders | Bring Sunday and the school to the paired scales. Protect the second set of tests with a Howitzer. |
| [07 · No fixed address](operations/rustborn/07.md) | Rustborn · Collectors | Deploy the spare Land-Train by the registry. Only vehicles can hold all five toll plates together. |
| [08 · School's out](operations/rustborn/08.md) | Rustborn · Recovery party | Build a line of Bulwarks on the cheap lane, clear the climb and bring the school tractors to the mine. Survivors affect the next chapter’s window. |
| [09 · On the front seat](operations/rustborn/09.md) | Rustborn · Company collectors | Tow the obstructions out of the passing bay. Take the Bell from the Mantis, pass the school, collect the miners and reach the Skimmer. |

### Limits of the field representation

The chapter sheets include staging ideas beyond the live game. Named escorts carry workers, delegations and wards. The flood in the Chitin rescue uses a deadline and warnings. The quarry crossing opens through the cutter objective on the existing ford. Glassbone’s shutters and the Ironbloom gate use staffed positions and scene scenery. Aurelia’s deed printer moves between marked stops, then uses a physical vault where the ground permits. Five services use one circulating maglev. Some handoffs use a designated plate.

## Who remembers

Each of the [45 optional jobs](../../src/game/campaign/runtime/sideJobStories.ts) names the person asking, where to go and what the player can earn. Their offers include repairs, reinforcements, Vitrix, Alloy and sightings. Some change the terms of a live order. Completing the projectionist’s errand before printing covers the west post and increases the return window from 55 to 75 seconds. Finishing after the train has left cannot change that crossing.

The debrief records who got help and what happened if the crew moved on. The next [briefing note](../../src/game/campaign/runtime/streetNews.ts) follows the first recorded outcome. A profile with no record gets no invented history. These notes are written messages. The spoken closing variants for Venn and Rill follow the actual decisions in the field.

To check continuity, take a Striker to the soup kitchen in *Six minutes past* and deliver the tins to the clothing line. The convoy gets repairs. The next briefing carries a note from the crew and the laundry gate is marked on the new map. A separate profile that leaves the tins behind gets a different note and has to scout the gate.

## Reproduce the checks

The [route tool](../../tools/probe-campaign-routes.mjs) starts each mission with the command desk seed for its difficulty, the chapter’s scripted opponents, ordinary player orders and paid construction. It knows the layout. The [progression suite](../../tests/campaignFullEndToEnd.test.ts) runs the campaign continuously through home visits and endings, with scripted help around enemy groups. Both checks have a different purpose from a first playthrough.

```sh
bun tools/probe-campaign-routes.mjs
bun tools/probe-campaign-routes.mjs --difficulty=gentle
bun tools/probe-campaign-routes.mjs --difficulty=hard
bun tools/probe-campaign-routes.mjs ironbloom-02 --difficulty=hard --first-fit
```

The last command deliberately takes the first legal tile near the Yard for each building. On Hard seed 29645 that route ran out of guards during the last raid with the clock at 95.15 seconds. Following the markers, the same player script won in 239 seconds including construction and fighting. Both the haul distance and training rate can change with the layout. This comparison cannot isolate the contribution of a single bonus.
