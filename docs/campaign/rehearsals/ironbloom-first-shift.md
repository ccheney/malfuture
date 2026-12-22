# Ironbloom First Shift — End-to-End Rehearsal & Tuning Log (Issue #401)

[The Last District](../README.md) · [Ironbloom Syndicate](../ironbloom.md) · [Progression](../progression.md) · [Art Kit](../art-kit.md)

Source sheets audited:

- [`docs/campaign/operations/ironbloom/01.md`](../operations/ironbloom/01.md) — *Six minutes past* (Triad Foundry · 60 × 55)
- [`docs/campaign/operations/ironbloom/home.md`](../operations/ironbloom/home.md) — *The time office* (Visit 1: *A hat going the wrong way* · 48 × 44)
- [`docs/campaign/operations/ironbloom/02.md`](../operations/ironbloom/02.md) — *Keeping heat* (Number Two Works · 80 × 65)
- [`docs/campaign/progression.md`](../progression.md) — Chapter 1 → Chapter 2 standing plan progression
- [`docs/campaign/art-kit.md`](../art-kit.md) — Intact Vesper horizon & three camera height presets (`low: 24`, `mid: 48`, `high: 88`)

Rehearsal orchestrator & automated suite:

- Orchestrator: [`src/game/campaign/rehearsal/ironbloomFirstShift.ts`](../../../src/game/campaign/rehearsal/ironbloomFirstShift.ts)
- End-to-end tests: [`tests/campaignFirstShiftRehearsal.test.ts`](../../../tests/campaignFirstShiftRehearsal.test.ts)

---

## 1. Acceptance Matrix

| Acceptance Check | Route / Mode Exercised | Verified Outcome |
| --- | --- | --- |
| Clean profile → Menu → Film → Broadcast 1 → M1 → Time Office Visit 1 → M2 | `IRONBLOOM_FIRST_SHIFT_PRESETS.fullBeginner` + `FrontCampaignController` + `CampaignBroadcastStage` | **PASS** — 5 commands fresh, Ironbloom marked gentlest start, intact Vesper horizon, 2-note Ironbloom chime only, M1 zero production, both buses rescued through Gate 47, Visit 1 hat placed on M2 flywheel guard, M2 opens with precisely Chapter 2 earned plans, byte-deterministic `journeyStateHash`. |
| No-lunch, no-home variant (direct departure & declined office) | `noLunchDirectDeparture` (`homeVisitMode: 'skip_direct'`) & `noLunchDeclinedHome` (`homeVisitMode: 'decline_at_office'`) | **PASS** — M1 finishes without dinner tins (`laundryGatePreopenedTomorrow: false`); player launches M2 directly via `CONTINUE · CHAPTER 2` (or declines at the Freight Lift); M2 is 100% winnable with exact Chapter 2 plans, bare flywheel guard (`none`), shut laundry gate, zero unseen actor leaks, and zero Ch 3+ leaks. |
| Restore before the cast (`ironbloom-02:cp:assembly-ready`) | `rehearsePreCastCheckpointRestore` (`bed_cold` & `yard_lost`) + real `Simulation` round-trip | **PASS** — Checksummed `#334` `CampaignCheckpointBundle` preserves pre-cast witnesses (`disc:m2:b3-foreman-chalkboard`, `disc:m2:e4-refuge-scale-94`), clears post-cast-only witness (`disc:m2:e5-memorial-enamel`) until re-witnessed, locks one-time bath reward (`ironbloom-02:reward:bath-water-bonus`) against duplicate payout (`reward.blocked_duplicate`), preserves Chapter 2 roster policy, and replays to a bit-identical state hash (`zeroStateHashDrift: true`). |
| Silent run (`soundDisabled: true`) | `IRONBLOOM_FIRST_SHIFT_PRESETS.silentBeginner` + live FoW-gated `CampaignHudController` | **PASS** — 100% decision parity across Opening Film, Broadcast 1, M1, Visit 1, and M2 via verbatim subtitles, `[Sound: ...]` descriptions, and visual cues (paired bus horns without departure chime, cooling-steel rail shiver, C3 crane jam); unseen fog actors leak zero captions. |
| Keyboard-only run | `FrontMenuController`, `FrontCampaignController`, `CampaignBroadcastStage`, `CampaignHudController` (M1 & M2) | **PASS** — Full traversal using only `Arrow*`, `Home`, `Tab`/`Shift+Tab`, `Space`, `Enter`, `B`, and `Escape` with verified roving tabindex, modal focus traps, and exact focus restoration on dismiss. |
| Small (`980×640`) & large (`1920×1080`) HUD, intact horizon & camera | `resolveHorizonPassPlan`, `buildLivingSurfaceMesh`, `RTSCamera`, `computeUiScale` | **PASS** — Intact horizon disables starfield/worldRim/homeworld/orbitalIslands across M1, Home, and M2 while leaving skirmish fractured untouched; `low: 24`, `mid: 48`, `high: 88` camera presets project/unproject cleanly with monotonic frustum growth; zero HUD overlap with top bar, right sidebar/minimap, or bottom command dock at both viewports. |

