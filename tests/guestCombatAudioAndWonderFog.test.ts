import { WorldMechanics } from '../src/game/worldMechanics.js';
import { CacheVaultSystem } from '../src/game/cacheVaultSystem.js';
import { visibleBeamImpact } from '../src/game/observerGate.js';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Simulation, type SimNetEvent } from '../src/game/simulation.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';

function createHostAndGuest(seed = 313): { host: Simulation; guest: Simulation } {
  const host = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed,
    teamFactions: ['ironbloom', 'glassbone'],
    localTeam: 0,
  });
  const guest = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'easy',
    enableAI: false,
    seed,
    teamFactions: ['ironbloom', 'glassbone'],
    localTeam: 1,
    isNetClient: true,
  });
  // Sync initial snapshot and drain startup queues cleanly
  const initSnap = host.packNetSnapshot(0);
  guest.applyNetSnapshot(initSnap, 0);
  host.drainAudioEvents();
  guest.drainAudioEvents();
  return { host, guest };
}

test('Binary snapshots carry the destruction silhouette and spilled Vitrix to the guest once', () => {
  const { host, guest } = createHostAndGuest(605);
  const seq = host._netEventSeq;
  const types = ['droid', 'scout', 'tank', 'gunship', 'harvester'] as const;
  for (const [index, type] of types.entries()) {
    const unit = host.spawnUnit(1, type, 92 + index * 20, 100);
    assert.ok(unit);
    if (type === 'harvester') {
      unit.cargo = 90;
      unit.cargoVariant = 3;
    }
    host.damageUnit(unit, 99999);
  }
  const yard = host.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(yard);
  host.damageBuilding(yard, 99999);
  host._cleanupDead();
  const bytes = encodeBinarySnapshot(host.packNetSnapshot(seq));
  assert.ok(bytes);
  const snapshot = decodeBinarySnapshot(bytes);
  assert.ok(snapshot);
  guest.applyNetSnapshot(snapshot, 110);
  guest.applyNetSnapshot(snapshot, 130);
  const deaths = guest.effects.filter((fx) => fx.destruction);
  assert.deepEqual(
    deaths.map((fx) => fx.destruction),
    ['droid', 'vehicle', 'armor', 'aircraft', 'harvester', 'building']
  );
  assert.equal(deaths[4].variant, 3);
  assert.equal(guest.effects.find((fx) => fx.type === 'voltaic_burst')?.variant, 3);
  assert.deepEqual(
    deaths.map((fx) => fx.blastProfile),
    host.effects.filter((fx) => fx.destruction).map((fx) => fx.blastProfile)
  );
});

test('Multiplayer guest receives Cybertruck (scout) projectile visuals, muzzle/impact FX, and weapon + explosion SFX', () => {
  const { host, guest } = createHostAndGuest(404);
  const lastSeq = host._netEventSeq;

  // Place a guest-owned Cybertruck (team 1 scout) and a hostile unit right next to each other
  const scout = host.spawnUnit(1, 'scout', 60, 60, 0);
  const enemy = host.spawnUnit(0, 'droid', 65, 60, Math.PI);
  assert.ok(scout && enemy, 'spawned scout and enemy droid');
  enemy.hp = 1; // Ensure the shot kills or triggers explosion/impact

  // Fire weapon directly on host (same path as combat step)
  assert.ok(scout.weapon, 'scout has weapon');
  host._fireWeapon(scout, scout.weapon, enemy);

  // Also trigger a heavy vehicle explosion on host
  const tank = host.spawnUnit(0, 'tank', 68, 60, 0);
  assert.ok(tank);
  host.damageUnit(tank, tank.maxHp * 10, scout);

  const snap = host.packNetSnapshot(lastSeq);
  const netEvents = (snap.events || []) as SimNetEvent[];
  assert.ok(
    netEvents.some((e) => e.k === 'proj' && e.kind === 'tracer'),
    'host snapshot carries proj event for tracer weapon'
  );
  assert.ok(
    netEvents.some((e) => e.k === 'aud' && e.aud?.kind === 'weapon'),
    'host snapshot carries weapon audio event'
  );
  assert.ok(
    netEvents.some((e) => e.k === 'aud' && e.aud?.kind === 'explosion'),
    'host snapshot carries explosion audio event'
  );

  // Guest applies snapshot after binary wire round-trip
  const wireBytes = encodeBinarySnapshot(snap);
  assert.ok(wireBytes, 'snapshot with proj and aud events encodes to binary');
  const decodedSnap = decodeBinarySnapshot(wireBytes);
  assert.ok(decodedSnap, 'binary snapshot decodes cleanly');
  guest.applyNetSnapshot(decodedSnap, 100);

  // Guest should now have the live visual projectile AND muzzle effect
  assert.ok(
    guest.projectiles.some((p) => p.type === 'tracer'),
    'guest spawned visual tracer projectile'
  );
  assert.ok(
    guest.effects.some((fx) => fx.type === 'muzzle' && fx.projectile === 'tracer' && fx.sourceUnitId === scout.id),
    'guest attached the tracer flash to the firing scout'
  );

  // Guest audio bus should have both weapon and explosion SFX
  const guestAud = guest.drainAudioEvents();
  assert.ok(
    guestAud.some((ev) => ev.kind === 'weapon' && ev.weaponType === 'tracer'),
    'guest drained weapon audio cue'
  );
  assert.ok(
    guestAud.some((ev) => ev.kind === 'explosion'),
    'guest drained explosion audio cue'
  );

  // Stepping guest visuals advances projectile to completion and spawns an impact effect
  let sawImpact = false;
  for (let i = 0; i < 20; i++) {
    guest.stepNetClient(SIM_DT);
    if (guest.effects.some((fx) => fx.type === 'impact')) sawImpact = true;
  }
  assert.equal(guest.projectiles.length, 0, 'guest visual tracer projectile completes flight cleanly');
  assert.ok(sawImpact, 'guest spawned impact effect when tracer arrived');
});

