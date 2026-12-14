import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { AI_DIFFICULTIES } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation, WALL_COVER_DAMAGE_MULT, coverFieldMultiplierAfterWall } from '../src/game/simulation.js';
import {
  COVER_FIELD_FAIRNESS_TOLERANCE,
  coverFieldWalkSpread,
  groupCoverFieldsBySpawn,
  nearestCoverFieldWalkPerSpawn,
  sampleSpawnWalkDistance,
  selectFairCoverFields,
} from '../src/game/map/coverFields.js';
import { FIELD_DIST_UNREACHABLE } from '../src/game/map/fields.js';
import { measureSpawnWalkToPoints } from '../src/game/map/mapAudit.js';
import { AIPerception } from '../src/game/ai/perception.js';
import { AIInfluenceMap } from '../src/game/ai/influenceMap.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import {
  COVER_FIELD_CAPACITY,
  COVER_RESERVE_REACH,
  COVER_STAGING_REACH,
  pickAttackCoverField,
  pickStagingCoverField,
} from '../src/game/ai/coverTactics.js';
import {
  COVER_RING_INNER_NORM,
  DECAL_HUE_ID,
  DECAL_ID,
  DECAL_RADIUS_TABLE,
  bakeGroundDecalMap,
  createGroundLayersState,
  packDecalTexel,
  syncGroundDecalFogAndRules,
} from '../src/engine/render/groundLayers.js';
import { TERRAIN_CEL_FS } from '../src/engine/shaders.js';
import { describeMapObject, getInspectableMapObjects, pickMapObjectAtScreen } from '../src/game/mapObjects.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import { FOG_VISIBLE } from '../src/game/fogOfWar.js';

// Cover fields (#112), review round. Tests that need a generated map use an explicit seed and
// assert on the rule, not on how many fields a preset gets.

function handField(id: string, x: number, z: number, radius = 6.5, damageMult = 0.78, siteId = `site_${id}`) {
  return {
    id,
    siteId,
    kitId: 'megastructure_remnant',
    tx: Math.floor(x / TILE_SIZE),
    tz: Math.floor(z / TILE_SIZE),
    x,
    z,
    radius,
    damageMult,
  };
}

// ---------------------------------------------------------------------------------------------
// Fairness rule (owner's answer 3): pure function over spawn walk distances
// ---------------------------------------------------------------------------------------------

test('cover fairness: one field between two of three spawns is dropped', () => {
  // walkDist[field][spawn], tiles. The hex_crossing shape: 84, 85 and 165.
  const walkDist = [[84, 85, 165]];
  const spread = coverFieldWalkSpread(nearestCoverFieldWalkPerSpawn(walkDist, [0], 3));
  assert.ok(spread > COVER_FIELD_FAIRNESS_TOLERANCE, `spread ${spread}`);
  assert.deepEqual(selectFairCoverFields(walkDist, [[0]], 3), []);
});

test('cover fairness: one field per player is kept, and a lone field that breaks it is dropped', () => {
  // Fields 0..2 are one per player (each 30 from its own spawn); field 3 is a lone field 12 from spawn 0.
  const walkDist = [
    [30, 140, 150],
    [140, 31, 150],
    [150, 140, 30],
    [12, 120, 160],
  ];
  assert.deepEqual(selectFairCoverFields(walkDist, [[0, 1, 2]], 3), [0, 1, 2]);
  // The lone field is listed first, but the per-player group is tried first and the lone field
  // would bring spawn 0's nearest field to 12 against 30 and 31.
  assert.deepEqual(selectFairCoverFields(walkDist, [[3], [0, 1, 2]], 3), [0, 1, 2]);
});

test('cover fairness: a central field inside the band is kept; the band edge is inclusive', () => {
  const central = [[100, 104, 110]];
  assert.ok(coverFieldWalkSpread([100, 104, 110]) <= COVER_FIELD_FAIRNESS_TOLERANCE);
  assert.deepEqual(selectFairCoverFields(central, [[0]], 3), [0]);

  // (max - min) / mean exactly 0.15 is kept; just over is dropped
  assert.deepEqual(selectFairCoverFields([[92.5, 107.5]], [[0]], 2), [0]);
  assert.deepEqual(selectFairCoverFields([[92, 108]], [[0]], 2), []);
});

test('cover fairness: an unreachable spawn makes the set unfair; one spawn is always fair', () => {
  assert.equal(coverFieldWalkSpread([50, Infinity]), Infinity);
  assert.deepEqual(selectFairCoverFields([[50, Infinity]], [[0]], 2), []);
  assert.equal(coverFieldWalkSpread([50]), 0);
  assert.deepEqual(selectFairCoverFields([[50]], [[0]], 1), [0]);
});