---

## 2. Clean Profile Beginner Journey & Chapter Plan Boundary

### Stage Progression Trace

1. **Fresh Empty Profile (`#331`, `#336`)**:
   - `createFreshCampaignProfileStore` initializes all five commands isolated.
   - `FrontCampaignController` renders all five portraits, highlights Ironbloom as `GENTLEST START`, sets primary CTA to `START COMMAND` (`mode: 'start_fresh'`, `scenarioId: 'ironbloom-01'`), and hides all locked chapters (`ironbloom-02..09`), home visits (`ironbloom-visit-1..3`), and Last Lift details.
2. **Opening Film & Broadcast 1 (`#343`)**:
   - *Opening film · The Number Nine* and *The missing note · Before the first field order* play strictly under `horizonState: 'intact'` (`data-horizon="intact"`).
   - Ironbloom receives the 2-note foundry casting cue (`chime:2note:ironbloom`, `chimeNoteCount: 2`). Zero references to the 3-note Fracture chime (`FORBIDDEN_EARLY_CHIME_CUE_ID`) appear in any beat.
   - Skipping either piece leaves an identical `BroadcastBriefingRecord` in the Briefing Book; replaying blocks duplicate order dispatch (`idempotentReplayBlockedDuplicates >= 1`).
3. **Ironbloom 01 — *Six minutes past* (`#356`)**:
   - Chapter 1 roster policy (`detachmentOnly: true`) enforces **zero production tabs** (`visibleTabs: []`, `maxYardTier: 0`) and rejects unauthorized building/training commands (`ZERO_BASE_MODE`).
   - Three K-9 Strikers and one Cybertruck spawn at `B2`. The Cybertruck is blocked under the `B5` soup kitchen awning (`CARGO_VEHICLE_TOO_TALL`), keeping steel dinner-tin deliveries a Striker job.
   - Completing two dinner-tin deliveries lowers the `B4–C4` clothesline shortcut, awards the Nano-Repair Kit, and sets `laundryGatePreopenedTomorrow: true`. Following the recorded `"set it down"` third-door picker to `E2` rolls out the spare wheel.
   - May (`B3`) and Brother (`D4`, 8-second Tack rim repair hold) both cross Gate 47 (`B1`). Paired horns fit like an old radio signature and never play the departure chime (`playsDepartureChime: false`).
4. **Time Office Visit 1 — *A hat going the wrong way* (`#351`)**:
   - Persisting M1 victory unlocks `ironbloom-visit-1` (`available`) and `ironbloom-02` while leaving Visit 2/3 and M3..M9 hidden on the Command Desk.
   - Fixed Time Office landmarks stay anchored (`highHopperStool: C3`, `blueTimeRack: B2`, `freightLift: C1`).
   - All three endings carry cleanly into Ironbloom 02's nearest flywheel guard:
     - `return-to-clerk` → `folded_newspaper` (clerk catches bus; copper engine saved)
     - `press-hook` → `duty_felt_hat` + `bootInvoicePending: true`
     - `canteen-singer` → `canteen_ribbon_hat` (copper engine saved)
   - Direct departure from the Command Desk (`skip_direct`) or Freight Lift (`decline_at_office`) bypasses the visit cleanly with `homeVisitHat: 'none'`.
5. **Ironbloom 02 — *Keeping heat* (`#357`)**:
   - Entering Chapter 2 grants **precisely** the earned Chapter 2 plans verified by `verifyChapter2EarnedPlansStrict`:

| Category | Chapter 1 (`ironbloom-01`) | Chapter 2 (`ironbloom-02`) | Strictly Hidden / Rejected (Ch 3+) |
| --- | --- | --- | --- |
| `maxYardTier` | `0` | `1` | Tiers 2–4 |
| Earned Buildings | `[]` | `yard` (on-site), `power`, `refinery`, `droidbay` | `extractor`, `factory`, `wall`, `wallgate`, `turret`, `radar`, `tech` |
| Buildable Structures | `[]` | `power`, `refinery`, `droidbay` | All Ch 3+ structures |
| Earned Units | `[]` | `harvester` (refinery-paired / shift-spare), `droid` | `salvager`, `scout`, `tank`, `towrig`, `engineer`, `rocket` |
| Trainable Units | `[]` | `droid` (visible normal cost: `180 cr`) | `harvester` (requires Ch 3 `factory`), all Ch 3+ units |
| Visible HUD Tabs | `[]` | `['structures', 'droids']` | `vehicles`, `research` |
| Research / Doctrines / Directives / Powers | `[]` | `[]` | `upg_wall_t2`, doctrines, directives, powers |

