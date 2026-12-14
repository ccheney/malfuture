import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildEchoRig, echoJoints, poseFace, poseLegs } from '../src/assets/characters/echoRig.js';
import { act, currentLine, duration, lines, shotAt, shots } from '../src/dev/sandbox/scenes/hall.js';
import { position } from '../src/engine/animation/rig.js';

test('the acting rig covers every part and samples both performers independently at 24 fps', () => {
  const { meshes } = buildEchoRig();
  const roles = Object.keys(meshes).sort();
  for (const actor of [0, 1] as const) {
    let last: ReturnType<typeof echoJoints> | null = null;
    for (let i = 0; i <= duration * 24; i++) {
      const t = i / 24;
      const p = act(t, actor);
      const pose = echoJoints(p);
      assert.deepEqual(Object.keys(pose).sort(), roles);
      for (const [role, m] of Object.entries(pose)) {
        assert.ok(m.every(Number.isFinite), role);
        if (last) {
          const before = position(last[role]),
            after = position(m);
          const jump = Math.hypot(...after.map((n, j) => n - before[j]));
          assert.ok(jump < 1.6, role + ' jumps ' + jump + ' at ' + t);
        }
      }
      assert.ok(p.jaw >= 0 && p.jaw <= 1 && p.blink >= 0 && p.blink <= 1);
      assert.equal(Math.sign(p.x), actor === 0 ? -1 : 1);
      last = pose;
    }
  }
  assert.ok(act(1.67, 0).jaw > act(1.67, 1).jaw);
  assert.ok(act(9.53, 1).jaw > act(9.53, 0).jaw);
  assert.ok(act(19.7, 0).shock > act(11.5, 0).shock);
});

test('a backward seek restores the exact same face, foot contacts and camera without modifying the bind pose', () => {
  const rig = buildEchoRig();
  const face = rig.meshes.face.vertices,
    legs = rig.meshes.legs.vertices;
  const a = face.slice(),
    b = legs.slice(),
    outFace = face.slice(),
    outLegs = legs.slice();
  function sample(t: number) {
    const pose = act(t, 0);
    poseFace(face, outFace, rig.regions, pose);
    poseLegs(legs, outLegs, pose);
    assert.ok(outFace.every(Number.isFinite) && outLegs.every(Number.isFinite));
    return { face: outFace.slice(), legs: outLegs.slice(), shot: shotAt(t) };
  }
  const first = sample(0.83),
    second = sample(19.95);
  assert.notDeepEqual(first.face, second.face);
  assert.notDeepEqual(first.legs, second.legs);
  assert.deepEqual(sample(0.83), first);
  assert.deepEqual(a, face);
  assert.deepEqual(b, legs);
});

test('every transcript line maps to a seek point, with a steady wide camera and silent holds', () => {
  for (const line of lines) {
    assert.equal(currentLine(line.start), line);
    assert.ok(line.end > line.start && line.end <= duration);
    assert.ok(line.stress.every((s) => s >= 0 && s <= line.end - line.start));
  }
  assert.equal(currentLine(0), undefined);
  assert.equal(currentLine(duration), undefined);
  assert.equal(currentLine(2.65)?.actor, 1);
  for (const shot of shots) assert.deepEqual(shotAt(shot.at, true), shotAt(0, true));
});
