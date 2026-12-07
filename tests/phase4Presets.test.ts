// Phase 4 (#82, #84, #89, #90): checks on real generator output for the 21 presets at their played
// seeds. Each preset is generated once; the light map is baked and fogged as the renderer does, and the
// ambience selection is fed the map and a fog grid.
import { beforeAll, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/game/mapGen.js';
import { SOUNDTRACK_CATALOG } from '../src/engine/music.js';
import {
  bakeGroundLightMap,
  createGroundLayersState,
  syncGroundLightFogAndDestruction,
} from '../src/engine/render/groundLayers.js';
import { SOUND_BED_URLS, resolveSoundBedKind, selectAmbienceSlotAssignments } from '../src/engine/ambienceAudio.js';
import type { GeneratedMap } from './mapRenderBatchHelpers.js';

const PRESET_IDS = Object.keys(SOUNDTRACK_CATALOG.maps);
const EMITTER_KINDS = new Set(['flare', 'steam', 'mist', 'vent', 'hologram']);
const FOG_EXPLORED = 1;
const FOG_VISIBLE = 2;
/** Light classes the fog hides until explored; links and districts are the base layer and always show. */
const FOGGED_CLASSES = new Set(['emitter', 'scene', 'hazard', 'prop', 'tunnel', 'portal']);

const maps = new Map<string, GeneratedMap>();
beforeAll(() => {
  for (const id of PRESET_IDS) maps.set(id, generateMap(id));
}, 120_000);

type GroundLayersState = ReturnType<typeof createGroundLayersState>;
type SyncSimArg = Parameters<typeof syncGroundLightFogAndDestruction>[1];

function bake(map: GeneratedMap, fill: number) {
  const state = createGroundLayersState();
  bakeGroundLightMap(state, map as unknown as Parameters<typeof bakeGroundLightMap>[1]);
  const grid = new Uint8Array(map.size * map.size).fill(fill);
  const sim = { fog: { grid, version: 1 }, map };
  syncGroundLightFogAndDestruction(state, sim as unknown as SyncSimArg, false, map.props);
  return { state, sim, grid };
}

function litStats(state: GroundLayersState) {
  const px = state.lightPixels;
  let lit = 0;
  let hot = 0;
  let white = 0;
  let sum = 0;
  let maxLuma = 0;
  for (let o = 0; o < px.length; o += 4) {
    const m = Math.max(px[o], px[o + 1], px[o + 2]);
    sum += px[o] + px[o + 1] + px[o + 2];
    if (m > 0) lit++;
    if (m > 0.8 * 255) hot++;
    maxLuma = Math.max(maxLuma, (0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2]) / 255);
    if (px[o] >= 250 && px[o + 1] >= 250 && px[o + 2] >= 250) white++;
  }
  return { lit, hot, white, sum, maxLuma };
}

test('Presets (#84, #90): emitters keep the five emitter kinds, and every sound names a bed or is silenced', () => {
  assert.equal(PRESET_IDS.length, 21);
  const unknown = '__unknown__' as unknown as Parameters<typeof resolveSoundBedKind>[1];
  for (const [id, map] of maps) {
    const emitters = map.ambientEmitters ?? [];
    assert.ok(emitters.length > 0, `${id} has emitters`);
    let withSound = 0;
    for (const em of emitters) {
      assert.ok(EMITTER_KINDS.has(em.kind), `${id}: emitter kind ${em.kind}`);
      assert.equal('hero' in em || 'radius' in em, false, `${id}: an emitter carries no light fields`);
      if (em.sound) {
        withSound++;
        const bed = resolveSoundBedKind(em.sound, unknown);
        assert.ok(bed === null || bed in SOUND_BED_URLS, `${id}: emitter sound ${em.sound} names a bed`);
      }
    }
    assert.ok(withSound > 0, `${id}: some emitters carry a sound`);
    for (const site of map.sceneSites ?? []) {
      if (site.sound) {
        const bed = resolveSoundBedKind(site.sound, unknown);
        assert.ok(bed === null || bed in SOUND_BED_URLS, `${id}: ${site.sound}`);
      }
      if (site.wetApron) assert.ok((site.padRadius ?? 0) > 0, `${id}: ${site.id} is a wet apron only with a pad`);
    }
  }
});

