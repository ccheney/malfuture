import { allowance, playSecond } from './deadWeightMuster.js';
import assert from 'node:assert/strict';
import type { Trial, Orders } from './deadWeightOrders.js';
export * from './deadWeightOrders.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  sanitizeCampaignCommandPayload,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { warScenario, warSlots, warSeed, type WarFlags } from '../src/game/campaign/deadWeight/scenario.js';
import type { CampaignDifficultyId } from '../src/game/campaign/types.js';
import { SIM_DT } from '../src/game/config.js';
import { loadWarMap } from '../src/game/map/campaign/warMap.js';
import { Simulation } from '../src/game/simulation.js';
import type { Field } from '../src/game/sim/operations/types.js';
import { Battle } from '../src/game/sim/operations/war/battle.js';

export function battle(
  code: string,
  difficulty: CampaignDifficultyId = 'standard',
  isNetClient = false,
  seed = 343,
  memories?: WarFlags,
  weatherEnabled = false
): Battle {
  const op = OPERATIONS.find((o) => o.code === code)!;
  const map = loadWarMap(op, seed);
  const sim = new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
    seed,
    enableAI: false,
    slots: warSlots(op),
    campaignScenario: warScenario(op, difficulty, memories),
    weatherEnabled,
    localTeam: 0,
    isNetClient,
  }) as Field;
  return new Battle(sim, op, SIM_DT);
}

export function advance(b: Battle, seconds = SIM_DT): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let tick = 0; tick < ticks && !b.sim.gameOver; tick++) b.sim.step(SIM_DT);
}

export function order(b: Battle, id: string): void {
  assert.ok(b.sim.executeNetCommand(0, 'campaign_field_order', { order: id }), id);
  advance(b);
}

export interface TrialOptions {
  difficulty?: CampaignDifficultyId;
  seed?: number;
  observe?: Orders;
  memories?: WarFlags;
  /** Mission rehearsals use the live weather default unless --clear is specified. */
  weatherEnabled?: boolean;
  /** Simulate closing the game and resuming on another field at each accepted save. */
  onResume?: (id: string, bytes: number) => void;
}

function withResumes(b: Battle, create: () => Battle, onResume: NonNullable<TrialOptions['onResume']>) {
  let pending: { id: string; raw: string } | undefined;
  const restored = new Set<string>();
  const target = (b: Battle) => b.sim as unknown as CampaignCheckpointSimLike;
  function watch(b: Battle) {
    return b.rt.subscribeRuntimeEvents((e) => {
      if (e.kind !== 'checkpoint.requested' || !e.payload.accepted) return;
      const id = e.payload.checkpointId;
      const bundle = captureCampaignCheckpointBundle(target(b), { checkpointId: id });
      pending = { id, raw: serializeCampaignCheckpointBundle(bundle) };
    });
  }
  let stop = watch(b);
  return () => {
    for (let tick = 0; tick < Math.round(1 / SIM_DT) && !b.sim.gameOver; tick++) {
      b.sim.step(SIM_DT);
      if (!pending) continue;
      const { id, raw } = pending;
      pending = undefined;
      stop();
      assert.ok(!restored.has(id), 'Repeated checkpoint after reload ' + id);
      restored.add(id);
      const fresh = create();
      const result = restoreCampaignCheckpointBundle(target(fresh), raw, { expectedMissionId: b.op.id });
      if (!result.ok) throw new Error(id + ' failed to resume ' + result.message);
      const loaded = new Battle(fresh.sim, b.op, SIM_DT);
      assert.equal(loaded.sim.tick, b.sim.tick, id + ' tick');
      assert.equal(loaded.sim._debrisSeq, b.sim._debrisSeq, id + ' next wreck');
      assert.equal(loaded.flag('saved'), b.flag('saved'), id + ' checkpoint');
      assert.equal(loaded.rt.difficulty, b.rt.difficulty, id + ' difficulty');
      assert.ok(!loaded.flag('issued'), id + ' stale order');
      assert.equal(loaded.flag('revision'), b.flag('revision'), id + ' campaign');
      assert.deepEqual(fieldReport(loaded.rt), fieldReport(b.rt), id + ' report');
      assert.equal(loaded.player.alloy, b.player.alloy, id + ' balance');
      assert.deepEqual(loaded.sim.map.cornerHeights, b.sim.map.cornerHeights, id + ' contours');
      assert.deepEqual(loaded.sim.map.craterDepth, b.sim.map.craterDepth, id + ' impacts');
      assert.deepEqual(loaded.sim.map.walkGrid, b.sim.map.walkGrid, id + ' movement');
      assert.deepEqual(loaded.sim.map.buildGrid, b.sim.map.buildGrid, id + ' foundations');
      for (const site of b.buildings) {
        if (site.hp <= 0) continue;
        const restoredSite = loaded.sim.buildingById.get(site.id);
        assert.equal(restoredSite?.corrosionStacks ?? 0, site.corrosionStacks ?? 0, id + ' corrosion');
        assert.equal(restoredSite?.corrosionTimer ?? 0, site.corrosionTimer ?? 0, id + ' corrosion time');
      }
      b = loaded;
      stop = watch(b);
      onResume(id, Buffer.byteLength(raw));
    }
    return b;
  };
}

/** Headless rehearsal through live commands, campaign fog, the real
 * economy and fixed simulation ticks. Test pilots decide once a second. */
export function runTrial(code: string, trial: Trial, options: TrialOptions = {}): Battle {
  const op = OPERATIONS.find((o) => o.code === code);
  if (!op) throw new Error('Unknown campaign chapter ' + code);
  const create = () =>
    battle(
      code,
      options.difficulty,
      false,
      options.seed ?? warSeed(op.id),
      options.memories,
      options.weatherEnabled ?? true
    );
  let b = create();
  const resume = options.onResume ? withResumes(b, create, options.onResume) : undefined;
  for (let time = 1; time <= trial.timeout + allowance(b) && !b.ended && !b.sim.gameOver; time++) {
    if (resume) b = resume();
    else advance(b, 1);
    options.observe?.(b, time);
    if (b.ended || b.sim.gameOver) break;
    for (const { id: order } of fieldReport(b.rt)?.actions ?? []) {
      assert.ok(sanitizeCampaignCommandPayload('campaign_field_order', { order }).ok, code + ' illegal order ' + order);
    }
    playSecond(b, trial, time);
  }
  return b;
}
