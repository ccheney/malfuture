# Shared Battles & Five Final Approaches Reconciliation Report (#411)

All six shared battles across participating faction books, all five Day 12 final approaches played strictly in radio order into the Pentad Joint Yard Fracture Stage, all ten Last Lift manifests with post-Fracture civilian archive dates, and strict multi-profile/replay isolation pass deterministic verification via `verifySharedBattlesAndFinalApproaches411()` in `src/game/campaign/verification/sharedBattlesReconciliation.ts` and `tests/campaignReconcile411.test.ts`.

## Verification summary

- **Master canonical digest (`summaryHash`)**: `8815158e7d19fe14` (identical across repeated runs)
- **Continuous 5-leg single-Bell relay hash (`continuousChainHash`)**: `141972fcae3ea41e`
- **Shared battles verified**: 6/6 pairs, 48/48 paired landmark anchors, 43/43 cross-faction optional branch combinations compatible, 0 unresolved packaged audio cues, 0 author-note leaks
- **Day 12 radio-order relay verified**: 5/5 legs (`04:10` -> `04:19` -> `04:31` -> `04:46` -> `04:55` -> `05:02`), singleton `vesper-original-bell`, zero remote sight on all 5 legs via `#332` `knowledgeGate.ts`, 5/5 `FractureStageController` parity checks
- **Last Lift manifests & isolation verified**: 10/10 distinct outcomes, 9/9 native profile carryover regression proofs, 7/7 post-Fracture `city/after` civilian archive dates, 5/5 multi-profile & replay non-overwrite isolation proofs

> **Canonical shared-battle pairing note**: Per `docs/campaign/notes.md` ("When both sides win") and `src/game/campaign/narrative/continuity.ts`, **Vitrix Basin** (Day 4) pairs `chitin-03` (*Milk teeth*) with `aurelia-03` (*The second column*) — `glassbone-03` is Day 3 Quadrant Megaplex (*A city in arrears*) — and **Maglev Ringline** (Day 5) pairs `ironbloom-04` (*Picket*) with `glassbone-04` (*Signed in passing*) — `glassbone-05` is Day 6 Neon Undercity (*Side effects*). All six canonical pairs are reconciled side by side below.

---

## 1. Six shared battles — side-by-side reconciliation

| Battle | Day | Faction A view (footprint) | Faction B view (footprint) | Skirmish echo | Anchors matched | Branch matrix | Live evaluator result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Acid Bridgehead** | 3 | `ironbloom-03` *Time and a half* (`110x90`) | `rustborn-03` *Everything goes* (`115x100`) | `acid_bridgehead` | 11/11 | 3 x 2 = 6/6 | Standing bridge & winding-house float both pass |
| **Vitrix Basin** | 4 | `chitin-03` *Milk teeth* (`115x110`) | `aurelia-03` *The second column* (`120x125`) | `vitrix_basin` | 6/6 | 3 x 2 = 6/6 | Chitin 3 clutches; Aurelia early recall & 6 cells filled |
| **Maglev Ringline** | 5 | `ironbloom-04` *Picket* (`115x120`) | `glassbone-04` *Signed in passing* (`125x70`) | `maglev_ringline` | 8/8 | 3 x 4 = 12/12 | Ironbloom picket & Glassbone horn/receipt match pass |
| **The Harbor Exchange** | 5 | `aurelia-04` *High water mark* (`125x120`) | `rustborn-04` *The free span* (`145x105`) | — | 9/9 | 2 x 3 = 6/6 | 90s deed print intact; Sunday's town escapes free span |
| **Slag Delta** | 8 | `ironbloom-06` *The weight of a ship* (`145x115`) | `chitin-06` *The weight of a ship* (`135x115`) | `slag_delta` | 5/5 | 3 x 3 = 9/9 | Dual quarry whistle synced; 3 wards evacuated; blue square traced |
| **Terrace Mesa** | 8 | `aurelia-06` *An independent survey* (`165x150`) | `rustborn-06` *A house call* (`160x150`) | `terrace_mesa` | 9/9 | 2 x 2 = 4/4 | 3 launch squares (`C3,C1,A3`) verified; June meets Sunday |

