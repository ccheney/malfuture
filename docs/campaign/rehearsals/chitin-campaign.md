# Chitin Covenant · Full Campaign Rehearsal & Verification Report (`#406`)

> **Book:** [Chitin Covenant · A Private Sunrise](../chitin.md) (`Swarm Oracle`)
> **Home:** [The place for little things](../operations/chitin/home.md) (`55×55`, shed leg)
> **Scope:** Chapters `chitin-01` through `chitin-09`, home visits `chitin-visit-1` through `chitin-visit-3`, Opening Film + Broadcasts 1–3 (`#343`), Civilian Archive spoiler gates (`#344`), mid-campaign saved-failure checkpoint & earlier-chapter replay (`#334`), Day 12 relay handoff (`04:10 -> 04:19 -> 04:31` -> `05:02` joint command `#402`), and post-Fracture Last Lift delivery + private `"For you"` letter (`#403`).
> **Verifier:** [`src/game/campaign/verification/chitinCampaign.ts`](../../../src/game/campaign/verification/chitinCampaign.ts) · **Test suite:** [`tests/campaignVerifyChitin406.test.ts`](../../../tests/campaignVerifyChitin406.test.ts)

---

## 1. Zero-History Playthroughs (All Visits/Favors vs. No Side Favors / Visits Declined)

Both end-to-end runs start from a fresh empty `CampaignProfileStore` (`completedMissionIds: []`, `unlockedMissionIds: ['chitin-01']`, all three visits `locked`, `endingUnlocked: false`, and all four other commands untouched).

| Check | Full visits & side favors (`chitin-lift-long-mother`) | No side favors / all 3 visits declined (`chitin-lift-nursery`) |
| --- | --- | --- |
| Starting history | Zero (`chitin-01` only, 0 completions, 0 discoveries) | Zero (`chitin-01` only, 0 completions, 0 discoveries) |
| Broadcast cadence (`#343`) | Opening Film + B1 (pre-M1) → B2 (post-M4) → B3 (pre-M7); `intact` horizon, `2-note` chime only, `Swarm Oracle` perspective, 0 duplicate order dispatches on replay | Identical (`4/4` broadcasts verified, 0 early 3-note chimes) |
| Chapters 1–9 outcomes | `9/9` victories (`rehearseAuthoredMission` + bespoke controllers) | `9/9` victories (`no_errand` + bespoke fallback controllers) |
| Home visits (`chitin-visit-1..3`) | `3/3` completed (moon kept, brine barrel sketch, grandmother reunited); `8` home favors, `20` total paid reward records | `3/3` declined & archived (`archivedFromDecline: true`); `0` mission side-job rewards, `0` home favors |
| Standing earned plans after Ch 9 | Full Ch 9 Chitin roster (matches `resolveMissionHistoricalPlans('chitin-09')`) | **Byte-identical** to full-favors run (including Ch 5 Mantis→Bile Ravager & Ch 8 Crusher→Spore-Mortar/Maw-Titan + Tier-4 Sovereign Hive-Titan) |
| Replay limits verified after each Ch 1..9 | Verified after every chapter `k = 1..9` via `resolveMissionHistoricalPlans`, `resolveHomeVisitHistoricalPlans`, and `resolvePlaySessionPlans` | Verified after every chapter `k = 1..9`; post-ending archive replay of declined `chitin-visit-2` restores Ch 4 historical limits without mutating standing profile |
| Civilian archive spoiler checks (`#344`) | `16` items discovered across Days 1–12 (`press-day-01..12`, `exchange-clean-genomics`, `inside-rescue-nim`, `inside-forty-ull`, `inside-tooth-agreement`, `inside-spare-bed-y9`, `inside-ceiling-lesson`, `inside-calving-columns`); `0` future leaks, `0` author-note leaks | Identical spoiler & author-note gates (`0` future leaks, `0` author-note leaks) |
| Shared Finale & Post-Fracture home | `05:02` joint command → 6-stage Fracture → `chime:3note:fracture` → `fractured` horizon → `The mine road` (`A4`) → `"For you"` letter private to `swarm-oracle` | Identical (`chitin-lift-nursery` committed; Tik stays off ascent; `"For you"` letter arrives and remains private to `swarm-oracle`) |
| Persistence envelope & 5-command isolation | `serializeCampaignProfileEnvelope` → `parseAndMigrateCampaignProfiles` loaded cleanly; `ironbloom`, `glassbone`, `aurelia`, `rustborn` remain at `0` progress | Identical round-trip and strict 5-command isolation |

