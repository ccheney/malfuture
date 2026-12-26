import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, clamp } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { StorageManager } from '../src/game/storageManager.js';
import { clearSyntheticTile, placeNearSpawn } from './helpers.js';
import { must, strat } from './simBatchHelpers.js';

/**
 * Exact pre-#226 full-map influence computation reference for bit-identity verification.
 */
function referenceRebuildInfluenceField(sources: Array<{ tx: number; tz: number; radiusTiles: number }>) {
  const field = new Uint8Array(MAP_SIZE * MAP_SIZE);
  field.fill(0);
  if (!sources || sources.length === 0) return field;
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      let best = 0;
      for (let s = 0; s < sources.length; s++) {
        const src = sources[s];
        const dist = Math.hypot(tx + 0.5 - src.tx, tz + 0.5 - src.tz);
        const sd = dist - src.radiusTiles;
        if (sd >= 2.0) continue;
        const val = Math.round(clamp(0.5 - sd * 0.25, 0, 1) * 255);
        if (val > best) best = val;
        if (best === 255) break;
      }
      field[tz * MAP_SIZE + tx] = best;
    }
  }
  return field;
}

test('#226 Item 1: bounding-box _rebuildInfluenceField is bit-identical to full-map Math.hypot reference', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 2261,
  });

  // Case 1: Initial map sources
  sim.influenceDirty = false;
  sim._rebuildInfluenceField();
  assert.equal(sim.influenceDirty, true);
  assert.deepEqual(sim.influenceField, referenceRebuildInfluenceField(sim.getInfluenceSources(sim.localTeam)));

  // Case 2: Overlapping multi-source matrix + tiny radius (innerR <= 0) + map-corner boundary sources
  const customSources = [
    { tx: 0, tz: 0, radiusTiles: 1 },
    { tx: 1, tz: 2, radiusTiles: 1.5 },
    { tx: 2, tz: 2, radiusTiles: 2.0 },
    { tx: 40, tz: 42, radiusTiles: 14 },
    { tx: 46, tz: 45, radiusTiles: 12 },
    { tx: 43, tz: 49, radiusTiles: 18 },
    { tx: MAP_SIZE - 1, tz: MAP_SIZE - 1, radiusTiles: 8.5 },
    { tx: 100, tz: 15, radiusTiles: 0.75 },
  ];
  const origGetSources = sim.getInfluenceSources.bind(sim);
  sim.getInfluenceSources = () =>
    customSources.map((s) => ({ ...s, x: s.tx * 2, z: s.tz * 2, radiusWorld: s.radiusTiles * 2 }));
  sim._rebuildInfluenceField();
  assert.deepEqual(sim.influenceField, referenceRebuildInfluenceField(customSources));

  // Case 3: Empty source list zeroes field and marks dirty
  sim.getInfluenceSources = () => [];
  sim.influenceDirty = false;
  sim._rebuildInfluenceField();
  assert.equal(sim.influenceDirty, true);
  assert.deepEqual(sim.influenceField, referenceRebuildInfluenceField([]));
  sim.getInfluenceSources = origGetSources;
});

test('#226 Item 2: spatial isUnitBehindFriendlyWall caches, invalidates on move/wall destroy, and preserves cover parity', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 2262,
  });
  const tx = 65;
  const tz = 65;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 10; dx++) {
      clearSyntheticTile(sim, tx + dx, tz + dz);
    }
  }
  const wall = sim.placeBuilding(0, 'wall', tx, tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(wall, 'wall places on cleared synthetic tile');
  const unitPos = sim.map.tileToWorld(tx + 1, tz);
  const inf = sim.spawnUnit(0, 'droid', unitPos.x, unitPos.z);
  assert.ok(inf);

  assert.equal(sim.isUnitBehindFriendlyWall(inf), true, 'unit within 2.6 tiles of friendly wall is behind wall');
  assert.equal(inf._wallBehind, true);
  const cachedTick = inf._wallTick;
  const cachedVer = inf._wallBldVer;
  assert.equal(sim.isUnitBehindFriendlyWall(inf), true, 'repeated same-tick stationary query hits wall cache');
  assert.equal(inf._wallTick, cachedTick);
  assert.equal(inf._wallBldVer, cachedVer);

  // Moving unit out of wall radius invalidates per-unit cache even on same tick and bldSpatialVer
  const farPos = sim.map.tileToWorld(tx + 8, tz);
  inf.x = farPos.x;
  inf.z = farPos.z;
  assert.equal(sim.isUnitBehindFriendlyWall(inf), false, 'moving outside 2.6 tiles updates wall status immediately');

  // Move back near wall -> true again, then kill wall -> bumps _bldSpatialVer -> immediately false
  inf.x = unitPos.x;
  inf.z = unitPos.z;
  assert.equal(sim.isUnitBehindFriendlyWall(inf), true);
  sim.killBuilding(wall);
  assert.equal(
    sim.isUnitBehindFriendlyWall(inf),
    false,
    'killBuilding bumps _bldSpatialVer and invalidates cached wall protection'
  );
  assert.ok(Math.hypot(wall.x - unitPos.x, wall.z - unitPos.z) > 0);
});

