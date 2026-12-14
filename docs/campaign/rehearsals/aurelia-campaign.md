# Aurelia Directorate full-campaign verification report

All nine Aurelia Directorate missions (`aurelia-01` through `aurelia-09`) and all three between-chapter desk visits (`aurelia-visit-1` through `aurelia-visit-3`) pass end-to-end verification as one continuous campaign from a fresh profile through the shared Day 12 Fracture Stage and Last Lift handoff. Verification is executed deterministically by `verifyAureliaCampaign407()` in `src/game/campaign/verification/aureliaCampaign.ts` and enforced by `tests/campaignVerifyAurelia407.test.ts`.

## Verification summary

Both a full-discovery run (all nine side jobs, all 27 field discoveries, all three desk visits completed, gardeners lifted on Fleet road) and a missed-discovery run (zero side-job rewards, zero field discoveries, all three desk visits declined, station children lifted on Fleet road) complete with zero errors, zero future-plan leaks, zero persistent rehearsal writes, and full cross-command isolation.

| Acceptance check | Result | Primary evidence |
| --- | --- | --- |
| Fresh profile through 9 missions + 3 desk visits (`full_discovery` and `missed_discoveries`) | Passed | 9/9 missions unlocked and completed monotonically; Visits 1-3 unlock strictly after M1, M4, M7; Tier 0 -> 4 earned plans match canonical chapter progression; other 4 commands remain fresh. |
| Profile persistence and backup recovery | Passed | `serializeCampaignProfileEnvelope` / `parseAndMigrateCampaignProfiles` round-trips with exact canonical hash parity (`revisionAfterRestore: 22`); torn primary write (`writeState: 'writing'`) recovers cleanly from committed backup. |
| Six-thread Aurelia continuity audit + spoiler isolation | Passed | All 6 threads preserve mandatory canon while diverging cleanly across variants; live `knowledgeGate.ts` blocks unwitnessed clues, audio, captions, and inspector data; archive and broadcast timelines cap future spoilers and early-chapter replays. |
| Failure checkpoint load, earlier replay, and resume | Passed | `aurelia-08` defeat checkpoint survives an intervening `aurelia-04` replay (Ch 4 limits restored, M5-M7 and standing Tier 4 intact, M4 reward blocked from double payout), then resumes at attempt 2 (portrait reward blocked from double payout) to victory unlocking `aurelia-09`. |
| Day 11/12 handoff vs. Fracture Stage and Last Lift fixtures | Passed | `04:46` Rustborn -> Aurelia Valkyrie Skimmer -> `04:55` Ironbloom K-9 Striker matches `fractureStage.ts`; explicit white-line docking fires all 6 Fracture stages and single 3-note chime; `lastLiftDelivery.ts` commits Fleet road (`E2`) outcomes and `"inquiry"` closing beat in both runs. |
| Route evidence and timing (`standard` vs. `minimum_surviving`) | Passed | All 9 missions reach deterministic victory with 100% mandatory reachability under both full opening detachments and single battered hover survivors at 25% credits/Alloy. |

## Targeted adjustment applied during verification

One genuine Aurelia carryover defect surfaced when comparing Aurelia's post-Mission 9 profile flags directly against `resolveLastLiftCarryover(undefined, profile)` in `src/game/campaign/finale/lastLiftDelivery.ts`:

- **Finding**: `AURELIA_09_MISSION` (`src/game/campaign/content/aurelia/m06to09.ts`) emitted only `aurelia.m9_lectern_plaque_recovered`, whereas `resolveLastLiftCarryover` reads `aurelia.lectern_plaque_recovered` and `local-au-lectern-plaque` (defaulting to `true` if absent). Skipping the Mission 9 lectern plaque side job therefore did not propagate `lecternPlaqueRecovered: false` through profile flags alone.
- **Fix**: Updated `AURELIA_09_MISSION` (`emittedFlags` and branches) and `rehearseAurelia09ElevenSeconds` in `src/game/campaign/content/aurelia/m06to09.ts` to emit `aurelia.lectern_plaque_recovered` and `local-au-lectern-plaque` (`'recover-plaque-bird-says-where'` or `'skip-plaque-distant-whistle'`) alongside the existing `aurelia.m9_lectern_plaque_recovered` flag, and added an optional `recoverLecternPlaque?: boolean` parameter (default `true`).
- **Observed bridge note on declined Visit 3**: Declining `aurelia-visit-3` (`Night audit`) via `departToNextMission` intentionally archives the visit (`archivedFromDecline: true`) without writing local story flags. Because `resolveLastLiftCarryover` defaults `hotelLodgersGaleNameplate` to `true` when `aurelia.gale_nameplate_accepted` is absent, callers constructing `LastLiftDeliveryController` after a declined Visit 3 pass `{ hotelLodgersGaleNameplate: homeCarryForward.lodgersArrangement.twoGoldShapesInDawnWindow }` (`false`) so the Fleet road epilogue reflects the unarranged lobby chair accurately without modifying shared finale files.

## End-to-end profile progression and desk visits

Both runs start from `createFreshCampaignProfileStore('2026-11-01T05:10:00.000Z')` with only `aurelia-01` unlocked, all three desk visits locked, zero discoveries, zero paid rewards, and `endingUnlocked: false`.

### Chapter unlock and standing plan progression

- **Chapter 1 (`aurelia-01`)**: Zero production tabs (`maxYardTier: 0`); victory unlocks `aurelia-02` and `aurelia-visit-1`.
- **Chapter 2 (`aurelia-02`)**: Tier 1 starter base without scouts; victory unlocks `aurelia-03`.
- **Chapter 3 (`aurelia-03`)**: Tier 2 Regional HQ and Centrifugal Assay Cracking; victory unlocks `aurelia-04`.
- **Chapter 4 (`aurelia-04`)**: Valkyrie Skimmers, Hostile Auditors, Orbital Telemetry Spire, and LEO Compliance Sweep; victory unlocks `aurelia-05` and `aurelia-visit-2`.
- **Chapter 5 (`aurelia-05`)**: Tier 3 Executive R&D Nexus, both Aurelia doctrines, and Celestial Aegis Projectors; victory unlocks `aurelia-06`.
- **Chapter 6 (`aurelia-06`)**: Early Thermal Siphon Rig, Orbital Starshield Port, and Starshield optics; victory unlocks `aurelia-07`.
- **Chapter 7 (`aurelia-07`)**: Early Sovereign Spire, helipad air units, and Stage 3 broadcast restoration; victory unlocks `aurelia-08` and `aurelia-visit-3`.
- **Chapter 8 (`aurelia-08`)**: Tier 4 Sovereign Dreadnought and Stratolifter Deck while preserving faction exclusions (no sleeper defenses, no tow-rigs, no Tier 3 walls); victory unlocks `aurelia-09`.
- **Chapter 9 (`aurelia-09`)**: Field-only Singularity Core (`canManufactureCore: false`); victory unlocks `the-fracture-last-lift`.
- **Replay limits**: At every chapter 2 through 9, `resolvePlaySessionPlans(profile, { kind: 'mission', missionId: 'aurelia-01' })` restores Chapter 1 zero-production limits (`maxYardTier: 0`, `restrictedComparedToStanding: true`) while leaving `standingEarnedPlans` untouched.

### Three desk visits (`A desk with a view`)

| Visit | Unlocked after | `full_discovery` state and choice | `full_discovery` favors | `missed_discoveries` state | Next-mission leak audit | Replay isolated |
| --- | --- | --- | --- | --- | --- | --- |
| `aurelia-visit-1` (Room service) | `aurelia-01` | `completed` (`intact-yolks-gale-footage`) | 2 (for M2) | `declined` (`archivedFromDecline: true`, 0 favors) | Clean | Verified (Ch 1) |
| `aurelia-visit-2` (The very big car) | `aurelia-04` | `completed` (`june-drives-personally`) | 3 (for M5/M7) | `declined` (`archivedFromDecline: true`, 0 favors) | Clean | Verified (Ch 4) |
| `aurelia-visit-3` (Night audit) | `aurelia-07` | `completed` (`accept-gale-nameplate`) | 2 (for M8) | `declined` (`archivedFromDecline: true`, 0 favors) | Clean | Verified (Ch 7) |