### Chapter-by-Chapter Standing Plan & Historical Replay Verification (`chitin-01`..`chitin-09`)

| Chapter | Mission | Day | Visit Unlocked | Standing Milestone Verified | Historical Replay Cap Verified |
| --- | --- | --- | --- | --- | --- |
| 1 | `chitin-01` · [The bitter patch](../operations/chitin/01.md) | 1 | `chitin-visit-1` (Ch 1) | Zero production tabs (`visibleTabs.length === 0`) | `chitin-01` (Ch 1) |
| 2 | `chitin-02` · [Supper](../operations/chitin/02.md) | 2 | — | `refinery`, `droidbay`, `harvester`, `droid` | `chitin-01..02` |
| 3 | `chitin-03` · [Milk teeth](../operations/chitin/03.md) | 4 | — | `upg_rad_shield` (Hardened Cuticle), `salvager`, `scout`, `tank` | `chitin-01..03` |
| 4 | `chitin-04` · [Forty hooks](../operations/chitin/04.md) | 5 | `chitin-visit-2` (Ch 4) | `upg_sensors` (Compound-Eye Synapses), `engineer` (Weaver Mites) | `chitin-01..04` + `visit-1..2` |
| 5 | `chitin-05` · [A body for the journey](../operations/chitin/05.md) | 7 | — | Synapse Cathedral (`tech`), `chitin_symbiosis` & `chitin_brood_swarm`, `upg_armor_hp`, **Mantis→Bile Ravager (`droid -> purge`)**; Crusher morphs **strictly hidden** | `chitin-01..05` |
| 6 | `chitin-06` · [The weight of a ship](../operations/chitin/06.md) | 8 | — | `sleeper` (Burrowed Ambush-Cyst), `upg_harv_boost` (Ravenous Mandibles); Crusher morphs still hidden | `chitin-01..06` |
| 7 | `chitin-07` · [A hole in the choir](../operations/chitin/07.md) | 10 | `chitin-visit-3` (Ch 7) | `mcv` (Brood Matriarch), `dropship` (Brood Beetle airlift); Crusher morphs still hidden | `chitin-01..07` + `visit-1..3` |
| 8 | `chitin-08` · [What the mouth is for](../operations/chitin/08.md) | 11 | — | Tier-4 Yard (`maxYardTier === 4`), `leviathan` (Sovereign Hive-Titan), **Crusher→Spore-Mortar/Maw-Titan (`tank -> siege / railgun`)** | `chitin-01..08` |
| 9 | `chitin-09` · [The length of a breath](../operations/chitin/09.md) | 12 | Shared Finale | `fieldOnlyCoreObjective: true`, `canManufactureCore: false` | `chitin-01..09` + `visit-1..3` |

---

## 2. Continuity Thread Matrix (Winning/Discovered & Missed-Discovery Variants)