test('cover fairness: fields are grouped one per spawn by matching walk, leftovers stand alone', () => {
  // Two spawns: fields 0 and 2 are 50 from their own spawn, field 1 is 20 from spawn 0, field 3 is 90 from spawn 1
  const walkDist = [
    [50, 150],
    [20, 170],
    [150, 51],
    [160, 90],
  ];
  const groups = groupCoverFieldsBySpawn(walkDist, 2);
  assert.deepEqual(groups[0], [0, 2]);
  assert.deepEqual(groups.slice(1).flat().sort(), [1, 3]);
  // The matched pair is kept; field 1 would bring spawn 0 to 20 and is dropped
  assert.deepEqual(selectFairCoverFields(walkDist, groups, 2), [0, 2]);
  // A field two spawns reach equally can serve both; ties never depend on input order beyond the index
  assert.deepEqual(groupCoverFieldsBySpawn([[40, 41]], 2), [[0]]);
  assert.deepEqual(groupCoverFieldsBySpawn([[40, 41]], 2), groupCoverFieldsBySpawn([[40, 41]], 2));
});

test('cover fairness: walk distance samples the nearest reachable tile around a blocked centre', () => {
  const size = 16;
  const field = new Uint16Array(size * size).fill(FIELD_DIST_UNREACHABLE);
  field[8 * size + 8] = 40;
  assert.equal(sampleSpawnWalkDistance(field, size, 8, 8), 40);
  field[8 * size + 8] = FIELD_DIST_UNREACHABLE;
  field[8 * size + 10] = 41;
  assert.equal(sampleSpawnWalkDistance(field, size, 8, 8), 41);
  field.fill(FIELD_DIST_UNREACHABLE);
  assert.equal(sampleSpawnWalkDistance(field, size, 8, 8), Infinity);
});

test('cover fairness is wired into placement: every generated field set passes the rule (explicit seed)', () => {
  for (const mapId of ['hex_crossing', 'vitrix_basin', 'rustbasin']) {
    const map = generateMap(mapId, 1337);
    const fields = map.coverFields || [];
    // The generator keeps fields fair on the audit's own walk measure
    const walkDist = measureSpawnWalkToPoints(map, fields);
    const spread = coverFieldWalkSpread(
      nearestCoverFieldWalkPerSpawn(
        walkDist,
        fields.map((_, i) => i),
        map.spawns.length
      )
    );
    if (fields.length > 0) {
      assert.ok(spread <= COVER_FIELD_FAIRNESS_TOLERANCE + 1e-9, `${mapId}: nearest-field walk spread ${spread}`);
    }
    // A host whose field was dropped keeps its scene but carries no cover
    const fieldSites = new Set(fields.map((f) => f.siteId));
    for (const site of map.sceneSites || []) {
      assert.equal(
        site.coverRadius !== undefined,
        fieldSites.has(site.id),
        `${mapId}: site ${site.id} cover radius must match whether it hosts a field`
      );
    }
  }
});

test('cover fields survive a replay rewind: same array, same plain fields, cover still applies', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  const live = sim.map.coverFields;
  assert.ok(Array.isArray(live) && live.length > 0, 'rustbasin has cover fields');
  const before = JSON.stringify(live);
  // Plain data only: numbers and strings, nothing the keyframe would have to rebuild
  for (const f of live) {
    for (const v of Object.values(f)) assert.ok(typeof v === 'number' || typeof v === 'string');
  }
  const kf = sim.captureKeyframe();
  sim.step(1 / 20);
  assert.equal(sim.restoreKeyframe(kf), true);
  assert.equal(sim.map.coverFields, live, 'the live array keeps its identity');
  assert.equal(JSON.stringify(sim.map.coverFields), before, 'same length, ids and values');
  const f = live[0];
  const inf = sim.spawnUnit(0, 'droid', f.x, f.z)!;
  assert.equal(sim.isUnitInCover(inf), true);
  const h0 = inf.hp;
  sim.damageUnit(inf, 100, null);
  assert.ok(Math.abs(h0 - inf.hp - 100 * f.damageMult) < 0.01, 'cover still cuts damage after the rewind');
});

// ---------------------------------------------------------------------------------------------
// Combat: what cover applies to (review item 11)
// ---------------------------------------------------------------------------------------------

