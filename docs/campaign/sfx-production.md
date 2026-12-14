# Campaign Effects & Ambient Recordings Production Ledger · The Last District

[Audio cue sheet](audio-cue-sheet.md) · [Battlefield audio](../battlefield-audio.md) · [Field guide](operations/field-guide.md) · Issue `#347`

This ledger documents the shared campaign SFX and ambient library produced for **MALFUTURE: The Last District** using **ElevenLabs MCP** (`eleven_text_to_sound_v2`). Every file is trimmed, loudness-leveled to EBU R128 category budgets with zero clipping, crossfade-looped where ambient, tagged with pitch/viewpoint variants, paired with visible silent-play equivalents, and packaged as compact 128 kbps / 44.1 kHz stereo MP3 files under [assets/sfx/campaign/](../../assets/sfx/campaign/).

- **Catalog contract**: [sfxCatalog.ts](../../src/engine/campaign/sfxCatalog.ts) (40 cue entries covering all 29 `#347` commissions, 5 shared interactive/Core/weather/witness cues, and all 6 finalized departure chimes; 45 packaged MP3 files totaling **3.9 MB**)
- **Runtime router**: [sfxController.ts](../../src/engine/campaign/sfxController.ts) (spatial range & FoW occlusion, urgent-order interruption, reveal silence + Fracture gate, busy-map concurrency shedding)
- **Machine-readable provenance**: [provenance.json](../../assets/sfx/campaign/provenance.json)
- **Automated verification**: [campaignSfx.test.ts](../../tests/campaignSfx.test.ts)

---

## 1. ElevenLabs MCP Credit Accounting

- **Flow ID**: `8I0ZKljx2eMMrP8L69N5` (`model_id: "eleven_text_to_sound_v2"`, `generations_count: 1` on every node)
- **Account meter before `#347`**: `59,278 / 85,216` characters used (`25,938` remaining)
- **Account meter after `#347`**: `59,582 / 85,216` characters used (`25,634` remaining)
- **Net ElevenLabs credits spent on `#347`**: **304 credits** (line-item sum `305.83` across **34 new ElevenLabs SFX masters**, well below the 3,500-credit cap; **25,634 credits preserved** for `#348` campaign cast voices)
- **Inherited `#328` ElevenLabs masters packaged at 0 extra credits**: Vesper wet street loop (`DAfZ7xxseC71xW6ATtCJ`), cast-bronze civic bell (`Wf4jFCiNJT6t7NSrb6vB`), forged-steel rim (`iXgPiZq1bTRhtaJVaqMA`).

---

## 2. Acoustic Viewpoint Comparisons

### Quarry Whistle — Three Viewpoints from One Identical Master (`ironbloom/06.md` ↔ `chitin/06.md`)

Shared ElevenLabs master: `elevenlabs:8I0ZKljx2eMMrP8L69N5:wiTECQYTmIb2vTk1dR5V` (two identical compressed-air subsidence blasts).

| Viewpoint & Scene | Packaged File | Integrated LUFS | True Peak | Spectral Centroid | Low (<450 Hz) | Tel Mid (340–2450 Hz) | High (>1.8 kHz) | High-Band Energy | Onset Delay | Direct / Tail | Crest Factor |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **North Quarry Crane Hook** (`ironbloom/06.md`, near-field open air) | `quarry_whistle_hook.mp3` | -17 LUFS | -11.7 dBFS | **3072 Hz** | 0% | 99.1% | 0.9% | 8.87 dB | 32.8 ms | -5.12 dB | 14.07 dB |
| **South Scale Camera** (`ironbloom/06.md`, underwater hydrophone) | `quarry_whistle_underwater.mp3` | -20 LUFS | -11.8 dBFS | **701 Hz** | 2.5% | 97.9% | 0% | -28.49 dB | 73.5 ms | -2.96 dB | 16.24 dB |
| **Fish-Market Switchboard** (`chitin/06.md`, polar-sea cable line) | `quarry_whistle_switchboard.mp3` | -19.1 LUFS | -14.2 dBFS | **1092 Hz** | 0% | 99.9% | 0.1% | 1 dB | **182.7 ms** | -4.01 dB | 11.88 dB |

- **Measured deltas**: Centroid drops **2371 Hz** from crane hook to underwater hydrophone and **1980 Hz** into the switchboard carbon-mic bandpass; high-frequency energy (>1.8 kHz) drops **37.36 dB** underwater; polar-sea switchboard arrival trails the hook by **+149.9 ms**; underwater integrated loudness sits **−3 LU** below the hook.

### Both Recordings of the Press from Different Viewpoints

#### A. Deed-Office Impact Printing Press (`aurelia/04.md` Upper Road ↔ `rustborn/04.md` Lower Free Span)

Shared ElevenLabs master: `elevenlabs:8I0ZKljx2eMMrP8L69N5:fKkalTZ5rubfcf1UvGo2` (continuous deed-office impact printer).

