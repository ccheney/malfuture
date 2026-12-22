# Campaign Voice Casting, Provenance & Radio Direction · The Last District

[The Last District](README.md) · [Campaign Audio Cue Sheet](audio-cue-sheet.md) · [Battlefield Audio](../battlefield-audio.md) · [88.4 Radio Archive](city/radio.md) · Issue `#348`

This casting bible defines the vocal identities, source permissions, ElevenLabs MCP provenance, spatial/medium filter chains, timed transcripts, alternate readings, and silent-mode readable parity for **MALFUTURE: The Last District**.

The field and radio contracts live in [voiceCatalog.ts](../../src/engine/campaign/voiceCatalog.ts) and [voiceController.ts](../../src/engine/campaign/voiceController.ts), backed by 75 local 96 kbps mono MP3 recordings and [provenance.json](../../assets/sfx/voices/en/campaign/provenance.json) under `assets/sfx/voices/en/campaign/`, verified end-to-end by [campaignVoice.test.ts](../../tests/campaignVoice.test.ts).

---

## 1. Speaker-Identity Direction Across Mediums

Campaign voices move continuously between private rooms, open streets, municipal tannoys, iron gate horns, sterile orbital faceplates, and unreliable fading radios. Medium filters color the space and hardware — never the identity of the speaker:

- **Core vocal invariance**: Every character retains a single primary ElevenLabs `voice_id` and delivery cadence across private, public, and degraded channels. When Chair Venn drops from an outdoor PA speaker into a captured cab mic (`ironbloom-08`), or Pell moves from private confession (`glassbone-05`) to the brass quarry-to-filter radio (`chitin-09`), the bandwidth tightens while phrasing, pitch center, and rhythm remain immediately recognizable.
- **One deliberate narrative exception — The Director’s Voice Change**: From Day 1 (`aurelia-01`) through the Day 11 cancellation desk (`aurelia-08`), the Orbital Director wears Grandmother Gale’s inherited throat microphone and gold faceplate (`hpp4J3VqNfWAUOO0d1Us`, formal American English on `orbital_telemetry`). The moment the Director broadcasts June’s 05:17 sea-gate photograph to Vesper, the board revokes the inherited voice mid-breath, leaving the Director’s own small, high, unfiltered native voice (`lx89UDneDIMTZMGHnvS1` on `private_close`). The speaker ID (`orbital-director`) never changes; the acoustic medium and timbre shift permanently.
- **Zero remote runtime playback**: All 355 English campaign recordings ship under `assets/sfx/voices/en/campaign/` and resolve exclusively via `resolveAssetUrl()` from `src/engine/assetUrl.ts`. No runtime CDN or streaming dependency is permitted.

---

## 2. Campaign Cast & Source Permissions

The English cast uses locally packaged ElevenLabs recordings. The original sessions used Flash 2.5. The American recast and narrated scenes use Eleven v4. The source ledgers identify the take and voice used for each role in flow `pRUcXEmpdNppwtKXbNm2`.