test('cover combat: infantry only, every hit but radiation, through the projectile path, mutator off and parity', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  const cf = handField('cover_hand', WORLD_SIZE * 0.5, WORLD_SIZE * 0.5);
  const generatedCount = (sim.map.coverFields || []).length;
  sim.map.coverFields = [cf];

  const infIn = sim.spawnUnit(0, 'droid', cf.x, cf.z)!;
  const infOut = sim.spawnUnit(0, 'droid', cf.x + 30, cf.z)!;
  assert.equal(sim.isUnitInCover(infIn), true);
  assert.equal(sim.getCoverDamageMultiplier(infIn), cf.damageMult);
  assert.equal(sim.isUnitInCover(infOut), false);

  // Direct damageUnit
  let h0 = infIn.hp;
  sim.damageUnit(infIn, 100, null);
  assert.ok(Math.abs(h0 - infIn.hp - 100 * cf.damageMult) < 0.01);
  h0 = infOut.hp;
  sim.damageUnit(infOut, 100, null);
  assert.equal(h0 - infOut.hp, 100);

  // Radiation is not reduced
  infIn.hp = infIn.maxHp;
  h0 = infIn.hp;
  sim.damageUnit(infIn, 10, null, { isRadiation: true });
  assert.ok(Math.abs(h0 - infIn.hp - 10) < 0.01, 'radiation ignores cover');

  // Vehicles and aircraft get nothing
  const tank = sim.spawnUnit(0, 'tank', cf.x + 0.5, cf.z)!;
  const gunship = sim.spawnUnit(0, 'gunship', cf.x - 0.5, cf.z)!;
  assert.equal(sim.getCoverDamageMultiplier(tank), 1.0);
  assert.equal(sim.getCoverDamageMultiplier(gunship), 1.0);

  // A real weapon shot through the projectile path: same shooter and range, target in and out of cover
  tank.hp = 0;
  gunship.hp = 0;
  const shotDamage = (targetX: number): number => {
    const target = sim.spawnUnit(0, 'droid', targetX, cf.z + 2)!;
    const shooter = sim.spawnUnit(1, 'tank', targetX, cf.z + 2 - 9)!;
    shooter.turretYaw = 0;
    target.hp = target.maxHp;
    const before = target.hp;
    sim._fireWeapon(shooter, shooter.weapon!, target);
    for (let i = 0; i < 60 && sim.projectiles.length > 0; i++) sim._updateProjectiles(1 / 20);
    const dealt = before - target.hp;
    target.hp = 0;
    shooter.hp = 0;
    return dealt;
  };
  const dealtIn = shotDamage(cf.x);
  const dealtOut = shotDamage(cf.x + 40);
  assert.ok(dealtOut > 0, 'shell must land on the exposed target');
  assert.ok(
    Math.abs(dealtIn - dealtOut * cf.damageMult) < 0.5,
    `projectile damage in cover ${dealtIn} must be ${cf.damageMult} x ${dealtOut}`
  );

  // Mutator off: inert
  sim.mutators.sceneRules = false;
  assert.equal(sim.isUnitInCover(infIn), false);
  assert.equal(sim.getCoverDamageMultiplier(infIn), 1.0);
  sim.mutators.sceneRules = true;

  // Save and net snapshot: fields come from generation, so a restore regenerates the same set
  const base = new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 1337,
    mutators: { sceneRules: false },
  });
  const restored = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  assert.equal(restored.restoreState(base.serializeState()), true);
  assert.equal(restored.mutators.sceneRules, false);
  assert.deepEqual(restored.map.coverFields, base.map.coverFields);
  assert.equal(base.map.coverFields?.length, generatedCount);
  const guest = new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 1337,
    isNetClient: true,
  });
  assert.equal(guest.applyNetSnapshot(base.packNetSnapshot(0)), true);
  assert.equal(guest.mutators.sceneRules, false);
  assert.deepEqual(guest.map.coverFields, base.map.coverFields);
});

test('cover combat: field cover does not stack with wall cover, the stronger applies', () => {
  assert.equal(coverFieldMultiplierAfterWall(0.78, false), 0.78);
  assert.equal(coverFieldMultiplierAfterWall(0.78, true), 1, 'behind a wall a 0.78 field adds nothing');
  assert.ok(Math.abs(WALL_COVER_DAMAGE_MULT * coverFieldMultiplierAfterWall(0.5, true) - 0.5) < 1e-9);
  assert.equal(coverFieldMultiplierAfterWall(1, true), 1);

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  const cf = handField('cover_wall', WORLD_SIZE * 0.5, WORLD_SIZE * 0.5);
  sim.map.coverFields = [cf];
  const inf = sim.spawnUnit(0, 'droid', cf.x, cf.z)!;
  sim.isUnitBehindFriendlyWall = () => true;
  const h0 = inf.hp;
  sim.damageUnit(inf, 100, null);
  assert.ok(Math.abs(h0 - inf.hp - 70) < 0.01, `wall + field must take 70, got ${h0 - inf.hp}`);

  const info = getEntityInspectorData(sim as unknown as Parameters<typeof getEntityInspectorData>[0], inf)!;
  assert.ok(info.buffs.some((b) => /Wall Cover/.test(b.label)));
  assert.ok(info.buffs.some((b) => /Cover Field .*not with Wall Cover/.test(b.label)));
  assert.ok(
    info.stats.some((s) => s.id === 'armor' && s.value === '30%'),
    'inspector shows 30%, not 45%'
  );
});

