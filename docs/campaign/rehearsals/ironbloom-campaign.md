# Ironbloom Syndicate — Full Campaign Rehearsal & Verification Report (#404)

- **Book**: [Ironbloom Syndicate · The Names Inside](../ironbloom.md)
- **Home yard**: [The time office](../operations/ironbloom/home.md) (48×44, 3 visits + post-Fracture revisit)
- **Shared finale**: [The last lift](../operations/last-lift.md) (`05:02` Pentad Joint Yard · `#402`)
- **Verifier module**: `src/game/campaign/verification/ironbloomCampaign.ts`
- **Unified content barrel**: `src/game/campaign/content/ironbloom/index.ts`
- **Automated suite**: `tests/campaignVerifyIronbloom404.test.ts`
- **Canonical deterministic suite hash**: `31272f373736f5be` (byte-identical across repeated runs)

---

## 1. Zero-History Campaign Playthroughs (All Favors vs. No Side Favors)

Both playthroughs start from a fresh empty `CampaignProfileStore` (`completedMissionIds: []`, `unlockedMissionIds: ['ironbloom-01']`, all three Time Office visits `'locked'`, Chapter 1 standing plans with `maxYardTier: 0`, zero archive items, zero viewed broadcasts, and all four sibling commands untouched).

| Metric | All Visits & Favors (`all_visits_and_favors`) | Zero Side Favors / Visits Declined (`no_side_favors_visits_declined`) |
| --- | --- | --- |
| Playthrough status | **PASS** (`9b24c05e676cf96b`) | **PASS** (`d0a830579334a3a2`) |
| Chapters completed | 9 / 9 (`ironbloom-01`..`ironbloom-09`) | 9 / 9 (`ironbloom-01`..`ironbloom-09`) |
| Time Office visits | Visit 1 (`return-to-clerk`), Visit 2 (`recruit-ibis-orange-stair`), Visit 3 (`complete-3-station-loop-and-invite`) | Visit 1–3 all `'declined'` (`archivedFromDecline: true`) |
| Paid side-job favors | 9 / 9 unique one-time favors | **0** (`paidSideJobRewardIds: []`) |
| Civilian archive items | 8 day-gated items (`press-day-01`..`12`, `exchange-brass-child`, `seven-rooms-02-sella`, `seven-rooms-07-claim`) | **0** (`archiveItemIds: []`) |
| Standing earned plans after Ch 9 | Full Chapter 9 Ironbloom plan table | **Byte-identical** to All Visits & Favors |
| Broadcasts verified | Opening Film + Broadcasts 1, 2, 3 (`voteDelivered: true` on Public Hearing; intact Vesper horizon on all 4) | Opening Film + Broadcasts 1, 2, 3 (identical completion & briefing retention) |
| Archive spoiler boundary | Days 1, 2, 5, 11, 12 hide future editions & author notes; Ch 2 replay hides Day 11–12 items while keeping ledger intact; `inv-old-cranes-hand` advances 0 → 4 → 5 → 8 steps | Zero archive items required; 100% main plot complete |
| Post-ending Time Office | 2 legs standing, view scratch visible, brass plate reads **`Apricot Street`** | Same + post-ending archive replay of declined `ironbloom-visit-1` leaves campaign record 100% unchanged |
| Sibling command isolation | `glassbone`, `chitin`, `aurelia`, `rustborn` completely untouched | `glassbone`, `chitin`, `aurelia`, `rustborn` completely untouched |

### Chapter-by-Chapter Progression & Historical Replay Limits

After every chapter `1..9`, the verifier audits exact `CampaignCommandProfileRecord` state, standing earned plans (`buildChapterPlansForMission`), home-visit unlock progression (`visit-1` after M1, `visit-2` after M4, `visit-3` after M7), HUD zero-future-plan purity, and historical replay limits (`resolvePlaySessionPlans`, `resolveMissionHistoricalPlans`, `resolveHomeVisitHistoricalPlans`) across all previously completed missions and unlocked visits:

