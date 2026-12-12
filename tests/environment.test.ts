import { createSignageMockGl } from './mapRenderBatchHelpers.js';
import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import { districtSkins, variants } from '../src/assets/environment/catalog.js';
import { composeNeighborhoods, ScenicLot } from '../src/engine/render/neighborhoods.js';
import { buildTerrainRelief } from '../src/engine/render/terrainRelief.js';
import { BIOME } from '../src/game/map/constants.js';
import { maglevClearance } from '../src/game/map/maglevClearance.js';
import { HtmlSignageAtlas, extractSignageStateFromSim } from '../src/engine/htmlSignageAtlas.js';
import { PROP_SIGNAGE_MOUNTS } from '../src/engine/render/signagePass.js';
import { CACHE_TYPES, TECH_LANDMARKS } from '../src/game/expansionConfig.js';
import { Simulation } from '../src/game/simulation.js';

const library = buildCpuModels();
const models = { ...library.props, ...library.scenery };
test('environment: district families and alternates have unique single-batch bodies and measured envelopes', () => {
  const sets = Object.values(districtSkins);
  assert.ok(sets.length >= 16);
  for (const slots of sets) assert.ok(slots.length >= 6);
  const ids = [...sets.flat(), ...Object.values(variants).flat()];
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(library.scenery?.[id], id);
  for (const [id, m] of Object.entries(models)) {
    const mesh = m.mesh!;
    assert.equal(m.parts.body.mesh, mesh);
    assert.ok(mesh.vertexCount > 0 && mesh.triangleCount > 0, id);
    assert.ok(mesh.vertices.every(Number.isFinite), id);
    assert.ok(
      mesh.indices.every((x) => x < mesh.vertexCount),
      id
    );
    const radius = m.lotRadius as number;
    assert.ok(radius > 0 && Number.isFinite(radius), id);
    for (let i = 0; i < mesh.vertices.length; i += 14) {
      if (Math.hypot(mesh.vertices[i], mesh.vertices[i + 2]) > radius + 0.00001) assert.fail(id + ' outside lot');
    }
  }
  for (const m of PROP_SIGNAGE_MOUNTS.guestMarquee) assert.equal(m.slotType, 'roster');
});

test('neighborhoods: layered skyline and state-driven destruction without changing prop or pathfinder identities', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const map = sim.map;
  const before = map.props!.map((p) => ({ ...p }));
  const grid = map.walkGrid.slice();
  const plan = composeNeighborhoods(map, models);
  assert.deepEqual(map.props, before);
  assert.deepEqual(map.walkGrid, grid);
  const again = composeNeighborhoods(map, models);
  const key = (p: (typeof plan)[number]) => [p.type, p.x, p.z, p.yaw, p.scale];
  assert.deepEqual(plan.map(key), again.map(key));
  const bands: number[][] = [[], [], []];
  const named = new Set<string>();
  for (const p of plan) {
    if (!(p instanceof ScenicLot) || !p.quarter || !p.stage?.startsWith('district_')) continue;
    named.add(p.quarter);
    const closest = Math.min(
      ...map
        .urbanDistricts!.filter((d) => d.kind === 'megacity_core')
        .map((d) => Math.hypot(p.x! / 2 - 0.5 - d.cx, p.z! / 2 - 0.5 - d.cz) / (d.radius ?? 16))
    );
    if (closest >= 1.02) continue;
    const v = models[p.type].mesh!.vertices;
    let y = 0;
    for (let i = 1; i < v.length; i += 14) y = Math.max(y, v[i]);
    bands[closest < 0.31 ? 0 : closest < 0.66 ? 1 : 2].push(y * p.scale);
  }
  const [inner, mid, outer] = bands.map((b) => b.reduce((a, v) => a + v, 0) / b.length);
  assert.ok(inner > mid * 1.25 && mid > outer * 1.25, JSON.stringify([inner, mid, outer]));
  assert.ok(named.size >= 9);
  const lot = plan.find((p) => p instanceof ScenicLot && p.hp) as ScenicLot;
  assert.ok(lot);
  lot.source.hp = 0;
  lot.source.state = 'destroyed';
  lot.source.colorStyle = 10;
  assert.equal(lot.hp, 0);
  assert.equal(lot.state, 'destroyed');
  assert.equal(lot.colorStyle, 10);
});