// ---------------------------------------------------------------------------------------------
// Render: the ring writes only its own band (review item 8) and has its own contrast (item 7)
// ---------------------------------------------------------------------------------------------

test('cover ring: reveal writes only empty texels on the ring band; stains and the disc stay as baked', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  const cf = handField('cover_ring', 200.5, 180.5);
  sim.map.coverFields = [cf];

  const gl = createGroundLayersState();
  bakeGroundDecalMap(gl, sim.map);
  const px = gl.decalPixels;
  const size = gl.size;
  const scale = size / WORLD_SIZE;
  const decRad = DECAL_RADIUS_TABLE[2];
  const texel = (wx: number, wz: number): number => (Math.floor(wz * scale) * size + Math.floor(wx * scale)) * 4;

  // Hand-made baked content: a scorch stain and a hazard ring on the ring band, an oil overlay at the disc centre
  const onBand = texel(cf.x + decRad * 0.88, cf.z);
  const [sr, sg, sb, sa] = packDecalTexel(DECAL_ID.SCORCH_MARK, 0, 0, 1, 0, 0, 2, false);
  px.set([sr, sg, sb, sa], onBand);
  const hazardOnBand = texel(cf.x - decRad * 0.88, cf.z);
  const [hr, hg, hb, ha] = packDecalTexel(DECAL_ID.HAZARD_CHEVRON_RING, 3, 0, 1, 0, 0, 0, false);
  px.set([hr, hg, hb, ha], hazardOnBand);
  const atCentre = texel(cf.x, cf.z);
  const [or, og, ob, oa] = packDecalTexel(DECAL_ID.NONE, 0, 0, 1, 0, 0, 1, false);
  px.set([or, og, ob, oa], atCentre);
  const before = px.slice();

  sim._updateFog();
  const fog = sim.getTeamFog(0)!;
  fog.grid.fill(0);
  const renderSim = sim as unknown as Parameters<typeof syncGroundDecalFogAndRules>[1];
  assert.equal(syncGroundDecalFogAndRules(gl, renderSim, false).revealedCount, 0, 'unexplored: nothing drawn');

  fog.grid[cf.tz * sim.map.size + cf.tx] = FOG_VISIBLE;
  const rev = syncGroundDecalFogAndRules(gl, renderSim, false);
  assert.equal(rev.revealedCount, 1);

  const inner = decRad * COVER_RING_INNER_NORM - 1 / scale;
  let changed = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (
      px[i] === before[i] &&
      px[i + 1] === before[i + 1] &&
      px[i + 2] === before[i + 2] &&
      px[i + 3] === before[i + 3]
    )
      continue;
    changed++;
    const t = i / 4;
    const wx = ((t % size) + 0.5) / scale;
    const wz = (Math.floor(t / size) + 0.5) / scale;
    const d = Math.hypot(wx - cf.x, wz - cf.z);
    assert.ok(d >= inner - 1e-6 && d <= decRad + 1e-6, `changed texel at ${d.toFixed(2)}u is off the ring band`);
    const prevId = before[i] & 0x0f;
    assert.ok(prevId === DECAL_ID.NONE || (prevId >= 4 && prevId <= 6), `a baked decal ${prevId} was replaced`);
    assert.equal((px[i + 3] >> 5) & 3, (before[i + 3] >> 5) & 3, 'stain overlay bits are kept');
    assert.equal(px[i + 3] & 0x80, before[i + 3] & 0x80, 'wet-apron bit is kept');
    assert.equal(px[i] & 0x0f, DECAL_ID.NONE);
    assert.equal((px[i] >> 4) & 7, DECAL_HUE_ID.CYAN);
  }
  assert.ok(changed > 0, 'the ring must draw');
  assert.equal(px[onBand] & 0x0f, DECAL_ID.NONE, 'on the band a stain decal gives way to the ring');
  assert.equal((px[onBand + 3] >> 5) & 3, 2, 'and keeps its scorch overlay');
  assert.deepEqual([...px.slice(hazardOnBand, hazardOnBand + 4)], [hr, hg, hb, ha], 'hazard ring untouched');
  assert.deepEqual([...px.slice(atCentre, atCentre + 4)], [or, og, ob, oa], 'disc centre untouched');

  sim.mutators.sceneRules = false;
  assert.equal(syncGroundDecalFogAndRules(gl, renderSim, false).hiddenCount, 1);
  assert.deepEqual(px, before, 'hiding puts every byte back');

  // Shader: the cover ring has its own ink edge and glow branch
  assert.ok(TERRAIN_CEL_FS.includes('hasCoverOutline'));
  assert.ok(/coverInkW/.test(TERRAIN_CEL_FS) && /coverPaintW/.test(TERRAIN_CEL_FS));
});