| Speaker ID (`#327`) | Character | Faction | ElevenLabs `voice_id` | Voice Name & Category | Mediums | Vocal Direction & Identity Invariants |
| --- | --- | --- | --- | --- | --- | --- |
| `pell` | **Pell** | Glassbone | `XrExE9yKIg1WjnnlVkGX` | Matilda (`premade`) | `private_close`, `street_witness`, `radio_unreliable` | Weary, matter-of-fact American alto; holds unmistakable phrasing from quiet Bed 12 briefings to Day-12 brass radio. |
| `tik` | **Tik** | Chitin | `cgSgspJ2msm6clMCkdW9` | Jessica (`premade`) | `private_close`, `radio_unreliable` | Bright, light, singular youthful voice — never insect-layered; survives bathhouse shaft radio fading. |
| `aunt-coil` | **Aunt Coil** | Rustborn | `FNhoq0qHG3T8YOWzBtd6` | Allison (`professional`) | `private_close`, `radio_unreliable` | Southern US road mechanic with dry timing and a quick retort. Keep the twang through the CB filter. |
| `venn` | **Chair Venn** | Ironbloom | `pqHfZKP75CvOlQylNhV4` | Bill (`premade`) | `public_tannoy`, `radio_unreliable`, `private_close` | Weathered older American baritone; deliberate union-hall cadence survives the thin M8 cab microphone. |
| `orris` | **First Director Orris** | Aurelia | `pNInz6obpgDQGcFmaJgB` | Adam (`premade`) | `orbital_telemetry`, `public_tannoy`, `radio_unreliable`, `private_close` | A composed American boardroom voice. Crisp consonants carry through Spire dropouts. |
| `june` | **June** | Aurelia | `EXAVITQu4vr4xnSDxMaL` | Sarah (`premade`) | `private_close`, `radio_unreliable`, `orbital_telemetry` | Calm, attentive young American voice; immediate contrast against Orris even on a shared gold faceplate. |
| `orbital-director` *(pre-change)* | **Orbital Director** *(Borrowed Gale Voice)* | Aurelia | `hpp4J3VqNfWAUOO0d1Us` | Bella (`premade`) | `orbital_telemetry` | A formal American voice inherited from Grandmother Gale until the Day 11 broadcast. |
| `orbital-director` *(post-change)* | **Orbital Director** *(Native Voice)* | Aurelia | `lx89UDneDIMTZMGHnvS1` | Bloom (`professional`) | `private_close` | Small, delicate, unadorned native voice exposed mid-breath when Gale’s faceplate voice is revoked (`aurelia-08` / `09`). |
| `forge-marshal` / `gate-scale` | **Gate 47 & Scale** | Ironbloom | `nPczCjzI2devNBz1zQrb` | Brian (`premade`) | `gate_megaphone` | Deep, calm municipal baritone projected through Gate 47’s industrial horn across Day 1 scale, Day 12 lowering, and archival tape. |
| `tack` | **Tack** | Ironbloom | `iP95p4xoKVk53GoZ742B` | Chris (`premade`) | `street_witness`, `private_close` | Warm, quick-footed working-class voice; contrasts clearly with Venn’s elder weight and Gate 47’s horn. |
| `nine-driver` | **Number Nine Driver** | Neutral | `cjVigY5qzO86Huf0OWal` | Eric (`premade`) | `public_tannoy`, `radio_unreliable` | Calm, courteous municipal transit tenor delivering the 31-kilo Bell fare like routine passenger service. |
| `sweeper` | **Night Service Sweeper** | Neutral | `SAz9YHcvj6GT2YYXdXww` | River (`premade`) | `radio_unreliable`, `street_witness` | Dry, unhurried, gender-neutral civic road-machine voice from Day 5 viaduct call to Day 10 Pentad carpet. |
| `sunday` | **Mayor Sunday** | Rustborn | `nyQ6Ftl3gFwx4EgtQvN1` | Dolly (`professional`) | `public_tannoy`, `street_witness` | Warm Southern drawl and unhurried civic authority. Wade narrates the Rustborn endings. |
| `long-mother` | **Long Mother** | Chitin | `xlicDQTKpL4FQEp0IehJ` | Autumn (`professional`) | `street_witness`, `private_close` | Deep smoky alto carrying immense patience; sharp register contrast against Tik’s solo voice. |
| `noreen-fruit` | **Noreen Fruit (88.4)** | Neutral | `R3QJYqqioGZ3Zw1ia9En` | Erin – Rock Radio Storyteller (`professional`) | `radio_unreliable` | American late-night host handling live 88.4 FM air checks and soap-color corrections. |
| `radio-announcer` / `yard-clerk` | **Union Radio & Joint Yard Clerk** | Ironbloom / Neutral | `HWWrpkZp1tOF9N7Hko0Y` | Jeff Wells (`professional`) | `public_tannoy` | Clear American public address voice reading Triad recall terms and Fracture lift calls. |
| `salvager-orange-cab` | **Orange-Cab Salvager** | Neutral | `CwhRBWXzGAHq8TQ4Fs17` | Roger (`premade`) | `street_witness` | Laid-back street baritone on Pentad Concourse during Broadcast 1 (*The Missing Note*). |

---

## 3. Original #348 session ledger (historical)

