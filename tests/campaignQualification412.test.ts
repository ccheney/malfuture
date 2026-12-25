import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, test } from 'vite-plus/test';
import {
  CAMPAIGN_PROP_IDS,
  MAX_CAMPAIGN_PROP_TRIANGLES,
  buildCampaignPropMesh,
  measureCampaignPropGeometry,
} from '../src/assets/campaign/props.js';
import { CAMPAIGN_SCORE_TRACKS } from '../src/engine/campaign/scoreCatalog.js';
import { ALL_PACKAGED_CAMPAIGN_SFX_PATHS, CAMPAIGN_SFX_CATALOG } from '../src/engine/campaign/sfxCatalog.js';
import { ALL_PACKAGED_CAMPAIGN_VOICE_PATHS, CAMPAIGN_VOICE_LINES } from '../src/engine/campaign/voiceCatalog.js';
import { buildLivingSurfaceMesh, resolveHorizonPassPlan } from '../src/engine/render/livingSurface.js';
import { CAMPAIGN_CATALOG, getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
} from '../src/game/campaign/checkpoints.js';
import {
  ALL_AUTHORED_CAMPAIGN_MISSION_IDS,
  listAuthoredCampaignMissionsByCommand,
  loadAuthoredCampaignMissionMap,
  resolveAuthoredCampaignMapSpec,
} from '../src/game/campaign/content/index.js';
import {
  buildEpilogueStages,
  commitFreightManifestToProfileStore,
  resolveLastLiftCarryover,
  resolveLastLiftOutcome,
  validateLastLiftDeliveryContracts,
} from '../src/game/campaign/finale/lastLiftDelivery.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  recordHomeVisitChoice,
  recordMissionVictory,
  startCampaignRun,
  updateActiveRunCheckpoint,
} from '../src/game/campaign/profiles.js';
import { createRuntimeScenarioFromMission } from '../src/game/campaign/runtime/scenarioEngine.js';
import { SURVEY_GRID_COORDS, type CampaignCommandId } from '../src/game/campaign/types.js';
import { isCampaignMap, validateCampaignMapLayout } from '../src/game/map/campaign/index.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import {
  CAMPAIGN_PROFILE_BACKUP_KEY,
  CAMPAIGN_PROFILE_LEGACY_KEYS,
  CAMPAIGN_PROFILE_QUARANTINE_KEY,
  CAMPAIGN_PROFILE_STORAGE_KEY,
  StorageManager,
  type CampaignProfileStorageAdapter,
} from '../src/game/storageManager.js';
import {
  auditCampaignLocaleLayoutBudgets,
  auditOfflineCampaignReadability,
  hasRemoteUrl,
  resolveLocalizedCampaignVoicePlayback,
  scanCampaignCatalogForLeaks,
} from '../src/i18n/campaignTranscripts.js';
import { SUPPORTED_LOCALES, type MessageCatalog, type SupportedLocale } from '../src/i18n/types.js';
import { buildCampaignMenuViewModel } from '../src/ui/frontCampaign.js';
import { shouldCopyStaticAsset } from '../vite.config.js';

type HorizonMapArg = Parameters<typeof resolveHorizonPassPlan>[0];
type SimMapArg = Simulation['map'];
type CheckpointSimArg = Parameters<typeof captureCampaignCheckpointBundle>[0];

const ROOT_DIR = resolve(import.meta.dirname, '..');
const ASSETS_DIR = resolve(ROOT_DIR, 'assets');

