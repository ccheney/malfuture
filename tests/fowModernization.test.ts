import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { fxPrimitivesMethods } from '../src/engine/render/fxPrimitives.js';
import { programsAndBuffersMethods } from '../src/engine/render/programsAndBuffers.js';
import { BUILDINGS, POWERS, UNITS } from '../src/game/config.js';
import { MUTATOR_DEFAULTS, MUTATOR_OPTIONS } from '../src/game/expansionConfig.js';
import {
  buildingFootprintVisible,
  getRememberedEnemyBuildingById,
  getRememberedEnemyBuildings,
  getVisibleEnemyBuildingRenderList,
  syncFogMemory,
} from '../src/game/fogMemory.js';
import {
  CLIFF_LOS_BLOCK_STEP,
  FOG_EXPLORED,
  FOG_UNEXPLORED,
  FOG_VISIBLE,
  FogOfWar,
  HIGH_GROUND_SIGHT_BONUS,
  computeObserverSightTiles,
  getMapBaselineElevation,
  hasTerrainLineOfSight,
  isHighGroundTile,
} from '../src/game/fogOfWar.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import { Simulation } from '../src/game/simulation.js';
import { EXPANSION_MUTATOR_DEFAULTS } from '../src/ui/expansionHud.js';
import { countActiveMutators } from '../src/ui/frontSetup.js';

function makeFlatHeightMap(size: number, baseElev = 0): { size: number; heights: Float32Array; walkGrid: Uint8Array } {
  const heights = new Float32Array(size * size);
  heights.fill(baseElev);
  const walkGrid = new Uint8Array(size * size);
  walkGrid.fill(1);
  return { size, heights, walkGrid };
}

test('Pillar A: ground-plane fog masks have no canopy overhang and GPU smooth fade stays pure & tight', () => {
  const glsl = fs.readFileSync(path.resolve(process.cwd(), 'src/engine/shaders/commonLighting.glsl'), 'utf8');
  assert.match(glsl, /smoothstep\(0\.06,\s*0\.32,\s*fGround\)/, 'outward-feathered explored transition');
  assert.match(glsl, /smoothstep\(0\.50,\s*0\.78,\s*fGround\)/, 'outward-feathered live vision border');
  assert.ok(
    !glsl.includes('min(groundExplored, canopyExplored)') && !glsl.includes('min(groundVisible, explored)'),
    'no inward FOG_CANOPY_Y overhang clipping live vision'
  );

  const fog = new FogOfWar(16);
  const uploads: Array<{ x: number; z: number; w: number; h: number }> = [];
  const fogPixels = new Uint8Array(16 * 16 * 4);
  const rootPixels = new Uint8Array(16 * 16 * 4);
  const gpu = {
    mapSize: 16,
    fogTex: fogPixels as unknown as WebGLTexture,
    rootTex: rootPixels as unknown as WebGLTexture,
    _fogTexRef: null as unknown,
    _fogTexVer: -1,
    _fogDisplayFloat: null as Float32Array | null,
    _fogDisplayPixels: null as Uint8Array | null,
    _fogFadeActive: false,
    _fogFadeMinX: 0,
    _fogFadeMaxX: 0,
    _fogFadeMinZ: 0,
    _fogFadeMaxZ: 0,
    _fogUploadScratch: null as Uint8Array | null,
    _fogPrevTexData: null as Uint8Array | null,
    _uploadMapTex: programsAndBuffersMethods._uploadMapTex,
    _updateSnowTrackTexture() {},
    gl: {
      TEXTURE_2D: 1,
      RGBA: 2,
      UNSIGNED_BYTE: 3,
      UNPACK_ROW_LENGTH: 0xcf2,
      bindTexture() {},
      pixelStorei() {},
      texSubImage2D(_t: number, _l: number, x: number, z: number, w: number, h: number) {
        uploads.push({ x, z, w, h });
      },
    },
  };
  const mockSim = { fog, crystalSim: { renderVersion: 1, rootTexData: rootPixels } };

  // Initial attach snaps synchronously (fogTex + rootTex)
  programsAndBuffersMethods._updateMapDataTextures.call(gpu as never, mockSim as never, 0.016, false);
  assert.ok(uploads.length >= 1, 'initial attach uploads fog texture');
  uploads.length = 0;

  // Reveal a small patch and advance with live dt -> progressive smooth fade without mutating sim.fog.texData
  fog.revealCircle(8, 8, 2);
  fog.syncTexData();
  fog.version++;
  const texBefore = new Uint8Array(fog.texData!);

  programsAndBuffersMethods._updateMapDataTextures.call(gpu as never, mockSim as never, 0.05, false);
  assert.deepEqual(fog.texData, texBefore, 'renderer smooth fade must never mutate sim.fog.texData');
  assert.equal(uploads.length, 1, 'uploads a tight dirty sub-rect');
  assert.ok(uploads[0].w < 16 && uploads[0].h < 16, 'dirty sub-rect is smaller than full grid');
  const midVal = gpu._fogDisplayPixels![(8 * 16 + 8) * 4];
  const midSmoke = gpu._fogDisplayPixels![(8 * 16 + 8) * 4 + 1];
  assert.ok(midVal > 0 && midVal < 255, `intermediate fade byte expected (got ${midVal})`);
  assert.ok(
    midSmoke > 0 && midSmoke < midVal,
    `slower smoky clearing channel G must trail visibility R (got G=${midSmoke}, R=${midVal})`
  );

  // Step until settled -> snaps both R and G cleanly and stops uploading
  for (let i = 0; i < 40; i++) {
    programsAndBuffersMethods._updateMapDataTextures.call(gpu as never, mockSim as never, 0.05, false);
  }
  assert.equal(gpu._fogDisplayPixels![(8 * 16 + 8) * 4], 255);
  assert.equal(gpu._fogDisplayPixels![(8 * 16 + 8) * 4 + 1], 255);
  assert.equal(gpu._fogFadeActive, false, 'both R and G fog channels settle cleanly');
  uploads.length = 0;
  programsAndBuffersMethods._updateMapDataTextures.call(gpu as never, mockSim as never, 0.05, false);
  assert.equal(uploads.length, 0, 'settled smooth fog performs zero GPU uploads');
});

