import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { spawnScrapCrate, type FactionMechanicsSimLike } from '../src/game/sim/factionMechanics.js';
import { Simulation, type SimulationOptions } from '../src/game/simulation.js';
import { LEGENDS, legendRoster } from '../src/game/legendRoster.js';
import type { FactionId } from '../src/game/types.js';
import {
  createFreshCampaignProfileStore,
  listCommandMissionIds,
  recordLastFreightCard,
  resetCommandProfile,
} from '../src/game/campaign/profiles.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { sanitizeGuestCommandPayload } from '../src/net/netSync.js';
import { must, relicsOf, strat, createDirectHostGuestLobby, connectGuestSimulation } from './simBatchHelpers.js';
const opts = { mapId: 'rustbasin', seed: 18019, enableAI: false };
function setup(faction: FactionId = 'ironbloom', options: SimulationOptions = opts) {
  const sim = new Simulation({ ...options, playerFaction: faction, legendSeats: { 0: { [faction]: 'first' } } });
  const l = must(sim.legends.get(0));
  const u = must(sim.unitById.get(l.id));
  const b = must(sim.legends.yard(0));
  const store = relicsOf(sim);
  const r = store.relics[0];
  Object.assign(r, { socketTeam: 0, socketBuildingId: b.id, x: b.x, z: b.z, exposed: true });
  u.x = b.x;
  u.z = b.z + b.h + 1;
  const act = (action: number) => sim.executeNetCommand(0, 'legend', { action, coreId: r.id });
  const tick = (n: number) => {
    sim.time += n;
    sim.legends.update(n);
  };
  return { sim, l, u, b, store, r, act, tick };
}
test('an ending alone cannot unlock a command, and only the completed faction survives reset and migration', () => {
  const s = createFreshCampaignProfileStore();
  const choice = { commandId: 'chitin', optionId: 'chitin-lift-nursery', allowBeforeMissionNine: true } as const;
  assert.deepEqual(legendRoster(recordLastFreightCard(s, choice).store), {});
  const chapters = {
    ...s,
    commands: { ...s.commands, chitin: { ...s.commands.chitin, completedMissionIds: listCommandMissionIds('chitin') } },
  };
  assert.deepEqual(legendRoster(chapters), {});
  const won = recordLastFreightCard(chapters, choice).store;
  const reset = resetCommandProfile(won, 'chitin');
  const saved = serializeCampaignProfileEnvelope(reset);
  const restored = parseAndMigrateCampaignProfiles(saved).store;
  assert.deepEqual(legendRoster(restored), { chitin: 'second' });
  assert.equal(
    new Simulation({ ...opts, playerFaction: 'glassbone', legendSeats: { 0: legendRoster(restored) } }).legends.active,
    false
  );
});
test('same Core survives transformation, replication, death and enemy recovery', () => {
  const { sim, l, u, store, r, act, tick } = setup();
  const n = store.relics.length;
  assert.ok(act(3));
  tick(19);
  assert.equal(l.core, 0);
  tick(1);
  assert.equal(l.core, r.id);
  assert.equal(store.getTeamCoreCount(0), 0);
  assert.equal(sim.executeNetCommand(0, 'dropRelic', { unitIds: [u.id] }), false);
  assert.equal(store.sacrificeCore(0, r.id), false);
  assert.equal(store.relics.length, n);
  const copy = new Simulation(opts);
  assert.ok(copy.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  const guest = new Simulation({ ...opts, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(sim.packNetSnapshot(0)));
  for (const s of [sim, copy, guest]) {
    const hero = must(s.legends.get(0));
    assert.equal(hero.core, r.id);
    const v = must(s.unitById.get(hero.id));
    assert.ok(!v.hasRelicId);
    assert.equal(v.weapon?.damage, 12);
    assert.ok(v.maxHp >= 1850);
  }
  copy.killUnit(
    must(copy.unitById.get(u.id)),
    copy.units.find((v) => v.team === 1)
  );
  const dropped = must(copy.relics.relics.find((a) => a.id === r.id));
  assert.equal(dropped.carrierId, null);
  assert.equal(dropped.cooldown, 3);
  const thief = must(copy.units.find((v) => v.team === 1 && v.type === 'scout'));
  thief.x = dropped.x;
  thief.z = dropped.z;
  assert.ok(!copy.relics.tryPickup(thief, r.id));
  dropped.cooldown = 0;
  assert.ok(copy.relics.tryPickup(thief, r.id));
  assert.equal(thief.hasRelicId, r.id);
  assert.equal(copy.relics.relics.length, n);
  copy.time += 91;
  assert.ok(copy.executeNetCommand(0, 'legend', { action: 4 }));
  assert.equal(copy.legends.get(0)?.core, 0);
});
test('interruption leaves the Core in the vault and the guest cannot name another team', () => {
  const { l, u, r, act, tick } = setup();
  assert.ok(act(3));
  u.x += 6;
  tick(21);
  assert.equal(l.channel, null);
  assert.equal(l.core, 0);
  assert.equal(r.socketTeam, 0);
  assert.equal(sanitizeGuestCommandPayload('legend', { action: 4, team: 1 }).ok, true);
  assert.equal(sanitizeGuestCommandPayload('legend', { action: 3, coreId: Infinity }).ok, false);
});

test('a bound Core gives enemies no sight or carrier beacon, even after the map reveal timer', () => {
  const { sim, u, r, store, act, tick } = setup();
  assert.ok(act(3));
  tick(250);
  store.update(1);
  assert.equal(r.carrierId, u.id);
  assert.equal(r.exposed, false);
  const enemy = new Simulation({ ...opts, localTeam: 1, isNetClient: true });
  const sync = () => {
    sim.tick += 5;
    sim.updateTeamFog(1);
    const snap = sim.packNetSnapshot(0, null, null, 1);
    assert.ok(enemy.applyNetSnapshot(must(decodeBinarySnapshot(must(encodeBinarySnapshot(snap))))));
  };
  const visible = () => sim.getTeamFog(1).isWorldVisible!(u.x, u.z);
  const beacon = () => enemy.relics.relics.find((core) => core.id === r.id);
  sync();
  assert.equal(visible(), false);
  assert.equal(enemy.unitById.has(u.id), false);
  assert.equal(beacon(), undefined);
  const scout = must(sim.units.find((unit) => unit.team === 1 && unit.type === 'scout'));
  const home = { x: scout.x, z: scout.z };
  Object.assign(scout, { x: u.x + 2, z: u.z });
  sync();
  assert.equal(visible(), true);
  assert.ok(!must(enemy.unitById.get(u.id)).hasRelicId);
  assert.equal(beacon(), undefined);
  Object.assign(scout, home);
  u.x += 4;
  tick(1);
  sync();
  assert.equal(visible(), false);
  assert.equal(enemy.unitById.has(u.id), false);
  assert.equal(beacon(), undefined);
  sim.killUnit(u);
  sync();
  assert.equal(must(beacon()).carrierId, null);
  assert.equal(must(beacon()).cooldown, 3);
});

for (const faction of Object.keys(LEGENDS) as FactionId[])
  test(faction + ' drops one Core per death, both awakened and ordinary', () => {
    const { sim, l, u, act, tick, store, r } = setup(faction);
    const count = store.relics.length;
    assert.equal(sim.legends.roster.length, 1);
    assert.equal(l.faction, faction);
    assert.ok(!act(LEGENDS[faction].actions.length - 1));
    assert.ok(act(3));
    tick(21);
    assert.ok(l.core);
    sim.killUnit(u);
    assert.equal(store.relics.length, count);
    assert.equal(r.carrierId, null);
    assert.equal(r.cooldown, 3);
    const medic = must(sim.spawnUnit(0, 'engineer', l.x, l.z));
    medic.x = l.x;
    medic.z = l.z;
    tick(8);
    assert.ok(l.id && l.id !== u.id);
    assert.equal(l.core, 0);
    const recovered = must(sim.unitById.get(l.id));
    sim.killUnit(recovered);
    tick(1);
    assert.equal(store.relics.length, count + 1);
    const drop = must(store.relics.at(-1));
    assert.notEqual(drop.id, r.id);
    assert.equal(drop.cooldown, 3);
    assert.equal(drop.exposed, true);
    assert.equal(drop.carrierId, null);
    assert.equal(drop.socketBuildingId, null);
    assert.ok(Math.hypot(drop.x - recovered.x, drop.z - recovered.z) < 16);
  });

test('turning off Cores in Skirmish also disables Legend drops', () => {
  const sim = new Simulation({
    ...opts,
    playerFaction: 'ironbloom',
    legendSeats: { 0: { ironbloom: 'first' } },
    mutators: { relics: false },
  });
  sim.killUnit(must(sim.unitById.get(must(sim.legends.get(0)).id)));
  assert.equal(sim.relics.relics.length, 0);
});

test('Pell projects unarmed copies and cannot recall a Core carrier or recall through a broken mirror', () => {
  const { sim, l, u, act, tick } = setup('glassbone');
  const v = must(sim.spawnUnit(0, 'tank', u.x + 2, u.z));
  assert.ok(act(3));
  tick(20);
  assert.ok(act(0));
  assert.ok(sim.executeNetCommand(0, 'legend', { action: 1, x: u.x + 20, z: u.z }));
  const d = must(sim.units.find((unit) => unit.isDecoy && unit.id !== l.sensor));
  assert.equal(d.hp, 1);
  assert.equal(d.weapon, null);
  assert.equal(d.sight, 0);
  u.x += 20;
  v.x = u.x;
  tick(0.1);
  assert.ok(act(2));
  const start = v.x;
  const count = sim.relics.relics.length;
  sim.killUnit(must(sim.unitById.get(l.sensor)));
  sim.killUnit(d);
  tick(3);
  assert.equal(sim.relics.relics.length, count);
  assert.equal(v.x, start);
  assert.equal(l.channel, null);
});
test('June conserves live shields and only restores surviving photographed units still in frame', () => {
  const { sim, l, u, act, tick } = setup('aurelia');
  const a = must(sim.spawnUnit(0, 'tank', u.x + 1, u.z)),
    b = must(sim.spawnUnit(0, 'tank', u.x + 1, u.z + 2));
  assert.ok(act(3));
  tick(20);
  Object.assign(a, { hp: 42, shieldHp: 0, maxShieldHp: 200 });
  Object.assign(b, { shieldHp: 200, maxShieldHp: 200 });
  u.shieldHp = 0;
  assert.ok(act(0));
  assert.equal((a.shieldHp ?? 0) + (b.shieldHp ?? 0), 200);
  assert.equal(a.shieldHp, 100);
  assert.ok(act(2));
  a.shieldHp = b.shieldHp = 0;
  b.x += 30;
  tick(6);
  assert.equal(a.shieldHp, 100);
  assert.equal(b.shieldHp, 6, 'outside the photograph but still inside the passive aura');
  assert.equal(a.hp, 42);
  assert.ok(!l.photo);
});
test('Forty-Seven shields friendlies only from the chosen side and runs out of capacity', () => {
  const { sim, u, l, act, tick } = setup();
  assert.ok(act(3));
  tick(20);
  assert.ok(sim.executeNetCommand(0, 'legend', { action: 1, x: l.x, z: l.z + 20 }));
  const source = { team: 1, x: l.x, z: l.z - 20 };
  assert.equal(sim.legends.intercept(u, source, 100), 100);
  source.z += 40;
  assert.equal(sim.legends.intercept(u, source, 800), 200);
  assert.equal(l.barrier, 0);
});
test('Tik creates a vulnerable heart. Destroying it ends the healing', () => {
  const { sim, u, l, act, tick } = setup('chitin');
  assert.ok(act(3));
  tick(20);
  assert.ok(act(2));
  u.hp -= 100;
  const before = u.hp;
  tick(1.1);
  assert.ok(u.hp > before);
  sim.killUnit(must(sim.unitById.get(l.heart)));
  const healed = u.hp;
  tick(1.1);
  assert.equal(u.hp, healed);
});
test('Coil restores a real wreck once, and salvaging the pile cancels reconstruction', () => {
  for (const interrupted of [false, true]) {
    const { sim, u, l, act, tick } = setup('rustborn');
    sim.teams[0].alloy = 3000;
    assert.ok(act(3));
    tick(20);
    const v = must(sim.spawnUnit(0, 'tank', u.x + 1, u.z));
    sim.killUnit(v);
    assert.equal(l.parts, 1);
    const pile = must(sim.scrapFields.find((p) => p.id === l.wrecks[0]?.pile));
    const balance = sim.teams[0].alloy;
    assert.ok(act(2));
    if (interrupted) pile.amount = 0;
    tick(12);
    const rebuilt = sim.units.find((other) => other.team === 0 && other.type === 'tank' && other.hp > 0);
    if (interrupted) {
      assert.ok(!rebuilt);
      assert.equal(sim.teams[0].alloy, balance);
    } else {
      assert.ok(rebuilt);
      assert.equal(rebuilt.hp, Math.round(rebuilt.maxHp * 0.4));
      assert.equal(pile.amount, 0);
      assert.ok(sim.teams[0].alloy < balance);
    }
  }
});
test('guest unlocks belong to the resolved seat and the host switch defaults off', () => {
  for (const enabled of [undefined, true]) {
    const { hostSession } = createDirectHostGuestLobby({
      lobbyConfig: { mapId: 'rustbasin', mutators: { legends: enabled } },
      hostOptions: { localLegends: () => ({ ironbloom: 'second' }) },
      guestOptions: { localLegends: () => ({ glassbone: 'first' }) },
    });
    const seats = must(hostSession.lobbyState).slots;
    seats[0].faction = 'ironbloom';
    seats[1].faction = 'glassbone';
    const match = must(hostSession.launchMatch({ seed: 77 }));
    assert.deepEqual(
      match.matchConfig.legendSeats,
      enabled ? { 0: { ironbloom: 'second' }, 1: { glassbone: 'first' } } : {}
    );
  }
});
test('the binary transport preserves active channels and applied upgrades on a remote client', () => {
  const multiplayer = {
    ...opts,
    mapId: 'hex_crossing',
    slots: ['glassbone', 'chitin', 'aurelia'].map((faction, i) => ({ faction, isHuman: true, allianceTeam: i + 1 })),
  };
  const { sim, r, act, tick } = setup('glassbone', multiplayer);
  const remote = new Simulation({ ...multiplayer, localTeam: 1, isNetClient: true });
  const { sync } = connectGuestSimulation(sim, remote);
  assert.ok(act(3));
  sim.tick += 5;
  sync();
  assert.ok(!remote.legends.get(0), 'enemy channels stay private');
  assert.ok(strat(sim).setDiplomacy(0, 1, 'ally', { force: true }));
  sync();
  assert.equal(remote.legends.get(0)?.channel?.kind, 'awaken');
  tick(20);
  sim.tick += 5;
  sync();
  assert.equal(remote.legends.get(0)?.core, r.id);
});

const legendHull = {
  ironbloom: 2200,
  glassbone: 1850,
  chitin: 1850,
  aurelia: 1850,
  rustborn: 2050,
};

for (const faction of Object.keys(LEGENDS) as FactionId[]) {
  const name = LEGENDS[faction].name;
  test(name + ' defends itself without an order', () => {
    const { sim, u } = setup(faction);
    const target = must(sim.spawnUnit(1, 'tank', u.x + 7, u.z));
    target.weapon = null;
    assert.equal(u.state, 'IDLE');
    for (let i = 0; i < 40 && !u.cooldown; i++) sim.step(0.05);
    assert.ok(u.cooldown > 0);
  });

  for (const type of ['tank', 'gunship']) {
    test(name + ' joins the group attack and fires on a ' + type, () => {
      const { sim, u, tick } = setup(faction);
      const escort = must(sim.spawnUnit(0, type === 'tank' ? 'droid' : 'rocket', u.x + 2, u.z));
      const target = must(sim.spawnUnit(1, type, u.x + 17, u.z));
      target.weapon = null;
      tick(0.1);
      const before = Math.hypot(target.x - u.x, target.z - u.z);
      assert.equal(sim.issueAttack([escort.id, u.id], target.id), 2);
      assert.equal(u.attackTargetId, target.id);
      sim._recalcUnitStats(u);
      assert.equal(u.maxHp, legendHull[faction]);
      assert.ok(u.weapon && u.weapon.damage > 0 && u.weapon.damage / u.weapon.cooldown < 15);
      for (let i = 0; i < 100 && !u.cooldown; i++) sim.step(0.05);
      assert.ok(Math.hypot(target.x - u.x, target.z - u.z) < before);
      assert.ok(u.cooldown > 0);
    });
  }
}

test('all five mobile auras cover aircraft, stop at twenty-four tiles and shut down during disruption', () => {
  for (const faction of Object.keys(LEGENDS) as FactionId[]) {
    const { sim, u, tick } = setup(faction);
    const wing = must(sim.spawnUnit(0, 'gunship', u.x + 5, u.z));
    const enemy = must(sim.spawnUnit(1, 'gunship', u.x + 5, u.z));
    function sample(unit: typeof wing) {
      Object.assign(unit, { hp: 100, maxShieldHp: 100, shieldHp: 0, empTimer: 0 });
      tick(1.1);
      return [
        sim.legends.intercept(unit, { team: 1, x: u.x + 30, z: u.z }, 100),
        sim.legends.fireRate(unit),
        unit.hp,
        unit.shieldHp,
        sim.legends.mobility(unit),
      ];
    }
    const neutral = [100, 1, 100, 0, 1];
    const expected = {
      ironbloom: [85, 1, 100, 0, 1],
      glassbone: [100, 1.1, 100, 0, 1],
      chitin: [100, 1, 105, 0, 1],
      aurelia: [100, 1, 100, 6, 1],
      rustborn: [100, 1, 100, 0, 1.1],
    };
    wing.maxHp = 100;
    wing.x = u.x + 48.1;
    assert.deepEqual(sample(wing), neutral, faction);
    assert.deepEqual(sample(enemy), neutral, faction);
    wing.x = u.x + 48;
    if (faction === 'chitin') wing.maxHp = 200;
    assert.deepEqual(sample(wing), expected[faction], faction);
    u.empTimer = 2;
    assert.deepEqual(sample(wing), neutral, faction);
  }
});

test('a wounded ally triggers Forty-Seven’s defenses without stopping the column', () => {
  const { sim, u, l, tick, act } = setup();
  assert.ok(act(3));
  tick(21);
  const tank = must(sim.spawnUnit(0, 'tank', u.x - 3, u.z));
  tick(0.1);
  tank.hp = tank.maxHp * 0.65;
  const source = { team: 1, x: u.x + 20, z: u.z };
  assert.equal(sim.legends.intercept(tank, source, 100), 70);
  assert.ok(l.stanceUntil > sim.time);
  assert.equal(sim.legends.mobility(u), 1);
  assert.equal(l.barrier, 0);
  tank.hp = tank.maxHp * 0.45;
  assert.equal(sim.legends.intercept(tank, source, 100), 0);
  assert.equal(l.barrier, 500);
  assert.equal(sim.legends.mobility(u), 1);
});

test('Coil retains scrap armor and wounds across a Core upgrade, a save and a binary snapshot', () => {
  const { sim, u, act, tick } = setup('rustborn');
  spawnScrapCrate(sim as unknown as FactionMechanicsSimLike, u.x, u.z);
  sim.step(0.05);
  assert.equal(u.scrapTier, 1);
  assert.equal(u.maxHp, 2358);
  assert.ok(act(3));
  tick(20);
  assert.equal(u.maxHp, 2829);
  u.hp -= 375;
  const copy = new Simulation(opts);
  assert.ok(copy.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  const remote = new Simulation({ ...opts, isNetClient: true });
  assert.ok(remote.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(sim.packNetSnapshot(0))!)!));
  for (const game of [copy, remote]) {
    const coil = must(game.unitById.get(u.id));
    assert.equal(coil.hp, u.hp);
    assert.equal(coil.maxHp, 2829);
    assert.equal(coil._baseMaxHp, 2460);
  }
});