test('cover ring: every generated field draws a ring, even on a stained ruin, and road paint survives (explicit seed)', () => {
  const sim = new Simulation({ mapId: 'quadrant_megaplex', enableAI: false, seed: 1337 });
  const fields = sim.map.coverFields || [];
  const gl = createGroundLayersState();
  bakeGroundDecalMap(gl, sim.map);
  const px = gl.decalPixels;
  const roadTexels = () => {
    let n = 0;
    for (let i = 0; i < px.length; i += 4) {
      const id = px[i] & 0x0f;
      if (id >= 10 && id <= 15) n++;
    }
    return n;
  };
  const roads = roadTexels();
  const before = px.slice();
  sim._updateFog();
  sim.getTeamFog(0)!.grid.fill(FOG_VISIBLE);
  const renderSim = sim as unknown as Parameters<typeof syncGroundDecalFogAndRules>[1];
  syncGroundDecalFogAndRules(gl, renderSim, false);
  assert.equal(gl.coverDecals.length, fields.length);
  for (const e of gl.coverDecals) {
    let ring = 0;
    for (let z = e.z0; z <= e.z1; z++) {
      for (let x = e.x0; x <= e.x1; x++) {
        const o = (z * gl.size + x) * 4;
        if (px[o] !== before[o] && (px[o] >> 4) % 8 === DECAL_HUE_ID.CYAN) ring++;
      }
    }
    assert.ok(ring > 0, `field at ${e.tx},${e.tz} must draw a ring`);
  }
  assert.equal(roadTexels(), roads, 'reveal keeps road paint');
  sim.mutators.sceneRules = false;
  syncGroundDecalFogAndRules(gl, renderSim, false);
  assert.deepEqual(px, before, 'hide restores every byte');
});

test('cover ring and inspector: only a generated field counts, gated by fog and the mutator', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  const sceneSites = (sim.map.sceneSites || []) as Array<{
    id: string;
    x: number;
    z: number;
    rule?: unknown;
    hazardKind?: unknown;
  }>;
  const site = sceneSites.find((s) => s && !s.rule && !s.hazardKind);
  assert.ok(site, 'expected a scene site');
  const cf = handField('cover_insp', site.x, site.z, 6.5, 0.78, site.id);

  sim._updateFog();
  const fog = sim.getTeamFog(0)!;
  fog.grid.fill(FOG_VISIBLE);

  const simObj = sim as unknown as Parameters<typeof describeMapObject>[0];

  // The generated field is the sole target. Its host scenery has no
  // hitbox of its own, even when the field is hidden or disabled.
  const field = { kind: 'cover_field', id: cf.id };
  const scene = { kind: 'vignette', id: site.id };
  const pickCover = () => pickMapObjectAtScreen(simObj, 0, 0, 0, null, 0, 0, { wx: cf.x, wz: cf.z });
  sim.map.coverFields = [];
  assert.equal(describeMapObject(simObj, scene, 0), null);
  assert.equal(describeMapObject(simObj, field, 0), null);

  sim.map.coverFields = [cf];
  assert.equal(pickCover()?.id, cf.id);
  const shown = describeMapObject(simObj, field, 0)!;
  assert.equal(shown.cover, cf);
  assert.match(shown.ringBadge, /INFANTRY COVER/);
  assert.match(shown.benefit, /non-radiation/);
  assert.match(shown.benefit, /does not stack with wall cover/);
  assert.equal(describeMapObject(simObj, scene, 0), null);

  fog.grid.fill(0);
  assert.equal(pickCover(), null);
  assert.equal(describeMapObject(simObj, field, 0), null);

  fog.grid.fill(FOG_VISIBLE);
  sim.mutators.sceneRules = false;
  assert.equal(pickCover(), null);
  assert.equal(describeMapObject(simObj, field, 0), null);
  assert.equal(describeMapObject(simObj, scene, 0), null);

  // Unit inspector: infantry in the field show the buff and 22%, a tank shows nothing
  sim.mutators.sceneRules = true;
  const droid = sim.spawnUnit(0, 'droid', cf.x, cf.z)!;
  const tank = sim.spawnUnit(0, 'tank', cf.x + 0.5, cf.z)!;
  const inspSim = sim as unknown as Parameters<typeof getEntityInspectorData>[0];
  const droidInfo = getEntityInspectorData(inspSim, droid)!;
  assert.ok(droidInfo.buffs.some((b) => /Cover Field/.test(b.label)));
  assert.ok(droidInfo.stats.some((st) => st.id === 'armor' && st.value === '22%'));
  assert.equal(
    getEntityInspectorData(inspSim, tank)!.buffs.some((b) => /Cover Field/.test(b.label)),
    false
  );
  sim.mutators.sceneRules = false;
  assert.equal(
    getEntityInspectorData(inspSim, droid)!.buffs.some((b) => /Cover Field/.test(b.label)),
    false
  );

  // The ring is baked only from generated fields
  const gl = createGroundLayersState();
  sim.map.coverFields = [];
  bakeGroundDecalMap(gl, sim.map);
  assert.equal(gl.coverDecals.length, 0);
});

