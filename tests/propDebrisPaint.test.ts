import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DISTRICT_STYLE_NEONS, DISTRICT_STYLE_PAINT } from '../src/assets/palette.js';
import { propPaint } from '../src/engine/render/structuralDebris.js';
import type { RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import type { StructuralBreakup } from '../src/game/types.js';

const sim = {
  teams: [{ faction: 'chitin' }, { faction: 'glassbone' }],
  map: {
    props: [
      { id: 7, type: 'habBlock', colorStyle: 4 },
      { id: 8, type: 'hugeTank', colorStyle: -1 },
    ],
  },
} as unknown as RenderSimulationLike;
const fallen = (id: number, type: string) => ({ id, type, prop: true, team: -1 }) as StructuralBreakup;

test('a collapsing city block keeps its district paint instead of the first player colours', () => {
  const paint = propPaint(sim, fallen(7, 'habBlock'));
  assert.deepEqual(paint.primary, DISTRICT_STYLE_PAINT[4].hull);
  assert.deepEqual(paint.secondary, DISTRICT_STYLE_PAINT[4].trim);
});

test('a prop without a district style keeps its own vertex paint', () => {
  assert.ok(propPaint(sim, fallen(8, 'hugeTank')).primary[0] < 0);
  assert.ok(propPaint(sim, fallen(99, 'missing')).primary[0] < 0);
});

test('the wall paint table matches the standing-building shader', () => {
  const glsl = readFileSync(new URL('../src/engine/shaders/propInstanced.vert', import.meta.url), 'utf8');
  const found = [...glsl.matchAll(/hull = vec3\(([^)]+)\); trim = vec3\(([^)]+)\);/g)].map((m) => [
    m[1].split(',').map(Number),
    m[2].split(',').map(Number),
  ]);
  assert.equal(found.length, DISTRICT_STYLE_PAINT.length);
  assert.equal(DISTRICT_STYLE_NEONS.length, DISTRICT_STYLE_PAINT.length);
  for (const { hull, trim } of DISTRICT_STYLE_PAINT) {
    assert.ok(found.some(([h, t]) => String(h) === String(hull) && String(t) === String(trim)));
  }
});
