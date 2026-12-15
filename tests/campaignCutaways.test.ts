import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { campaignHiddenSigns } from '../src/engine/render/campaignCutaways.js';
import { collectVisibleSignageQuads } from '../src/engine/render/signagePass.js';
import { RTSCamera } from '../src/engine/camera.js';
import { indexGroundCover, releaseGroundCover, updateGroundCover } from '../src/engine/render/groundCover.js';
import { instancedBatchesMethods } from '../src/engine/render/instancedBatches.js';
import { packVisibleProps } from '../src/engine/render/propCulling.js';
import type { PropBatch, RendererContext } from '../src/engine/render/programsAndBuffers.js';

const view = (yawDeg = 0) => new RTSCamera({ targetX: 100, targetZ: 100, height: 48, yawDeg, reducedMotion: true });
const unit = Object.freeze({
  wx: 100,
  wy: 0,
  wz: 100,
  inCamera: true,
  inShadow: true,
  isBuilding: false,
  entity: Object.freeze({ kind: 'unit', radius: 0.55 }),
});
const building = { ...unit, isBuilding: true, liveTelemetryAllowed: true, entity: { kind: 'building', w: 4, h: 4 } };

function fixture(type: string, poses: number[][], height = 22) {
  const props = poses.map(([x, z, yaw = 0, scale = 1, y = 0]) => ({
    type,
    x,
    z,
    yaw,
    scale,
    y,
    colorStyle: 5,
    state: 'intact',
  }));
  const data = Float32Array.from(
    props.flatMap(({ x, z, yaw, scale, y, colorStyle }, i) => [x, y, z, scale, yaw, 1, colorStyle, i + 1])
  );
  const batch = {
    type,
    scaleMult: 1,
    heightScale: 1,
    instData: new Float32Array(data.length),
    _dirty: false,
    chunks: [{ bitLo: 1, bitHi: 0, props, data }],
  } as unknown as PropBatch;
  const bounds = { minX: -4, maxX: 4, minY: 0, maxY: height, minZ: -1, maxZ: 1 };
  const ctx = {
    mapSize: 192,
    _propBatches: [batch],
    modelLibrary: { props: { [type]: { bounds } } },
  } as unknown as RendererContext;
  indexGroundCover(ctx);
  return { ctx, batch, data, props };
}

test('only intervening, tall enough campaign structures fade in the current view', () => {
  const { ctx, batch, props, data } = fixture('campaign_tower_aurelia_crown', [
    [100, 110],
    [100, 118],
    [100, 132],
    [100, 94],
    [103, 110, Math.PI / 2],
    [100, 116, 0, 0.47],
    [100, 116, 0, 0.47, 11],
  ]);
  const original = data.slice(),
    world = structuredClone(props);
  const camera = view();
  updateGroundCover(ctx, [unit], null, 0, camera);
  const expected = original.slice();
  for (const index of [0, 1, 6]) expected[index * 8 + 6] = -1.875;
  assert.deepEqual(data, expected);
  assert.ok(packVisibleProps(batch, undefined, 1, 0, 1, 0, true));
  assert.deepEqual(batch.instData, expected);
  batch._dirty = false;
  updateGroundCover(ctx, [unit, unit], null, 0, camera);
  assert.equal(batch._dirty, false);
  assert.equal(packVisibleProps(batch, undefined, 1, 0, 1, 0, true), false);
  updateGroundCover(ctx, [unit], null, 0, view(90));
  assert.deepEqual(data, original);
  assert.ok(batch._dirty);
  assert.deepEqual(props, world);
  releaseGroundCover(ctx);
});

