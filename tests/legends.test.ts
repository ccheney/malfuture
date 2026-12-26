import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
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
    assert.equal(v.weapon, null);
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
for (const faction of Object.keys(LEGENDS) as FactionId[])
  test(faction + ' deploys one support Legend, with no free Core', () => {
    const { sim, l, u, act, tick } = setup(faction);
    assert.equal(sim.legends.roster.length, 1);
    assert.equal(l.faction, faction);
    assert.ok(!act(LEGENDS[faction].actions.length - 1));
    assert.ok(act(3));
    tick(21);
    assert.ok(l.core);
    sim.killUnit(u);
    const medic = must(sim.spawnUnit(0, 'engineer', l.x, l.z));
    medic.x = l.x;
    medic.z = l.z;
    tick(8);
    assert.ok(l.id && l.id !== u.id);
    assert.equal(l.core, 0);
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
  sim.killUnit(must(sim.unitById.get(l.sensor)));
  tick(3);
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
  assert.equal(b.shieldHp, 0);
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