| Thread | Winning / Discovered Variant | Alternate / Missed-Discovery Variant | Result |
| --- | --- | --- | --- |
| **1. First tracks** (`M1 -> M8`) | M1 moss-led old fox (`chitin.m1_fox_outcome = 'led_over_moss'`) opens crack shortcut → M8 `six_foot_fox_circuit` wakes 6 older reserve workers at `A3`. | **Attacked:** jointed legs exposed, crack stays shut → M8 `four_foot_fox_plus_two_stalkers` (2 Stalkers wait by booth). **Unfound (missed discovery):** solo Stalker survivor (`5` left at `C1`) → M8 recovers `survey_tent_practice_whistle` in the original survey tent (`victory: true`). | PASS (`3/3` variants) |
| **2. Surviving clutch paint** (`M3 -> M6`) | M3 stops Carrion Scarab on wet stone at `D4` → Reed's stamp creatures disable enemy harvester, save `3` clutches, apply `milk-tooth-paint` → M6 wards wake immediately without Mite touch (`m3MilkToothPaintActive: true`). | **Missed discovery:** M3 smelts milk carts into `1` Alloy (`mold_print_only`, `2` clutches saved via `A4` stone road; 4th white bed already lost in both) → M6 wins via longest route without paint or auction barrow (`longestRouteWithoutPaintOrAuctionVerified: true`, `3` wards reach `E5` limestone). | PASS (`2/2` variants) |
| **3. The private sunrise** (`M1, M2, M6, M7, Home`) | Visit 1 moon lights M2 shore blue; M2 turned sky exposes `40` hooks; M6 switchboard shows Tack waving & Tik traces blue square through north marking arm; M7 keeps what Nim did afterward strictly private; all `5` `CHITIN_PRIVATE_MEMORIES` refused to chorus (`privateMemoriesExposed === 0`). | **Missed favors + negative leak guard:** Visit 1 declined (`shoreBlueLit: false`), M2 turnstile skipped, M6 auction/paint skipped, M7 walking parcel skipped → turned 40-hook sky, M6 blue square, and M7 private memory still hold; injecting forbidden private tokens (`what Nim did afterward`, `For you`) is caught (`ok: false`). | PASS (`2/2` variants) |
| **4. The folded foot** (`M5 -> M8 -> M9 -> Home`) | M5 (`chitin_symbiosis`, `3` beds, salt moths on glass) keeps bent antenna on morphed Bile Ravager and preserves curled left foot → M8 blocks center ceiling drop, admits Long Mother with `0` shots fired & leaves paired cave scratches → Home overhead foot shadow darkens room & lights outside lanterns while `elderLegRemainsInanimate: true`. | **Missed discovery / strained molt:** M5 (`chitin_brood_swarm`, East bed lost leaving `2` surviving beds, salt moths kept in shade) + M8 with unfound M1 fox (`survey_tent_practice_whistle`) still preserves curled foot, blocks center drop, admits Long Mother with `0` shots, and wins cleanly. | PASS (`2/2` variants) |
| **5. The letter** (`Visit 2 -> Last Lift -> Post-Fracture Home`) | Visit 2 silk-wrapped sour taste resolves `north_mine_brine_barrel` + lift-operator sketch + verbatim `MINERS_SEA_ENVELOPE_TEXT`; pre-Fracture letter access denied (`BEFORE_FRACTURE`); post-Fracture Last Lift (`chitin-lift-nursery` & `chitin-lift-long-mother`) keeps Tik hidden during ascent (`tikVisibleDuringAscent: false`), reveals Tik's ride only in epilogue beat `'letter'`; post-Fracture home `"For you"` letter readable ONLY by `swarm-oracle` (`foldedBackUp: true`, `sharedWithChorus: false`) and denied (`FOLDED_PRIVATE`) to `covenant-chorus`, `long-mother`, and `public-line`. | **Missed discovery / declined visits:** Visit 2 unwrapped tastes resolve `pretend_sea_pond` (retaining `MINERS_SEA_ENVELOPE_TEXT` without dance floor) and Visit 3 declined → post-Fracture Last Lift and folded `"For you"` letter still arrive intact, keep Tik off ascent, and pass `auditPrivateMemoryNonLeak` with `0` leaks. | PASS (`2/2` variants) |

---

## 3. Saved Failure → Earlier Replay → Resume & Joint-Command Handoff Comparison

### Mid-Campaign Recovery & Earlier Replay Sequence (`chitin-08` failure → `chitin-03` replay → `chitin-08` resume)