test('Presets (#82): the baked light map keeps its hue and stays under the exposure bound on every preset', () => {
  for (const [id, map] of maps) {
    const { state } = bake(map, FOG_EXPLORED);
    const byClass: Record<string, number> = {};
    for (const l of state.lights) byClass[l.sourceType] = (byClass[l.sourceType] || 0) + 1;
    for (const cls of ['emitter', 'scene', 'prop']) assert.ok((byClass[cls] ?? 0) > 0, `${id} bakes ${cls} lights`);
    const s = litStats(state);
    const texels = state.size * state.size;
    assert.ok(s.lit / texels > 0.5, `${id}: roads, districts and lamps light over half the map`);
    // Luminance is tone-mapped to BAKE_LUMA_CEILING (0.62); a saturated hue may still put one channel
    // above 0.8, which on the presets is 0.5% to 2.4% of texels.
    assert.ok(s.maxLuma <= 0.63, `${id}: brightest texel luminance ${s.maxLuma.toFixed(3)}`);
    assert.ok(
      s.hot / texels <= 0.03,
      `${id}: ${((100 * s.hot) / texels).toFixed(2)}% of texels have a channel above 0.8`
    );
    assert.equal(s.white, 0, `${id}: no white texel`);
  }
});

test('Presets (#82): through fog only links and districts show; scene and prop lights join once explored and go out only while visible', () => {
  for (const id of ['rustbasin', 'blackout_megaplex', 'sunken_harbor']) {
    const map = maps.get(id)!;
    const fogged = bake(map, 0);
    const explored = bake(map, FOG_EXPLORED);
    for (const l of fogged.state.lights) {
      if (FOGGED_CLASSES.has(l.sourceType)) assert.equal(l.revealed, false, `${id}: ${l.sourceType} hidden in fog`);
    }
    assert.ok(litStats(fogged.state).lit > 0, `${id}: the base layer shows through fog`);
    assert.ok(litStats(explored.state).sum > litStats(fogged.state).sum, `${id}: exploring adds light`);
    assert.ok(
      explored.state.lights.every((l) => l.revealed),
      `${id}: every light shows once explored`
    );

    // A lit prop destroyed on an explored tile that is not in sight stays lit; once in sight it goes out.
    const lamp = explored.state.lights.find((l) => l.sourceType === 'prop' && l.propIndex !== undefined)!;
    assert.ok(lamp, `${id} has a baked prop lamp`);
    const before = explored.state.lightPixels.slice();
    const props = map.props.map((p, i) => (i === lamp.propIndex ? { ...p, state: 'destroyed' } : p));
    explored.sim.fog.version = 2;
    syncGroundLightFogAndDestruction(explored.state, explored.sim as unknown as SyncSimArg, false, props);
    assert.deepEqual(explored.state.lightPixels, before, `${id}: a lamp destroyed out of sight stays lit`);
    explored.grid[lamp.tz * map.size + lamp.tx] = FOG_VISIBLE;
    explored.sim.fog.version = 3;
    syncGroundLightFogAndDestruction(explored.state, explored.sim as unknown as SyncSimArg, false, props);
    assert.equal(lamp.destroyed, true, `${id}: the lamp goes out once its tile is in sight`);
  }
});

test('Presets (#90): on a generated map, emitter and site beds play only where the fog is explored', () => {
  const map = maps.get('rustbasin')!;
  const tile = (w: number): number => Math.floor(w / 2);
  // The first emitter whose sound still plays a bed (pipe, pump and power sources are silent).
  const emitter = (map.ambientEmitters ?? []).find((e) => e.sound && resolveSoundBedKind(e.sound, 'flare'))!;
  assert.ok(emitter, 'rustbasin has an emitter that plays a bed');
  const camera = { targetX: emitter.x, targetZ: emitter.z, height: 30, yaw: 0 };
  const explored = new Set<number>();
  const isExplored = (wx: number, wz: number): boolean => explored.has(tile(wz) * map.size + tile(wx));
  const positional = <T extends { sourceType: string }>(list: T[]): T[] =>
    list.filter((c) => c.sourceType === 'emitter' || c.sourceType === 'site');

  const shrouded = selectAmbienceSlotAssignments({ map, camera, isExplored }, 6);
  assert.deepEqual(positional(shrouded), [], 'black shroud: no emitter or site bed');
  assert.ok(shrouded.length > 0, 'the theme and district beds still play');

  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) explored.add((tile(emitter.z) + dz) * map.size + tile(emitter.x) + dx);
  }
  const found = positional(selectAmbienceSlotAssignments({ map, camera, isExplored }, 6));
  assert.ok(found.length > 0, 'the explored emitter plays its bed');
  for (const c of found) assert.ok(isExplored(c.x!, c.z!), `${c.key} is on explored ground`);

  const open = positional(selectAmbienceSlotAssignments({ map, camera, isExplored: null }, 6));
  assert.ok(open.length >= found.length, 'fog off plays at least as many positional beds');
});