function createMockWebStorage(): Storage {
  const backing = new Map<string, string>();
  return {
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.has(key) ? (backing.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    setItem(key: string, value: string) {
      backing.set(key, String(value));
    },
  };
}

function createMemoryDesktopAdapter(initial: Record<string, string> = {}): {
  adapter: CampaignProfileStorageAdapter;
  records: Map<string, string>;
} {
  const records = new Map<string, string>(Object.entries(initial));
  return {
    records,
    adapter: {
      platform: 'desktop',
      backendName: 'desktop-file-store',
      read: async (key) => records.get(key) ?? null,
      write: async (key, value) => {
        records.set(key, value);
      },
      remove: async (key) => {
        records.delete(key);
      },
    },
  };
}

function loadLocaleJson(locale: SupportedLocale): MessageCatalog {
  const raw = readFileSync(resolve(ROOT_DIR, `src/i18n/locales/${locale}/campaign.json`), 'utf8');
  return JSON.parse(raw) as MessageCatalog;
}

describe('Campaign Qualification — Web & Offline Desktop (#412)', () => {
  test('1. Complete chapter coverage: all 45 authored campaign chapters resolve and validate against catalog', () => {
    assert.equal(ALL_AUTHORED_CAMPAIGN_MISSION_IDS.length, 45);
    for (const commandId of CAMPAIGN_CATALOG.commandOrder) {
      assert.equal(listAuthoredCampaignMissionsByCommand(commandId).length, 9);
    }

    for (const missionId of ALL_AUTHORED_CAMPAIGN_MISSION_IDS) {
      const mission = getCampaignMission(missionId);
      assert.ok(mission, `Catalog missing mission "${missionId}"`);
      const spec = resolveAuthoredCampaignMapSpec(missionId);
      assert.ok(spec, `Authored map spec missing for "${missionId}"`);
      assert.equal(spec.footprint.widthTiles, mission.map.footprint.widthTiles, `${missionId} width mismatch`);
      assert.equal(spec.footprint.heightTiles, mission.map.footprint.heightTiles, `${missionId} height mismatch`);
      for (const coord of SURVEY_GRID_COORDS) {
        assert.ok(spec.cells[coord], `${missionId} missing cell ${coord}`);
      }
    }

    // Load & layout-validate one chapter from each of the 5 commands through the full 192x192 map loader
    const representativeMissions = ['ironbloom-01', 'glassbone-04', 'chitin-06', 'aurelia-09', 'rustborn-08'] as const;
    for (const missionId of representativeMissions) {
      const loaded = loadAuthoredCampaignMissionMap(missionId, { seed: 41201 });
      assert.equal(isCampaignMap(loaded), true);
      const layoutReport = validateCampaignMapLayout(loaded);
      assert.equal(layoutReport.valid, true, `${missionId} layout invalid: ${JSON.stringify(layoutReport.issues)}`);
      const intactPlan = resolveHorizonPassPlan(loaded as unknown as HorizonMapArg, 'intact');
      assert.equal(intactPlan.mode, 'intact');
      assert.equal(intactPlan.passes.drawLivingSurface, true);
      assert.equal(intactPlan.passes.drawSpaceSky, false);
    }
  });

  test('2. Fresh and upgraded browser profiles preserve legacy v0 progress, recover crashes, and isolate skirmish saves', async () => {
    const mockLs = createMockWebStorage();
    const skirmishPayload = { version: 1, label: 'Skirmish Rustbasin Save', tick: 900, credits: 2400 };
    mockLs.setItem('malfuture_save_v2:slot1', JSON.stringify(skirmishPayload));

    // 2a. Fresh browser profile boot
    const freshStorage = new StorageManager({ useWorker: false, localStorage: mockLs, indexedDB: null });
    const freshLoad = await freshStorage.loadCampaignProfiles({ nowIso: '2026-12-14T01:00:00.000Z' });
    assert.equal(freshLoad.platform, 'web');
    assert.equal(freshLoad.status, 'fresh');
    const freshMenu = buildCampaignMenuViewModel(freshLoad.store, { loadResult: freshLoad });
    assert.equal(freshMenu.commands.length, 5);
    assert.equal(
      freshMenu.commands.every((c) => c.progressState === 'fresh'),
      true
    );

    // 2b. Upgraded legacy v0 browser profile
    const upgradedLs = createMockWebStorage();
    upgradedLs.setItem('malfuture_save_v2:slot1', JSON.stringify(skirmishPayload));
    upgradedLs.setItem(
      CAMPAIGN_PROFILE_LEGACY_KEYS[0],
      JSON.stringify({
        schemaVersion: 0,
        updatedAtIso: '2026-10-05T12:00:00.000Z',
        commands: {
          ironbloom: {
            completedMissions: ['ironbloom-01', 'ironbloom-02'],
            storyFlags: { 'ironbloom.legacy_dues': true },
          },
        },
      })
    );
    const upgradeStorage = new StorageManager({ useWorker: false, localStorage: upgradedLs, indexedDB: null });
    const upgraded = await upgradeStorage.loadCampaignProfiles({ nowIso: '2026-12-14T01:05:00.000Z' });
    assert.equal(upgraded.status, 'migrated');
    assert.equal(upgraded.persistedRecovery, true);
    assert.deepEqual(upgraded.store.commands.ironbloom.completedMissionIds, ['ironbloom-01', 'ironbloom-02']);
    assert.equal(upgraded.store.commands.ironbloom.localStoryFlags['ironbloom.legacy_dues'], true);
    assert.equal(upgradedLs.getItem(CAMPAIGN_PROFILE_LEGACY_KEYS[0]), null);
    assert.ok(upgradedLs.getItem(CAMPAIGN_PROFILE_STORAGE_KEY));
    assert.ok(upgradedLs.getItem(CAMPAIGN_PROFILE_BACKUP_KEY));

    // 2c. Corrupt primary automatically recovers from committed backup & quarantines damaged bytes
    const committedBackup = upgradedLs.getItem(CAMPAIGN_PROFILE_BACKUP_KEY);
    assert.ok(committedBackup);
    upgradedLs.setItem(CAMPAIGN_PROFILE_STORAGE_KEY, '{"broken":true');
    const recovered = await upgradeStorage.loadCampaignProfiles({ nowIso: '2026-12-14T01:10:00.000Z' });
    assert.equal(recovered.status, 'recovered_interrupted_write');
    assert.deepEqual(recovered.store.commands.ironbloom.completedMissionIds, ['ironbloom-01', 'ironbloom-02']);
    assert.equal(await upgradeStorage.readQuarantinedCampaignProfile(), '{"broken":true');

    // 2d. Rollback boundary: clearing campaign profiles leaves skirmish saves completely untouched
    await upgradeStorage.clearCampaignProfiles();
    assert.equal(upgradedLs.getItem(CAMPAIGN_PROFILE_STORAGE_KEY), null);
    assert.equal(upgradedLs.getItem(CAMPAIGN_PROFILE_QUARANTINE_KEY), null);
    assert.equal(upgradedLs.getItem('malfuture_save_v2:slot1'), JSON.stringify(skirmishPayload));

    freshStorage.destroy();
    upgradeStorage.destroy();
  });

  test('3. Offline desktop startup, save, checkpoint retry, ending delivery, and clean return to skirmish', async () => {
    const { adapter, records } = createMemoryDesktopAdapter();
    const desktopScope = { location: { protocol: 'tauri:', hostname: 'localhost' } };
    const storage = new StorageManager({
      useWorker: false,
      localStorage: null,
      indexedDB: null,
      desktopCampaignStorage: adapter,
      tauriScope: desktopScope,
    });

    // Startup offline on desktop
    const boot = await storage.loadCampaignProfiles({ nowIso: '2026-12-14T02:00:00.000Z' });
    assert.equal(boot.platform, 'desktop');
    assert.equal(boot.backend, 'desktop-file-store');
    assert.equal(boot.status, 'fresh');

    // Start Ironbloom 01, step live simulation, save checkpoint bundle & persist profile
    const ib01Map = loadAuthoredCampaignMissionMap('ironbloom-01', { seed: 41202 });
    const ib01Mission = getCampaignMission('ironbloom-01')!;
    const scenarioDef = createRuntimeScenarioFromMission(ib01Mission);
    const makeIb01Sim = () =>
      new Simulation({
        map: ib01Map as unknown as SimMapArg,
        mapId: ib01Map.campaign.spec.id,
        slots: [
          { faction: 'ironbloom', type: 'human', isHuman: true },
          { faction: 'aurelia', type: 'ai', isAI: true, aiDifficulty: 'normal' },
        ],
        seed: 41202,
        gameMode: 'skirmish',
        campaignScenario: scenarioDef,
      });
    const campaignSim = makeIb01Sim();
    for (let i = 0; i < 20; i++) campaignSim.step(0.05);

    const cpId = scenarioDef.checkpoints?.[0]?.id ?? 'ironbloom-01:cp:start';
    const cpSnap = campaignSim.campaignRuntime!.requestCheckpoint(cpId);
    assert.ok(cpSnap, 'Expected live engine checkpoint snapshot');
    const checkpoint = captureCampaignCheckpointBundle(campaignSim as unknown as CheckpointSimArg, {
      checkpointId: cpId,
      label: 'Shift Start',
    });
    const rawCheckpoint = serializeCampaignCheckpointBundle(checkpoint);

    let store = startCampaignRun(boot.store, {
      commandId: 'ironbloom',
      kind: 'mission',
      scenarioId: 'ironbloom-01',
      runId: 'desktop-run-01',
      difficulty: 'standard',
      timestampIso: '2026-12-14T02:00:30.000Z',
    }).store;
    store = updateActiveRunCheckpoint(store, 'ironbloom', cpSnap, '2026-12-14T02:01:00.000Z');
    const savedRun = await storage.saveCampaignProfiles(store, { nowIso: '2026-12-14T02:01:00.000Z' });
    assert.equal(savedRun.ok, true);
    assert.equal(savedRun.platform, 'desktop');
    assert.ok(records.has(CAMPAIGN_PROFILE_STORAGE_KEY));

    // Simulated unexpected desktop restart -> interrupted run -> checkpoint retry
    const relaunch = await storage.loadCampaignProfiles({
      nowIso: '2026-12-14T02:02:00.000Z',
      markInterruptedRuns: true,
    });
    assert.equal(relaunch.store.commands.ironbloom.activeRun?.interrupted, true);
    const menuAfterCrash = buildCampaignMenuViewModel(relaunch.store, { loadResult: relaunch });
    const ibCard = menuAfterCrash.commands.find((c) => c.commandId === 'ironbloom')!;
    assert.equal(ibCard.progressState, 'interrupted');

    const retrySim = makeIb01Sim();
    const restored = restoreCampaignCheckpointBundle(
      retrySim as unknown as CheckpointSimArg,
      JSON.parse(rawCheckpoint)
    );
    assert.equal(restored.ok, true);
    assert.equal(retrySim.tick, campaignSim.tick);

    // Complete Ironbloom chapters 1..9 + visits and commit Last Lift ending offline
    store = relaunch.store;
    for (const mission of CAMPAIGN_CATALOG.commands.ironbloom.missions) {
      store = recordMissionVictory(store, {
        missionId: mission.id,
        commandId: 'ironbloom',
        difficulty: 'standard',
        durationSec: 360,
        paidSideJobRewardIds: mission.sideJob ? [mission.sideJob.rewardId] : [],
        timestampIso: '2026-12-14T02:10:00.000Z',
      }).store;
    }
    for (const visit of CAMPAIGN_CATALOG.commands.ironbloom.home.visits) {
      store = recordHomeVisitChoice(store, {
        visitId: visit.id,
        commandId: 'ironbloom',
        choiceId: 'default-choice',
        timestampIso: '2026-12-14T02:11:00.000Z',
      }).store;
    }
    const roadOptions = CAMPAIGN_CATALOG.ending.roadChoices.ironbloom.options;
    const liftOptionId = roadOptions[0]!.id;
    const carryover = resolveLastLiftCarryover(store.commands.ironbloom);
    const outcome = resolveLastLiftOutcome('ironbloom', liftOptionId, carryover);
    assert.ok(outcome);
    const epilogue = buildEpilogueStages('ironbloom', outcome, carryover);
    assert.equal(epilogue.length, 3);
    const committed = commitFreightManifestToProfileStore(store, {
      commandId: 'ironbloom',
      committedOptionId: liftOptionId,
      heardOptionIds: roadOptions.map((o) => o.id),
      timestampIso: '2026-12-14T02:12:00.000Z',
    });
    assert.equal(committed.store.commands.ironbloom.completedMissionIds.length, 9);
    assert.equal(committed.store.commands.ironbloom.lastFreightCard?.optionId, liftOptionId);
    assert.equal(committed.card.optionId, liftOptionId);
    const savedEnding = await storage.saveCampaignProfiles(committed.store, {
      nowIso: '2026-12-14T02:12:00.000Z',
    });
    assert.equal(savedEnding.ok, true);

    // Clean return to skirmish: fractured orbital horizon intact, campaignRuntime strictly null
    const skirmishMap = generateMap('rustbasin', 1337);
    assert.equal(isCampaignMap(skirmishMap), false);
    const skirmishHorizon = resolveHorizonPassPlan(skirmishMap as unknown as HorizonMapArg, 'fractured');
    assert.equal(skirmishHorizon.mode, 'fractured');
    assert.equal(skirmishHorizon.passes.drawSpaceSky, true);
    assert.equal(skirmishHorizon.passes.drawLivingSurface, false);

    const skirmishSim = new Simulation({
      map: skirmishMap as unknown as SimMapArg,
      mapId: 'rustbasin',
      slots: [
        { faction: 'ironbloom', type: 'human', isHuman: true },
        { faction: 'glassbone', type: 'ai', isAI: true, aiDifficulty: 'normal' },
      ],
      seed: 1337,
      gameMode: 'skirmish',
    });
    assert.equal(skirmishSim.campaignRuntime, null);
    for (let i = 0; i < 10; i++) skirmishSim.step(0.05);
    assert.equal(skirmishSim.tick, 10);

    // Verify all 10 Last Lift contracts stay valid
    const liftContracts = validateLastLiftDeliveryContracts();
    assert.equal(liftContracts.ok, true);

    storage.destroy();
  });

  test('4. Asset loading without generation services: all 96 MP3s, 3 provenance JSONs, and 15 props exist locally', () => {
    // 11 Score tracks
    assert.equal(CAMPAIGN_SCORE_TRACKS.length, 11);
    for (const track of CAMPAIGN_SCORE_TRACKS) {
      assert.equal(hasRemoteUrl(track.assetPath), false, `Remote URL leak in score ${track.id}`);
      const relPath = track.assetPath.replace(/^\.\//, '');
      const fullPath = resolve(ROOT_DIR, relPath);
      assert.equal(existsSync(fullPath), true, `Missing packaged score MP3: ${relPath}`);
      assert.ok(statSync(fullPath).size > 100_000, `Unexpectedly small score MP3: ${relPath}`);
      assert.equal(shouldCopyStaticAsset(fullPath, ASSETS_DIR, null, false, true), true);
      assert.equal(shouldCopyStaticAsset(fullPath, ASSETS_DIR, 'ja', false, true), true);
    }

    // 45 SFX, ambience & chime tracks
    assert.equal(ALL_PACKAGED_CAMPAIGN_SFX_PATHS.length, 45);
    assert.equal(CAMPAIGN_SFX_CATALOG.length, 40);
    for (const relPath of ALL_PACKAGED_CAMPAIGN_SFX_PATHS) {
      assert.equal(hasRemoteUrl(relPath), false, `Remote URL leak in sfx ${relPath}`);
      const fullPath = resolve(ROOT_DIR, relPath);
      assert.equal(existsSync(fullPath), true, `Missing packaged SFX MP3: ${relPath}`);
      assert.ok(statSync(fullPath).size > 20_000, `Unexpectedly small SFX MP3: ${relPath}`);
      assert.equal(shouldCopyStaticAsset(fullPath, ASSETS_DIR, null, false, true), true);
      assert.equal(shouldCopyStaticAsset(fullPath, ASSETS_DIR, 'de', false, true), true);
    }

    // 75 Voice MP3s: copied for web & en desktop, pruned cleanly for non-en slim desktop
    assert.equal(ALL_PACKAGED_CAMPAIGN_VOICE_PATHS.length, 75);
    assert.equal(CAMPAIGN_VOICE_LINES.length, 75);
    for (const relPath of ALL_PACKAGED_CAMPAIGN_VOICE_PATHS) {
      assert.equal(hasRemoteUrl(relPath), false, `Remote URL leak in voice ${relPath}`);
      const fullPath = resolve(ROOT_DIR, relPath);
      assert.equal(existsSync(fullPath), true, `Missing packaged voice MP3: ${relPath}`);
      assert.ok(statSync(fullPath).size > 10_000, `Unexpectedly small voice MP3: ${relPath}`);
      assert.equal(shouldCopyStaticAsset(fullPath, ASSETS_DIR, null, false, true), true);
      assert.equal(shouldCopyStaticAsset(fullPath, ASSETS_DIR, 'en', false, true), true);
      assert.equal(shouldCopyStaticAsset(fullPath, ASSETS_DIR, 'ja', false, true), false);
    }

    // 3 Provenance manifests
    for (const provRel of [
      'assets/music/campaign/provenance.json',
      'assets/sfx/campaign/provenance.json',
      'assets/sfx/voices/en/campaign/provenance.json',
    ]) {
      const parsed = JSON.parse(readFileSync(resolve(ROOT_DIR, provRel), 'utf8')) as Record<string, unknown>;
      assert.ok(parsed && typeof parsed === 'object', `Invalid JSON provenance: ${provRel}`);
    }

    // 15 Procedural props within geometry budget
    assert.equal(CAMPAIGN_PROP_IDS.length, 15);
    for (const propId of CAMPAIGN_PROP_IDS) {
      const metrics = measureCampaignPropGeometry(propId, buildCampaignPropMesh(propId));
      assert.ok(
        metrics.triangleCount > 0 && metrics.triangleCount <= MAX_CAMPAIGN_PROP_TRIANGLES,
        `Prop ${propId} triangle count out of budget: ${metrics.triangleCount}`
      );
    }
  });

  test('5. All 8 launch locales smoke matrix, slim desktop configs, and offline transcript recovery', () => {
    const enCatalog = loadLocaleJson('en');
    const enKeys = Object.keys(enCatalog);
    assert.equal(enKeys.length, 327);

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = loadLocaleJson(locale);
      assert.equal(Object.keys(catalog).length, 327, `${locale} key count mismatch`);

      // Layout budget & editorial/spoiler leak check
      const budget = auditCampaignLocaleLayoutBudgets(locale, catalog, enCatalog);
      assert.equal(budget.ok, true, `${locale} layout overflows: ${JSON.stringify(budget.overflows)}`);
      const leaks = scanCampaignCatalogForLeaks(locale, catalog);
      assert.equal(leaks.ok, true, `${locale} leak scan failed: ${JSON.stringify(leaks.violations)}`);

      // Offline readability (zero remote URLs across locale, 70 archive docs, 20 scripts, 75 voices, 30 epilogue renders)
      const offlineAudit = auditOfflineCampaignReadability(locale, catalog);
      assert.equal(
        offlineAudit.ok,
        true,
        `${locale} offline audit failed: ${JSON.stringify(offlineAudit.remoteUrlHits)}`
      );

      // Slim desktop Tauri config present
      const tauriConf = resolve(ROOT_DIR, `src-tauri/locales/tauri.${locale}.conf.json`);
      assert.equal(existsSync(tauriConf), true, `Missing Tauri locale config for ${locale}`);

      // Voice playback recovery on slim single-locale desktop bundle
      const slimVoice = resolveLocalizedCampaignVoicePlayback('voice:nine-driver:opening-baths', locale, {
        catalog,
        bundledLocale: locale,
      });
      assert.equal(slimVoice.ok, true);
      if (locale === 'en') {
        assert.equal(slimVoice.mode, 'native_audio');
      } else {
        assert.equal(slimVoice.mode, 'silent_transcript_recovery');
        assert.equal(slimVoice.audioUrl, null);
        assert.ok(slimVoice.fallbackNotice && slimVoice.fallbackNotice.length > 0);
      }
    }
  });

  test('6. Quiet vs crowded resource budgets (living surface mesh, profile envelope, checkpoint gzip) & rehearsal docs', () => {
    // Living surface skirt budget on quiet & crowded campaign maps
    const quietMap = loadAuthoredCampaignMissionMap('ironbloom-01', { seed: 41203 });
    const crowdedMap = loadAuthoredCampaignMissionMap('ironbloom-09', { seed: 41203 });
    const quietMesh = buildLivingSurfaceMesh(quietMap as unknown as HorizonMapArg, 'intact');
    const crowdedMesh = buildLivingSurfaceMesh(crowdedMap as unknown as HorizonMapArg, 'intact');
    assert.ok(quietMesh && quietMesh.skirt.indices.length / 3 <= 4000);
    assert.ok(crowdedMesh && crowdedMesh.skirt.indices.length / 3 <= 4000);

    // Campaign profile save-size budget (fresh & fully completed 5-command store)
    const freshStore = createFreshCampaignProfileStore('2026-12-14T03:00:00.000Z');
    const freshEnv = serializeCampaignProfileEnvelope(freshStore, {
      writeState: 'committed',
      sequence: 1,
      savedAtIso: '2026-12-14T03:00:00.000Z',
    });
    assert.ok(gzipSync(freshEnv).length < 4 * 1024, 'Fresh profile gzip should stay under 4 KiB');

    let fullStore = createFreshCampaignProfileStore('2026-12-14T03:00:00.000Z');
    for (const cmdId of CAMPAIGN_CATALOG.commandOrder as readonly CampaignCommandId[]) {
      for (const m of CAMPAIGN_CATALOG.commands[cmdId].missions) {
        fullStore = recordMissionVictory(fullStore, {
          missionId: m.id,
          commandId: cmdId,
          difficulty: 'standard',
          durationSec: 390,
          paidSideJobRewardIds: m.sideJob ? [m.sideJob.rewardId] : [],
          timestampIso: '2026-12-14T03:05:00.000Z',
        }).store;
      }
    }
    const fullEnv = serializeCampaignProfileEnvelope(fullStore, {
      writeState: 'committed',
      sequence: 50,
      savedAtIso: '2026-12-14T03:05:00.000Z',
    });
    assert.ok(gzipSync(fullEnv).length < 16 * 1024, 'All-5-command profile gzip should stay under 16 KiB');
    const parsedFull = parseAndMigrateCampaignProfiles(fullEnv, { nowIso: '2026-12-14T03:06:00.000Z' });
    assert.equal(parsedFull.status, 'loaded');
    assert.equal(parsedFull.store.commands.rustborn.completedMissionIds.length, 9);

    // Verify all required route reports, release notes, and qualification docs exist on disk
    const requiredDocs = [
      'README.md',
      'docs/campaign/release-notes.md',
      'docs/campaign/rehearsals/ironbloom-first-shift.md',
      'docs/campaign/rehearsals/ironbloom-campaign.md',
      'docs/campaign/rehearsals/glassbone-campaign.md',
      'docs/campaign/rehearsals/chitin-campaign.md',
      'docs/campaign/rehearsals/aurelia-campaign.md',
      'docs/campaign/rehearsals/rustborn-campaign.md',
      'docs/campaign/rehearsals/shared-battles-reconciliation.md',
      'docs/campaign/rehearsals/parity-and-isolation.md',
      'docs/campaign/rehearsals/locales-and-transcripts.md',
      'docs/campaign/rehearsals/qualification-412.md',
    ];
    for (const relDoc of requiredDocs) {
      const fullDoc = resolve(ROOT_DIR, relDoc);
      assert.equal(existsSync(fullDoc), true, `Missing required qualification document: ${relDoc}`);
      assert.ok(statSync(fullDoc).size > 500, `Document appears empty: ${relDoc}`);
    }
  });
});
