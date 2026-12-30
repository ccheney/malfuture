import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { BRIDGE_SOLID_SURFACE } from '../src/game/map/bridgeGeometry.js';
import { HUDController, getOrderPathPoints, type HudSimLike } from '../src/ui/hud.js';
import { createFakeCanvasCtx } from './testDom.js';
import { overrideGlobals } from './uiBatchHelpers.js';

// A world unit moves the projected point by ten pixels on either axis.
const view = [1 / 64, 0, 0, 0, 0, 1 / 36, 0, 0, 0, -1 / 36, 0, 0, 0, 0, 0, 1];
const unit = Object.freeze({
  id: 7,
  team: 0,
  type: 'towrig',
  hp: 75,
  maxHp: 100,
  prevX: 6,
  prevZ: 2,
  x: 12,
  z: 8,
  y: 12,
});

function overlay() {
  const boxes: number[][] = [];
  const starts: number[][] = [];
  const ctx = {
    ...createFakeCanvasCtx(),
    fillRect: (...args: number[]) => boxes.push(args),
    moveTo: (...args: number[]) => starts.push(args),
  } as unknown as CanvasRenderingContext2D;
  const hud = Object.assign(Object.create(HUDController.prototype) as HUDController, {
    overlayCanvas: { width: 1280, height: 720 },
    overlayCtx: ctx,
    _overlaySelectedSet: new Set<number>(),
    _projScratch: {},
    _projScratch2: {},
  });
  return { hud, ctx, boxes, starts };
}

test('selected health bars follow each rendered subframe across a slope', () => {
  const restore = overrideGlobals({ window: { devicePixelRatio: 1 } });
  try {
    const { hud, boxes } = overlay();
    const sim = { localTeam: 0, units: [unit], map: { getHeightAtWorld: (x: number) => x } } as HudSimLike;
    for (let frame = 0; frame <= 6; frame++) {
      boxes.length = 0;
      hud.renderOverlay(sim, { viewProj: view }, { selectedIds: [7] }, 0, 1280, 720, 0, frame / 6);
      // Both terrain and z rise at the same speed, so screen Y should be constant.
      assert.deepEqual(boxes[0], [684 + 10 * frame, 287, 32, 10]);
    }
  } finally {
    restore();
  }
});

test('harvester tether and queued route start at the displayed unit', () => {
  const { hud, ctx, starts } = overlay();
  const worker = Object.freeze({ ...unit, type: 'harvester', waypoints: [{ x: 11, z: 20 }] });
  const sim = {
    localTeam: 0,
    units: [worker],
    buildings: [{ id: 3, team: 0, type: 'refinery', x: 30, z: 24, hp: 100 }],
    map: { getHeightAtWorld: (x: number) => x },
  } as HudSimLike;
  const selection = { selectedIds: [7] };
  hud._drawHarvesterTethers(ctx, sim, selection, view, 1280, 720, 0.5);
  assert.deepEqual(starts[0], [730, 313.5]);
  starts.length = 0;
  hud._drawWaypointAndPatrolPaths(ctx, sim, selection, view, 1280, 720, 0.5);
  assert.deepEqual(starts[0], [730, 316.5]);
  assert.deepEqual(getOrderPathPoints(worker)[0], { x: 12, z: 8 });
});

test('unit bars use the drawn bridge surface, hover lift and aircraft altitude', () => {
  const { hud, ctx, boxes } = overlay();
  const bridge = { id: 'near', x: 9, z: 5, y: 1, axis: 'x', length: 8, state: 'intact' };
  const draw = (extra: object, deck = false) => {
    boxes.length = 0;
    const sim = {
      localTeam: 0,
      units: [{ ...unit, ...extra }],
      map: { getHeightAtWorld: () => 0 },
      worldMechanics: { bridges: deck ? [bridge] : [] },
    };
    hud._drawEntityOverlays(ctx, sim as HudSimLike, { selectedIds: [7], ignoreFog: true }, view, 1280, 720, 0.5);
    return boxes[0][1];
  };
  assert.equal(draw({}, true), Math.round(377 - (bridge.y + BRIDGE_SOLID_SURFACE) * 10));
  assert.equal(draw({ type: 'skimmer', maglev: true, hoverOffset: 0.5 }), 372);
  assert.equal(draw({ type: 'gunship', flying: true, hoverHeight: 4 }), 343);
});

test('a damaged repair drone’s health bar interpolates its altitude too', () => {
  const { hud, ctx, boxes } = overlay();
  const drone = Object.freeze({ ...unit, prevY: 2, y: 6 });
  const sim = { localTeam: 0, repairDrones: [drone] };
  hud._drawEntityOverlays(ctx, sim as HudSimLike, {}, view, 1280, 720, 0.5);
  assert.deepEqual(boxes[0], [720, 358, 20, 4]);
});

test('a moving enemy needs vision at both its current and drawn position', () => {
  const { hud, ctx, boxes } = overlay();
  const attacker = { team: 0, x: 1, z: 2, state: 'ATTACKING', attackTargetId: 7, waypoints: [{ x: 14, z: 4 }] };
  const enemy = { ...unit, team: 1 };
  for (const hidden of [9, 12]) {
    const sim = {
      localTeam: 0,
      units: [enemy],
      fog: { isWorldVisible: (x: number) => x !== hidden },
      map: { getHeightAtWorld: () => assert.fail('sampled concealed terrain') },
    };
    hud._drawEntityOverlays(ctx, sim as HudSimLike, {}, view, 1280, 720, 0.5);
    assert.equal(boxes.length, 0);
    assert.equal(getOrderPathPoints(attacker, sim, 0.5).length, 2);
  }
  assert.deepEqual(getOrderPathPoints(attacker, { units: [enemy] }, 0.5)[1], { x: 9, z: 5 });
  assert.equal(getOrderPathPoints(attacker, { units: [{ ...enemy, stealthed: true }] }, 0.5).length, 2);
});
