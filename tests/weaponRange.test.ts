import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { PALETTE } from '../src/assets/palette.js';
import { placementOverlayMethods } from '../src/engine/render/placementOverlay.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { BUILDINGS, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { must } from './simBatchHelpers.js';

type AuraArgs = Parameters<typeof placementOverlayMethods._pushSelectionAndUnitAuras>;

/** Collects every coloured ground stroke as { r: distance from (cx, cz), col }. */
function recorder(cx: number, cz: number, visible = true) {
  const out: Array<{ r: number; col: number[] }> = [];
  const ctx = {
    _pushFxQuadRaw() {},
    _pushSelectionBrackets() {},
    _pushGroundLine: (...args: unknown[]) => {
      const [ax, , az, , , , , col] = args as [number, number, number, number, number, number, number, number[]];
      if (col !== PALETTE.ink) out.push({ r: Math.hypot(ax - cx, az - cz), col });
    },
    sampleTerrainHeight: () => 0,
    _isFriendlyTeam: (_sim: unknown, team: number) => team === 0,
    _isWorldVisible: () => visible,
  };
  return { out, ctx: ctx as unknown as ThisParameterType<typeof placementOverlayMethods._pushSelectionAndUnitAuras> };
}

/** The strokes for this selection. */
function strokes(sim: Simulation, selected: number[], cx: number, cz: number, visible = true) {
  const { out, ctx } = recorder(cx, cz, visible);
  placementOverlayMethods._pushSelectionAndUnitAuras.call(
    ctx,
    sim as unknown as AuraArgs[0],
    { selectedIds: new Set(selected) } as AuraArgs[1],
    0,
    1,
    { minX: -999, maxX: 999, minZ: -999, maxZ: 999 }
  );
  return out;
}

/** The range strokes for a building of this type under the pointer. */
function placingStrokes(sim: Simulation, type: string, valid = true) {
  const { w, h } = BUILDINGS[type];
  const { out, ctx } = recorder((60 + w / 2) * TILE_SIZE, (60 + h / 2) * TILE_SIZE);
  placementOverlayMethods._pushPlacementOverlay.call(
    ctx,
    sim as unknown as AuraArgs[0],
    { placement: { active: true, type, tx: 60, tz: 60, w, h, valid } } as unknown as AuraArgs[1],
    0
  );
  return out.filter(({ col }) => col === PALETTE.fx.explosionCore);
}

function makeSim() {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  sim.step(SIM_DT);
  sim.fog = null as unknown as Simulation['fog'];
  return sim;
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const radii = (list: Array<{ r: number }>) => [...new Set(list.map(({ r }) => Math.round(r * 100) / 100))].sort();

test('a selected Earthshaker shows its reach and the blind spot around it', () => {
  const sim = makeSim();
  const gun = must(sim.placeBuilding(0, 'artillery', 60, 60, { free: true, instant: true, ignoreInfluence: true }));
  assert.equal(strokes(sim, [], gun.x, gun.z).length, 0, 'nothing until you select it');
  const ring = strokes(sim, [gun.id], gun.x, gun.z);
  assert.deepEqual(radii(ring), [23.5, 6]);
  assert.ok(ring.every(({ col }) => col === PALETTE.fx.explosionCore));

  // The ring is the range the gun fires at, so a range upgrade widens it.
  sim.teams[0].research.add('upg_sat_optics');
  const upgraded = Math.max(...strokes(sim, [gun.id], gun.x, gun.z).map(({ r }) => r));
  near(upgraded, sim._getEffectiveRange(0, must(gun.weapon), gun));
  near(upgraded, 23.5 * 1.2);
});

test('units of one kind share an outline, and a mixed army draws none', () => {
  const sim = makeSim();
  const a = must(sim.spawnUnit(0, 'tank', 100, 100));
  const b = must(sim.spawnUnit(0, 'tank', 106, 100));
  const siege = must(sim.spawnUnit(0, 'siege', 103, 104));
  const hauler = must(sim.spawnUnit(0, 'harvester', 103, 96));
  const alone = strokes(sim, [a.id], a.x, a.z);
  const pair = strokes(sim, [a.id, b.id], a.x, a.z);
  assert.ok(pair.length > alone.length && pair.length < alone.length * 2, 'the overlap is left open');
  assert.equal(strokes(sim, [a.id, siege.id], a.x, a.z).length, 0);
  assert.equal(strokes(sim, [hauler.id], a.x, a.z).length, 0, 'no weapon, no ring');
});

test('an enemy shows its reach in red while you can see it, and drawing leaves the unit untouched', () => {
  const sim = makeSim();
  const enemy = must(sim.spawnUnit(1, 'tank', 100, 100));
  const before = JSON.stringify(enemy);
  const ring = strokes(sim, [enemy.id], enemy.x, enemy.z);
  assert.ok(ring.length > 0 && ring.every(({ col }) => col === PALETTE.fx.attackRed));
  assert.equal(strokes(sim, [enemy.id], enemy.x, enemy.z, false).length, 0, 'the fog keeps it');
  assert.equal(JSON.stringify(enemy), before);
});

test('an armed structure shows its reach before you place it, as it will be once built', () => {
  const sim = makeSim();
  assert.deepEqual(radii(placingStrokes(sim, 'artillery')), [23.5, 6]);
  assert.deepEqual(radii(placingStrokes(sim, 'artillery', false)), [23.5, 6], 'also where it cannot stand');
  assert.equal(placingStrokes(sim, 'power').length, 0, 'no weapon, no ring');

  for (const type of ['obelisk', 'wallturret', 'hive', 'sam']) {
    const upgraded = makeSim();
    upgraded.teams[0].faction = 'aurelia';
    for (const id of ['upg_sat_optics', 'upg_wall_t3']) upgraded.teams[0].research.add(id);
    const shown = Math.max(...placingStrokes(upgraded, type).map(({ r }) => r));
    const built = must(upgraded.placeBuilding(0, type, 60, 60, { free: true, instant: true, ignoreInfluence: true }));
    near(shown, upgraded._getEffectiveRange(0, must(built.weapon), built));
  }
});
