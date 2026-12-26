import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { PALETTE } from '../src/assets/palette.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { placementOverlayMethods } from '../src/engine/render/placementOverlay.js';
import { SELECTION_RING } from '../src/engine/render/selectionMark.js';
import { FX_OVERLAY_FS } from '../src/engine/shaders.js';

type AuraArgs = Parameters<typeof placementOverlayMethods._pushSelectionAndUnitAuras>;
type OutlineArgs = Parameters<typeof entityPassMethods._drawUnitZoomOutlines>;

const units = [
  { id: 1, type: 'tank', team: 0, x: 20, z: 20, hp: 100 },
  { id: 2, type: 'harvester', team: 0, x: 40, z: 20, hp: 50 },
  { id: 3, type: 'salvager', team: 0, x: 60, z: 20, hp: 50 },
  { id: 4, type: 'tank', team: 1, x: 80, z: 20, hp: 100 },
  { id: 5, type: 'tank', team: 2, x: 90, z: 20, hp: 100 },
];

function rings(selected: number[]) {
  const quads: number[][] = [];
  const ctx = {
    _pushFxQuadRaw: (...quad: number[]) => quads.push(quad),
    sampleTerrainHeight: (x: number) => x * 0.1,
    _isFriendlyTeam: (_sim: unknown, team: number) => team !== 1,
    _isWorldVisible: () => true,
  };
  placementOverlayMethods._pushSelectionAndUnitAuras.call(
    ctx as unknown as ThisParameterType<typeof placementOverlayMethods._pushSelectionAndUnitAuras>,
    { localTeam: 0, buildings: [], units } as unknown as AuraArgs[0],
    { selectedIds: new Set(selected) } as AuraArgs[1],
    0,
    1,
    { minX: 0, maxX: 100, minZ: 0, maxZ: 100 }
  );
  return quads.filter((quad) => quad[17] === SELECTION_RING);
}

test('only selected units stand in a ring, and yours all wear the same colour', () => {
  assert.equal(rings([]).length, 0);
  assert.equal(rings([1]).length, 1, 'the damaged hauler and crawler beside it get none');
  const { selectGreen, harvestCyan, attackRed } = PALETTE.fx;
  assert.deepEqual(
    rings([1, 2, 3, 4, 5]).map((quad) => quad.slice(12, 15)),
    [selectGreen, selectGreen, selectGreen, attackRed, harvestCyan].map((col) => [...col])
  );
});

test('the ring lies on the slope under the unit', () => {
  const [quad] = rings([1]);
  for (let corner = 0; corner < 4; corner++) {
    const [x, y] = quad.slice(corner * 3);
    assert.ok(Math.abs(y - (x * 0.1 + 0.09)) < 1e-6);
  }
  assert.ok(quad[3] - quad[0] > 2, 'it reaches past the hull');
});

test('the shader draws the ring and keeps it off the hull that stands in it', () => {
  assert.equal(SELECTION_RING, 37);
  assert.match(FX_OVERLAY_FS, /mode >= 36\.5 && mode < 37\.5/);
  assert.match(
    FX_OVERLAY_FS,
    /mode > 36\.5 && mode < 37\.5 && scene\.w > 0\.001 && vLinearDepth > sceneDepth\) discard;/
  );
});

test('zoomed out, selected units are outlined in the selection colour and the rest in their team colour', () => {
  const colours: number[][] = [];
  const gl = new Proxy(
    { uniform3f: (_: unknown, ...rgb: number[]) => colours.push(rgb) },
    { get: (own, prop) => (prop in own ? own[prop as 'uniform3f'] : () => {}) }
  );
  const ctx = {
    gl,
    width: 1280,
    height: 720,
    gbuffer: { rt1: {} },
    programs: { unitOutline: { _uniforms: { uOutlineColor: 1 } } },
    _stats: { drawCalls: 0, triangles: 0 },
    _isFriendlyTeam: () => true,
    _selectedIds: new Set([1]),
  };
  const item = (id: number) => ({
    inCamera: true,
    isBuilding: false,
    entity: { id, team: 0 },
    factionColors: { primary: [0.9, 0.3, 0.2] },
    objectId: 0.25,
    model: { parts: [] },
  });
  entityPassMethods._drawUnitZoomOutlines.call(
    ctx as unknown as ThisParameterType<typeof entityPassMethods._drawUnitZoomOutlines>,
    [item(1), item(2)] as unknown as OutlineArgs[0],
    { localTeam: 0 } as OutlineArgs[1],
    { height: 80, viewProj: new Float32Array(16), view: new Float32Array(16) } as OutlineArgs[2],
    1,
    1280
  );
  assert.equal(colours.length, 2);
  const [selected, other] = colours;
  assert.ok(selected[1] > selected[0] && selected[1] > selected[2], 'green');
  assert.ok(other[0] > other[1], 'team red');
});
