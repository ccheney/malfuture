# The Last District integration review

**Keep the campaign in playtest.** All five commands have a route to the ending. The highest release risk is that a chapter can award victory without the player doing the thing its story asks for.

## Scope and evidence

The review starts with [the original book](https://github.com/ccheney/malfuture/commit/bb0ad436) and covers the [114 branch commits through fc94fd6d](https://github.com/ccheney/malfuture/compare/3f443191...fc94fd6d). I checked the history and file changes by area, traced the live entry points, and compared the resulting game with [epic #324](https://github.com/ccheney/malfuture/issues/324) and its 88 children. The children contain 422 acceptance checks. This is a review of the assembled game. A single successful route cannot certify every alternative in that list.

The scope includes 67 non-merge commits and 47 merges. The net changes span 499 files. Most earlier chapters were implemented in isolated simulations. [Live integration](https://github.com/ccheney/malfuture/commit/9152b033), [completion fixes](https://github.com/ccheney/malfuture/commit/9260a708), [world and audio work](https://github.com/ccheney/malfuture/commit/1010443c) and the [final caption changes](https://github.com/ccheney/malfuture/commit/fc94fd6d) all landed after the original [qualification](https://github.com/ccheney/malfuture/commit/422eb362). That ordering explains why the original pass reports leave gaps.

The 93 Markdown files under this directory at the start of review had no missing local file links. All 458 references to pinned repository paths referenced from the issues resolve in the checkout. For each mission I compared the issue number, sheet path, tile dimensions, all 25 place names, opening recording, scripted objectives, discoveries, side job and closing scene. All 1,125 names match after normalizing case and punctuation. See the [field guide](operations/field-guide.md), [calendar](notes.md), [progression](progression.md) and [final exchange](fracture.md).

## Findings that affect release

1. **Mission rules can be bypassed.** The live [scenario builder](../../src/game/campaign/runtime/liveMissionBuilder.ts) and [mission stepper](../../src/game/sim/campaignMissionRuntime.ts) have a dedicated route for Six minutes past. The other 44 chapters share a stepper. Most deliveries, rescues, harvests and handoffs accept visits to coordinates. Defenses use a shared twelve-second count at any qualifying target. None of the 45 live mission definitions supplies a scenario timer or hold definition. In [Keeping heat](operations/ironbloom/02.md), for example, the HUD asks for three raids and two hot beds. The live victory check does not require three raids or independent temperatures. In [The long way round](operations/glassbone/01.md) the last lamp cannot expire through a scenario timer. Drive these checks from witnessed actions and real counters before tuning duration or difficulty.
2. **The historical record is incomplete.** The [mission packages](../../src/game/campaign/content/index.ts) describe 120 branches, 95 encounters and 178 discoveries. The live stepper uses the roster, discovery records and selected encounter positions. It does not execute those branch descriptions as a series of decisions. In the [session victory handler](../../src/ui/campaignSession.ts), the only mission-specific story flag written directly is Aurelia’s third Spire stage. Home decisions and recorded side-job rewards use separate paths. A rehearsal that sets a ceramic-pipe choice or saves Venn’s cab does not establish that play can produce that choice. Compare the saved flags after two genuinely different routes to the same win.
3. **The physical relay still needs a full run.** The [relay](../../src/game/campaign/coreRelay) and [finale](../../src/game/campaign/finale) have scripted tests. Chapter nine can still spawn a relay unit on contact. Arrival at a later marker is not proof of uninterrupted custody, recovery from a drop, or transfer to the correct next carrier. The final yard now checks the actual carrier and waits for a deliberate return in the interactive game. Test the preceding five exchanges with a lost carrier before signing off [#349](https://github.com/ccheney/malfuture/issues/349).
4. **Localization and shipping evidence have limits.** The eight locale catalogs have coverage tests. English dialogue, new closing passages and several live labels still bypass those catalogs. A locale-only desktop build can omit the English recordings. The [historical qualification sheet](rehearsals/qualification-412.md) reports results for its own revision. Recheck a packaged offline build, resume after docking and both passenger outcomes on each road in every language before release.

## Recommended order of work

Start with the two different kinds of failure visible in the opening act. Give [The long way round](operations/glassbone/01.md) a persistent medicine carrier, transfer at the wings, a recoverable drop and five real lamps. In [Keeping heat](operations/ironbloom/02.md), require both beds to survive independent raids and let a player rescue one just before it cools. For each, test a loss, a recovery, a quiet route and a route with the optional job, then load the resulting profile in the next chapter. Those two tests would distinguish a real delivery and a real defense from a successful visit to a map pin.

Next, verify a single physical Bell across the five approaches in [radio order](fracture.md). Finish the language and offline checks against gameplay after the interactions stabilize. Keep the [mission ledger](#mission-ledger) as the queue of specific cases for the other streets.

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

**The probe won 45 of 45. The median was 56 seconds of simulation time.** Welcome home took 14 seconds and A hole in the choir took 144 seconds. These are scripted route times, excluding films, menus and player thinking time. For Cost of living, sending the opening guard to B2 before building made the difference between a stalled run and victory. The probe exposes missing requirements. Making units slower or adding a wait at the finish would leave the same problem.

Run the full sweep with `bun tools/probe-campaign-routes.mjs` or a single chapter with `bun tools/probe-campaign-routes.mjs aurelia-02`. The output includes the seed, outcome, elapsed seconds and active objective count. Three sweeps returned identical results. When a new story condition blocks a shortcut, retain the new condition and update the route to exercise the intended action.

### Chrome playthroughs

In a clean browser for each command I selected the command, skipped the two introductory sequences, played and replayed the lead recording, deployed, sent the squad to the first mission objectives, reached victory, opened the home visit, skipped it and checked the second briefing. Movement used the game’s QA interface with accelerated simulation steps. The browser reported audio playback and nonzero gain for all five leads. These runs exercised Gentle for Glassbone and Rustborn, Standard for Ironbloom and Chitin, and Hard for Aurelia.

In a separate Ironbloom run I completed both stops at the Time Office, departed with a favor and deployed into Keeping heat. I also closed the browser after May joined, restarted with the same profile, resumed from the desk and redeployed. The saved tick was 64. May kept ID 8, all five allied units returned and the difficulty remained Standard. The desk regression test covers wiping the party and retrying that restored checkpoint.

[Command selection](../art-references/campaign/live/aurelia-desk.jpg) · [Glassbone briefing](../art-references/campaign/live/glassbone-brief.jpg) · [Gate 47](../art-references/campaign/live/ironbloom-street.jpg) · [The two buses](../art-references/campaign/live/ironbloom-D4.jpg) · [Chapter one report](../art-references/campaign/live/ironbloom-report.jpg)

### Packaging

The packaging review covered the original 75 English field recordings. The [210 recordings for 134 story scenes](voice-casting.md#8-english-story-recordings) share their English asset directory. I built each of the eight single-language frontends separately and checked the copied files. Only English includes that voice directory. All nine desktop frontend variants retained the 45 effects, 11 score tracks and nine broadcast plates. The [shipping workflow](../../.github/workflows/desktop-packages.yml) sets `MALFUTURE_DESKTOP=1`. Pinning a locale at the same time is rejected by [Vite](../../vite.config.ts). The frontend build does not exercise a signed native installer.

## Mission ledger

The counts use each authored map’s default seed. They include props inside the playable district, exclude the horizon and vary with the seed. Each row identifies a distinctive acceptance check that still needs live evidence. Some already have isolated test coverage.

### [Ironbloom](ironbloom.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#356](https://github.com/ccheney/malfuture/issues/356) | [Six minutes past](operations/ironbloom/01.md) | 60 × 55 | 146 | 38 s | Chair Venn | Find Brother first, lose the truck and finish with one Striker. Prove two tin deliveries change the laundry gate. |
| [#357](https://github.com/ccheney/malfuture/issues/357) | [Keeping heat](operations/ironbloom/02.md) | 80 × 65 | 149 | 83 s | Chair Venn | Hold each bed through the crane jam and all three raids. Confirm the guard, first load and four new Strikers start the clock. |
| [#358](https://github.com/ccheney/malfuture/issues/358) | [Time and a half](operations/ironbloom/03.md) | 110 × 90 | 261 | 42 s | Tack | Collapse the bridge, float the mold and check the 90-second rescue against Bast’s ledger. |
| [#359](https://github.com/ccheney/malfuture/issues/359) | [Picket](operations/ironbloom/04.md) | 115 × 120 | 363 | 88 s | Chair Venn | Compare an occupied office with a held platform as the archive car passes the gap. |
| [#360](https://github.com/ccheney/malfuture/issues/360) | [The rolling mill](operations/ironbloom/05.md) | 130 × 140 | 355 | 46 s | Tack | Take the employee stair and change ballot weights without destroying the mill. |
| [#361](https://github.com/ccheney/malfuture/issues/361) | [The weight of a ship](operations/ironbloom/06.md) | 145 × 115 | 379 | 40 s | Tack | Match both quarry whistles with only the backup phone and one wagon. |
| [#362](https://github.com/ccheney/malfuture/issues/362) | [A show of hands](operations/ironbloom/07.md) | 155 × 145 | 411 | 56 s | Union Radio Announcer | Interrupt a three-hall count and complete the manual tally. Verify the replacement chair. |
| [#363](https://github.com/ccheney/malfuture/issues/363) | [Walk the line](operations/ironbloom/08.md) | 170 × 110 | 420 | 42 s | Chair Venn | Spare Venn’s cab on the low route and compare the voice at the gate after losing it. |
| [#364](https://github.com/ccheney/malfuture/issues/364) | [A gate's work](operations/ironbloom/09.md) | 135 × 150 | 413 | 72 s | Tack | Lower the gate, lose its mounted defenses and recover the dropped case on each bank. |

### [Glassbone](glassbone.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#365](https://github.com/ccheney/malfuture/issues/365) | [The long way round](operations/glassbone/01.md) | 55 × 75 | 144 | 20 s | Pell | Lose the yellow bike. Transfer the medicine at the wings and finish before the final lamp fades. |
| [#366](https://github.com/ccheney/malfuture/issues/366) | [Night pharmacy](operations/glassbone/02.md) | 75 × 90 | 178 | 87 s | Pell | Staff two pharmacies through the flood and distinguish Rill’s bottles with sound off. |
| [#367](https://github.com/ccheney/malfuture/issues/367) | [A city in arrears](operations/glassbone/03.md) | 120 × 120 | 379 | 56 s | Pell | Recover two racks using one purchase and one interception. Guide the blinded courier. |
| [#368](https://github.com/ccheney/malfuture/issues/368) | [Signed in passing](operations/glassbone/04.md) | 125 × 70 | 230 | 81 s | Pell | Miss a contact print, secure the next lap and compare the horn heard from the opposite platform. |
| [#369](https://github.com/ccheney/malfuture/issues/369) | [Side effects](operations/glassbone/05.md) | 125 × 130 | 402 | 50 s | Pell | Change the order of all three cuts. Preserve the last pair and delay Pell’s confession. |
| [#370](https://github.com/ccheney/malfuture/issues/370) | [Where the streets are gone](operations/glassbone/06.md) | 140 × 125 | 251 | 37 s | Pell | Find the submerged eyes, recover the floating lens and compare both battery outcomes. |
| [#371](https://github.com/ccheney/malfuture/issues/371) | [Damages](operations/glassbone/07.md) | 155 × 145 | 454 | 67 s | Pell | Keep the black car intact during a last-lap diversion and verify the private address decision. |
| [#372](https://github.com/ccheney/malfuture/issues/372) | [The address on the back](operations/glassbone/08.md) | 85 × 80 | 183 | 28 s | Tik | Run both loadouts with one Node. Test the locker numbers in both wet and dry conditions. |
| [#373](https://github.com/ccheney/malfuture/issues/373) | [Hand to hand](operations/glassbone/09.md) | 145 × 95 | 363 | 35 s | Pell | Drop the case in a shutter. Check that the receipt follows the Stalker’s acceptance. |

### [Chitin](chitin.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#374](https://github.com/ccheney/malfuture/issues/374) | [The bitter patch](operations/chitin/01.md) | 65 × 65 | 148 | 47 s | Tik | Bring one original Stalker home and verify the fox recognizes the route on the return. |
| [#375](https://github.com/ccheney/malfuture/issues/375) | [Supper](operations/chitin/02.md) | 90 × 85 | 185 | 47 s | Long Mother | Restore a grazed field and count the hooks with Tik looking away. |
| [#376](https://github.com/ccheney/malfuture/issues/376) | [Milk teeth](operations/chitin/03.md) | 115 × 110 | 333 | 38 s | Tik | Save two living clutches and cross-check the paint trail with the convoy driver. |
| [#377](https://github.com/ccheney/malfuture/issues/377) | [Forty hooks](operations/chitin/04.md) | 115 × 105 | 318 | 66 s | Long Mother | Vent the three galleries in different orders and reroute after the motor is lost. |
| [#378](https://github.com/ccheney/malfuture/issues/378) | [A body for the journey](operations/chitin/05.md) | 125 × 125 | 357 | 86 s | Long Mother | Use two surviving beds for all three molts and test road changes with a load already crossing. |
| [#379](https://github.com/ccheney/malfuture/issues/379) | [The weight of a ship](operations/chitin/06.md) | 135 × 115 | 334 | 70 s | Tik | Move three groups without paint. Synchronize the marking arm and whistles with the northern scale. |
| [#380](https://github.com/ccheney/malfuture/issues/380) | [A hole in the choir](operations/chitin/07.md) | 145 × 120 | 368 | 144 s | Long Mother | Sever the roots and pay for each home locally. Check the rescue on foot. |
| [#381](https://github.com/ccheney/malfuture/issues/381) | [What the mouth is for](operations/chitin/08.md) | 175 × 160 | 412 | 117 s | Long Mother | Clear the boards and close only the outer galleries. Check the paired marks and the returning fox. |
| [#382](https://github.com/ccheney/malfuture/issues/382) | [The length of a breath](operations/chitin/09.md) | 160 × 75 | 316 | 57 s | Pell | Recover a wet case after root regrowth and verify the Technical receives it once. |

### [Aurelia](aurelia.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#383](https://github.com/ccheney/malfuture/issues/383) | [Welcome home](operations/aurelia/01.md) | 75 × 65 | 144 | 14 s | June | Recover Soma’s tipped cart with one Coupe and retain the separate 05:17 photograph. |
| [#384](https://github.com/ccheney/malfuture/issues/384) | [Cost of living](operations/aurelia/02.md) | 80 × 85 | 179 | 46 s | June | Interrupt power to both rooms and restore warmth just before either claim expires. |
| [#385](https://github.com/ccheney/malfuture/issues/385) | [The second column](operations/aurelia/03.md) | 120 × 125 | 361 | 22 s | June | Deliver the sixth reserve cell at departure and match Chitin’s hidden passenger. |
| [#386](https://github.com/ccheney/malfuture/issues/386) | [High water mark](operations/aurelia/04.md) | 125 × 120 | 343 | 44 s | First Director Orris | Board the fourth stop without damaging the deed office. Time its full printing interval. |
| [#387](https://github.com/ccheney/malfuture/issues/387) | [Risk pool](operations/aurelia/05.md) | 145 × 135 | 421 | 41 s | June | Overlap the last trains with one projector down. Check the fifth car’s families. |
| [#388](https://github.com/ccheney/malfuture/issues/388) | [An independent survey](operations/aurelia/06.md) | 165 × 150 | 427 | 61 s | June | Complete the orbital sequence, two catches and three survey squares on the shortened pass. |
| [#389](https://github.com/ccheney/malfuture/issues/389) | [The draw](operations/aurelia/07.md) | 150 × 150 | 397 | 57 s | June | Require all three Spire stages, then send the vote on one tray after a power loss. |
| [#390](https://github.com/ccheney/malfuture/issues/390) | [Going concern](operations/aurelia/08.md) | 145 × 135 | 418 | 60 s | June | Cancel at the last pull and switch to the Director’s own voice at publication. |
| [#391](https://github.com/ccheney/malfuture/issues/391) | [Eleven seconds of gold](operations/aurelia/09.md) | 150 × 115 | 359 | 91 s | June | Miss the first surge, recover the wet case and use the next eleven-second overlap. |

### [Rustborn](rustborn.md)

| Issue | Mission sheet | Tiles | Street props | Probe | Speaker | Next live acceptance check |
| --- | --- | --- | ---: | ---: | --- | --- |
| [#392](https://github.com/ccheney/malfuture/issues/392) | [Cash on collection](operations/rustborn/01.md) | 70 × 60 | 139 | 44 s | Aunt Coil | Repair the Technical, then reach the Nine using only the Rig on each crossing. |
| [#393](https://github.com/ccheney/malfuture/issues/393) | [Roadside attractions](operations/rustborn/02.md) | 85 × 85 | 215 | 112 s | Sunday | Collect three fares and put the authentic sign back before the last truck departs. |
| [#394](https://github.com/ccheney/malfuture/issues/394) | [Everything goes](operations/rustborn/03.md) | 115 × 100 | 303 | 41 s | Aunt Coil | Weigh twelve tonnes with the office gone and ensure the union mold stays off the sale. |
| [#395](https://github.com/ccheney/malfuture/issues/395) | [The free span](operations/rustborn/04.md) | 145 × 105 | 349 | 52 s | Aunt Coil | Stop the printer during high tide and check the household brake and one-coin price. |
| [#396](https://github.com/ccheney/malfuture/issues/396) | [The thing under the floor](operations/rustborn/05.md) | 180 × 100 | 388 | 60 s | Sunday | Pack the same Yard twice and operate the oasis lab after leaving the shops behind. |
| [#397](https://github.com/ccheney/malfuture/issues/397) | [A house call](operations/rustborn/06.md) | 160 × 150 | 475 | 68 s | Sunday | Contaminate one square, repeat the measurement between vents and meet June at lunch. |
| [#398](https://github.com/ccheney/malfuture/issues/398) | [No fixed address](operations/rustborn/07.md) | 160 × 160 | 435 | 63 s | Sunday | Replace a dislodged custodian while printing with the second Yard on the island. |
| [#399](https://github.com/ccheney/malfuture/issues/399) | [School's out](operations/rustborn/08.md) | 175 × 145 | 446 | 37 s | Sunday | Finish with a single working tractor and recover Coil’s axle after the school diversion. |
| [#400](https://github.com/ccheney/malfuture/issues/400) | [On the front seat](operations/rustborn/09.md) | 165 × 120 | 403 | 98 s | Sunday | Brake inside the shortest window, rescue the wet case and match the school crossing. |