// ---------------------------------------------------------------------------------------------
// AI: perception from known fields only (item 6) and what "uses cover" means (item 3)
// ---------------------------------------------------------------------------------------------

function aiScene() {
  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'hard',
    seed: 1337,
    enableAI: false,
  });
  sim.time = 100;
  const home = sim.map.tileToWorld(sim.map.spawns[1].tx, sim.map.spawns[1].tz);
  const enemyHome = sim.map.tileToWorld(sim.map.spawns[0].tx, sim.map.spawns[0].tz);
  return { sim, home, enemyHome };
}

function pointToward(from: { x: number; z: number }, to: { x: number; z: number }, dist: number) {
  const d = Math.hypot(to.x - from.x, to.z - from.z) || 1;
  return { x: from.x + ((to.x - from.x) / d) * dist, z: from.z + ((to.z - from.z) / d) * dist };
}

test('cover AI: an enemy is judged in cover only from fields this team has explored', () => {
  const { sim, home, enemyHome } = aiScene();
  // A wide hand-made field whose centre lies far outside the scout's sight, with its edge next to the scout
  const centre = pointToward(home, enemyHome, 150);
  const edge = pointToward(centre, home, 46);
  const cf = handField('cover_wide', centre.x, centre.z, 50);
  sim.map.coverFields = [cf];
  const scout = sim.spawnUnit(1, 'scout', edge.x + 2, edge.z)!;
  sim.setUnitStance([scout.id], 'hold');
  const enemy = sim.spawnUnit(0, 'droid', edge.x, edge.z)!;
  sim.setUnitStance([enemy.id], 'hold');
  sim._updateFog();

  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const fog1 = sim.updateTeamFog(1)!;
  assert.equal(fog1.isWorldExplored(cf.x, cf.z), false, 'field centre must start unexplored');
  const snap = perc.perceive(true)!;
  assert.equal(snap.knownCoverFields.length, 0);
  const rec = snap.knownEnemyUnits.get(enemy.id);
  assert.ok(rec, 'enemy at the field edge is visible');
  assert.equal(rec.inCover, false, 'an unexplored field must not mark the enemy as in cover');

  // Explore the centre: now the field is known and the enemy reads as in cover
  const scout2 = sim.spawnUnit(1, 'scout', cf.x, cf.z)!;
  sim.setUnitStance([scout2.id], 'hold');
  sim._updateFog();
  sim.time += 1;
  const snap2 = perc.perceive(true)!;
  assert.equal(snap2.knownCoverFields.length, 1);
  assert.equal(snap2.knownEnemyUnits.get(enemy.id)?.inCover, true);
});