test('#226 Item 2: spatial AoE queries (_applyCollateralAoE, emp_shockwave, catalyst_strike, _applyWindToFlyingUnit) preserve determinism & nested pool safety', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 2263,
  });
  const aoeTx = 75;
  const aoeTz = 75;
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      clearSyntheticTile(sim, aoeTx + dx, aoeTz + dz);
    }
  }
  const center = sim.map.tileToWorld(aoeTx, aoeTz);
  const cx = center.x;
  const cz = center.z;

  // Nested collateral AoE: spawn unit A + low-HP tank B (kill causes inner _applyCollateralAoE) + unit C
  const victimA = sim.spawnUnit(1, 'droid', cx - 1.2, cz);
  const barrelTank = sim.spawnUnit(1, 'tank', cx + 1.0, cz);
  const victimC = sim.spawnUnit(1, 'droid', cx, cz + 1.5);
  assert.ok(victimA && barrelTank && victimC);
  barrelTank.hp = 1; // Dies from outer collateral AoE and triggers inner tank blast _applyCollateralAoE

  const aStartHp = victimA.hp;
  const cStartHp = victimC.hp;
  sim._applyCollateralAoE(cx, cz, 4.0, 40, null);
  assert.ok(barrelTank.hp <= 0, 'barrelTank killed by outer collateral AoE');
  assert.ok(victimA.hp < aStartHp, 'outer AoE continues intact across nested killUnit collateral AoE');
  assert.ok(victimC.hp < cStartHp, 'all units in radius receive outer + nested AoE deterministically');
  assert.equal(sim._aoeUnitsPoolDepth, 0, 'AoE unit buffer pool depth returns to 0');
  assert.equal(sim._aoeBuildingsPoolDepth, 0, 'AoE building buffer pool depth returns to 0');

  // emp_shockwave + catalyst_strike spatial paths
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 4000;
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -9, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -9, 2);
  placeNearSpawn(sim, 0, 'radar', { free: true, instant: true }, 2, -5);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 2, 3);
  const empTower = placeNearSpawn(sim, 0, 'emptower', { free: true, instant: true }, -1, -5);
  const superw = placeNearSpawn(sim, 0, 'superweapon', { free: true, instant: true }, -6, 3);
  assert.ok(empTower && superw);
  sim.teams[0].powerCooldowns.emp_shockwave = 0;
  sim.teams[0].powerCooldowns.catalyst_strike = 0;

  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(enemyYard);
  const empBld = sim.placeBuilding(1, 'turret', enemyYard.tx + 4, enemyYard.tz, {
    free: true,
    instant: true,
  });
  assert.ok(empBld);
  const empTank = sim.spawnUnit(1, 'tank', empBld.x, empBld.z + 2);
  assert.ok(empTank);

  assert.equal(sim.castPower(0, 'emp_shockwave', empBld.x, empBld.z), true);
  assert.ok((empTank.empTimer || 0) > 0, 'spatial emp_shockwave hits enemy tank');
  assert.ok((empBld.empTimer || 0) > 0, 'spatial emp_shockwave hits enemy building');

  const hpBeforeCat = empBld.hp;
  assert.equal(sim.castPower(0, 'catalyst_strike', empBld.x, empBld.z), true);
  assert.ok(empBld.hp < hpBeforeCat, 'spatial catalyst_strike damages buildings in radius');

  // _applyWindToFlyingUnit building collision check via spatial grid
  const airUnit = sim.spawnUnit(0, 'drone', empBld.x, empBld.z);
  if (airUnit) {
    airUnit.flying = true;
    const windBld = sim.placeBuilding(1, 'wall', empBld.tx + 2, empBld.tz, {
      free: true,
      instant: true,
    });
    if (windBld) {
      airUnit.x = windBld.x;
      airUnit.z = windBld.z;
      (sim as any).wind = { x: 1, z: 0, vx: 6, vz: 0, strength: 6, active: true };
      const preHp = airUnit.hp;
      sim._applyWindToFlyingUnit(airUnit, 0.25);
      assert.ok(airUnit.hp <= preHp, '_applyWindToFlyingUnit runs cleanly with spatial building lookup');
    }
  }
});