| Viewpoint & Scene | Packaged File | Integrated LUFS | True Peak | Spectral Centroid | Low (<450 Hz) | High (>1.8 kHz) | High-Band Energy | Crest Factor |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Upper Road Footplate (Close)** (`aurelia/04.md`) | `press_upper_deck_close.mp3` | -17.5 LUFS | -1.9 dBFS | **5237 Hz** | 0.1% | **62.2%** | 34.51 dB | 20.59 dB |
| **Lower Free Span (Under Two Floors of Concrete)** (`rustborn/04.md`) | `press_under_concrete.mp3` | -20.9 LUFS | -5.2 dBFS | **1041 Hz** | 4.6% | **1%** | 16.23 dB | 18.85 dB |

- **Measured deltas**: Two floors of reinforced concrete drop the spectral centroid by **4196 Hz**, attenuate >1.8 kHz metallic hammer energy by **18.28 dB**, soften transient crest factor by **1.74 dB**, and lower integrated loudness by **3.4 LU**.

#### B. Glassbone Ironing Shop Hot Press (`glassbone/home.md` — Dry Standby vs Wet Shirt Steam)

| Press State | Packaged File | Integrated LUFS | True Peak | Spectral Centroid | Low (<450 Hz) | High (>1.8 kHz) | Loop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| **Before Wet Shirt (Dry Standby Room Tone)** | `glassbone_hot_press_dry.mp3` | -24.9 LUFS | -13.4 dBFS | 2445 Hz | 93.6% | 1.3% | Seamless (0.4s xf) |
| **After Wet Shirt Drops Under Press** | `glassbone_hot_press_wet_shirt.mp3` | -19.9 LUFS | -6.1 dBFS | 7568 Hz | 0.3% | 98.2% | One-shot |

- **Measured deltas**: Clamping a wet cotton shirt raises integrated loudness by **+5 LU** and shifts spectral centroid up by **+5123 Hz** as dense steam fills the high band.

#### C. Wet Courier Parcel Ring Variants (`field-guide.md` — Rain Pavement vs Submerged Drain)

Shared ElevenLabs master: `elevenlabs:8I0ZKljx2eMMrP8L69N5:93uJmZRJAB7MYa8H8crm`.

| Variant | Packaged File | Integrated LUFS | True Peak | Spectral Centroid | High (>1.8 kHz) | High-Band Drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **Rain-Soaked Pavement** | `wet_parcel_ring.mp3` | -17.7 LUFS | -2.2 dBFS | 7209 Hz | 92.7% | Baseline |
| **Submerged Canal / Drain** | `wet_parcel_ring_submerged.mp3` | -20.7 LUFS | -2.9 dBFS | 1911 Hz | 4.4% | **−13.02 dB** |

---

## 3. Paired Visual Equivalents & Silent-Play Accessibility

Every critical cue (`critical: true`) in [sfxCatalog.ts](../../src/engine/campaign/sfxCatalog.ts) pairs its audio trigger with a deterministic `visibleEquivalent` and a plain `captionFallback` so a completely silent playthrough retains 100% of tactical and narrative evidence. Visual tells obey the exact same Fog-of-War visibility rules as audio: `sight_required` cues never emit a visual tell when fogged.