Post-ending revisit (`revisitAureliaHomePostEnding(store, 'aurelia-visit-2', 'june-drives-personally')`) runs in `archive_replay` mode in both runs, grants zero duplicate rewards, and leaves `completedMissionIds`, `earnedPlans`, `paidSideJobRewardIds`, `localStoryFlags`, `homeVisitRecords`, and `lastFreightCard` unchanged (`campaignRecordUnchanged: true`).

## Continuity thread and spoiler audit

### Six Aurelia continuity threads

| Thread | `full_discovery` outcome | `missed_discoveries` outcome | Mandatory canon preserved |
| --- | --- | --- | --- |
| The gate photograph | Mandatory `05:17` gate photo captured; wide flag framing (`wide-shot-stevedore-tour`) opens cold-store lead; broadcast in M8. | Mandatory `05:17` gate photo captured; tight framing (`cropped-flag-only`) skips cold-store lead; broadcast in M8. | `05:17` exposure and M8 dual-signature broadcast always happen. |
| Cold store | M1 lead triggers direct greeting at C5 in M4; routed cheeses earn pre-ONN drain photo (`m4_cold_store_drain_photo: true`) attached in M8. | No M1 lead; missed cheeses summon black dog (`m4_black_dog_cleared_crowd: true`); M4 drain photo absent (`false`), M8 still broadcasts core proof. | Sunday escapes over the free span and M8 exposes Orris's clearance in both runs. |
| Sweeper | Visit 2 driven personally (`carpeted_viaduct`); at M7 Broadcast 3 sweeper greets Director by name, clears microphone path, plays `voice:sweeper:b3-visited-by-june`. | Visit 2 declined (`attendant_pool_car`); sweeper does not know name, does not clear path, plays `voice:sweeper:b3-missed-visit` with `voice:june:optional-missed-visit-audit`. | Scratched limousine rear glass remains visible at the Pentad hearing in both runs. |
| Draw | Balanced copper-bird drum (`balanced_five_observers`, +30s observer buffer), 3 surviving trays, Spire Stage 3 restores Broadcast 3. | Jammed drum falls back to June hand draw (`june_hand_draw`), 1 surviving tray, Spire Stage 3 restores Broadcast 3. | Wonder victory countdown stays disabled; Orris draws the losing blank, files receivership, and reverses the parade cars in both runs. |
| Portrait | M8 face-shop portrait developed (`developed_maintenance_lift`) opens D4 maintenance lift; Visit 3 Gale nameplate places two gold shapes in the dawn window. | M8 spoilt portrait halves (`ruined_halves_student_door`) enlist B1 student for crew-walk door with grounded stair fallback; Visit 3 declined (`unarranged`). | June remains unspent entering Fleet Allocations; Gale's green chair arrives after the Fracture as part of the room in both runs. |
| The inherited voice | M8 cover-up drafts returned blank; Grandmother Gale telemetry voice cuts mid-breath to `native_unfiltered`; M9 guides blind docking in native voice and recovers lectern plaque (`aurelia.lectern_plaque_recovered: true`). | M8 cover-up drafts returned blank; voice cuts mid-breath to `native_unfiltered`; M9 guides blind docking in native voice with plaque skipped (`aurelia.lectern_plaque_recovered: false`). | Mid-breath voice revocation occurs irreversibly in M8 and persists into M9 in both runs. |

### Knowledge gate, archive timeline, and broadcast alignment