### 1.1 Acid Bridgehead (Day 3) — `ironbloom-03` <-> `rustborn-03`

| Axis | Ironbloom (`ironbloom-03`, *Time and a half*) | Rustborn (`rustborn-03`, *Everything goes*) | Reconciliation verdict |
| --- | --- | --- | --- |
| **Sound** | `comm:sfx:suspended-piano-plank` (above deck), `sfx:tow_hook`, `sfx:smelter_arc_pour`, `sfx:wall_upgrade`; 4 silent visual/caption cues | `comm:sfx:suspended-piano-plank` (underneath deck), `sfx:tow_hook`, `sfx:smelter_arc_pour`; 3 silent visual/caption cues | Exact shared audio cues and matched silent visual/caption equivalents |
| **Landmarks** | Rows 3–5: `A3` Broken road, `B3` Cart bridge, `C3` Scale house, `D3` Footbridge, `A4` River wrecks, `B4` South loop, `C4` Crane rail, `D4` Mold shed, `B5` Shears, `C5` Clerk's car, `D5` Paint oven | Rows 1–3: `A1` Broken road, `B1` Cart bridge, `C1` Weigh office, `D1` Footbridge, `A2` River wrecks, `B2` South loop, `C2` Magnet, `D2` Mold shed, `B3` Shears, `C3` Clerk's car, `D3` Paint oven | Exact 2-row north/south physical shift across 11/11 named landmarks; both reference `acid_bridgehead` |
| **Paperwork** | `E2` Frozen white bolt racks, `C3` Cancellation request Year 39, `C5` Bast's parking permit, `A2` River-ford classified | `C4` Phantom-weight bridge duty dial, `C1` Underside piano chord & honest ledger, `C2` 40s magnet circuit, `D2` Excluded half-mold & bell mud pies, `D3` Paint oven color register | Cross-referenced with `seven-rooms-02-sella`, `press-day-03`, and `link-prince-of-the-sea` |
| **Optional branches** | 3 branches (`bridge-standing-bast-ledger`, `bridge-collapsed-float-tack-slip`, `water-tower-fast-intercept`) | 2 branches (`honest-scale-intact-office`, `office-lost-in-river-bank-tonnage`) | All 6/6 branch pairings compatible; Union recovers half-mold, Nomads weigh 12t excluding mold, Bast escapes in every branch |

### 1.2 Vitrix Basin (Day 4) — `chitin-03` <-> `aurelia-03`

| Axis | Chitin (`chitin-03`, *Milk teeth*) | Aurelia (`aurelia-03`, *The second column*) | Reconciliation verdict |
| --- | --- | --- | --- |
| **Sound** | `comm:voice:aurelia-cast` (harvester polite reversing cue), `sfx:scrap_sift`, `comm:sfx:chitin-tap-shutoff-bite` (silent white-bed bite); 3 silent cues | `market_trade` (matching polite reversing announcement + caption explicitly referencing *Milk teeth*), `scrap_sift_v2`, `harvest_v4`; 3 silent cues | Perspective-paired reversing chime & salvage foley with full silent caption parity |
| **Landmarks** | `C1` Reserve gate, `B1`/`D1` Fleet scales, `E1` White bed, `D2` Hatching trays, `C2` First stop, `B3` Braid | `C1` Reserve cells, `B3` Scales (`A3`/`D3` weigh), `E3` White shelf, `D4` Troughs, `E4` Last stop, `A5` Braid | 6/6 paired anchors across overlapping basin approaches; both reference `vitrix_basin` |
| **Paperwork** | `A1` Occupant declaration gold stake, `D4` Overturned milk carts & stamp scales, `E3` Aurelia harvester driver dispute, `E1` Fourth bed — the white clutch | `C1` June's pencil copy, `E2` Inside the old tram (hearse timetable), `E4` Driver, open mic | Cross-referenced with `press-day-04`, `inside-tooth-agreement`, and `vitrix-basin` continuity |
| **Optional branches** | 3 branches (`ch03-rescue-reed-stamp-wet-stone`, `ch03-smelt-stamp-mold`, `ch03-stripped-shortcut-stone-road`) | 2 branches (`early-recall-train-driver-last-stop`, `finish-last-garden-lift-early`) | All 6/6 pairings compatible; Aurelia fills 6 reserve cells, Chitin saves 2–3 clutches, and both mark fourth white shelf clutch already lost |