| Cue ID | Domain | Visual Equivalent Kind | World Signal & Silent-Play Evidence | Reveal Safe? |
| --- | --- | --- | --- | --- |
| `comm:sfx:quarry-whistle-dual-mic` | Machinery | `steam_plume` | Paired double steam jets over north hook + red south scale needle dip. | No |
| `comm:sfx:rolling-mill-whistle-cut` | Machinery | `steam_plume` | Vertical steam jet shears off flat as yellow barriers fold and rollers halt. | No |
| `comm:sfx:foundry-gate-brakes-chalk` | Machinery | `gate_clearance_strobe` | Chalk dust puffs + amber brake exhaust strobes as west gate lowers. | No |
| `comm:sfx:rustborn-printer-concrete` | Machinery | `paper_ribbon_feed` | Cream deed ribbon spilling from upper balcony + lower gutter vibration dust. | No |
| `comm:sfx:tram-ticket-punch-doors` | Transport | `door_threshold_wash` | Ticket punch flash + dark seawater apron spilling onto dry street paint. | No |
| `comm:sfx:chitin-fare-gate-six-tooth` | Transport | `turnstile_arc_pulse` | Six-segment illuminated ground arc completing step-by-step on mute. | No |
| `comm:sfx:rustborn-tin-pavement-bell` | Transport | `scale_lamp_pulse` | Five toll-scale lamps lighting steady green + diesel compression puff. | No |
| `comm:sfx:rustborn-closing-knock` | Transport | `door_knock_ripple` | 000000 odometer roll + three rhythmic doorframe knock pulses. | No |
| `comm:sfx:glassbone-water-door-brushes` | Weather | `water_ripple_ring` | Concentric harbor ripple ring + bright steel wire-brush spark trail. | No |
| `comm:sfx:chitin-tap-shutoff-bite` | Weather | `dry_edge_flash` | Wet-to-dry shoreline freeze + crisp white snapped clutch thread glint. | No |
| `comm:sfx:aurelia-pier-shelter-bird` | Weather | `gold_shelter_arc` | Eleven-second golden dome shedding rain + dock bird tapping mic boom. | No |
| `camp:sfx:harbor-flood-gate` | Weather | `flood_gate_barriers` | Dropping steel flood gate leaves + three-step spillway waterline markers. | No |
| `camp:sfx:white-front-crystal-crack` | Weather | `crystal_frost_arc` | Pale jagged Vitrix growth veins flashing outward across wet lock paving. | No |
| `comm:sfx:suspended-piano-plank` | Witness | `cable_vibration_wave` | Visible vibration pulse radiating down bridge suspension cables. | No |
| `comm:sfx:glassbone-bottle-tones` | Witness | `bottle_shimmer_pulse` | Color-coded chemist bottle rack pulsing in step with tapped pitches. | No |
| `comm:sfx:glassbone-knit-catcher-coin` | Witness | `shutter_latch_motion` | Numbered capsule shutters flipping in fives + brass stamp glint in mirror. | No |
| `comm:sfx:chitin-spoon-empty-cup` | Witness | `cup_ring_ripple` | Single clean spring ripple across six reflections (zero insect overlay). | No |
| `comm:sfx:aurelia-ballot-drum-breath` | Witness | `ballot_drum_spin` | Rotating glass ballot cylinder halting cleanly as calibration arms lock. | No |
| `camp:sfx:wet-parcel-ring` | Witness | `water_ripple_ring` | Bright cyan water-ripple ring pulsing around wet parcel on rain contact. | No |
| `camp:sfx:shutter-latch-phone` | Witness | `shutter_latch_motion` | Moving shutter bolt / shop sign flip before door opens + lit phone booth lamp. | No |
| `comm:sfx:last-lift-lathe-brass-bell` | Core | `resonator_arc` | Lathe chuck spark, swung booth bell glow, and rising polar horizon shear. | **Yes** |
| `camp:amb:core-socket-hum` | Core | `socket_ring_pulse` | Steady green Joint Yard socket ring pulsing calmly for the 31-kg Core. | **Yes** |
| `chime:2note:*` (5 factions) | Core | `beacon_sweep` | Two faction-colored beacon/meter pulses halting unfinished before beat 3. | No |
| `chime:3note:fracture` | Core | `fracture_sky_shear` | Complete 3-segment beacon resolution + captioned forged-steel C6 note. | **Yes (Fracture-gated)** |

---

## 4. Runtime Routing, Occlusion, Interruption & Concurrency Rules

Implemented in [sfxController.ts](../../src/engine/campaign/sfxController.ts):

- **Spatial range & Fog-of-War occlusion**:
  - `sight_required`: strictly silent (`fog_occluded`, zero visual tell) when `fogState !== "visible"` unless `fullSpectatorVision: true`; distance-attenuated with air absorption and optional `880 Hz` structural obstruction LPF when visible.
  - `explored_muffled`: blocked on `shroud` tiles; on `explored` tiles capped strictly under **92 wu**, quantized to broad L/C/R pan (`-0.5 | 0 | +0.5`), low-passed at **1450 Hz**, `leaksEntityIdentity: false`.
  - `shroud_diffuse`: capped strictly under **56 wu** on unexplored black terrain, strictly centered (`pan = 0`), low-passed at **720 Hz**, high-passed at **70 Hz**; voices and chimes are forbidden.
  - `public_broadcast` / `ui_global`: unoccluded district-wide / desk routing.
- **Urgent-order interruption**: `triggerUrgentOrder(nowSec)` immediately stops active optional/ambient/witness sounds (`interruptibleByUrgentOrder: true`), ducks surviving non-critical sounds by **−8 dB**, and drops incoming optional cues during the urgent-order window while letting critical alerts and chimes punch through cleanly.
- **Silence during the reveal**: `setRevealSilence(true, nowSec)` immediately clears all non-reveal active voices and suppresses routine machinery, ambient beds, weather, transport, and 2-note chimes — permitting only `allowDuringReveal: true` cues (`comm:sfx:last-lift-lathe-brass-bell`, `camp:amb:core-socket-hum`, and `chime:3note:fracture` exclusively when `fractureUnlocked: true`).
- **Busy-map voice concurrency budgets**: enforces `normal` (**12** primary voices), `reduced_1` (**8** primary voices), and `reduced_2` (**6** primary voices) caps alongside per-group limits (`sfx_world: 4/3/2`, `ambience_bed: 5/3/2`, `chime_solo: 1`) and per-cue `minIntervalSec` throttling. Under saturation or load downgrade, routine low-priority effects shed before critical alerts or chimes.

---

## 5. Packaged Campaign Effects Manifest (45 Files · 128 kbps / 44.1 kHz Stereo MP3)