test('Pillar B: modernized sight hierarchy, per-map high-ground bonus, and AoE4 cliff LoS blocking', () => {
  assert.equal(UNITS.scout.sight, 19);
  assert.equal(UNITS.tank.sight, 14);
  assert.equal(UNITS.droid.sight, 12);
  assert.equal(UNITS.harvester.sight, 11);
  assert.equal(BUILDINGS.yard.sight, 22);
  assert.equal(BUILDINGS.yard.sight, BUILDINGS.yard.influenceRadius);
  assert.equal(BUILDINGS.radar.sight, 26);
  assert.equal(BUILDINGS.wall.sight, 7);
  assert.equal(POWERS.recon_sweep.radiusTiles, 18);
  assert.equal(POWERS.recon_sweep.duration, 15);

  // Elevated map baseline (like rustbasin spawns at y=2.0) must NOT falsely grant high-ground on flat ground
  const elevatedMap = makeFlatHeightMap(32, 2.0);
  for (let tz = 10; tz <= 16; tz++) {
    for (let tx = 14; tx <= 20; tx++) {
      elevatedMap.heights[tz * 32 + tx] = 2.0 + CLIFF_LOS_BLOCK_STEP + 0.6;
    }
  }
  assert.equal(getMapBaselineElevation(elevatedMap), 2.0);
  assert.equal(isHighGroundTile(elevatedMap, 5, 12), false, 'flat base floor is not high ground');
  assert.equal(isHighGroundTile(elevatedMap, 16, 12), true, 'mesa above baseline is high ground');
  assert.equal(
    computeObserverSightTiles(14, elevatedMap, 16, 12, false),
    14 + HIGH_GROUND_SIGHT_BONUS,
    'ground unit on mesa gets +3T sight bonus'
  );
  assert.equal(
    computeObserverSightTiles(18, elevatedMap, 16, 12, true),
    18,
    'air unit does not stack high-ground bonus'
  );

  // Cliff LoS: low-ground blocked looking uphill/past cliff; high-ground looking down unobstructed
  const lowX = 11.5 * TILE_SIZE;
  const lowZ = 12.5 * TILE_SIZE;
  const mesaX = 16.5 * TILE_SIZE;
  const mesaZ = 12.5 * TILE_SIZE;
  const farLowX = 23.5 * TILE_SIZE;
  assert.equal(
    hasTerrainLineOfSight(elevatedMap, lowX, lowZ, mesaX, mesaZ),
    false,
    'low ground blocked looking up cliff'
  );
  assert.equal(
    hasTerrainLineOfSight(elevatedMap, lowX, lowZ, farLowX, mesaZ),
    false,
    'low ground blocked behind cliff'
  );
  assert.equal(
    hasTerrainLineOfSight(elevatedMap, mesaX, mesaZ, lowX, lowZ),
    true,
    'high ground looking down is unobstructed'
  );
  assert.equal(
    hasTerrainLineOfSight(elevatedMap, mesaX, mesaZ, 19.5 * TILE_SIZE, mesaZ),
    true,
    'same-plateau LoS is unobstructed'
  );

  const fog = new FogOfWar(32);
  fog.revealObserver(11.5, 12.5, 14, elevatedMap, false, 0.15);
  assert.equal(fog.grid[12 * 32 + 16], FOG_UNEXPLORED, 'ground observer cannot reveal mesa top from below');
  assert.equal(fog.grid[12 * 32 + 23], FOG_UNEXPLORED, 'ground observer cannot see behind mesa');
  fog.revealObserver(11.5, 12.5, 14, elevatedMap, true, 0.15);
  assert.equal(fog.grid[12 * 32 + 16], FOG_VISIBLE, 'flying observer sees freely over cliffs');
});

