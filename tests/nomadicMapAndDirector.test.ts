import { describe, expect, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE } from '../src/engine/math.js';
import {
  CACHE_PICKUP_RADIUS,
  NOMADIC_ORBITAL_POD_INTERVAL,
  ORBITAL_POD_INTERVAL,
} from '../src/game/cacheVaultSystem.js';
import {
  MAP_CATALOG,
  MAPS,
  NOMAD_MAPS,
  NOMAD_MAP_BY_ID,
  NOMAD_MAP_CATALOG,
  SIM_DT,
  getMapsForMode,
} from '../src/game/config.js';
import { CRYSTAL_STARFIRE } from '../src/game/crystalSim.js';
import { DISASTER_TYPES, NOMADIC_DISASTER_CADENCE } from '../src/game/disasterSystem.js';
import { BIOME, generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { NOMAD_MAP_SEEDS } from '../src/game/map/presetsNomad.js';
import { NOMADIC_OASIS_FIRST_DELAY_SEC, NOMADIC_STAGNANT_CAMP_MIN_SEC } from '../src/game/nomadicSystem.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import { assertCoverRows } from './mapAuditCoverShared.js';
import {
  SWEEP_DISTRICT_KERB_ACCENT_SHARE_CEILING,
  assertPhase1Rows,
  assertPhase2aRows,
  assertPhase2bRows,
  assertPhase3Rows,
  assertPhase5Rows,
} from './mapAuditShared.js';
import { deepClone } from './testModeHelpers.js';
import {
  asSimMap,
  checkpointHash,
  deployStartingMcv,
  makeNomadicSim as makeBaseNomadicSim,
  type NomadicSimOpts,
} from './modeBatchHelpers.js';

function makeNomadicSim(opts: NomadicSimOpts = {}): Simulation {
  return makeBaseNomadicSim({
    mapId: 'caravan_wastes',
    seed: 20101,
    players: 2,
    nomadicConfig: { depletionRate: 'fast', buildingCap: 14, ...(opts.nomadicConfig || {}) },
    ...opts,
  });
}

describe('Caravan Wastes & Nomadic Map Catalog (#201)', () => {
  test('preserves 21 skirmish presets in MAP_CATALOG and surfaces caravan_wastes in getMapsForMode("nomadic_mcv")', () => {
    const skirmishPresets = MAP_CATALOG.filter((m) => m.id !== 'procedural');
    expect(skirmishPresets.length).toBe(27);
    expect(skirmishPresets.some((m) => m.id === 'caravan_wastes')).toBe(false);

    expect(NOMAD_MAPS.map((m) => m.id)).toEqual(['caravan_wastes']);
    expect(NOMAD_MAP_CATALOG.map((m) => m.id)).toEqual(['caravan_wastes']);
    expect(NOMAD_MAP_BY_ID.caravan_wastes).toBeDefined();
    expect(MAPS.caravan_wastes).toBeDefined();
    expect(MAPS.caravan_wastes.theme).toBe('wasteland');
    expect(MAPS.caravan_wastes.configurablePlayers).toEqual([2, 4, 5, 6]);
    expect(MAPS.caravan_wastes.modeTags).toEqual(['nomadic_mcv']);

    const nomadMaps = getMapsForMode('nomadic_mcv');
    expect(nomadMaps[0].id).toBe('caravan_wastes');
    for (const preset of skirmishPresets) {
      expect(nomadMaps.some((m) => m.id === preset.id)).toBe(true);
    }

    const skirmMaps = getMapsForMode('skirmish');
    expect(skirmMaps.some((m) => m.id === 'caravan_wastes')).toBe(false);
    const siegeMaps = getMapsForMode('siege_protocol');
    expect(siegeMaps.some((m) => m.id === 'caravan_wastes')).toBe(false);
  });

  test('caravan_wastes generates deterministically with 7 oasis basins, ambush gorges, cryo bottlenecks, and MCV-wide highways', () => {
    const a = generateMap('caravan_wastes', NOMAD_MAP_SEEDS.caravan_wastes, { players: 4 });
    const b = generateMap('caravan_wastes', NOMAD_MAP_SEEDS.caravan_wastes, { players: 4 });
    expect(a.spawns).toEqual(b.spawns);
    expect(a.heights).toEqual(b.heights);
    expect(a.biomes).toEqual(b.biomes);
    expect(a.oasisBasins).toEqual(b.oasisBasins);

    expect(a.theme).toBe('wasteland');
    expect(a.oasisBasins?.length).toBe(7);
    expect(a.stealthParks?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(a.cryoLeaks?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(a.geoVents?.length ?? 0).toBeGreaterThanOrEqual(4);

    // Every oasis basin center has walkable, MCV-deployable ground
    const sim = makeNomadicSim({ map: a, seed: NOMAD_MAP_SEEDS.caravan_wastes, players: 4 });
    let deployableBasins = 0;
    for (const basin of a.oasisBasins || []) {
      const mcvTx = Math.floor(basin.tx) - 2;
      const mcvTz = Math.floor(basin.tz) - 2;
      if (sim.canDeployMcvAt(0, mcvTx, mcvTz)) deployableBasins++;
    }
    expect(deployableBasins).toBeGreaterThanOrEqual(6);

    // Wide MCV-friendly highway clearance (at least 3-tile wide continuous asphalt runs on cross-canyon arteries)
    const mid = Math.floor(MAP_SIZE * 0.5);
    let asphaltBandWidth = 0;
    for (let dz = -5; dz <= 5; dz++) {
      if (a.biomes[(mid + dz) * MAP_SIZE + (mid - 16)] === BIOME.ASPHALT) asphaltBandWidth++;
    }
    expect(asphaltBandWidth).toBeGreaterThanOrEqual(3);
  });

  for (const players of [2, 4, 5, 6]) {
    test(`caravan_wastes passes full auditMap across ${players}P`, () => {
      const map = generateMap('caravan_wastes', undefined, { players });
      const report = auditMap(map);
      const key = `caravan_wastes:${players}p`;

      expect(map.spawns.length).toBe(players);
      assertPhase1Rows(key, report);
      assertPhase2aRows(key, report, { lowerBounds: true });
      assertPhase2bRows(key, report, { cutCrossings: true, maxDiff: 0.15 });
      assertPhase3Rows(key, report, { ceiling: SWEEP_DISTRICT_KERB_ACCENT_SHARE_CEILING });
      assertPhase5Rows(key, report);
      assertCoverRows(key, map, report, true);
    });
  }

  test('all 21 existing skirmish presets initialize cleanly in Nomadic Protocol', () => {
    const skirmishPresets = MAP_CATALOG.filter((m) => m.id !== 'procedural');
    expect(skirmishPresets.length).toBe(27);
    for (const meta of skirmishPresets) {
      const sim = new Simulation({
        mapId: meta.id,
        enableAI: false,
        seed: 201,
        gameMode: 'nomadic_mcv',
      });
      expect(sim.gameMode).toBe('nomadic_mcv');
      expect(sim.nomadic?.active).toBe(true);
      expect(sim.buildings.length).toBe(0);
      expect(sim.units.filter((u) => u.team === 0 && u.type === 'mcv').length).toBe(1);
    }
  });
});

describe('Migration Director (#201)', () => {
  test('uses zero Math.random calls in Migration Director and Caravan Wastes modules', () => {
    const files = [
      'src/game/nomadicSystem.ts',
      'src/game/cacheVaultSystem.ts',
      'src/game/crystalSim.ts',
      'src/game/disasterSystem.ts',
      'src/game/map/presetsNomad.ts',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(/\bMath\.random\b/.test(src), false, `${rel} must not use Math.random()`);
    }
  });

  test('periodically triggers Starfire Oasis Blooms and fresh Scrap Drops in uncontested basins with global radar pings', () => {
    const sim = makeNomadicSim({ seed: 2011, players: 2 });
    const nom = sim.nomadic;
    assert.ok(nom && nom.active);
    assert.equal(nom.getState().director.oasisBloomsTriggered, 0);
    assert.equal(nom.getState().director.nextOasisBloomIn, NOMADIC_OASIS_FIRST_DELAY_SEC);

    // Exhaust map resources after 130s to verify drought acceleration triggers a bloom without waiting forever
    nom.elapsedSec = 132;
    nom.nextOasisBloomTimer = 10;
    sim.crystalSim.amount.fill(0);
    sim.crystalSim.variant.fill(0);
    sim.crystalSim.rebuildRenderData();
    for (const sf of sim.scrapFields) sf.amount = 0;

    const scrapCountBefore = sim.scrapFields.length;
    const stepsForBloom = Math.ceil(6.0 / SIM_DT); // Drought runs countdown at 2x speed (10s -> 5s)
    for (let i = 0; i < stepsForBloom; i++) sim.step(SIM_DT);

    const stateAfter = nom.getState();
    expect(stateAfter.director.oasisBloomsTriggered).toBe(1);
    expect(stateAfter.activeOases.length).toBe(1);

    const oasis = stateAfter.activeOases[0];
    expect(oasis.exposed).toBe(true);
    expect(oasis.pinged).toBe(true);
    expect(oasis.crystalTiles).toBeGreaterThanOrEqual(10);
    expect(sim.scrapFields.length).toBe(scrapCountBefore + 1);

    // Verify Starfire crystals were seeded at the oasis basin
    let starfireCount = 0;
    for (let dz = -5; dz <= 5; dz++) {
      for (let dx = -5; dx <= 5; dx++) {
        const tx = oasis.tx + dx;
        const tz = oasis.tz + dz;
        if (!sim.map.inBounds(tx, tz)) continue;
        const idx = tz * MAP_SIZE + tx;
        if (sim.crystalSim.variant[idx] === CRYSTAL_STARFIRE && sim.crystalSim.amount[idx] > 0) {
          starfireCount++;
        }
      }
    }
    expect(starfireCount).toBeGreaterThanOrEqual(10);

    // Verify fresh Scrap Drop is present & positive Alloy
    const scrapDrop = sim.scrapFields.find((sf) => sf.id === oasis.scrapFieldId);
    assert.ok(scrapDrop);
    expect(scrapDrop.amount).toBeGreaterThanOrEqual(1200);

    // Verify uncontested standoff from player spawns
    for (const sp of sim.map.spawns) {
      expect(Math.hypot(oasis.tx - sp.tx, oasis.tz - sp.tz)).toBeGreaterThanOrEqual(18);
    }

    // Verify global radar ping emitted
    const oasisPing = sim.alertPings.find((p) => p.kind === 'oasis' && Math.hypot(p.x - oasis.x, p.z - oasis.z) < 2);
    assert.ok(oasisPing);
    expect(oasisPing.label).toContain('STARFIRE OASIS BLOOM');
  });

  test('accelerates Orbital Supply Drop-Pods along transit highways while keeping Skirmish cadence unchanged', () => {
    const skirmSim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 2012 });
    expect(skirmSim.caches.dropTimer).toBe(ORBITAL_POD_INTERVAL);

    const nomSim = makeNomadicSim({ seed: 2012, players: 2 });
    expect(nomSim.caches.dropTimer).toBe(NOMADIC_ORBITAL_POD_INTERVAL);
    expect(NOMADIC_ORBITAL_POD_INTERVAL).toBeLessThan(ORBITAL_POD_INTERVAL);

    const initialCaches = nomSim.caches.caches.length;
    const steps = Math.ceil((NOMADIC_ORBITAL_POD_INTERVAL + 0.5) / SIM_DT);
    for (let i = 0; i < steps; i++) nomSim.step(SIM_DT);

    assert.ok(nomSim.nomadic);
    expect(nomSim.nomadic.getState().director.dropPodsTriggered).toBeGreaterThanOrEqual(1);
    const dropPods = nomSim.caches.caches.filter((c) => c.isDropPod);
    expect(dropPods.length).toBeGreaterThanOrEqual(1);
    expect(nomSim.caches.caches.length).toBeGreaterThanOrEqual(initialCaches + 1);

    const pod = dropPods[0];
    expect(['alloy_pallet', 'nano_kit', 'combat_chip']).toContain(pod.kind);
    const cachePing = nomSim.alertPings.find((p) => p.kind === 'cache' && Math.hypot(p.x - pod.x, p.z - pod.z) < 2);
    expect(cachePing).toBeDefined();

    // Verify pod is near a transit highway/arterial link (or asphalt corridor)
    const worldGraph = (
      nomSim.map as { worldGraph?: { links?: Array<{ state?: string; cls?: string; path?: Array<[number, number]> }> } }
    ).worldGraph;
    const links = (worldGraph?.links || []).filter(
      (l) => l && l.state !== 'severed' && (l.cls === 'highway' || l.cls === 'arterial')
    );
    let minRoadTileDist = Infinity;
    const podTile = nomSim.map.worldToTile(pod.x, pod.z);
    for (const l of links) {
      for (const [px, pz] of l.path || []) {
        const d = Math.hypot(podTile.tx - px, podTile.tz - pz);
        if (d < minRoadTileDist) minRoadTileDist = d;
      }
    }
    expect(minRoadTileDist).toBeLessThanOrEqual(5);

    // Pickup works deterministically
    const scout0 = nomSim.units.find((u) => u.team === 0 && u.type === 'scout');
    assert.ok(scout0);
    scout0.x = pod.x;
    scout0.z = pod.z;
    const alloyBefore = nomSim.teams[0].alloy;
    nomSim.step(SIM_DT);
    expect(nomSim.caches.caches.some((c) => c.id === pod.id)).toBe(false);
    if (pod.kind === 'alloy_pallet') {
      expect(nomSim.teams[0].alloy).toBeGreaterThan(alloyBefore);
    } else if (pod.kind === 'nano_kit') {
      expect(scout0.overshield).toBeGreaterThan(0);
    } else if (pod.kind === 'combat_chip') {
      expect(scout0.vetRank).toBeGreaterThanOrEqual(1);
    }
    expect(CACHE_PICKUP_RADIUS).toBeGreaterThan(0);
  });

  test('Creeping Cataclysm cadence nudges stagnant camps toward newly blasted Starfire craters and honors disasters=off opt-out', () => {
    const offSim = makeNomadicSim({ seed: 2013, mutators: { disasters: 'off' } });
    assert.ok(offSim.nomadic);
    expect(offSim.nomadic.isCreepingCataclysmEnabled()).toBe(false);
    expect(offSim.disasters.nextDisasterTimer).toBe(Infinity);

    const activeSim = makeNomadicSim({ seed: 2013, players: 2 });
    assert.ok(activeSim.nomadic);
    expect(activeSim.nomadic.isCreepingCataclysmEnabled()).toBe(true);
    expect(activeSim.disasters.nextDisasterTimer).toBeGreaterThanOrEqual(NOMADIC_DISASTER_CADENCE.standard.firstMin);
    expect(activeSim.disasters.nextDisasterTimer).toBeLessThanOrEqual(NOMADIC_DISASTER_CADENCE.standard.firstMax);

    // Deploy team 0 MCV and let it camp stationary past NOMADIC_STAGNANT_CAMP_MIN_SEC
    const yard0 = deployStartingMcv(activeSim, 0, 45);

    // Fast-forward yard camp timer safely and trigger Orbital Derelict Crash via Creeping Cataclysm
    for (let i = 0; i < Math.ceil((NOMADIC_STAGNANT_CAMP_MIN_SEC + 2) / SIM_DT); i++) {
      activeSim.step(SIM_DT);
    }
    const stagnant = activeSim.nomadic.getStagnantCampSpot();
    assert.ok(stagnant);
    expect(stagnant.team).toBe(0);

    const crashHud = activeSim.nomadic.triggerCreepingCataclysm(DISASTER_TYPES.ORBITAL_CRASH, {
      skipWarning: true,
      skipCinematic: true,
    });
    assert.ok(crashHud?.active);
    expect(crashHud.active.type).toBe(DISASTER_TYPES.ORBITAL_CRASH);
    // Yard-safe: lands outside lethal Yard blast radius (>= 14 tiles from Yard) while flanking the stagnant camp
    const yardDistTiles = Math.hypot(crashHud.active.tx - stagnant.tx, crashHud.active.tz - stagnant.tz);
    expect(yardDistTiles).toBeGreaterThanOrEqual(14);
    expect(yardDistTiles).toBeLessThanOrEqual(32);

    // Step through impact touchdown so Starfire crater + hulk + caches spawn and Migration Director records oasis
    for (let i = 0; i < Math.ceil(8.0 / SIM_DT); i++) activeSim.step(SIM_DT);
    expect(activeSim.disasters.crashedHulks?.length).toBe(1);
    expect(activeSim.nomadic.getState().director.cataclysmsTriggered).toBe(1);
    expect(activeSim.nomadic.getState().director.lastCataclysmType).toBe(DISASTER_TYPES.ORBITAL_CRASH);
    expect(activeSim.nomadic.getState().activeOases.length).toBeGreaterThanOrEqual(1);
    expect(yard0.hp).toBeGreaterThan(0);
  });

  test('Migration Director maintains strict determinism, save/restore parity, and full+delta NetSnapshot parity', () => {
    const simA = makeNomadicSim({ seed: 2014, players: 4 });
    const simB = makeNomadicSim({ seed: 2014, players: 4 });
    assert.ok(simA.nomadic && simB.nomadic);

    // Trigger an Oasis Bloom + Highway Drop-Pod on both identically
    simA.nomadic.triggerOasisBloom();
    simB.nomadic.triggerOasisBloom();
    simA.nomadic.triggerHighwayDropPod();
    simB.nomadic.triggerHighwayDropPod();

    for (let i = 0; i < 40; i++) {
      simA.step(SIM_DT);
      simB.step(SIM_DT);
    }

    expect(simA.rng.state).toBe(simB.rng.state);
    expect(simA.nomadic.rng.state).toBe(simB.nomadic.rng.state);
    expect(simA.nomadic.getState()).toEqual(simB.nomadic.getState());
    expect(checkpointHash(simA)).toBe(checkpointHash(simB));

    // Save & Restore round-trip
    const saved = deepClone(simA.serializeState());
    const restored = makeNomadicSim({ seed: 2014, players: 4 });
    expect(restored.restoreState(saved)).toBe(true);
    assert.ok(restored.nomadic);
    expect(restored.nomadic.rng.state >>> 0).toBe(simA.nomadic.rng.state >>> 0);
    expect(restored.nomadic.getState()).toEqual(simA.nomadic.getState());
    expect(checkpointHash(restored)).toBe(checkpointHash(simA));

    for (let i = 0; i < 40; i++) {
      simA.step(SIM_DT);
      restored.step(SIM_DT);
    }
    expect(restored.nomadic.rng.state >>> 0).toBe(simA.nomadic.rng.state >>> 0);
    expect(restored.nomadic.getState()).toEqual(simA.nomadic.getState());
    expect(checkpointHash(restored)).toBe(checkpointHash(simA));

    // NetSync full + delta snapshot round-trip
    const guest = new Simulation(
      asSimMap(generateMap('caravan_wastes', NOMAD_MAP_SEEDS.caravan_wastes, { players: 4 })),
      {
        enableAI: false,
        seed: 2014,
        gameMode: 'nomadic_mcv',
        isNetClient: true,
      }
    );
    const fullSnap = deepClone(simA.packNetSnapshot(0));
    fullSnap.netSeq = 1;
    expect(guest.applyNetSnapshot(fullSnap, 0)).toBe(true);
    assert.ok(guest.nomadic);
    expect(guest.nomadic.getState().activeOases.length).toBe(simA.nomadic.getState().activeOases.length);
    expect(guest.nomadic.getState().director).toEqual(simA.nomadic.getState().director);

    // Trigger a 2nd Oasis Bloom on host -> delta snapshot syncs new oasis & director counters to guest
    const bloom2 = simA.nomadic.triggerOasisBloom();
    assert.ok(bloom2);
    const deltaSnap = deepClone(simA.packNetSnapshot(0, fullSnap)) as unknown as Record<string, unknown>;
    expect(deltaSnap.delta).toBe(true);
    expect(deltaSnap.nomadic).toBeDefined();

    const rebuilt = reconstructFullNetSnapshot(
      fullSnap,
      deltaSnap as unknown as Parameters<typeof reconstructFullNetSnapshot>[1]
    );
    expect(guest.applyNetSnapshot(rebuilt, 100)).toBe(true);
    expect(guest.nomadic.getState().director.oasisBloomsTriggered).toBe(2);
    expect(guest.nomadic.getState().activeOases.length).toBe(2);
    expect(guest.scrapFields.some((sf) => sf.id === bloom2.scrapFieldId)).toBe(true);
  });
});