| After Ch | Mission | Standing Plans Earned | Home Visit State Transition | Replay Limits Audited |
| --- | --- | --- | --- | --- |
| 1 | [01 · Six minutes past](../operations/ironbloom/01.md) | Ch 2 (`maxYardTier: 1`) | `ironbloom-visit-1` → `available` | M1 restricted to Ch 1 (`maxYardTier: 0`, zero production); Visit 1 pinned to Ch 1 |
| 2 | [02 · Keeping heat](../operations/ironbloom/02.md) | Ch 3 (`maxYardTier: 2`) | Visit 1 resolved (`completed` / `declined`) | M1–M2 restricted to Ch 1–2; Visit 1 pinned to Ch 1 |
| 3 | [03 · Time and a half](../operations/ironbloom/03.md) | Ch 4 (`maxYardTier: 2`, Radar/Spider/Tread-Mule) | Visit 2 still `locked` | M1–M3 restricted to Ch 1–3; Visit 1 pinned to Ch 1 |
| 4 | [04 · Picket](../operations/ironbloom/04.md) | Ch 5 (`maxYardTier: 3`, Tech Lab & Doctrines) | `ironbloom-visit-2` → `available` (+ Broadcast 2) | M1–M4 restricted to Ch 1–4; Visits 1–2 pinned to Ch 1, 4 |
| 5 | [05 · The rolling mill](../operations/ironbloom/05.md) | Ch 6 (`maxYardTier: 3`, Rail-Howitzer & Crane-Hauler) | Visit 2 resolved (`completed` / `declined`) | M1–M5 restricted to Ch 1–5; Visits 1–2 pinned to Ch 1, 4 |
| 6 | [06 · The weight of a ship](../operations/ironbloom/06.md) | Ch 7 (`maxYardTier: 3`, Airfield, Dropship, Directives) | Visit 3 still `locked` (+ Broadcast 3) | M1–M6 restricted to Ch 1–6; Visits 1–2 pinned to Ch 1, 4 |
| 7 | [07 · A show of hands](../operations/ironbloom/07.md) | Ch 8 (`maxYardTier: 4`, Ironclad Juggernaut) | `ironbloom-visit-3` → `available` | M1–M7 restricted to Ch 1–7; Visits 1–3 pinned to Ch 1, 4, 7 |
| 8 | [08 · Walk the line](../operations/ironbloom/08.md) | Ch 9 (Tier 4 + Singularity Core relay rules) | Visit 3 resolved (`completed` / `declined`) | M1–M8 restricted to Ch 1–8; Visits 1–3 pinned to Ch 1, 4, 7 |
| 9 | [09 · A gate's work](../operations/ironbloom/09.md) | Ch 9 (`endingUnlocked: true`) | All 3 visits preserved; ready for Last Lift | M1–M8 restricted to Ch 1–8; M9 at Ch 9; Visits 1–3 pinned to Ch 1, 4, 7 |

---

## 2. Continuity Thread Verification Matrix (Winning & Missed-Discovery Variants)

Canonical continuity hash: `62092b95a2b2681c` (5 / 5 threads passing BOTH winning/discovered and missed-discovery variants).

| Thread | Winning / Discovered Variant | Missed-Discovery Variant | Status |
| --- | --- | --- | --- |
| **1. Dues records** | M03 weigh office braced inside 90s (`clearOfficeApronSec: 30`) → `ledgerSource: 'bast_ledger'`, `dues83YearsShown: true`, unlocks Picket `E4` service elevator shortcut (`serviceElevatorShortcutOpen: true`); Visit 2 proxy stroke + Ibis orange-stair arrow carry into M05. | M03 weigh office lost (`officeElapsedSec: 95`) → Bast still evacuates safely, Tack recovers debris pay slip (`ledgerSource: 'tack_pay_slip'`) still showing **83 years of dues**, M04 uses public `E2` ramp (`serviceElevatorShortcutOpen: false`), M05 booth form read cold without proxy/Ibis. | **PASS** |
| **2. The piano** | M03 first-try pedal catch (solo + Rustborn-03 far shift audible) grants Nomad magnet loan (`pianoOutcome: 'saved'`, `alloyPurseDropped: false`); second-try save drops Alloy purse while still saving piano; M04 Bond tannoy calls for the **`red_pedal_piano`**. | M03 piano dropped in acid (`pianoOutcome: 'in_acid'`, no magnet loan) or skipped (`pianoOutcome: 'untouched'`); M04 Bond tannoy plays **`fishing_accident_denied`** and clears cleanly. | **PASS** |
| **3. Venn** | M01 shift order → M07 recall removes Venn with West Gate master key → M08 Spider flanks coolant walk to capture cab intact (off auto-target, splash warning, `voice:venn:ib08-open-speaker` → `voice:venn:ib08-cab-thin`, `gateScaleMethod: 'venn_manual_phrase'`, `lastLiftWeightReader: 'venn_whisper'`) → M09 `with_venn` admits workers by name. | M08 cab destroyed (`vennCabFollowupCueId: null`, `biscuitTinRecoveredCarryover: true`, `gateScaleMethod: 'biscuit_tin_horse_photo'`, `lastLiftWeightReader: 'green_driving_instructor'`) → M09 resolves scale via **`without_venn_biscuit_tin`** (horse photo) OR **`mobile_kitchen_trick`** (six awning workers tend hinge plinths). | **PASS** |
| **4. The gate** | M01 Gate 47 ten-ton scale + Tack greeting (`"Hello, Forty-Seven"`) → Visit 3 recorded band loop plays at M08 great factory doors (`ironbloom-08:great-doors-recorded-phrase`, `comm:score:ironbloom-band-loop`) → M09 pedal cancel verified, released left hinge reset, flat-reverse drop buries all 4 mounted hinge turrets (`4 → 0`), unmarked `Apricot Street` plate preserved → Post-epilogue Time Office shows **`Apricot Street`**. | Visit 3 declined/unrehearsed → M08 doors open to thirty hands knocking on bare steel (`ironbloom-08:great-doors-steel-knocking`, `sfx:impact_metal`) → M09 gate leaf still drops flat cleanly with unmarked `Apricot Street` plate; Time Office before epilogue keeps empty metal rectangle (`brassPlateText: null`). | **PASS** |
| **5. Names on the first hull** | M02 with full local discoveries & bath errand casts spare ring and reveals all **12 missing scaffolding-crew names** (`IRONBLOOM_02_TWELVE_MISSING_NAMES`) → M06 Tack volunteers to ride the bearing for 40 lifts → M09 roll call (`with_venn`) + `ironbloom-lift-dies` → epilogue stamps **`Apricot Street`** on the blank metal strip. | M02 with zero bath errand & zero local discoveries still casts spare ring and still reveals all **12 missing names** → M09 fallback (`mobile_kitchen_trick`) + `ironbloom-lift-shop` → epilogue still stamps **`Apricot Street`** on the blank metal strip at 06:06. | **PASS** |

---

## 3. Saved Failure, Earlier Replay, Current Resume & `#402` Joint Handoff Comparison

Canonical failure-replay & handoff hash: `9edcea50e0e8d506`.

### 3.1 Mid-Campaign Failure → Earlier Replay → Resume Isolation
1. Played Chapters 1–5 + Visits 1–2 cleanly on a real `CampaignProfileStore`.
2. Started `ironbloom-06`, completed primary objective `ironbloom-06:clear-loaders`, captured a checksummed `CampaignCheckpointBundle` (`ironbloom-06:cp:spillway-falling-water`) into `CampaignCheckpointBundleStore`, and triggered an authored defeat (`outcome: 'defeat'`) followed by `markActiveRunsInterrupted`.
3. Replayed earlier completed `ironbloom-02`:
   - `resolvePlaySessionPlans` strictly enforced historical Chapter 2 limits (`chapterIndex: 2`, `maxYardTier: 1`, `restrictedComparedToStanding: true`).
   - `runIronbloom02Scenario` rejected Chapter 3+ plans (`ch3PlansRejected: true`).
   - Committing the replay via `recordMissionVictory` blocked duplicate payout of `'bath-water-bonus'`, emitted an empty plan delta, and preserved M3–M5 completions, Visits 1–2 choices, standing Chapter 6 earned plans, and all committed `localStoryFlags` verbatim (even when the replay passed conflicting story flags!).
4. Resumed `ironbloom-06` via `resolveRestartOptions` → `last_viable_checkpoint` → `restoreCampaignCheckpointBundle(..., { isRetry: true })`:
   - Attempt counter incremented cleanly (`attemptNumber: 2`), `ironbloom-06:clear-loaders` remained completed, completing `ironbloom-06:guard-cutters` achieved `outcome: 'victory'`, and committing `ironbloom-06` unlocked `ironbloom-07` and Chapter 7 standing plans while clearing `activeRun`.

### 3.2 Direct Comparison: Ironbloom 09 (`05:02`) vs. Joint Command Fixture (`#402`)

| Contract Surface | Ironbloom 09 (`simulateIronbloom09GatesWork`) | Joint Command Fixture (`#402` `FractureStageController`) | Parity |
| --- | --- | --- | --- |
| Leg 5 (`04:55`) custody | Aurelia Skimmer → Ironbloom `K-9 Striker` at Pier plate `E5` | `CAMPAIGN_ENDING.relayLegs[4]` (`04:55`, `ironbloom-09`, `droid` / `K-9 Striker`, `played_escort`) | **EXACT** |
| Leg 6 (`05:02`) custody | Marked `K-9 Striker` halts on white paint (`C1`) with `jointControlGrantedAt0502: true` | `CAMPAIGN_ENDING.relayLegs[5]` (`05:02`, `joint`, `droid` / `K-9 Striker`) on 55×50 Joint Yard (`C3` white line → `C2` socket) | **EXACT** |
| Other 4 legs (`04:10`..`04:46`) | Dispatched strictly over circuit (no remote FoW) | `buildWitnessedDispatchesForCommand('ironbloom')`: Glassbone `04:10`, Chitin `04:19`, Rustborn `04:31`, Aurelia `04:46` (`grantsRemoteSight: false`, `chimeNoteCount: 2`) | **EXACT** |
| Selection on `acceptGateCall` | Active Ironbloom control group retained | `selectionPreserved: true` (`[501, 502]` preserved for `'ironbloom'`; contrasted against `'glassbone'` re-selecting `[501]`) | **EXACT** |
| Day-one callsign & witness | Forge-Marshal / Tack | `dayOneGreeting.callsign: 'FORGE-MARSHAL'`, `dayOneGreeting.dayOneWitnessId: 'tack'`, road `'The foundry road'` | **EXACT** |
| Core singleton & rules | `coreCountSingleton: 1`, `0.65×` speed, all transport/airlift/harvester/MCV bypasses rejected, socket bonuses disabled | Same `CoreRelaySystem` guard + `ORIGINAL_CORE_ID` | **EXACT** |
| White line & explicit dock | `stoppedAtWhiteLineWithoutAutoDock: true` across non-docking interactions | Holds indefinitely (`awaitingExplicitOrder: true`, `docked: false`, `autoDockAllowed: false`, `hasCountdownTimer: false`) until `issueExplicitDockOrder({ explicitReturnOrder: true })` runs all 6 Fracture stages → `horizonState: 'fractured'` + `chime:3note:fracture` | **EXACT** |

---

## 4. Route Evidence & Timing Observations: Smallest Surviving Force vs. Prepared Army

Canonical force-matrix hash: `05ad9d01f71373b8`.
Deterministic rehearsal totals across all 9 authored 25-cell maps: **`85.00 s`** (`minimum_surviving`, 1 starting unit at 50% HP & 25% resources) vs. **`55.00 s`** (`standard`, full chapter detachment at 100% resources), with **0** diagnostic errors and intact chapter rosters on all 18 runs.

| Ch | Mission & Linked Prose | Footprint & Prose Window | `minimum_surviving` (1 unit · 25% econ · rehearsal time · hash) | `standard` Prepared Army (detachment · 100% econ · rehearsal time · hash) | Route Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | [01 · Six minutes past](../operations/ironbloom/01.md) | 60×55 · 9–13 min | 1→1 unit · 0 Cr / 0 Al · `10.75 s` · `209e2e7ed35d2004` | 4→4 units · 0 Cr / 0 Al · `7.00 s` · `7f45476e773b66f3` | **Min**: Single surviving K-9 Striker, Brother-first reverse discovery + jack rescue, zero retrace. **Std**: Full 4-unit party, wheel trade at `D4`, 2 dinner tins + kitchen thief caught, preopens `A2` laundry gate. |
| 2 | [02 · Keeping heat](../operations/ironbloom/02.md) | 80×65 · 14–19 min | 1→1 unit · 625 Cr / 0 Al · `8.50 s` · `d86e0be9f8afe2a8` | 2→2 units · 2500 Cr / 0 Al · `5.50 s` · `651d16fc7dd53931` | **Min**: Unboosted assembly, lost first Furnace Hauler reissued cleanly, 25s bed drain recovered at 2× speed, zero bath favor. **Std**: Preopened laundry gate + footbridge spotter, overpressure flywheels, repo settled via bell sample. |
| 3 | [03 · Time and a half](../operations/ironbloom/03.md) | 110×90 · 20–26 min | 1→1 unit · 950 Cr / 90 Al · `8.50 s` · `a533d3ed04eaaaa0` | 4→4 units · 3800 Cr / 360 Al · `5.50 s` · `09642136c9923c27` | **Min**: Collapsed cart bridge → `0.25×` winding-house float + replacement tractor + Tack debris pay slip. **Std**: Standing bridge (`1.0×`), suspended piano saved (Nomad magnet loan), Bast weigh office braced inside 90s. |
| 4 | [04 · Picket](../operations/ironbloom/04.md) | 115×120 · 22–28 min | 1→1 unit · 850 Cr / 175 Al · `10.75 s` · `e80fda71c1d3aa88` | 4→4 units · 3400 Cr / 700 Al · `7.00 s` · `9e984a999c53ee9f` | **Min**: Public `E2` ramp, mid-lap restart recovered, last-marker same-frame platform flip credited. **Std**: Bast `E4` service elevator shortcut, carbon model-rail clue distracts collectors, clean clockwise lap. |
| 5 | [05 · The rolling mill](../operations/ironbloom/05.md) | 130×140 · 27–35 min | 1→1 unit · 1050 Cr / 262 Al · `6.75 s` · `b478d3c4c2d4f4b2` | 4→4 units · 4200 Cr / 1050 Al · `4.50 s` · `ce77c0dddd8ce57f` | **Min**: No-doctrine droid crew, 1 surviving night worker after `C5` Holo-Bridge expires and Spider restores it. **Std**: Bastion Foundry doctrine, Visit 2 proxy mark + Ibis orange-stair arrow, 3 workers punch mill card. |
| 6 | [06 · The weight of a ship](../operations/ironbloom/06.md) | 145×115 · 26–33 min | 1→1 unit · 1100 Cr / 312 Al · `8.50 s` · `c95153cf08d9672e` | 4→4 units · 4400 Cr / 1250 Al · `5.50 s` · `b72515f26bc0b9c3` | **Min**: 1 surviving cutter wagon finishes 90s cut after severed `D2` cable resolved via unvisited `A3` pontoon phone. **Std**: Both cutter wagons intact, mud reply (`"take the weight off"`), pontoon flag clears eastern Stingers. |
| 7 | [07 · A show of hands](../operations/ironbloom/07.md) | 155×145 · 28–38 min | 1→1 unit · 1450 Cr / 362 Al · `12.00 s` · `62b2115e9fe54e6f` | 4→4 units · 5800 Cr / 1450 Al · `7.50 s` · `9ff1cd14b1ceebe1` | **Min**: Grounded airfield → overland `B2` tram walk, base blackout survived via Spider manual tally sheet. **Std**: 18-tile Foundry Mule airlift for Cranes, xylophone opens picket, full 3-stem union march. |
| 8 | [08 · Walk the line](../operations/ironbloom/08.md) | 170×110 · 32–42 min | 1→1 unit · 1500 Cr / 387 Al · `8.50 s` · `093eb010f5eafb5e` | 4→4 units · 6000 Cr / 1550 Al · `5.50 s` · `99c60c55da1d67df` | **Min**: Small crew via ruined-foundry low detour (upper viaduct broken), 1 surviving mended cutter shears all 3 lock rods. **Std**: Ironclad Juggernaut column, Visit 3 recorded doors, cone pass tug, Venn cab captured intact. |
| 9 | [09 · A gate's work](../operations/ironbloom/09.md) | 135×150 · 25–35 min | 1→1 unit · 1450 Cr / 400 Al · `10.75 s` · `692b089c8b0f4cee` | 4→4 units · 5800 Cr / 1600 Al · `7.00 s` · `92f56a904a47672e` | **Min**: Released left hinge reset, mobile-kitchen fallback, south & north Bell drops recovered before Credit arch `A4` → `05:02`. **Std**: Venn manual scale count, pedal cancel checked, flat-reverse crossing to `05:02` Joint Control. |

### Home Visits Timing & Rehearsal Observations ([The time office](../operations/ironbloom/home.md))
- **Visit 1 (`A hat going the wrong way` · 4–6 min)**: Both approaches (`leave_lane_open` request plate and `block_lane_follow_moths` zero-penalty ash-moth trail) and all three recipients (`return-to-clerk`, `press-hook`, `canteen-singer`) plus immediate `decline` depart cleanly to Chapter 2 with exact flywheel-hat carryover.
- **Visit 2 (`Open the window` · 6–7 min)**: First-turn paper tongue, hopper-chair counterweight anchor, alley broom strip recovery, cat brass dish, and both Ibis (`recruit-ibis-orange-stair`) and `skip-ibis` / `decline` routes commit cleanly to Chapter 5.
- **Visit 3 (`Band practice` · 5–8 min)**: Four-plate ore-cart loop, early-shutter Venn throat-clear mimic (folding alley benches & lodging invitation), and `unadorned-knocking` / `decline` fallback carry cleanly into Chapter 8's factory-door opening.

---

## 5. Approved Adjustments in Linked Mission Prose

All nine linked mission prose sheets ([01.md](../operations/ironbloom/01.md)–[09.md](../operations/ironbloom/09.md)) and [home.md](../operations/ironbloom/home.md) passed every end-to-end playthrough, continuity variant, checkpoint/replay isolation, and smallest-surviving vs. prepared-army check within their documented time windows and recovery contracts.

- **Approved mission-prose adjustments required**: **None (0)** — every documented fallback route (Shift Spare hauler reissue in `02.md`, quarter-speed winding-house float & Tack's debris pay slip in `03.md`, same-frame last-marker credit in `04.md`, C5 Holo-Bridge either-end restoration in `05.md`, unvisited A3 pontoon phone in `06.md`, grounded-airfield B2 overland walk & manual tally in `07.md`, low-road detour & biscuit tin in `08.md`, and hinge reset / dual-side drop recovery / mobile-kitchen fallback in `09.md`) held cleanly without altering mission prose or timing windows.