test('cover AI: idle infantry beyond the reserve stand in a known field past the old 115 u limit, never an unexplored one', () => {
  const { sim, home, enemyHome } = aiScene();
  const at = pointToward(home, enemyHome, 130);
  assert.ok(130 <= COVER_STAGING_REACH);
  const cf = handField('cover_stage', at.x, at.z);
  sim.map.coverFields = [cf];

  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const cmd = new AISquadCommander(sim, 1, AI_DIFFICULTIES.hard);
  const moves: Array<{ ids: number[]; wx: number; wz: number; opts?: unknown }> = [];
  sim.issueMove = (ids, wx, wz, opts) => {
    moves.push({ ids: Array.isArray(ids) ? [...ids] : [ids], wx, wz, opts });
    return true;
  };
  for (let i = 0; i < 6; i++) sim.spawnUnit(1, 'droid', home.x - 6 + (i % 3) * 2, home.z + 4 + Math.floor(i / 3) * 2);
  const myUnits = () => sim.units.filter((u) => u && u.team === 1 && u.hp > 0);

  // Unexplored: unknown to perception, zero on the cover layer, no move toward it
  sim._updateFog();
  const fogBefore = sim.updateTeamFog(1)!;
  assert.equal(fogBefore.isWorldExplored(cf.x, cf.z), false);
  const snap0 = perc.perceive(true)!;
  assert.equal(snap0.knownCoverFields.length, 0);
  imap.update(sim, 1, snap0, true);
  assert.equal(imap.sample('cover', cf.x, cf.z), 0);
  cmd._handleCoverPositioning(myUnits(), fogBefore, snap0, home);
  assert.equal(moves.length, 0);
  assert.equal(cmd.coverUnitIds.size, 0);

  // Explored: the group beyond the reserve moves in together, capped by capacity
  const scout = sim.spawnUnit(1, 'scout', cf.x, cf.z)!;
  sim.setUnitStance([scout.id], 'hold');
  sim._updateFog();
  sim.time += 1;
  const fogAfter = sim.updateTeamFog(1)!;
  const snap1 = perc.perceive(true)!;
  assert.equal(snap1.knownCoverFields.length, 1);
  cmd._handleCoverPositioning(myUnits(), fogAfter, snap1, home);
  const infantryIdle = myUnits().filter((u) => u.type === 'droid').length;
  const expected = Math.min(COVER_FIELD_CAPACITY, infantryIdle - cmd.garrisonReserve);
  assert.ok(expected >= 2);
  assert.equal(cmd.coverUnitIds.size, expected, 'every recruit beyond the reserve is assigned, not one per pass');
  assert.equal(moves.length, 1);
  assert.equal(moves[0].ids.length, expected);
  assert.ok(Math.hypot(moves[0].wx - cf.x, moves[0].wz - cf.z) < 1e-6);
  assert.ok(!moves[0].ids.includes(scout.id), 'only infantry take cover');

  // A unit that went idle elsewhere walks back in
  moves.length = 0;
  const strayId = [...cmd.coverUnitIds][0];
  const stray = sim.units.find((u) => u.id === strayId)!;
  stray.x = home.x;
  stray.z = home.z;
  stray.state = 'IDLE';
  cmd._handleCoverPositioning(myUnits(), fogAfter, snap1, home);
  assert.ok(moves.some((m) => m.ids.includes(strayId)));

  // A unit another role has taken (here: defending) leaves the cover set and is not walked back
  moves.length = 0;
  stray.state = 'IDLE';
  cmd.activeDefendingIds.add(strayId);
  cmd._handleCoverPositioning(myUnits(), fogAfter, snap1, home);
  assert.equal(cmd.coverUnitIds.has(strayId), false);
  assert.ok(!moves.some((m) => m.ids.includes(strayId)));
  cmd.activeDefendingIds.delete(strayId);

  // A forming wave is left alone: with enough idle units for a wave, nothing is recruited or moved
  for (let i = 0; i < 12; i++) sim.spawnUnit(1, 'droid', home.x + 4 + (i % 4) * 2, home.z - 4 - Math.floor(i / 4) * 2);
  const assignedBefore = cmd.coverUnitIds.size;
  moves.length = 0;
  cmd._handleCoverPositioning(myUnits(), fogAfter, snap1, home);
  assert.equal(moves.length, 0);
  assert.equal(cmd.coverUnitIds.size, assignedBefore);

  // Mutator off: assignments cleared
  sim.mutators.sceneRules = false;
  cmd._handleCoverPositioning(myUnits(), fogAfter, snap1, home);
  assert.equal(cmd.coverUnitIds.size, 0);
});