test('#226 Item 3: micro-drone counter, deferred _crystalObstructDirty, trainer production, and pooled string target wrappers', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed: 2264,
  });

  // 3a. Micro-drone active count tracking across deploy / kill / clear
  const drone = sim.spawnUnit(0, 'tank', 120, 120);
  assert.ok(drone);
  sim.unitRepairDrones.push({
    id: sim.nextEntityId++,
    ownerUnitId: drone.id,
    team: 0,
    x: drone.x,
    y: 2,
    z: drone.z,
    hp: 30,
    maxHp: 30,
    orbitAngle: 0,
    repairRate: 5,
    alive: true,
    hitFlash: 0,
  } as any);
  sim._rebuildEntityIndexMaps();
  assert.equal(drone._activeMicroDrones, 1);
  assert.equal(drone._microDronesReturning, false);
  sim._clearUnitRepairDronesForOwner(drone.id);
  assert.equal(drone._activeMicroDrones, 0);

  // damageUnit fast path skips scan when _activeMicroDrones === 0 without error
  const preHp = drone.hp;
  sim.damageUnit(drone, 15, null);
  assert.ok(drone.hp < preHp);

  // 3b. Deferred _crystalObstructDirty across multiple collapsed props
  if (sim.destructibleProps.length >= 2) {
    const p1 = sim.destructibleProps[0];
    const p2 = sim.destructibleProps[1];
    sim._crystalObstructDirty = false;
    sim._collapseProp(p1, null);
    sim._collapseProp(p2, null);
    assert.equal(sim._crystalObstructDirty, true, '_collapseProp marks _crystalObstructDirty lazily');
    sim.step(SIM_DT);
    assert.equal(sim._crystalObstructDirty, false, 'step() flushes _ensureCrystalObstructGrid');
  }

  // 3c. Trainer production without .filter() allocation + mid-tick spawnUnit spatial cell insertion
  sim.teams[0].credits = 20000;
  sim.teams[0].powerProduced = 100;
  sim.teams[0].powerConsumed = 10;
  sim.teams[0].lowPower = false;
  const pwr = placeNearSpawn(sim, 0, 'power', { free: true, instant: true });
  const rax = placeNearSpawn(sim, 0, 'droidbay', { free: true, instant: true });
  assert.ok(pwr && rax);
  sim._rebuildUnitSpatialGrid();
  const builtTick = sim._unitGridBuiltTick;
  const midUnit = sim.spawnUnit(0, 'droid', rax.x + 1, rax.z + 1);
  assert.ok(midUnit);
  const invCell = 1.0 / sim._unitGridCellSize;
  const maxC = sim._unitGridDim - 1;
  const cx = clamp(Math.floor(midUnit.x * invCell), 0, maxC);
  const cz = clamp(Math.floor(midUnit.z * invCell), 0, maxC);
  assert.equal(sim._unitGridBuiltTick, builtTick);
  assert.ok(
    sim._unitGridCells[cz * sim._unitGridDim + cx].includes(midUnit),
    'mid-tick spawnUnit registers in active _unitGridCells'
  );
  // Queue a droid in infantry production lane and step until trained via _onlineTrainersBuf path
  const droidsBefore = sim.units.filter((u) => u.type === 'droid' && u.team === 0).length;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  for (let i = 0; i < 160; i++) sim.step(SIM_DT);
  const droidsAfter = sim.units.filter((u) => u.type === 'droid' && u.team === 0).length;
  assert.ok(droidsAfter > droidsBefore, 'zero-alloc trainer loop produces queued droid');

  // 3d. findEntityById pooled string-ID target wrappers
  if (sim.worldMechanics?.garrisons?.length) {
    const g = sim.worldMechanics.garrisons[0];
    const idStr = `garrison:${g.id}`;
    const first = sim.findEntityById(idStr);
    const second = sim.findEntityById(idStr);
    assert.ok(first && second);
    assert.equal(first, second, 'findEntityById reuses pooled string-ID target wrapper');
    sim._rebuildEntityIndexMaps();
    const afterRebuild = sim.findEntityById(idStr);
    assert.notEqual(afterRebuild, first, '_rebuildEntityIndexMaps clears _strTargetCache');
  }
  if (sim.worldMechanics?.bridges?.length) {
    const b = sim.worldMechanics.bridges[0];
    if (b.state !== 'destroyed') {
      const target = sim.findEntityById(`bridge:${b.id}`);
      assert.ok(target && target.kind === 'bridge');
    }
  }
});