test('Pillar C: vision-gated siege targeting, fire-from-fog reveal, death linger, and save/net parity', () => {
  const sim = new Simulation({ mapId: 'quadrant_megaplex', seed: 404, enableAI: false });
  // Place anchored siege in mid-map far from team 0's 22T Yard vision, and enemy tank at 31u (> siege 28u sight, < 34u anchored range)
  const siege = sim.spawnUnit(0, 'siege', 180, 192, 0)!;
  siege.anchored = true;
  const target = sim.spawnUnit(1, 'tank', siege.x + 31, siege.z, 0)!;
  target.x = siege.x + 31;
  target.z = siege.z;
  target.stance = 'hold';
  sim.fog.grid.fill(FOG_UNEXPLORED);
  sim.getTeamFog(0).grid.fill(FOG_UNEXPLORED);
  sim._updateFog();
  sim._rebuildUnitSpatialGrid?.();
  assert.equal(
    sim.getTeamFog(0).isWorldVisible?.(target.x, target.z),
    false,
    'enemy tank starts outside team 0 vision'
  );
  assert.equal(
    sim._findBestTarget(siege.x, siege.z, siege.team, 34, siege.weapon, siege),
    null,
    'anchored siege refuses to blindly acquire target in fog'
  );

  // Fire-from-fog reveal: when enemy shoots from outside vision, attacker is briefly revealed to victim team
  sim.addVisionReveal(0, target.x, target.z, 4, 3.0, 'fire');
  sim._updateFog();
  assert.equal(sim.getTeamFog(0).isWorldVisible?.(target.x, target.z), true, 'fire reveal exposes attacker');
  assert.equal(
    sim._findBestTarget(siege.x, siege.z, siege.team, 34, siege.weapon, siege)?.id,
    target.id,
    'siege acquires target once revealed'
  );

  // Death vision linger: killing a friendly scout leaves a 2.5s / 6T vision linger
  const scout = sim.spawnUnit(0, 'scout', 192, 192, 0)!;
  sim._updateFog();
  sim.damageUnit(scout, scout.maxHp + 500, target);
  const deathReveal = sim.visionReveals.find((r) => r.team === 0 && r.kind === 'death');
  assert.ok(deathReveal, 'unit death registers lingering vision reveal');
  assert.ok(deathReveal.radiusTiles >= 6 && deathReveal.timer >= 2.0);
  sim._updateFog();
  assert.equal(sim.getTeamFog(0).isWorldVisible?.(192, 192), true, 'death spot stays briefly visible');

  // Save & net snapshot round-trip parity for visionReveals
  const saved = sim.serializeState();
  const simRestored = new Simulation({ mapId: 'quadrant_megaplex', seed: 404, enableAI: false });
  assert.equal(simRestored.restoreState(saved), true);
  assert.equal(simRestored.visionReveals.length, sim.visionReveals.length);

  const netSnap = sim.packNetSnapshot(0);
  const guest = new Simulation({ mapId: 'quadrant_megaplex', seed: 404, enableAI: false, isNetClient: true });
  assert.equal(guest.applyNetSnapshot(netSnap), true);
  assert.equal(guest.visionReveals.length, sim.visionReveals.length);
});