- **Live FoW knowledge gate (`src/game/campaign/knowledgeGate.ts`)**: Unwitnessed Aurelia clues (Sunday's free-span convoy tail at E1 in M4 and the dual-signature sea-gate safe at E3 in M8), local voice cues, captions, and unit inspector fields remain hidden (`clues: 0`, `cues: 0`, `captions: 0`, `visible: false`) until a friendly Outrider enters current sight and advances the team ledger (`witnessed_discovery: 2/2`). Day 12 public dispatches carry zero live coordinates (`x: undefined`, `z: undefined`, `grantsRemoteSight: false`).
- **Archive visibility (`src/game/campaign/archive/reader.ts`)**: Press editions unlock strictly on or after their calendar day (Day 1 -> 1 visible, Day 5 -> 2, Day 10 -> 3, Day 12 pre-Fracture -> 4) with future editions and `city/after` post-Fracture mail blocked until `fractureCompleted: true` (Post-Fracture -> 5 visible). Replaying `aurelia-01` from a post-Fracture ledger clamps `effectiveDay` to `1`, hides all 4 later encounters (`hiddenFutureEncounterCount: 4`), re-hides `city/after`, and records `0` author-note leaks across all 6 stages.
- **Broadcast alignment (`src/game/campaign/broadcasts/player.ts`)**: `opening-film`, `broadcast-1-missing-note` (`aurelia_level_meter`, 2-note `chime:2note:aurelia`), `broadcast-2-after-four` (June logs viaduct stop number), and `broadcast-3-public-hearing` all maintain `horizonState: 'intact'`. Broadcast 3 reports `signalInterrupted: true` and `voteDelivered: false` at Spire Stage 2 (`b3-02-aurelia-signal-break`), then restores at Spire Stage 3 (`b3-02-aurelia-spire-restored`) with accurate sweeper dialogue for both Visit 2 outcomes. Replaying Broadcast 1 blocks duplicate order dispatch.

## Failure checkpoint, earlier replay, and resume proof

Verified in `verifyAureliaFailureReplayResume()` using `profiles.ts` and `checkpoints.ts`:

1. Advance a fresh Aurelia profile through `aurelia-01`..`aurelia-07` and Visits 1-3, then start an active `aurelia-08` run with Chapter 8 roster policy attached.
2. Complete primary objective `ferry-auditors`, pay one-time reward `aurelia-08:reward:portrait-concession`, capture and serialize checkpoint `aurelia-08:cp:first-office`, and trigger mission defeat (`cradle_towed_off: true` -> `outcome: 'defeat'`). `resolveRestartOptions` offers both `last_viable_checkpoint` and `fresh_mission_restart`.
3. Before resuming `aurelia-08`, replay earlier mission `aurelia-04`: `resolvePlaySessionPlans` clamps the session to Chapter 4 (`maxYardTier: 2`) while standing `earnedPlans` stays at Tier 4; `recordMissionVictory` preserves all 7 completed missions, `aurelia-08` unlock, Visits 2-3 records, original `aurelia.m4_cold_store_drain_photo: true`, and blocks duplicate payment of M4's side-job reward.
4. Confirm the saved `aurelia-08` checkpoint bundle still passes verification after the M4 replay, restore it with `isRetry: true` (`attemptNumber: 2`), verify a repeated grant of `aurelia-08:reward:portrait-concession` is rejected (`granted: false`, `alreadyPaid: true`), complete `protect-cradles` to `victory`, and record `aurelia-08` victory unlocking `aurelia-09`.

## Day 11/12 handoff comparison against Fracture Stage and Last Lift fixtures

- **Day 11 readiness (`aurelia-08`)**: `m8_cradle_saved: true`, `m8_both_signatures_broadcast: true`, `m8_director_voice_state: 'native_unfiltered'`.
- **Day 12 relay parity (`aurelia-09` vs. `fractureStage.ts`)**: Live `CoreRelaySystem` transfers the single Singularity Core (`coreCountInvariant: 1`) from Rustborn's Dune-Ripper Technical at `04:46` to Aurelia's Valkyrie Skimmer (`carrierUnitType: 'skimmer'`), rejects a Halo Barge dropship bypass (`TRANSPORT_BYPASS_FORBIDDEN`), recovers a missed-surge water drop onto the Fishing Stage reserve Skimmer, disables campaign socket bonuses, and hands off to Ironbloom's K-9 Striker at `04:55`. Matches `buildWitnessedDispatchesForCommand('aurelia')` (`jointCallsign: 'ORBITAL DIRECTOR'`, `dayOneWitnessId: 'june'`) and `buildJointYardStageLayout('aurelia')` (`activeCommandRoadName: 'The fleet road'`, `E2`).
- **Fracture Stage execution (`FractureStageController`)**: 4 other-command dispatches play with zero remote sight; implicit docking without `explicitReturnOrder: true` is rejected; explicit docking triggers all 6 ordered stages (`lathe_spinup` through `return_control`), transitions horizon strictly `intact->rising->fractured`, sounds `chime:3note:fracture` exactly once, and invalidates pre-docking retry checkpoints via `recordFractureDockingInCheckpointStore`.
- **Last Lift execution (`LastLiftDeliveryController`)**: Exposes strictly Aurelia's two Fleet road (`E2`) groups (`aurelia-lift-pots` and `aurelia-lift-children`), rejects other-road options (`ironbloom-lift-dies`), verifies reservation reversal before ringing the brass bell, completes 6,000 ms ascent and reflection broken-world reveal, runs all 3 epilogue stages ending with Aurelia's `"inquiry"` closing beat, and returns cleanly to main menu with skirmish rules untouched. `profileCarryoverLecternPlaque` resolves directly from profile flags as `true` in `full_discovery` and `false` in `missed_discoveries`.

## Deterministic route evidence and timing observations

Every Aurelia mission was rehearsed twice per force preset (`standard` prepared opening detachment with full side job vs. `minimum_surviving` single battered hover unit at 65 HP and 25% credits/Alloy with side job omitted) to verify deterministic `stateHash` repeatability, zero persistent profile writes, zero unearned plan leaks, and 100% mandatory objective reachability.

| Mission | Day | Footprint | Sheet target (min) | Standard detachment (units / cr / al) | Standard ticks / battle s / coverage / `stateHash` | Min surviving (units / cr / al) | Min surviving ticks / battle s / coverage / `stateHash` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `aurelia-01` Welcome home | 1 | 75x65 | 8-13 | 2 / 0 / 0 | 155 / 7.25s / 23.32% / `42de46eab94b9a04` | 1 / 0 / 0 | 120 / 5.50s / 19.30% / `d40a350e3031212c` |
| `aurelia-02` Cost of living | 2 | 80x85 | 15-19 | 2 / 2500 / 0 | 155 / 7.25s / 15.26% / `c72ab506e1ad9393` | 1 / 625 / 0 | 120 / 5.50s / 12.38% / `05d7a124b7168dc6` |
| `aurelia-03` The second column | 4 | 120x125 | 20-26 | 5 / 3800 / 390 | 155 / 7.25s / 6.94% / `dc73783f3a15cf1a` | 1 / 950 / 97 | 120 / 5.50s / 5.63% / `26865109e3bb070b` |
| `aurelia-04` High water mark | 5 | 125x120 | 23-29 | 6 / 3900 / 850 | 155 / 7.25s / 6.94% / `59e49a4633861738` | 1 / 975 / 212 | 120 / 5.50s / 6.94% / `2256252104802f07` |
| `aurelia-05` Risk pool | 7 | 145x135 | 27-36 | 15 / 5600 / 1650 | 155 / 7.25s / 5.32% / `8583e46d5275c953` | 1 / 1400 / 412 | 120 / 5.50s / 4.31% / `4629ffdf7462e762` |
| `aurelia-06` An independent survey | 8 | 165x150 | 26-37 | 10 / 5100 / 1350 | 155 / 7.25s / 4.21% / `af5012b1487cb8ac` | 1 / 1275 / 337 | 120 / 5.50s / 4.21% / `5ac392623917b8b7` |
| `aurelia-07` The draw | 10 | 150x150 | 30-38 | 17 / 6800 / 1950 | 155 / 7.25s / 3.75% / `bf2675b193414408` | 1 / 1700 / 487 | 120 / 5.50s / 3.75% / `08edfc327c1f784c` |
| `aurelia-08` Going concern | 11 | 145x135 | 30-40 | 17 / 6300 / 1850 | 155 / 7.25s / 6.32% / `03e1e3cbc74bbd4a` | 1 / 1575 / 462 | 120 / 5.50s / 6.32% / `2ff369282f894f26` |
| `aurelia-09` Eleven seconds of gold | 12 | 150x115 | 24-32 | 15 / 6500 / 1700 | 175 / 8.25s / 7.18% / `c5f0c95800d93836` | 1 / 1625 / 425 | 140 / 6.50s / 7.18% / `e49c0d305307c575` |

### Critical timing observations per mission

All nine rehearsals pause battle time cleanly during briefings (`pausedBriefingSec: 0.50s` in every run), and `standard` runs consistently add +35 ticks (+1.75s rehearsal cadence) for optional side-job execution without blocking `minimum_surviving` completion.

- **`aurelia-01` (Welcome home)**: Quiet opening has no surprise countdown; single battered Outrider Coupe recovers a tipped survey cart via float tether and reaches the `C1` control sluice over open water; mandatory `05:17` exposure is preserved regardless of flag framing.
- **`aurelia-02` (Cost of living)**: First collector raid holds past the 1,600-credit payout; 2-minute stored warmth buffer, 15-second lamp draw, and 20-second zero-lamp frost window remain recoverable even after a temporary zero-lamp power cut (`residualHeatSecondsRemaining: 1.5s`).
- **`aurelia-03` (The second column)**: Convoy timetable waits until the first reserve cell fills and a player-built vehicle reaches `C3`, pauses during June's bundle inspection, and credits a liner already crossing the `B3` scales on both early recall (before `D4`) and `E4` completion.
- **`aurelia-04` (High water mark)**: ~45-second intervals across four toll booths allow dry north-bank Auditor arrival by stop 4 (`E4`) even without pontoons; boarding on the fourth-stop whistle still yields the full 90-second certified-copy print.
- **`aurelia-05` (Risk pool)**: Verified against the live Pentad multi-train rail timetable (`src/game/campaign/convoys/rehearsals.ts`: `0:30` Canopy, `1:50` Patients, `2:20` Commuter, `3:10` Household, `4:05` Unlisted) across `gentle`, `standard`, and `hard`; one-shot +50-second hotel relief loop, 45-second rear-car margin, failed-projector reroute, and both luggage-berth conversions evacuate all five services with `0` lost passengers.
- **`aurelia-06` (An independent survey)**: 23.5-second Starship and Super Heavy flight (~10s payload separation) catches both stages without extending ground danger during launch-recorder playback; calibration drum fallback validates missed squares after three-quarter final-pass darkness without revealing moving enemies.
- **`aurelia-07` (The draw)**: Three Spire stages hold 100-power load without starting a skirmish Wonder countdown; balanced copper-bird drum grants +30 seconds of precinct observer buffer, while jammed-drum hand draw and 1-tray blackout survival still clear the 45-second Broadcast Court transmit window.
- **`aurelia-08` (Going concern)**: Halo Barge airlift honors `DROPSHIP_CAPACITY` (4 seats), `DROPSHIP_COOLDOWN` (25s turnaround), and <=20-tile paired roof aprons; staggered 60s/90s/120s cradle cable pulls remain cancellable even under reverse capture (`E3 -> C1`) and grounded flight-school stair fallback.
- **`aurelia-09` (Eleven seconds of gold)**: Eleven separately dimmable gold roof panes across the 10-tile `B3-A4` span make the 11-second surge playable without a clock display; a missed first surge recovers cleanly from deep water onto the Fishing Stage reserve Skimmer after 25-second dome cooling, and the alternate hotel pool route under four Centurions clears cleanly after calming the banquet waiter with the dry `A1` stair menu.
