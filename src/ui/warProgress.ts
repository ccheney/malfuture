import { isSessionOnlyCampaignStorage, type StorageManager } from '../game/storageManager.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  verifyCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../game/campaign/checkpoints.js';
import {
  createFreshCampaignProfileStore,
  startCampaignRun,
  updateActiveRunCheckpoint,
  type CampaignProfileStore,
} from '../game/campaign/profiles.js';
import {
  openWarStore,
  readTransientCampaign,
  writeTransientCampaign,
  clearTransientCampaign,
  mustPreserveCampaign,
  chooseWarHome,
  recordWarVictory,
} from '../game/campaign/deadWeight/records.js';
import type { WarHomeChoice } from '../game/campaign/deadWeight/preparations.js';
import type { WarOperation, Plan } from '../game/campaign/deadWeight/book.js';
import { FIELD_REVISION, type WarFlags } from '../game/campaign/deadWeight/scenario.js';
import type { CampaignHomeVisitId } from '../game/campaign/types.js';
import type { CampaignLiveSimHandle } from './campaignSession.js';
import type { CampaignLaunchRequest } from './frontCampaign.js';

const timestamp = () => new Date().toISOString();
const checkpointSim = (sim: CampaignLiveSimHandle) => sim as unknown as CampaignCheckpointSimLike;

// Enqueue immutable snapshots in issue order. A slow checkpoint write must
// never overwrite a later victory, and the desk waits on the same queue.
export class WarProgress {
  readonly storage: StorageManager;
  private pending: Promise<void> = Promise.resolve();
  private store?: CampaignProfileStore;
  private persisted?: CampaignProfileStore;
  private safety = false;
  private memoryOnly = false;
  private bundle?: string;
  private stop?: () => void;
  constructor(manager: StorageManager) {
    this.storage = manager;
  }
  get temporary() {
    return this.safety || this.memoryOnly;
  }
  get canRetry() {
    return Boolean(this.bundle);
  }
  async flush() {
    await this.pending;
  }
  async load() {
    this.close();
    await this.flush();
    this.safety = false;
    this.persisted = undefined;
    try {
      const loaded = await this.storage.loadCampaignProfiles({ markInterruptedRuns: false });
      this.safety = mustPreserveCampaign(loaded);
      // Memory accepts normal writes and can resume in this session, but
      // closing the game still discards it.
      this.memoryOnly = isSessionOnlyCampaignStorage(loaded.backend);
      const base = openWarStore(loaded.store);
      this.persisted = this.safety ? undefined : base;
      this.store = readTransientCampaign(this.storage, this.persisted) ?? base;
    } catch {
      this.safety = true;
      this.store = openWarStore(readTransientCampaign(this.storage) ?? createFreshCampaignProfileStore(timestamp()));
    }
    return this.store;
  }
  private commit(store: CampaignProfileStore) {
    this.store = store;
    this.pending = this.pending.then(async () => {
      if (!this.safety) {
        try {
          const saved = await this.storage.saveCampaignProfiles(store, { nowIso: timestamp() });
          if (saved.ok) {
            this.persisted = store;
            clearTransientCampaign(this.storage, store);
            return;
          }
        } catch {
          /* Keep the full playable record in the current session. */
        }
        this.safety = true;
      }
      writeTransientCampaign(this.storage, store, this.persisted);
    });
  }
  prepare(id: CampaignHomeVisitId, choice: WarHomeChoice) {
    if (this.store) this.commit(chooseWarHome(this.store, id, choice, timestamp()));
  }
  restore(sim: CampaignLiveSimHandle, request: CampaignLaunchRequest) {
    const run = this.store?.commands[request.commandId].activeRun;
    if (request.mode !== 'resume_checkpoint' || run?.scenarioId !== request.scenarioId || !run.checkpointBundle)
      return false;
    const verified = verifyCampaignCheckpointBundle(run.checkpointBundle, request.scenarioId);
    if (
      !verified.ok ||
      verified.bundle.commandId !== request.commandId ||
      verified.bundle.checkpointId !== request.checkpoint?.checkpointId ||
      verified.bundle.payload.runtimeState.flags['dw:revision'] !== FIELD_REVISION ||
      verified.bundle.payload.runtimeState.difficulty !== request.difficulty ||
      Boolean(request.warFork) !== Boolean(run.warFork)
    )
      return false;
    const result = restoreCampaignCheckpointBundle(checkpointSim(sim), verified.bundle, {
      expectedMissionId: request.scenarioId,
    });
    if (!result.ok) return false;
    this.bundle = run.checkpointBundle;
    return true;
  }
  retry(sim: CampaignLiveSimHandle, op: WarOperation) {
    if (!this.bundle) return false;
    return restoreCampaignCheckpointBundle(checkpointSim(sim), this.bundle, { expectedMissionId: op.id, isRetry: true })
      .ok;
  }
  watch(
    sim: CampaignLiveSimHandle,
    request: CampaignLaunchRequest,
    restored: boolean,
    onCheckpoint?: (id: string, durable: boolean) => void
  ) {
    this.stop?.();
    if (!this.store || !sim.campaignRuntime) return;
    if (!restored) {
      const started = startCampaignRun(this.store, {
        commandId: request.commandId,
        kind: request.kind,
        scenarioId: request.scenarioId,
        runId: request.scenarioId + '-' + Date.now().toString(36),
        difficulty: request.difficulty,
        timestampIso: timestamp(),
        warFork: request.warFork,
      });
      this.commit(started.store);
    }
    const rt = sim.campaignRuntime;
    this.stop = rt.subscribeRuntimeEvents((e) => {
      if (!this.store || e.kind !== 'checkpoint.requested' || !e.payload.accepted) return;
      const cp = rt.getState().checkpoints.find((c) => c.checkpointId === e.payload.checkpointId);
      if (!cp) return;
      const save = captureCampaignCheckpointBundle(checkpointSim(sim), { checkpointId: cp.checkpointId });
      const bundle = serializeCampaignCheckpointBundle(save);
      this.bundle = bundle;
      this.commit(updateActiveRunCheckpoint(this.store, request.commandId, cp, timestamp(), bundle));
      // Only announce an accepted checkpoint after its write finishes. A
      // teardown, retry or newer checkpoint supersedes this notification.
      if (onCheckpoint) {
        const watch = this.stop;
        void this.pending.then(() => {
          if (this.stop === watch && this.bundle === bundle) onCheckpoint(cp.checkpointId, !this.temporary);
        });
      }
    });
  }
  victory(op: WarOperation, req: CampaignLaunchRequest, plan: Plan, flags: WarFlags, seconds: number) {
    if (!this.store) return;
    const prior = this.store.commands[op.commandId].legendMemento;
    const won = recordWarVictory(this.store, {
      missionId: op.id,
      commandId: op.commandId,
      difficulty: req.difficulty,
      durationSec: Math.round(seconds),
      storyFlags: flags,
      timestampIso: timestamp(),
      fork: req.warFork,
      ending: op.index === 9 ? plan : undefined,
    });
    this.commit(won.store);
    this.stop?.();
    if (op.index === 9 && !prior) return won.store.commands[op.commandId].legendMemento;
  }
  close() {
    this.stop?.();
    this.stop = undefined;
    this.bundle = undefined;
  }
}