test('Pillar D: enemy building fog ghosts freeze under FOG_EXPLORED, survive saves, and clear on re-scout', () => {
  const sim = new Simulation({ mapId: 'quadrant_megaplex', seed: 505, enableAI: false });
  const yard1 = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const unseenSpotTx = Math.max(8, yard1.tx - 10);
  const unseenSpotTz = Math.max(8, yard1.tz - 10);

  // Explore enemy base tiles WITHOUT live vision -> unseen enemy buildings stay completely hidden
  sim.fog.grid.fill(FOG_EXPLORED);
  syncFogMemory(sim, 0, sim.fog);
  assert.equal(
    getRememberedEnemyBuildings(sim, 0, sim.fog).length,
    0,
    'unseen buildings under FOG_EXPLORED have no ghosts'
  );
  assert.equal(
    getVisibleEnemyBuildingRenderList(sim, 0, false, sim.fog).length,
    0,
    'render list hides unseen enemy buildings under FOG_EXPLORED'
  );

  // Scout team 1 Yard in live vision at yardTier 1, buildProgress 1 -> snapshot recorded
  yard1.yardTier = 1;
  sim.fog.revealCircle(yard1.tx + 1.5, yard1.tz + 1.5, 4);
  syncFogMemory(sim, 0, sim.fog);
  assert.equal(buildingFootprintVisible(sim.fog, yard1), true);

  // Leave vision -> Yard drops to FOG_EXPLORED, then enemy upgrades to tier 3 AND constructs a new power plant out of sight
  sim.fog.grid.fill(FOG_EXPLORED);
  yard1.yardTier = 3;
  const hiddenPower = sim.placeBuilding(1, 'power', unseenSpotTx, unseenSpotTz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(hiddenPower);
  syncFogMemory(sim, 0, sim.fog);

  const ghosts = getRememberedEnemyBuildings(sim, 0, sim.fog);
  const yardGhost = ghosts.find((g) => g.id === yard1.id);
  assert.ok(yardGhost, 'previously seen enemy Yard persists as a ghost under FOG_EXPLORED');
  assert.equal(yardGhost.yardTier, 1, 'ghost freezes last-seen yardTier (does not leak tier 3 upgrade)');
  assert.equal(
    ghosts.some((g) => g.id === hiddenPower.id),
    false,
    'newly built unseen enemy power plant stays hidden under FOG_EXPLORED'
  );

  // Inspector on ghost leaks zero live HP/power buffs
  const insp = getEntityInspectorData({ ...yardGhost, kind: 'building', _isFogGhost: true } as never, sim as never);
  assert.deepEqual(insp.buffs, [], 'ghost inspector leaks no live buffs/power flags');

  // Destroy enemy Yard out of sight -> ghost STILL remains frozen until re-scouted
  yard1.hp = 0;
  sim.buildings = sim.buildings.filter((b) => b.id !== yard1.id);
  syncFogMemory(sim, 0, sim.fog);
  assert.ok(getRememberedEnemyBuildingById(sim, yard1.id, 0, sim.fog), 'destroyed-out-of-sight Yard remains ghosted');

  // Save & load preserves enemy building ghost
  const restored = new Simulation({ mapId: 'quadrant_megaplex', seed: 505, enableAI: false });
  assert.equal(restored.restoreState(sim.serializeState()), true);
  restored.fog.grid.fill(FOG_EXPLORED);
  assert.ok(
    getRememberedEnemyBuildingById(restored, yard1.id, 0, restored.fog),
    'remembered enemy building ghost survives save/load'
  );

  // Re-scout the destroyed Yard site -> ghost clears immediately
  sim.fog.revealCircle(yard1.tx + 1.5, yard1.tz + 1.5, 4);
  syncFogMemory(sim, 0, sim.fog);
  assert.equal(getRememberedEnemyBuildingById(sim, yard1.id, 0, sim.fog), null, 'ghost clears once site is re-scouted');
});

test('Pillar E: Explored Map lobby mutator defaults off and explores terrain while hiding enemy bases', () => {
  assert.equal(MUTATOR_DEFAULTS.exploredMap, false);
  assert.equal(EXPANSION_MUTATOR_DEFAULTS.exploredMap, false);
  assert.ok(MUTATOR_OPTIONS.some((o) => o.key === 'exploredMap'));
  assert.equal(countActiveMutators('skirmish', 'holdout_15', EXPANSION_MUTATOR_DEFAULTS), 9);
  assert.equal(countActiveMutators('skirmish', 'holdout_15', { ...EXPANSION_MUTATOR_DEFAULTS, exploredMap: true }), 10);

  const sim = new Simulation({
    mapId: 'quadrant_megaplex',
    seed: 606,
    enableAI: false,
    mutators: { exploredMap: true },
  });
  let unexploredCount = 0;
  for (let i = 0; i < sim.fog.grid.length; i++) {
    if (sim.fog.grid[i] === FOG_UNEXPLORED) unexploredCount++;
  }
  assert.equal(unexploredCount, 0, 'Explored Map starts with zero unexplored shroud tiles');

  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  assert.equal(
    buildingFootprintVisible(sim.fog, enemyYard),
    false,
    'enemy base is NOT live-visible at tick 0 in Explored Map mode'
  );
  assert.equal(
    getVisibleEnemyBuildingRenderList(sim, 0, false, sim.fog).length,
    0,
    'unscouted enemy buildings stay hidden at tick 0 even in Explored Map mode'
  );

  // Save/restore preserves exploredMap mutator
  const simB = new Simulation({ mapId: 'quadrant_megaplex', seed: 606, enableAI: false });
  assert.equal(simB.restoreState(sim.serializeState()), true);
  assert.equal(simB.mutators.exploredMap, true);

  // Sanity: MAP_SIZE tile grid unchanged
  assert.equal(sim.fog.grid.length, MAP_SIZE * MAP_SIZE);
});

test('Pillar F: volumetric smoke shader masks shroud outlines and enemy construction FX requires live vision', () => {
  const glsl = fs.readFileSync(path.resolve(process.cwd(), 'src/engine/shaders/commonLighting.glsl'), 'utf8');
  assert.match(glsl, /float fogSmokeDeck\(/, 'domain-warped rolling smoke deck present');
  assert.match(glsl, /const float FOG_BASE_Y\s*=/, 'multi-layer parallax base stratum present');
  assert.match(glsl, /vec4 fogMaskedNormalDepth\(/, 'shroud cel-outline suppression helper present');
  assert.match(glsl, /uCityGlowTex/, 'city neon underglow preserved');

  // Enemy construction scaffolding FX must NOT render under FOG_EXPLORED, only under FOG_VISIBLE
  const fog = new FogOfWar(32);
  fog.grid.fill(FOG_EXPLORED);
  let emitted = 0;
  const ctx = {
    ignoreFog: false,
    _isFriendlyTeam: (_s: unknown, team: number) => team === 0,
    _isWorldVisible: () => false,
    _getFactionFxPalette: () => ({
      primary: [0.2, 0.9, 1.0],
      core: [0.8, 1.0, 1.0],
      trail: [0.1, 0.6, 1.0],
    }),
    sampleTerrainHeight: () => 0,
    _randP: () => 0.9,
    _pushFxQuadRaw: () => {
      emitted++;
    },
    _pushGroundLine: () => {
      emitted++;
    },
    _pushVerticalColumn: () => {
      emitted++;
    },
    _pushBillboardQuad: () => {
      emitted++;
    },
  };
  const mockSim = {
    localTeam: 0,
    fog,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
    buildings: [
      { id: 99, type: 'power', team: 1, hp: 500, tx: 10, tz: 10, w: 2, h: 2, x: 22, z: 22, buildProgress: 0.4 },
    ],
  };
  const cam = { x: 22, y: 40, z: 45, targetX: 22, targetZ: 22 };
  const bounds = { minX: 0, maxX: 64, minZ: 0, maxZ: 64 };

  fxPrimitivesMethods._pushConstructionFx.call(ctx as never, mockSim as never, cam as never, 1.0, bounds);
  assert.equal(emitted, 0, 'fogged enemy building under construction emits zero holographic scaffold FX');

  // Once live vision reaches the footprint, construction FX renders normally
  fog.revealCircle(11, 11, 3);
  fxPrimitivesMethods._pushConstructionFx.call(ctx as never, mockSim as never, cam as never, 1.0, bounds);
  assert.ok(emitted > 0, 'live-visible enemy building under construction renders scaffold FX');
});