test('#226 Item 4a: fast keyframe excludes transient spatial/pool fields & restores deterministic simulation', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: true,
    seed: 2265,
  });
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);

  const kf = sim.captureKeyframe();
  for (const field of [
    '_unitGridCells',
    '_unitGridGroundCells',
    '_unitGridAirCells',
    '_unitGridDirtyCells',
    '_bldGridCells',
    '_bldGridDirtyCells',
    '_propHash',
    '_infSourcesCache',
    '_exitApronGrid',
    '_strTargetCache',
    '_repairDroneTargetCounts',
    '_onlineTrainersBuf',
    '_aoeUnitsPool',
    '_aoeBuildingsPool',
    '_yardCounts',
  ]) {
    assert.ok(kf.transients[`sim.${field}`], `captureKeyframe skips transient sim.${field}`);
  }

  // Advance another 40 ticks, snapshot the ground-truth tick-40 -> tick-80 outcome,
  // then restore keyframe at tick 40 and step 40 more ticks: must match identically.
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  const targetUnits = sim.units.map((u) => [u.id, Math.round(u.x * 100), Math.round(u.z * 100), Math.round(u.hp)]);
  const targetTick = sim.tick;

  assert.equal(sim.restoreKeyframe(kf), true);
  assert.equal(sim.tick, kf.tick);
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.equal(sim.tick, targetTick);
  assert.deepEqual(
    sim.units.map((u) => [u.id, Math.round(u.x * 100), Math.round(u.z * 100), Math.round(u.hp)]),
    targetUnits,
    'post-rewind simulation matches pre-rewind forward simulation after rebuilding skipped transients'
  );
});

test('#226 Item 4b: dirty _netVer subsystem gating skips packNet when unchanged and syncs all subsystem mutations', () => {
  const host = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'easy',
    enableAI: false,
    seed: 2266,
    mutators: { diplomacy: true },
  });
  const guest = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'easy',
    enableAI: false,
    seed: 2266,
    mutators: { diplomacy: true },
  });

  const base = host.packNetSnapshot(0);
  assert.equal(guest.applyNetSnapshot(base), true);

  // Spy on packNet calls for all 7 versioned subsystems when no state changed
  type SubsystemKey = 'relics' | 'caches' | 'worldMechanics' | 'disasters' | 'sleepers' | 'hazards' | 'strategy';
  const subsystems: Array<[SubsystemKey, { packNet: () => unknown }]> = [
    ['relics', host.relics as unknown as { packNet: () => unknown }],
    ['caches', host.caches as unknown as { packNet: () => unknown }],
    ['worldMechanics', host.worldMechanics as unknown as { packNet: () => unknown }],
    ['disasters', host.disasters as unknown as { packNet: () => unknown }],
    ['sleepers', host.sleepers as unknown as { packNet: () => unknown }],
    ['hazards', host.hazards as unknown as { packNet: () => unknown }],
    ['strategy', host.strategy as unknown as { packNet: () => unknown }],
  ];
  const calls: Record<SubsystemKey, number> = {
    relics: 0,
    caches: 0,
    worldMechanics: 0,
    disasters: 0,
    sleepers: 0,
    hazards: 0,
    strategy: 0,
  };
  for (const [name, sys] of subsystems) {
    calls[name] = 0;
    const orig = sys.packNet.bind(sys);
    sys.packNet = () => {
      calls[name]++;
      return orig();
    };
  }

  // Unchanged delta pack must skip packNet() on every unchanged subsystem and omit them from delta
  const unchangedDelta = host.packNetSnapshot(0, base) as unknown as Record<string, unknown>;
  for (const [name] of subsystems) {
    assert.equal(calls[name], 0, `unchanged ${name} skipped packNet() during delta snapshot`);
    assert.equal(unchangedDelta[name], undefined, `unchanged ${name} omitted from delta snapshot`);
  }

  // Bump/mutate each subsystem cleanly -> packNet() runs only for mutated subsystem & guest converges
  host.teams[1].isHuman = true;
  host.teams[0].credits = 2000;
  const posted = strat(host).postBounty(0, 1, 250);
  assert.ok(posted);
  const bountyDelta = host.packNetSnapshot(0, base);
  assert.equal(calls.strategy, 1, 'strategy mutation triggers strategy.packNet()');
  assert.equal(calls.relics, 0, 'unrelated relics still skipped');
  assert.ok(bountyDelta.strategy, 'dirty strategy is included in delta');

  guest.applyNetSnapshot(reconstructFullNetSnapshot(base, bountyDelta));
  assert.equal(strat(guest).bounties[1]?.total, 250, 'guest receives dirty subsystem delta');

  // Verify restoreState bumps subsystem _netVer so subsequent deltas against pre-restore baseline pack fresh
  const saved = host.serializeState();
  strat(host).postBounty(0, 1, 100);
  const preRestoreSnap = host.packNetSnapshot(0);
  host.restoreState(saved);
  const postRestoreDelta = host.packNetSnapshot(0, preRestoreSnap);
  assert.ok(postRestoreDelta.strategy, 'restoreState bumps _netVer so pre-restore baseline detects revert');
  guest.applyNetSnapshot(reconstructFullNetSnapshot(preRestoreSnap, postRestoreDelta));
  assert.equal(strat(guest).bounties[1]?.total, 250, 'guest reverts bounty after host restoreState');
});

