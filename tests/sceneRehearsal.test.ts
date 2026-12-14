import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { actorJoints, poseGenesis } from '../src/dev/sandbox/scenes/performer.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { act, currentLine, duration, lines, shotAt, shots } from '../src/dev/sandbox/scenes/hall.js';
import { position, joint } from '../src/engine/animation/rig.js';

test('the acting rig covers every part and samples both performers independently at 24 fps', () => {
  function joints(p: ReturnType<typeof act>) {
    const { base, chest, head, arms } = actorJoints(p);
    // Sample actual landmarks. A skinning matrix transforms the origin at
    // floor level, far from the axis of a rotating shoulder or wrist.
    return [
      base,
      joint(chest, [0, 135, 0]),
      joint(head, [0, 158, 9]),
      ...arms.flatMap((arm, k) => {
        const side = k ? 1 : -1;
        return [
          joint(arm.upper, [side * 22, 111, -4]),
          joint(arm.lower, [side * 32, 88, 2]),
          joint(arm.wrist, [side * 34, 81, 3]),
          joint(arm.curled, [side * 36, 76, 4]),
        ];
      }),
    ];
  }
  for (const actor of [0, 1] as const) {
    let last: ReturnType<typeof joints> | null = null;
    for (let i = 0; i <= duration * 24; i++) {
      const t = i / 24;
      const p = act(t, actor);
      const pose = joints(p);
      assert.equal(pose.length, 11);
      for (const [role, m] of pose.entries()) {
        assert.ok(m.every(Number.isFinite), String(role));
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
  const sampleVertex = (x: number, y: number, z: number) => {
    const src = new Float32Array(VERTEX_STRIDE);
    src.set([x, y, z, 0, 0, 1]);
    return src;
  };
  const face = sampleVertex(1, 151, 9),
    legs = sampleVertex(-9, 4, 1);
  const a = face.slice(),
    b = legs.slice(),
    outFace = face.slice(),
    outLegs = legs.slice();
  function sample(t: number) {
    const pose = act(t, 0);
    poseGenesis(face, outFace, 'body', pose);
    poseGenesis(legs, outLegs, 'body', pose);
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

test('the courier boots follow the feet even when texture UVs happen to look like arm weights', () => {
  const rest = new Float32Array(VERTEX_STRIDE);
  rest.set([11, 10, 0, 0, 1, 0, 1, 1]);
  const boot = rest.slice(),
    foot = rest.slice(),
    pose = act(2.15, 0);
  poseGenesis(rest, boot, 'accessories', pose);
  rest[6] = rest[7] = 0;
  poseGenesis(rest, foot, 'body', pose);
  assert.deepEqual(boot.slice(0, 6), foot.slice(0, 6));
});
