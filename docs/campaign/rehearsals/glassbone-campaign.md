# Glassbone Collective · Full Campaign Verification & Rehearsal Report

[Proof of Delivery](../glassbone.md) · [The dead-letter office](../operations/glassbone/home.md) · [The last lift](../operations/last-lift.md) · Issue `#405`

Verified by [`src/game/campaign/verification/glassboneCampaign.ts`](../../../src/game/campaign/verification/glassboneCampaign.ts) and [`tests/campaignVerifyGlassbone405.test.ts`](../../../tests/campaignVerifyGlassbone405.test.ts).

## Verification Summary

| Check | Scope | Result |
| --- | --- | --- |
| Zero-history full campaign (`full_visits_and_favors`) | `glassbone-01`..`09`, `glassbone-visit-1`..`3`, Opening Film + Broadcasts 1/2/3, Civilian Archive, Signal Road lift (`glassbone-lift-racks`) | **PASS** (9/9 missions, 3/3 visits, 9/9 mission side-job rewards + 3/3 home-visit favor sets [19 total], 0 leaks, 4 other commands untouched) |
| Zero-history no-side-favors campaign (`no_side_favors`) | `glassbone-01`..`09` (`no_errand`), all 3 home visits declined & archived, Signal Road lift (`glassbone-lift-charts`), archived visit revisit | **PASS** (9/9 missions, 0 side-job rewards, standing plans byte-identical to full run after every chapter) |
| Continuity thread matrix (5 threads) | Winning/discovered AND missed-discovery variants for medicine signature, Rill, false street, Pell, and price of the lesson | **PASS** (5/5 threads, 10/10 variants) |
| Saved failure → historical replay → resume | `glassbone-07` defeat at `glassbone-07:cp:three-signals-set` → `glassbone-02` Ch. 2 historical replay → resume & complete M7–M9 | **PASS** (M3–M6, V1/V2 choices, Ch. 7 standing plans, story flags, & M7 checkpoint preserved; duplicate reward blocked) |
| Final handoff vs. `#402` joint command | `glassbone-09` (`04:10` → `04:19` Chitin Mantis Stalker) compared against `FractureStageController('glassbone')` (`05:02` joint K-9 Striker) | **PASS** (0 mismatches; 3-note chime strictly Fracture-only; horizon `intact -> rising -> fractured`) |
| Smallest surviving force vs. prepared army timings | Deterministic rehearsal across `glassbone-01`..`09` (`minimum_surviving` vs. `standard` prepared army) | **PASS** (18/18 runs victory, 0 diagnostics errors, 100% deterministic repeat hashes) |
| Canonical verification digest | `verifyGlassboneFullCampaign().summaryHash` | `b42ae86effa35c03` |

---

## 1. Zero-History Playthroughs, Standing Plans, Replay Limits & Archive Gates

Both playthroughs begin from a fresh `CampaignProfileStore` (`completedMissionIds: []`, `unlockedMissionIds: ['glassbone-01']`, `maxYardTier: 0`, all three home visits locked, and the other four commands untouched). Standing earned plans are hash-identical between `full_visits_and_favors` and `no_side_favors` after every chapter `1..9`, confirming that declining home visits or skipping side errands never withholds standing progression plans.

