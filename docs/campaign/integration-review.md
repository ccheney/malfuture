# The Last District integration review

**All five commands have a playable path to the ending.** The standard route probe finished all 45 missions with rival AI enabled. Its median was 79 seconds of simulation time on the expanded maps. Playtest the shorter chapters with new players before signing off on pacing.

## Districts and home visits

Each of the 45 chapter maps now has ten times as many scenery placements in bounds as it did at `425fea84`. The default maps went from 16,079 to 160,790 placements. The 6,790 skyline lots include 5,431 faction buildings and 1,359 skirmish buildings or signs. The maps also have 103,846 ground pieces such as curbs, rails and markings. The extra space at home comes from expanding the playable footprint. See the [district design notes](district-design.md) for dimensions, assignments and sightlines.

A [map plan](../../src/game/map/campaign/landmarks.ts) places 213 mission landmarks at the addresses described in the field sheets. The 39 missions with a starting yard also have a faction building outside the initial construction area. Solid lots reserve foundations away from roads, crossings, resources and objectives. The props at the delivery points leave room for the player to reach them.

The [home maps](../../src/game/campaign/content/homeMaps.ts) use the visit number to select the neighborhood. The 15 visits and 45 chapter maps loaded with the authored seed and the three command desk difficulty seeds, for 240 checks. [District tests](../../tests/campaignDistricts.test.ts) cover all 45 mission plans, every home visit, the model geometry and open arrival tiles.

The [home panel](../../src/ui/campaignHomePanel.ts) separates optional conversations from the errand. Once the crew finishes, each decision shows the affected chapters and their actual starting supplies. Only a confirmed choice or a confirmed skip ends the visit. Passing through the departure bay cannot select a favor. Replaying a visit leaves its original outcome intact.

| Command | What to look for at home |
| --- | --- |
| Ironbloom | A clock office on four legs above the entrance lane. The hopper stool sits beneath the clock, between two banks of hot kilns. |
| Glassbone | Tiled tenements joined by a bridge, a mail chute, sheets hung across the gap and a tram at the western stop. |
| Chitin | A nursery in a shed leg. The blue pump moon floats among hanging memories inside three pairs of ribs. |
| Aurelia | A brass reception desk on a salt quay. Kite turns above it between two sun collectors. The last outing takes place during the night audit. |
| Rustborn | Two flatbeds, Coil’s suspended axle and the rolling kitchen. Look for the two-headed giraffe and the alligator in the first stop, before the toll plaza moves in. |

## Picture and sound review

The [cut list](../../src/game/campaign/broadcasts/pictureCuts.json) covers 134 scenes with 115 illustrated stills. The review changed 57 sequences. Night Service now follows the order in which the factions speak. Each command's two sets of passengers get different closing pictures. Some images still serve more than one scene, especially when the script revisits a place.

Chromium and WebKit decoded the 210 English story files. Each recording retained the intended subtitle text and speaker order. The 803 picture cues align to spoken lines across 2,185 subtitle cues. A local speech recognition pass compared the story, 75 field clips and 70 archive readings with their scripts. Three field clips differed from the source prompt because of a spoken number or a shorter edit. The packaged captions match those edits. The browser check exercised both freight choices for every command.

The shared prologue plays once per player profile. Leaving it midway bookmarks the current line. The next faction starts with its own introduction. The Stories tab can play any of the three parts. Mission completion waits for the final radio exchange, with a timeout if playback stalls.

## Scope and evidence