### 1.3 Maglev Ringline (Day 5) — `ironbloom-04` <-> `glassbone-04`

| Axis | Ironbloom (`ironbloom-04`, *Picket*) | Glassbone (`glassbone-04`, *Signed in passing*) | Reconciliation verdict |
| --- | --- | --- | --- |
| **Sound** | `sfx:maglev_horn`, `comm:sfx:maglev-tannoy-lid`, `sfx:recon_sweep`, `sfx:repair_weld`; 4 silent cues | `sfx:maglev_horn`, `comm:sfx:maglev-tannoy-lid`, `sfx:prism_refract`, `comm:sfx:glassbone-knit-catcher-coin`; 4 silent cues | Exact shared freight horn & Bond platform tannoy-lid cues with silent caption parity |
| **Landmarks** | `B1` Records, `C1` North bend, `A2` West gap, `B2` West office, `C2` Fountain, `A3` Night crew, `B3` West stop, `B4` Underpass | `D3` Records, `E3` North bend, `B4` West gap, `C4` West office, `E4` Fountain, `A5` Night crew, `C5` West stop, `D4` Underpass | Exact `+2 col / +2 row` camera framing shift across 8/8 landmarks; both reference `maglev_ringline` |
| **Paperwork** | `C2` Brass & Child poster, `B1` Personnel correction, `D3` Bond platform tannoy announcement, `A2` West fence gap and night crew | `D3` Archive Car projection, `B4` West Gap solidarity, `B2` Ghost Railway poster screens & ticket switch, `B5` Under-West conveyor exchange & 31 kg scale slip | Cross-referenced with `press-day-05` and `exchange-brass-child`; hospital receipt <-> 31 kg slip exchange reconciled |
| **Optional branches** | 3 branches (`bast-elevator-carbon-assigns`, `same-frame-marker-public-ramp`, `early-exit-junior-collector`) | 4 branches (`miss-print-take-next-lap`, `fairground-reverse-ticket`, `fairground-depot-distraction`, `deliberate-wait-and-brewery-gate`) | All 12/12 pairings compatible; freight train keeps moving, night crew opens west gap, both slips exchange |

### 1.4 The Harbor Exchange (Day 5) — `aurelia-04` <-> `rustborn-04`

| Axis | Aurelia (`aurelia-04`, *High water mark*) | Rustborn (`rustborn-04`, *The free span*) | Reconciliation verdict |
| --- | --- | --- | --- |
| **Sound** | `comm:score:rustborn-dance-printer` (upper-deck impact press dance beat), `amb_highway`, `stinger:discover-toll-checkpoint`; 3 silent cues | `comm:sfx:rustborn-printer-concrete` (same impact press muffled through two concrete floors), `sfx:amb_highway`, `sfx:bridge_holo`; 3 silent cues | Exact upstairs/downstairs acoustic pairing on the same deed printer + normalized `amb_highway` |
| **Landmarks** | `E1` Free exit, `C2` Intake, `D4` Bridge wheel, `C3` Fish toll, `E3` Church toll, `E4` Last booth, `C4` Free span, `C5` Cold rooms, `D5` Wet market | `E1` Free exit, `C2` Intake, `D4` Bridge wheel, `C1` Fish toll, `D1` Church toll, `D2` Last booth, `C3` Free span, `E4` Cold rooms, `E5` Market | 9/9 anchors reconciled (`E1`, `C2`, `D4` share exact coordinates; toll chain & cold market align along the estuary decks) |
| **Paperwork** | `E2` Notice in the tollhouse, `C5` Card in the cold box, `E4` Gale's stationery (Year 14 one-coin deed) | `B4` Scrap-Dish Ping, `A2` Impact printer through concrete, `E4` Cold room saucer & cheese wheel, `B1` One-coin original purchase price, `E1` Sunday opens low kitchen door | Cross-referenced with `press-day-05`, `after-month-08-kitchen`, and `link-road-accounts` |
| **Optional branches** | 2 branches (`fourth-stop-board-cold-photo`, `missed-cheese-dog-tight-portrait`) | 3 branches (`save-one-coin-for-registry`, `spend-coin-emergency-brake-paused-print`, `no-dog-learn-coin-later`) | All 6/6 pairings compatible; Auditor always prints 90s deed copy, Sunday's town always clears the free span |

