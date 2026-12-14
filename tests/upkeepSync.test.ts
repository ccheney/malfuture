import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_TICK_HZ } from '../src/game/config.js';
import { PlaybackController } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import {
  asReplaySim,
  computeCheckpointHash,
  connectGuestSimulation,
  createReplayRustbasinOpts,
  recordBareRustbasinReplay,
} from './simBatchHelpers.js';

const billed = { upkeepPerMinute: 217.875, upkeepShortfallSec: 29.9999 };
const zero = { upkeepPerMinute: 0, upkeepShortfallSec: 0 };

function upkeep(sim: Simulation, team = 1) {
  const { upkeepPerMinute, upkeepShortfallSec } = sim.teams[team];
  return { upkeepPerMinute, upkeepShortfallSec };
}

test('upkeep reaches the guest in a binary keyframe and each changed field can independently return to zero', () => {
  const opts = createReplayRustbasinOpts();
  const sim = new Simulation({ ...opts, localTeam: 0 });
  const client = new Simulation({ ...opts, localTeam: 1, isNetClient: true });
  const account = sim.teams[1];
  Object.assign(account, billed);
  const { host, sync } = connectGuestSimulation(sim, client);
  assert.deepEqual(upkeep(client), billed);
  assert.equal(host.stats.keyframesSent, 1);

  account.upkeepPerMinute = 0;
  sync();
  assert.deepEqual(upkeep(client), { ...billed, upkeepPerMinute: 0 });
  account.upkeepShortfallSec = 0;
  sync();
  assert.deepEqual(upkeep(client), zero);
  Object.assign(account, billed);
  sync();
  assert.equal(host.stats.deltasSent, 3);
  assert.deepEqual(upkeep(client), billed);

  const old = sim.packNetSnapshot();
  delete old.teams[1].upkeepPerMinute;
  delete old.teams[1].upkeepShortfallSec;
  assert.ok(client.applyNetSnapshot(old));
  assert.deepEqual(upkeep(client), zero);
});

test('upkeep survives save loading and replay seeks, with safe defaults for missing or invalid values', () => {
  const sim = new Simulation(createReplayRustbasinOpts());
  assert.deepEqual(upkeep(sim), zero);
  Object.assign(sim.teams[1], billed);
  const playback = new PlaybackController(recordBareRustbasinReplay(SIM_TICK_HZ), { sim: asReplaySim(sim) });
  const hash = computeCheckpointHash(sim);
  sim.teams[1].upkeepPerMinute += 0.5;
  assert.notEqual(computeCheckpointHash(sim), hash);
  sim.teams[1].upkeepPerMinute = billed.upkeepPerMinute;
  sim.teams[1].upkeepShortfallSec = 30;
  assert.notEqual(computeCheckpointHash(sim), hash);
  sim.teams[1].upkeepShortfallSec = billed.upkeepShortfallSec;
  assert.equal(playback.seekToTick(SIM_TICK_HZ), SIM_TICK_HZ);
  assert.ok(sim.teams[1].upkeepPerMinute > 0);
  assert.ok(
    sim.teams[1].upkeepShortfallSec < billed.upkeepShortfallSec,
    'the first funded second clears some shortfall'
  );
  assert.equal(playback.seekToTick(0), 0);
  assert.deepEqual(upkeep(sim), billed);
  assert.equal(computeCheckpointHash(sim), hash);

  const saved = JSON.parse(JSON.stringify(sim.serializeState()));
  Object.assign(sim.teams[1], zero);
  assert.ok(sim.restoreState(saved));
  assert.deepEqual(upkeep(sim), billed);
  delete saved.teams[1].upkeepPerMinute;
  delete saved.teams[1].upkeepShortfallSec;
  Object.assign(saved.teams[0], { upkeepPerMinute: -1, upkeepShortfallSec: 997 });
  assert.ok(sim.restoreState(saved));
  assert.deepEqual(upkeep(sim), zero);
  assert.deepEqual(upkeep(sim, 0), { upkeepPerMinute: 0, upkeepShortfallSec: 150 });
});