1. **Saved failure state:** Progressed through `chitin-01..07` + Visits `1..3` in `CampaignProfileStore`. Launched `chitin-08` on a real `CampaignScenarioEngine` with attached Chapter 8 `CampaignChapterRosterPolicy`, saved checksummed `CampaignCheckpointBundle` at `gangs-cleared-center` (`savedAtTick: 40`), triggered authored defeat (`engine.outcome === 'defeat'`), and marked interrupted via `markActiveRunsInterrupted`. `resolveRestartOptions` offered both `'last_viable_checkpoint'` and `'fresh_mission_restart'`.
2. **Earlier mission replay (`chitin-03`):**
   - `resolvePlaySessionPlans` returned `chapterIndex: 3`, `isReplay: true`, `restrictedComparedToStanding: true`.
   - Chapter 3 roster retained `upg_rad_shield` (Hardened Cuticle) while stripping `engineer` (Ch 4), `tech` & `droid->purge` morph (Ch 5), `sleeper` (Ch 6), `mcv`/`dropship` (Ch 7), and `tank->siege/railgun` & `leviathan` (Ch 8).
   - Civilian Archive replay view on `chitin-03` capped `effectiveDay: 4` with `hiddenFutureEncounterCount > 0` (Day 5–10 discoveries hidden without deleting standing ledger).
   - Recording `chitin-03` replay victory left `completedMissionIds` (`chitin-01..07`), Visit `1..3` records, standing Chapter 8 plans, original `chitin.m3_milk_tooth_paint: true`, and interrupted `chitin-08` active run untouched, while blocking duplicate payout of `chitin-03:reward:milk-tooth-paint`.
3. **Resume & completion (`chitin-08`):** `restoreCampaignCheckpointBundle(..., { isRetry: true })` restored attempt `#2` and re-attached the Chapter 8 roster (`maxYardTier === 4`, Crusher morphs, `leviathan`). Completing remaining primary objectives resolved `victory` and unlocked `chitin-09`.

### Final Handoff Comparison (`chitin-09` vs. `#402` `FractureStageController` Joint-Command Fixture)

| Field | `rehearseChitin09LengthOfBreath` (`#382`) | `FractureStageController('chitin')` (`#402`) | Match |
| --- | --- | --- | --- |
| Core Singleton ID & Count | `ORIGINAL_CORE_ID` (`count = 1`) | `ORIGINAL_CORE_ID` (`count = 1`) | Exact |
| Incoming Leg 1 (`04:10`) | Received from Glassbone Prism Gyro-Node (`engineer`) | `allFiveLegs[0]`: `04:10`, `glassbone`, `engineer`, `Prism Gyro-Node` | Exact |
| Active Leg 2 (`04:19`) | Chitin Mantis Stalker (`droid`), `chitin-09`, 65% carrier speed | `activeCommandLeg`: `04:19`, `chitin`, `chitin-09`, `droid`, `Mantis Stalker`, `speakerId: 'tik'` | Exact |
| Outgoing Leg 3 (`04:31`) | `handoffLocalTime: '04:31'`, `rustbornReceiverType: 'scout'` | `allFiveLegs[2]`: `04:31`, `rustborn`, `rustborn-09`, `scout`, `Dune-Ripper Technical`, `plateCoord: 'E3'` | Exact |
| Other 4 Relay Legs | — | Strictly `witnessed_dispatch`, `grantsRemoteSight: false`, `revealsTacticalFog: false`, `2-note` chimes | Exact |
| Joint Command (`05:02`) | Diesel cut ready into `rustborn-09` / Joint Yard | `05:02` `K-9 Striker` at `C3` white line (`55×50` Joint Yard), `SWARM ORACLE`, `tik`, `The mine road` (`A4`), untimed hold | Exact |
| Coal Lift Defeat Guard | `simulateCoalLiftDefeat: true` → `defeat_enemy_exit` (`victory: false`) | — | Verified |

---

## 4. Route Evidence & Timing Observations (Smallest Surviving Force vs. Prepared Army)

Every mission was rehearsed deterministically at 20 Hz with **both**:
- **`minimum_surviving`**: 1 surviving lead detachment unit at 50% HP, 25% starting credits & Alloy, `0` side favors.
- **`standard` (prepared army)**: full authored starting detachment, 100% starting credits & Alloy, optional side job completed.
- Plus `gentle` and `hard` difficulty sweeps (`9/9` victories each) and repeat-run deterministic state hash checks (`9/9` identical hashes).