test('cover AI: a field next to home may be held by the garrison reserve itself', () => {
  const { sim, home, enemyHome } = aiScene();
  const at = pointToward(home, enemyHome, COVER_RESERVE_REACH - 5);
  const cf = handField('cover_home', at.x, at.z);
  sim.map.coverFields = [cf];
  const cmd = new AISquadCommander(sim, 1, AI_DIFFICULTIES.hard);
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const moves: Array<{ ids: number[]; wx: number; wz: number }> = [];
  sim.issueMove = (ids, wx, wz) => {
    moves.push({ ids: Array.isArray(ids) ? [...ids] : [ids], wx, wz });
    return true;
  };
  const reserve = cmd.garrisonReserve;
  for (let i = 0; i < reserve; i++) sim.spawnUnit(1, 'droid', home.x - 4 + i * 2, home.z + 4);
  const scout = sim.spawnUnit(1, 'scout', cf.x, cf.z)!;
  sim.setUnitStance([scout.id], 'hold');
  sim._updateFog();
  const fog = sim.updateTeamFog(1)!;
  const snap = perc.perceive(true)!;
  assert.equal(snap.knownCoverFields.length, 1);
  cmd._handleCoverPositioning(
    sim.units.filter((u) => u && u.team === 1 && u.hp > 0),
    fog,
    snap,
    home
  );
  const idleDroids = sim.units.filter((u) => u && u.team === 1 && u.hp > 0 && u.type === 'droid').length;
  assert.ok(idleDroids >= reserve);
  assert.equal(
    cmd.coverUnitIds.size,
    Math.min(COVER_FIELD_CAPACITY, idleDroids),
    'the reserve stands in a field this close to home'
  );
});

test('cover AI: staging and attack field choice (pure)', () => {
  const home = { x: 50, z: 50 };
  const enemy = { x: 330, z: 330 };
  const near = { id: 'a', x: 120, z: 120, radius: 6.5 }; // ~99 from home, on our side
  const enemySide = { id: 'b', x: 260, z: 260, radius: 6.5 }; // nearer the enemy
  const far = { id: 'c', x: 200, z: 50, radius: 6.5 }; // 150.0 from home
  assert.equal(pickStagingCoverField([enemySide, near], home, enemy), near);
  assert.equal(pickStagingCoverField([enemySide], home, enemy), null, 'never stage on the enemy side');
  assert.equal(pickStagingCoverField([far], home, null), far);
  assert.equal(pickStagingCoverField([{ ...far, x: 201 }], home, null), null, 'beyond reach');
  assert.equal(pickStagingCoverField([], home, null), null);

  const target = { x: 300, z: 300 };
  const from = { x: 150, z: 150 };
  const approach = { id: 'p', x: 275, z: 275, radius: 6.5 }; // ~35 from target, on the approach
  const behind = { id: 'q', x: 325, z: 325, radius: 6.5 }; // past the target
  const onTop = { id: 'r', x: 305, z: 300, radius: 6.5 }; // within 10 of the target
  const tooFar = { id: 's', x: 250, z: 250, radius: 6.5 }; // ~71 from target
  assert.equal(pickAttackCoverField([behind, onTop, tooFar, approach], target, from), approach);
  assert.equal(pickAttackCoverField([behind, onTop, tooFar], target, from), null);
});

test('cover inspectable map objects: fog-gated and sceneRules-gated cover_field readout (#177)', () => {
  const cf = handField('cf_inspect', 90, 90, 6.5, 0.78, 'site_remnant');
  const sim = {
    tick: 1,
    mutators: { sceneRules: true },
    map: {
      coverFields: [cf],
      sceneSites: [{ id: 'site_remnant', kitId: 'megastructure_remnant', name: 'Collapsed Metro Arcade' }],
    },
    fog: {
      version: 1,
      isWorldExplored: (x: number, z: number) => Math.hypot(x - cf.x, z - cf.z) < 5,
    },
  };
  const simLike = sim as unknown as Parameters<typeof getInspectableMapObjects>[0];

  const stubs = getInspectableMapObjects(simLike, 0);
  const stub = stubs.find((s) => (s.kind as string) === 'cover_field' && s.id === 'cf_inspect');
  assert.ok(stub, 'explored cover field is exposed as an inspectable map object');

  const desc = describeMapObject(simLike, { kind: 'cover_field', id: 'cf_inspect' }, 0);
  assert.ok(desc, 'describeMapObject describes cover_field');
  assert.match(desc.title, /COVER FIELD/);
  assert.match(desc.subtitle, /-22% INCOMING DMG/);
  assert.match(desc.howToUse, /infantry/i);

  // Hidden in unexplored fog
  sim.fog = { version: 2, isWorldExplored: () => false };
  assert.equal(
    getInspectableMapObjects(simLike, 0).some((s) => (s.kind as string) === 'cover_field'),
    false,
    'unexplored cover field is hidden from inspection'
  );

  // Disabled when sceneRules mutator is off
  sim.fog = { version: 3, isWorldExplored: () => true };
  sim.mutators.sceneRules = false;
  assert.equal(
    getInspectableMapObjects(simLike, 0).some((s) => (s.kind as string) === 'cover_field'),
    false,
    'cover_field hidden when sceneRules is disabled'
  );
  assert.equal(describeMapObject(simLike, { kind: 'cover_field', id: 'cf_inspect' }, 0), null);
});