| Ch. | Mission & Prose Sheet | Day | Broadcast Beat | Standing Yard Tier After Win | Replay Limits Verified | Archive Items Recorded (Future Spoilers Blocked) | Full-Run Hash |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `glassbone-01` · [The long way round](../operations/glassbone/01.md) | 1 | `opening-film`, `broadcast-1-missing-note` | T1 (Ch. 2 unlocked) | M1 = Ch. 1 (no prod), `glassbone-visit-1` = Ch. 1 | `exchange-chrome-optics`, `late-spill`, `press-day-01` (`higher-lease-68` blocked) | `7211f9f4240bf9c9` |
| 2 | `glassbone-02` · [Night pharmacy](../operations/glassbone/02.md) | 2 | — | T2 (Ch. 3 unlocked) | M1–M2 historical caps restored; M1–M2 restricted vs. Ch. 3 | `ships-reel-d`, `exchange-index`, `press-day-02` (`higher-lease-68` blocked) | `c7dce1234ff0b10a` |
| 3 | `glassbone-03` · [A city in arrears](../operations/glassbone/03.md) | 3 | — | T2 (Ch. 4 unlocked) | M1–M3 historical caps restored | `late-laundromat-ferry`, `press-day-03` (`higher-lease-68` blocked) | `7017e243ac8e6cba` |
| 4 | `glassbone-04` · [Signed in passing](../operations/glassbone/04.md) | 5 | — | T3 (Ch. 5 unlocked) | M1–M4 + `glassbone-visit-1..2` (Ch. 1, Ch. 4) | `press-day-05` (`higher-lease-68` blocked) | `a45a54dcb30a296e` |
| 5 | `glassbone-05` · [Side effects](../operations/glassbone/05.md) | 6 | `broadcast-2-after-four` | T3 (Ch. 6 unlocked) | M1–M5 historical caps; Pell's chair shifts to `platform_end` (`A1`) | `press-day-06` (`higher-lease-68` blocked) | `0e639d3b34b872f6` |
| 6 | `glassbone-06` · [Where the streets are gone](../operations/glassbone/06.md) | 8 | — | T3 (Ch. 7 unlocked) | M1–M6 historical caps restored | `press-day-08` (`higher-lease-68` blocked) | `d57579d3cd98f2c6` |
| 7 | `glassbone-07` · [Damages](../operations/glassbone/07.md) | 10 | `broadcast-3-public-hearing` (immediate vote) | T4 (Ch. 8 unlocked) | M1–M7 + `glassbone-visit-1..3` (Ch. 1, 4, 7) | `higher-lease-68`, `higher-dispatch-day10`, `press-day-10` (`press-day-12` blocked) | `6ad8ecc01687d16d` |
| 8 | `glassbone-08` · [The address on the back](../operations/glassbone/08.md) | 11 | — | T4 (Ch. 9 unlocked) | M1–M8 historical caps restored | `press-day-11` (`press-day-12` blocked) | `dd490980f6088215` |
| 9 | `glassbone-09` · [Hand to hand](../operations/glassbone/09.md) | 12 | Day 12 relay (`04:10` → `04:19` → `05:02`) | T4 (field-only Core; `canManufactureCore: false`) | M1–M9 + all 3 visits verified; early M2 replay hides Day 10+ archive | `press-day-12` (`after-nine-minutes` blocked until post-Fracture) | `5351e96fc59d21cd` |

### Dead-Letter Office Home Visits (`home.md`)

| Visit | Unlocked After | Historical Roster | Full-Run Outcome | No-Favors Outcome | Post-Ending Dead-Letter State |
| --- | --- | --- | --- | --- | --- |
| `glassbone-visit-1` · Do not bend | `glassbone-01` | Ch. 1 (`T0`) | Completed uncreased over fallen mast (`over-mast-uncreased`: Chrome Optics + bottletops for Rill) | Declined & archived (`archivedFromDecline: true`); post-ending `revisitHomeVisit` plays archive cleanly without mutating standing plans | `after_ending` stage plays `comm:score:glassbone-piano-lesson`, empty seat stays unoccupied |
| `glassbone-visit-2` · Care of the bearer | `glassbone-04` | Ch. 4 (`T2`) | Completed (`towed-collector-and-paid`: collector towed out of starch + south capsule-row lamp paid) | Declined & archived (`archivedFromDecline: true`) | Pell's chair remains at `platform_end` (`A1`) |
| `glassbone-visit-3` · Three minutes of street | `glassbone-07` | Ch. 7 (`T3`) | Completed both working streets (`dog-in-back-alley`: small brown dog stays on outdoor screen) | Declined & archived (`archivedFromDecline: true`) | `brown_dog_in_rain` (full run) / `blank_apron` (declined run) / `solitary_back_alley` (single-street variant) |