---

## 3. Pre-Cast Checkpoint Restore Audit (`#334`)

Checkpoint tested: `ironbloom-02:cp:assembly-ready` (saved strictly before irreversible event `ironbloom-02:evt:casting-cooling-start`).

- **Before capture**: Phase 1 *Punch in* completed, *Two baths* completed once (`ironbloom-02:reward:bath-water-bonus` paid once), and two pre-cast local discoveries witnessed (`disc:m2:b3-foreman-chalkboard`, `disc:m2:e4-refuge-scale-94`), leaving `disc:m2:e5-memorial-enamel` and `disc:m2:d5-canteen-order-book` unwitnessed.
- **Defeat & restore**: Verified across both authored defeat paths (`campaign_defeat:casting_bed_cold` and `campaign_defeat:foundry_yard_lost`) plus a full `Simulation` + `serializeCampaignCheckpointBundle` / `restoreCampaignCheckpointBundle` round-trip.
- **Post-restore invariants**:
  - `resolveRestartOptions` surfaces `['last_viable_checkpoint', 'fresh_mission_restart']`.
  - Pre-cast witnesses survive intact; post-cast-only witness (`disc:m2:e5-memorial-enamel`) is cleared back to unwitnessed until encountered again.
  - Re-triggering `reward.grant` for `ironbloom-02:reward:bath-water-bonus` after restore emits `reward.blocked_duplicate` and keeps `paidRewardIds` length strictly `1`.
  - Double-submitting victory into `CampaignProfileStore` blocks duplicate reward payout (`blockedDuplicateSideJobRewardIds`) and keeps all four witnessed discoveries strictly unique (`profileDiscoveryCount === 4`).
  - Restoring the serialized bundle twice into clean harnesses and replaying the identical post-cast raid/witness sequence yields bit-identical canonical state hashes (`zeroStateHashDrift: true`).

---

## 4. Silent Run (`soundDisabled: true`) & Caption Parity

Every decision-critical audio event across the first shift has a verified non-audio caption and/or world visual equivalent:

| Stage | Audio Event (Source Sheet) | Verified Silent Caption / Visual Equivalent |
| --- | --- | --- |
| Opening Film | Number Nine 2-note chime & ocean answer | `[Sound: The Number Nine rings twice ... deep under the ocean, something very big rings back; the third note never sounds.]` |
| Broadcast 1 | Ironbloom 2-note foundry pitch | `[Chime — 2 notes, Ironbloom Syndicate] Heard through foundry iron as the true pitch of a sound casting, stopping before the third tone.` |
| Ironbloom 01 | Gate 47 clock opening | `[Clock jaws open · cloth cap] Bell hammer strikes through steel floor; camera exits Gate 47 dial.` |
| Ironbloom 01 | May's bass horn + Brother's thin horn | `[Paired bus horns — no departure chime] May's low lamp-pulse answers Brother's thin alternating headlight flash.` |
| Ironbloom 01 | First horn steam vent (`D1`) | `[Cosmetic steam vent] Waving mechanic and pulsing road chevrons mark Parade road resumption.` |
| Ironbloom 01 | Tack 8s rim repair hammer | `[Steel-floor hammer · 8s] Jack folds step-by-step in time with sparks beneath Brother's rim.` |
| Time Office V1 | Floor slats, tractor horn, Em's note | `[Floor slats ring]`, `[Tractor horn] Horn pulse scatters pale ash moths off the felt hat`, verbatim Em stitched note. |
| Ironbloom 02 | Power-on & Overpressure flywheels | Crane pivots to B4 haul lane; boosted vs unboosted flywheel speeds differ visibly; chosen Visit 1 hat rides nearest guard. |
| Ironbloom 02 | Second whistle & C3 crane jam | Public PA caption for D2 repossession cart; `[Overhead crane jammed · C3]` boom halts mid-swing (blocks vehicles, allows single-file droids). |
| Ironbloom 02 | Cooling steel ticks (`02.md`) | `[Cooling steel tick] Shiver along the rail ripples visibly beside both pits as the mold cools and surviving runners pause.` |
| FoW Boundary | Unseen raiders behind fog | Zero live captions or Audio Log entries leak for contacts outside allied sight (`projectCampaignCaptionObservation`). |

