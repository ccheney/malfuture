import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';
import { emitSiteSignal, type SignalKind } from '../src/engine/render/siteSignals.js';
import { buildProceduralDecalAtlas, DECAL_ID } from '../src/engine/render/groundLayers.js';
import type { FxQuadColorRawFn } from '../src/engine/render/subRendererCommon.js';

test('orbital signals use the mesh aperture, depth, distinct profiles and motion preference', () => {
  const emit = (kind: SignalKind, clock: number, still = false) => {
    const calls: Parameters<FxQuadColorRawFn>[] = [];
    emitSiteSignal(
      (...args) => calls.push(args),
      { view: Float32Array.from([0.8, 0, 0, 0, 0, 1, 0, 0, 0.6, 0, 0, 0, 0, 0, 0, 1]) },
      kind,
      17,
      4,
      21,
      [0.68, 0.71, 1],
      2,
      clock,
      still,
      kind === 'carried',
      true
    );
    return calls;
  };
  const styles = new Set<number>();
  for (const type of ['loose', 'carried', 'resonator', 'socket'] as const) {
    const calls = emit(type, 0.1);
    assert.ok(calls.length < 10);
    const beam = calls[0];
    assert.equal(beam[15], 9);
    assert.equal((beam[0] + beam[3]) / 2, 17);
    assert.equal((beam[2] + beam[5]) / 2, 21);
    assert.equal(beam[1], 4);
    assert.ok(beam[7] > 4);
    for (const q of calls) assert.equal(q[16], type === 'carried' ? 1 : 0);
    assert.ok(calls.slice(1).every((q) => q[15] === 8));
    styles.add(beam[17] ?? -1);
    assert.deepEqual(emit(type, 5, true), emit(type, 10, true));
    assert.notDeepEqual(emit(type, 5), emit(type, 10));
  }
  assert.equal(styles.size, 4);
});

test('material channels leave open space between fractures, ducts and frost', () => {
  const size = 256,
    tile = size / 4,
    atlas = buildProceduralDecalAtlas(size);
  const active = [0, 0, 0];
  let rim = 0,
    marked = 0;
  for (let i = 0; i < tile * tile; i++) {
    const x = i % tile,
      y = Math.floor(i / tile);
    const idx = 4 * (x + y * size + tile * DECAL_ID.HAZARD_CHEVRON_RING);
    for (let channel = 0; channel < 3; channel++) if (atlas[idx + channel] > 128) active[channel]++;
    const d = 2 * Math.hypot((x + 0.5) / tile - 0.5, (y + 0.5) / tile - 0.5);
    if (d > 0.65 && d < 0.85) {
      rim++;
      if (Math.max(atlas[idx], atlas[idx + 1], atlas[idx + 2]) > 128) marked++;
    }
  }
  assert.ok(active.every((count) => count > 8));
  assert.ok(marked < rim * 0.15);
});

test('hazard range is contextual and hidden bursts never use live timers in remembered territory', () => {
  let visible = true,
    explored = true;
  const wave = new Wave2Renderer(null, { isExplored: () => explored, isVisible: () => visible });
  const calls: Parameters<FxQuadColorRawFn>[] = [];
  wave._pushFxQuadRaw = (...args) => calls.push(args);
  const vent = { x: 178, z: 181, id: 'vent', radius: 5, eruptionTimer: 19, activeBlastTimer: 0 };
  const station = { x: 196, z: 188, id: 'grid', hp: 250, arcTimer: 0, destroyed: false };
  const leak = { x: 179, z: 197, id: 'spill', steamTimer: 0, radius: 6.5, steamRadius: 8 };
  const park = { x: 199, z: 204, id: 'canopy', radius: 8.5 };
  const sim = {
    time: 2,
    map: {},
    buildings: [],
    units: [],
    hazards: { geoVents: [vent], streetTransformers: [station], cryoLeaks: [leak], stealthParks: [park] },
  };
  const draw = (kind = '', id = '') => {
    calls.length = 0;
    wave._buildCompositeFxGeometry(sim, null, 2, { hoveredMapObject: { kind, id } });
    return calls.filter((q) => q[15] === 16);
  };
  const before = structuredClone(sim);
  assert.equal(draw().length, 0);
  assert.deepEqual(sim, before);
  assert.ok(calls.some((q) => q[15] === 19));
  assert.ok(calls.some((q) => q[15] === 10));
  assert.equal(draw('stealth_park', 'wrong').length, 0);
  for (const [kind, id] of [
    ['stealth_park', park.id],
    ['geovent', vent.id],
    ['cryo_leak', leak.id],
    ['transformer', station.id],
  ])
    assert.equal(draw(kind, id).length, 1);
  leak.steamTimer = 2;
  const steam = draw('cryo_leak', leak.id)[0];
  assert.ok(Math.abs((steam[3] - steam[0]) * 0.965 - 2 * leak.steamRadius) < 1e-4);
  station.arcTimer = 1.45;
  station.destroyed = true;
  vent.activeBlastTimer = 1.6;
  assert.equal(draw().length, 2);
  assert.ok(calls.some((q) => q[15] === 20));
  visible = false;
  assert.equal(draw().length, 0);
  assert.ok(!calls.some((q) => q[15] === 20));
  explored = false;
  draw('stealth_park', park.id);
  assert.equal(calls.length, 0);
  visible = explored = true;
  station.arcTimer = vent.activeBlastTimer = 0;
  assert.equal(draw().length, 0);
  assert.ok(!calls.some((q) => q[15] === 20));
});

test('neutral resources stay unmarked until inspected and never draw through terrain', async () => {
  const { fxPrimitivesMethods } = await import('../src/engine/render/fxPrimitives.js');
  const { siteMarkingMode } = await import('../src/engine/render/siteMarkings.js');
  const { _pushTacticalMarkersFx: draw } = fxPrimitivesMethods;
  const calls: { mode: number; depth: number }[] = [];
  let explored = true;
  const ctx = {
    _isBuildingExplored: () => explored,
    _pushFxQuadRaw: (...args: number[]) => calls.push({ mode: args[17], depth: args[18] }),
    _pushOrbitalLaunchAndBurnupFx: () => {},
  } as unknown as ThisParameterType<typeof draw>;
  const sim = {
    localTeam: 0,
    salvageNodes: [{ id: 1, x: 45, y: 1, z: 51, owner: -1 }],
    scrapFields: [{ id: 1, x: 78, y: 0, z: 61, amount: 1000, maxAmount: 1000 }],
  };
  const render = (kind: string) => {
    calls.length = 0;
    draw.call(
      ctx,
      sim as Parameters<typeof draw>[0],
      {} as Parameters<typeof draw>[1],
      { selectedMapObject: { kind, id: 1 } },
      1
    );
    return calls;
  };
  assert.deepEqual(render(''), []);
  assert.deepEqual(render('scrap_field'), [{ mode: 14, depth: 0 }]);
  assert.deepEqual(render('salvage_relay'), [{ mode: siteMarkingMode('relay'), depth: 0 }]);
  explored = false;
  assert.deepEqual(render('salvage_relay'), []);
  assert.deepEqual(render('scrap_field'), []);
});
