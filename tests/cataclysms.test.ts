import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { DISASTER_TYPES } from '../src/game/disasterSystem.js';
import { meteor, METEORS, vortex, fieldProgress } from '../src/game/sim/fieldDisasters.js';
import { HULL_LOAD, SECTION_SCRAP } from '../src/game/sim/hulkSalvage.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { disastersOf, strat } from './simBatchHelpers.js';
import { formatDisasterLabel, formatDisasterSubtitle, setLocaleForTest, SUPPORTED_LOCALES } from '../src/i18n/index.js';

function game(guest = false) {
  return new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 522,
    isNetClient: guest,
    playerFaction: 'ironbloom',
    aiFaction: 'rustborn',
  });
}
function copy(host: Simulation, guest: Simulation) {
  const bytes = encodeBinarySnapshot(host.packNetSnapshot(0));
  assert.ok(bytes);
  const snap = decodeBinarySnapshot(bytes);
  assert.ok(snap);
  assert.ok(guest.applyNetSnapshot(snap, host.time * 1000));
}

test('field disasters have localized warnings, deterministic schedules and no immediate repeats', async () => {
  const h = game(),
    d = disastersOf(h),
    seen = new Set<string>();
  let previous = '';
  for (let i = 0; i < 100; i++) {
    const type = d._pickAutoDisasterType();
    assert.notEqual(type, previous);
    seen.add(type);
    previous = type;
  }
  assert.deepEqual(seen, new Set(Object.values(DISASTER_TYPES)));
  try {
    for (const lang of SUPPORTED_LOCALES) {
      await setLocaleForTest(lang);
      for (const kind of ['meteor_shower', 'gravity_vortex']) {
        assert.ok(formatDisasterLabel(kind).length > 0);
        assert.ok(!formatDisasterSubtitle(kind).includes('disaster.'));
        assert.notEqual(formatDisasterLabel(kind), formatDisasterLabel('orbital_crash'));
      }
    }
  } finally {
    await setLocaleForTest('en');
  }
});

test('meteor warnings track exactly nine damaging impacts across save, guest and long ticks', () => {
  const h = game(),
    g = game(true),
    restore = game(),
    d = disastersOf(h);
  d.triggerDisaster('meteor_shower', { wx: 193, wz: 152, duration: 20 });
  assert.equal(d.isCinematicLocked(), false);
  const event = d.activeDisaster!;
  const hit = meteor(event, 0),
    a = h.spawnUnit(0, 'tank', hit.x, hit.z)!;
  a.x = hit.x;
  a.z = hit.z;
  const hp = a.hp;
  d.update(4.95);
  assert.equal(a.hp, hp);
  copy(h, g);
  const gd = disastersOf(g).activeDisaster!;
  assert.deepEqual(meteor(gd, 0), hit);
  assert.ok(Math.abs(fieldProgress(gd) - fieldProgress(event)) < 1e-6);
  d.update(0.1);
  assert.ok(a.hp < hp);
  const damaged = a.hp;
  d.update(0.06);
  assert.equal(a.hp, damaged);
  assert.ok(restore.restoreState(JSON.parse(JSON.stringify(h.serializeState()))));
  h.effects.length = 0;
  restore.effects.length = 0;
  d.update(16);
  for (let i = 0; i < 320; i++) disastersOf(restore).update(0.05);
  for (const sim of [h, restore]) {
    assert.equal(disastersOf(sim).activeDisaster, null);
    const impacts = sim.effects.filter(
      (f) => f.type === 'explosion' && f.blastProfile === 'fuel_thermobaric' && f.maxLife === 1.2
    );
    assert.equal(impacts.length, METEORS - 1);
  }
  assert.equal(restore.unitById.get(a.id)?.hp, a.hp);
});

test('a moving vortex can be evaded and applies a longer disruption to aircraft', () => {
  const h = game(),
    g = game(true),
    d = disastersOf(h);
  d.triggerDisaster('gravity_vortex', { wx: 202, wz: 188, duration: 20 });
  const initial = vortex(d.activeDisaster!),
    near = h.spawnUnit(0, 'tank', initial.x, initial.z)!,
    air = h.spawnUnit(0, 'interceptor', initial.x, initial.z)!,
    far = h.spawnUnit(1, 'tank', 32, 48)!;
  near.x = initial.x;
  near.z = initial.z;
  d.update(2.32);
  assert.equal(near.empTimer || 0, 0);
  d.update(0.16);
  assert.ok((near.empTimer || 0) > 0);
  assert.ok(air.empTimer! > near.empTimer!);
  assert.equal(far.empTimer || 0, 0);
  d.update(7);
  copy(h, g);
  assert.deepEqual(vortex(disastersOf(g).activeDisaster!), vortex(d.activeDisaster!));
  assert.notDeepEqual(vortex(d.activeDisaster!), initial);
  d.update(12);
  assert.equal(d.activeDisaster, null);
});