---

## 5. Keyboard-Only Traversal & Focus Restoration

Verified end-to-end with zero pointer clicks across all six surfaces (`IRONBLOOM_FIRST_SHIFT_KEYBOARD_STEPS`):

1. **Main Menu → Command Desk**: `ArrowUp` focuses `#btn-front-campaign`; opening lands focus on Ironbloom card (`tabIndex: 0`); `ArrowDown`/`Home` roves cards; `Enter` jumps focus to `START COMMAND`; `ArrowRight`/`ArrowLeft` switches difficulty; `Escape` closes desk and restores focus to `#btn-front-campaign`.
2. **Broadcast Stage**: `Space` pauses/resumes; `Escape` closes open transcript drawer first, skips playback to identical mandatory briefing card second, and closes stage third.
3. **Pre-Play Briefing Modal**: Focus lands on `DEPLOY`; `Tab`/`Shift+Tab` wraps strictly inside modal; `Escape` deploys, unpauses `CampaignScenarioEngine`, and moves focus to Briefing Book toggle (`btnBookToggle`).
4. **Live HUD & Briefing Book Drawer**: `B` opens drawer focused on `#chud-tab-orders`; `ArrowRight`/`Home` roves `Orders → Discoveries → Audio Log`; `Tab` stays trapped inside drawer; `Escape` closes drawer and restores focus to `btnBookToggle`.
5. **Defeat Retry Modal**: Opens with focus on `btnRetryCheckpoint`; `Tab` cycles `Retry Checkpoint → Fresh Restart → Command Desk → Retry Checkpoint`; retrying returns to live HUD with focus restored to `btnBookToggle`.
6. **Victory Debrief Modal**: Opens with focus on `btnDebriefProceed`; `Tab` cycles `Proceed → Command Desk → Replay Mission → Proceed`; `Escape` focuses `btnDebriefDesk`.

---

## 6. Small (`980×640`) & Large (`1920×1080`) HUD, Horizon & Camera Checks

### Intact Horizon Pass Verification (`#345`)

| Map | Mode | `drawSpaceSky` | `drawWorldRim` | `drawHomeworld` | `drawOrbitalIslands` | `drawLivingSurface` | `drawAtmosphericSkyDome` | Skirt Meshes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ironbloom 01 (`60×55`) | `intact` | `false` | `false` | `false` | `false` | `true` | `true` | Skyline, steam plumes, rail spans (0 rising slabs/fissures) |
| Time Office (`48×44`) | `intact` | `false` | `false` | `false` | `false` | `true` | `true` | Skyline, steam plumes, rail spans (0 rising slabs/fissures) |
| Ironbloom 02 (`80×65`) | `intact` | `false` | `false` | `false` | `false` | `true` | `true` | Skyline, steam plumes, rail spans (0 rising slabs/fissures) |
| Skirmish (`rustbasin`) | `fractured` | `true` | `true` | `true` | `true` | `false` | `false` | Untouched skirmish orbital view |

### Camera Height Presets (`RTSCamera` + `CAMPAIGN_CAMERA_HEIGHTS`)

- Presets confirmed at `low = 24`, `mid = 48`, `high = 88` (`pitch = 48°`, `yaw = 45°`, `fov = 34°`).
- Across both `980×640` and `1920×1080`, every key anchor (`M1: B1/B2/B3/D4`, `Home: C1/B2/C3`, `M2: C4/B3/C3/D3`) projects cleanly to viewport center (`|Δpx| < 1.5`), unprojects back to ground XZ within `< 0.1 wu`, and grows frustum ground coverage monotonically `low < mid < high`.

### Virtual-Viewport HUD Clearance (`computeUiScale` + `styles/hud/*.css`)

| Viewport | Auto Scale (`--hud-scale`) | Virtual Space (`--ui-vw × --ui-vh`) | `.chud-rail` Box | `.chud-caption-strip` Box | `.chud-book-drawer` Box | Clearance vs `#tactical-strip` / `#command-sidebar` / `.tactical-dock` |
| --- | --- | --- | --- | --- | --- | --- |
| Small `980×640` | `0.681` | `1439.06 × 939.79` | `[12, 88]–[276, 819.79]` | `[489.53, 747.79]–[949.53, 839.79]` | `[12, 68]–[392, 831.79]` | **0 overlaps** (`28px` below top bar, `189.5px+` left of sidebar/minimap, `4px+` above command dock) |
| Large `1920×1080` | `1.200` | `1600.00 × 900.00` | `[12, 100]–[308, 756.00]` | `[530.00, 700.00]–[1070.00, 792.00]` | `[12, 68]–[452, 792.00]` | **0 overlaps** (`40px` below top bar, `230px+` left of sidebar/minimap, `12px+` above command dock) |

