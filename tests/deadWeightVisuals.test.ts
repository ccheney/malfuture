import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { setImpactFrameReducedMotion } from '../src/engine/render/postProcess.js';
import type {
  CameraLike,
  CullBounds,
  RendererContext,
  RenderSimulationLike,
} from '../src/engine/render/programsAndBuffers.js';
import { drawWarVisuals } from '../src/engine/render/warVisuals.js';
import type { WarVisual } from '../src/game/campaign/deadWeight/visuals.js';

function field(input: readonly WarVisual[] | string, visible = (x: number) => x >= 0, seconds = 4, reduced = false) {
  const lines: number[][] = [];
  const beams: number[][] = [];
  const ctx = {
    _isWorldVisible: (_: unknown, x: number) => visible(x),
    _pushGroundLine: (...args: number[]) => lines.push(args),
    _pushTaperedBeam: (...args: number[]) => beams.push(args),
    sampleTerrainHeight: () => 1,
  } as unknown as RendererContext;
  if (reduced) setImpactFrameReducedMotion(ctx, true);
  const flags = Object.freeze({ 'dw:visuals': typeof input === 'string' ? input : JSON.stringify(input) });
  const sim = Object.freeze({
    time: seconds,
    campaignRuntime: Object.freeze({ getFlag: (key: keyof typeof flags) => flags[key] }),
  }) as unknown as RenderSimulationLike;
  drawWarVisuals(ctx, sim, {} as CameraLike, { minX: 0, maxX: 180, minZ: 0, maxZ: 180 } as CullBounds);
  return { lines, beams };
}
const trace = { x: 12, z: 24, tx: 64, tz: 24, active: true, progress: 0.5 };
test('campaign warnings show the local danger without identifying a concealed gun', () => {
  const laser: WarVisual = { kind: 'laser', ...trace, radius: 3.25 };
  const open = field([laser]);
  assert.ok(open.beams.length > 10 && open.lines.length > 20);
  const local = field([laser], (x) => x > 44);
  assert.deepEqual(local.lines, open.lines);
  assert.equal(local.beams.length, 0);
  assert.deepEqual(
    field([laser], (x) => x < 42),
    { lines: [], beams: [] }
  );
  const behindCover = field([laser], (x) => x < 25 || x > 48);
  assert.ok(behindCover.beams.length < open.beams.length);
  assert.ok(behindCover.beams.every(([x, , , end]) => x > 48 || end < 25));
});

test('visible track can span fog but only a visible load depresses its rails', () => {
  const rail: WarVisual = { kind: 'rail', ...trace };
  const hidden = (x: number) => x < 36 || x > 40;
  const empty = { ...rail, active: false };
  const parked = field([empty], hidden);
  assert.ok(parked.lines.length > 20);
  assert.deepEqual(field([rail], hidden), parked);
  const lowestRail = (v: WarVisual) =>
    Math.min(
      ...field([v])
        .lines.filter((row) => row[6] === 0.139)
        .map((row) => row[1])
    );
  assert.ok(lowestRail(empty) - lowestRail(rail) > 0.35);
});

test('malformed and stale telemetry is ignored, and static hazard markings respect reduced motion', () => {
  for (const bad of [
    '{',
    '[null]',
    '[]',
    '{}',
    '[{"kind":"constructor","x":1,"z":2}]',
    '[{"kind":"rail","x":2,"z":3,"tx":12}]',
  ]) {
    assert.deepEqual(field(bad), { lines: [], beams: [] });
  }
  const burst: WarVisual = { kind: 'burrow', x: 19, z: 42, progress: 0.6, radius: 7 };
  const rift = field([burst], undefined, 13, true);
  assert.ok(rift.beams.length && rift.lines.length);
  assert.deepEqual(rift, field([burst], undefined, 45, true));
  assert.notDeepEqual(rift, field([burst], undefined, 45, false));
  assert.deepEqual(
    field([burst], () => false),
    { lines: [], beams: [] }
  );
});

test('shell tracers climb, descend and cannot trace through a hidden tile', () => {
  const round: WarVisual = { ...trace, kind: 'shell', radius: 5 };
  const at = (progress: number) => field([{ ...round, progress }]).beams[0];
  const launch = at(0.1),
    top = at(0.5),
    arrival = at(0.95);
  assert.ok(launch[0] < top[0] && top[0] < arrival[0]);
  assert.ok(launch[1] < top[1] && top[1] > arrival[1]);
  assert.ok(field([round], (x) => x < 23 || x > 50).beams.every(([x, , , end]) => x > 50 || end < 23));
});