test('all three aircraft have temporary ion-storm flight penalties', () => {
  const h = game(),
    d = disastersOf(h);
  for (const t of ['gunship', 'interceptor', 'dropship']) {
    const u = h.spawnUnit(0, t, 90, 120)!;
    const speed = u.speed;
    d.triggerDisaster('ion_storm', { wx: 200, wz: 200, duration: 1, skipCinematic: true });
    assert.equal(u.speed, speed * 0.55);
    d.update(1);
    assert.equal(u.speed, speed);
  }
});

test('salvagers and rigs split a finite hull without shifting the site, duplicating stock or losing cargo on load', () => {
  const h = game(),
    d = disastersOf(h);
  d.triggerDisaster('orbital_crash', { wx: 155, wz: 221, skipWarning: true, entryAngle: 0.8 });
  for (let i = 0; i < 80; i++) d.update(0.05);
  const site = d.crashedHulks[0],
    poses = structuredClone(site.pieces);
  const fields = h.scrapFields.filter((f) => f.hulkPieceId != null);
  assert.equal(fields.length, 3);
  assert.equal(new Set(fields.map((sf) => sf.hulkPieceId)).size, 3);
  const field = fields[0];
  const worker = h.spawnUnit(0, 'salvager', field.x, field.z)!;
  worker.x = field.x;
  worker.z = field.z;
  worker.state = 'GATHER_SCRAP';
  worker.targetScrapId = field.id;
  h._updateSalvager(worker, 1);
  const gathered = worker.cargo;
  assert.ok(gathered > 0);
  assert.equal(field.amount, SECTION_SCRAP - gathered);
  const rig = h.spawnUnit(0, 'towrig', field.x, field.z)!;
  rig.x = field.x;
  rig.z = field.z;
  const target = { id: field.hulkPieceId!, kind: 'hulk' as const };
  assert.ok(strat(h).towTarget(rig, target));
  assert.equal(strat(h).towTarget(rig, target), false);
  assert.equal(field.amount, SECTION_SCRAP - gathered - HULL_LOAD);
  const g = game(true),
    r = game();
  copy(h, g);
  assert.ok(r.restoreState(JSON.parse(JSON.stringify(h.serializeState()))));
  for (const sim of [h, g, r]) {
    assert.equal(strat(sim).activeTows[0].hullScrap, HULL_LOAD);
    assert.equal(sim.scrapFieldById.get(field.id)!.amount, field.amount);
    assert.equal(disastersOf(sim).crashedHulks[0].hp, 3 * SECTION_SCRAP - gathered - HULL_LOAD);
  }
  const yard = h.buildings.find((b) => b.type === 'yard' && b.team === 0)!;
  let loads = 0;
  for (const sf of fields) {
    const ref = { kind: 'hulk' as const, id: sf.hulkPieceId! };
    do {
      if (!strat(h).activeTows.length) {
        rig.x = sf.x;
        rig.z = sf.z;
        assert.ok(strat(h).towTarget(rig, ref));
      }
      const cargo = strat(h).activeTows[0].hullScrap!;
      assert.ok(cargo <= HULL_LOAD && cargo > 0);
      if (loads === 2) assert.equal(cargo, HULL_LOAD - gathered);
      rig.x = yard.x;
      rig.z = yard.z;
      strat(h)._updateTows(0.05);
      loads++;
      assert.equal(strat(h).activeTows.length, 0);
      assert.deepEqual(site.pieces, poses);
    } while (sf.amount > 0 && loads < 12);
    rig.x = sf.x;
    rig.z = sf.z;
    assert.equal(strat(h).towTarget(rig, ref), false);
  }
  assert.equal(loads, 9);
  assert.equal(site.hp, 0);
  assert.equal(site.salvaged, true);
});