Cyan fills across `campaignHud.css` and `frontMenu.css` enforce `#06121a` foreground ink, and direct-DOM live HUD stays free of instructional copy, `READY` states, and build/transport jargon.

---

## 7. Tuning Decisions Logged Against Source Sheets

| ID | Source Anchor | Observed Behavior & Tuning Decision | Rationale & Verification |
| --- | --- | --- | --- |
| `TD-01` | `ironbloom/01.md` (*The pit*) | Kept Tack's 8-second rim repair hold (`tack-rim-repair`) on `onVacated: 'pause'` and `onContested: 'pause'` with zero decay. | Matches prose ("Moving away pauses him. He doesn't mind") so beginners pulling a Striker back to dodge a cutter never lose partial repair progress. Verified in `mission01.ts` (`pauseTackRepairMidway: true`). |
| `TD-02` | `ironbloom/01.md` (*Find a driver*, *Rehearsal*) | Anchored `ironbloom-01:cp:first-driver` on whichever bus is contacted first (`may-layby` OR `brother-pit`) and swapped dialogue via `lineVersionWhenPresent`. | Prevents forced backtracking when a player scouts D4 before B3 (`noRetraceRequired: true`) and preserves both single-droid and truck-only exits through Gate 47. |
| `TD-03` | `ironbloom/01.md` (*Lunch for the downhill gang*) | Kept Cybertruck height class `'tall'` (`CARGO_VEHICLE_TOO_TALL` under `B5` awning) while allowing one Striker to run all trips and requiring only 2 tins to drop `B4–C4`. | Honors the physical awning gag without soft-locking if the kitchen thief steals a tin at the third door or only one Striker survives. |
| `TD-04` | `ironbloom/home.md` (*The time office*) | Separated direct M2 launch (`CONTINUE · CHAPTER 2`) from optional Visit 1 (`VISIT HOME · A hat going the wrong way`) on the Command Desk while keeping Freight Lift `C1` open immediately inside the yard. | Honors "Departing for the next battle is possible from the start of every visit" for both players who skip the office entirely (`skip_direct`) and players who step in and leave immediately (`decline_at_office`). |
| `TD-05` | `ironbloom/02.md` (*The spoon*), `progression.md` | Verified starter budget `2,500 cr` + prepaid Blast-Stack Turbine (`0 cr`) - Smelter Refinery (`2,000 cr`) + first-harvest wages (`+1,500 cr`) - UGV Assembly Bunker (`900 cr`) - 4 × K-9 Strikers (`720 cr`) leaves **`380 cr`** spare buffer in either `power_first` or `refinery_first` order. | Leaves enough credits for **2 immediate replacement K-9 Strikers** (`180 cr` visible normal cost) during the final staggered crane-jam raid, matching "can afford both and replace a lost escort" and "Keep a replacement on the floor". |
| `TD-06` | `ironbloom/02.md` (*Six minutes of orange*, *Retry*) | Kept standard/hard bed heat window at `60s` (`30s` hot→dull, `30s` dull→cold), gentle at `90s`, and recovery rate at `2×` drain (`+2s/s` manned), with `ironbloom-02:cp:assembly-ready` saved immediately after the guard reaches `C3` and strictly before raids/cooling start. | Guarantees a `10s` unspotted sample-theft distraction restores in `5s` without unfair failure, and ensures checkpoint retries never replay Phase 1 setup or double-pay the *Two baths* favor. |
| `TD-07` | `progression.md` (*What carries forward*), `ironbloom/02.md` | Kept `harvester` as a refinery-paired / shift-spare unit in Chapter 2 earned plans while keeping `vehicles` tab and `factory` hidden until Chapter 3. | Prevents Chapter 3 vehicle-tab spoilers while still reissuing a lost first Furnace Hauler once on a quiet road via `dispatchShiftSpare(..., { grantsProductionPlan: false })`. |
| `TD-08` | `campaignHud.css` (`@media (max-height: 760px)`), `uiScale.ts` | Retained `bottom: 100px` on `.chud-caption-strip` under `980×640` auto-scale (`effectiveScale = 0.681`, virtual `1439.06 × 939.79`). | Clears the `84px` bottom `.tactical-dock` (`bottom: 12px` → top edge `96px`) by `4px` vertically and `#command-sidebar` by `189.5px` horizontally; watch-item for future polish: bumping `bottom: 100px` → `104px` on `max-height: 760px` would give extra vertical breathing room if captions expand to 3 stacked rows. |
