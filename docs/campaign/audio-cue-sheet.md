# Campaign Audio Plan & Cue Sheet · The Last District

[The Last District](README.md) · [Battlefield audio](../battlefield-audio.md) · [Field guide](operations/field-guide.md) · Issue `#328`

This plan defines the complete audio architecture for **MALFUTURE: The Last District**. It pairs every existing packaged cue in `assets/music/` and `assets/sfx/` with the 50 operational sheets, opening film, three shared broadcasts, five Day-12 Core transfers, transitions, closing scenes, and the Fracture; audits the **two-note departure chime** across all five faction perspectives while gating the **complete third note strictly to the Fracture**; and records a **scored street audition** mixed and measured against a busy rain-wet Vesper avenue.

The canonical machine-readable contract lives in [audioTypes.ts](../../src/engine/campaign/audioTypes.ts), [audioCueSheet.ts](../../src/engine/campaign/audioCueSheet.ts), and [audioValidate.ts](../../src/engine/campaign/audioValidate.ts), verified by [campaignAudio.test.ts](../../tests/campaignAudio.test.ts) and [measure-campaign-audio.mjs](../../tools/measure-campaign-audio.mjs).

---

## 1. Mix Priorities, Spatial Sight, Loudness & Concurrency

Campaign audio follows the same Fog-of-War and listener purity rules documented in [battlefield-audio.md](../battlefield-audio.md) and [Who saw what](operations/field-guide.md#who-saw-what). Audio never mutates simulation state and never leaks unseen traffic, hidden squads, or unexplored rooms.

### Spatial visibility tiers

| Rule (`spatialVisibility`) | Listener behavior | Range & constraints |
| --- | --- | --- |
| `sight_required` | Individual positioned cue with faction EQ, reflections, and motion. | Active allied vision required; hidden units, doors, and props remain silent. |
| `explored_muffled` | Broad left/center/right muffled regional texture on explored-but-dark tiles. | Under 92 world units; carries no unit identity or exact coordinates. |
| `shroud_diffuse` | Centered low-pass ambient bed or diffuse battle roll over unexplored black terrain. | Under 56 world units; voices and departure chimes are forbidden on this tier. |
| `public_broadcast` | District-wide radio, platform tannoy, Resonator bell, or Day-12 relay circuit. | Describes district-wide events only; cannot track a hidden squad. |
| `ui_global` | Dual-deck score underscore, briefing desk UI, and cutscene playback. | Independent of tactical fog; drops cleanly under critical voice calls. |

### Loudness, concurrency & ducking budgets

| Category | Target LUFS | True Peak ceiling | Concurrency group | Max concurrent | Ducking priority |
| --- | ---: | ---: | --- | ---: | ---: |
| `ambience` | −30.0 to −18.0 LUFS | −1.5 dBFS | `ambience_bed` | 5 (4–6 slot cap) | 1 (lowest) |
| `score` | −22.0 to −15.0 LUFS | −1.0 dBFS | `score_deck` | 2 (dual crossfade) | 2 |
| `sfx` | −24.0 to −14.0 LUFS | −1.0 dBFS | `sfx_world` / `ambience_oneshot` / `sfx_ui` | 4 / 2 / 2 | 3 |
| `chime` | −21.0 to −14.0 LUFS | −1.0 dBFS | `chime_solo` | 1 (never overlaps) | 4 (5 at Fracture) |
| `voice` | −19.0 to −14.0 LUFS | −1.0 dBFS | `voice_queue` | 1 (strict queue) | 5 (highest) |

- **Dynamic EQ & ducking**: Speech notches SFX around **2.7 kHz** and music around **2.35 kHz** (`docs/battlefield-audio.md`). The departure chime ducks underscore by **−5.5 dB** and busy street ambience by **−2.5 dB**. All street/weather ambience beds carry a **70 Hz high-pass filter** so subsonic wind and traffic never pump the master limiter.
- **Silent-play accessibility**: Every cue carries a non-empty plain `captionFallback` describing both verbatim callouts and essential physical sounds (e.g., Rill's cork taps, the six-tooth turnstile, cooling steel ticks, and the third note at the Fracture). A silent playthrough retains all evidence needed for every decision.

---

## 2. The Departure Chime: Five Two-Note Perspectives & Fracture Gate

From [What survives a second viewing](notes.md#what-survives-a-second-viewing) and [The last lift](operations/last-lift.md#after-the-order):

> *The same chime is heard through five machines. The foundry hears the pitch of a good casting. Glassbone hears a missing interval. For the brood it comes through the teeth. Aurelia puts a little level meter in the corner of the film because station recordings have no outdoor sound. Rustborn has to switch off a fan belt to hear it. Save the clean sound of all three notes for the moment the planet opens.*

### Musical tuning (aligned to the C-minor Vesper score)

- **Note 1**: **C5 (523.25 Hz)** — cast-bronze civic station bell (`elevenlabs:EAoytenktPcG7ODzLT0X:Wf4jFCiNJT6t7NSrb6vB`, 954 Hz fundamental retuned cleanly by ratio `0.5485`).
- **Note 2**: **G5 (783.99 Hz)** — rising open perfect fifth (+7 semitones, ratio `0.8218`), hanging unresolved 1.41 s (2 beats at 85 BPM) after Note 1.
- **Note 3 (`unlockGate: 'fracture_only'`)**: **C6 (1046.50 Hz)** — struck on the forged rim of old cast steel (`elevenlabs:f5spG78aY2jRDBfM04A7:iXgPiZq1bTRhtaJVaqMA`, 934 Hz fundamental retuned by ratio `1.1205`). **Strictly forbidden** in the opening film, all three broadcasts, all 45 missions, all 5 homes, all 15 home visits, all 5 Day-12 transfers, and all transitions. Enforced programmatically by `validateCampaignAudioSheet()` and `resolveDepartureChimeForScene()`.

### Bells in the illustrated scenes

[The story cue sheet](../../src/engine/campaign/storyBells.ts) follows the same playback position as the subtitles and pictures. [The generator](../../tools/master-campaign-bells.py) synthesizes eleven effects in [the bell library](../../assets/sfx/campaign/bells/) at −18 LUFS before mixing. The five field departure cues below keep their faction treatments.

- The Nine rings C5 and G5. A muffled reply comes from under the water.
- The two tower strikes straddle separate recordings. Give the passenger time to wait. The six voices in the queue disagree about the pitch.
- In the fifth Fracture scene, each narrator reaches the reveal at a different time. The low resonance follows the steel attack 3.25 seconds into the shared chime. Skipping the scene leaves it silent.
- The landing call buffers the brass bell. Reserving a berth is silent. Ringing the bell commits the choice and gives the strike 550 ms before the next line.
- When the Rustborn school stays below, the surviving tractors determine the ring count. Coil continues the pitch on a pan. In both versions of the Glassbone lesson, Pell misses low and high before finding C6.

[Harbor sound and Sunday’s door](../../tools/master-harbor-audio.py) add two effects to the existing voices. The launch begins at 10.694 seconds in the pool scene. The window rattles before the wave hits the tiles. The sixth impact at the front door falls 4.67 seconds after the odometer cue in each Rustborn ending.

### The Fifth Claim

The [Pentad camera rig](../../tools/campaign/pentadStage.ts) accepts a new sequence. Its retired opening used seven [English recordings](../../assets/sfx/voices/en/campaign/pentad/) outside the illustrated storyboard. Erin opens and closes the scene. The five Legends speak in the same voices as their field appearances. [The casting records](../../tools/voice-scripts/pentad.json) and [mastering script](../../tools/master-pentad-audio.py) preserve the takes and processing.

[The two sound effects](../../tools/master-orbital-ascent.py) follow the camera. The train decelerates over the last 4.5 seconds of the approach. The launch starts 10.8 seconds into the final narration, as the engineer seats the Core. After the wind falls away, the three notes return over the wide shot of Pentad and Vesper.

### Auditioned chime recordings & EBU R128 measurements

| Cue ID | Command / Role | Notes | Unlock Gate | File | Dur | Integrated LUFS | LRA | True Peak | Acoustic Treatment |
| --- | --- | ---: | --- | --- | ---: | ---: | ---: | ---: | --- |
| `chime:2note:ironbloom` | Ironbloom | 2 | `campaign_open` | [chime_2note_ironbloom.mp3](audio-auditions/chime/chime_2note_ironbloom.mp3) | 5.20 s | −19.1 | 4.3 LU | −5.8 dBFS | Warm low-mid cast-iron resonance (262/523 Hz), casting-hall reflection, faint kiln warmth (`amb_flare.mp3`). |
| `chime:2note:glassbone` | Glassbone | 2 | `campaign_open` | [chime_2note_glassbone.mp3](audio-auditions/chime/chime_2note_glassbone.mp3) | 6.00 s | −17.7 | 21.3 LU | −7.2 dBFS | Crystalline optical-glass bandpass & stereo shimmer followed by a held 2.2 s expectant silence where Note 3 never lands. |
| `chime:2note:chitin` | Chitin | 2 | `campaign_open` | [chime_2note_chitin.mp3](audio-auditions/chime/chime_2note_chitin.mp3) | 5.04 s | −17.3 | 10.7 LU | −5.5 dBFS | Steep 820 Hz bone-conduction low-pass layered with octave-down jawbone sub-harmonic resonance and subterranean stone cavity. |
| `chime:2note:aurelia` | Aurelia | 2 | `campaign_open` | [chime_2note_aurelia.mp3](audio-auditions/chime/chime_2note_aurelia.mp3) | 4.80 s | −18.1 | 4.0 LU | −6.7 dBFS | Dry orbital comms bandpass (340–2600 Hz), crisp level-meter telemetry onset blips synced to C5 & G5, gated dry tail, zero outdoor air. |
| `chime:2note:rustborn` | Rustborn | 2 | `campaign_open` | [chime_2note_rustborn.mp3](audio-auditions/chime/chime_2note_rustborn.mp3) | 7.20 s | −19.3 | 7.5 LU | −4.3 dBFS | 1.5 s diesel cab idle (`convoy.mp3`) + fan-belt whir (`turbine.mp3`) → switch click (`click.mp3`) + roadside hush (`amb_wind.mp3`) → distant road-carried C5→G5. |
| `chime:3note:fracture` | **Fracture ONLY** | **3** | **`fracture_only`** | [chime_3note_fracture_only.mp3](audio-auditions/chime/chime_3note_fracture_only.mp3) | 7.00 s | −16.9 | 13.6 LU | −5.8 dBFS | Uncolored open sky: bronze C5 → G5 → breath → forged-steel rim C6 ringout as the polar ice shears apart. |

---

## 3. Scored Street Sample Audit

Deliverable: [vesper-street-scored-sample.mp3](audio-auditions/vesper-street-scored-sample.mp3) (`audition:vesper-street-score`)

- **Duration**: `28.00 s` (stereo 44.1 kHz, 128 kbps MP3, audio-only, 439 KB)
- **Measured loudness**: **−16.0 LUFS** integrated, **5.1 LU** loudness range, **−1.9 dBFS** true peak, **−17.2 dB** mean RMS (verified via `node tools/measure-campaign-audio.mjs` and recorded in [measurements.json](audio-auditions/measurements.json))
- **Layers audited together**:
  1. **Score**: Suno v6 instrumental *Vesper Morning - Number Nine Approach* (`4dc9c2b4-c98e-4238-925c-92e6979d92e0`, 85 BPM, C minor) with a −2.5 dB midrange pocket at 2.35 kHz and dynamic ducking (−5.5 dB ramp from 11.8 s to 17.6 s).
  2. **Busy street bed**: ElevenLabs 18 s seamless wet-street loop (`DAfZ7xxseC71xW6ATtCJ`, wet asphalt tires, passing electric tram on steel rails, muted city machinery) high-passed at 70 Hz and gently ducked (−2.5 dB) under the chime, plus subtle packaged rain-on-metal air (`assets/sfx/amb_rain_metal.mp3`).
  3. **Civic chime**: Clean **two-note** bronze departure chime (C5 at 12.40 s → G5 at 13.81 s — strictly two notes, never the third) cutting clearly through both street traffic and underscore without peaking above −1.9 dBFS.

---

## 4. MCP Provenance Ledger (Suno & ElevenLabs)

Full structured metadata is stored in [provenance.json](audio-auditions/provenance.json). Only **1 Suno download credit** (leaving 18 of 19 credits reserved for `#346`) and **~44 ElevenLabs SFX credits** were spent on the `#328` auditions.

| Source ID | Provider & Model | Remote IDs | Usage in `#328` | Created |
| --- | --- | --- | --- | --- |
| `suno:4dc9c2b4-c98e-4238-925c-92e6979d92e0` | Suno MCP (`v6`) | Clip `4dc9c2b4-c98e-4238-925c-92e6979d92e0` (sibling `78934e48-eadd-432e-823b-ba9b7b676fa9`) | *Vesper Morning - Number Nine Approach* (85 BPM, C minor, 60.76 s) — underscore for `vesper-street-scored-sample.mp3`. | 2026-12-14 |
| `elevenlabs:EAoytenktPcG7ODzLT0X:Wf4jFCiNJT6t7NSrb6vB` | ElevenLabs MCP (`eleven_text_to_sound_v2`) | Flow `EAoytenktPcG7ODzLT0X`, Node `s2kNulqhFEy0LOoC2NqZ`, Session `NB7Caj9sTEaVtnqFHJ41`, Gen `Wf4jFCiNJT6t7NSrb6vB` | 3.48 s cast-bronze civic bell strike (954 Hz fundamental) — pitched to C5 & G5 for all 5 faction 2-note chimes, street mix, and Fracture notes 1–2. | 2026-12-14 |
| `elevenlabs:f5spG78aY2jRDBfM04A7:iXgPiZq1bTRhtaJVaqMA` | ElevenLabs MCP (`eleven_text_to_sound_v2`) | Flow `f5spG78aY2jRDBfM04A7`, Node `FXCeVmigTV5hUx2HqTOe`, Session `qMYArRpDJDXAorXfcS5M`, Gen `iXgPiZq1bTRhtaJVaqMA` | 2.00 s forged steel bell rim strike (934 Hz fundamental) — pitched to C6 exclusively for `chime_3note_fracture_only.mp3`. | 2026-12-14 |
| `elevenlabs:MNvRZKArv7dilUnvtX9C:DAfZ7xxseC71xW6ATtCJ` | ElevenLabs MCP (`eleven_text_to_sound_v2`) | Flow `MNvRZKArv7dilUnvtX9C`, Node `JpHzsgpVt195yvamId6o`, Session `tCTG0Q8PIVWWls9jYU1e`, Gen `DAfZ7xxseC71xW6ATtCJ` | 18.0 s seamless wet Vesper industrial street + passing electric tram loop — street bed for `vesper-street-scored-sample.mp3`. | 2026-12-14 |

---

## 5. Packaged Asset Cross-Check Summary

Every italicized music track, discovery stinger, and SFX identifier referenced across all 50 campaign sheets (`docs/campaign/operations/{faction}/{home,01..09}.md`) and `last-lift.md` resolves cleanly to an existing file on disk:

- **46 packaged music tracks** under `assets/music/*.mp3` (45 across the 50 operational sheets + `tectonic-fracture.mp3` in `last-lift.md`).
- **3 packaged discovery stingers** under `assets/music/stingers/*.mp3` (`discover-bio-glade`, `discover-toll-checkpoint`, `discover-tunnel-portal`).
- **60 packaged SFX & ambience files** under `assets/sfx/*.mp3`.
- **5 packaged faction tactical voice baselines** under `assets/sfx/voices/en/<faction>/relic_picked_up.mp3`.
- **Zero unresolved existing asset references** across all 50 sheets and `last-lift.md` (enforced by `tests/campaignAudio.test.ts`).

---

## 6. Scene-by-Scene Master Cue Sheet (83 Scenes)

### Shared Opening Film, Broadcasts & Transitions

| Scene ID | Title | Existing Packaged Cues | `#328` Auditions & Commissions (`#346`/`#347`/`#348`) | Chime Gate |
| --- | --- | --- | --- | --- |
| `opening-film` | Opening Film — Return of the Number Nine | `sfx:amb_rain_metal` | `audition:vesper-street-score`, `comm:score:vesper-opening-nine`, `comm:amb:vesper-busy-street-bed`, `comm:sfx:tram-ticket-punch-doors`, `comm:voice:opening-nine-driver` | 2-note max |
| `broadcast-1-missing-note` | Broadcast 1 — The Missing Note | — | `audition:vesper-street-score`, `comm:amb:vesper-busy-street-bed`, `comm:sfx:tram-ticket-punch-doors`, `comm:voice:broadcast-1-missing-note`, all 5 `chime:2note:*` | 2-note max |
| `broadcast-2-after-four` | Broadcast 2 — Night Service | `music:ghost-frequency`, `sfx:amb_rain_metal` | `comm:voice:broadcast-2-night-service` | None |
| `broadcast-3-public-hearing` | Broadcast 3 — Public Hearing | `music:citadel-vespers`, `sfx:amb_oneshot_chime` | `comm:voice:broadcast-3-public-hearing` | None |
| `transition-campaign-desk` | Campaign Desk & Mission Briefing | `music:overpass-lullaby`, `sfx:market_trade`, `sfx:recon_sweep` | `audition:vesper-street-score` | None |
| `transition-mission-to-home` | Shift Return & Local Radio Air-Check | `music:rust-twilight`, `sfx:amb_oneshot_chime` | `comm:amb:vesper-busy-street-bed` | None |
| `transition-briefing-to-street` | Departure Bay To Street Fade | `sfx:factory_bay_rollout` | `audition:vesper-street-score`, `comm:amb:vesper-busy-street-bed` | None |

### Ironbloom Syndicate · The Names Inside

| Scene ID | Title | Packaged On-Hand Cues | Auditions & Commissions |
| --- | --- | --- | --- |
| `ironbloom-home` | The Time Office | `music:overpass-lullaby`, `sfx:factory_bay_rollout`, `sfx:amb_oneshot_chime` | `chime:2note:ironbloom`, `comm:sfx:ironbloom-home-kettle-cards`, `comm:voice:ironbloom-cast` |
| `ironbloom-visit-1` | A Hat Going The Wrong Way | `music:overpass-lullaby`, `sfx:vehicle_move` | `comm:sfx:ironbloom-home-kettle-cards`, `comm:voice:ironbloom-cast` |
| `ironbloom-visit-2` | Open The Window | `music:overpass-lullaby`, `sfx:repair_weld` | `comm:sfx:ironbloom-home-kettle-cards`, `comm:voice:ironbloom-cast` |
| `ironbloom-visit-3` | Band Practice | `music:overpass-lullaby` | `comm:score:ironbloom-band-loop`, `comm:sfx:ironbloom-home-kettle-cards`, `comm:voice:ironbloom-cast` |
| `ironbloom-01` | Six Minutes Past | `music:quiet-foundry`, `sfx:amb_flare`, `sfx:vehicle_move`, `voice:packaged:ironbloom:relic_picked_up` | `chime:2note:ironbloom`, `comm:sfx:foundry-hammer-horns`, `comm:voice:ironbloom-cast` |
| `ironbloom-02` | Keeping Heat | `music:halcyon-foundry`, `sfx:turbine`, `sfx:harvest`, `sfx:unload`, `sfx:amb_rain_metal` | `comm:sfx:cooling-steel-ticks`, `comm:voice:ironbloom-cast` |
| `ironbloom-03` | Time And A Half | `music:slag-rain`, `sfx:scrap_sift`, `sfx:smelter_arc_pour`, `sfx:tow_hook`, `sfx:wall_upgrade` | `comm:sfx:suspended-piano-plank`, `comm:voice:ironbloom-cast` |
| `ironbloom-04` | Picket | `music:verdigris-transit`, `sfx:maglev_horn`, `sfx:recon_sweep`, `sfx:repair_weld` | `comm:sfx:maglev-tannoy-lid`, `comm:voice:ironbloom-cast` |
| `ironbloom-05` | The Rolling Mill | `music:ironbloom-foundry`, `sfx:bridge_holo`, `sfx:wall_upgrade` | `comm:sfx:rolling-mill-whistle-cut`, `comm:voice:ironbloom-cast` |
| `ironbloom-06` | The Weight Of A Ship | `music:acid-harbor`, `sfx:amb_harbor`, `sfx:tow_hook`, `sfx:scrap_bolt` | `comm:sfx:quarry-whistle-dual-mic`, `comm:voice:ironbloom-cast` |
| `ironbloom-07` | A Show Of Hands | `music:blast-plate-advance`, `sfx:airlift`, `sfx:air_rush`, `sfx:relay_capture` | `comm:score:ironbloom-hall-march`, `comm:voice:ironbloom-cast` |
| `ironbloom-08` | Walk The Line | `music:iron-juggernaut`, `sfx:canyon`, `sfx:cryo_hiss`, `sfx:impact_metal` | `comm:score:ironbloom-band-loop`, `comm:sfx:foundry-gate-brakes-chalk`, `comm:voice:ironbloom-cast` |
| `ironbloom-09` | A Gate's Work | `music:citadel-vespers`, `sfx:bridge_collapse_v3`, `sfx:relic_pickup`, `sfx:impact_armor`, `voice:packaged:ironbloom:relic_picked_up` | `chime:2note:ironbloom`, `comm:sfx:foundry-gate-brakes-chalk`, `comm:voice:ironbloom-cast` |
| `ironbloom-closing` | After The Fracture — Apricot Street | `music:overpass-lullaby` | `comm:sfx:ironbloom-home-kettle-cards`, `comm:voice:ironbloom-cast` |

### Glassbone Collective · Proof of Delivery

| Scene ID | Title | Packaged On-Hand Cues | Auditions & Commissions |
| --- | --- | --- | --- |
| `glassbone-home` | The Dead-Letter Office | `music:azure-overpass`, `music:glassbone-resonance`, `sfx:amb_rain_metal` | `chime:2note:glassbone`, `comm:amb:glassbone-home-hot-press`, `comm:voice:glassbone-cast` |
| `glassbone-visit-1` | Do Not Bend | `music:azure-overpass`, `sfx:amb_rain_metal` | `comm:amb:glassbone-home-hot-press`, `comm:voice:glassbone-cast` |
| `glassbone-visit-2` | Care Of The Bearer | `music:glassbone-resonance`, `sfx:amb_rain_metal` | `comm:amb:glassbone-home-hot-press`, `comm:voice:glassbone-cast` |
| `glassbone-visit-3` | Three Minutes Of Street | `music:azure-overpass`, `sfx:amb_rain_metal` | `comm:amb:glassbone-home-hot-press`, `comm:voice:glassbone-cast` |
| `glassbone-01` | The Long Way Round | `music:cobalt-drizzle`, `sfx:amb_rain_metal`, `sfx:amb_oneshot_arc_pop`, `voice:packaged:glassbone:relic_picked_up` | `chime:2note:glassbone`, `comm:score:glassbone-dema-sol-club`, `comm:voice:glassbone-cast` |
| `glassbone-02` | Night Pharmacy | `music:glass-atrium`, `sfx:harvest`, `sfx:build_complete_v2`, `sfx:prism_refract` | `comm:sfx:glassbone-bottle-tones`, `comm:voice:glassbone-cast` |
| `glassbone-03` | A City In Arrears | `music:velvet-megaplex`, `sfx:market_trade`, `sfx:relay_capture_v2` | `comm:voice:glassbone-cast` |
| `glassbone-04` | Signed In Passing | `music:neon-underpass`, `sfx:maglev_horn`, `sfx:relay_capture`, `sfx:prism_refract` | `comm:sfx:maglev-tannoy-lid`, `comm:sfx:glassbone-knit-catcher-coin`, `comm:voice:glassbone-cast` |
| `glassbone-05` | Side Effects | `music:sublevel-haze`, `sfx:emp_shockwave`, `sfx:amb_oneshot_arc_pop` | `comm:sfx:glassbone-knit-catcher-coin`, `comm:voice:glassbone-cast` |
| `glassbone-06` | Where The Streets Are Gone | `music:theme-sunken-harbor-tide`, `sfx:amb_harbor`, `sfx:amb_oneshot_ship_horn`, `sfx:sleeper_spring` | `comm:sfx:glassbone-water-door-brushes`, `comm:voice:glassbone-cast` |
| `glassbone-07` | Damages | `music:ghost-frequency`, `sfx:maglev_horn`, `sfx:air_rush` | `comm:sfx:glassbone-water-door-brushes`, `comm:voice:glassbone-cast` |
| `glassbone-08` | The Address On The Back | `music:sunken-garden`, `sfx:ion_thunder`, `sfx:airlift` | `comm:sfx:glassbone-bath-shoes-freight`, `comm:voice:glassbone-cast` |
| `glassbone-09` | Hand To Hand | `music:singularity-chase`, `sfx:relic_pickup`, `sfx:prism_refract`, `voice:packaged:glassbone:relic_picked_up` | `chime:2note:glassbone`, `comm:sfx:glassbone-bath-shoes-freight`, `comm:voice:glassbone-cast` |
| `glassbone-closing` | After The Fracture — Piano Lesson | `music:glass-atrium` | `comm:score:glassbone-piano-lesson`, `comm:voice:glassbone-cast` |

### Chitin Covenant · A Private Sunrise

| Scene ID | Title | Packaged On-Hand Cues | Auditions & Commissions |
| --- | --- | --- | --- |
| `chitin-home` | The Place For Little Things | `music:spore-canopy`, `sfx:amb_oneshot_chime` | `chime:2note:chitin`, `comm:sfx:chitin-spoon-empty-cup`, `comm:voice:chitin-cast` |
| `chitin-visit-1` | An Egg In The Wall | `music:spore-canopy` | `comm:score:chitin-sea-song-spoons`, `comm:sfx:chitin-spoon-empty-cup`, `comm:voice:chitin-cast` |
| `chitin-visit-2` | Please Carry This Taste | `music:spore-canopy`, `sfx:amb_harbor` | `comm:sfx:chitin-spoon-empty-cup`, `comm:voice:chitin-cast` |
| `chitin-visit-3` | The Unshared Meal | `music:spore-canopy` | `comm:sfx:chitin-spoon-empty-cup`, `comm:voice:chitin-cast` |
| `chitin-01` | The Bitter Patch | `music:mycelial-drift`, `sfx:pounce`, `stinger:discover-bio-glade`, `voice:packaged:chitin:relic_picked_up` | `chime:2note:chitin`, `comm:sfx:chitin-spoon-empty-cup`, `comm:voice:chitin-cast` |
| `chitin-02` | Supper | `music:bioluminescent-tide`, `sfx:harvest_v3`, `sfx:unload_v2` | `chime:2note:chitin`, `comm:sfx:chitin-fare-gate-six-tooth`, `comm:voice:chitin-cast` |
| `chitin-03` | Milk Teeth | `music:spore-canopy`, `sfx:scrap_sift`, `sfx:amb_wind` | `comm:sfx:chitin-tap-shutoff-bite`, `comm:voice:aurelia-cast`, `comm:voice:chitin-cast` |
| `chitin-04` | Forty Hooks | `music:sublevel-haze`, `stinger:discover-tunnel-portal`, `sfx:amb_oneshot_arc_pop` | `comm:sfx:chitin-wet-hood-drip`, `comm:voice:chitin-cast` |
| `chitin-05` | A Body For The Journey | `music:chitin-stampede`, `sfx:cocoon_morph`, `sfx:crystal_detonate_v3` | `comm:score:chitin-heartbeat-swallow`, `comm:voice:chitin-cast` |
| `chitin-06` | The Weight Of A Ship | `music:acid-tempest`, `sfx:sleeper_spring`, `sfx:amb_harbor` | `comm:sfx:quarry-whistle-dual-mic`, `comm:score:chitin-sea-song-spoons`, `comm:voice:chitin-cast` |
| `chitin-07` | A Hole In The Choir | `music:spore-canopy`, `sfx:amb_wind`, `sfx:airlift` | `comm:sfx:chitin-filter-pipes-feet`, `comm:voice:chitin-cast` |
| `chitin-08` | What The Mouth Is For | `music:spore-canopy`, `sfx:cocoon_morph`, `sfx:battle_rumble` | `comm:voice:chitin-cast` |
| `chitin-09` | The Length Of A Breath | `music:core-extraction`, `sfx:relic_dropped`, `sfx:harvest_v4`, `voice:packaged:chitin:relic_picked_up` | `chime:2note:chitin`, `comm:sfx:chitin-filter-pipes-feet`, `comm:voice:chitin-cast` |
| `chitin-closing` | After The Fracture — For You | `music:spore-canopy` | `comm:sfx:chitin-spoon-empty-cup`, `comm:voice:chitin-cast` |

### Aurelia Directorate · The Return Dividend

| Scene ID | Title | Packaged On-Hand Cues | Auditions & Commissions |
| --- | --- | --- | --- |
| `aurelia-home` | A Desk With A View | `music:solitude-tower`, `sfx:amb_harbor`, `sfx:amb_oneshot_ship_horn` | `chime:2note:aurelia`, `comm:sfx:aurelia-home-draining-piano`, `comm:voice:aurelia-cast` |
| `aurelia-visit-1` | Room Service | `music:solitude-tower`, `sfx:amb_harbor` | `comm:sfx:aurelia-home-draining-piano`, `comm:voice:aurelia-cast` |
| `aurelia-visit-2` | The Very Big Car | `music:solitude-tower`, `sfx:vehicle_move` | `comm:voice:broadcast-2-night-service`, `comm:voice:aurelia-cast` |
| `aurelia-visit-3` | Night Audit | `music:solitude-tower`, `sfx:amb_harbor` | `comm:sfx:aurelia-home-draining-piano`, `comm:voice:aurelia-cast` |
| `aurelia-01` | Welcome Home | `music:theme-sunken-harbor-tide`, `sfx:amb_oneshot_ship_horn`, `sfx:aegis_shield`, `voice:packaged:aurelia:relic_picked_up` | `chime:2note:aurelia`, `comm:score:aurelia-company-hymn`, `comm:sfx:aurelia-pier-shelter-bird`, `comm:voice:aurelia-cast` |
| `aurelia-02` | Cost Of Living | `music:solarpunk-canopy-morning`, `sfx:amb_solarpunk_canal`, `sfx:amb_oneshot_sp_bird`, `sfx:shield_break` | `comm:sfx:aurelia-dawn-glass-nails`, `comm:voice:aurelia-cast` |
| `aurelia-03` | The Second Column | `music:vitrix-wind`, `sfx:market_trade`, `sfx:scrap_sift_v2`, `sfx:harvest_v4` | `comm:voice:aurelia-cast` |
| `aurelia-04` | High Water Mark | `music:amber-relay`, `stinger:discover-toll-checkpoint`, `sfx:amb_highway` | `comm:score:rustborn-dance-printer`, `comm:voice:aurelia-cast` |
| `aurelia-05` | Risk Pool | `music:verdigris-transit`, `sfx:aegis_pulse`, `sfx:shield_break_v2`, `sfx:maglev_horn` | `comm:voice:aurelia-cast` |
| `aurelia-06` | An Independent Survey | `music:low-orbit-calm`, `music:orbital-burn`, `sfx:launchpad_payload_lock`, `sfx:geotap_vent` | `comm:sfx:aurelia-ballot-drum-breath`, `comm:voice:aurelia-cast` |
| `aurelia-07` | The Draw | `music:solarpunk-equinox-reckoning`, `sfx:wonder_stage`, `sfx:amb_solarpunk_commons` | `comm:sfx:aurelia-ballot-drum-breath`, `comm:voice:aurelia-cast` |
| `aurelia-08` | Going Concern | `music:skyline-mist`, `sfx:air_rush`, `sfx:airlift` | `comm:voice:aurelia-cast` |
| `aurelia-09` | Eleven Seconds Of Gold | `music:aurelia-citadel`, `sfx:aegis_shield`, `sfx:relic_alert`, `voice:packaged:aurelia:relic_picked_up` | `chime:2note:aurelia`, `comm:sfx:aurelia-pier-shelter-bird`, `comm:voice:aurelia-cast` |
| `aurelia-closing` | After The Fracture — Room With A View | `music:low-orbit-calm` | `comm:voice:aurelia-cast` |

### Rustborn Nomads · House on Wheels

| Scene ID | Title | Packaged On-Hand Cues | Auditions & Commissions |
| --- | --- | --- | --- |
| `rustborn-home` | The Rolling Garage | `music:rust-twilight`, `sfx:amb_highway`, `sfx:scrap_bolt` | `chime:2note:rustborn`, `comm:sfx:rustborn-gearbox-belt-sign`, `comm:voice:rustborn-cast` |
| `rustborn-visit-1` | The Mile Of Teeth | `music:rust-twilight`, `sfx:tow_hook` | `comm:sfx:rustborn-gearbox-belt-sign`, `comm:voice:rustborn-cast` |
| `rustborn-visit-2` | Legal Tender | `music:rust-twilight`, `sfx:amb_highway` | `comm:voice:rustborn-cast` |
| `rustborn-visit-3` | The First Delivery | `music:rust-twilight`, `sfx:amb_highway` | `comm:sfx:rustborn-tin-pavement-bell`, `comm:voice:rustborn-cast` |
| `rustborn-01` | Cash On Collection | `music:rustbasin-drift`, `sfx:tow_hook`, `sfx:repair_weld`, `sfx:canyon`, `voice:packaged:rustborn:relic_picked_up` | `chime:2note:rustborn`, `comm:sfx:rustborn-gearbox-belt-sign`, `comm:voice:rustborn-cast` |
| `rustborn-02` | Roadside Attractions | `music:theme-frontier-dust-pulse`, `sfx:convoy`, `sfx:amb_wind` | `comm:sfx:rustborn-tin-pavement-bell`, `comm:voice:rustborn-cast` |
| `rustborn-03` | Everything Goes | `music:scrapyard-siege`, `sfx:tow_hook`, `sfx:smelter_arc_pour` | `comm:sfx:suspended-piano-plank`, `comm:voice:rustborn-cast` |
| `rustborn-04` | The Free Span | `music:causeway-neon`, `sfx:amb_highway`, `sfx:bridge_holo` | `comm:sfx:rustborn-printer-concrete`, `comm:voice:rustborn-cast` |
| `rustborn-05` | The Thing Under The Floor | `music:theme-frontier-canyon-convoy`, `sfx:air_rush`, `sfx:convoy` | `comm:sfx:rustborn-printer-concrete`, `comm:voice:rustborn-cast` |
| `rustborn-06` | A House Call | `music:copper-horizon`, `sfx:siege_anchor`, `sfx:geotap_vent` | `comm:sfx:rustborn-printer-concrete`, `comm:voice:rustborn-cast` |
| `rustborn-07` | No Fixed Address | `music:rustwind-relay`, `stinger:discover-toll-checkpoint`, `sfx:bridge_holo` | `comm:sfx:rustborn-tin-pavement-bell`, `comm:voice:rustborn-cast` |
| `rustborn-08` | School's Out | `music:nomad-convoy`, `sfx:vehicle_move`, `sfx:wall_upgrade`, `sfx:repair_weld` | `comm:voice:rustborn-cast` |
| `rustborn-09` | On The Front Seat | `music:rust-twilight`, `sfx:tow_hook`, `sfx:relic_pickup`, `voice:packaged:rustborn:relic_picked_up` | `chime:2note:rustborn`, `comm:sfx:rustborn-tin-pavement-bell`, `comm:voice:rustborn-cast` |
| `rustborn-closing` | After The Fracture — The First Knock | `music:rust-twilight` | `comm:sfx:rustborn-closing-knock`, `comm:voice:rustborn-cast` |

### Day-12 Core Handoff Transfers & Shared Fracture Ending

| Scene ID | Stamp / Beat | Packaged On-Hand Cues | Auditions & Commissions | Chime Gate |
| --- | --- | --- | --- | --- |
| `transfer-0410-glassbone-to-chitin` | 04:10 Changing rooms → filter plate | `sfx:relic_pickup`, `sfx:prism_refract` | `chime:2note:glassbone`, `comm:voice:day12-relay-last-lift` | 2-note max |
| `transfer-0419-chitin-to-rustborn` | 04:19 Filter run → mine ramp diesel cut | `sfx:relic_dropped` | `comm:sfx:chitin-filter-pipes-feet`, `chime:2note:chitin`, `comm:voice:day12-relay-last-lift` | 2-note max |
| `transfer-0431-rustborn-to-aurelia` | 04:31 Mine road → waterline pier plate | `sfx:relic_pickup` | `comm:sfx:rustborn-tin-pavement-bell`, `chime:2note:rustborn`, `comm:voice:day12-relay-last-lift` | 2-note max |
| `transfer-0446-aurelia-to-ironbloom` | 04:46 Public pier → west gate | `sfx:aegis_shield`, `sfx:relic_alert` | `comm:sfx:aurelia-pier-shelter-bird`, `chime:2note:aurelia`, `comm:voice:day12-relay-last-lift` | 2-note max |
| `transfer-0455-ironbloom-to-joint-yard` | 04:55–05:02 West gate → white line | `sfx:bridge_collapse_v3` | `comm:sfx:foundry-gate-brakes-chalk`, `chime:2note:ironbloom`, `comm:voice:day12-relay-last-lift` | 2-note max |
| **`the-fracture-last-lift`** | **White Line, Fracture & Last Lift** | `sfx:relic_pickup`, `music:tectonic-fracture`, `music:low-orbit-calm` | **`chime:3note:fracture`**, `comm:sfx:last-lift-lathe-brass-bell`, `comm:score:fracture-containment-coda`, `comm:voice:opening-nine-driver`, `comm:voice:day12-relay-last-lift` | **3-NOTE UNLOCKED** |

---

## 7. Commission Backlog by Follow-Up Issue

- **`#346` — Campaign Score (10 Suno MCP cues; 18 download credits remaining)**: `comm:score:vesper-opening-nine`, `comm:score:ironbloom-hall-march`, `comm:score:ironbloom-band-loop`, `comm:score:glassbone-dema-sol-club`, `comm:score:glassbone-piano-lesson`, `comm:score:chitin-heartbeat-swallow`, `comm:score:chitin-sea-song-spoons`, `comm:score:aurelia-company-hymn`, `comm:score:rustborn-dance-printer`, `comm:score:fracture-containment-coda`.
- **`#347` — Campaign SFX & Field Recordings (29 ElevenLabs MCP cues)**: Full production beds and diegetic foley mapped to exact sheets in [audioCueSheet.ts](../../src/engine/campaign/audioCueSheet.ts) (from steel-floor hammers, cooling-pit ticks, suspended piano planks, dual-mic quarry whistles, hot ironing presses, contact-mic bottle tones, and bare-cup spoon taps to the Joint Yard lathe, operating-booth brass bell, and polar ice shear).
- **`#348` — Campaign Voices & Broadcasts (10 ElevenLabs TTS / ensemble packs)**: Number Nine driver, Broadcasts 1–3, all five faction character casts (including Director borrowed-to-native voice shift mid-breath in Aurelia M8, Index younger player voice in Glassbone M3, six-voice single breath in Glassbone M5, and nine adult pupils in Rustborn M8), plus the Day-12 relay and ten Last Lift passenger groups.