| Mission | Footprint | Target (min) | `minimum_surviving` (Units / Cr / Alloy / Ticks / Battle s / Briefing s / Explored / Reachable / Hash) | `standard` Prepared Army (Units / Cr / Alloy / Ticks / Battle s / Briefing s / Explored / Reachable / Rewards / Hash) | Gentle / Hard |
| --- | --- | --- | --- | --- | --- |
| `chitin-01` · The bitter patch | `65×65` | `8–12` | `1/1` · `0` cr / `0` Al · `135` t (`6.25s` + `0.5s`) · `7` cells · `6` pri · `c0c6200d796695f0` | `6/6` · `0` cr / `0` Al · `170` t (`8.0s` + `0.5s`) · `7` cells · `6` pri · `1` rwd · `97a877b1dc35ee27` | Win / Win |
| `chitin-02` · Supper | `90×85` | `14–20` | `1/1` · `625` cr / `0` Al · `120` t (`5.5s` + `0.5s`) · `5` cells · `7` pri · `2fdf917489c66ec5` | `5/5` · `2500` cr / `0` Al · `155` t (`7.25s` + `0.5s`) · `6` cells · `7` pri · `1` rwd · `4ecaabb7373d71b5` | Win / Win |
| `chitin-03` · Milk teeth | `115×110` | `22–28` | `1/1` · `875` cr / `80` Al · `135` t (`6.25s` + `0.5s`) · `6` cells · `7` pri · `833591202376d221` | `8/8` · `3500` cr / `320` Al · `170` t (`8.0s` + `0.5s`) · `9` cells · `7` pri · `1` rwd · `d6ed577cbf849fd9` | Win / Win |
| `chitin-04` · Forty hooks | `115×105` | `21–26` | `1/1` · `800` cr / `170` Al · `155` t (`7.25s` + `0.5s`) · `6` cells · `8` pri · `fdae9b1ca59bae0e` | `8/8` · `3200` cr / `680` Al · `190` t (`9.0s` + `0.5s`) · `7` cells · `8` pri · `1` rwd · `39b523652a38c99b` | Win / Win |
| `chitin-05` · A body for the journey | `125×125` | `27–36` | `1/1` · `1300` cr / `375` Al · `120` t (`5.5s` + `0.5s`) · `5` cells · `8` pri · `79982689d8f153e3` | `14/14` · `5200` cr / `1500` Al · `155` t (`7.25s` + `0.5s`) · `10` cells · `8` pri · `1` rwd · `a537e956310a174c` | Win / Win |
| `chitin-06` · The weight of a ship | `135×115` | `22–31` | `1/1` · `1150` cr / `312` Al · `135` t (`6.25s` + `0.5s`) · `7` cells · `8` pri · `99981579c3951ab8` | `16/16` · `4600` cr / `1250` Al · `170` t (`8.0s` + `0.5s`) · `11` cells · `8` pri · `1` rwd · `a960b7977ec305cd` | Win / Win |
| `chitin-07` · A hole in the choir | `145×120` | `27–34` | `1/1` · `1500` cr / `425` Al · `135` t (`6.25s` + `0.5s`) · `5` cells · `7` pri · `a3d0b8623f27c6ec` | `16/16` · `6000` cr / `1700` Al · `170` t (`8.0s` + `0.5s`) · `7` cells · `7` pri · `1` rwd · `c97a4a30694a3725` | Win / Win |
| `chitin-08` · What the mouth is for | `175×160` | `34–44` | `1/1` · `1625` cr / `437` Al · `135` t (`6.25s` + `0.5s`) · `6` cells · `9` pri · `93e486e83c07f2b2` | `21/21` · `6500` cr / `1750` Al · `170` t (`8.0s` + `0.5s`) · `9` cells · `9` pri · `1` rwd · `ff8253881aa5a982` | Win / Win |
| `chitin-09` · The length of a breath | `160×75` | `24–32` | `1/1` · `1450` cr / `400` Al · `155` t (`7.25s` + `0.5s`) · `6` cells · `8` pri · `44b18b55b8d1b34b` | `14/14` · `5800` cr / `1600` Al · `190` t (`9.0s` + `0.5s`) · `11` cells · `8` pri · `1` rwd · `47f3e892e82b9184` | Win / Win |