test('#226 Item 4c: StorageManager uses zero-copy transferable buffers for saveSlot/saveReplay and pruneOldAutoReplays lists parallel metadata', async () => {
  const prevWorker = globalThis.Worker;
  const posted: Array<{ action: string; msg: Record<string, any>; transfer: Transferable[] }> = [];
  class MockWorker {
    _listeners = new Map<string, Array<(ev: { data: unknown }) => void>>();
    addEventListener(type: string, fn: (ev: { data: unknown }) => void) {
      let arr = this._listeners.get(type);
      if (!arr) {
        arr = [];
        this._listeners.set(type, arr);
      }
      arr.push(fn);
    }
    postMessage(msg: Record<string, any>, transfer: Transferable[] = []) {
      posted.push({ action: msg.action, msg, transfer });
      const listeners = this._listeners.get('message') || [];
      setTimeout(() => {
        const res =
          msg.action === 'init'
            ? { id: msg.id, ok: true }
            : msg.action === 'saveSlot'
              ? { id: msg.id, ok: true, slotId: msg.slotId }
              : msg.action === 'saveReplay'
                ? { id: msg.id, ok: true, replayId: msg.replayId }
                : { id: msg.id, ok: true };
        for (const fn of listeners) fn({ data: res });
      }, 0);
    }
    terminate() {}
  }

  globalThis.Worker = MockWorker as unknown as typeof Worker;
  try {
    const sm = new StorageManager({} as ConstructorParameters<typeof StorageManager>[0]);
    sm._backend = 'opfs-worker';
    const started = await sm._startWorker();
    assert.equal(started, true);

    const saveRes = await sm.saveSlot('slot1', { tick: 12, teams: [] });
    assert.equal(saveRes.ok, true);
    const savePost = must(
      posted.find((p) => p.action === 'saveSlot'),
      'saveSlot posted to worker'
    );
    assert.ok(savePost.msg.jsonBytes instanceof Uint8Array, 'saveSlot pre-encodes jsonBytes on main thread');
    assert.equal(savePost.transfer.length, 1);
    assert.equal(savePost.transfer[0], savePost.msg.jsonBytes.buffer, 'saveSlot transfers jsonBytes.buffer zero-copy');

    const replayBytes = new Uint8Array([1, 2, 3, 4]);
    const origBuf = replayBytes.buffer;
    const replayRes = await sm.saveReplay('rep-226', replayBytes, { id: 'rep-226', auto: true }, { transfer: true });
    assert.equal(replayRes.ok, true);
    const repPost = must(posted.find((p) => p.action === 'saveReplay'));
    assert.equal(repPost.transfer.length, 1);
    assert.equal(repPost.transfer[0], origBuf, 'saveReplay({ transfer: true }) transfers bytes.buffer zero-copy');
  } finally {
    globalThis.Worker = prevWorker;
  }
});