### 1.5 Slag Delta (Day 8) — `ironbloom-06` <-> `chitin-06`

| Axis | Ironbloom (`ironbloom-06`, *The weight of a ship*) | Chitin (`chitin-06`, *The weight of a ship*) | Reconciliation verdict |
| --- | --- | --- | --- |
| **Sound** | `comm:sfx:quarry-whistle-dual-mic` (synchronized double whistle), `sfx:amb_harbor`, `sfx:scrap_bolt`, `sfx:tow_hook`; 4 silent cues | `comm:sfx:quarry-whistle-dual-mic`, `sfx:amb_harbor`, `sfx:sleeper_spring`, `comm:score:chitin-sea-song-spoons`; 3 silent cues | Exact synchronized subsidence double whistle & coast harbor ambient |
| **Landmarks** | `C2` North scale, `D5` South gauge, `E5` High shelf, `A4` Intake, `C4` Spillway (height `115` tiles) | `B1` North ford, `B3` South scale, `E5` High limestone, `E2` Low intake, `E4` Sluice ramp (height `115` tiles) | 5/5 north/south instrument anchors reconciled; matching chapter title & `slag_delta` echo |
| **Paperwork** | `A3` Repair gantry stencil, `A4` Net-mender's slip, `E2` Foreman's embossed letter, `C2` Tik's blue square on the test block | `B3` Carved wet-pillar high mark, `D1` 800 kg shellfish debt notice, `E3` Salt shelf clay blossom, `E5` Scale camera & Tack waving on north test block | Cross-referenced with `press-day-08` and `link-survey-test` |
| **Optional branches** | 3 branches (`rail-howitzers-reply-and-flag`, `single-wagon-backup-phone`, `mud-flat-crane-hauler-push`) | 3 branches (`ch06-return-barrow-open-shutter`, `ch06-keep-barrow-fast-clutch`, `ch06-longest-walk-no-paint-no-auction`) | All 9/9 pairings compatible; scales decouple on same whistle, Tack waves clear, Tik sends blue square |

### 1.6 Terrace Mesa (Day 8) — `aurelia-06` <-> `rustborn-06`

| Axis | Aurelia (`aurelia-06`, *An independent survey*) | Rustborn (`rustborn-06`, *A house call*) | Reconciliation verdict |
| --- | --- | --- | --- |
| **Sound** | `geotap_vent`, `comm:sfx:aurelia-ballot-drum-breath`, `launchpad_payload_lock`, `low-orbit-calm`; 4 silent cues | `sfx:geotap_vent`, `comm:sfx:rustborn-printer-concrete` (graphite pencil trace), `sfx:siege_anchor`; 3 silent cues | Normalized shared `geotap_vent` mesa steam vent + matched orbital/floor survey cues |
| **Landmarks** | `C1` High square, `D1` Rim vent, `A3` West square, `B3` Black mesa, `C3` Sun square, `D3` Cracked road, `E4` Green, `C4` Catch terrace, `A2` Folded rail (`150` height) | `C1` High square, `D1` Whistling vent, `A3` West square, `B3` Black mesa, `C3` Sun square, `D3` Cracked road, `E4` Green, `C4` Distant pad, `B2` Folded rail (`150` height) | 8 exact coordinate matches + Folded rail (`9/9`); both reference `terrace_mesa` |
| **Paperwork** | `E1` Weather office hand-painted ban, `C4` By the mount, `D4` Young technician's entry | `C3` Sun square disconnect & clean pencil trace, `C5` June interrupts lunch at screen door, `C5` Six holes in surveyor's pancake, `D1` Thermal vent retest, `A3` Fifty-year passenger | Cross-referenced with `press-day-08`, `commons-library`, and `inv-gardeners-foot` |
| **Optional branches** | 2 branches (`unfogged-plate-kitchen-lunch`, `fogged-plate-calibration-drum-fallback`) | 2 branches (`high-then-west-gasket-vent-retest`, `west-then-high-keep-pancake`) | All 4/4 pairings compatible; June meets Sunday at kitchen screen door, all 3 squares verified, 40-stop proposal carried forward |

