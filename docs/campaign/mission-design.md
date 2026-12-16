# The Last District | Field operations

A unit can find an address by driving there. What happens when it arrives is the interesting part. In *Picket*, one crew holds the platform while an Arc-Welder Spider gets the motor running upstairs. Once the motor catches, the Spider can leave. The player chooses whether to build another Spider, split the escort, or risk taking the first one across the tracks.

Two design references informed this pass. Erin Daly and Josh Mosqueira discuss how to turn a mission outline into specific playable moments in their [Company of Heroes design talk](https://media.gdcvault.com/gdc07/slides/S4607i1.pdf). Dustin Browder describes the value of letting the player choose how much time to spend with the people back at base in his [StarCraft II interview](https://www.shacknews.com/article/59379/starcraft-2-interview-reaction-and). Here, the action on the street should make sense even to someone who skipped the film. Visiting home gives the player time to meet the people who will help on the next job.

## Start a fresh command

[Guide](../../src/ui/campaignFactionGuide.ts) follows the selected command across all nine chapters. The first lesson covers selecting one unit, dragging a box around a group and sending them out with the right mouse button. The next lesson follows the player's actual base. Experienced players can skip a lesson and return to Guide.

Each second chapter starts with a Yard. The [site planner](../../src/game/sim/operations/basePlan.ts) checks legal footprints in explored ground near it. The crew can put a building elsewhere and keep playing. The next suggestion accounts for what they actually built.

**Ironbloom.** Leave room by the Blast-Stack Turbine for the UGV Assembly Bunker. The furnace reaches three tiles from the edges of the buildings. Diagonal distance counts. One online turbine increases training speed by 20%. Two give 35%. The placement guide previews the connection, then reports what the completed base earned. The furnace calculation in other modes uses the same distance and outage rules.

In *Keeping heat*, the two-minute clock runs only when separate guards hold both beds clear of enemies. The three raids leave at 0:06, 0:44 and 1:31 of protected time. The bath attendant can send two more guards. The other fifteen [defense schedules](../../src/game/campaign/runtime/fieldRules.ts) retain their existing durations.

## What changed in the field

The audit counted 99 objectives across the 45 chapters. The following 21 orders in 19 chapters previously accepted arrival alone. The [operation director](../../src/game/sim/operations/director.ts) now updates the current order, count and map markers as the situation changes. See the [mission ledger](integration-review.md#mission-ledger) for all chapter timings and outstanding playtests.

| Command and chapter | Decision or action to test |
| --- | --- |
| [Ironbloom 04](operations/ironbloom/04.md) | Run the radar, pair a Spider with each armed platform picket, then hold the line. Either office can open first. |
| [Ironbloom 05](operations/ironbloom/05.md) | Capture the power house and cover the mill approach. If the building goes down, reconnect through the loan lab with a second crew. |
| [Glassbone 03](operations/glassbone/03.md) | Register a bidder and pay in Vitrix or Alloy, or split two couriers to intercept the racks at the lift. A receipt survives the loss of its courier. |
| [Glassbone 04](operations/glassbone/04.md) | Hold the west post while a Gyro-Node makes a contact print. Clear the tracks and get that print out before the next train. |
| [Glassbone 05](operations/glassbone/05.md) | Choose a caller on each line. Cut the branch while the car picks up the witness, then get that car back to Dispatch. |
| [Glassbone 06](operations/glassbone/06.md) | Pair the Dart with an observer on shore. Developed film lets the Dart read the submerged doors alone. The last Dart carries Pell. |
| [Glassbone 07](operations/glassbone/07.md) | Work both signals at once. Two infantry can take a handle in place of a Gyro-Node. Abandoned handles spring back. |
| [Glassbone 08](operations/glassbone/08.md) | Light the stair circuits, then bring Pell and a Gyro-Node inside the freight office. A Street Eye can keep a lamp lit while the crew moves. |
| [Chitin 04](operations/chitin/04.md) | Send a Weaver Mite to the fans and clear the ducts with a second crew. Bring Tik to the harness while another unit holds the flaps or the lift. |
| [Chitin 05](operations/chitin/05.md) | Defend the Heart and feeding beds while diverting Grazer loads into three molts. More staffed beds save cargo. The first two molts provoke raids. |
| [Chitin 09](operations/chitin/09.md) | Harvest the north crossing and staff the switch or clear two loads on the southern cartway for a lone carrier. |
| [Aurelia 03](operations/aurelia/03.md) | Salvage battery liners to reduce the reserve bill. Pay the remaining cost or strip the last garden for the convoy. |
| [Aurelia 04](operations/aurelia/04.md) | Use a skimmer to hold the printing office, divert it to a toll booth, or help the clerk for a manifest. Board with an Auditor. The moving stop is shown by a map marker. |
| [Aurelia 06](operations/aurelia/06.md) | Launch the Starshield, photograph the three sites and send a witness on foot to verify a boundary. Recover the stages. |
| [Aurelia 08](operations/aurelia/08.md) | Fly Auditors on a Halo Barge, staff the lift or get school passes. Choose which office signs first. |
| [Aurelia 09](operations/aurelia/09.md) | Use June’s Photograph or draw from escort shields with an Auditor. Leave a guard at each charged projector until the beams meet. |
| [Rustborn 01](operations/rustborn/01.md) | Draw the toll gang away from the bridge, send the last rig through the ford, or help Sunday. The driver can replace a lost rubbing. |
| [Rustborn 03](operations/rustborn/03.md) | Choose lots to fill a twelve-tonne order. Use a Tow-Rig to carry several tags or distribute the loads. Only tags delivered to the scales earn payment. |
| [Rustborn 04](operations/rustborn/04.md) | Ping the bluff with the Rig-Mast Dish. Split a crew between the two lifting drums while the span is clear. |

## Who remembers

Each of the [45 optional jobs](../../src/game/campaign/runtime/sideJobStories.ts) names the person asking, where to go and what the player can earn. Their offers include repairs, reinforcements, Vitrix, Alloy and sightings. Some change the terms of a live order. Completing the projectionist’s errand before printing covers the west post and increases the return window from 55 to 75 seconds. Finishing after the train has left cannot change that crossing.

The debrief records who got help and what happened if the crew moved on. The next [briefing note](../../src/game/campaign/runtime/streetNews.ts) follows the first recorded outcome. A profile with no record gets no invented history. These notes are written messages. The spoken closing variants for Venn and Rill follow the actual decisions in the field.

To check continuity, take a Striker to the soup kitchen in *Six minutes past* and deliver the tins to the clothing line. The convoy gets repairs. The next briefing carries a note from the crew and the laundry gate is marked on the new map. A separate profile that leaves the tins behind gets a different note and has to scout the gate.

## Reproduce the checks

The [route tool](../../tools/probe-campaign-routes.mjs) starts each mission with the command desk seed for its difficulty, an active rival, normal orders and paid construction. It knows the layout. The [progression suite](../../tests/campaignFullEndToEnd.test.ts) runs the campaign continuously through home visits and endings, with scripted help around enemy groups. Both checks have a different purpose from a first playthrough.

```sh
bun tools/probe-campaign-routes.mjs
bun tools/probe-campaign-routes.mjs --difficulty=gentle
bun tools/probe-campaign-routes.mjs --difficulty=hard
bun tools/probe-campaign-routes.mjs ironbloom-02 --difficulty=hard --first-fit
```

The last command deliberately takes the first legal tile near the Yard for each building. On Hard seed 29645 that route ran out of guards during the last raid with the clock at 95.15 seconds. Following the markers, the same player script won in 239 seconds including construction and fighting. Both the haul distance and training rate can change with the layout. This comparison cannot isolate the contribution of a single bonus.