test('Dreadnought crash and Ion Storm emit voice clips and SFX on both host and multiplayer guest', () => {
  const { host, guest } = createHostAndGuest(505);
  assert.ok(host.disasters, 'disaster system present');

  // 1. Trigger Orbital Dreadnought crash warning -> reentry -> impact
  let seq = host._netEventSeq;
  host.disasters.triggerDisaster?.('orbital_crash', { warningDuration: 0.2, impactDuration: 2.0, skipCinematic: true });
  const hostWarnAud = host.drainAudioEvents();
  assert.ok(
    hostWarnAud.some((ev) => ev.kind === 'announce' && ev.cue === 'orbital_warning'),
    'host receives orbital_warning announce'
  );

  let snap = host.packNetSnapshot(seq);
  seq = host._netEventSeq;
  guest.applyNetSnapshot(snap, 200);
  const guestWarnAud = guest.drainAudioEvents();
  const guestOrbWarn = guestWarnAud.find((ev) => ev.kind === 'announce' && ev.cue === 'orbital_warning');
  assert.ok(guestOrbWarn, 'guest receives orbital_warning voice announce');
  assert.equal(guestOrbWarn.faction, 'glassbone', 'guest hears orbital_warning in its own faction voice');

  // Advance host into reentry and impact
  for (let i = 0; i < 60; i++) {
    host.step(SIM_DT);
  }
  const hostImpactAud = host.drainAudioEvents();
  assert.ok(
    hostImpactAud.some((ev) => ev.kind === 'orbital_reentry'),
    'host structured audio bus receives orbital_reentry SFX'
  );
  assert.ok(
    hostImpactAud.some((ev) => ev.kind === 'orbital_impact'),
    'host structured audio bus receives orbital_impact explosion SFX'
  );

  snap = host.packNetSnapshot(seq);
  seq = host._netEventSeq;
  guest.applyNetSnapshot(snap, 300);
  const guestImpactAud = guest.drainAudioEvents();
  assert.equal(
    guestImpactAud.filter((ev) => ev.kind === 'crater_impact').length,
    hostImpactAud.filter((ev) => ev.kind === 'crater_impact').length,
    'rebuilding guest terrain must not replay each crater sound twice'
  );
  assert.ok(
    guestImpactAud.some((ev) => ev.kind === 'orbital_reentry'),
    'guest receives orbital_reentry SFX'
  );
  assert.ok(
    guestImpactAud.some((ev) => ev.kind === 'orbital_impact'),
    'guest receives orbital_impact explosion SFX'
  );

  // 2. Trigger Ion Storm
  host.disasters.activeDisaster = null;
  host.disasters.triggerDisaster?.('ion_storm', { duration: 4.0 });
  const hostIonAud = host.drainAudioEvents();
  assert.ok(
    hostIonAud.some((ev) => ev.kind === 'announce' && ev.cue === 'ion_storm'),
    'host receives ion_storm voice announce'
  );

  snap = host.packNetSnapshot(seq);
  guest.applyNetSnapshot(snap, 400);
  const guestIonAud = guest.drainAudioEvents();
  const guestIon = guestIonAud.find((ev) => ev.kind === 'announce' && ev.cue === 'ion_storm');
  assert.ok(guestIon, 'guest receives ion_storm voice announce');
  assert.equal(guestIon.faction, 'glassbone', 'guest hears ion_storm in its own faction voice');
});

