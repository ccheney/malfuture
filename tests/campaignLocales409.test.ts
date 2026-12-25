import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'vite-plus/test';
import { getAssetRoot, setAssetRoot } from '../src/engine/assetUrl.js';
import {
  CAMPAIGN_VOICE_CAST,
  CAMPAIGN_VOICE_LINES,
  VOICE_MEDIUM_FILTER_PRESETS,
  resolveCampaignVoiceLocaleAsset,
} from '../src/engine/campaign/voiceCatalog.js';
import { CampaignVoiceController } from '../src/engine/campaign/voiceController.js';
import {
  CIVILIAN_ARCHIVE_COLLECTIONS,
  CIVILIAN_ARCHIVE_INVESTIGATIONS,
  createArchiveLedger,
  projectArchiveReaderView,
  recordArchiveEncounter,
  recordSceneryLoss,
  recoverMissedArchiveItem,
  type ArchiveRecoveryReason,
} from '../src/game/campaign/archive/index.js';
import { CampaignBroadcastPlayer, resolveBroadcastScript } from '../src/game/campaign/broadcasts/index.js';
import { CAMPAIGN_CATALOG, getAllCampaignHomeVisits, getAllCampaignMissions } from '../src/game/campaign/catalog.js';
import { CAMPAIGN_ENDING } from '../src/game/campaign/ending.js';
import { FractureStageController } from '../src/game/campaign/finale/fractureStage.js';
import { LastLiftDeliveryController } from '../src/game/campaign/finale/lastLiftDelivery.js';
import {
  createCampaignKnowledgeViewer,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
} from '../src/game/campaign/knowledgeGate.js';
import { CAMPAIGN_BROADCAST_ORDER, CAMPAIGN_COMMAND_ORDER } from '../src/game/campaign/types.js';
import {
  BCP47_SPEECH_LANG,
  CAMPAIGN_TIMED_ACTION_KINDS,
  SUPPORTED_LOCALES,
  auditCampaignLocaleLayoutBudgets,
  auditOfflineCampaignReadability,
  buildLocalizedBroadcastTranscript,
  buildLocalizedVoiceFeed,
  buildOfflineArchiveReaderBundle,
  formatTimedActionIndicator,
  getLocalizedArchiveCollectionCopy,
  getLocalizedCampaignSpeaker,
  getLocalizedInvestigationCopy,
  getLocalizedLastLiftOptionCopy,
  getLocalizedMissionCopy,
  getLocalizedVoiceMediumBadge,
  initI18n,
  loadCampaignLocaleCatalog,
  loadLocaleCatalog,
  projectLocalizedGatedCaptions,
  resolveLocalizedCampaignVoicePlayback,
  scanCampaignCatalogForLeaks,
  setLocaleForTest,
  t,
  verifyVoiceFeedTranscriptIntegrity,
  type MessageCatalog,
  type SupportedLocale,
} from '../src/i18n/index.js';
import { shouldCopyStaticAsset } from '../vite.config.js';

const ROOT = resolve(import.meta.dirname, '..');

function extractPlaceholders(str: string): string[] {
  return [...new Set([...str.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]))].sort();
}