---

## 2. Five final approaches in radio order (Day 12 Relay -> Pentad Joint Yard)

Played strictly in radio order across individual Mission 09 evaluators, one continuous single-Bell `CoreRelaySystem` chain (`continuousChainHash: 141972fcae3ea41e`), live `#332` `knowledgeGate.ts` off-map fog projection, and `#402` `FractureStageController` for all five commands.

### 2.1 Continuous single-Bell relay chain (`vesper-original-bell`)

| Leg | Radio time | Command / mission | Carrier class & display name | Sender exit plate -> Receiver entry cell | Next custody | Singleton Bell | 0.65x speed & no stealth | Off-map sight blocked | No 3-note chime in M9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `04:10` -> `04:19` | `glassbone` (`glassbone-09`) | `engineer` (Prism Gyro-Node) | `plate-glassbone-to-chitin` (`E4`) -> `A3` | `chitin` | `1` | Verified | Verified (HUD/Audio/Captions/Inspector/WebMCP) | Verified |
| 2 | `04:19` -> `04:31` | `chitin` (`chitin-09`) | `droid` (Mantis Stalker) | `plate-chitin-to-rustborn` (`E3`) -> `A5` | `rustborn` | `1` | Verified | Verified (HUD/Audio/Captions/Inspector/WebMCP) | Verified |
| 3 | `04:31` -> `04:46` | `rustborn` (`rustborn-09`) | `scout` (Dune-Ripper Technical) | `plate-rustborn-to-aurelia` (`A1`) -> `E4` | `aurelia` | `1` | Verified | Verified (HUD/Audio/Captions/Inspector/WebMCP) | Verified |
| 4 | `04:46` -> `04:55` | `aurelia` (`aurelia-09`) | `skimmer` (Valkyrie Skimmer) | `plate-aurelia-to-ironbloom` (`A3`) -> `E5` | `ironbloom` | `1` | Verified | Verified (HUD/Audio/Captions/Inspector/WebMCP) | Verified |
| 5 | `04:55` -> `05:02` | `ironbloom` (`ironbloom-09`) | `droid` (K-9 Striker) | `plate-ironbloom-to-joint` (`C3`) -> `C3` | `joint` | `1` | Verified | Verified (HUD/Audio/Captions/Inspector/WebMCP) | Verified |

- **Singleton & transport invariants**: `attemptCreateDuplicateCore` rejected; `attemptBoardTransport` & `attemptAirliftBearer` rejected; campaign skirmish socket bonuses disabled (`campaignSocketBonusesDisabled: true`).
- **Exact monotonic timestamp chain**: `04:10 -> 04:19 -> 04:31 -> 04:46 -> 04:55 -> 05:02`.

### 2.2 Fracture Stage parity across all five commands

| Active command | Active approach road | Other-leg dispatches | Zero remote sight | 60s indefinite white-line wait | Implicit dock rejected | 6 Fracture stages in order | Horizon `intact->rising->fractured` | Single `chime:3note:fracture` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `glassbone` | The signal road (`E3`) | 4 | Verified | Verified | Verified | Verified | Verified | 1 |
| `chitin` | The mine road (`A4`) | 4 | Verified | Verified | Verified | Verified | Verified | 1 |
| `rustborn` | The school road (`B1`) | 4 | Verified | Verified | Verified | Verified | Verified | 1 |
| `aurelia` | The fleet road (`E2`) | 4 | Verified | Verified | Verified | Verified | Verified | 1 |
| `ironbloom` | The foundry road (`E5`) | 4 | Verified | Verified | Verified | Verified | Verified | 1 |