test('cutaways respect the final visible list, viewport, actor altitude and observer isolation', () => {
  const local = fixture('campaign_hall_base_glassbone_mail', [
    [100, 110],
    [105.7, 110],
    [160, 110],
  ]);
  const observer = fixture('campaign_home_chitin', [[100, 110]]);
  const camera = view();
  updateGroundCover(observer.ctx, [building], null, 0, camera);
  assert.ok(observer.data[6] < -1);
  updateGroundCover(
    local.ctx,
    [
      { ...unit, inCamera: false },
      { ...unit, wy: 17 },
      { ...unit, wx: 160 },
      { ...building, liveTelemetryAllowed: false },
      { ...building, entity: { type: 'wreckagePile' } },
    ],
    null,
    0,
    camera
  );
  assert.equal(local.batch._dirty, false);
  updateGroundCover(local.ctx, [unit], null, 0, camera);
  assert.ok(local.data[6] < -1);
  assert.equal(local.data[14], 5);
  updateGroundCover(local.ctx, [building], null, 0, camera);
  assert.ok(local.data[14] < -1);
  updateGroundCover(local.ctx, [], null, 0, camera);
  assert.equal(local.data[6], 5);
  assert.ok(observer.data[6] < -1);
  releaseGroundCover(observer.ctx);
  assert.equal(observer.data[6], 5);
  releaseGroundCover(local.ctx);
});

test('destruction, replay and palette changes refresh the cutaway footprint independently of trees', () => {
  const { ctx, batch, props, data } = fixture('campaign_monument_chapter_ironbloom_clock', [[100, 110]]);
  const camera = view();
  const draw = (propsVersion: number) => {
    instancedBatchesMethods._syncDynamicProps.call(ctx, { propsVersion });
    updateGroundCover(ctx, [unit], null, 0, camera);
  };
  draw(1);
  assert.ok(data[6] < -1);
  batch._dirty = false;
  draw(2);
  assert.equal(batch._dirty, false, 'unrelated prop revision leaves a stable GPU row alone');
  props[0].colorStyle = 4;
  draw(3);
  assert.equal(batch._dirty, false);
  updateGroundCover(ctx, [], null, 0, camera);
  assert.equal(data[6], 4);
  updateGroundCover(ctx, [unit], null, 0, camera);
  props[0].state = 'destroyed';
  draw(4);
  assert.equal(data[3], 0);
  assert.equal(data[6], 4);
  props[0].state = 'intact';
  props[0].colorStyle = 3;
  draw(5);
  assert.ok(data[6] < -1);
  props[0].z = 90;
  draw(6);
  assert.equal(data[6], 3);
  releaseGroundCover(ctx);
});

test('gallery and market towers cut away, while passing traffic and decorative props retain their palettes', () => {
  for (const type of [
    'campaign_tower_chitin_gallery',
    'campaign_tower_rustborn_market',
    'campaign_detail_rail_cart',
    'campaign_home_alligator',
    'groundCar',
  ]) {
    const { ctx, data } = fixture(type, [[100, 110]]);
    updateGroundCover(ctx, [unit], null, 0, view());
    assert.equal(data[6] < -1, type.startsWith('campaign_tower_'), type);
    releaseGroundCover(ctx);
  }
});

test('a reused skyline billboard fades with its building only in the obstructed campaign view', () => {
  const city = fixture('megaTower', [[100, 110]]);
  const camera = view();
  const options = { staticProps: city.props, ignoreFog: true, camTargetX: 100, camTargetZ: 110 };
  updateGroundCover(city.ctx, [unit], null, 0, camera);
  assert.equal(city.data[6], 5, 'skirmish unaffected');
  Object.assign(city.props[0], { stage: 'campaign_cell' });
  indexGroundCover(city.ctx);
  const visible = () => collectVisibleSignageQuads({ ...options, hiddenProps: campaignHiddenSigns(city.ctx) }).length;
  assert.ok(visible() > 0);
  updateGroundCover(city.ctx, [unit], null, 0, camera);
  assert.equal(visible(), 0);
  updateGroundCover(city.ctx, [], null, 0, camera);
  assert.ok(visible() > 0);
  releaseGroundCover(city.ctx);
});
