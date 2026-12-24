import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Camera } from '../src/engine/camera.js';
import { Mat4, SeededRNG } from '../src/engine/math.js';
import { CasterView, ClipPlanes, ColumnTest, packVisibleProps, propColumn } from '../src/engine/render/propCulling.js';
import type { PropBatch } from '../src/engine/render/programsAndBuffers.js';

test('camera clipping retains shadow casters, overlaps and instance order, including across camera changes', () => {
  const matrix = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  const camera = new ClipPlanes();
  const light = new ClipPlanes();
  assert.equal(camera.update(matrix), true);
  assert.equal(camera.update(matrix), false);
  matrix[12] = -6;
  light.update(matrix);
  const casters = new CasterView(camera, light);
  casters.update([0, 1, 0], false);
  const data = new Float32Array([6, 11, 0, 1.4, -3, 5.1, 0].flatMap((x, i) => [x, 0, 0, i === 6 ? 0 : 1, 0, 0, 0, i]));
  const batch = {
    column: { radius: 0.5, low: -0.5, high: 0.5 },
    chunks: [{ bitLo: 1, bitHi: 0, data }],
    instData: new Float32Array(data.length),
    _dirty: false,
  } as unknown as PropBatch;
  const pack = () => packVisibleProps(batch, { camera, casters }, 1, 0, 1, 0, true);
  const ids = () => Array.from({ length: batch.visibleCount }, (_, i) => batch.instData[i * 8 + 7]);
  assert.ok(pack());
  assert.deepEqual(ids(), [2, 3, 0, 5]);
  assert.equal(batch.camVisibleCount, 2);
  assert.equal(pack(), false);
  camera.update(matrix);
  assert.ok(pack());
  assert.deepEqual(ids(), [0, 5]);
  assert.equal(batch.camVisibleCount, 2);
  assert.equal(packVisibleProps(batch, undefined, 1, 0, 1, 0, true), true);
  assert.deepEqual(ids(), [0, 1, 2, 3, 4, 5]);
});

test('prop uploads reuse a resident tail, bound changed rows and invalidate hidden edits', () => {
  const chunk = (bitLo: number, bitHi: number, ...ids: number[]) => ({
    bitLo,
    bitHi,
    data: new Float32Array(ids.flatMap((id) => [id, -0, 0, 1, 0, 0, 0, id])),
  });
  const high = 0x80000000;
  const chunks = [chunk(high, 0, 11, 12, 13), chunk(0, 1, 21), chunk(0, high, 31)];
  const batch = { chunks, instData: new Float32Array(40), visibleCount: 0, _dirty: true } as unknown as PropBatch;
  const gpu = new Float32Array(40);
  const pack = (lo: number, hi: number, shadowHi: number, expected: number[], camera: number) => {
    const upload = packVisibleProps(batch, undefined, lo, hi, high, shadowHi | hi, true);
    batch._dirty = false;
    const { uploadStart, uploadEnd } = batch.visibility!;
    if (upload) gpu.set(batch.instData.subarray(uploadStart, uploadEnd), uploadStart);
    assert.equal(batch.camVisibleCount, camera);
    assert.equal(batch.visibleCount, expected.length);
    assert.deepEqual(
      Array.from({ length: expected.length }, (_, i) => gpu[i * 8 + 7]),
      expected
    );
    assert.deepEqual(gpu.slice(0, expected.length * 8), batch.instData.slice(0, expected.length * 8));
    return upload ? [uploadStart, uploadEnd] : null;
  };
  assert.deepEqual(pack(high, 0, 1, [11, 12, 13, 21], 3), [0, 32]);
  assert.deepEqual(pack(high, 0, high | 1, [11, 12, 13, 21, 31], 3), [32, 40]);
  assert.equal(pack(high, 0, 1, [11, 12, 13, 21], 3), null);
  assert.equal(pack(high, 0, high | 1, [11, 12, 13, 21, 31], 3), null);
  assert.deepEqual(pack(0, 1, high, [21, 11, 12, 13, 31], 1), [0, 32]);
  assert.equal(pack(0, 1, 0, [21, 11, 12, 13], 1), null);
  chunks[2].data[1] = 9;
  batch._dirty = true;
  pack(0, 1, 0, [21, 11, 12, 13], 1);
  assert.deepEqual(pack(0, 1, high, [21, 11, 12, 13, 31], 1), [32, 40]);
  assert.equal(gpu[33], 9);
  chunks[0].data[11] = 0;
  batch._dirty = true;
  pack(0, 1, high, [21, 11, 13, 31], 1);
  assert.equal(packVisibleProps(batch, undefined, 0, 0, 0, 0, false), false);
  assert.equal(batch.visibleCount, 0);
  assert.equal(packVisibleProps(batch, undefined, 0, 0, 0, 0, false), false);
  assert.equal(pack(0, 1, high, [21, 11, 13, 31], 1), null);
});

