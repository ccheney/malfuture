# Rustborn Nomads — Full Campaign Rehearsal & Verification Report (#408)

- **Book**: [Rustborn Nomads · House on Wheels](../rustborn.md)
- **Home yard**: [The rolling garage](../operations/rustborn/home.md) (65×45, 3 visits + post-Fracture revisit)
- **Shared finale**: [The last lift](../operations/last-lift.md) (`04:31` → `04:46` Mine Road leg · `05:02` Pentad Joint Yard · `#402` / `#403`)
- **Verifier module**: `src/game/campaign/verification/rustbornCampaign.ts`
- **Unified content barrel**: `src/game/campaign/content/rustborn/index.ts`
- **Automated suite**: `tests/campaignVerifyRustborn408.test.ts`
- **Canonical deterministic suite hash**: `2c951de1efbd74ac` (byte-identical across repeated runs)

---

## 1. Zero-History Campaign Playthroughs (Full Favors & Visits vs. Declined / No Favors)

Both playthroughs start from a fresh empty `CampaignProfileStore` (`completedMissionIds: []`, `unlockedMissionIds: ['rustborn-01']`, all three Rolling Garage visits `'locked'`, Chapter 1 standing plans with `maxYardTier: 0`, zero archive items, zero viewed broadcasts, zero paid side-job rewards, and all four sibling commands untouched).

| Metric | Full Visits & Side Favors (`full_favors_and_visits`) | Zero Side Favors / Visits Declined (`no_favors_visits_declined`) |
| --- | --- | --- |
| Playthrough status | **PASS** (`5796f606662a6f48`) | **PASS** (`49d7dce30f834bfe`) |
| Chapters completed | 9 / 9 (`rustborn-01`..`rustborn-09`) | 9 / 9 (`rustborn-01`..`rustborn-09`) |
| Rolling Garage visits | Visit 1 (4 brass teeth), Visit 2 (`garden_fence_slowdown`), Visit 3 (`renumber-family-front` · `NO END`) | Visits 1–3 all `'declined'` (`archivedFromDecline: true`, Visit 3 still enforces Coil-missing-at-departure) |
| Paid side-job & visit favors | 20 unique one-time reward IDs (9 mission side jobs + 3 visit favors + 8 garage objects/routes/letters) | **0** (`paidSideJobRewardIds: []`) |
| Archived items recorded | 20 (16 day-gated Civilian Archive items + 4 Rolling Garage letters) | **0** (`archiveItemIds: []`) |
| Standing earned plans after Ch 9 | Full Chapter 9 Rustborn plan table (`maxYardTier: 4`) | **Byte-identical** to Full Visits & Side Favors |
| Broadcasts verified | Opening Film + Broadcasts 1, 2, 3 (Scrapjack perspective, `chime:2note:rustborn`, intact horizon, `voteDelivered: true` on Public Hearing, duplicate order blocked on replay) | Opening Film + Broadcasts 1, 2, 3 (identical completion, briefing retention, and duplicate-order guard) |
| Archive spoiler boundary | Days 1–12 hide future editions & author notes; `inv-wait-for-bus` advances 1 → 3 → 5 steps; early `rustborn-02` replay hides Days 10–12 (`effectiveDay: 2`) while preserving ledger | Zero archive items required; 100% main plot complete |
| Persistence / restore round-trip | Committed envelope round-trips identically after Visit 2 and post-ending (`parseStatus: 'loaded'`, revision & sibling records preserved) | Committed envelope round-trips identically after Visit 2 and post-ending (`parseStatus: 'loaded'`, revision & sibling records preserved) |
| Finale delivery & Last Lift | `rustborn-lift-kitchen` · street **`NO END`** · **5** carried tractors → **5** school bells · soil in **`baking tray`** · clean return to main menu | `rustborn-lift-school` · street **`Route 04`** · **1** carried tractor → **0** ridge bells (school rides up) · soil in **`hubcap and return truck`** · clean return to main menu |
| Post-ending Rolling Garage | Odometer `000000`, front-door knock after 84 years, Coil-missing-at-departure, Visit 1 archive replay leaves profile unchanged | Odometer `000000`, front-door knock after 84 years, Coil-missing-at-departure, Visit 1 archive replay leaves profile unchanged |
| Sibling command isolation | `ironbloom`, `glassbone`, `chitin`, `aurelia` completely untouched | `ironbloom`, `glassbone`, `chitin`, `aurelia` completely untouched |