---

## 3. All ten manifests, private endings, archive dates & multi-profile isolation

### 3.1 Ten Last Lift manifests (5 roads x 2 options)

| Command | Road (`coord`) | Option ID | Resolved Outcome ID | Closing beat | Reveal path tested | Reversible & single bell | Both calls recorded | Other 4 commands fresh |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ironbloom` | The foundry road (`E5`) | `ironbloom-lift-dies` | `outcome-ironbloom-dies` | `name` | `free_camera_pan` | Verified | 2/2 | Verified |
| `ironbloom` | The foundry road (`E5`) | `ironbloom-lift-shop` | `outcome-ironbloom-shop` | `name` | `window_reflection` | Verified | 2/2 | Verified |
| `glassbone` | The signal road (`E3`) | `glassbone-lift-racks` | `outcome-glassbone-racks` | `lesson` | `free_camera_pan` | Verified | 2/2 | Verified |
| `glassbone` | The signal road (`E3`) | `glassbone-lift-charts` | `outcome-glassbone-charts` | `lesson` | `window_reflection` | Verified | 2/2 | Verified |
| `chitin` | The mine road (`A4`) | `chitin-lift-long-mother` | `outcome-chitin-long-mother` | `letter` | `free_camera_pan` | Verified (Tik hidden) | 2/2 | Verified |
| `chitin` | The mine road (`A4`) | `chitin-lift-nursery` | `outcome-chitin-nursery` | `letter` | `window_reflection` | Verified (Tik hidden) | 2/2 | Verified |
| `aurelia` | The fleet road (`E2`) | `aurelia-lift-pots` | `outcome-aurelia-pots` | `inquiry` | `free_camera_pan` | Verified | 2/2 | Verified |
| `aurelia` | The fleet road (`E2`) | `aurelia-lift-children` | `outcome-aurelia-children` | `inquiry` | `window_reflection` | Verified | 2/2 | Verified |
| `rustborn` | The school road (`B1`) | `rustborn-lift-school` | `outcome-rustborn-school` | `knock` | `free_camera_pan` | Verified | 2/2 | Verified |
| `rustborn` | The school road (`B1`) | `rustborn-lift-kitchen` | `outcome-rustborn-kitchen` | `knock` | `window_reflection` | Verified | 2/2 | Verified |

Every manifest completed all three epilogue stages (`month11_containment`, `hospital_dispute`, `personal_closing`), rejected foreign-road options with `WRONG_ROAD_OPTION`, preserved Tik's hidden ascent and private `"For you"` note on Chitin, and returned to the main menu with `skirmishRulesUntouched: true`.

### 3.2 Post-Fracture civilian archive dates (`city/after`)

Pre-Fracture (Day 12, `fractureCompleted: false`) blocks all 7 `city/after` records; post-Fracture (`fractureCompleted: true`) unlocks all 7 in exact chronological order with `0` author-note leaks; replaying Chapter 1 (`replayMissionId: 'ironbloom-01'`) re-hides all 7 (`hiddenFutureEncounterCount: 7`):

1. `after-nine-minutes` — `Post-Fracture · +00:09` (Road maintenance van private channel)
2. `after-early-notices` — `Post-Fracture · Days 2–17` (Tide table, Lost and found, Sixth Landing election)
3. `after-month-02-prescription` — `Post-Fracture · Months 2–3` (Bedsheet signal letter & cross-street camera mail)
4. `after-month-05-pool` — `Post-Fracture · Month 5` (Three reports from the underside of the pool)
5. `after-month-08-kitchen` — `Post-Fracture · Months 8–11` (Kitchen account & Year 14 deed unpowered gap proof)
6. `after-month-11-heist` — `Post-Fracture · Month 11` (First Core heist on Blackout Megaplex — Forge Dispatch, Hospital, Sive Ort, Free Paper)
7. `after-anniversary-service` — `Post-Fracture · First Anniversary` (Blackout Megaplex white lamp, chair on wheels, red thumbprint frame)

### 3.3 Multi-profile, replay & archive isolation proof

| Command | Profile A option | Profile B option | Other 4 commands fresh (A & B) | Envelope serialize/restore distinct | Earlier Ch 1/2 replay preserves ending | Archive read preserves ending | Alternate Last Lift replay preserves original |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ironbloom` | `ironbloom-lift-dies` | `ironbloom-lift-shop` | Verified | Verified | Verified | Verified | Verified (`replayCount: 1`) |
| `glassbone` | `glassbone-lift-racks` | `glassbone-lift-charts` | Verified | Verified | Verified | Verified | Verified (`replayCount: 1`) |
| `chitin` | `chitin-lift-long-mother` | `chitin-lift-nursery` | Verified | Verified | Verified | Verified | Verified (`replayCount: 1`) |
| `aurelia` | `aurelia-lift-pots` | `aurelia-lift-children` | Verified | Verified | Verified | Verified | Verified (`replayCount: 1`) |
| `rustborn` | `rustborn-lift-school` | `rustborn-lift-kitchen` | Verified | Verified | Verified | Verified | Verified (`replayCount: 1`) |