| Cue ID | File | Category | Variant Tag | Duration | Integrated LUFS | True Peak | Seamless Loop | Size |
| --- | --- | --- | --- | ---: | ---: | ---: | --- | ---: |
| `comm:amb:vesper-busy-street-bed` | `vesper_busy_street_bed.mp3` | `ambience` | `primary` | 11.55 s | -22.5 LUFS | -3.7 dBFS | Yes (0.45s xf) | 182 KB |
| `comm:sfx:tram-ticket-punch-doors` | `tram_ticket_punch_doors.mp3` | `sfx` | `primary` | 5.46 s | -17.2 LUFS | -5.6 dBFS | No | 87 KB |
| `comm:sfx:foundry-hammer-horns` | `foundry_hammer_horns.mp3` | `sfx` | `primary` | 5.46 s | -17.5 LUFS | -6 dBFS | No | 87 KB |
| `comm:sfx:cooling-steel-ticks` | `cooling_steel_ticks.mp3` | `sfx` | `primary` | 5.65 s | -21.7 LUFS | -1.7 dBFS | Yes (0.35s xf) | 89 KB |
| `comm:sfx:suspended-piano-plank` | `suspended_piano_plank.mp3` | `sfx` | `primary` | 4.98 s | -18.1 LUFS | -2.3 dBFS | No | 79 KB |
| `comm:sfx:maglev-tannoy-lid` | `maglev_tannoy_lid.mp3` | `sfx` | `primary` | 4.98 s | -17.9 LUFS | -8.6 dBFS | No | 79 KB |
| `comm:sfx:rolling-mill-whistle-cut` | `rolling_mill_whistle_cut.mp3` | `sfx` | `primary` | 4.35 s | -17.5 LUFS | -10.6 dBFS | No | 69 KB |
| `comm:sfx:quarry-whistle-dual-mic` | `quarry_whistle_hook.mp3` | `sfx` | `viewpoint_north_hook` | 5.15 s | -17 LUFS | -11.7 dBFS | No | 82 KB |
| `comm:sfx:quarry-whistle-dual-mic` | `quarry_whistle_underwater.mp3` | `sfx` | `viewpoint_south_underwater` | 5.23 s | -20 LUFS | -11.8 dBFS | No | 83 KB |
| `comm:sfx:quarry-whistle-dual-mic` | `quarry_whistle_switchboard.mp3` | `sfx` | `viewpoint_chitin_switchboard` | 5.3 s | -19.1 LUFS | -14.2 dBFS | No | 84 KB |
| `comm:sfx:foundry-gate-brakes-chalk` | `foundry_gate_brakes_chalk.mp3` | `sfx` | `primary` | 5.88 s | -16.9 LUFS | -3.8 dBFS | No | 93 KB |
| `comm:sfx:ironbloom-home-kettle-cards` | `ironbloom_home_kettle_cards.mp3` | `sfx` | `primary` | 4.83 s | -20.8 LUFS | -1 dBFS | No | 77 KB |
| `comm:amb:glassbone-home-hot-press` | `glassbone_hot_press_dry.mp3` | `ambience` | `press_state_dry_standby` | 7.6 s | -24.9 LUFS | -13.4 dBFS | Yes (0.4s xf) | 120 KB |
| `comm:amb:glassbone-home-hot-press` | `glassbone_hot_press_wet_shirt.mp3` | `ambience` | `press_state_wet_shirt_steam` | 4.42 s | -19.9 LUFS | -6.1 dBFS | No | 70 KB |
| `comm:sfx:glassbone-bottle-tones` | `glassbone_bottle_tones.mp3` | `sfx` | `primary` | 4.98 s | -18.8 LUFS | -2.6 dBFS | No | 79 KB |
| `comm:sfx:glassbone-knit-catcher-coin` | `glassbone_knit_catcher_coin.mp3` | `sfx` | `primary` | 4.37 s | -18.6 LUFS | -1.6 dBFS | No | 69 KB |
| `comm:sfx:glassbone-water-door-brushes` | `glassbone_water_door_brushes.mp3` | `sfx` | `primary` | 5.46 s | -16.9 LUFS | -2.1 dBFS | No | 87 KB |
| `comm:sfx:glassbone-bath-shoes-freight` | `glassbone_bath_shoes_freight.mp3` | `sfx` | `primary` | 4.98 s | -18.9 LUFS | -2.3 dBFS | No | 79 KB |
| `comm:sfx:chitin-spoon-empty-cup` | `chitin_spoon_empty_cup.mp3` | `sfx` | `primary` | 3.82 s | -17.8 LUFS | -2.4 dBFS | No | 61 KB |
| `comm:sfx:chitin-fare-gate-six-tooth` | `chitin_fare_gate_six_tooth.mp3` | `sfx` | `primary` | 4.98 s | -18.5 LUFS | -2.2 dBFS | No | 79 KB |
| `comm:sfx:chitin-tap-shutoff-bite` | `chitin_tap_shutoff_bite.mp3` | `sfx` | `primary` | 4.46 s | -17.2 LUFS | -4 dBFS | No | 71 KB |
| `comm:sfx:chitin-wet-hood-drip` | `chitin_wet_hood_drip.mp3` | `sfx` | `primary` | 4.55 s | -20.6 LUFS | -1.4 dBFS | No | 72 KB |
| `comm:sfx:chitin-filter-pipes-feet` | `chitin_filter_pipes_feet.mp3` | `sfx` | `primary` | 4.98 s | -19.7 LUFS | -2.6 dBFS | No | 79 KB |
| `comm:sfx:aurelia-home-draining-piano` | `aurelia_home_draining_piano.mp3` | `sfx` | `primary` | 6.6 s | -21.1 LUFS | -4 dBFS | Yes (0.4s xf) | 104 KB |
| `comm:sfx:aurelia-dawn-glass-nails` | `aurelia_dawn_glass_nails.mp3` | `sfx` | `primary` | 4.39 s | -21.6 LUFS | -2.5 dBFS | No | 69 KB |
| `comm:sfx:aurelia-ballot-drum-breath` | `aurelia_ballot_drum_breath.mp3` | `sfx` | `primary` | 4.76 s | -20.4 LUFS | -2 dBFS | No | 76 KB |
| `comm:sfx:aurelia-pier-shelter-bird` | `aurelia_pier_shelter_bird.mp3` | `sfx` | `primary` | 5.46 s | -17.7 LUFS | -3.9 dBFS | No | 87 KB |
| `comm:sfx:rustborn-gearbox-belt-sign` | `rustborn_gearbox_belt_sign.mp3` | `sfx` | `primary` | 4.98 s | -18.6 LUFS | -2.6 dBFS | No | 79 KB |
| `comm:sfx:rustborn-tin-pavement-bell` | `rustborn_tin_pavement_bell.mp3` | `sfx` | `primary` | 5.46 s | -17.4 LUFS | -5.2 dBFS | No | 87 KB |
| `comm:sfx:rustborn-printer-concrete` | `press_upper_deck_close.mp3` | `sfx` | `viewpoint_upper_deck_close` | 6.46 s | -17.5 LUFS | -1.9 dBFS | No | 102 KB |
| `comm:sfx:rustborn-printer-concrete` | `press_under_concrete.mp3` | `sfx` | `viewpoint_lower_span_concrete` | 6.53 s | -20.9 LUFS | -5.2 dBFS | No | 103 KB |
| `comm:sfx:rustborn-closing-knock` | `rustborn_closing_knock.mp3` | `sfx` | `primary` | 5.3 s | -19.2 LUFS | -2.2 dBFS | No | 84 KB |
| `comm:sfx:last-lift-lathe-brass-bell` | `last_lift_lathe_brass_bell.mp3` | `sfx` | `primary` | 6.74 s | -16.6 LUFS | -5.7 dBFS | No | 106 KB |
| `camp:sfx:harbor-flood-gate` | `harbor_flood_gate.mp3` | `sfx` | `primary` | 5.38 s | -17.4 LUFS | -5.5 dBFS | No | 85 KB |
| `camp:sfx:white-front-crystal-crack` | `white_front_crystal_crack.mp3` | `sfx` | `primary` | 4.24 s | -17.5 LUFS | -3.7 dBFS | No | 67 KB |
| `camp:sfx:wet-parcel-ring` | `wet_parcel_ring.mp3` | `sfx` | `parcel_rain_wet` | 4.37 s | -17.7 LUFS | -2.2 dBFS | No | 69 KB |
| `camp:sfx:wet-parcel-ring` | `wet_parcel_ring_submerged.mp3` | `sfx` | `parcel_submerged_drain` | 4.43 s | -20.7 LUFS | -2.9 dBFS | No | 70 KB |
| `camp:sfx:shutter-latch-phone` | `shutter_latch_phone.mp3` | `sfx` | `primary` | 3.1 s | -17.8 LUFS | -1.4 dBFS | No | 49 KB |
| `camp:amb:core-socket-hum` | `core_socket_hum.mp3` | `ambience` | `primary` | 7.5 s | -23.5 LUFS | -14.6 dBFS | Yes (0.5s xf) | 118 KB |
| `chime:2note:ironbloom` | `chime_2note_ironbloom.mp3` | `chime` | `faction_2note` | 5.2 s | -19.1 LUFS | -5.8 dBFS | No | 82 KB |
| `chime:2note:glassbone` | `chime_2note_glassbone.mp3` | `chime` | `faction_2note` | 6 s | -17.7 LUFS | -7.2 dBFS | No | 95 KB |
| `chime:2note:chitin` | `chime_2note_chitin.mp3` | `chime` | `faction_2note` | 5.04 s | -17.3 LUFS | -5.5 dBFS | No | 80 KB |
| `chime:2note:aurelia` | `chime_2note_aurelia.mp3` | `chime` | `faction_2note` | 4.8 s | -18.1 LUFS | -6.7 dBFS | No | 76 KB |
| `chime:2note:rustborn` | `chime_2note_rustborn.mp3` | `chime` | `faction_2note` | 7.2 s | -19.3 LUFS | -4.3 dBFS | No | 114 KB |
| `chime:3note:fracture` | `chime_3note_fracture.mp3` | `chime` | `fracture_only_3note` | 7 s | -16.9 LUFS | -5.8 dBFS | No | 110 KB |