The review starts with [the original book](https://github.com/ccheney/malfuture/commit/bb0ad436) and covers the [114 branch commits through fc94fd6d](https://github.com/ccheney/malfuture/compare/3f443191...fc94fd6d). I checked the history and file changes by area, traced the live entry points, and compared the resulting game with [epic #324](https://github.com/ccheney/malfuture/issues/324) and its 88 children. The children contain 422 acceptance checks. This is a review of the assembled game. A single successful route cannot certify every alternative in that list.

The scope includes 67 non-merge commits and 47 merges. The net changes span 499 files. Most earlier chapters were implemented in isolated simulations. [Live integration](https://github.com/ccheney/malfuture/commit/9152b033), [completion fixes](https://github.com/ccheney/malfuture/commit/9260a708), [world and audio work](https://github.com/ccheney/malfuture/commit/1010443c) and the [final caption changes](https://github.com/ccheney/malfuture/commit/fc94fd6d) all landed after the original [qualification](https://github.com/ccheney/malfuture/commit/422eb362). That ordering explains why the original pass reports leave gaps.

The 93 Markdown files under this directory at the start of review had no missing local file links. All 458 references to pinned repository paths referenced from the issues resolve in the checkout. For each mission I compared the issue number, sheet path, tile dimensions, all 25 place names, opening recording, scripted objectives, discoveries, side job and closing scene. All 1,125 names match after normalizing case and punctuation. See the [field guide](operations/field-guide.md), [calendar](notes.md), [progression](progression.md) and [final exchange](fracture.md).

## Live rules and remaining playtest work

- **Field objectives.** The [live rules](../../src/game/sim/campaignFieldOps.ts) track the actual carrier, the dropped cargo location and the guards at each station. Losing a guard pauses the shared clock. The research orders check the extractor, factory, yard tier and completed upgrade. The public hearing waits for the third Spire stage. Some captures and harvests still resolve on reaching named locations. The detailed operation sheets describe further interactions, including moving trains, the mirror fox and changing flood routes.
- **First missions.** Glassbone can split the bikes or use the spare mirror. Five lamps start when the line holds. A second bike can recover the medicine after a loss. Chitin's injured pair can heal on either living patch. Aurelia boards the stranded survey party before returning to the freight shed. Rustborn has to bring the wreck and the Technical to the garage. [Regression tests](../../tests/campaignFieldOps.test.ts) exercise recovery across a save, missed deliveries and incomplete upgrades.
- **Defenses.** [Sixteen operations](../../src/game/campaign/runtime/fieldRules.ts) now have individual garrison counts, durations and raid schedules. Keeping Heat requires two minutes with a separate guard at each bed. Raids depart at 6, 44 and 91 seconds of protected time. The first approaches the west bed, the second the east bed and the third both. The timer pauses if either position is lost or contested. All 15 other defense schedules are unchanged. The five toll plates in No Fixed Address need five units at once. Heat loss, crane jams and independent battery life are still playtest targets in the mission ledger.
- **Consequences.** The route taken to Venn's cab and the notched bottle for Rill feed their respective closing variants. Live operations still implement a subset of the 120 branches and 95 encounters in the authored packages. Review the consequences of every optional choice with a saved campaign.
- **The Bell.** Chapter nine now tracks a physical carrier through each command’s leg and supports recovery on the ground. The commands remain separate campaign runs. The final yard checks the actual carrier at the white line before the explicit return order.
- **Release scope.** The campaign recordings are English only. Recheck non-English labels and audio fallback in the installed desktop builds. The checks here cover the browser game, simulation and production web bundle.

## Changes made during review

| Area | What changed | Evidence |
| --- | --- | --- |
| Command desk and HUD | The command book, portrait and chapter lead the desk. One active order, counts and handoff markers stay on the field. The book contains subsequent orders, evidence and transcripts. The opening and public broadcasts follow recorded dialogue. Subtitles start on. | [Desk](../../tests/frontCampaignMenu.test.ts), [HUD](../../tests/campaignHud.test.ts), [broadcasts](../../tests/campaignBroadcasts.test.ts) |
| Cast and narrative | All 45 missions have a recorded opening and a short closing passage. 28 silent openings gained voices. Seven more recordings move later revelations out of the briefing. Tack answers the scale at the gate. | [Casting notes](voice-casting.md), [audio ledger](../../assets/sfx/voices/en/campaign/provenance.json), [voice tests](../../tests/campaignVoice.test.ts), [closing passages](../../src/game/campaign/narrative/chapterEndings.ts) |
| Street scenery | The skyline used to exhaust the street budget. Each address now selects a local scene before road markings. The game reuses skirmish structures on blocked tiles and passable objects around the approaches. Gate 47 has a double-faced clock. May and Brother have separate coach bodies on existing chassis. | [Street scenes](../../src/game/map/campaign/neighborhoods.ts), [map tests](../../tests/campaignMap.test.ts), [bus models](../../src/assets/campaign/shiftBuses.ts) |
| Progress and difficulty | The desk restores a checksummed world and scenario snapshot. Storage writes finish in order before leaving the mission. Scripted encounters receive the selected difficulty. An early mission no longer consumes its named checkpoint at tick two. | [Return, load, defeat and retry](../../tests/campaignDeskResume.test.ts), [profile recovery](../../tests/campaignProfiles.test.ts) |
| Knowledge and field actions | Unseen archive markers stay off both maps. A discovery requires current sight. The wheel leaves the parcel list on trade. Losing the search party or a bus prevents victory. The home panel offers a favor only after both stops. | [Knowledge gates](../../tests/campaignKnowledgeGate.test.ts), [interactive panels](../../tests/campaignInteractivePanels.test.ts), [live routes](../../tests/campaignFullEndToEnd.test.ts) |

## Coverage of the issue set

| Issues | Verification boundary |
| --- | --- |
| [#325–328](https://github.com/ccheney/malfuture/issues/325) | Catalog and event validation, [art direction](art-kit.md), [script audit](script-register-audit.md) and [audio plan](audio-cue-sheet.md). Production lists describe intended assets. |
| [#329–335](https://github.com/ccheney/malfuture/issues/329) | Runtime clocks, authored layouts, five profiles, player knowledge, chapter restrictions, snapshots and [rehearsal fixtures](mission-authoring-guide.md). The first two findings above limit live coverage. |
| [#336–337](https://github.com/ccheney/malfuture/issues/336) | Menu, briefing, orders, sampled keyboard controls, silent captions, failure and restart. The automated silent rehearsal caught a lost whistle when only two captions were retained. The live strip now retains three. |
| [#338–342](https://github.com/ccheney/malfuture/issues/338) | Actor, road, patrol, convoy and home controllers have separate tests. Check the physical movement, custody and reaction of bystanders in the live chapter. |
| [#343–350](https://github.com/ccheney/malfuture/issues/343) | Opening film, public broadcasts, [civilian archive](city/README.md), living surface, score, sound effects, cast, Core and mission authoring. The relay and language limitations above still apply. |
| [#351–355](https://github.com/ccheney/malfuture/issues/351) | Each [Ironbloom](operations/ironbloom/home.md), [Glassbone](operations/glassbone/home.md), [Chitin](operations/chitin/home.md), [Aurelia](operations/aurelia/home.md) and [Rustborn](operations/rustborn/home.md) home has three outings. Check the physical changes after returning with each alternative favor. |
| [#356–400](https://github.com/ccheney/malfuture/issues/356) | One row per field sheet below. |
| [#401–403](https://github.com/ccheney/malfuture/issues/401) | First shift, deliberate return, six Fracture stages and [ten freight outcomes](operations/last-lift.md). The live test sends an escort ahead and requires the carrier to follow before the hold starts. |
| [#404–408](https://github.com/ccheney/malfuture/issues/404) | Route reports for [Ironbloom](rehearsals/ironbloom-campaign.md), [Glassbone](rehearsals/glassbone-campaign.md), [Chitin](rehearsals/chitin-campaign.md), [Aurelia](rehearsals/aurelia-campaign.md) and [Rustborn](rehearsals/rustborn-campaign.md). Keep the simulated branch reports separate from observed live play. |
| [#409–412](https://github.com/ccheney/malfuture/issues/409) | [Languages](rehearsals/locales-and-transcripts.md), [save and multiplayer isolation](rehearsals/parity-and-isolation.md), [shared battles](rehearsals/shared-battles-reconciliation.md) and [release qualification](rehearsals/qualification-412.md). Do not treat test counts as approval to publish. |

## What passed in the assembled game

The [built-in end-to-end suite](../../tests/campaignFullEndToEnd.test.ts) traverses 45 missions, 15 visits and five final yards with real movement and paid placement. It disables rival AI and clears enemies at some objectives. A second check, [the route probe](../../tools/probe-campaign-routes.mjs), runs all 45 missions separately with standard difficulty, rival AI, the desk seed and the historical roster. It uses movement, attack-move, construction and elapsed simulation time. It can read destination coordinates from the catalog and ignores optional jobs. It never gives the player funds, removes opponents or sets story flags.

**The probe won 45 of 45.** The long way round took 21 seconds and A hole in the choir took 558 seconds. These are optimized routes with advance knowledge of the map, excluding films, menus and player thinking time. They do not predict how long a first playthrough takes.

Run `bun tools/probe-campaign-routes.mjs` for the full sweep or append a mission ID for one chapter. The probe pays for production and upgrades, splits guards and recovers dropped cargo. The script never deletes opponents, teleports units or forces a victory.

### Chrome playthroughs

On a fresh profile, the clerk’s hat was returned after reviewing and changing a provisional choice. The result screen named Chapter 2 and its grant of 1,050 Vitrix and 450 Alloy. A second run confirmed that leaving without a favor saves a decline. The live Keeping Heat HUD showed both guards, the remaining cooling time and the next raid, and the mission ended in victory.

Each [Legend](legends.md) joined in the intended chapter on an isolated profile without a completed ending. Selecting each with **0** exposed the right action card. The Great Gate, Street Eyes, Living District, 05:17 Photograph and Roadside Workshop all started their corresponding cooldowns. [Simulation tests](../../tests/campaignLegendDeployment.test.ts) cover checkpoint restoration, cargo custody and recovery.

All five first home visits opened through the campaign menu in fresh Chromium test profiles with chapter one completed. The overview frames the headquarters and public court. The signage check exercised native HTML-in-Canvas in Chromium. At the same fixed instant the Time Office clock showed midnight in Chicago and 11:30 in Kolkata. Both shaders received the same hand angles.

In Chromium, both shift buses reached Gate 47. The gate scale and Tack both finished their lines before the Ironbloom closing narration began. The two Glassbone bikes went to Parking and the ramen sign separately before the yellow bike carried the medicine to night intake. The victory transition played the Glassbone closing track. The [checkpoint test](../../tests/campaignDeskResume.test.ts) covers a return to the desk after May joins, followed by reloading and deploying from the saved objective.

[Command selection](../art-references/campaign/live/aurelia-desk.jpg) · [Glassbone briefing](../art-references/campaign/live/glassbone-brief.jpg) · [Gate 47](../art-references/campaign/live/ironbloom-street.jpg) · [The two buses](../art-references/campaign/live/ironbloom-D4.jpg) · [Chapter one report](../art-references/campaign/live/ironbloom-report.jpg)

### Packaging

The packaging review covered the original 75 English field recordings. The [210 recordings for 134 story scenes](voice-casting.md#8-english-story-recordings) share their English asset directory. I built each of the eight single-language frontends separately and checked the copied files. Only English includes that voice directory. All nine desktop frontend variants retained the 45 effects, 11 score tracks and nine broadcast plates. The [shipping workflow](../../.github/workflows/desktop-packages.yml) sets `MALFUTURE_DESKTOP=1`. Pinning a locale at the same time is rejected by [Vite](../../vite.config.ts). The frontend build does not exercise a signed native installer.

## Mission ledger

The counts use each authored map’s default seed. They include props inside the playable district, exclude the horizon and vary with the seed. Each row identifies a distinctive acceptance check that still needs live evidence. Some already have isolated test coverage.

### [Ironbloom](ironbloom.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#356](https://github.com/ccheney/malfuture/issues/356) | [Six minutes past](operations/ironbloom/01.md) | 60 × 55 | 1590 | 40 s | Chair Venn | Find Brother first, lose the truck and finish with one Striker. Prove two tin deliveries change the laundry gate. |
| [#357](https://github.com/ccheney/malfuture/issues/357) | [Keeping heat](operations/ironbloom/02.md) | 80 × 65 | 2130 | 206 s | Chair Venn | Hold each bed through the crane jam and all three raids. Confirm the guard, first load and four new Strikers start the clock. |
| [#358](https://github.com/ccheney/malfuture/issues/358) | [Time and a half](operations/ironbloom/03.md) | 110 × 90 | 2940 | 144 s | Tack | Collapse the bridge, float the mold and check the 90-second rescue against Bast’s ledger. |
| [#359](https://github.com/ccheney/malfuture/issues/359) | [Picket](operations/ironbloom/04.md) | 115 × 120 | 4210 | 144 s | Chair Venn | Compare an occupied office with a held platform as the archive car passes the gap. |
| [#360](https://github.com/ccheney/malfuture/issues/360) | [The rolling mill](operations/ironbloom/05.md) | 130 × 140 | 3790 | 94 s | Tack | Take the employee stair and change ballot weights without destroying the mill. |
| [#361](https://github.com/ccheney/malfuture/issues/361) | [The weight of a ship](operations/ironbloom/06.md) | 145 × 115 | 4020 | 74 s | Tack | Match both quarry whistles with only the backup phone and one wagon. |
| [#362](https://github.com/ccheney/malfuture/issues/362) | [A show of hands](operations/ironbloom/07.md) | 155 × 145 | 4350 | 95 s | Union Radio Announcer | Interrupt a three-hall count and complete the manual tally. Verify the replacement chair. |
| [#363](https://github.com/ccheney/malfuture/issues/363) | [Walk the line](operations/ironbloom/08.md) | 170 × 110 | 4450 | 41 s | Chair Venn | Spare Venn’s cab on the low route and compare the voice at the gate after losing it. |
| [#364](https://github.com/ccheney/malfuture/issues/364) | [A gate's work](operations/ironbloom/09.md) | 135 × 150 | 4400 | 148 s | Tack | Lower the gate, lose its mounted defenses and recover the dropped case on each bank. |

### [Glassbone](glassbone.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#365](https://github.com/ccheney/malfuture/issues/365) | [The long way round](operations/glassbone/01.md) | 55 × 75 | 1550 | 21 s | Pell | Lose the yellow bike. Transfer the medicine at the wings and finish before the final lamp fades. |
| [#366](https://github.com/ccheney/malfuture/issues/366) | [Night pharmacy](operations/glassbone/02.md) | 75 × 90 | 2690 | 127 s | Pell | Staff two pharmacies through the flood and distinguish Rill’s bottles with sound off. |
| [#367](https://github.com/ccheney/malfuture/issues/367) | [A city in arrears](operations/glassbone/03.md) | 120 × 120 | 4370 | 100 s | Pell | Recover two racks using one purchase and one interception. Guide the blinded courier. |
| [#368](https://github.com/ccheney/malfuture/issues/368) | [Signed in passing](operations/glassbone/04.md) | 125 × 70 | 3500 | 61 s | Pell | Miss a contact print, secure the next lap and compare the horn heard from the opposite platform. |
| [#369](https://github.com/ccheney/malfuture/issues/369) | [Side effects](operations/glassbone/05.md) | 125 × 130 | 4250 | 52 s | Pell | Change the order of all three cuts. Preserve the last pair and delay Pell’s confession. |
| [#370](https://github.com/ccheney/malfuture/issues/370) | [Where the streets are gone](operations/glassbone/06.md) | 140 × 125 | 2680 | 40 s | Pell | Find the submerged eyes, recover the floating lens and compare both battery outcomes. |
| [#371](https://github.com/ccheney/malfuture/issues/371) | [Damages](operations/glassbone/07.md) | 155 × 145 | 4820 | 89 s | Pell | Keep the black car intact during a last-lap diversion and verify the private address decision. |
| [#372](https://github.com/ccheney/malfuture/issues/372) | [The address on the back](operations/glassbone/08.md) | 85 × 80 | 2850 | 27 s | Tik | Run both loadouts with one Node. Test the locker numbers in both wet and dry conditions. |
| [#373](https://github.com/ccheney/malfuture/issues/373) | [Hand to hand](operations/glassbone/09.md) | 145 × 95 | 3790 | 35 s | Pell | Drop the case in a shutter. Check that the receipt follows the Stalker’s acceptance. |

### [Chitin](chitin.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#374](https://github.com/ccheney/malfuture/issues/374) | [The bitter patch](operations/chitin/01.md) | 65 × 65 | 1600 | 47 s | Tik | Bring one original Stalker home and verify the fox recognizes the route on the return. |
| [#375](https://github.com/ccheney/malfuture/issues/375) | [Supper](operations/chitin/02.md) | 90 × 85 | 2450 | 77 s | Long Mother | Restore a grazed field and count the hooks with Tik looking away. |
| [#376](https://github.com/ccheney/malfuture/issues/376) | [Milk teeth](operations/chitin/03.md) | 115 × 110 | 3910 | 123 s | Tik | Save two living clutches and cross-check the paint trail with the convoy driver. |
| [#377](https://github.com/ccheney/malfuture/issues/377) | [Forty hooks](operations/chitin/04.md) | 115 × 105 | 3910 | 67 s | Long Mother | Vent the three galleries in different orders and reroute after the motor is lost. |
| [#378](https://github.com/ccheney/malfuture/issues/378) | [A body for the journey](operations/chitin/05.md) | 125 × 125 | 3780 | 66 s | Long Mother | Use two surviving beds for all three molts and test road changes with a load already crossing. |
| [#379](https://github.com/ccheney/malfuture/issues/379) | [The weight of a ship](operations/chitin/06.md) | 135 × 115 | 3550 | 73 s | Tik | Move three groups without paint. Synchronize the marking arm and whistles with the northern scale. |
| [#380](https://github.com/ccheney/malfuture/issues/380) | [A hole in the choir](operations/chitin/07.md) | 145 × 120 | 3980 | 558 s | Long Mother | Sever the roots and pay for each home locally. Check the rescue on foot. |
| [#381](https://github.com/ccheney/malfuture/issues/381) | [What the mouth is for](operations/chitin/08.md) | 175 × 160 | 4380 | 128 s | Long Mother | Clear the boards and close only the outer galleries. Check the paired marks and the returning fox. |
| [#382](https://github.com/ccheney/malfuture/issues/382) | [The length of a breath](operations/chitin/09.md) | 160 × 75 | 3460 | 35 s | Pell | Recover a wet case after root regrowth and verify the Technical receives it once. |

### [Aurelia](aurelia.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#383](https://github.com/ccheney/malfuture/issues/383) | [Welcome home](operations/aurelia/01.md) | 75 × 65 | 2000 | 30 s | June | Recover Soma’s tipped cart with one Coupe and retain the separate 05:17 photograph. |
| [#384](https://github.com/ccheney/malfuture/issues/384) | [Cost of living](operations/aurelia/02.md) | 80 × 85 | 2450 | 118 s | June | Interrupt power to both rooms and restore warmth just before either claim expires. |
| [#385](https://github.com/ccheney/malfuture/issues/385) | [The second column](operations/aurelia/03.md) | 120 × 125 | 3770 | 87 s | June | Deliver the sixth reserve cell at departure and match Chitin’s hidden passenger. |
| [#386](https://github.com/ccheney/malfuture/issues/386) | [High water mark](operations/aurelia/04.md) | 125 × 120 | 3660 | 44 s | First Director Orris | Board the fourth stop without damaging the deed office. Time its full printing interval. |
| [#387](https://github.com/ccheney/malfuture/issues/387) | [Risk pool](operations/aurelia/05.md) | 145 × 135 | 4460 | 87 s | June | Overlap the last trains with one projector down. Check the fifth car’s families. |
| [#388](https://github.com/ccheney/malfuture/issues/388) | [An independent survey](operations/aurelia/06.md) | 165 × 150 | 4530 | 62 s | June | Complete the orbital sequence, two catches and three survey squares on the shortened pass. |
| [#389](https://github.com/ccheney/malfuture/issues/389) | [The draw](operations/aurelia/07.md) | 150 × 150 | 4230 | 147 s | June | Require all three Spire stages, then send the vote on one tray after a power loss. |
| [#390](https://github.com/ccheney/malfuture/issues/390) | [Going concern](operations/aurelia/08.md) | 145 × 135 | 4440 | 125 s | June | Cancel at the last pull and switch to the Director’s own voice at publication. |
| [#391](https://github.com/ccheney/malfuture/issues/391) | [Eleven seconds of gold](operations/aurelia/09.md) | 150 × 115 | 3830 | 79 s | June | Miss the first surge, recover the wet case and use the next eleven-second overlap. |

### [Rustborn](rustborn.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#392](https://github.com/ccheney/malfuture/issues/392) | [Cash on collection](operations/rustborn/01.md) | 70 × 60 | 1480 | 48 s | Aunt Coil | Repair the Technical, then reach the Nine using only the Rig on each crossing. |
| [#393](https://github.com/ccheney/malfuture/issues/393) | [Roadside attractions](operations/rustborn/02.md) | 85 × 85 | 2900 | 119 s | Sunday | Collect three fares and put the authentic sign back before the last truck departs. |
| [#394](https://github.com/ccheney/malfuture/issues/394) | [Everything goes](operations/rustborn/03.md) | 115 × 100 | 3380 | 97 s | Aunt Coil | Weigh twelve tonnes with the office gone and ensure the union mold stays off the sale. |
| [#395](https://github.com/ccheney/malfuture/issues/395) | [The free span](operations/rustborn/04.md) | 145 × 105 | 3620 | 71 s | Aunt Coil | Stop the printer during high tide and check the household brake and one-coin price. |
| [#396](https://github.com/ccheney/malfuture/issues/396) | [The thing under the floor](operations/rustborn/05.md) | 180 × 100 | 4100 | 62 s | Sunday | Pack the same Yard twice and operate the oasis lab after leaving the shops behind. |
| [#397](https://github.com/ccheney/malfuture/issues/397) | [A house call](operations/rustborn/06.md) | 160 × 150 | 4970 | 88 s | Sunday | Contaminate one square, repeat the measurement between vents and meet June at lunch. |
| [#398](https://github.com/ccheney/malfuture/issues/398) | [No fixed address](operations/rustborn/07.md) | 160 × 160 | 4610 | 183 s | Sunday | Replace a dislodged custodian while printing with the second Yard on the island. |
| [#399](https://github.com/ccheney/malfuture/issues/399) | [School's out](operations/rustborn/08.md) | 175 × 145 | 4700 | 40 s | Sunday | Finish with a single working tractor and recover Coil’s axle after the school diversion. |
| [#400](https://github.com/ccheney/malfuture/issues/400) | [On the front seat](operations/rustborn/09.md) | 165 × 120 | 4260 | 86 s | Sunday | Brake inside the shortest window, rescue the wet case and match the school crossing. |