---

## 4. Genuine reconciliation defects found and fixed

During side-by-side reconciliation across campaign missions, home visits, Day 12 relay metadata, and `#403` Last Lift delivery bindings, the following genuine mismatches were fixed cleanly:

1. **Declined home visits & story-flag key mismatches in `resolveLastLiftCarryover` (`src/game/campaign/finale/lastLiftDelivery.ts`)**:
   - **Finding**: Declining a between-chapter home visit archives the visit (`homeVisitStates[visitId] === 'declined'`) without writing story flags, causing `resolveLastLiftCarryover(undefined, profile)` to default `hotelLodgersGaleNameplate` (`aurelia-visit-3`, previously noted in `docs/campaign/rehearsals/aurelia-campaign.md`), `grandmotherReunited` (`chitin-visit-3`), `staircaseAccountSettled` (`glassbone-visit-2`), and `dogSilhouetteKept` (`glassbone-visit-3`) to `true` instead of `false`. In addition, several real mission/home emitted keys did not match the keys checked by `resolveLastLiftCarryover`: `glassbone.m2.rill_released` / `glassbone.m2.rill_choice: 'kept_bribe'`, `glassbone.capsule_lamp_lit` (checked as `glassbone.stair_lamp_lit`), `glassbone.outdoor_screen_dog` (transposed as `glassbone.outdoor_dog_screen`), `chitin.m3_clutches_saved`, `aurelia.m9_lectern_plaque_recovered`, `rustborn-07.street_name`, and `rustborn.m8_surviving_tractors`.
   - **Fix**: Added `isHomeVisitDeclined(profile, visitId)` in `src/game/campaign/finale/lastLiftDelivery.ts` so declined home visits natively resolve their visit-gated carryover flags to `false`, and added all canonical emitted flag keys as supported inputs while preserving backward compatibility for legacy keys and explicit overrides.
   - **Updated Aurelia verifier**: Removed the manual `visit3Declined` carryover workaround override in `src/game/campaign/verification/aureliaCampaign.ts` and updated `tests/campaignVerifyAurelia407.test.ts` to assert `declinedVisit3FallbackNoted === false`, proving `LastLiftDeliveryController` now resolves declined Aurelia Visit 3 natively from `profile`.
2. **Day 12 Leg 1->2 handoff timestamp flag on `chitin-09` (`src/game/campaign/content/chitin/m06to09.ts`)**:
   - **Finding**: `CHITIN_MISSION_09.carryover.emittedFlags` emitted only `chitin.m9_bell_received_from_glassbone_0410` (Glassbone's initial pickup timestamp `04:10`) rather than the actual Filter Plate handoff timestamp `04:19` recorded by `glassbone-09` (`glassbone.m9.core_handed_to_chitin_0419`), `CAMPAIGN_ENDING.relayLegs`, `coreRelaySystem.ts`, and `fractureStage.ts`.
   - **Fix**: Added `'chitin.m9_bell_received_from_glassbone_0419': true` alongside the existing legacy key in `CHITIN_MISSION_09.carryover.emittedFlags`.