---

## 6. Complete ElevenLabs MCP Source Ledger (37 Sources: 34 New `#347` + 3 Inherited `#328`)

| Source ID | Flow ID | Node ID | Session ID | Generation ID | Raw Dur | Credits | Prompt |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| `elevenlabs:MNvRZKArv7dilUnvtX9C:DAfZ7xxseC71xW6ATtCJ` | `MNvRZKArv7dilUnvtX9C` | `JpHzsgpVt195yvamId6o` | `tCTG0Q8PIVWWls9jYU1e` | `DAfZ7xxseC71xW6ATtCJ` | 18 s | 0 (#328) | Busy rain-wet industrial city street ambience, tires rolling over wet asphalt, ... |
| `elevenlabs:EAoytenktPcG7ODzLT0X:Wf4jFCiNJT6t7NSrb6vB` | `EAoytenktPcG7ODzLT0X` | `s2kNulqhFEy0LOoC2NqZ` | `NB7Caj9sTEaVtnqFHJ41` | `Wf4jFCiNJT6t7NSrb6vB` | 3.48 s | 0 (#328) | Single resonant strike of a large cast-bronze civic station bell, warm metallic... |
| `elevenlabs:f5spG78aY2jRDBfM04A7:iXgPiZq1bTRhtaJVaqMA` | `f5spG78aY2jRDBfM04A7` | `FXCeVmigTV5hUx2HqTOe` | `qMYArRpDJDXAorXfcS5M` | `iXgPiZq1bTRhtaJVaqMA` | 2 s | 0 (#328) | Single clear metallic strike on the forged rim of a large thick steel bell ring... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:wiTECQYTmIb2vTk1dR5V` | `8I0ZKljx2eMMrP8L69N5` | `k02CXnaaEouIOUO8z4eg` | `cxZ9GOn1hM6JPc0fuCdM` | `wiTECQYTmIb2vTk1dR5V` | 5.48 s | 9.17 | Two identical sharp loud blasts of an industrial quarry subsidence compressed-a... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:fKkalTZ5rubfcf1UvGo2` | `8I0ZKljx2eMMrP8L69N5` | `LMgKXDonFfxWEwrseJuV` | `5HnPWlOaB8qmOUDO0fU6` | `fKkalTZ5rubfcf1UvGo2` | 6.48 s | 10.83 | Close-up mechanical heavy line-impact rotary printing press clacking rapidly li... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:wRTppb25U7VoiWAK2j65` | `8I0ZKljx2eMMrP8L69N5` | `eTzDcS3jgZTyZKByw0xZ` | `2jhigCdQMLbZRWzIopH3` | `wRTppb25U7VoiWAK2j65` | 5.48 s | 9.17 | Heavy industrial bell hammer striking muffled through a thick steel foundry flo... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:fVSWqR60KvSm9f2KYBa4` | `8I0ZKljx2eMMrP8L69N5` | `uGGhsmNq4bYAZ7OSywUY` | `4chjbLppSmM43FoYOxFS` | `fVSWqR60KvSm9f2KYBa4` | 6 s | 10 | Quiet atmospheric ticks and subtle metallic pings of giant cast iron cooling sl... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:2pxp5rohch0hdmLnXNkc` | `8I0ZKljx2eMMrP8L69N5` | `EpjHPxiuyoSg5edi5in4` | `qlj3zz8NEsu6A1HBDQhS` | `2pxp5rohch0hdmLnXNkc` | 5 s | 8.33 | Descending industrial rolling mill steam shift whistle over heavy steel rollers... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:Phd5NGojnxmhSAYK4jNx` | `8I0ZKljx2eMMrP8L69N5` | `zVaUCbR8K5mVMoNdQJbk` | `SKimRG5b5awwEtMio9IY` | `Phd5NGojnxmhSAYK4jNx` | 6 s | 10 | Sharp dry snap of hot chalk cracking under steel plates followed by a massive h... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:9GpKTPabLhoo9GYxT6VM` | `8I0ZKljx2eMMrP8L69N5` | `4JfhZ6nMzPq8193m5LIl` | `bIpE4MOyDEMaN1ubzlq5` | `9GpKTPabLhoo9GYxT6VM` | 5.48 s | 9.17 | Old uncleaned metal stovetop kettle sputtering and rattling softly, punctuated ... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:Gd0S9y3XMbKMDzniwxD9` | `8I0ZKljx2eMMrP8L69N5` | `PzjMNCoKmcNFWDg68Qmj` | `aMomq564cLxAlvMawoAI` | `Gd0S9y3XMbKMDzniwxD9` | 8 s | 13.33 | Quiet interior room tone of an industrial garment ironing shop, steady warm dry... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:07jyPcI8V3U2A98eRF9U` | `8I0ZKljx2eMMrP8L69N5` | `nLDaDwy9xFZ3ThLpdXEi` | `VFMAlzEK215cGxkf0Vfi` | `07jyPcI8V3U2A98eRF9U` | 4.48 s | 7.5 | Heavy industrial garment hot ironing press clamping down onto a wet cotton shir... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:0nbVyZ4rOCnEjcMz27f4` | `8I0ZKljx2eMMrP8L69N5` | `En1e0JV3NwHGQBAsUs2p` | `iSrIRKgJpof5HPXXeCoJ` | `0nbVyZ4rOCnEjcMz27f4` | 5.48 s | 9.17 | Crisp small brass hand ticket punch clipping thick cardboard followed by electr... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:RtmXktrEmnm6NPG3TBeJ` | `8I0ZKljx2eMMrP8L69N5` | `AyoB67pvAn5xqTnMqI18` | `16aO7NyvUA8YuuliCkp8` | `RtmXktrEmnm6NPG3TBeJ` | 5 s | 8.33 | Dry fingernail rubbing lightly across stiff paper followed by a muffled resonan... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:MObyVlEjeAcRkHcHnXwy` | `8I0ZKljx2eMMrP8L69N5` | `rejFdqVwi2A8H8bTIq6W` | `YOEk3OmLf5xJGTdIYdi3` | `MObyVlEjeAcRkHcHnXwy` | 5 s | 8.33 | Old mechanical metal subway turnstile clicking forward through six distinct pit... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:QcydgshxReDNBVclF5Qz` | `8I0ZKljx2eMMrP8L69N5` | `8JZxu91BM78L0NljTgJe` | `IOAWmxMfgz03dpTHSoPU` | `QcydgshxReDNBVclF5Qz` | 5 s | 8.33 | Two rhythmic mechanical knocks inside an idling old diesel truck gearbox follow... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:BDKZX0hit3t1cpTMtq5F` | `8I0ZKljx2eMMrP8L69N5` | `OByqFns3Jw4lCBYbSV2q` | `leXhs5fDvtnUKWLPFB6q` | `BDKZX0hit3t1cpTMtq5F` | 5.48 s | 9.17 | Empty aluminum pie tin clattering and rolling across dry asphalt, a single tiny... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:0ZKvvFqfQKpqXmTRUFQu` | `8I0ZKljx2eMMrP8L69N5` | `88soxWrcVhRCVaneSdEG` | `BUX85q1oU6Femn9LykKJ` | `0ZKvvFqfQKpqXmTRUFQu` | 5.48 s | 9.17 | Mechanical car odometer digits rolling softly past zero, a warm diesel truck en... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:3UnkXn6hJ448GmdWcPC5` | `8I0ZKljx2eMMrP8L69N5` | `ycTSjknISr5vS0IQaHbK` | `klluW0ay2YZ3avNJQlg2` | `3UnkXn6hJ448GmdWcPC5` | 5.48 s | 9.17 | Heavy wooden double door slamming sharply with wide open-water harbor acoustic ... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:nnWQp1A2f6ooaHkiGJ7M` | `8I0ZKljx2eMMrP8L69N5` | `esSoNZ6mAStnPQNDuSUM` | `oIBWEicdl1DmaZw07LCi` | `nnWQp1A2f6ooaHkiGJ7M` | 4.48 s | 7.5 | Trickling shallow basin water and thirsty wet mineral bubbling abruptly turning... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:g4E7gQPp2XLgVk5ojNiX` | `8I0ZKljx2eMMrP8L69N5` | `rdP3hEb48QXhFmrsqOAv` | `DT6qG9E3zxhnVPULyAhy` | `g4E7gQPp2XLgVk5ojNiX` | 5 s | 8.33 | Close intimate water droplets dripping rhythmically inside a damp canvas mine h... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:1dR3OTGVvElSjY8d7kjm` | `8I0ZKljx2eMMrP8L69N5` | `817jwQfxyJXIMklKbp1o` | `Gok1cawe5qW3tfge0Mew` | `1dR3OTGVvElSjY8d7kjm` | 7 s | 11.67 | Saltwater-soaked upright piano inside a flooded empty hotel lobby slowly drippi... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:BnxwRsPDoZpqpupe7Ut3` | `8I0ZKljx2eMMrP8L69N5` | `GajjkfuXctI60HqESBiZ` | `oFaMwItXiAGQxugiQ5yc` | `BnxwRsPDoZpqpupe7Ut3` | 5.48 s | 9.17 | Heavy cold rain falling on harbor concrete suddenly hushed beneath a bright res... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:P8h7Bca21UBwqGnVhTBQ` | `8I0ZKljx2eMMrP8L69N5` | `PkFfxibj43i2ZEv4oxZy` | `dU08GlHwHl00cpF3UXJd` | `P8h7Bca21UBwqGnVhTBQ` | 5.48 s | 9.17 | Heavy harbor steel tidal flood gate groaning down through iron channels into su... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:vRTArEjizaxjFXwW7ChB` | `8I0ZKljx2eMMrP8L69N5` | `3nfMXf5w2H287aRpRXei` | `iW9uj9Dh0LlauNPAOGj7` | `vRTArEjizaxjFXwW7ChB` | 5 s | 8.33 | Eerie creeping crystalline mineral growth crackling across wet asphalt and conc... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:bIBxzjyGUzSV5EgvLrjH` | `8I0ZKljx2eMMrP8L69N5` | `vsN5ICQs13h4v1O2bQJK` | `qfHSOMM9OSQKivHb5lxw` | `bIBxzjyGUzSV5EgvLrjH` | 5 s | 8.33 | Single wide dissonant upright piano chord struck firmly with a flat wooden plan... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:Po1ZU8pK1dy6yT6AzM3a` | `8I0ZKljx2eMMrP8L69N5` | `vaidMV0ZjK1YzizbUznH` | `FFe2VndjXyu8MYjzV3eF` | `Po1ZU8pK1dy6yT6AzM3a` | 5 s | 8.33 | Clear resonant tuned notes of spring-cork glass medicine bottles tapped gently ... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:b39DNDqFjf87q4Gatj81` | `8I0ZKljx2eMMrP8L69N5` | `RWh9iwjPFV6WuD41FNhO` | `2O653WPVA93EG4JPaYdV` | `b39DNDqFjf87q4Gatj81` | 4.48 s | 7.5 | Rapid rhythmic metallic clicking of a vintage knitting-machine carriage catchin... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:E6AZ2o1lapakq479SiSz` | `8I0ZKljx2eMMrP8L69N5` | `J0jiw6tYeV1SbZNW5lO8` | `Ijtj37uxR8zxPhVDapoT` | `E6AZ2o1lapakq479SiSz` | 5 s | 8.33 | Clean dry footsteps clicking across tiled public bathhouse ceramic floor behind... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:KbvfyrlEWB7f7XODKRVZ` | `8I0ZKljx2eMMrP8L69N5` | `F8gcAbtCDQSnI6m1pPdV` | `PlNbByVtgBSgXVMWIF8k` | `KbvfyrlEWB7f7XODKRVZ` | 4 s | 6.67 | Single pure clear bare tap of a small metal spoon ringing once against an empty... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:qhgsWzOSBSfz4iowu2nn` | `8I0ZKljx2eMMrP8L69N5` | `0rtW6miijXSueJlQSgvS` | `CBLoh8QzQWr7uDBR53px` | `qhgsWzOSBSfz4iowu2nn` | 5 s | 8.33 | Five soft hollow tuned pressurized water pipes humming steadily inside a concre... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:284xhshjuxN2XTU9Sey9` | `8I0ZKljx2eMMrP8L69N5` | `oVGIskdKsKEaadSdqxsa` | `fYeGNWsTobiSA915odjt` | `284xhshjuxN2XTU9Sey9` | 4.48 s | 7.5 | Delicate rhythmic tapping of a dozen light fingernails knocking gently against ... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:i3pLMzQY7w3OZuWC4oLr` | `8I0ZKljx2eMMrP8L69N5` | `VcYUCZCT0ePWU6j71cy6` | `dNb0OclEBdcGumxwCnop` | `i3pLMzQY7w3OZuWC4oLr` | 5 s | 8.33 | Folded stiff paper cards tumbling and ticking softly inside a slowly rotating h... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:93uJmZRJAB7MYa8H8crm` | `8I0ZKljx2eMMrP8L69N5` | `NihsNeV3F0LDYwUyO1h5` | `7XK3CiQtViMLo6RQKtkz` | `93uJmZRJAB7MYa8H8crm` | 4.48 s | 7.5 | Distinct bright small brass bell inside a wet rain-soaked wrapped cardboard par... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:Fsxqb9KnDZCPhx5Tp1hu` | `8I0ZKljx2eMMrP8L69N5` | `IZ53nmArmmbmIemOXVrK` | `qz3PLGyNSj52whF86YEV` | `Fsxqb9KnDZCPhx5Tp1hu` | 4 s | 6.67 | Heavy metal storefront shutter bolt sliding and latching unlatched with an iron... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:T0XB4XAKbHwVxkJMW0ts` | `8I0ZKljx2eMMrP8L69N5` | `rid9mEZaQ8Yt5gwWb4oC` | `IJ6UtHcGWA2VLKQmMoBx` | `T0XB4XAKbHwVxkJMW0ts` | 7 s | 11.67 | Stalled steel workshop lathe motor catching and spinning up smoothly, a clear h... |
| `elevenlabs:8I0ZKljx2eMMrP8L69N5:zikJLviygpziNRNhzTqN` | `8I0ZKljx2eMMrP8L69N5` | `zEgy6QbaFmRn5Zr1ATx3` | `2RAgVsIhH6aAnZw2LKDR` | `zikJLviygpziNRNhzTqN` | 8 s | 13.33 | Deep grounded resonant low harmonic hum of a heavy Singularity Core vibrating w... |