test('a prop column holds every pose the shaders can give it, and is missing without vertex data', () => {
  const part = { vao: null, indexCount: 3 };
  assert.equal(propColumn([part], 1), undefined);
  const rng = new SeededRNG(75);
  for (let i = 0; i < 400; i++) {
    const spin = i % 8;
    const vertex = new Float32Array(14);
    vertex.set([rng.range(-6, 6), rng.range(-2, 20), rng.range(-6, 6)]);
    vertex[6] = rng.range(-5, 5);
    vertex[7] = rng.range(-5, 15);
    vertex[12] = spin * 10;
    const [x, y, z] = vertex;
    const px = vertex[6];
    const py = vertex[7];
    const heightScale = i % 2 ? 1.18 : 1;
    const column = propColumn([{ ...part, vertices: vertex }], heightScale)!;
    for (let pose = 0; pose < 60; pose++) {
      const c = Math.cos(pose / 9.5);
      const s = Math.sin(pose / 9.5);
      let at = [x, y, z];
      if (spin === 5) at = [x, y + 0.071 * s, z];
      else if (spin === 2 || spin === 3) at = [px + (x - px) * c + (z - py) * s, y, py - (x - px) * s + (z - py) * c];
      else if (spin) at = [px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c, z];
      const slack = 1e-5;
      assert.ok(Math.hypot(at[0], at[2]) <= column.radius + slack, `spin ${spin} reaches sideways`);
      assert.ok(at[1] * heightScale <= column.high + slack, `spin ${spin} reaches up`);
      assert.ok(at[1] * heightScale >= column.low - slack, `spin ${spin} reaches down`);
    }
  }
});

test('a caster is skipped only when no point of its shadow is on screen, and never for a kept shadow map', () => {
  const rng = new SeededRNG(616);
  const everywhere = Mat4.ortho(Mat4.create(), -900, 900, -900, 900, -900, 900);
  const clip = [0, 0, 0, 0];
  const onCamera = new ColumnTest();
  let kept = 0;
  let skipped = 0;
  let columnsSkipped = 0;
  for (let view = 0; view < 60; view++) {
    const camera = new Camera({
      targetX: rng.range(20, 360),
      targetZ: rng.range(20, 360),
      height: rng.range(20, 104),
      yawDeg: rng.range(0, 360),
      aspect: rng.range(1.2, 3.6),
    });
    const m = camera.viewProj;
    const seen = new ClipPlanes();
    seen.update(m);
    const light = new ClipPlanes();
    light.update(everywhere);
    const casters = new CasterView(seen, light);
    const sun = [rng.range(-0.9, 0.9), rng.range(0.32, 1), rng.range(-0.9, 0.9)];
    assert.equal(casters.update(sun, true), true);
    assert.equal(casters.update(sun, true), false);
    const isSeen = (px: number, py: number, pz: number) => {
      for (let r = 0; r < 4; r++) clip[r] = m[r] * px + m[r + 4] * py + m[r + 8] * pz + m[r + 12];
      return clip[3] > 0 && clip.slice(0, 3).every((v) => Math.abs(v) <= clip[3]);
    };
    const column = { radius: rng.range(0.2, 6), low: rng.range(-2, 0), high: rng.range(0.2, 26) };
    onCamera.aim(seen, column, 0.05);
    casters.aim(column, 0.05);
    for (let i = 0; i < 400; i++) {
      const x = camera.targetX + rng.range(-220, 220);
      const y = rng.range(-1, 6);
      const z = camera.targetZ + rng.range(-220, 220);
      const scale = rng.range(0.4, 1.6);
      const drawn = onCamera.hits(x, y, z, scale);
      const shades = casters.hits(x, y, z, scale);
      assert.ok(shades || !drawn, 'whatever is on screen can also cast onto it');
      for (let point = 0; !drawn && point < 24; point++) {
        const turn = rng.range(0, Math.PI * 2);
        const reach = column.radius * scale;
        const py = y + scale * (point % 2 ? column.high : column.low);
        assert.ok(
          !isSeen(x + reach * Math.cos(turn), py, z + reach * Math.sin(turn)),
          `column ${x}, ${y}, ${z} is seen`
        );
      }
      if (shades) continue;
      columnsSkipped++;
      for (let ray = 0; ray < 40; ray++) {
        const turn = rng.range(0, Math.PI * 2);
        const top = y + scale * (ray % 2 ? rng.range(column.low, column.high) : ray % 4 ? column.high : column.low);
        const fall = rng.range(0, Math.max(0, top + 4)) / sun[1];
        const px = x + column.radius * scale * Math.cos(turn) - sun[0] * fall;
        const pz = z + column.radius * scale * Math.sin(turn) - sun[2] * fall;
        assert.ok(!isSeen(px, top - sun[1] * fall, pz), `column ${x}, ${y}, ${z} x${scale} shades the view`);
      }
    }
    for (let i = 0; i < 400; i++) {
      const x = camera.targetX + rng.range(-220, 220);
      const y = rng.range(-3, 40);
      const z = camera.targetZ + rng.range(-220, 220);
      const radius = rng.range(0.1, 14);
      if (casters.intersects(x, y, z, radius)) {
        kept++;
        continue;
      }
      skipped++;
      for (let ray = 0; ray < 40; ray++) {
        // From any point of the caster, along the light, down to below the lowest ground.
        const u = rng.range(-1, 1);
        const turn = rng.range(0, Math.PI * 2);
        const ring = Math.sqrt(1 - u * u) * radius;
        const top = y + u * radius;
        const fall = rng.range(0, Math.max(0, top + 4)) / sun[1];
        const px = x + ring * Math.cos(turn) - sun[0] * fall;
        const py = top - sun[1] * fall;
        const pz = z + ring * Math.sin(turn) - sun[2] * fall;
        assert.ok(!isSeen(px, py, pz), `caster ${x}, ${y}, ${z} r${radius} shades ${px}, ${py}, ${pz}`);
      }
    }
    assert.equal(casters.update(sun, false), true);
    assert.ok(casters.intersects(camera.targetX + 500, 5, camera.targetZ, 1));
    casters.aim(column, 0.05);
    assert.ok(casters.hits(camera.targetX + 500, 5, camera.targetZ, 1));
  }
  assert.ok(kept > 2000 && skipped > 2000, `${kept} kept, ${skipped} skipped`);
  assert.ok(columnsSkipped > 2000 && columnsSkipped < 22_000, `${columnsSkipped} columns skipped`);
});