test('Host-private announcements do not leak to multiplayer guest', () => {
  const { host, guest } = createHostAndGuest(606);
  const seq = host._netEventSeq;

  host._emitAudioEvent({ kind: 'announce', cue: 'insufficient_funds', faction: 'ironbloom', wx: 10, wz: 10 });
  host._emitAudioEvent({ kind: 'announce', cue: 'low_power', faction: 'ironbloom', wx: 10, wz: 10 });
  host._emitAudioEvent({ kind: 'announce', cue: 'under_attack', faction: 'ironbloom', wx: 10, wz: 10 });
  host._emitAudioEvent({ kind: 'announce', cue: 'unit_ready', faction: 'ironbloom', wx: 10, wz: 10 });

  const snap = host.packNetSnapshot(seq);
  guest.applyNetSnapshot(snap, 500);
  const guestAud = guest.drainAudioEvents();

  assert.equal(
    guestAud.filter((ev) => ev.kind === 'announce').length,
    0,
    'host-private announcements must not forward to guest'
  );
});

test('Wonder Ascendance countdown clears Fog of War around the Wonder for all teams including multiplayer guests', () => {
  const { host, guest } = createHostAndGuest(707);
  host.teams[0].credits = 50000;
  host.teams[0].alloy = 50000;

  // Find a placeable tile near team 0's yard (which is deep in fog for team 1)
  const yard = host.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'team 0 has a yard');
  let wonder = null;
  for (let dz = -14; dz <= 14 && !wonder; dz += 2) {
    for (let dx = -14; dx <= 14 && !wonder; dx += 2) {
      const tx = yard.tx + dx;
      const tz = yard.tz + dz;
      if (host.canPlaceBuilding(0, 'wonder', tx, tz)) {
        wonder = host.placeBuilding(0, 'wonder', tx, tz, { free: true, instant: true });
      }
    }
  }
  assert.ok(wonder, 'placed Stage-1 Wonder for team 0');

  // Sync Stage-1 Wonder (countdown NOT started yet): team 1's fog around the Wonder should remain unexplored
  let snap = host.packNetSnapshot(0);
  guest.applyNetSnapshot(snap, 100);
  const wCx = (wonder.tx + wonder.w * 0.5) * TILE_SIZE;
  const wCz = (wonder.tz + wonder.h * 0.5) * TILE_SIZE;

  assert.equal(guest.fog.isWorldVisible?.(wCx, wCz), false, 'Stage-1 Wonder without countdown is hidden in enemy fog');

  // Advance Wonder to Stage 2 -> Stage 3 (starts Wonder Ascendance countdown)
  const strat = host.strategy;
  assert.ok(strat, 'strategy system present');
  assert.ok(strat.advanceWonder?.(0, wonder.id));
  assert.ok(strat.advanceWonder?.(0, wonder.id));
  assert.equal(strat.wonderVictory?.active, true, 'Wonder countdown started');

  // Enemy team fog on host clears around the Wonder
  const hostTeam1Fog = host.updateTeamFog(1);
  assert.equal(
    hostTeam1Fog.isWorldVisible?.(wCx, wCz),
    true,
    'host enemy team fog clears around active Wonder countdown'
  );
  assert.equal(
    hostTeam1Fog.isWorldVisible?.(wCx + 6 * TILE_SIZE, wCz),
    true,
    'perimeter around active Wonder is revealed'
  );

  // Sync to multiplayer guest: guest's fog clears around the enemy Wonder too
  snap = host.packNetSnapshot(0);
  guest.applyNetSnapshot(snap, 200);
  assert.equal(
    guest.fog.isWorldVisible?.(wCx, wCz),
    true,
    'multiplayer guest fog clears around enemy Wonder once countdown starts'
  );

  // Destroying the Wonder ends the countdown and stops live-revealing it
  host.damageBuilding(wonder, wonder.maxHp + 1000, null);
  host.step(SIM_DT);
  assert.equal(strat.wonderVictory?.active, false, 'countdown stops when Wonder is destroyed');
  snap = host.packNetSnapshot(0);
  guest.applyNetSnapshot(snap, 300);
  assert.equal(
    guest.fog.isWorldVisible?.(wCx, wCz),
    false,
    'live vision over destroyed Wonder drops back to explored fog'
  );
});

test('Radiation exposure survives a save and clears on the guest when the hazard ends', () => {
  const { host, guest } = createHostAndGuest(117);
  const unit = host.spawnUnit(0, 'droid', 100, 100)!;
  unit.takingRad = true;
  const saved = host.serializeState();
  const deliver = () => {
    const bytes = encodeBinarySnapshot(host.packNetSnapshot(0))!;
    guest.applyNetSnapshot(decodeBinarySnapshot(bytes)!, host.tick);
    return guest.units.find((u) => u.id === unit.id)?.takingRad;
  };
  assert.equal(deliver(), true);
  unit.takingRad = false;
  host.step();
  assert.equal(deliver(), false);
  assert.equal(host.restoreState(saved), true);
  assert.equal(host.units.find((u) => u.id === unit.id)?.takingRad, true);
});