### Chapter-by-Chapter & Visit-by-Visit Progression & Historical Replay Limits

Across all **12** sequential checkpoint gates (after every chapter `rustborn-01`..`rustborn-09` and after every Rolling Garage visit `rustborn-visit-1`..`rustborn-visit-3`), the verifier confirms exact completion lists, unlock gates, standing earned plans (`buildChapterPlansForMission`), HUD zero-future-plan purity (blocking `sleeper`, `aegis_dome`, `skimmer`, `upg_wall_t3`), and historical replay limits (`resolvePlaySessionPlans`, `resolveMissionHistoricalPlans`, `resolveHomeVisitHistoricalPlans`):

| Gate Stage | Linked Sheet | Standing Plans Earned | Home Visit State | Historical Replay Limits Verified |
| --- | --- | --- | --- | --- |
| After Ch 1 | [01 · Cash on collection](../operations/rustborn/01.md) | Ch 2 (`maxYardTier: 1`) | `rustborn-visit-1` → `available` | M1 pinned to Ch 1 (`maxYardTier: 0`, zero HUD tabs); Visit 1 pinned to Ch 1 |
| After Visit 1 | [The rolling garage · Visit 1](../operations/rustborn/home.md) | Ch 2 (`maxYardTier: 1`) | Visit 1 resolved (`completed` / `declined`); borrowed Tow-Rig never leaks to M2 | M1 & Visit 1 both pinned to Ch 1 |
| After Ch 2 | [02 · Roadside attractions](../operations/rustborn/02.md) | Ch 3 (`maxYardTier: 2`) | Visit 1 resolved; Visits 2–3 `locked` | M1–M2 restricted to Ch 1–2; Visit 1 pinned to Ch 1 |
| After Ch 3 | [03 · Everything goes](../operations/rustborn/03.md) | Ch 4 (`maxYardTier: 2`, Scrap-Dish / Wrench-Rats) | Visit 2 still `locked` | M1–M3 restricted to Ch 1–3; Visit 1 pinned to Ch 1 |
| After Ch 4 | [04 · The free span](../operations/rustborn/04.md) | Ch 5 (`maxYardTier: 3`, Oasis Skunkworks & Doctrines) | `rustborn-visit-2` → `available` (+ Broadcast 2) | M1–M4 restricted to Ch 1–4; Visits 1–2 pinned to Ch 1, 4 |
| After Visit 2 | [The rolling garage · Visit 2](../operations/rustborn/home.md) | Ch 5 (`maxYardTier: 3`) | Visit 2 resolved (`completed` / `declined`); mid-campaign envelope round-trip verified | M1–M4 restricted to Ch 1–4; Visits 1–2 pinned to Ch 1, 4 |
| After Ch 5 | [05 · The thing under the floor](../operations/rustborn/05.md) | Ch 6 (`maxYardTier: 3`, Thunderhead / Steam Rig) | Visits 1–2 resolved; Visit 3 `locked` | M1–M5 restricted to Ch 1–5; Visits 1–2 pinned to Ch 1, 4 |
| After Ch 6 | [06 · A house call](../operations/rustborn/06.md) | Ch 7 (`maxYardTier: 3`, Airfield, Dropship, Directives) | Visit 3 still `locked` (+ Broadcast 3) | M1–M6 restricted to Ch 1–6; Visits 1–2 pinned to Ch 1, 4 |
| After Ch 7 | [07 · No fixed address](../operations/rustborn/07.md) | Ch 8 (`maxYardTier: 4`, Bulwark / Scrap-Rail) | `rustborn-visit-3` → `available` | M1–M7 restricted to Ch 1–7; Visits 1–3 pinned to Ch 1, 4, 7 |
| After Visit 3 | [The rolling garage · Visit 3](../operations/rustborn/home.md) | Ch 8 (`maxYardTier: 4`) | Visit 3 resolved (`completed` / `declined`); Coil strictly missing at departure | M1–M7 restricted to Ch 1–7; Visits 1–3 pinned to Ch 1, 4, 7 |
| After Ch 8 | [08 · School's out](../operations/rustborn/08.md) | Ch 9 (Tier 4 + CoreRelaySystem rules) | All 3 visits resolved | M1–M8 restricted to Ch 1–8; Visits 1–3 pinned to Ch 1, 4, 7 |
| After Ch 9 | [09 · On the front seat](../operations/rustborn/09.md) | Ch 9 (`endingUnlocked: true`) | All 3 visits preserved; ready for Fracture & Last Lift | M1–M8 restricted to Ch 1–8; M9 at Ch 9; Visits 1–3 pinned to Ch 1, 4, 7 |

---

## 2. Rustborn Continuity Thread Audit & Knowledge-Gate Spoiler Checks

Canonical continuity audit hash: `7294b6b925e86310` (**6 / 6** continuity threads passing BOTH winning/discovered and missed-discovery variants + **8 / 8** `#332` `knowledgeGate.ts` spoiler-boundary checks passing).

| Thread | Winning / Discovered Variant | Missed-Discovery / No-Favors Variant | Status |
| --- | --- | --- | --- |
| **1. The receipt** | M1 `relish-to-diner-east-bridge` preserves greasy bell rubbing (`m1_bell_rubbing_preserved: true`) → M3 `honest-scale-intact-office` spares Bast's weigh office, proves scale fraud, and excludes mold → M4 `save-one-coin-for-registry` recovers deed printer tail early (`m4_one_coin_discovered_early: true`) → Last Lift after-action photo logs original **31 kg** punched metal disk. | M1 `solo-rig-west-ford` still preserves greasy bell rubbing → M3 `office-lost-in-river-bank-tonnage` loses office to acid river yet covers 12t from bank wrecks while excluding mold → M4 `no-dog-learn-coin-later` defers deed tail (`m4_one_coin_discovered_early: false`) → M7 brass receipt & **31 kg** Last Lift disk still resolve cleanly. | **PASS** |
| **2. Sale coin** | M1 Bad change relish traded at diner (`m1_relish_outcome: 'diner_tip'`) → M4 saucer trade carries one coin into Registry (`m4_one_coin_carried: true`, `m4_spent_coin_at_fish_booth: false`) → Visit 3 bookkeeper coin proves printed street (`bookkeeperCoinProvedStreet: true`, `childrenGotSweets: true`). | M4 `spend-coin-emergency-brake-paused-print` spends the coin at the fish booth (`m4_spent_coin_at_fish_booth: true`, `m4_one_coin_carried: false`) AND `no-dog-learn-coin-later` skips the dog errand entirely; both resolve cleanly at M7 & declined Visit 3 (`bookkeeperCoinProvedStreet: false`). | **PASS** |
| **3. Garden** | Visit 2 `garden_fence_slowdown` flips curtain so Sunday slows voluntarily for stationary building rate (skipping M5 claims tent) → M5 `scrap-fortress-portrait-scatter-detour` reveals Kite's missing garden (`m5_missing_garden_revealed: true`) → Kitchen Last Lift spreads Kite topsoil in a **`baking tray`**. | Visit 2 `blurred_spin_salon` schedules Spin Salon critic without stationary rate, while declined Visit 2 emits `voice:coil:optional-missed-visit-bark` → M5 `left-all-movable-shops-behind` (solo Land-Train) still reveals Kite's missing garden → School Last Lift plants Kite topsoil in **`hubcap and return truck`**. | **PASS** |
| **4. Street name** | M7 salvaged storefront type mints **`NO END`** (`mint-no-end-replace-dislodged`) or **`END INN`** (`mint-end-inn-dual-ns`); `resolvePrintedStreetAddressName` returns `isCustomMintedName: true` (`source: 'rustborn_07_salvaged_type'`) and carries **`NO END`** cleanly through Visit 3 and `resolveLastLiftCarryover`. | M7 `accept-default-route-04` skips storefront type letters; `resolvePrintedStreetAddressName` resolves **`Route 04`** (`isCustomMintedName: false`, `source: 'default_route_04'`) and carries **`Route 04`** cleanly through declined Visit 3 and Last Lift Kite topsoil. | **PASS** |
| **5. Axle** | M1 emits active gearbox knocks (`m1_gearbox_knocks_active: true`) → Visit 1 wrong axle on lift (3 old welds) quotes **420 Cr** → Visit 2 quote drops to **295 Cr** → Coil remains present before Visit 3 departure (`coilPresentInGarage: true`) → Completed Visit 3 enforces `coilMissingAtDeparture: true` & rolled empty sheet → M8 reveals **`A. COIL. ONLY ONE MADE`** locker axle → post-ending lift holds `sheetState: 'rolled_tight_empty'`. | Declined Visit 3 still strictly enforces `coilMissingAtDeparture: true`, `coilPresentInGarage: false`, `garageWallFoldedBack: true`, and `axleSheetRolledEmpty: true`; M8 minimal 1-tractor climb (`one-surviving-tractor-climb`) still reveals **`A. COIL. ONLY ONE MADE`** (`m8_coil_axle_revealed: true`). | **PASS** |
| **6. Surviving tractor count** | M8 mechanic recovery (**5** tractors → **114 s** Day 12 window) and full-9 ceiling (**9** tractors → **138 s** Day 12 window) match `#327` `TRACTOR_COUNT_RULES` and carry verbatim through M9 `CoreRelay` into Last Lift (**5** and **9** school bells when kitchen rides up). | M8 minimal survival (**1** tractor → **90 s** Day 12 window) matches `#327` `TRACTOR_COUNT_RULES` and carries verbatim through M9 `CoreRelay` (`crossingWindowSec: 90`, `bellCount: 1`) into Last Lift (**1** school bell — never silently defaulting to 5). | **PASS** |

### `#332` `knowledgeGate.ts` Spoiler-Boundary Verification
- **Hidden before sight**: Unseen M8 `A. COIL. ONLY ONE MADE` locker clue, unseen M9 attendance-register classmate collector, and unseen locker audio cue remain completely excluded from HUD, audio, captions, inspector, and WebMCP before allied sight.
- **Radar vs. reading separation**: Active Scrap-Dish Ping over M4 upper trailer (`B1`) yields `discoveryMode: 'shape_contact'` ONLY with `noteText: null` — never leaking `"ORIGINAL PURCHASE PRICE: ONE COIN"`.
- **Frozen remembered memory**: M3 Acid Bridgehead Weigh Office collapsing while unseen remains frozen at `status: 'intact'` in `rememberedScene` rather than leaking remote destruction.
- **Live witness promotion & silent-caption parity**: Moving qualifying `scout`/`towrig` units into live sight promotes both clues to `witnessed_discovery` with verbatim `noteText`, delivers identical IDs/text across audio and silent captions, and produces zero mutation on the input world hash.

---

## 3. Saved Failure, Earlier Replay, Current Resume & Joint Command Handoff Comparison

The recovery fixture uses save format 2. Its canonical recovery and handoff hash is `ff195abab6b35ed4`.

### 3.1 Mid-Campaign Failure (`rustborn-07`) → Earlier Replay (`rustborn-03`) → Resume
1. Played Chapters 1–6 + Visits 1–2 cleanly on a real `CampaignProfileStore` with side-job rewards recorded.
2. Started `rustborn-07`, completed objective 1 (`claim-middle-island`), captured checksummed `CampaignCheckpointBundle` (`rustborn-07:cp:island-landfall`) into `CampaignCheckpointBundleStore`, verified serialized bundle integrity via `verifyCampaignCheckpointBundle`, and triggered defeat (`outcome: 'defeat'`).
3. Serialized the profile envelope and reloaded via `parseAndMigrateCampaignProfiles(..., { markInterruptedRuns: true })`, confirming `status: 'interrupted_run'` and `activeRun.interrupted === true`.
4. Replayed earlier completed `rustborn-03` ("Everything goes"):
   - `resolvePlaySessionPlans` strictly enforced historical Chapter 3 limits (`chapterIndex: 3`, `maxYardTier: 2`, `restrictedComparedToStanding: true`), excluding Chapter 7 plans (`dropship`, `mcv`, `artillery`) that remained present on `standingEarnedPlans`.
   - Rehearsing `rustborn-03` wrote zero persistent state (`profileIsolation.persistentWrites === 0`).
   - Committing the replay via `recordMissionVictory` blocked duplicate payout of `'rustborn-03:reward:honest-scale-certification'`, emitted an empty plan delta, and left M1–M6 completions, Visits 1–2 choices, standing Chapter 7 plans, and all committed `localStoryFlags` byte-identical (even when conflicting M3/M5 flags were passed by the replay).
5. Resumed `rustborn-07` via `resolveRestartOptions` → `lastViableCheckpoint` → `restoreCampaignCheckpointBundle(..., { isRetry: true })`:
   - Attempt counter incremented cleanly (`attemptNumber: 2`), objective 1 remained completed, completing objective 2 reached `outcome: 'victory'`, and committing `rustborn-07` unlocked `rustborn-08` and `rustborn-visit-3` (`available`), upgraded standing plans to Chapter 8, and cleared `activeRun`.

### 3.2 Direct Comparison: Rustborn 09 (`04:31` → `04:46`) vs. Joint Command Fixture (`#402` / `#403`)

| Contract Surface | Rustborn 09 (`rehearseRustborn09CoreRelay`) | Joint Command Fixture (`#402` `FractureStageController` & `#403` `LastLiftDeliveryController`) | Parity |
| --- | --- | --- | --- |
| Leg 2 → Leg 3 (`04:31`) handoff | Chitin `Mantis Stalker` (`04:19`) → Rustborn `Dune-Ripper Technical` (`04:31`) at Mine gate | `CAMPAIGN_ENDING.relayLegs[1..2]` (`chitin` `04:19` → `rustborn-09` `04:31`, `scout` / `Dune-Ripper Technical`, `played_escort`) | **EXACT** |
| Leg 3 → Leg 4 (`04:46`) handoff | Rustborn `Dune-Ripper Technical` → Aurelia `Valkyrie Skimmer` (`04:46`) at Tide plate (`A1`) | `CAMPAIGN_ENDING.relayLegs[3]` (`04:46`, `aurelia-09`, `skimmer` / `Valkyrie Skimmer`) | **EXACT** |
| Leg 6 (`05:02`) arrival & Yard | Shared handoff reaches 55×50 Pentad Joint Yard cleanly on Rustborn's own run | `CAMPAIGN_ENDING.relayLegs[5]` (`05:02`, `joint`, `droid` / `K-9 Striker`), `C3` white line → `C2` socket, `activeCommandRoadName: 'The school road'` (`B1`), `activeEnemies: 0` | **EXACT** |
| Other 4 legs (`04:10`..`04:55`) | Heard on circuit only (zero remote FoW) | `buildWitnessedDispatchesForCommand('rustborn')`: Glassbone `04:10`, Chitin `04:19`, Aurelia `04:46`, Ironbloom `04:55` (`grantsRemoteSight: false`, `chimeNoteCount: 2`) | **EXACT** |
| Core singleton & `#349` rules | `ORIGINAL_CORE_ID`, `coreCount: 1`, `0.65×` speed, global beacon, stealth/dropship/airlift/towrig bypasses rejected, socket bonuses disabled, wet-edge drop & E2 collector intercept + exit-defeat verified | Same `CoreRelaySystem` invariants + `ORIGINAL_CORE_ID` carried by joint K-9 Striker `[501]` | **EXACT** |
| Gate call & Day-one framing | Scrapjack / Aunt Coil | `acceptGateCall` transfers selection cleanly to joint Striker `[501]` (`selectionPreserved: false`), `callsign: 'SCRAPJACK'`, `dayOneWitnessId: 'aunt-coil'`, telephone framing `"In the kitchen, Coil turns down a radio that has not been playing anything for ten minutes."` | **EXACT** |
| White line, Fracture & Last Lift | Independent campaign completion (no other faction wins needed) | Holds indefinitely at `C3` white line (`autoDockAllowed: false`, `hasCountdownTimer: false`) → explicit dock fires all 6 Fracture stages + `chime:3note:fracture` → cross-road & passenger-shield attempts rejected → Last Lift carries `NO END` + `9` bells, plays all 3 epilogue stages (`closingBeatKind: 'knock'`), returns cleanly to main menu | **EXACT** |

---

## 4. Route Evidence & Timing Observations: Smallest Surviving Force vs. Prepared Army

Canonical force-envelope hash: `ad4d0ce9f92609ab`.
Deterministic rehearsal totals across all 9 authored 25-cell Rustborn maps: **`84.30 s`** (`minimum_surviving`, 1 starting unit at 25% resources) vs. **`49.90 s`** (`standard`, full chapter detachment at 100% resources), with **0** diagnostic errors, intact chapter rosters on all 18 runs, and `verifyAllDeclinedCommandRoute('rustborn').winnable === true`.

| Ch | Mission & Linked Prose | Footprint & Prose Window | `minimum_surviving` (1 unit · 25% econ · rehearsal time · hash) | `standard` Prepared Army (detachment · 100% econ · rehearsal time · hash) | Route Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | [01 · Cash on collection](../operations/rustborn/01.md) | 70×60 · 8–12 min | 1→1 unit · 0 Cr / 0 Al · `8.00 s` · `e17ade3ee9306010` | 3→3 units · 0 Cr / 0 Al · `4.80 s` · `4a56c6dc24fe5756` | **Min** (`solo-rig-west-ford`): Solo borrowed Tow-Rig finishes via West ford after Technical wrecks; bell carbon rubbing intact. **Std** (`relish-to-diner-east-bridge`): Full Technical + Tow-Rig solves Bad change coin maze for diner bridge tip and clears East bridge. |
| 2 | [02 · Roadside attractions](../operations/rustborn/02.md) | 85×85 · 14–20 min | 1→1 unit · 625 Cr / 0 Al · `11.40 s` · `1d941f49367c5bb4` | 2→2 units · 2500 Cr / 0 Al · `6.60 s` · `1f74b9f455694f86` | **Min** (`bathhouse-cold-bypass-keep-print`): Cold bypass without garage ticket roll; clears all 3 paying trucks and recovers true town sign. **Std** (`garage-ticket-residents-lane`): Visit 1 souvenir ticket roll opens residents lane; lookout postcard warns mayor + snack truck repair. |
| 3 | [03 · Everything goes](../operations/rustborn/03.md) | 115×100 · 20–26 min | 1→1 unit · 950 Cr / 105 Al · `9.70 s` · `7321bd10edd72d5d` | 4→4 units · 3800 Cr / 420 Al · `5.70 s` · `29b3c12211cea56c` | **Min** (`office-lost-in-river-bank-tonnage`): Weigh office falls into acid river; derelict bank machinery + river shelf cover 12t excluding mold. **Std** (`honest-scale-intact-office`): Underside piano chord proves scale fraud, spares Bast weigh office, and lends magnet turn to Ironbloom. |
| 4 | [04 · The free span](../operations/rustborn/04.md) | 145×105 · 22–30 min | 1→1 unit · 900 Cr / 205 Al · `9.70 s` · `2e9ddc5f013b19a6` | 4→4 units · 3600 Cr / 820 Al · `5.70 s` · `04b3159875302ada` | **Min** (`no-dog-learn-coin-later`): Manual Tow-Rig drum wedges without dog errand; defers one-coin road price discovery to Mission 7. **Std** (`save-one-coin-for-registry`): Scrap-Dish Ping + Wrench-Rats hold drums; saucer trade recovers one-coin deed tail for Mission 7. |
| 5 | [05 · The thing under the floor](../operations/rustborn/05.md) | 180×100 · 28–35 min | 1→1 unit · 1350 Cr / 387 Al · `9.70 s` · `93c8849bda5fda1a` | 4→4 units · 5400 Cr / 1550 Al · `5.70 s` · `b0287393835ad59d` | **Min** (`left-all-movable-shops-behind`): Abandons all movable shops; solo Land-Train packs twice and rebuilds Oasis Skunkworks from E3 crate. **Std** (`scrap-fortress-portrait-scatter-detour`): Scrap Fortress + Visit 2 stationary portrait skips claims tent; seven-bus scatter tracks misdirect bidders. |
| 6 | [06 · A house call](../operations/rustborn/06.md) | 160×150 · 27–36 min | 1→1 unit · 1325 Cr / 362 Al · `8.00 s` · `21d32649265e9ad8` | 4→4 units · 5300 Cr / 1450 Al · `4.80 s` · `91cea6073e710222` | **Min** (`west-then-high-keep-pancake`): Sun → West → High order; caps dirty Whistling vent with Borehole Steam Rig and keeps pancake. **Std** (`high-then-west-gasket-vent-retest`): Sun → High → West with Thunderhead switchback overwatch and surveyor pancake gasket capping D1 vent. |
| 7 | [07 · No fixed address](../operations/rustborn/07.md) | 160×160 · 30–38 min | 1→1 unit · 1475 Cr / 400 Al · `11.40 s` · `096ba1042204c9ba` | 4→4 units · 5900 Cr / 1600 Al · `6.60 s` · `bd5930b2ba1b4e8c` | **Min** (`accept-default-route-04`): Skips storefront type letters; holds all 5 estuary plates with island Yard for default Route 04. **Std** (`mint-no-end-replace-dislodged`): Unfolds island Yard, salvages storefront type for NO END, replaces dislodged Salt custodian cleanly. |
| 8 | [08 · School's out](../operations/rustborn/08.md) | 175×145 · 28–36 min | 1→1 unit · 1700 Cr / 462 Al · `8.00 s` · `7a29d9e5a276d183` | 4→4 units · 6800 Cr / 1850 Al · `4.80 s` · `5c3c5bc16c2a099f` | **Min** (`one-surviving-tractor-climb`): Deflects school off Payroll and climbs to Mine door with 1 surviving tractor (90s / 1 bell) + Coil axle. **Std** (`all-nine-tractors-full-bell`): Matches absent-class roll call to wake retired mechanics and delivers 9 working tractors (138s / 9 bells). |
| 9 | [09 · On the front seat](../operations/rustborn/09.md) | 165×120 · 23–33 min | 1→1 unit · 1325 Cr / 387 Al · `8.40 s` · `ccf7cde541c50c8b` | 4→4 units · 5300 Cr / 1550 Al · `5.20 s` · `53b72712fcd2fc9f` | **Min** (`min-window-1-tractor-emergency-brake-booth`): Minimum 90s 1-tractor window, 30s red-board brake, wet-edge drop rescue, E2 intercept recovery, Wrench-Rat booth. **Std** (`pigeon-bus-lighthouse-winch`): 138s 9-tractor window, homing pigeon Bus lights harbor lighthouse winch, clean 04:31 → 04:46 Tide plate relay. |

### Rolling Garage Home Visit Timing & Rehearsal Observations ([The rolling garage](../operations/rustborn/home.md))

| Visit | Title | Prose Window | Rehearsal Battle Time | Declined Clean | Carry-Forward Verified |
| --- | --- | --- | --- | --- | --- |
| `rustborn-visit-1` | The mile of teeth | 3–5 min | `1.85 s` | Yes | 3 or 4 brass teeth carry souvenir ticket roll to M2; 4 teeth add 111-key postman bag & mirror house tag; borrowed Tow-Rig never leaks into M2. |
| `rustborn-visit-2` | Legal tender | 4–6 min | `1.10 s` | Yes | Flipped garden-fence curtain slows Sunday voluntarily for stationary rate (skipping M5 claims tent); blurred shot schedules Spin Salon critic; decline emits Coil's optional bark. |
| `rustborn-visit-3` | The first delivery | 3–5 min | `1.10 s` | Yes | Zero late penalty; bookkeeper coin proves printed street name (`NO END` / `END INN` / `Route 04`); Coil is strictly missing & axle sheet rolled empty on both completed and declined departure. |

---

## 5. Verification Findings & Approved Adjustments

- **Approved mission-prose adjustments required**: **None (0)** — every linked prose sheet ([01.md](../operations/rustborn/01.md)–[09.md](../operations/rustborn/09.md) and [home.md](../operations/rustborn/home.md)) passed all end-to-end progression, continuity, failure/replay recovery, and minimum-surviving vs. prepared-army checks within its documented time windows and recovery contracts.
- **Targeted Rustborn carry-forward defect fixed (`src/game/campaign/content/rustborn/m06to09.ts`)**: During end-to-end profile verification into `#403` `LastLiftDeliveryController`, `RUSTBORN_MISSION_08` and `rehearseRustborn08SchoolPull` emitted only `'rustborn.m8_surviving_tractors'`, whereas `resolveLastLiftCarryover` reads `'rustborn.surviving_tractors'` (silently falling back to `5` bells when absent). Emitting `'rustborn.surviving_tractors'` alongside `'rustborn.m8_surviving_tractors'` across M8 branches, carryover, and school-pull rehearsal fixed exact `1`, `5`, and `9` tractor/bell parity through M9 into Last Lift without modifying any shared modules or mission prose.
