# Campaign locales and accessible transcripts verification

> This report records a previous revision. See the [integration review](../integration-review.md) for current playthroughs, voice counts and release gaps.

All eight supported locales (`en`, `de`, `es`, `ja`, `ko`, `ru`, `uk`, `zh-CN`) pass parity, accessible transcript, offline reading, single-locale desktop voice packaging, layout budget, and spoiler exclusion checks for *MALFUTURE: The Last District* (GitHub issue #409).

## Coverage across all eight locales

Each locale ships an alphabetically sorted `src/i18n/locales/<locale>/campaign.json` catalog with 327 keys (2,616 total localized entries), wired into `loadLocaleCatalog` and `loadCampaignLocaleCatalog` in `src/i18n/index.ts`.

Verified coverage per locale:

- Five faction commands (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`): faction names aligned verbatim with `lore.faction.<id>.name`, callsigns/roles, book titles, home titles, command promises, act headers, and 15 home visits.
- All 45 campaign missions: mission titles and primary order summaries (`campaign.mission.<id>.title` and `.order`).
- Earned plans and chapter roster labels (`campaign.plans.*`): chapter unlock banners, category labels, tab labels, and detachment notices with zero unrevealed future plan names and no `READY` structure state.
- Side jobs (`campaign.sideJob.*`): status badges, accept/abandon/complete notices, departure bay return prompt, deliberate-action clock notice, and reward grant banner.
- Civilian archive (`campaign.archive.*`): all 10 collection titles and summaries, all 5 linked investigations, Harbor Light dawn edition headers, 88.4 Radio air-check headers, publication versus enclosed-record date labels, and all 5 alternate recovery notices.
- Broadcasts and finale (`campaign.broadcast.*`, `campaign.lastLift.*`, `campaign.ending.*`): opening film, three public broadcasts, Aurelia signal interruption notice, white-line docking prompt, all 5 Last Lift roads, all 10 passenger options and outcomes, Month 11 containment, the Blackout Megaplex hospital dispute, and all 5 personal closing endings.
- Accessibility and speech metadata (`campaign.a11y.*`): all 18 voice cast speaker labels, all 6 acoustic medium badges, interrupted-caption and silent-mode notices, reduced-motion framing banner, missing-audio fallback banners, offline badge, and 10 non-color timed-action indicators.

Proper-name preservation is verified across all seven non-English locales so character and world names (`Vesper`, `Kite`, `Pentad`, `Pell`, `Tik`, `Venn`, `Orris`, `June`, `Sunday`, `Coil`, `Tack`) are preserved or phonetically transliterated rather than translated literally as calendar dates, toys, or hardware.

## Transcript timing, knowledge gating, reduced motion, and layout stress

Verification helpers in `src/i18n/campaignTranscripts.ts` exercise live campaign controllers directly:

- **Speaker identity and interruption timing**: `CampaignVoiceController` timelines with optional-bark preemption (`voice:tack:optional-weld-bark` interrupted mid-clip by `voice:yard-clerk:day12-helios-away`), queued mandatory lines, Gate 47 horn speech, and the Aurelia M8 mid-breath Director voice shift pass `verifyVoiceFeedTranscriptIntegrity` across all eight locales. Playback windows are monotonic and non-overlapping, dropped bark cues do not leak into captions, `orbital-director` keeps a stable `speakerId` across the medium drop from `orbital_telemetry` to `private_close`, and silent mode matches audio-enabled captions 1-to-1 with zero allocated audio handles.
- **Blocked and unwitnessed clues**: `projectLocalizedGatedCaptions` consumes `projectCampaignCaptionObservation` from `src/game/campaign/knowledgeGate.ts`. Fog-blocked local speech and stealthed shutter audio never appear in localized player captions or transcripts, while witnessed cues and public dispatches project without mutating simulation state.
- **Reduced motion**: `buildLocalizedBroadcastTranscript`, `CampaignBroadcastPlayer`, `FractureStageController`, and `LastLiftDeliveryController` disable camera sweep and camera shake (`cameraShakeIntensity === 0`) when reduced motion is active while preserving static composed frames, full timed captions, and plain sound descriptions.
- **Non-color timed-action equivalents**: all 10 timed-action categories (`staged`, `live`, `warning`, `critical`, `held`, `met`, `expired`, `rail_window`, `quarry_whistle`, `cooling_steel`) pair a geometric glyph (`◆`, `◷`, `▲`, `⏸`, `✓`, `✕`, `⚑`) with localized state text and `mm:ss` clock output (`reliesOnColorAlone: false`).
- **Large-string layout budgets**: worst-case placeholder substitution tests (`auditCampaignLocaleLayoutBudgets`) confirm zero unresolved `{placeholder}` tokens and zero overflows across every HUD and briefing slot class.

| Locale | Keys | Max expansion vs `en` | Button (max 40) | Badge (max 52) | Speaker (max 44) | Title (max 76) | Timer (max 96) | Banner (max 160) | Body (max 260) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `en` | 327 | 1.00x | 20 | 35 | 26 | 52 | 63 | 103 | 190 |
| `de` | 327 | 2.25x | 23 | 36 | 31 | 55 | 65 | 124 | 221 |
| `es` | 327 | 2.00x | 24 | 46 | 31 | 55 | 81 | 119 | 221 |
| `ja` | 327 | 1.00x | 10 | 18 | 18 | 30 | 37 | 61 | 81 |
| `ko` | 327 | 1.00x | 11 | 16 | 17 | 31 | 36 | 62 | 91 |
| `ru` | 327 | 2.25x | 22 | 42 | 33 | 48 | 60 | 106 | 198 |
| `uk` | 327 | 2.00x | 26 | 39 | 32 | 48 | 59 | 113 | 198 |
| `zh-CN` | 327 | 1.00x | 6 | 12 | 14 | 28 | 39 | 61 | 54 |

## Voice packaging, missing-audio recovery, offline reading, and leak guards

- **Per-locale voice packaging**: `shouldCopyStaticAsset` in `vite.config.ts` retains `assets/sfx/voices/<locale>/campaign/*.mp3` for the active `MALFUTURE_BUNDLE_LOCALE` and prunes the other seven locales on slim desktop builds while keeping all locales in web builds (`bundleLocale = null`). All 40 English master campaign MP3 recordings exist on disk under `assets/sfx/voices/en/campaign/`.
- **Missing-audio recovery**: `resolveLocalizedCampaignVoicePlayback` handles four recovery modes without throwing or blocking mission objectives (`objectiveBlocked: false`):
  1. `native_audio` when the requested locale MP3 exists locally and audio is enabled.
  2. `english_audio_fallback` on multi-locale web builds when localized speech audio is absent but English audio is packaged, displaying the localized fallback banner alongside full captions.
  3. `silent_transcript_recovery` on slim single-locale non-English desktop builds (where `en` audio is pruned), when sound is disabled, or when audio playback fails, delivering full timed captions and plain sound descriptions with `audioUrl: null`.
  4. `unknown_entry` when an unregistered cue ID is requested, returning safely without throwing.
- **Offline reading**: `auditOfflineCampaignReadability` and `buildOfflineArchiveReaderBundle` verify zero remote URLs (`http://`, `https://`, `ws://`, `wss://`) across all 327 keys per locale, 70 civilian archive items, 20 staged broadcast scripts, 40 packaged voice paths, and 30 epilogue stage renders across all 10 Last Lift outcomes.
- **Editorial and spoiler exclusions**: `scanCampaignCatalogForLeaks` enforces `findAuthorNoteLeaks` (`AUTHOR_NOTE_EXCLUSIONS` from `src/game/campaign/narrative/continuity.ts`), editorial/jargon regex guards (`Author note`, `Where it turns up`, `Commission`, `On hand`, `TODO`/`TBD`/`FIXME`, `staging note`, `sealed history`, build/transport terms), zero future unit/building/wonder names in `campaign.plans.*`, zero early `Apricot Street` leaks in `ironbloom-09`, and zero Tik ascent leaks in Chitin Last Lift options. Negative unit tests confirm each guard catches injected leaks.

## Verification commands

All checks were run from the repository root with `ASDF_NODEJS_VERSION=24.22.1`:

- `bun run format`
- `bun run check`
- `bun run verify:shaders`
- `bun run cpd`
- `bun run build`
- `bunx vp test run --maxWorkers=2 tests/campaignLocales409.test.ts tests/i18n.test.ts tests/campaignVoice.test.ts tests/campaignArchive.test.ts tests/campaignLastLiftDelivery.test.ts tests/repoInvariants.test.ts`
