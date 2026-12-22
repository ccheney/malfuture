import { test, expect } from 'vitest';
import { createLegendModels } from '../src/assets/campaign/legends.js';
import { buildShiftBus } from '../src/assets/campaign/shiftBuses.js';
import { Mat4 } from '../src/engine/math.js';
import { composeUnitPart, sampleUnitPose } from '../src/engine/render/unitAnim.js';
import { getUnitSecondaryMotion } from '../src/engine/wave2Renderer.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { timedPictures } from '../src/ui/campaignPictures.js';
import { boardBlink } from '../src/ui/campaignSignals.js';

test('the worker and mechanic retain their rigs in both story outcomes and with the Core', () => {
  const models = createLegendModels();
  for (const who of ['ironbloom', 'rustborn'])
    for (const style of ['first', 'second'])
      for (const core of [0, 1]) {
        const unit = models['legend_' + who + '_' + style + '_' + core];
        const { parts } = unit;
        for (const name of ['body', 'legL', 'legR', 'workerHead', 'workerArmL', 'workerArmR']) {
          const mesh = parts[name].mesh;
          expect(mesh.indices.length).toBeGreaterThan(0);
          expect(mesh.vertices.every(Number.isFinite)).toBe(true);
          expect(mesh.indices.every((i) => i < mesh.vertexCount)).toBe(true);
        }
        expect(Boolean(parts.axleCoil)).toBe(who === 'rustborn');
        expect(parts.workerHead.pivot[1]).toBeGreaterThan(parts.workerArmR.pivot[1]);
      }
});

test('May blinks on her destination board first, followed by Brother, without moving the chassis', () => {
  const u = Object.freeze({ id: 7, type: 'harvester', team: 0, yaw: 0, turretYaw: 0 });
  function light(driver: 'may' | 'brother', t: number, reduced = false) {
    const world = Mat4.create();
    const role = driver + 'Eyes';
    const part = buildShiftBus(driver).parts[role];
    const pose = sampleUnitPose({}, u, t, 0, 0, 1, 0, 'idle', reduced);
    composeUnitPart(
      world,
      Mat4.create(),
      Mat4.create(),
      { role, pivot: part.pivot, vao: null, indexCount: 1, parent: null },
      u,
      pose,
      getUnitSecondaryMotion(u)
    );
    return world;
  }
  expect(light('may', 1.05)[5]).toBeLessThan(0.15);
  expect(light('brother', 1.05)[5]).toBe(1);
  expect(light('brother', 1.66)[5]).toBeLessThan(0.15);
  expect(light('may', 1.66)[5]).toBe(1);
  expect(light('may', 1.05, true)[5]).toBe(1);
  expect(light('may', 1.05)[12]).toBeGreaterThan(0);
  expect(light('brother', 1.66)[12]).toBeLessThan(0);
});

test('the same passengers see May answer in the shared prologue and the Ironbloom story', () => {
  const episode = sceneTrack('of-03-second-circuit');
  const board = timedPictures(episode).find((a) => a.art === 'nine-may')!;
  const words = episode.cues.map((c) => c.text).join(' ');
  expect(words).toMatch(/artificial intelligences behind.*May.*She was the bus.*May blinked back/);
  expect(board.startMs).toBe(episode.cues.find((c) => c.text.includes('route number'))!.startMs);
  expect(boardBlink('nine-may', 7949)).toBe('');
  expect(boardBlink('nine-may', 8070)).toMatch(/^polygon/);
  const convoy = sceneTrack('ironbloom-01');
  const light = timedPictures(convoy).find((x) => x.art === 'shift-answer');
  expect(light?.startMs).toBe(convoy.cues.find((x) => x.text.includes('Two amber lights'))?.startMs);
  expect(boardBlink('shift-answer', 560)).not.toEqual(boardBlink('shift-answer', 4900));
  expect(boardBlink('shift-answer', 1500)).toBe('');
  expect(boardBlink('tack-greeting', 560)).toBe('');
  expect(
    sceneTrack('ironbloom-prologue')
      .cues.map((c) => c.text)
      .join(' ')
  ).toContain('took your mind out of the gate');
  expect(sceneTrack('rustborn-01').cues[0].text).toContain('under a borrowed tow rig');
});