- **Shared ElevenLabs Flow ID**: `pRUcXEmpdNppwtKXbNm2` (*MALFUTURE Campaign Voices (#348)*)
- **Model**: `eleven_flash_v2_5` (`generations_count: 1` for every master)
- **Total Masters Synthesized**: **34** (plus **6** deterministic `ffmpeg` spatial/medium/transition derivations = **40 packaged MP3s**)
- **Encoding**: 44.1 kHz, mono (1 ch), 96 kbps CBR MP3, zero ID3 padding bloat (~3.02 MB total across all 40 files)
- **Loudness & True Peak Audit**: The original masters sat inside `CATEGORY_LOUDNESS_BUDGETS.voice` (**−19.0 to −14.0 LUFS**, measured range **−17.8 to −16.5 LUFS**) with zero clipping (measured true peaks **−3.6 to −1.3 dBFS**, strictly below the **−1.0 dBFS** ceiling).
- **Credits Spent (`#348`)**: **1,814.50 billed credits** (`1,815` account usage delta from `59,582` → `61,397`; **23,819 credits remaining** out of `85,216` — 18.1% of the 10,000-credit budget cap).
- **Current per-file provenance**: [assets/sfx/voices/en/campaign/provenance.json](../../assets/sfx/voices/en/campaign/provenance.json) records every file’s `voiceId`, `flowId`, `nodeId`, `sessionId`, `generationId`, `modelId`, `sourcePermission`, measured `durationMs`, EBU R128 `integratedLufs` / `truePeakDbfs`, and spectral metrics.

---

## 4. Spatial & Medium Filter Presets

All six medium presets protect the **2.7 kHz speech intelligibility pocket** and duck battlefield SFX (`−5.5` to `−7.5 dB` around **2.7 kHz**) and campaign underscore (`−5.0` to `−6.5 dB` around **2.35 kHz**), matching [battlefield-audio.md](../battlefield-audio.md) and [audio-cue-sheet.md](audio-cue-sheet.md). Public tannoys, orbital feeds, and unreliable radios always pan center (`pan = 0`) so speech never leaks hidden Fog-of-War bearings.

| Medium | Badge (Silent Mode) | Bandpass | Presence / Intelligibility | Reflections | Duck SFX / Music | Usage |
| --- | --- | --- | --- | --- | --- | --- |
| `private_close` | `[PRIVATE LINE]` | 85 Hz – 11.5 kHz | +1.6 dB @ 2.7 kHz | Dry | −6.0 / −5.5 dB | Private quarters, cabs, post-change native Director, optional close barks. |
| `orbital_telemetry` | `[ORBITAL TELEMETRY]` | 260 Hz – 3.65 kHz | +2.2 dB @ 1.45 kHz, +2.8 dB @ 2.7 kHz | Dry | −6.5 / −6.0 dB | Kite executive links, pre-change Grandmother Gale faceplate voice, Orris telemetry. |
| `public_tannoy` | `[PUBLIC TANNOY]` | 190 Hz – 5.2 kHz | +2.6 dB @ 2.7 kHz | 42 / 96 ms | −7.0 / −6.0 dB | Pentad Assembly PA, Triad Foundry speakers, Number Nine opening PA, Joint Yard. |
| `gate_megaphone` | `[GATE 47 MEGAPHONE]` | 280 Hz – 3.45 kHz | +3.4 dB @ 2.05 kHz, +2.2 dB @ 2.7 kHz | 54 / 122 / 210 ms | −7.5 / −6.5 dB | Gate 47 threshold scale, present greeting/warning, and archival decades-apart tape. |
| `radio_unreliable` | `[UNRELIABLE RADIO]` | 380 Hz – 2.8 kHz | +2.6 dB @ 1.9 kHz, +1.8 dB @ 2.7 kHz | 24 ms + RF floor | −6.5 / −6.0 dB | Viaduct Night Service, 88.4 FM, Spire carrier breakup, thin cab mic, Day-12 relay. |
| `street_witness` | `[STREET WITNESS]` | 95 Hz – 9.5 kHz | +1.8 dB @ 2.7 kHz | 28 / 68 ms | −5.5 / −5.0 dB | Open-air quays, Pentad steps, School road window, quarry filter entrance. |

### Measured Acoustic Identity Comparisons

| Comparison Pair | File A → File B | Measured Shift (Verified via `ffprobe` / PCM Spectrum) |
| --- | --- | --- |
| **Director’s Voice Change** | `director_pre_change_gale_mic.mp3` → `director_post_change_native.mp3` | The centroid drops from 1,713 Hz to 730 Hz. Presence at 1.5–4 kHz falls from 45.0% to 2.0%. The transition uses the same two source takes. |
| **Chair Venn Open PA vs Cab Mic** | `venn_ib08_had_the_floor.mp3` → `venn_ib08_cab_thin.mp3` | The cab mic has 82.1% of its energy below 1.5 kHz, down from 86.7%. Presence rises from 12.9% to 17.8%. |
| **Gate 47 Present vs Archival Tape** | `gate47_ib09_pleasant_day.mp3` → `gate47_ib09_archival_decade.mp3` | Both use the same 91 Hz machine carrier. The archival tape lowers the spectral centroid from 1,102 Hz to 941 Hz. |
| **Orris Clear PA vs Spire Breakup** | `orris_hearing_sunday_count.mp3` → `orris_hearing_aurelia_breakup.mp3` | Low-band energy falls from 83.0% to 79.0% while two carrier dips interrupt the sentence. |
| **Pell Direct Witness vs Brass Radio** | `pell_gb09_handover_witness.mp3` → `pell_gb09_radio_relay.mp3` | Energy above 4 kHz falls from 6.3% to 0.9% across the radio relay. |
| **Tik Close vs Bathhouse Shaft Radio** | `tik_ch01_get_out.mp3` → `tik_gb08_radio_fading.mp3` | Midband concentration rises **25.9% → 50.3%** with subterranean shaft reflection and fade modulation. |

---

## 5. Stable Line IDs, Alternate Readings & 8-Locale Resolution

- **Stable Line IDs (`#327` parity)**: Primary voice entries bind directly to stable IDs in `src/game/campaign/narrative/register/` (`shared-opening-film-baths`, `shared-b2-closed-section`, `shared-b3-how-many-in-sunday`, `shared-b3-very-big-car`, `ib-01-brief-second-shift`, `ib-08-you-had-the-floor`, `ib-09-brief-let-me-in`, `gb-01-brief-good-job`, `gb-05-pell-confession`, `gb-09-witness-handover-chitin`, `ch-01-opening-get-out`, `ch-02-brief-feed-doors`, `au-08-brief-borrow-face`, `au-08-act-of-nature`, `rb-01-brief-two-features`, `rb-04-brief-original-kite`, `shared-fracture-triad-underneath`, `shared-last-lift-school-road`), alongside stable optional bark and 88.4 radio IDs (`ib-bark-tack-weld`, `gb-bark-pell-route`, `ch-bark-tik-spoon`, `au-bark-june-missed-visit`, `rb-bark-coil-missed-visit`, `radio-884-last-request`).
- **Missed-Visit & State-Driven Alternates**:
  - `shared-b3-very-big-car`: selects `voice:sweeper:b3-visited-by-june` when `aurelia-visit-2` was completed personally, or `voice:sweeper:b3-missed-visit` (crediting the hotel attendant) when skipped.
  - `au-bark-june-missed-visit`, `ib-bark-tack-weld`, `gb-bark-pell-route`, `rb-bark-coil-missed-visit`: fire only when their corresponding home visit (`aurelia-visit-2`, `ironbloom-visit-3`, `glassbone-visit-1`, `rustborn-visit-2`) was missed, and skip cleanly if completed.
  - `shared-b3-how-many-in-sunday`: swaps between `voice:orris:b3-hearing-spire-breakup` and `voice:orris:b3-hearing-clear` based on Aurelia Sovereign Spire Stage 3 completion.
  - `ib-08-you-had-the-floor`: swaps between open speaker (`voice:venn:ib08-open-speaker`) and thin captured cab mic (`voice:venn:ib08-cab-thin`).
  - `au-08-act-of-nature` / `au-08-director-voice-change`: switches cleanly from Grandmother Gale’s borrowed orbital voice to the mid-breath revocation clip and post-change native voice via `triggerDirectorVoiceChange()`.
- **Locale Variants (`vite.config.ts` desktop slimming parity)**: `resolveCampaignVoiceLocaleAsset(entryId, locale)` supports all 8 `SUPPORTED_LOCALES` (`en`, `zh-CN`, `ru`, `de`, `es`, `ko`, `ja`, `uk`). English assets resolve natively under `assets/sfx/voices/en/campaign/<stem>.mp3`; non-English locales carry their canonical `BCP47_SPEECH_LANG` tag and expected `assets/sfx/voices/<locale>/campaign/<stem>.mp3` path while falling back deterministically to `en` until localized dubs are added.

---

## 6. Timed Transcripts, Interruption & Silent-Mode Accessibility Checklist

- **Timed Transcripts**: Every single mandatory and optional voice entry defines strictly ordered, non-overlapping `TimedTranscriptCue` spans (`0 <= startMs < endMs <= durationMs`) aligned to measured `ffprobe` durations and detected speech boundaries, carrying `speaker`, `medium`, verbatim `text`, and plain `audioCueDescription`.
- **Interrupted Barks**: Optional barks (`interruptible: true`) preempt cleanly when a mandatory briefing or urgent player order arrives (`interruptWithUrgentOrder()` / `playEntry()`). The controller immediately releases the interrupted audio handle (zero orphan handles), records exact `interruptedAtMs`, `spokenCues`, and `droppedCues`, and guarantees stale future captions never leak onto the HUD.
- **Sound-Disabled / Silent-Mode Parity**: Calling `setSoundDisabled(true)` suppresses all audio handles (`activeAudioHandleCount === 0`, `audioSuppressed === true`) while running the exact same queue, interruption, missed-visit, Gate 47, and Director-change state machine. `renderSilentVoiceFeed(nowMs)` and `getReadableCaptionSnapshot(nowMs)` emit identical speaker labels, medium badges, active timed transcript cues, and plain audio descriptions — including explicit cues for the Director’s mid-breath voice revocation — guaranteeing 100% playability with sound off.

## 7. Field dispatches

The [mission sheets](operations/README.md) supply the opening exchanges. For the 28 previously silent mission openings, [field dispatches](../../src/game/campaign/narrative/fieldDispatches.ts) adapt a short exchange into one speaker's account. The same text drives the briefing, timed transcript and offline caption. Seven more readings keep later confessions, handovers and closing scenes out of the opening brief. Ten missions retain their original leads. The first transmission plays at briefing, can be replayed there, and continues across deployment. Tack answers the scale on the return to Gate 47.

The second session used 1,836 credits for 35 additional Flash 2.5 masters on the original flow. This brings the total to 69 masters and 75 packaged recordings. All new takes use the nine returning cast voices listed above. The [ledger](../../assets/sfx/voices/en/campaign/provenance.json) records the source, script, mono encode, measured loudness, true peak and duration for each take. Tack’s original recording combined his first greeting with the final approach. The first chapter now ends the take after “Hello, Forty-Seven.” A separate Day 12 reading carries the second half. The original session accounting in section 3 is historical.

## 8. English story recordings

The [English script](the-last-district.md) has 134 scenes and 210 recordings. Another 75 clips cover field dispatches and radio calls, and 70 cover the civilian archive.

| Local ledger | Edits | Coverage |
| --- | ---: | --- |
| [Chapter recordings](../../assets/sfx/voices/en/campaign/broadcasts/chapter-provenance.json) | 71 | Five introductions, 45 chapter readings, 15 home visits, The Twelve Days and The Lamp at the Clinic |
| [Public broadcasts](../../assets/sfx/voices/en/campaign/broadcasts/provenance.json) | 64 | The Number Nine, The Missing Note, Night Service and Public Hearing, including the command and hearing variations |
| [The Last Lift](../../assets/sfx/voices/en/campaign/broadcasts/finale-provenance.json) | 75 | The last mile, six Fracture shots, five landings, ten freight outcomes, the view from the landing, two common codas and ten closing readings |

Each faction keeps its narrator from the opening through nine chapters, three home visits, the clinic, Night Service, the Public Hearing and both endings. Nineteen scenes share a script across all five commands. Each performance has its own recording and cue times. The 11 recordings in the world prologue keep Erin as narrator. Named characters keep their own voices.

| Command | Narrator | Treatment |
| --- | --- | --- |
| Ironbloom Syndicate | Vane | A lower double and a short foundry reflection |
| Glassbone Collective | Serena | Airy upper harmonies with a glass resonance |
| Chitin Covenant | Nayva | Quiet pitch-shifted doubles and a pulse tied to syllables |
| Aurelia Directorate | Summer | A close throat microphone and a soft choir on vowels |
| Rustborn Nomads | Wade | A Southern US drawl with tube saturation and a short cab reflection |

The two revisions approved for Chitin and Aurelia use half the previous insect and choir returns. Speech and effects are mixed into each file. Command folders hold the new recordings, with no duplicate loose files. The three ledgers record the selected take, voice ID and mix measurements. Each of the 258 faction narration passages uses the Command Narration flow identified by `commandNarrationFlowId`. The scene ID selects the script and shot sequence. The command ID selects the audio file and timing, including the Fracture chime and Rustborn door knock.

Erin (`R3QJYqqioGZ3Zw1ia9En`) narrates the shared world prologue in American English. She reads the boy’s question and the driver answers in Eric’s voice. The chair gives the boy’s mother a seat. The cap the boy finds belongs to Nim. Keep the tone conversational through the end of the paragraph. The [ElevenLabs performance directions](https://elevenlabs.io/docs/overview/capabilities/text-to-speech/best-practices) appear only in the ledgers. Reused readings retain their original generation IDs.

Rustborn speakers have distinct Southern US voices. Dolly plays Mayor Sunday, Allison plays Aunt Coil and Boone (`xiyHt09wl4mDxnQ0J8kE`) plays Scrapjack. Boone and Bella also voice the [English Rustborn and Aurelia radio calls](../../tools/voice-scripts/english-radio-provenance.json). Other languages keep their existing game audio. Translated campaign speech is deferred.

### Mixing and timing

- The median pace across the faction narration takes is 172 words per minute. Use the original English takes. Cap any extension at 13% and pitch adjustment at 5% so a short line can keep its natural cadence. Match the spectrum against the opening and ride the gain between sentences before leveling the scene.
- For the shared narrator, the direct signal carries the consonants. Mix in a formant-preserving double a fourth below at 14.5%, a 12-band vocoder at 8.4% (97 and 146 Hz carriers) and a narrow radio return at 9% (67 Hz modulation and a 5.26 ms delay). Gate the hiss with the speech envelope. These layers are baked into the recording. Playing it through the tactical vocoder again would double the effect.
- Machine characters use a separate parallel 16-band vocoder. Measure the speech envelope from 120 Hz to 4.9 kHz, then drive a pair of softened sawtooth carriers a fifth apart. Blend the result under the actor, with a 4.65 ms reflection and gentle ring modulation. The driver uses 114 Hz at 34.6% and the sweeper uses 157 Hz at 31.3%. June and Orris use 20.3% and 22.5%. These settings are in each recording's `machineVoice` entry. `machineQuotes` gives the local in and out times in milliseconds, with the speaker for dialogue inside a longer reading.
- The machine effect is baked into all 64 applicable field edits. The Director loses it at 2.425 seconds in the faceplate transition. The native voice, the human evacuation call and Chitin speech stay outside this effect.
- Finished story files measure −17.75 to −17.37 LUFS with true peaks at or below −2.07 dBTP. The street and rain beds use separate gain trims of 0.29 and 0.098. One ambience loop plays at a time and fades in over 800 ms. Hold music under the speech through pauses.
- [Cue times](../../src/game/campaign/broadcasts/recordings.ts) follow the encoded English track. [Playback](../../src/ui/campaignSpeechClock.ts) holds the picture during loading, speech and pause. Missing audio uses the authored scene clock. The tram chimes after “The Nine rang twice.” The third note stays reserved for the Fracture.
- Keep the subtitle slot fixed even when empty. Show spoken lines by default. Players can turn subtitles off during playback. The selected lift and saved decisions about Venn and Rill determine the closing readings.

The [art ledger](visual-provenance.json) gives both the selected PNG checksum and the shipped JPEG checksum for each shipped painting. The [timecodes](../../src/game/campaign/broadcasts/sceneCuts.json) use milliseconds from the start of the corresponding MP3. Recheck them whenever a take changes.

The [picture cuts](../../src/game/campaign/broadcasts/pictureCuts.json) pair the zero-based index of a spoken cue with its picture in each recording. The [expanded shot list](additional-stills.md) covers the additional paintings. Only names in [the installed list](../../src/game/campaign/broadcasts/availableStills.json) are loaded. The previous picture or the chapter cover stays on screen until the next available shot.

### Chitin Covenant narration

The Chitin mix retains Nayva’s delivery and uses a gain of 0.784 on her direct speech. The upper and lower doubles use pitch ratios of 1.535 and 0.825. Their gains are 0.1185 and 0.0615. Flutter, rasp and ring modulation use 0.061, 0.013 and 0.0405 before normalization. All layers follow the source duration.

## 9. Civilian archive readings

The [reading ledger](../../assets/sfx/voices/en/campaign/archive/provenance.json) pairs each of the 70 entries with its English ElevenLabs recording. Erin reads the same text the archive displays. The item ID picks the recording, including for entries whose original sound cue describes music, room tone or a cast. The desk and the live mission share the same voice controls.

The readings use the story narrator’s restrained transmission filter and a target of −17.5 LUFS. The [archive tests](../../tests/campaignArchive.test.ts) check the hashes of the visible text and packaged MP3 for each item. A change to the text calls for a new reading of that item.