---

## 2. Five Continuity Threads — Winning vs. Missed-Discovery Matrix

| # | Thread | Winning / Discovered Variant | Missed-Discovery / Alternate Variant | Verdict |
| --- | --- | --- | --- | --- |
| 1 | **The medicine signature** | M1 intact wax pressing holds the hinge deck down (both intact & warped pressings preserve rescue); Bed Twelve exposes green-door recall against Saint Orra's plain revolving glass; M4 exchanges hospital receipt with Ironbloom's welder for the `31 kg / well / lowering` weigh slip clear of the VOID confirming lap; M6/M8 trace the curved well score to the baths freight office. | M1 skips the wax pressing and recovers a dropped medicine packet via the blue spare bike on standable street; M4 misses the first 12s contact-print window and recovers cleanly on lap 2 without escalation; bypassed `exchange-chrome-optics` recovers from the home desk via `recoverMissedArchiveItem`. | **PASS** |
| 2 | **Rill** | Visit 1 over the fallen mast keeps paper uncreased, revealing Chrome Optics and earning bottletops for Rill; M2 matches raised bottle dents silently and returns Blue Dose's 10× cash for Rill's jaw release key so he trusts the Tactician and vouches in person in M7. | Visit 1 creased through the boardinghouse doorway hides Chrome Optics (or Visit 1 declined altogether); M2 works with `homeV1BottletopsForRill: false`, leaving the loan bike on its rack or keeping the silence cash so Rill breaks the seal on the traffic booth corner and M5 surviving volunteers vouch in M7 — Nim's recording still survives. | **PASS** |
| 3 | **The false street** | M1 green-door contradiction → M3 second recovered rib reveals the green-door laundromat (visible even through the pawn salon's hood) → M6 three genuine submerged eyes (`B4`, `C4`, `D2`) separate real turns from counterfeit double doors (`D4`) trapping Index patrols in blind courts, and Pell's public broadcast dissolves all false doors white → Visit 3 both working streets (`fish_and_tram` + `back_alley_turn`) keep the small brown dog in the rain (`brown_dog_in_rain`). | M3 skips the pawn salon and still reveals the repeated green doors on the second housed rib; M6 keeps the dry battery for the island searchlight (receiving stained photographs later by mail) while still dissolving every false door white; Visit 3 showing only the back-alley street keeps `solitary_back_alley`, and declining Visit 3 leaves `blank_apron` without blocking M8/M9. | **PASS** |
| 4 | **Pell** | M1 solo hand-mirror crossing earns Pell's whistle → M4 conveyor receipt exchange → M5 branch cuts in `violet > gold > silver` order isolate Pell strictly after result 3 and move her office chair to `platform_end` → M8 fourth light cuts the pool-drain choir, inner freight office stays opaque while Pell sends out the chosen wire-basket image → M9 Pell waits until the Mantis Stalker takes weight off the municipal dial before signing the duplicate receipt (`04:19`), and answers as Day 1 witness at `05:02`. | M1 standard two-bike crossing (no whistle), Visit 2 declined (no capsule lamp in M5), M5 reverse order (`silver > violet > gold`) without side job still isolates Pell strictly on result 3; M8 single surviving Node with roof reserve untouched preserves the opaque room; M9 leaves the girl's sleeve tent (`paper_tag_on_bell: false`) and still completes the weight-verified 04:19 signature. | **PASS** |
| 5 | **The price of the lesson** | M4 blank business card → M7 Film Club shelter for Number 18 (`number_18_choice: 'shelter'`) + clerks vote to keep their years and save Nim's thank-you tape → M8 Locker 82 crawl-through yields the torn piano recital program signed by Tack and leads to Pell's card-back answer ("A price for piano lessons") → M9 withholds the 3rd chime note until the Fracture unlocks all 3 notes and closes on Pell's solo keyboard lesson (`comm:score:glassbone-piano-lesson`). | M7 keeps the dark room private (`number_18_choice: 'privacy'`, rear-lane South token fallback) and bypassed `higher-lease-68` recovers at the Dead-Letter Office desk; M8 skips Locker 82 and still triggers the freight-office card-back exchange; both Signal Road lift options (`glassbone-lift-racks` and `glassbone-lift-charts`) close on the exact same piano-lesson epilogue hook. | **PASS** |

---

## 3. Mid-Campaign Saved Failure → Historical Replay → Resume & `#402` Handoff Parity

### Recovery Flow (`verifyGlassboneFailureReplayAndResume`)
1. Progressed fresh `CampaignProfileStore` through `glassbone-01`..`06`, Visit 1 (`over-mast-uncreased`), and Visit 2 (`towed-collector-and-paid`), reaching Chapter 7 standing plans (`T3`, `empwalker`, `emp_shockwave`).
2. Started `glassbone-07`, completed `glassbone-07:capture-signal-boxes`, captured checksummed `CampaignCheckpointBundle` at `glassbone-07:cp:three-signals-set`, saved into `CampaignCheckpointBundleStore` and profile `activeRun`, then forced derailment defeat (`engine.outcome === 'defeat'`) and marked interrupted. `resolveRestartOptions` returned `status: 'ok'`, offering both `last_viable_checkpoint` and `fresh_mission_restart`.
3. Replayed earlier completed `glassbone-02` under Chapter 2 historical limits (`chapterIndex: 2`, `maxYardTier: 1`, `restrictedComparedToStanding: true`), with Civilian Archive capped to Day 2 (`hiddenFutureEncounterCount: 5`) and duplicate M2 side-job reward blocked. Verified zero collateral mutation: M1–M6 remained completed, Visit 1 & Visit 2 choices remained intact, standing plans remained at Chapter 7, earlier M2/M5 story flags were not overwritten, and `glassbone-07`'s `activeRun` checkpoint stayed intact.
4. Restored `glassbone-07:cp:three-signals-set` with `isRetry: true` (`attemptNumber: 2`, Chapter 7 roster restored), completed `glassbone-07:stop-black-car` to `'victory'`, then finished Visit 3, `glassbone-08`, and `glassbone-09` through `endingUnlocked: true`.

### `#402` Joint Command Handoff Comparison (`compareGlassboneHandoffWithJointCommand`)
- **Single Physical Core**: `evaluateGlassbone09Mechanics` and `FractureStageController('glassbone')` both lock on `original-singularity-core` with skirmish socket bonuses disabled.
- **04:10 → 04:19 Relay Boundary**: Glassbone's `activeCommandLeg` (`04:10`, `glassbone-09`, `engineer` / `Prism Gyro-Node`, `A4`, `presentation: 'played_escort'`) hands directly into `otherLegDispatches[0]` (`04:19`, `chitin-09`, `droid` / `Mantis Stalker`, `E4`, `"Pell waits for the feet to close at the filter entrance"`), followed chronologically by Rustborn (`04:31`), Aurelia (`04:46`), and Ironbloom (`04:55`), all with `grantsRemoteSight: false`.
- **05:02 Joint White Line**: `acceptGateCall()` transfers control to the joint `K-9 Striker` at `C3` on the `55x50` Pentad Joint Yard (`activeCommandRoadName: 'The signal road'`, `E3`), greeted by Day 1 witness `Pell` with callsign `PRISM TACTICIAN`. Non-docking interactions (`inspect_passenger`, `select_clerk`) hold the Striker on the near side with zero timer and zero auto-dock; `issueExplicitDockOrder({ explicitReturnOrder: true })` runs all six Fracture stages cleanly, unlocking `chime:3note:fracture` strictly on stage 5 (`three_note_chime`) and shifting horizon `intact -> rising -> fractured`.

---

## 4. Route Evidence & Timing Observations: Smallest Surviving Force vs. Prepared Army

All 9 chapters were rehearsed with real authored 25-cell maps (`buildAuthoredMissionMap`), geometry-scaled movement/hold ticks across each mission's footprint, and strict repeat-hash checks for both **smallest surviving force** (`minimum_surviving`, 50% lead HP, 25% starting economy, no side-job detour) and **prepared army** (`standard`, full authored detachment + chapter-legal standing reinforcements, 100% economy, side-job included). Every run reached `victory` with `0` diagnostics errors, `0` future-plan leaks, and `100%` mandatory objective reachability.

| Mission & Sheet | Sheet Window | Smallest Surviving Force (`minimum_surviving`) | Prepared Army (`standard`) | Rehearsal Delta | Route & Timing Notes |
| --- | --- | --- | --- | --- | --- |
| `glassbone-01` · [01.md](../operations/glassbone/01.md) | 8–12 min | 1 unit (0/0), **320 ticks (15.50s)**, 6/6 reach, cov 0.257, `#1292ab8e5e79e04f` | 2 units (0/0), **196 ticks (9.30s)**, 6/6 reach, cov 0.257, `#e390c829c797390c` | +6.20s | Solo hand-mirror relay (`B5 -> D4`) clears the 5×30s lamp window on one damaged Delta-Bike; prepared pair adds Salt Alley intact pressing. |
| `glassbone-02` · [02.md](../operations/glassbone/02.md) | 16–21 min | 1 unit (625/0), **342 ticks (16.60s)**, 7/7 reach, cov 0.152, `#3fc360cd9eeb7fbc` | 5 units (2500/0), **191 ticks (9.05s)**, 7/7 reach, cov 0.181, `#f82ae0ec1c9a8896` | +7.55s | Minimum hover staffing holds 2 of 3 dawn pharmacies across the 90s Pink Landing surge; prepared pairs also complete Rill's silent bottle match. |
| `glassbone-03` · [03.md](../operations/glassbone/03.md) | 21–28 min | 1 unit (975/75), **516 ticks (25.30s)**, 7/7 reach, cov 0.072, `#6a68bfd8cfc3f901` | 5 units (3900/300), **275 ticks (13.25s)**, 7/7 reach, cov 0.072, `#ec93c9e02904cd2a` | +12.05s | Single surviving runner recovers two late lots via intercept/mixed mode and lifts the research deadline; prepared force buys early lots via Salvage Relays. |
| `glassbone-04` · [04.md](../operations/glassbone/04.md) | 18–24 min | 1 unit (825/190), **452 ticks (22.10s)**, 6/6 reach, cov 0.116, `#87a6b8bed0a9cb4c` | 9 units (3300/760), **233 ticks (11.15s)**, 6/6 reach, cov 0.116, `#4ef922aee3ac75ab` | +10.95s | Damaged runner recovers a missed 12s contact print on lap 2 and clears the yellow rail strip before VOID; prepared wing uses the Ghost Railway queue bypass. |
| `glassbone-05` · [05.md](../operations/glassbone/05.md) | 26–35 min | 1 unit (1350/325), **452 ticks (22.10s)**, 6/6 reach, cov 0.064, `#b654d1b118e645b7` | 7 units (5400/1300), **232 ticks (11.10s)**, 6/6 reach, cov 0.076, `#b537d58dbe6a253c` | +11.00s | Minimal surviving detachment guides one volunteer per branch along lit plinths; prepared army pairs chosen doctrine with the capsule-alley pebble errand. |
| `glassbone-06` · [06.md](../operations/glassbone/06.md) | 23–30 min | 1 unit (1125/300), **527 ticks (25.85s)**, 7/7 reach, cov 0.071, `#4ff13b5edb6642d3` | 7 units (4500/1200), **265 ticks (12.75s)**, 7/7 reach, cov 0.082, `#955550533ddbcfd2` | +13.10s | Cracked-lens Refraction Dart sounds all 3 genuine submerged eyes and outruns the seizure launch; prepared fleet stages a Cloaked Shard-Cache on Car Park island. |
| `glassbone-07` · [07.md](../operations/glassbone/07.md) | 28–34 min | 1 unit (1425/425), **405 ticks (19.75s)**, 7/7 reach, cov 0.055, `#32628c2405b7d2ae` | 13 units (5700/1700), **255 ticks (12.25s)**, 7/7 reach, cov 0.064, `#24030045c0b1f244` | +7.50s | Smallest squad captures South/East/High boxes sequentially for lap-3 wash-siding diversion; prepared army screens rear-lane drones off-rail with Halo Null-Stalkers. |
| `glassbone-08` · [08.md](../operations/glassbone/08.md) | 16–23 min | 2 units (0/0), **334 ticks (16.20s)**, 7/7 reach, cov 0.174, `#c8ea38eecc234f6b` | 9 units (0/0), **204 ticks (9.70s)**, 7/7 reach, cov 0.174, `#b65e21cc9a71a1d1` | +6.50s | Single surviving Gyro-Node + Pell illuminates all four spiral flights with roof reserves untouched; prepared detachment completes Veil Manta jumps before storm closure. |
| `glassbone-09` · [09.md](../operations/glassbone/09.md) | 25–32 min | 1 unit (1525/412), **595 ticks (29.25s)**, 8/8 reach, cov 0.104, `#e4fe4ecec679e213` | 13 units (6100/1650), **294 ticks (14.20s)**, 8/8 reach, cov 0.119, `#241ec435a27e9efb` | +15.05s | Minimum force opens all three shutters from behind and hands the Bell to Chitin's Mantis Stalker at `E4`; prepared force splits Obsidian Wraith beams down opened bays. |

---

## 5. Approved Mission Prose Adjustments

**Zero prose edits were required across `docs/campaign/operations/glassbone/01.md`–`09.md` or `home.md`.** Every authored safeguard already documented in the linked mission sheets passed deterministic verification under both smallest-surviving-force and prepared-army conditions:

- **[01.md](../operations/glassbone/01.md)**: Solo hand-mirror crossing from B5 to D4, yellow-to-blue dropped packet recovery on standable pavement, and rescue-preserving intact/warped wax pressings.
- **[02.md](../operations/glassbone/02.md)**: Hover Skimmer traversal over the 90s Pink Landing flood (with Gentle preserving the cart bridge), dawn win with two staffed counters, and loan-bike-unused completion.
- **[03.md](../operations/glassbone/03.md)**: Deadline lift upon securing two rib racks (purchase, intercept, or mixed), late Lot 4 recovery, and hooded bike gallery escort.
- **[04.md](../operations/glassbone/04.md)**: Missed 12-second Records contact print recoverable on the next lap without escalation beyond a second patrol, plus clear-track VOID rule and Ironbloom Day 5 shared horn/receipt parity.
- **[05.md](../operations/glassbone/05.md)**: Any branch cut order (`violet/gold/silver` or `silver/violet/gold`) isolating Pell strictly on the third result, with lit optical plinth guidance viable without combat escorts.
- **[06.md](../operations/glassbone/06.md)**: Floating optical case recovery on tile-ramp loss, three genuine submerged eyes vs. blind counterfeit walls, and keep-battery mail fallback.
- **[07.md](../operations/glassbone/07.md)**: Three-pass 90-second diversion timetable, explicit rail-derailment danger ring for Phase-Null Pulse, and both Film Club shelter / privacy-token fallbacks preserving Nim's tape.
- **[08.md](../operations/glassbone/08.md)**: Single-Node completion with roof reserves left untouched, safe Veil Manta storm offload with zero critical loss, and opaque inner freight room.
- **[09.md](../operations/glassbone/09.md)**: Three shutters openable from either side, threshold drop recovery at B4/C4/D4, ordinary-droid-only overhead platform rejecting the Bell, zero infinite spawns after door 3, and weight-verified 04:19 Mantis Stalker receipt signature.