All `9` mission maps and all `4` shed-leg home stages (`after_m1`, `after_m4`, `after_m7`, `after_ending`) pass `validateCampaignMapLayout` with `0` errors and `0` rehearsal diagnostic errors across both force presets.

---

## 5. Approved Adjustments Audited Against Linked Mission Prose

No unapproved prose changes or balance regressions were needed. Every recovery fallback, timing grace, and route safeguard specified in the linked mission sheets is verified active in code:

- **[01 · The bitter patch](../operations/chitin/01.md):** Non-lethal first exclusion fence spark with sympathetic double image & folded-leg portrait clue; `30s` gather grace at `C5` warm spring; survey guards halt strictly at the bright survey flags; solo surviving Stalker (`5` left at `C1`) wins cleanly.
- **[02 · Supper](../operations/chitin/02.md):** Prepaid Bio-Sac bud + `1,300` credit brood-store unlock on first Grazer unload; wardens regrow a mistakenly grazed final nursery shoot; `1` shell crack mendable on live green; third hungry family delayed until recall.
- **[03 · Milk teeth](../operations/chitin/03.md):** `100s/fan` Aurelia convoy window; `A4` stone-road fallback rescues `2` living clutches when the first fan shortcut is stripped; failed taxonomist errand (`1` Alloy mold print) never blocks victory; fourth white clutch at `E1` remains already lost in both routes with zero music under Tik's bite. *(Integration note: profile sync bridges `chitin.m3_clutches_saved` to `chitin.clutches_saved` so `#403` `resolveLastLiftCarryover` reads live clutch counts directly from `localStoryFlags`.)*
- **[04 · Forty hooks](../operations/chitin/04.md):** Any ventilation flush order succeeds; hauled east fan motor remains recoverable on foot at `E1`; ruined fan house preserves a usable lower panel; both movie-house cartridge verdict orders open distinct valid routes.
- **[05 · A body for the journey](../operations/chitin/05.md):** `6` filled feeding pockets per molt across `3` beds (`2` beds suffice if East bed is lost); drying molt membranes telegraph on salt and safely shunt caught harvesters to viable ramps; Mantis→Bile Ravager morph preserves the bent antenna tip while Crusher morphs stay hidden until Ch 8.
- **[06 · The weight of a ship](../operations/chitin/06.md):** Synchronized `comm:sfx:quarry-whistle-dual-mic` matches `ironbloom-06`; `5`-minute evacuation clock starts on first ward pickup (`90s` blue channel rise, `180s` red channel rise); `E3` clay blossom cleanly disqualifies false high ground in favor of `E5` limestone; longest walk with zero M3 paint and zero auction barrow succeeds.
- **[07 · A hole in the choir](../operations/chitin/07.md):** Off-ideal Matriarch rooting supported (`B4`); `3` local stomach deliveries per flank fill separate counters without double-charging the shared credit bank; `A1->E1` concrete north bypass supports full overland rescue; critical tactical alerts never mute inside the silent center band.
- **[08 · What the mouth is for](../operations/chitin/08.md):** All three M1 fox carryovers (`six_foot_fox_circuit`, `four_foot_fox_plus_two_stalkers`, `survey_tent_practice_whistle`) unlock the `6` reserve workers; clerk whistle recalls shell-absorbed workers; borrowed foreman winch covers resource-short outer brace collapse; center ceiling drop is blocked and Long Mother waits untimed until guards clear (`0` shots fired).
- **[09 · The length of a breath](../operations/chitin/09.md):** `8s` Viridian air-sac contraction drops the Core safely without instant loss so side-grazing recovers it; `B5` feed chute clears full Grazer hoppers; both valve-children solves (`sight_bubble` / `sound_cough_valve`) and both ceramic-pipe choices (`non_conductive_bridge` / `home_water_mains`) complete `04:19 -> 04:31` handoff; defeat triggers strictly when receivers exit with the Core via `C5` Coal lift.
- **[The place for little things](../operations/chitin/home.md):** Elder shed-leg remains strictly inanimate across all stages (outside lanterns & overhead shadow only); all `5` `CHITIN_PRIVATE_MEMORIES` remain sealed from chorus views and mission logs through the folded post-Fracture `"For you"` letter.
