// A replay seek restores a keyframe and plays on. The match must then be exactly the one that was
// recorded, so these tests compare the complete state with a simulation that never seeked.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { WORLD_SIZE } from '../src/engine/math.js';
import { FACTION_ORDER, SIM_DT } from '../src/game/config.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import type { WonderAttempt } from '../src/game/ai/wonderCapture.js';
import { decodeKeyframe, encodeKeyframe, indexKeyframeBase } from '../src/game/sim/keyframeCodec.js';
import type { GameModeId } from '../src/game/types.js';
import { asReplaySim } from './simBatchHelpers.js';
import { diffSimState } from './simStateCompare.js';

/** An all-AI match with a battle in the middle from the first second. */
function createBattle(gameMode: GameModeId, players: number, mapId: string): Simulation {
  const sim = new Simulation({
    mapId,
    seed: 1337 + players,
    gameMode,
    enableAI: true,
    localTeam: -1,
    procedural: { players },
    slots: Array.from({ length: players }, (_, i) => ({
      faction: FACTION_ORDER[i % FACTION_ORDER.length],
      allianceTeam: i + 1,
      isHuman: false,
      difficulty: 'brutal',
    })),
  });
  const middle = WORLD_SIZE / 2;
  for (let team = 0; team < sim.teams.length; team++) {
    const angle = (team * Math.PI * 2) / sim.teams.length;
    const ids: number[] = [];
    for (const [i, type] of ['tank', 'rocket', 'siege', 'gunship', 'droid', 'logistics'].entries()) {
      const unit = sim.spawnUnit(team, type, middle + 30 * Math.cos(angle) + i * 2, middle + 30 * Math.sin(angle));
      if (unit) ids.push(unit.id);
    }
    sim.issueMove(ids, middle, middle, { attackMove: true });
  }
  return sim;
}

function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

const MATCHES: Array<[GameModeId, number, string]> = [
  ['skirmish', 2, 'rustbasin'],
  ['skirmish', 6, 'helios_commons'],
  ['siege_protocol', 2, 'bastion_caldera'],
  ['monolith_siege', 3, 'iron_bastion'],
  ['nomadic_mcv', 5, 'caravan_wastes'],
  ['superweapon_race', 4, 'rustbasin'],
  ['tactical_gauntlet', 2, 'gauntlet_cryo_pass'],
];

/** Uneven, so that restores land before, on and after the systems that run every 2, 5, 10 or 20 ticks. */
const RESTORE_AT = [1, 34, 333, 600];
const LAST_TICK = 900;

for (const [mode, players, mapId] of MATCHES) {
  test(`restoring a keyframe does not change a ${players}-team ${mode} match`, () => {
    const straight = createBattle(mode, players, mapId);
    const seeked = createBattle(mode, players, mapId);
    const base = finish(indexKeyframeBase(seeked.captureKeyframe()));
    const same = (when: string) => {
      assert.deepEqual(diffSimState(straight, seeked), [], when);
      assert.equal(computeSimCheckpointHash(asReplaySim(seeked)), computeSimCheckpointHash(asReplaySim(straight)));
    };
    let restored = 0;
    while (straight.tick < LAST_TICK && !straight.gameOver) {
      straight.step(SIM_DT);
      seeked.step(SIM_DT);
      const tick = straight.tick;
      if (RESTORE_AT.includes(tick)) {
        const keyframe = seeked.captureKeyframe();
        // Leave traces of a future that the restore has to undo.
        for (let i = 0; i < 60; i++) seeked.step(SIM_DT);
        // Playback packs its keyframes against the one of tick 0.
        const packed = tick % 2 === 0;
        const unpacked = packed ? decodeKeyframe(finish(encodeKeyframe(keyframe, base)), base) : keyframe;
        assert.equal(seeked.restoreKeyframe(unpacked), true);
        restored = tick;
        same(`right after restoring tick ${tick}`);
      } else if (restored && (tick - restored <= 2 || (tick - restored) % 130 === 0)) {
        same(`${tick - restored} ticks after restoring tick ${restored}`);
      }
    }
    same('at the end');
    assert.ok(restored >= 333, `the match lasts long enough: ${restored}`);
  });
}

test('a keyframe carries what a commander noted about capturing a Wonder', () => {
  const sim = createBattle('skirmish', 2, 'rustbasin');
  const unit = sim.units[0];
  const goal = { x: 10, z: 20 };
  unit.moveGoal = goal;
  sim.teams[1]._wonderAttempt = { targetId: 7, runnerId: unit.id, goal };
  const keyframe = sim.captureKeyframe();
  sim.teams[1]._wonderAttempt = undefined;
  sim.restoreKeyframe(keyframe);
  const attempt = sim.teams[1]._wonderAttempt as WonderAttempt | undefined;
  assert.equal(attempt?.targetId, 7);
  // The commander tells its own move orders apart by identity.
  assert.equal(attempt?.goal, sim.unitById.get(unit.id)?.moveGoal);
});
