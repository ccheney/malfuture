import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { BUILDINGS, FACTIONS, RESEARCH, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_PROFILE_SCHEMA_VERSION,
  DEFAULT_PROGRESSION_POLICY,
  buildChapterPlansForMission,
  makeMissionId,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type CampaignMissionIndex,
} from '../src/game/campaign/types.js';
import {
  CampaignProfileError,
  clearActiveRun,
  createFreshCampaignProfileStore,
  declineHomeVisit,
  isPlanGrantDeltaEmpty,
  recordCampaignArchiveItems,
  recordCampaignDiscovery,
  recordHomeVisitChoice,
  recordLastFreightCard,
  recordMissionVictory,
  resetCommandProfile,
  resolveHistoricalChapterPlans,
  resolveHomeVisitHistoricalPlans,
  resolvePlaySessionPlans,
  revisitHomeVisit,
  setCommandDifficulty,
  startCampaignRun,
  summarizeCampaignProfiles,
  updateActiveRunCheckpoint,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import {
  CAMPAIGN_PROFILE_ENVELOPE_FORMAT,
  computeCampaignPayloadChecksum,
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import {
  CAMPAIGN_PROFILE_BACKUP_KEY,
  CAMPAIGN_PROFILE_LEGACY_KEYS,
  CAMPAIGN_PROFILE_STORAGE_KEY,
  LEGACY_AUTOSAVE_KEY,
  StorageManager,
  type CampaignProfileStorageAdapter,
} from '../src/game/storageManager.js';
import {
  GAUNTLET_MEDALS_STORAGE_KEY,
  MATCH_HISTORY_STORAGE_KEY,
  SIEGE_BEST_STORAGE_KEY,
} from '../src/ui/matchHistory.js';
import { SETTINGS_STORAGE_KEY } from '../src/ui/settingsStore.js';
import { SKIRMISH_SETUP_STORAGE_KEY } from '../src/ui/skirmishSetupStore.js';

interface MockWebStorage extends Storage {
  _map: Map<string, string>;
  _failNextWriteKey: string | null;
  _corruptOnFail: boolean;
}

function createMockWebStorage(): MockWebStorage {
  const map = new Map<string, string>();
  const storage: MockWebStorage = {
    _map: map,
    _failNextWriteKey: null,
    _corruptOnFail: false,
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string) {
      if (storage._failNextWriteKey === key) {
        storage._failNextWriteKey = null;
        if (storage._corruptOnFail) {
          map.set(key, String(value).slice(0, 24));
        }
        throw new Error('Simulated mid-write crash');
      }
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
  return storage;
}

interface MockIdbEnv {
  readonly factory: IDBFactory;
  readonly stores: Map<string, Map<string, unknown>>;
  setFailNextPutKey(key: string | null, corrupt?: boolean): void;
}

function createMockIndexedDb(): MockIdbEnv {
  const stores = new Map<string, Map<string, unknown>>();
  let failNextPutKey: string | null = null;
  let corruptOnFail = false;

  function makeRequest<T>(executor: () => T): IDBRequest<T> {
    const req = {
      result: undefined as unknown as T,
      error: null as DOMException | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({} as Event);
      } catch (err) {
        req.error = err as DOMException;
        req.onerror?.({} as Event);
      }
    });
    return req as unknown as IDBRequest<T>;
  }

  const factory = {
    open(dbName: string) {
      const dbStores = new Set<string>();
      const storeKey = (name: string) => `${dbName}:${name}`;
      const getStoreMap = (name: string) => {
        const full = storeKey(name);
        let m = stores.get(full);
        if (!m) {
          m = new Map<string, unknown>();
          stores.set(full, m);
        }
        dbStores.add(name);
        return m;
      };
      const db = {
        objectStoreNames: {
          contains: (name: string) => stores.has(storeKey(name)) || dbStores.has(name),
        },
        createObjectStore: (name: string) => {
          getStoreMap(name);
          return {};
        },
        transaction: (name: string) => ({
          objectStore: () => {
            const m = getStoreMap(name);
            return {
              get: (k: string) => makeRequest(() => m.get(k)),
              getAll: () => makeRequest(() => Array.from(m.values())),
              put: (rec: Record<string, unknown>) =>
                makeRequest(() => {
                  const k = String(rec.key ?? rec.slotId ?? rec.replayId ?? '');
                  if (failNextPutKey === k) {
                    failNextPutKey = null;
                    if (corruptOnFail && typeof rec.value === 'string') {
                      m.set(k, { key: k, value: rec.value.slice(0, 20) });
                    }
                    throw new Error('Simulated IDB mid-write interruption');
                  }
                  m.set(k, rec);
                  return k;
                }),
              delete: (k: string) =>
                makeRequest(() => {
                  m.delete(k);
                  return undefined;
                }),
            };
          },
        }),
        close: () => {},
      };

      const openReq = {
        result: db,
        error: null,
        onupgradeneeded: null as ((ev: Event) => void) | null,
        onsuccess: null as ((ev: Event) => void) | null,
        onerror: null as ((ev: Event) => void) | null,
      };
      queueMicrotask(() => {
        openReq.onupgradeneeded?.({} as Event);
        openReq.onsuccess?.({} as Event);
      });
      return openReq as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  return {
    factory,
    stores,
    setFailNextPutKey(key: string | null, corrupt = false) {
      failNextPutKey = key;
      corruptOnFail = corrupt;
    },
  };
}

interface MockDesktopEnv {
  readonly kv: Map<string, string>;
  readonly adapter: CampaignProfileStorageAdapter;
  readonly tauriScope: {
    __TAURI_INTERNALS__: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  };
  setFailNextWriteKey(key: string | null, corrupt?: boolean): void;
}

function createMockDesktopEnv(): MockDesktopEnv {
  const kv = new Map<string, string>();
  let failKey: string | null = null;
  let corruptOnFail = false;

  async function writeEntry(key: string, value: string): Promise<void> {
    if (failKey === key) {
      failKey = null;
      if (corruptOnFail) kv.set(key, value.slice(0, 22));
      throw new Error('Simulated desktop disk write interruption');
    }
    kv.set(key, value);
  }

  const adapter: CampaignProfileStorageAdapter = {
    platform: 'desktop',
    backendName: 'desktop-file-kv',
    async read(key) {
      return kv.has(key) ? (kv.get(key) ?? null) : null;
    },
    write: writeEntry,
    async remove(key) {
      kv.delete(key);
    },
  };

  const tauriScope = {
    __TAURI_INTERNALS__: {
      async invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
        const key = String(args?.key ?? '');
        if (cmd === 'campaign_profile_read') return kv.has(key) ? (kv.get(key) ?? null) : null;
        if (cmd === 'campaign_profile_write') {
          await writeEntry(key, String(args?.value ?? ''));
          return null;
        }
        if (cmd === 'campaign_profile_remove') {
          kv.delete(key);
          return null;
        }
        throw new Error(`Unknown Tauri command: ${cmd}`);
      },
    },
  };

  return {
    kv,
    adapter,
    tauriScope,
    setFailNextWriteKey(key, corrupt = false) {
      failKey = key;
      corruptOnFail = corrupt;
    },
  };
}

function completeMissionsUpTo(
  initial: CampaignProfileStore,
  commandId: CampaignCommandId,
  throughIndex: CampaignMissionIndex,
  baseIso = '2026-07-01T10:00:00.000Z'
): CampaignProfileStore {
  let store = initial;
  for (let i = 1; i <= throughIndex; i++) {
    const idx = i as CampaignMissionIndex;
    const mid = makeMissionId(commandId, idx);
    store = recordMissionVictory(store, {
      missionId: mid,
      difficulty: 'standard',
      durationSec: 400 + idx * 35,
      timestampIso: `2026-07-01T10:0${idx}:00.000Z`,
    }).store;
  }
  return store.revision > initial.revision ? store : createFreshCampaignProfileStore(baseIso);
}

function buildLegacyV0Payload(): string {
  return JSON.stringify({
    version: 0,
    lastPlayedCommand: 'glassbone',
    factions: {
      ironbloom: {
        difficulty: 'easy',
        victories: ['ironbloom-01', 2],
        homeChoices: {
          'ironbloom-visit-1': { status: 'completed', choice: 'hat-clerk', summary: 'Returned brass-stamped hat' },
        },
        discoveries: [
          {
            id: 'ib-may-bus',
            title: "May's lay-by",
            summary: 'Located bus at B3',
            missionId: 'ironbloom-01',
            coord: 'B3',
          },
        ],
        readArchives: ['A2 lost property claim check'],
        paidFavors: ['ironbloom-01:reward:laundry-shortcut-and-kit'],
        flags: { 'ironbloom.hat': 'clerk', 'ironbloom.shift_saved': true },
      },
      glassbone: {
        difficulty: 'brutal',
        completedMissions: [1, 2, 3, 4, 5, 6, 7, 8, 9],
        homeVisits: {
          'glassbone-visit-1': 'declined',
          'glassbone-visit-2': { status: 'completed', choiceId: 'gb-optic-lens' },
        },
        discoveries: ['gb-cloakroom-tag'],
        liftChoice: 'glassbone-lift-racks',
      },
      phantom_bogus: {
        victories: ['phantom-01'],
      },
    },
  });
}

interface PersistenceHarness {
  readonly label: string;
  readonly expectedPlatform: 'web' | 'desktop';
  readonly expectedBackend: string;
  createManager(): StorageManager;
  seedRaw(key: string, value: string): Promise<void>;
  readRaw(key: string): Promise<string | null>;
  simulateNextPrimaryWriteCrash(corrupt?: boolean): void;
}

async function runPlatformLifecycleSuite(harness: PersistenceHarness): Promise<void> {
  const t0 = '2026-08-01T08:00:00.000Z';

  // 1. FRESH: empty storage initializes clean 5-command store
  const mFresh = harness.createManager();
  const fresh = await mFresh.loadCampaignProfiles({ nowIso: t0 });
  assert.equal(fresh.status, 'fresh', `${harness.label}: expected fresh status`);
  assert.equal(fresh.platform, harness.expectedPlatform);
  assert.equal(fresh.backend, harness.expectedBackend);
  assert.equal(fresh.store.schemaVersion, CAMPAIGN_PROFILE_SCHEMA_VERSION);
  assert.deepEqual(Object.keys(fresh.store.commands), [...CAMPAIGN_COMMAND_ORDER]);
  for (const cid of CAMPAIGN_COMMAND_ORDER) {
    assert.deepEqual(fresh.store.commands[cid].unlockedMissionIds, [makeMissionId(cid, 1)]);
    assert.deepEqual(fresh.store.commands[cid].completedMissionIds, []);
    assert.equal(fresh.store.commands[cid].isolatedFromOtherCommands, true);
  }
  mFresh.destroy();

  // 2. INTERRUPTED MID-MISSION RUN: committed progress stays intact + active run flagged interrupted on reload
  let store = recordMissionVictory(fresh.store, {
    missionId: 'ironbloom-01',
    durationSec: 510,
    paidSideJobRewardIds: ['ironbloom-01:reward:laundry-shortcut-and-kit'],
    discoveries: [
      {
        id: 'ib-bus-may',
        kind: 'witnessed',
        title: "May's lay-by",
        summary: 'Bus found',
        missionId: 'ironbloom-01',
        coord: 'B3',
      },
    ],
    timestampIso: '2026-08-01T08:10:00.000Z',
  }).store;
  store = recordHomeVisitChoice(store, {
    visitId: 'ironbloom-visit-1',
    choiceId: 'hat-clerk',
    choiceSummary: 'Returned hat before departure',
    timestampIso: '2026-08-01T08:15:00.000Z',
  }).store;
  const started = startCampaignRun(store, {
    commandId: 'ironbloom',
    kind: 'mission',
    scenarioId: 'ironbloom-02',
    runId: 'run-ib-02-a',
    timestampIso: '2026-08-01T08:20:00.000Z',
  });
  store = updateActiveRunCheckpoint(
    started.store,
    'ironbloom',
    {
      schemaVersion: 1,
      checkpointId: 'ironbloom-02:cp:assembly-ready',
      scenarioId: 'ironbloom-02',
      savedAtTick: 1800,
      savedAtSimSec: 90,
      roadState: { 'A4-A2': 'damp_clear' },
      civilianStates: { crew: 'safe' },
      attachedParcels: { towelCart: 'A2' },
      publicKnowledgeIds: ['briefing:number-two-works'],
      remainingWindowsSec: { raidTwo: 45 },
      dialogueLineVersions: { clerk: 'hat_returned' },
      paidFavorIds: ['ironbloom-02:reward:bath-water-bonus'],
    },
    '2026-08-01T08:22:00.000Z'
  );

  const mSaveRun = harness.createManager();
  const saveRes = await mSaveRun.saveCampaignProfiles(store, { nowIso: '2026-08-01T08:22:00.000Z' });
  assert.equal(saveRes.ok, true);
  assert.equal(saveRes.platform, harness.expectedPlatform);
  mSaveRun.destroy();

  const mReloadRun = harness.createManager();
  const reloadedRun = await mReloadRun.loadCampaignProfiles({ nowIso: '2026-08-01T08:30:00.000Z' });
  assert.equal(reloadedRun.status, 'interrupted_run', `${harness.label}: expected interrupted_run`);
  assert.deepEqual(reloadedRun.interruptedCommands, ['ironbloom']);
  const ibInterrupted = reloadedRun.store.commands.ironbloom;
  assert.equal(ibInterrupted.activeRun?.interrupted, true);
  assert.equal(ibInterrupted.activeRun?.scenarioId, 'ironbloom-02');
  assert.equal(ibInterrupted.activeCheckpoint?.checkpointId, 'ironbloom-02:cp:assembly-ready');
  assert.deepEqual(ibInterrupted.completedMissionIds, ['ironbloom-01']);
  assert.equal(ibInterrupted.homeVisitStates['ironbloom-visit-1'], 'completed');
  assert.equal(ibInterrupted.homeVisitRecords['ironbloom-visit-1'].choiceId, 'hat-clerk');
  assert.equal(ibInterrupted.discoveries.length, 1);

  // Abandon interrupted run cleanly without losing committed progress
  const cleanedStore = clearActiveRun(reloadedRun.store, 'ironbloom', '2026-08-01T08:31:00.000Z');
  assert.equal((await mReloadRun.saveCampaignProfiles(cleanedStore, { nowIso: '2026-08-01T08:31:00.000Z' })).ok, true);
  mReloadRun.destroy();

  // 3. INTERRUPTED MID-WRITE: simulated torn primary write recovers cleanly from committed shadow backup
  const nextStore = recordMissionVictory(cleanedStore, {
    missionId: 'ironbloom-02',
    durationSec: 600,
    timestampIso: '2026-08-01T08:40:00.000Z',
  }).store;
  const mCrashWrite = harness.createManager();
  harness.simulateNextPrimaryWriteCrash(true);
  const failedSave = await mCrashWrite.saveCampaignProfiles(nextStore, { nowIso: '2026-08-01T08:40:00.000Z' });
  assert.equal(failedSave.ok, false, `${harness.label}: simulated mid-write crash must return ok: false`);
  mCrashWrite.destroy();

  const mRecoverWrite = harness.createManager();
  const recoveredWrite = await mRecoverWrite.loadCampaignProfiles({ nowIso: '2026-08-01T08:41:00.000Z' });
  assert.equal(
    recoveredWrite.status,
    'recovered_interrupted_write',
    `${harness.label}: must recover from shadow backup after torn write`
  );
  assert.ok(recoveredWrite.diagnostics.some((d) => d.code === 'RECOVERED_FROM_BACKUP'));
  assert.deepEqual(recoveredWrite.store.commands.ironbloom.completedMissionIds, ['ironbloom-01']);
  assert.equal(recoveredWrite.store.commands.ironbloom.homeVisitRecords['ironbloom-visit-1'].choiceId, 'hat-clerk');
  assert.equal(recoveredWrite.persistedRecovery, true);
  assert.ok(await mRecoverWrite.readQuarantinedCampaignProfile(), `${harness.label}: torn payload must be quarantined`);

  // Also test explicit `writeState: 'writing'` envelope interruption marker
  const writingMarker = serializeCampaignProfileEnvelope(nextStore, {
    writeState: 'writing',
    sequence: 99,
    savedAtIso: '2026-08-01T08:42:00.000Z',
  });
  await harness.seedRaw(CAMPAIGN_PROFILE_STORAGE_KEY, writingMarker);
  const recoveredMarker = await mRecoverWrite.loadCampaignProfiles({ nowIso: '2026-08-01T08:43:00.000Z' });
  assert.equal(recoveredMarker.status, 'recovered_interrupted_write');
  assert.ok(recoveredMarker.diagnostics.some((d) => d.code === 'INTERRUPTED_WRITE'));
  assert.deepEqual(recoveredMarker.store.commands.ironbloom.completedMissionIds, ['ironbloom-01']);
  mRecoverWrite.destroy();

  // 4. INVALID RECORDS (corrupt JSON & unsupported schemaVersion without valid backup) -> quarantine & safe recovery
  const mInvalid = harness.createManager();
  await mInvalid.clearCampaignProfiles();
  await harness.seedRaw(CAMPAIGN_PROFILE_STORAGE_KEY, '{"format":"malfuture-campaign-profiles", truncated');
  const invalidJson = await mInvalid.loadCampaignProfiles({ nowIso: '2026-08-01T09:00:00.000Z' });
  assert.equal(invalidJson.status, 'recovered_invalid', `${harness.label}: corrupt JSON must recover safely`);
  assert.ok(invalidJson.diagnostics.some((d) => d.code === 'MALFORMED_JSON'));
  assert.ok(invalidJson.diagnostics.some((d) => d.code === 'QUARANTINED_CORRUPT_RECORD'));
  assert.deepEqual(invalidJson.store.commands.ironbloom.completedMissionIds, []);

  await mInvalid.clearCampaignProfiles();
  await harness.seedRaw(CAMPAIGN_PROFILE_STORAGE_KEY, JSON.stringify({ schemaVersion: 99, commands: {} }));
  const futureVer = await mInvalid.loadCampaignProfiles({ nowIso: '2026-08-01T09:05:00.000Z' });
  assert.equal(futureVer.status, 'recovered_invalid');
  assert.ok(futureVer.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION'));
  mInvalid.destroy();

  // 5. MIGRATED v0 RECORD -> upgrades cleanly to v1 preserving victories, home choices, discoveries & freight card
  const mMigrate = harness.createManager();
  await mMigrate.clearCampaignProfiles();
  await harness.seedRaw(CAMPAIGN_PROFILE_LEGACY_KEYS[0], buildLegacyV0Payload());
  const migrated = await mMigrate.loadCampaignProfiles({ nowIso: '2026-08-01T09:10:00.000Z' });
  assert.equal(migrated.status, 'migrated', `${harness.label}: v0 record must migrate cleanly`);
  assert.equal(migrated.sourceSchemaVersion, 0);
  assert.equal(migrated.persistedRecovery, true);
  assert.ok(migrated.diagnostics.some((d) => d.code === 'MIGRATED_FROM_V0'));
  assert.ok(migrated.diagnostics.some((d) => d.code === 'SANITIZED_INVALID_ENTRY'));
  assert.equal(migrated.store.schemaVersion, CAMPAIGN_PROFILE_SCHEMA_VERSION);
  assert.equal(migrated.store.lastPlayedCommandId, 'glassbone');
  assert.equal(migrated.store.commands.ironbloom.difficulty, 'gentle');
  assert.deepEqual(migrated.store.commands.ironbloom.completedMissionIds, ['ironbloom-01', 'ironbloom-02']);
  assert.deepEqual(migrated.store.commands.ironbloom.unlockedMissionIds, [
    'ironbloom-01',
    'ironbloom-02',
    'ironbloom-03',
  ]);
  assert.equal(migrated.store.commands.ironbloom.homeVisitStates['ironbloom-visit-1'], 'completed');
  assert.equal(migrated.store.commands.ironbloom.homeVisitRecords['ironbloom-visit-1'].choiceId, 'hat-clerk');
  assert.equal(migrated.store.commands.ironbloom.discoveries[0]?.id, 'ib-may-bus');
  assert.deepEqual(migrated.store.commands.ironbloom.archiveItemIds, ['A2 lost property claim check']);
  assert.deepEqual(migrated.store.commands.ironbloom.paidSideJobRewardIds, [
    'ironbloom-01:reward:laundry-shortcut-and-kit',
  ]);

  const gb = migrated.store.commands.glassbone;
  assert.equal(gb.difficulty, 'hard');
  assert.equal(gb.completedMissionIds.length, 9);
  assert.equal(gb.homeVisitStates['glassbone-visit-1'], 'declined');
  assert.equal(gb.homeVisitRecords['glassbone-visit-1'].archivedFromDecline, true);
  assert.equal(gb.homeVisitStates['glassbone-visit-2'], 'completed');
  assert.equal(gb.homeVisitRecords['glassbone-visit-2'].choiceId, 'gb-optic-lens');
  assert.equal(gb.chosenLiftOptionId, 'glassbone-lift-racks');
  assert.equal(gb.lastFreightCard?.roadName, 'The signal road');
  assert.equal(gb.lastFreightCard?.optionLabel, 'Take the racks');
  assert.equal(gb.endingCompleted, true);
  assert.deepEqual(migrated.store.commands.chitin.completedMissionIds, []);

  // Legacy key cleaned up after v1 commit, and next reload loads cleanly as committed v1
  assert.equal(await harness.readRaw(CAMPAIGN_PROFILE_LEGACY_KEYS[0]), null);
  const reloadedV1 = await mMigrate.loadCampaignProfiles({ nowIso: '2026-08-01T09:11:00.000Z' });
  assert.equal(reloadedV1.status, 'loaded');
  assert.equal(reloadedV1.sourceSchemaVersion, 1);
  assert.equal(reloadedV1.store.commands.glassbone.chosenLiftOptionId, 'glassbone-lift-racks');
  mMigrate.destroy();
}

test('versioned profiles handle fresh, interrupted, invalid, and migrated records across web (localStorage & IndexedDB) and desktop (Tauri IPC & fallback)', async () => {
  // Web: localStorage
  const webLs = createMockWebStorage();
  await runPlatformLifecycleSuite({
    label: 'web-localstorage',
    expectedPlatform: 'web',
    expectedBackend: 'localstorage',
    createManager: () => new StorageManager({ useWorker: false, indexedDB: null, localStorage: webLs }),
    seedRaw: async (k, v) => webLs.setItem(k, v),
    readRaw: async (k) => webLs.getItem(k),
    simulateNextPrimaryWriteCrash: (corrupt = false) => {
      webLs._failNextWriteKey = CAMPAIGN_PROFILE_STORAGE_KEY;
      webLs._corruptOnFail = corrupt;
    },
  });

  // Web: IndexedDB (dedicated malfuture-campaign-v1 DB)
  const idbEnv = createMockIndexedDb();
  const idbLs = createMockWebStorage();
  await runPlatformLifecycleSuite({
    label: 'web-indexeddb',
    expectedPlatform: 'web',
    expectedBackend: 'indexeddb',
    createManager: () => new StorageManager({ useWorker: false, indexedDB: idbEnv.factory, localStorage: idbLs }),
    seedRaw: async (k, v) => {
      let profileMap = idbEnv.stores.get('malfuture-campaign-v1:profiles');
      if (!profileMap) {
        profileMap = new Map<string, unknown>();
        idbEnv.stores.set('malfuture-campaign-v1:profiles', profileMap);
      }
      profileMap.set(k, { key: k, value: v });
    },
    readRaw: async (k) => {
      const rec = idbEnv.stores.get('malfuture-campaign-v1:profiles')?.get(k) as { value?: string } | undefined;
      return typeof rec?.value === 'string' ? rec.value : null;
    },
    simulateNextPrimaryWriteCrash: (corrupt = false) => {
      idbEnv.setFailNextPutKey(CAMPAIGN_PROFILE_STORAGE_KEY, corrupt);
    },
  });

  // Desktop: Tauri IPC bridge (__TAURI_INTERNALS__.invoke)
  const tauriEnv = createMockDesktopEnv();
  await runPlatformLifecycleSuite({
    label: 'desktop-tauri-ipc',
    expectedPlatform: 'desktop',
    expectedBackend: 'tauri-ipc',
    createManager: () =>
      new StorageManager({ useWorker: false, indexedDB: null, localStorage: null, tauriScope: tauriEnv.tauriScope }),
    seedRaw: async (k, v) => {
      tauriEnv.kv.set(k, v);
    },
    readRaw: async (k) => tauriEnv.kv.get(k) ?? null,
    simulateNextPrimaryWriteCrash: (corrupt = false) => {
      tauriEnv.setFailNextWriteKey(CAMPAIGN_PROFILE_STORAGE_KEY, corrupt);
    },
  });

  // Desktop: injectable desktop adapter
  const injectedDesktop = createMockDesktopEnv();
  await runPlatformLifecycleSuite({
    label: 'desktop-injected-adapter',
    expectedPlatform: 'desktop',
    expectedBackend: 'desktop-file-kv',
    createManager: () =>
      new StorageManager({
        useWorker: false,
        indexedDB: null,
        localStorage: null,
        desktopCampaignStorage: injectedDesktop.adapter,
      }),
    seedRaw: async (k, v) => {
      injectedDesktop.kv.set(k, v);
    },
    readRaw: async (k) => injectedDesktop.kv.get(k) ?? null,
    simulateNextPrimaryWriteCrash: (corrupt = false) => {
      injectedDesktop.setFailNextWriteKey(CAMPAIGN_PROFILE_STORAGE_KEY, corrupt);
    },
  });

  // Desktop WebView fallback when Tauri binary has not registered optional native campaign commands yet
  const fallbackLs = createMockWebStorage();
  const desktopFallbackScope = {
    location: { protocol: 'tauri:', hostname: 'localhost' },
    __TAURI_INTERNALS__: {
      invoke: async () => {
        throw new Error('Command campaign_profile_read not found');
      },
    },
  };
  const mDesktopFallback = new StorageManager({
    useWorker: false,
    indexedDB: null,
    localStorage: fallbackLs,
    tauriScope: desktopFallbackScope,
  });
  const fallbackInfo = await mDesktopFallback.getCampaignStorageInfo();
  assert.equal(fallbackInfo.platform, 'desktop');
  assert.equal(fallbackInfo.backend, 'desktop-localstorage');
  const fallbackFresh = await mDesktopFallback.loadCampaignProfiles({ nowIso: '2026-08-01T10:00:00.000Z' });
  assert.equal(fallbackFresh.status, 'fresh');
  assert.equal(fallbackFresh.platform, 'desktop');
  mDesktopFallback.destroy();
});

test('pure migration and integrity layer catches checksum tampering, sanitizes cross-command pollution, and migrates flat legacy records', () => {
  const fresh = createFreshCampaignProfileStore('2026-08-02T00:00:00.000Z');
  const validStore = recordMissionVictory(fresh, {
    missionId: 'chitin-01',
    timestampIso: '2026-08-02T00:05:00.000Z',
  }).store;
  const goodEnv = serializeCampaignProfileEnvelope(validStore, { sequence: 2, savedAtIso: '2026-08-02T00:05:00.000Z' });

  // Tamper with payload without updating checksum -> CHECKSUM_MISMATCH triggers backup recovery
  const tamperedObj = JSON.parse(goodEnv) as { payload: { revision: number }; checksum: string };
  assert.equal(tamperedObj.checksum, computeCampaignPayloadChecksum(JSON.stringify(tamperedObj.payload)));
  tamperedObj.payload.revision = 9999;
  const tamperedRes = parseAndMigrateCampaignProfiles(JSON.stringify(tamperedObj), {
    rawBackup: goodEnv,
    nowIso: '2026-08-02T00:06:00.000Z',
  });
  assert.equal(tamperedRes.status, 'recovered_interrupted_write');
  assert.ok(tamperedRes.diagnostics.some((d) => d.code === 'CHECKSUM_MISMATCH'));
  assert.ok(tamperedRes.diagnostics.some((d) => d.code === 'RECOVERED_FROM_BACKUP'));
  assert.deepEqual(tamperedRes.store.commands.chitin.completedMissionIds, ['chitin-01']);

  // Sanitize cross-command mission IDs and cross-command freight option inside an unwrapped v1 record
  const polluted = structuredClone(validStore) as unknown as {
    commands: {
      ironbloom: {
        completedMissionIds: string[];
        chosenLiftOptionId: string;
        homeVisitStates: Record<string, string>;
      };
    };
  };
  polluted.commands.ironbloom.completedMissionIds = ['ironbloom-01', 'glassbone-02', 'bogus-99'];
  polluted.commands.ironbloom.chosenLiftOptionId = 'rustborn-lift-school';
  polluted.commands.ironbloom.homeVisitStates['aurelia-visit-1'] = 'completed';

  const sanitized = parseAndMigrateCampaignProfiles(JSON.stringify(polluted), {
    nowIso: '2026-08-02T00:07:00.000Z',
  });
  assert.equal(sanitized.status, 'loaded');
  assert.equal(sanitized.needsPersist, true);
  assert.deepEqual(sanitized.store.commands.ironbloom.completedMissionIds, ['ironbloom-01']);
  assert.equal(sanitized.store.commands.ironbloom.chosenLiftOptionId, null);
  assert.equal(sanitized.store.commands.ironbloom.lastFreightCard, null);
  assert.ok(sanitized.diagnostics.some((d) => d.code === 'UNWRAPPED_LEGACY_ENVELOPE'));
  assert.ok(sanitized.diagnostics.filter((d) => d.code === 'SANITIZED_INVALID_ENTRY').length >= 3);

  // Flat legacy single-command v0 object migrates cleanly into the 5-command root store
  const flatLegacy = JSON.stringify({
    commandId: 'rustborn',
    victories: ['rustborn-01', 'rustborn-02'],
    discoveries: ['rust-ditch-photo'],
  });
  const flatRes = parseAndMigrateCampaignProfiles(flatLegacy, { nowIso: '2026-08-02T00:08:00.000Z' });
  assert.equal(flatRes.status, 'migrated');
  assert.equal(flatRes.sourceSchemaVersion, 0);
  assert.deepEqual(flatRes.store.commands.rustborn.completedMissionIds, ['rustborn-01', 'rustborn-02']);
  assert.deepEqual(flatRes.store.commands.rustborn.unlockedMissionIds, ['rustborn-01', 'rustborn-02', 'rustborn-03']);
  assert.equal(flatRes.store.commands.rustborn.discoveries[0]?.id, 'rust-ditch-photo');
  assert.deepEqual(flatRes.store.commands.ironbloom.completedMissionIds, []);
  assert.equal(CAMPAIGN_PROFILE_ENVELOPE_FORMAT, 'malfuture-campaign-profiles');
});

test('completing one mission twice never double-grants plans, unlocks, favors, discoveries, or archive items', () => {
  const fresh = createFreshCampaignProfileStore('2026-08-03T10:00:00.000Z');
  const sharedMissionOneRewards = {
    missionId: 'ironbloom-01' as const,
    paidSideJobRewardIds: ['ironbloom-01:reward:laundry-shortcut-and-kit'],
    discoveries: [
      {
        id: 'ib-d1-may',
        kind: 'witnessed' as const,
        title: "May's lay-by",
        summary: 'Bus located',
        missionId: 'ironbloom-01' as const,
        coord: 'B3' as const,
      },
    ],
    archiveItemIds: ['A2 lost property claim check'],
    viewedBroadcastIds: ['broadcast-1-missing-note' as const],
  };

  const first = recordMissionVictory(fresh, {
    ...sharedMissionOneRewards,
    difficulty: 'standard',
    durationSec: 640,
    storyFlags: { 'ironbloom.first_shift': 'saved' },
    timestampIso: '2026-08-03T10:10:00.000Z',
  });

  assert.equal(first.grants.wasAlreadyCompleted, false);
  assert.equal(first.grants.newlyUnlockedMissionId, 'ironbloom-02');
  assert.equal(first.grants.newlyUnlockedHomeVisitId, 'ironbloom-visit-1');
  assert.equal(first.grants.newlyGrantedPlans.maxYardTierChanged, true);
  assert.equal(first.grants.newlyGrantedPlans.nextMaxYardTier, 1);
  assert.deepEqual(first.grants.newlyGrantedPlans.buildings, ['yard', 'power', 'refinery', 'droidbay']);
  assert.deepEqual(first.grants.newlyGrantedPlans.units, ['harvester', 'droid']);
  assert.deepEqual(first.grants.newlyPaidSideJobRewardIds, ['ironbloom-01:reward:laundry-shortcut-and-kit']);
  assert.deepEqual(first.grants.blockedDuplicateSideJobRewardIds, []);

  // Complete home visit 1 before replaying mission 1 to verify mission replay never resets visit state
  const afterVisit = recordHomeVisitChoice(first.store, {
    visitId: 'ironbloom-visit-1',
    choiceId: 'hat-clerk',
    choiceSummary: 'Clerk caught the bus',
    timestampIso: '2026-08-03T10:15:00.000Z',
  }).store;

  // Complete ironbloom-01 a second time with same rewards/discoveries and better stats
  const second = recordMissionVictory(afterVisit, {
    ...sharedMissionOneRewards,
    difficulty: 'hard',
    durationSec: 495,
    storyFlags: { 'ironbloom.first_shift': 'attempted_overwrite' },
    timestampIso: '2026-08-03T10:25:00.000Z',
  });

  assert.equal(second.grants.wasAlreadyCompleted, true);
  assert.equal(second.grants.newlyUnlockedMissionId, null);
  assert.equal(second.grants.newlyUnlockedHomeVisitId, null);
  assert.equal(second.grants.newlyUnlockedEnding, false);
  assert.equal(isPlanGrantDeltaEmpty(second.grants.newlyGrantedPlans), true);
  assert.deepEqual(second.grants.newlyPaidSideJobRewardIds, []);
  assert.deepEqual(second.grants.blockedDuplicateSideJobRewardIds, ['ironbloom-01:reward:laundry-shortcut-and-kit']);
  assert.deepEqual(second.grants.newlyRecordedDiscoveryIds, []);
  assert.deepEqual(second.grants.newlyRecordedArchiveItemIds, []);

  const ib = second.profile;
  assert.deepEqual(ib.completedMissionIds, ['ironbloom-01']);
  assert.deepEqual(ib.unlockedMissionIds, ['ironbloom-01', 'ironbloom-02']);
  assert.deepEqual(ib.paidSideJobRewardIds, ['ironbloom-01:reward:laundry-shortcut-and-kit']);
  assert.equal(ib.discoveries.length, 1);
  assert.equal(ib.archiveItemIds.length, 1);
  assert.equal(ib.viewedBroadcastIds.length, 1);
  assert.equal(ib.localStoryFlags['ironbloom.first_shift'], 'saved');
  assert.equal(ib.homeVisitStates['ironbloom-visit-1'], 'completed');
  assert.equal(ib.homeVisitRecords['ironbloom-visit-1'].choiceId, 'hat-clerk');

  const m1Rec = ib.missionRecords['ironbloom-01'];
  assert.equal(m1Rec.completions, 2);
  assert.equal(m1Rec.firstCompletedAtIso, '2026-08-03T10:10:00.000Z');
  assert.equal(m1Rec.lastCompletedAtIso, '2026-08-03T10:25:00.000Z');
  assert.equal(m1Rec.bestDurationSec, 495);
  assert.equal(m1Rec.bestDifficulty, 'hard');
  assert.deepEqual(m1Rec.completedDifficulties, ['standard', 'hard']);

  // Completing a locked mission out of order is rejected
  assert.throws(
    () => recordMissionVictory(second.store, { missionId: 'ironbloom-05' }),
    (err: unknown) => err instanceof CampaignProfileError && err.code === 'MISSION_LOCKED'
  );
});

test('replaying an earlier mission or earlier home visit preserves later choices and enforces the historical chapter roster', () => {
  let store = createFreshCampaignProfileStore('2026-08-04T09:00:00.000Z');
  store = completeMissionsUpTo(store, 'ironbloom', 5);
  store = recordHomeVisitChoice(store, {
    visitId: 'ironbloom-visit-1',
    choiceId: 'hat-clerk',
    choiceSummary: 'Returned hat to clerk',
    storyFlags: { 'ib.v1_hat': 'clerk' },
    timestampIso: '2026-08-04T09:10:00.000Z',
  }).store;
  store = recordHomeVisitChoice(store, {
    visitId: 'ironbloom-visit-2',
    choiceId: 'window-ibis',
    choiceSummary: 'Recruited Ibis and marked proxy stroke',
    storyFlags: { 'ib.v2_ibis': true, 'ib.proxy_mark': true },
    timestampIso: '2026-08-04T09:20:00.000Z',
  }).store;
  store = recordCampaignDiscovery(
    store,
    'ironbloom',
    {
      id: 'ib-ch5-ledger',
      kind: 'archive',
      title: 'Foundry proxy ledger',
      summary: 'Found in mission 5',
      missionId: 'ironbloom-05',
    },
    '2026-08-04T09:25:00.000Z'
  ).store;

  const standingBefore = store.commands.ironbloom;
  assert.equal(standingBefore.earnedPlans.maxYardTier, 3);
  assert.ok(standingBefore.earnedPlans.units.includes('siege'));
  assert.ok(standingBefore.earnedPlans.units.includes('towrig'));
  assert.equal(standingBefore.earnedPlans.doctrines.length, 2);

  // Replaying earlier mission 1 & mission 3 restores exact historical chapter limits
  const ch1Roster = resolvePlaySessionPlans(standingBefore, { kind: 'mission', missionId: 'ironbloom-01' });
  assert.equal(ch1Roster.isReplay, true);
  assert.equal(ch1Roster.chapterIndex, 1);
  assert.equal(ch1Roster.restrictedComparedToStanding, true);
  assert.equal(ch1Roster.activePlans.maxYardTier, 0);
  assert.deepEqual(ch1Roster.activePlans.buildings, []);
  assert.deepEqual(ch1Roster.activePlans.units, []);
  assert.deepEqual(ch1Roster.standingEarnedPlans, standingBefore.earnedPlans);

  const ch3Roster = resolvePlaySessionPlans(standingBefore, { kind: 'mission', missionId: 'ironbloom-03' });
  assert.equal(ch3Roster.isReplay, true);
  assert.equal(ch3Roster.chapterIndex, 3);
  assert.equal(ch3Roster.activePlans.maxYardTier, 2);
  assert.ok(ch3Roster.activePlans.buildings.includes('turret'));
  assert.ok(ch3Roster.activePlans.research.includes('upg_wall_t2'));
  assert.equal(ch3Roster.activePlans.buildings.includes('tech'), false);
  assert.equal(ch3Roster.activePlans.units.includes('siege'), false);
  assert.deepEqual(ch3Roster.activePlans.doctrines, []);

  // Completing a replay of mission 01 never truncates missions 02..05, mission 06 unlock, visit 2, or chapter 6 plans
  const replayMission = recordMissionVictory(store, {
    missionId: 'ironbloom-01',
    durationSec: 390,
    storyFlags: { 'ib.v2_ibis': false },
    timestampIso: '2026-08-04T09:30:00.000Z',
  });
  assert.equal(replayMission.grants.wasAlreadyCompleted, true);
  assert.equal(isPlanGrantDeltaEmpty(replayMission.grants.newlyGrantedPlans), true);
  assert.equal(replayMission.profile.completedMissionIds.length, 5);
  assert.equal(replayMission.profile.unlockedMissionIds.length, 6);
  assert.deepEqual(replayMission.profile.earnedPlans, buildChapterPlansForMission('ironbloom', 6));
  assert.equal(replayMission.profile.homeVisitRecords['ironbloom-visit-2'].choiceId, 'window-ibis');
  assert.equal(replayMission.profile.localStoryFlags['ib.v2_ibis'], true);

  // Replaying earlier home visit 1 uses historical Chapter 1 roster and preserves Visit 2 & Missions 1..5
  const visit1Start = startCampaignRun(replayMission.store, {
    commandId: 'ironbloom',
    kind: 'home_visit',
    scenarioId: 'ironbloom-visit-1',
    runId: 'replay-visit-1',
    timestampIso: '2026-08-04T09:35:00.000Z',
  });
  assert.equal(visit1Start.activeRun.isReplay, true);
  assert.equal(visit1Start.activeRun.chapterIndex, 1);
  assert.deepEqual(visit1Start.activePlans, resolveHistoricalChapterPlans('ironbloom', 1));
  assert.equal(visit1Start.activePlans.maxYardTier, 0);

  const visit1Replay = recordHomeVisitChoice(visit1Start.store, {
    visitId: 'ironbloom-visit-1',
    choiceId: 'hat-kiln',
    storyFlags: { 'ib.v2_ibis': false, 'ib.v1_hat': 'kiln' },
    timestampIso: '2026-08-04T09:40:00.000Z',
  });
  assert.equal(visit1Replay.isReplay, true);
  assert.equal(visit1Replay.historicalChapterIndex, 1);
  assert.deepEqual(visit1Replay.historicalPlans, resolveHomeVisitHistoricalPlans('ironbloom-visit-1').plans);
  assert.equal(visit1Replay.visitRecord.revisitCount, 1);
  assert.deepEqual(visit1Replay.visitRecord.heardChoiceIds, ['hat-clerk', 'hat-kiln']);
  assert.equal(visit1Replay.profile.homeVisitRecords['ironbloom-visit-1'].choiceId, 'hat-clerk');
  assert.equal(visit1Replay.profile.homeVisitRecords['ironbloom-visit-2'].choiceId, 'window-ibis');
  assert.equal(visit1Replay.profile.localStoryFlags['ib.v2_ibis'], true);
  assert.equal(visit1Replay.profile.localStoryFlags['ib.proxy_mark'], true);
  assert.equal(visit1Replay.profile.completedMissionIds.length, 5);
  assert.deepEqual(visit1Replay.profile.earnedPlans, buildChapterPlansForMission('ironbloom', 6));
  assert.equal(visit1Replay.profile.activeRun, null);

  // Declined visit stays archived and revisitable to hear its ending without altering completed missions or later visits
  let gbStore = completeMissionsUpTo(visit1Replay.store, 'glassbone', 1);
  const declined = declineHomeVisit(gbStore, {
    visitId: 'glassbone-visit-1',
    timestampIso: '2026-08-04T10:00:00.000Z',
  });
  assert.equal(declined.visitRecord.state, 'declined');
  assert.equal(declined.visitRecord.archived, true);
  assert.equal(declined.visitRecord.archivedFromDecline, true);
  assert.equal(declined.visitRecord.archiveEndingHeard, false);

  gbStore = completeMissionsUpTo(declined.store, 'glassbone', 5);
  gbStore = recordHomeVisitChoice(gbStore, {
    visitId: 'glassbone-visit-2',
    choiceId: 'gb-archive-mirror',
    timestampIso: '2026-08-04T10:15:00.000Z',
  }).store;

  const revisited = revisitHomeVisit(gbStore, {
    visitId: 'glassbone-visit-1',
    heardChoiceId: 'gb-visit-1-ending',
    archiveItemIds: ['glassbone-visit-1-transcript'],
    timestampIso: '2026-08-04T10:20:00.000Z',
  });
  assert.equal(revisited.isReplay, true);
  assert.equal(revisited.historicalChapterIndex, 1);
  assert.deepEqual(revisited.historicalPlans, resolveHistoricalChapterPlans('glassbone', 1));
  assert.equal(revisited.visitRecord.state, 'declined');
  assert.equal(revisited.visitRecord.archivedFromDecline, true);
  assert.equal(revisited.visitRecord.archiveEndingHeard, true);
  assert.equal(revisited.visitRecord.revisitCount, 1);
  assert.deepEqual(revisited.visitRecord.heardChoiceIds, ['gb-visit-1-ending']);
  assert.equal(revisited.profile.completedMissionIds.length, 5);
  assert.equal(revisited.profile.homeVisitRecords['glassbone-visit-2'].choiceId, 'gb-archive-mirror');
  assert.deepEqual(revisited.profile.earnedPlans, buildChapterPlansForMission('glassbone', 6));
  assert.ok(revisited.profile.archiveItemIds.includes('glassbone-visit-1-transcript'));
});

test('all five commands remain strictly independent including freight cards, command resets, and cross-command guards', () => {
  let store = createFreshCampaignProfileStore('2026-08-05T08:00:00.000Z');
  const expectedFreightByCommand: Readonly<Record<CampaignCommandId, [string, string]>> = {
    ironbloom: ['ironbloom-lift-dies', 'ironbloom-lift-shop'],
    glassbone: ['glassbone-lift-racks', 'glassbone-lift-charts'],
    chitin: ['chitin-lift-long-mother', 'chitin-lift-nursery'],
    aurelia: ['aurelia-lift-pots', 'aurelia-lift-children'],
    rustborn: ['rustborn-lift-school', 'rustborn-lift-kitchen'],
  };

  // Complete entire Ironbloom campaign + freight choice; verify all other 4 commands stay untouched fresh
  store = setCommandDifficulty(store, 'ironbloom', 'hard', '2026-08-05T08:01:00.000Z');
  store = completeMissionsUpTo(store, 'ironbloom', 9);
  store = recordHomeVisitChoice(store, {
    visitId: 'ironbloom-visit-1',
    choiceId: 'hat-clerk',
    timestampIso: '2026-08-05T08:30:00.000Z',
  }).store;
  store = recordCampaignArchiveItems(store, 'ironbloom', ['Apricot Street stamp'], '2026-08-05T08:31:00.000Z').store;

  const lift1 = recordLastFreightCard(store, {
    commandId: 'ironbloom',
    optionId: expectedFreightByCommand.ironbloom[0],
    callsign: 'Forty-Seven',
    timestampIso: '2026-08-05T08:40:00.000Z',
  });
  store = lift1.store;
  assert.equal(lift1.wasReplay, false);
  assert.equal(lift1.card.endingId, CAMPAIGN_ENDING_ID);
  assert.equal(lift1.card.optionId, 'ironbloom-lift-dies');
  assert.equal(lift1.card.callsign, 'Forty-Seven');

  // Replaying the ending listens to the second passenger group while preserving the original recorded choice
  const liftReplay = recordLastFreightCard(store, {
    commandId: 'ironbloom',
    optionId: expectedFreightByCommand.ironbloom[1],
    isReplay: true,
    timestampIso: '2026-08-05T08:45:00.000Z',
  });
  store = liftReplay.store;
  assert.equal(liftReplay.wasReplay, true);
  assert.equal(liftReplay.preservedOriginalChoice, true);
  assert.equal(liftReplay.card.optionId, 'ironbloom-lift-dies');
  assert.equal(liftReplay.card.replayCount, 1);
  assert.deepEqual(liftReplay.card.heardOptionIds, ['ironbloom-lift-dies', 'ironbloom-lift-shop']);

  for (const other of CAMPAIGN_COMMAND_ORDER) {
    if (other === 'ironbloom') continue;
    const p = store.commands[other];
    assert.equal(p.difficulty, 'standard');
    assert.deepEqual(p.completedMissionIds, []);
    assert.deepEqual(p.unlockedMissionIds, [makeMissionId(other, 1)]);
    assert.equal(p.endingUnlocked, false);
    assert.equal(p.chosenLiftOptionId, null);
    assert.equal(p.lastFreightCard, null);
    assert.deepEqual(p.discoveries, []);
    assert.deepEqual(p.archiveItemIds, []);
    for (const vid of Object.keys(p.homeVisitStates) as CampaignHomeVisitId[]) {
      assert.equal(p.homeVisitStates[vid], 'locked');
    }
  }

  // Advance Rustborn independently + verify cross-command guards reject mixed IDs
  store = completeMissionsUpTo(store, 'rustborn', 9);
  store = recordLastFreightCard(store, {
    commandId: 'rustborn',
    optionId: expectedFreightByCommand.rustborn[0],
    timestampIso: '2026-08-05T09:00:00.000Z',
  }).store;

  assert.throws(
    () => recordMissionVictory(store, { commandId: 'glassbone', missionId: 'ironbloom-01' }),
    (err: unknown) => err instanceof CampaignProfileError && err.code === 'COMMAND_MISMATCH'
  );
  assert.throws(
    () => recordHomeVisitChoice(store, { commandId: 'aurelia', visitId: 'ironbloom-visit-1', choiceId: 'bad' }),
    (err: unknown) => err instanceof CampaignProfileError && err.code === 'COMMAND_MISMATCH'
  );
  assert.throws(
    () => recordLastFreightCard(store, { commandId: 'ironbloom', optionId: 'rustborn-lift-school' }),
    (err: unknown) => err instanceof CampaignProfileError && err.code === 'INVALID_FREIGHT_OPTION'
  );

  // Resetting Ironbloom must leave Rustborn (and the other 3 commands) completely intact
  const afterReset = resetCommandProfile(store, 'ironbloom', '2026-08-05T09:10:00.000Z');
  assert.deepEqual(afterReset.commands.ironbloom.completedMissionIds, []);
  assert.equal(afterReset.commands.ironbloom.lastFreightCard, null);
  assert.equal(afterReset.commands.ironbloom.homeVisitStates['ironbloom-visit-1'], 'locked');
  assert.equal(afterReset.commands.rustborn.completedMissionIds.length, 9);
  assert.equal(afterReset.commands.rustborn.chosenLiftOptionId, 'rustborn-lift-school');
  assert.equal(afterReset.lastPlayedCommandId, 'rustborn');

  const summary = summarizeCampaignProfiles(afterReset);
  assert.equal(summary.ironbloom.completedMissions, 0);
  assert.equal(summary.rustborn.completedMissions, 9);
  assert.equal(summary.rustborn.endingCompleted, true);
  assert.equal(summary.rustborn.chosenLiftOptionId, 'rustborn-lift-school');
});

test('campaign profiles stay completely isolated from existing saves, replays, settings, and skirmish unlocks', async () => {
  const ls = createMockWebStorage();
  const legacyAutosave = {
    v: 1,
    savedAt: 1733245000100,
    sim: { v: 1, tick: 240, units: [], buildings: [] },
    matchConfig: { mapId: 'rustbasin', seed: 1337, playerFaction: 'ironbloom' },
    summary: { mapId: 'rustbasin', faction: 'ironbloom', tick: 240, label: 'legacy-skirmish' },
  };
  const slot1Save = {
    v: 1,
    savedAt: 1733245000200,
    sim: { v: 1, tick: 480, units: [], buildings: [] },
    matchConfig: { mapId: 'rustbasin', seed: 2026, playerFaction: 'aurelia' },
    summary: { mapId: 'rustbasin', faction: 'aurelia', tick: 480, label: 'slot-one-skirmish' },
  };
  const preservedUiRecords: Readonly<Record<string, string>> = {
    [SETTINGS_STORAGE_KEY]: JSON.stringify({ masterVol: 0.72, quality: 'high' }),
    [SKIRMISH_SETUP_STORAGE_KEY]: JSON.stringify({ version: 1, mapId: 'rustbasin', players: 2, slots: [] }),
    [MATCH_HISTORY_STORAGE_KEY]: JSON.stringify({
      version: 1,
      totalMatches: 5,
      totalWins: 4,
      byFaction: {},
      byDifficulty: {},
    }),
    [SIEGE_BEST_STORAGE_KEY]: JSON.stringify({
      version: 1,
      overall: { bestScore: 9000, bestWavesCleared: 12, bestSurvivalTimeSec: 600, updatedAt: 10 },
      byKey: {},
    }),
    [GAUNTLET_MEDALS_STORAGE_KEY]: JSON.stringify({ version: 1, byOperation: {}, byKey: {} }),
  };

  ls.setItem(LEGACY_AUTOSAVE_KEY, JSON.stringify(legacyAutosave));
  for (const [k, v] of Object.entries(preservedUiRecords)) ls.setItem(k, v);

  const manager = new StorageManager({ useWorker: false, indexedDB: null, localStorage: ls });
  await manager.init();
  assert.equal((await manager.saveSlot('slot-1', slot1Save)).ok, true);
  const replayBytes = new Uint8Array([0x1f, 0x8b, 8, 0, 9, 8, 7, 6]);
  assert.equal((await manager.saveReplay('skirmish-rep-1', replayBytes, { mapId: 'rustbasin' })).ok, true);

  // Exercise full campaign profile CRUD, corruption recovery, and clearCampaignProfiles()
  const loaded = await manager.loadCampaignProfiles({ nowIso: '2026-08-06T12:00:00.000Z' });
  const progressed = completeMissionsUpTo(loaded.store, 'aurelia', 4);
  assert.equal((await manager.saveCampaignProfiles(progressed, { nowIso: '2026-08-06T12:05:00.000Z' })).ok, true);
  assert.equal(ls.getItem(CAMPAIGN_PROFILE_BACKUP_KEY) !== null, true);
  await manager.clearCampaignProfiles();

  // Verify existing save slots, migrated autosave, replays, and UI skirmish keys are 100% intact
  assert.deepEqual(await manager.loadAutosave(), legacyAutosave);
  assert.deepEqual(await manager.loadSlot('slot-1'), slot1Save);
  assert.deepEqual(await manager.loadReplay('skirmish-rep-1'), replayBytes);
  const slots = await manager.listSlots({ includeEmpty: false });
  assert.deepEqual(
    slots.map((s) => s.slotId),
    ['autosave', 'slot-1']
  );
  for (const [k, expectedVal] of Object.entries(preservedUiRecords)) {
    assert.equal(ls.getItem(k), expectedVal, `Campaign operations must never touch ${k}`);
  }
  manager.destroy();

  // Verify skirmish unlocks and full skirmish roster stay unaffected regardless of campaign state
  assert.equal(DEFAULT_PROGRESSION_POLICY.neverNarrowsSkirmishRoster, true);
  const freshCampaign = createFreshCampaignProfileStore('2026-08-06T12:10:00.000Z');
  assert.deepEqual(freshCampaign.commands.ironbloom.earnedPlans.buildings, []);
  const skirmishSim = new Simulation({ mapId: 'rustbasin', seed: 99, playerFaction: 'ironbloom', enableAI: false });
  assert.equal(Object.keys(FACTIONS).length, 5);
  assert.ok(Object.keys(BUILDINGS).length >= 25);
  assert.ok(Object.keys(UNITS).length >= 18);
  assert.ok(Object.keys(RESEARCH).length >= 15);
  assert.ok(skirmishSim.buildings.some((b) => b.team === 0 && b.type === 'yard'));
  assert.equal(skirmishSim.teams[0].faction, 'ironbloom');
});