test('garrisons and vault guards emit one positional beam per volley for host and guest', () => {
  const { host, guest } = createHostAndGuest(871);
  const target = host.spawnUnit(1, 'scout', 60, 60);
  assert.ok(target);
  assert.ok(host.worldMechanics instanceof WorldMechanics);
  assert.ok(host.caches instanceof CacheVaultSystem);
  target.x = target.z = 60;
  host.worldMechanics.garrisons = [
    {
      id: 801,
      tx: 28,
      tz: 30,
      x: 56,
      y: 0,
      z: 60,
      owner: 0,
      hp: 100,
      maxHp: 100,
      destroyed: false,
      cooldown: 0,
      turretYaw: 0,
      radius: 1,
      occupants: [{ id: 802, type: 'droid', team: 0, hp: 10, maxHp: 10, kills: 0, vetRank: 0, yaw: 0 }],
    },
  ];
  host.caches.neutralEntities = ['rogue_turret', 'sentry_mech'].map((type, i) => ({
    id: 803 + i,
    kind: 'neutral' as const,
    type,
    vaultId: 888,
    team: -2,
    x: 64 + i,
    y: 0,
    z: 60,
    turretYaw: 0,
    hp: 100,
    maxHp: 100,
    range: 10,
    damage: 1,
  }));
  const seq = host._netEventSeq;
  for (let i = 0; i < 2; i++) {
    host.worldMechanics._updateGarrisons(SIM_DT);
    host.caches._updateNeutralEntities(SIM_DT);
  }
  const bytes = encodeBinarySnapshot(host.packNetSnapshot(seq));
  assert.ok(bytes);
  const snap = decodeBinarySnapshot(bytes);
  assert.ok(snap);
  guest.applyNetSnapshot(snap, 110);
  guest.applyNetSnapshot(snap, 130);
  for (const sim of [host, guest]) {
    const cues = sim.drainAudioEvents().filter((e) => e.kind === 'weapon' && e.weaponType === 'city_beam');
    assert.deepEqual(
      cues.map((e) => [e.wx, e.wz, e.team, e.victimTeam, e.tx, e.tz]),
      [
        [56, 60, 0, 1, 60, 60],
        [64, 60, -2, 1, 60, 60],
        [65, 60, -2, 1, 60, 60],
      ]
    );
    assert.equal(sim.beams.filter((b) => b.kind === 'prism' && b.x1 === 60).length, 3);
  }
});

test('incoming beam audio can follow a visible hit but never a hidden endpoint', () => {
  const beam = { tx: 20, tz: 45 };
  assert.deepEqual(
    visibleBeamImpact(beam, (x, z) => x === 20 && z === 45),
    { x: 20, z: 45 }
  );
  assert.equal(
    visibleBeamImpact(beam, () => false),
    null
  );
  assert.equal(
    visibleBeamImpact({}, () => true),
    null
  );
});

test('a salvage spark sounds like gathering on host and guest, with one replicated effect', () => {
  const { host, guest } = createHostAndGuest(435);
  const field = host.scrapFields.find((f) => f.amount > 0);
  assert.ok(field);
  const worker = host.spawnUnit(0, 'salvager', field.x, field.z);
  assert.ok(worker);
  worker.state = 'GATHER_SCRAP';
  worker.x = field.x;
  worker.z = field.z;
  worker.targetScrapId = field.id;
  const seq = host._netEventSeq;
  host._updateSalvager(worker, 0.45);
  const snap = host.packNetSnapshot(seq);
  const events = (snap.events ?? []) as SimNetEvent[];
  assert.equal(events.filter((e) => e.k === 'fx' && e.fx?.type === 'repair_spark').length, 1);
  assert.ok(!events.some((e) => e.k === 'aud' && e.aud?.kind === 'scrap_sift'));
  const bytes = encodeBinarySnapshot(snap);
  assert.ok(bytes);
  const decoded = decodeBinarySnapshot(bytes);
  assert.ok(decoded);
  guest.applyNetSnapshot(decoded, 80);
  guest.applyNetSnapshot(decoded, 100);
  for (const view of [host, guest]) {
    const work = view
      .drainAudioEvents()
      .map((e) => e.kind)
      .filter((k) => k === 'repair_weld' || k === 'scrap_sift');
    assert.deepEqual(work, ['scrap_sift']);
  }
});