test('rail cutting: visible rock clears the full swept track, decorative piers use deep water only', () => {
  const size = 32,
    s = size * size,
    biomes = new Uint8Array(s).fill(BIOME.DIRT);
  const map = {
    size,
    biomes,
    walkGrid: new Uint8Array(s),
    heights: new Float32Array(s),
    cornerHeights: new Float32Array((size + 1) ** 2),
    maglevRoute: [
      { x: 5, z: 9 },
      { x: 55, z: 9 },
      { x: 55, z: 55 },
      { x: 5, z: 55 },
    ],
    urbanDistricts: [{ cx: 12, cz: 10, radius: 9, kind: 'megacity_core' }],
    props: [{ x: 25, z: 9, type: 'neonLanternArch', passable: true }],
  };
  biomes[4 * size + 15] = BIOME.CLIFF;
  assert.equal(buildTerrainRelief(map), null);
  biomes[4 * size + 15] = BIOME.DIRT;
  for (let i = 13; i < 25; i++) biomes.fill(BIOME.WATER, i * size + 7, i * size + 23);
  const visible = composeNeighborhoods(map, models);
  assert.equal(visible[0].type, 'railInspectionPad');
  assert.ok(visible.length > 1);
  for (const p of visible.slice(1)) {
    assert.equal(p.stage, 'marina');
    assert.equal(biomes[Math.floor(p.z! / 2) * size + Math.floor(p.x! / 2)], BIOME.WATER);
    assert.ok(maglevClearance(map.maglevRoute, p.x!, p.z!) >= 3);
  }
});

test('guest broadcast cycles sanitized public lobby names, skips AI and contains no HQ telemetry', () => {
  const atlas = new HtmlSignageAtlas(createSignageMockGl(), null);
  const match = {
    teams: [
      { isHuman: true, name: '<b>Lyra</b>' },
      { isHuman: false, name: 'bot' },
      { isHuman: true, name: 'MOSS' },
    ],
    buildings: [{ type: 'yard', team: 0, hp: 731, maxHp: 1000, yardTier: 3 }],
  };
  const tile = (time: number) => atlas._buildTileDescriptors(extractSignageStateFromSim(match, {}, time))[2];
  assert.equal(tile(0).title, 'LYRA');
  assert.equal(tile(9).title, 'MOSS');
  assert.equal(tile(18).streetGuest, undefined);
  assert.equal(tile(27).title, 'LYRA');
  const old = tile(1);
  match.buildings[0].hp = 34;
  assert.deepEqual(tile(1), old);
  match.teams[2].isHuman = false;
  assert.equal(tile(1).streetGuest, undefined);
});

test('landmarks: each revealed cache and technology has its own model, and neutral machinery retains independent pivots', () => {
  const expansion = library.expansion!;
  const ids = [
    ...Object.keys(TECH_LANDMARKS),
    ...Object.keys(CACHE_TYPES).filter((id) => id !== 'voltaic_decoy'),
    'supply_drop_pod',
    'sentry_mech',
    'rogue_turret',
    'sacred_resonator',
    'core_socket_ring',
    'singularity_core',
    'garrison_strongpoint',
    'corporate_vault',
    'rail_waystation',
  ];
  const sites = [
    ...ids.map((id) => expansion[id]),
    library.buildings.salvageNode,
    library.features!.scrapPile,
    library.features!.wreckagePile,
    library.crystals.seep,
    ...['stealth_biopark_tree', 'geovent_plume', 'cryo_leak_tank', 'street_transformer'].map(
      (id) => library.wave2![id]
    ),
  ];
  assert.equal(new Set(sites.map((site) => site.mesh)).size, sites.length);
  for (const site of sites) {
    const parts = Object.values(site.parts);
    assert.equal(site.mesh, site.parts.body.mesh);
    let triangles = 0;
    for (const { mesh, pivot, parent } of parts) {
      triangles += mesh.triangleCount;
      assert.ok(mesh.vertices.every(Number.isFinite) && pivot.every(Number.isFinite), site.id);
      assert.ok(
        mesh.indices.every((k) => k < mesh.vertexCount),
        site.id
      );
      if (parent) assert.ok(site.parts[parent], site.id);
    }
    assert.ok(triangles > 0 && triangles <= 1800, site.id + ' geometry budget');
    assert.ok(parts.length <= 4, site.id + ' draw budget');
  }
  const cargo = library.features!.scrapPile.parts.cargo;
  assert.deepEqual(cargo.pivot, [0, 0.2, 0]);
  assert.ok(cargo.mesh.triangleCount > library.features!.scrapPile.parts.body.mesh.triangleCount);
  assert.equal(library.features!.wreckagePile.parts.cargo, undefined);
  assert.deepEqual(library.buildings.salvageNode.parts.ring.pivot, [0, 1.94, 0]);
  assert.deepEqual(expansion.singularity_core.parts.ring.pivot, expansion.singularity_core.parts.ringInner.pivot);
  assert.equal(expansion.rogue_turret.parts.barrel.parent, 'turret');
  assert.ok(expansion.sentry_mech.parts.legL.pivot[0] < 0 && expansion.sentry_mech.parts.legR.pivot[0] > 0);
});