function readDiskCampaignJson(locale: SupportedLocale): Record<string, string> {
  const path = join(ROOT, `src/i18n/locales/${locale}/campaign.json`);
  assert.ok(existsSync(path), `Missing campaign locale catalog: ${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
}

// ---------------------------------------------------------------------------
// Acceptance Check 1: All 8 locales cover commands, 45 missions, earned plans,
// side jobs, archive, broadcasts, Last Lift choices/outcomes, endings & a11y
// with 100% key/placeholder parity and genuine non-English translations.
// ---------------------------------------------------------------------------

test('#409 Check 1: all 8 locales ship sorted campaign.json with 100% key, placeholder, and catalog coverage parity', async () => {
  assert.equal(SUPPORTED_LOCALES.length, 8);
  const enDisk = readDiskCampaignJson('en');
  const enKeys = Object.keys(enDisk);
  assert.deepEqual(enKeys, [...enKeys].sort(), 'en/campaign.json keys must be sorted alphabetically');
  assert.ok(enKeys.length >= 300, `Expected >= 300 campaign localization keys (got ${enKeys.length})`);

  const enLoaded = await loadCampaignLocaleCatalog('en');
  assert.deepEqual(Object.keys(enLoaded).sort(), [...enKeys].sort());

  const recoveryReasons: readonly ArchiveRecoveryReason[] = [
    'missed_home_visit',
    'missed_in_mission',
    'post_chapter_reprint',
    'scenery_destroyed',
    'wrong_shore_campaign',
  ];

  // Proper-name speaker labels legitimately identical in Latin-script locales (de/es)
  const latinProperNameKeys = new Set([
    'campaign.a11y.speaker.june',
    'campaign.a11y.speaker.pell',
    'campaign.a11y.speaker.tack',
    'campaign.a11y.speaker.tik',
  ]);
  const formatOnlyKeys = new Set(['campaign.a11y.captionLive']);

  // Forbidden naive literal translations of proper names (June/Sunday/Coil/Kite)
  const mistranslatedProperNameChecks: Readonly<Record<string, RegExp>> = {
    de: /\b(?:Juni|Sonntag|Tante Spule|Drachen)\b/,
    es: /\b(?:Junio|Domingo|Tía Bobina|Cometa)\b/,
    ja: /(?:日曜日|6月|凧)/,
    ko: /(?:일요일|6월)/,
    ru: /\b(?:Июнь|Воскресенье|Тётя Катушка)\b/i,
    uk: /\b(?:Червень|Неділя|Тітка Котушка)\b/i,
    'zh-CN': /(?:星期日|六月|风筝)/,
  };

  for (const loc of SUPPORTED_LOCALES) {
    const disk = readDiskCampaignJson(loc);
    const keys = Object.keys(disk);
    assert.deepEqual(keys, [...keys].sort(), `${loc}/campaign.json keys must be sorted alphabetically`);
    assert.deepEqual(keys, enKeys, `${loc}/campaign.json keys must match en/campaign.json exactly`);

    const campaignCat = await loadCampaignLocaleCatalog(loc);
    const mergedCat = await loadLocaleCatalog(loc);
    for (const k of enKeys) {
      assert.equal(campaignCat[k], disk[k], `${loc}: loadCampaignLocaleCatalog mismatch for ${k}`);
      assert.equal(mergedCat[k], disk[k], `${loc}: merged loadLocaleCatalog missing/mismatched ${k}`);
      assert.ok(disk[k].trim().length > 0, `${loc}:${k} must be non-empty`);
      assert.deepEqual(
        extractPlaceholders(disk[k]),
        extractPlaceholders(enDisk[k]),
        `${loc}:${k} placeholder mismatch`
      );
      if (loc !== 'en') {
        const allowIdentical = formatOnlyKeys.has(k) || ((loc === 'de' || loc === 'es') && latinProperNameKeys.has(k));
        if (!allowIdentical) {
          assert.notEqual(disk[k], enDisk[k], `${loc}:${k} must be genuinely translated (not English dump)`);
        }
        const badProperRe = mistranslatedProperNameChecks[loc];
        if (badProperRe) {
          assert.equal(
            badProperRe.test(disk[k]),
            false,
            `${loc}:${k} appears to mistranslate a proper name: "${disk[k]}"`
          );
        }
      }
    }

    // Command names align verbatim with lore.json faction names across all 8 locales
    for (const cid of CAMPAIGN_COMMAND_ORDER) {
      assert.equal(
        disk[`campaign.command.${cid}.name`],
        mergedCat[`lore.faction.${cid}.name`],
        `${loc}: command name for ${cid} must stay consistent with lore.faction.${cid}.name`
      );
      for (const field of ['role', 'book', 'home', 'promise', 'act.1', 'act.2', 'act.3']) {
        assert.ok(disk[`campaign.command.${cid}.${field}`], `${loc}: missing campaign.command.${cid}.${field}`);
      }
      assert.ok(disk[`campaign.lastLift.road.${cid}.name`], `${loc}: missing Last Lift road for ${cid}`);
      assert.ok(disk[`campaign.ending.personal.${cid}.title`], `${loc}: missing personal ending title for ${cid}`);
      assert.ok(disk[`campaign.ending.personal.${cid}.summary`], `${loc}: missing personal ending summary for ${cid}`);
      for (const opt of CAMPAIGN_ENDING.roadChoices[cid].options) {
        const copy = getLocalizedLastLiftOptionCopy(opt.id, disk);
        assert.ok(copy.label.trim().length > 0 && copy.outcome.trim().length > 0, `${loc}: missing option ${opt.id}`);
      }
    }

    // All 15 home visits covered
    for (const visit of getAllCampaignHomeVisits()) {
      assert.ok(disk[`campaign.homeVisit.${visit.id}.title`], `${loc}: missing home visit ${visit.id}`);
    }

    // All 45 missions covered (titles + primary orders)
    const missions = getAllCampaignMissions();
    assert.equal(missions.length, 45);
    for (const mission of missions) {
      const copy = getLocalizedMissionCopy(mission.id, disk);
      assert.ok(copy.title.trim().length > 0, `${loc}: missing mission title for ${mission.id}`);
      assert.ok(copy.order.trim().length > 0, `${loc}: missing mission order for ${mission.id}`);
    }

    // All 10 archive collections, 5 linked investigations, and 5 recovery reasons covered
    assert.equal(CIVILIAN_ARCHIVE_COLLECTIONS.length, 10);
    for (const col of CIVILIAN_ARCHIVE_COLLECTIONS) {
      const copy = getLocalizedArchiveCollectionCopy(col.id, disk);
      assert.ok(copy.title.trim().length > 0 && copy.summary.trim().length > 0, `${loc}: missing archive ${col.id}`);
    }
    assert.equal(CIVILIAN_ARCHIVE_INVESTIGATIONS.length, 5);
    for (const inv of CIVILIAN_ARCHIVE_INVESTIGATIONS) {
      const copy = getLocalizedInvestigationCopy(inv.id, disk);
      assert.ok(copy.title.trim().length > 0 && copy.lead.trim().length > 0, `${loc}: missing investigation ${inv.id}`);
    }
    for (const reason of recoveryReasons) {
      assert.ok(disk[`campaign.archive.recovery.${reason}`], `${loc}: missing recovery notice ${reason}`);
    }

    // Opening film + 3 public broadcasts + Month 11 + Hospital Dispute
    for (const bid of CAMPAIGN_BROADCAST_ORDER) {
      assert.ok(disk[`campaign.broadcast.${bid}.title`], `${loc}: missing broadcast title ${bid}`);
      assert.ok(disk[`campaign.broadcast.${bid}.summary`], `${loc}: missing broadcast summary ${bid}`);
    }
    assert.ok(disk['campaign.ending.month11.title'] && disk['campaign.ending.month11.summary']);
    assert.ok(disk['campaign.ending.hospitalDispute.title'] && disk['campaign.ending.hospitalDispute.summary']);

    // All 18 voice cast speakers and all 6 acoustic mediums covered
    for (const member of CAMPAIGN_VOICE_CAST) {
      const label = getLocalizedCampaignSpeaker(member.speakerId, disk);
      assert.ok(label.trim().length > 0, `${loc}: missing speaker tag ${member.speakerId}`);
    }
    for (const medium of Object.keys(VOICE_MEDIUM_FILTER_PRESETS) as Array<keyof typeof VOICE_MEDIUM_FILTER_PRESETS>) {
      const badge = getLocalizedVoiceMediumBadge(medium, disk);
      assert.ok(badge.startsWith('[') && badge.endsWith(']'), `${loc}: medium badge ${medium} must stay bracketed`);
    }
  }

  // Verify active i18n lookup works cleanly including qps pseudo-locale
  try {
    await setLocaleForTest('ja');
    assert.equal(t('campaign.lastLift.title'), '最後の上昇');
    await setLocaleForTest('qps');
    const qpsUnlock = t('campaign.plans.unlockBanner', { chapter: 3 });
    assert.ok(qpsUnlock.startsWith('[') && qpsUnlock.includes('3'));
  } finally {
    await initI18n({ locale: 'en', applyDom: false });
  }
});

// ---------------------------------------------------------------------------
// Acceptance Check 2: Speaker identity & monotonic caption timing across
// interruptions and silence, blocked clues, reduced motion, large strings,
// and non-color equivalents for every timed action.
// ---------------------------------------------------------------------------

test('#409 Check 2a: speaker identity and monotonic non-overlapping caption timing hold across interruptions and silent mode in all 8 locales', async () => {
  const runFeed = (soundDisabled: boolean, locale: SupportedLocale) => {
    const ctrl = new CampaignVoiceController({
      locale,
      soundDisabled,
      narrativeState: { completedHomeVisits: new Set() },
    });

    // 1. Optional Tack bark interrupted mid-clip at 1500ms by urgent Joint Yard Clerk order
    ctrl.playEntry('voice:tack:optional-weld-bark', 1000);
    ctrl.interruptWithUrgentOrder(2500, 'voice:yard-clerk:day12-helios-away');

    // 2. Mandatory Pell confession queued cleanly behind urgent order
    ctrl.playEntry('voice:pell:gb05-confession', 3000);

    // 3. Advance past urgent + Pell, then Gate 47 present greeting
    ctrl.update(30_000);
    ctrl.playGateVoice('present', 30_000);
    ctrl.update(45_000);

    // 4. Aurelia M8 Director voice change (mid-breath shift) preserving speakerId
    ctrl.triggerDirectorVoiceChange(45_000);
    ctrl.update(65_000);

    // 5. Post-change Director line
    ctrl.playContextualLine('au-08-act-of-nature', 65_000, { speakerId: 'orbital-director' });
    ctrl.update(85_000);

    return {
      feed: ctrl.renderSilentVoiceFeed(85_000),
      telemetry: ctrl.getTelemetry(85_000),
    };
  };

  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadCampaignLocaleCatalog(loc);
    const audioRun = runFeed(false, loc);
    const silentRun = runFeed(true, loc);

    // Silent mode allocates zero audio handles and mirrors audio-enabled captions 1-to-1
    assert.equal(silentRun.telemetry.activeAudioHandleCount, 0);
    assert.deepEqual(silentRun.feed, audioRun.feed, `${loc}: silent feed drifted from audio-enabled feed`);

    const audit = verifyVoiceFeedTranscriptIntegrity(silentRun.feed);
    assert.equal(audit.ok, true, `${loc}: transcript integrity issues: ${JSON.stringify(audit.issues)}`);
    assert.equal(audit.checkedItems, 6);
    assert.equal(audit.interruptedCount, 1);
    assert.ok(audit.speakerIds.includes('tack'));
    assert.ok(audit.speakerIds.includes('yard-clerk'));
    assert.ok(audit.speakerIds.includes('pell'));
    assert.ok(audit.speakerIds.includes('forge-marshal'));
    assert.ok(audit.speakerIds.includes('orbital-director'));

    const localizedFeed = buildLocalizedVoiceFeed(silentRun.feed, loc, cat);
    assert.equal(localizedFeed.length, 6);
    assert.equal(localizedFeed[0].status, 'interrupted');
    assert.equal(localizedFeed[0].spokenCues.length, 1, 'Interrupted bark must truncate stale dropped cues');
    assert.ok(
      localizedFeed[0].interruptedNotice && localizedFeed[0].interruptedNotice.includes(localizedFeed[0].speakerLabel)
    );
    assert.equal(localizedFeed[1].startedAtMs, localizedFeed[0].effectiveEndMs);
    assert.equal(localizedFeed[4].speakerId, 'orbital-director');
    assert.equal(localizedFeed[5].speakerId, 'orbital-director');
    assert.equal(localizedFeed[4].speakerLabel, localizedFeed[5].speakerLabel);
    assert.equal(localizedFeed[4].subtitleLangTag, BCP47_SPEECH_LANG[loc]);
    for (const item of localizedFeed) {
      assert.ok(item.formattedLine.includes(item.speakerLabel));
      assert.ok(item.formattedLine.includes(item.mediumBadge));
      assert.ok(item.formattedAudioDescription.length > 8);
    }
  }
});

test('#409 Check 2b: blocked and unwitnessed clues never appear in localized player captions (#332)', async () => {
  const sim: CampaignKnowledgeSimLike = {
    tick: 120,
    time: 6.0,
    tileSize: 2,
    fog: {
      isWorldVisible: (wx, wz) => wx < 50 && wz < 50,
      isWorldExplored: (wx, wz) => wx < 80 && wz < 80,
    },
    units: [{ id: 1, type: 'scout', team: 0, x: 20, z: 20, hp: 100, sight: 16 }],
  };

  const world: CampaignKnowledgeWorld = {
    scenarioId: 'glassbone-06',
    clues: [],
    contacts: [],
    structures: [],
    bridges: [],
    publicDispatches: [
      {
        id: 'disp-public-front',
        channel: 'public',
        scope: 'district',
        issuedAtTick: 100,
        issuedAtSimSec: 5.0,
        headline: 'White front crossing south quay',
        verbatimText: 'Harbor tide tables suspended along the south quay.',
        soundDescription: 'Public frequency chime over harbor foghorn.',
      },
    ],
    sensoryCues: [
      {
        id: 'cue-hidden-fog-clue',
        channel: 'voice_line',
        emittedAtTick: 110,
        emittedAtSimSec: 5.5,
        x: 140,
        z: 140,
        coord: 'E5',
        speaker: 'pell',
        verbatimText: 'SECRET UNWITNESSED CLUE BEHIND FOG',
        soundDescription: 'Hidden whispering inside unexplored vault.',
      },
      {
        id: 'cue-stealthed-shutter-clue',
        channel: 'local_audio',
        emittedAtTick: 112,
        emittedAtSimSec: 5.6,
        x: 24,
        z: 24,
        coord: 'A1',
        sourceTeam: 1,
        sourceStealthed: true,
        verbatimText: 'SECRET STEALTHED AMBUSH WHISPER',
        soundDescription: 'Concealed shutter latch behind stealth cover.',
      },
      {
        id: 'cue-witnessed-local',
        channel: 'voice_line',
        emittedAtTick: 115,
        emittedAtSimSec: 5.75,
        x: 22,
        z: 22,
        coord: 'A1',
        speaker: 'pell',
        verbatimText: 'Check the wet tile beside the dry well.',
        soundDescription: 'Glass courier boots tapping wet harbor concrete.',
      },
      {
        id: 'cue-public-dispatch',
        channel: 'public_broadcast',
        emittedAtTick: 118,
        emittedAtSimSec: 5.9,
        dispatchId: 'disp-public-front',
        speaker: 'radio-announcer',
        verbatimText: 'Harbor tide tables suspended along the south quay.',
        soundDescription: 'Public frequency chime over harbor foghorn.',
      },
    ],
    teamLedgers: {
      0: {
        team: 0,
        rememberedStructures: {},
        rememberedBridges: {},
        witnessedClues: {},
        knownRumors: [],
        receivedDispatchIds: ['disp-public-front'],
      },
    },
  };

  const beforeSnapshot = JSON.stringify({ sim: { tick: sim.tick, time: sim.time }, world });
  const playerViewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });

  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadCampaignLocaleCatalog(loc);
    const projected = projectLocalizedGatedCaptions(sim, world, playerViewer, loc, cat);
    const ids = projected.captions.map((c) => c.id);
    assert.deepEqual(ids, ['cue-witnessed-local', 'cue-public-dispatch'], `${loc}: blocked clues leaked`);
    const dump = JSON.stringify(projected);
    assert.equal(dump.includes('SECRET UNWITNESSED CLUE'), false, `${loc}: fog-blocked clue leaked`);
    assert.equal(dump.includes('SECRET STEALTHED AMBUSH'), false, `${loc}: stealthed clue leaked`);
    assert.equal(projected.captions[0].speaker, getLocalizedCampaignSpeaker('pell', cat));
    assert.equal(projected.captions[1].speaker, getLocalizedCampaignSpeaker('radio-announcer', cat));
  }

  assert.equal(JSON.stringify({ sim: { tick: sim.tick, time: sim.time }, world }), beforeSnapshot);
});

test('#409 Check 2c: reduced motion enforces static framing with complete captions across broadcasts, Fracture, and Last Lift', async () => {
  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadCampaignLocaleCatalog(loc);
    const player = new CampaignBroadcastPlayer({ defaultCommandId: 'aurelia', reducedMotion: true });

    for (const bid of CAMPAIGN_BROADCAST_ORDER) {
      const script = resolveBroadcastScript(
        bid,
        'aurelia',
        bid === 'broadcast-3-public-hearing' ? { aureliaSpireStage: 3 } : undefined
      );
      const view = buildLocalizedBroadcastTranscript(script, loc, cat, { reducedMotion: true });
      assert.equal(view.reducedMotion, true);
      assert.equal(view.reducedMotionBanner, cat['campaign.a11y.reducedMotionBanner']);
      assert.equal(view.horizonBadge, cat['campaign.broadcast.horizonIntact']);
      assert.equal(view.offlineReady, true);

      let prevEnd = 0;
      for (const beat of view.beats) {
        assert.equal(beat.startMs, prevEnd, `${loc}/${bid}/${beat.beatId}: non-contiguous beat window`);
        assert.ok(beat.endMs > beat.startMs);
        assert.equal(beat.cameraSweepEnabled, false, `${loc}/${bid}: camera sweep must stay off in reduced motion`);
        assert.equal(beat.cameraShakeEnabled, false, `${loc}/${bid}: camera shake must stay off in reduced motion`);
        assert.equal(beat.effectiveMotion, 'static_crossfade');
        assert.ok(beat.formattedAudioDescription.length > 8);
        prevEnd = beat.endMs;
      }

      // Live CampaignBroadcastPlayer also enforces reduced-motion cues and briefing parity on skip
      player.setReducedMotion(true);
      player.play(bid, { commandId: 'aurelia' });
      const activeSub = player.getActiveSubtitle();
      assert.ok(activeSub);
      assert.equal(activeSub.cameraSweepEnabled, false);
      assert.equal(activeSub.cameraShakeEnabled, false);
      player.skip();
    }
  }

  // Verify #402 FractureStageController and #403 LastLiftDeliveryController reduced-motion static frames
  const fracture = new FractureStageController({ playerCommandId: 'ironbloom', reducedMotion: true });
  fracture.skipDispatches();
  fracture.acceptGateCall();
  const dock = fracture.issueExplicitDockOrder({ explicitReturnOrder: true });
  assert.equal(dock.ok, true);
  const fProj = fracture.projectPresentation();
  assert.equal(fProj.reducedMotion, true);
  assert.equal(fProj.cameraShakeIntensity, 0);
  assert.ok(fProj.staticComposedFrame.compositionDescription.length > 20);
  assert.ok(fProj.captions.length >= 1 && fProj.plainAudioDescriptions.length >= 1);

  const lift = new LastLiftDeliveryController({ playerCommandId: 'ironbloom', reducedMotion: true });
  lift.listenToGroup('ironbloom-lift-dies');
  lift.reserveGroup('ironbloom-lift-dies');
  const ring = lift.ringFreightBell({ explicitBellRing: true });
  assert.equal(ring.ok, true);
  const lProj = lift.projectPresentation();
  assert.equal(lProj.reducedMotion, true);
  assert.equal(lProj.cameraShakeEnabled, false);
  assert.equal(lProj.cameraShakeIntensity, 0);
  assert.ok(lProj.staticComposedFrame.compositionDescription.length > 20);
  assert.ok(lProj.captions.length >= 1 && lProj.plainAudioDescriptions.length >= 1);
});

test('#409 Check 2d: large-string layout budgets and non-color timed-action equivalents pass across all 8 locales', async () => {
  const enCat = await loadCampaignLocaleCatalog('en');

  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadCampaignLocaleCatalog(loc);

    // 1. Large-string stress test (including de/ru/uk expanded copy under worst-case placeholders)
    const layout = auditCampaignLocaleLayoutBudgets(loc, cat, enCat);
    assert.deepEqual(layout.unresolvedPlaceholderKeys, [], `${loc}: unresolved placeholders found`);
    assert.deepEqual(layout.overflows, [], `${loc}: layout budget overflows: ${JSON.stringify(layout.overflows)}`);
    assert.equal(layout.ok, true);

    // 2. Non-color equivalents for all 10 timed action kinds (staged, countdown warnings, rail window, quarry whistle, cooling steel)
    const renderedByKind = new Map<string, string>();
    for (const kind of CAMPAIGN_TIMED_ACTION_KINDS) {
      const ind = formatTimedActionIndicator(
        {
          kind,
          remainingSec: kind === 'critical' ? 12 : 95,
          label: 'Spillway Gate',
          stage: 2,
          totalStages: 3,
        },
        cat
      );
      assert.equal(ind.reliesOnColorAlone, false);
      assert.ok(ind.glyph.length >= 1, `${loc}/${kind}: missing non-color glyph`);
      assert.ok(
        ind.text.includes(ind.glyph),
        `${loc}/${kind}: text "${ind.text}" must visibly embed glyph "${ind.glyph}"`
      );
      assert.equal(
        /\{[a-zA-Z0-9_]+\}/.test(ind.text),
        false,
        `${loc}/${kind}: unresolved placeholder in "${ind.text}"`
      );
      if (kind !== 'expired' && kind !== 'met') {
        assert.ok(ind.text.includes(ind.clockText), `${loc}/${kind}: active timer must display clock ${ind.clockText}`);
      }
      renderedByKind.set(kind, ind.text);
    }

    // Active, warning, critical, held, met, expired, staged, rail_window, quarry_whistle, cooling_steel are all distinct without color
    assert.equal(
      new Set(renderedByKind.values()).size,
      CAMPAIGN_TIMED_ACTION_KINDS.length,
      `${loc}: duplicate timer texts`
    );
  }
});

// ---------------------------------------------------------------------------
// Acceptance Check 3: Per-locale voice packaging, missing-audio recovery,
// offline reading (zero remote URLs), and hard editorial/spoiler exclusion.
// ---------------------------------------------------------------------------

test('#409 Check 3a: locale voice packaging filter (MALFUTURE_BUNDLE_LOCALE) and missing-audio recovery never throw or stall objectives', async () => {
  const assetsDir = join(ROOT, 'assets');
  const sampleEntry = CAMPAIGN_VOICE_LINES[0];
  assert.equal(CAMPAIGN_VOICE_LINES.length, 75);

  // All 75 English packaged campaign MP3s exist locally on disk
  for (const line of CAMPAIGN_VOICE_LINES) {
    assert.ok(existsSync(join(ROOT, line.packagedPath)), `Missing local voice MP3: ${line.packagedPath}`);
  }

  const prevRoot = getAssetRoot();
  try {
    setAssetRoot(null);

    for (const loc of SUPPORTED_LOCALES) {
      const cat = await loadCampaignLocaleCatalog(loc);

      // 1. Slim Tauri desktop filter (shouldCopyStaticAsset) keeps ONLY target locale campaign voices and prunes others
      const targetVoicePath = join(assetsDir, `sfx/voices/${loc}/campaign/${sampleEntry.stem}.mp3`);
      assert.equal(shouldCopyStaticAsset(targetVoicePath, assetsDir, loc, false, true), true);
      assert.equal(shouldCopyStaticAsset(targetVoicePath, assetsDir, null, false, true), true);
      for (const other of SUPPORTED_LOCALES) {
        if (other === loc) continue;
        const otherVoicePath = join(assetsDir, `sfx/voices/${other}/campaign/${sampleEntry.stem}.mp3`);
        assert.equal(shouldCopyStaticAsset(otherVoicePath, assetsDir, loc, false, true), false);
      }

      // 2. resolveCampaignVoiceLocaleAsset handles all 8 locales cleanly
      const rawAsset = resolveCampaignVoiceLocaleAsset(sampleEntry.id, loc);
      assert.ok(rawAsset);
      assert.equal(rawAsset.subtitleLangTag, BCP47_SPEECH_LANG[loc]);
      assert.equal(rawAsset.expectedLocalePath, `assets/sfx/voices/${loc}/campaign/${sampleEntry.stem}.mp3`);

      // 3. Web build recovery: en plays native; non-en falls back to en audio + localized fallback notice
      const webPlayback = resolveLocalizedCampaignVoicePlayback(sampleEntry.id, loc, { catalog: cat });
      assert.equal(webPlayback.ok, true);
      assert.equal(webPlayback.objectiveBlocked, false);
      if (loc === 'en') {
        assert.equal(webPlayback.mode, 'native_audio');
        assert.equal(webPlayback.resolvedAudioLocale, 'en');
        assert.equal(webPlayback.fallbackNotice, null);
      } else {
        assert.equal(webPlayback.mode, 'english_audio_fallback');
        assert.equal(webPlayback.resolvedAudioLocale, 'en');
        assert.ok(webPlayback.fallbackNotice && webPlayback.fallbackNotice.length > 10);
      }
      assert.ok(webPlayback.timedCues.length >= 1);
      assert.ok(webPlayback.audioDescription.length > 10);

      // 4. Slim single-locale desktop build (bundledLocale = loc):
      //    When non-en desktop bundle pruned en voices and native MP3 is absent, recovers cleanly into silent transcript mode!
      const slimPlayback = resolveLocalizedCampaignVoicePlayback(sampleEntry.id, loc, {
        catalog: cat,
        bundledLocale: loc,
        hasAssetPath: (relPath) =>
          existsSync(join(ROOT, relPath)) && shouldCopyStaticAsset(join(ROOT, relPath), assetsDir, loc, false, true),
      });
      assert.equal(slimPlayback.ok, true);
      assert.equal(slimPlayback.objectiveBlocked, false);
      if (loc === 'en') {
        assert.equal(slimPlayback.mode, 'native_audio');
        assert.equal(slimPlayback.audioSuppressed, false);
      } else {
        assert.equal(slimPlayback.mode, 'silent_transcript_recovery');
        assert.equal(slimPlayback.audioUrl, null);
        assert.equal(slimPlayback.audioSuppressed, true);
        assert.equal(slimPlayback.fallbackNotice, cat['campaign.a11y.audioMissingSilent']);
        assert.ok(slimPlayback.fullText.length > 0 && slimPlayback.timedCues.length >= 1);
      }

      // 5. Runtime audio decode/playback failure or soundDisabled recovers gracefully into silent transcript
      const failedAudio = resolveLocalizedCampaignVoicePlayback(sampleEntry.id, loc, {
        catalog: cat,
        audioFailed: true,
      });
      assert.equal(failedAudio.ok, true);
      assert.equal(failedAudio.mode, 'silent_transcript_recovery');
      assert.equal(failedAudio.audioUrl, null);
      assert.equal(failedAudio.objectiveBlocked, false);
      assert.equal(failedAudio.fallbackNotice, cat['campaign.a11y.audioMissingSilent']);

      // 6. Native localized MP3 present on disk plays directly as native_audio
      const nativePresent = resolveLocalizedCampaignVoicePlayback(sampleEntry.id, loc, {
        catalog: cat,
        hasAssetPath: (p) => p === `assets/sfx/voices/${loc}/campaign/${sampleEntry.stem}.mp3`,
      });
      assert.equal(nativePresent.mode, 'native_audio');
      assert.equal(nativePresent.resolvedAudioLocale, loc);
      assert.equal(nativePresent.packagedAudioPath, `assets/sfx/voices/${loc}/campaign/${sampleEntry.stem}.mp3`);
      assert.equal(nativePresent.fallbackNotice, null);
    }

    // 7. Unknown voice ID never throws or blocks objectives
    const missingId = resolveLocalizedCampaignVoicePlayback('voice:missing:nonexistent', 'de');
    assert.equal(missingId.ok, false);
    assert.equal(missingId.mode, 'unknown_entry');
    assert.equal(missingId.objectiveBlocked, false);
  } finally {
    setAssetRoot(prevRoot);
  }
});

test('#409 Check 3b: offline reading (archive, broadcasts, voices, epilogues) has zero remote URLs across all 8 locales', async () => {
  // Build a real archive reader view with a primary item + a scenery-destroyed recovered item
  let ledger = createArchiveLedger('ironbloom');
  const day1Context = {
    commandId: 'ironbloom' as const,
    currentDay: 2 as const,
    fractureCompleted: false,
    completedMissionIds: ['ironbloom-01' as const],
  };
  const primaryRes = recordArchiveEncounter(ledger, {
    itemId: 'press-day-01',
    context: day1Context,
    chapterId: 'any_home_desk',
  });
  assert.equal(primaryRes.added, true);
  ledger = recordSceneryLoss(primaryRes.ledger, 'number-two-projection-room');
  const recoveredRes = recoverMissedArchiveItem(ledger, {
    itemId: 'ships-reel-a',
    context: { ...day1Context, destroyedSceneryIds: ['number-two-projection-room'] },
  });
  assert.equal(recoveredRes.added, true);
  const view = projectArchiveReaderView(recoveredRes.ledger, {
    ...day1Context,
    silentReadingMode: true,
    destroyedSceneryIds: ['number-two-projection-room'],
  });
  assert.equal(view.entries.length, 2);

  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadCampaignLocaleCatalog(loc);

    const offlineAudit = auditOfflineCampaignReadability(loc, cat);
    assert.deepEqual(offlineAudit.remoteUrlHits, [], `${loc}: found forbidden remote URLs in offline campaign content`);
    assert.equal(offlineAudit.ok, true);
    assert.ok(offlineAudit.checkedArchiveItems >= 50);
    assert.equal(offlineAudit.checkedBroadcastScripts, 20);
    assert.equal(offlineAudit.checkedVoicePaths, 75);
    assert.equal(offlineAudit.checkedEpilogueStages, 30);

    const bundle = buildOfflineArchiveReaderBundle(view, loc, cat);
    assert.equal(bundle.requiresNetwork, false);
    assert.equal(bundle.offlineBadge, cat['campaign.a11y.offlineModeBadge']);
    assert.equal(bundle.documents.length, 2);
    assert.equal(bundle.documents[0].requiresNetwork, false);
    assert.ok(bundle.documents[0].headerLine.includes('1'));
    assert.equal(bundle.documents[1].recoveryNotice, cat['campaign.archive.recovery.scenery_destroyed']);
    assert.ok(bundle.documents[1].silentReadingText.length > 40);
  }
});

test('#409 Check 3c: hard spoiler, editorial-direction, and unrevealed-option scan passes on all 8 locales and catches injected leaks', async () => {
  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadCampaignLocaleCatalog(loc);
    const report = scanCampaignCatalogForLeaks(loc, cat);
    assert.deepEqual(
      report.violations,
      [],
      `${loc}: editorial/spoiler leak violations: ${JSON.stringify(report.violations)}`
    );
    assert.equal(report.ok, true);
  }

  // Negative tests proving the scanner reliably rejects every forbidden leak category
  const poisoned: MessageCatalog = {
    'campaign.test.author': 'Author note: hold camera here.',
    'campaign.test.turnsUp': 'Where it turns up in Chapter 2.',
    'campaign.test.commission': 'Commission: paint new crane sprite.',
    'campaign.test.onHand': 'On hand: reuse yard building.',
    'campaign.test.todo': 'TODO replace line before ship.',
    'campaign.test.staging': 'Staging note for sound engineer.',
    'campaign.test.sealed': 'See sealed history for full spoilers.',
    'campaign.test.jargon': 'Sync via WebRTC and Tauri localhost.',
    'campaign.plans.badFuture': 'Unlocks Sovereign Spire later.',
    'campaign.plans.badReady': 'Structure is READY to place.',
    'campaign.mission.ironbloom-09.order': 'Walk past Apricot Street to the yard.',
    'campaign.lastLift.option.chitin-lift-nursery.outcome': 'Tik rides up in the nursery car.',
  };
  const poisonReport = scanCampaignCatalogForLeaks('en', poisoned);
  assert.equal(poisonReport.ok, false);
  const rules = new Set(poisonReport.violations.map((v) => v.rule));
  for (const expectedRule of [
    'editorial_author_note',
    'editorial_where_turns_up',
    'editorial_commission',
    'editorial_on_hand',
    'editorial_todo_marker',
    'editorial_staging_note',
    'editorial_sealed_history',
    'jargon_transport_build',
    'unrevealed_future_plan_name',
    'forbidden_structure_ready_state',
    'apricot_street_early_leak',
    'chitin_tik_ascent_leak',
  ]) {
    assert.ok(rules.has(expectedRule), `Expected leak scanner to catch rule "${expectedRule}"`);
  }

  // Sanity check catalog covers all 5 commands
  assert.equal(CAMPAIGN_CATALOG.commandOrder.length, 5);
});
