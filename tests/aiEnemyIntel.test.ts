import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AIPerception, type AIBuildingState, type AIUnitState } from '../src/game/ai/perception.js';
import { FACTION_ORDER, SIM_TICK_HZ } from '../src/game/config.js';
import type { EntityLossRecord } from '../src/game/types.js';

function scouting() {
  const teams = ['ironbloom', ...FACTION_ORDER].map((faction, allianceTeam) => ({
    faction,
    allianceTeam,
    defeated: false,
  }));
  const buildings: AIBuildingState[] = [];
  const units: AIUnitState[] = [];
  const losses: EntityLossRecord[] = [];
  let visible = true;
  let id = 0;
  const entity = (team: number, type: string, x: number) => ({ id: ++id, type, team, x, z: 40, hp: 100, maxHp: 100 });
  function structure(team: number, type: string, x: number) {
    const b: AIBuildingState = { ...entity(team, type, x), tx: x / 2, tz: 20, w: 2, h: 2 };
    buildings.push(b);
    return b;
  }
  function group(team: number, type: string, x: number, size = 1) {
    const row = Array.from({ length: size }, () => entity(team, type, x) as AIUnitState);
    units.push(...row);
    return row;
  }
  structure(0, 'yard', 40);
  const fog = { isWorldVisible: () => visible };
  const ai = new AIPerception({ teams, buildings, units, _recentLosses: losses, fog }, 0);
  function at(time: number, inSight = true) {
    visible = inSight;
    ai.sim.time = time;
    ai.sim.tick = time * SIM_TICK_HZ;
    const intel = ai.perceive(true)?.counterIntel;
    assert.ok(intel);
    return intel;
  }
  return { teams, units, buildings, losses, group, structure, ai, at };
}

test('known factions alone, decoys, concealed forces and allies reveal no counter target', () => {
  const { group, structure, losses, teams, at } = scouting();
  group(1, 'leviathan', 44)[0].isDecoy = true;
  group(2, 'tank', 46)[0].stealthed = true;
  group(3, 'swarmer', 42)[0].stealthed = true;
  group(4, 'gunship', 40)[0].garrisonedIn = 12;
  teams[5].allianceTeam = teams[0].allianceTeam;
  group(5, 'railgun', 43);
  structure(5, 'factory', 39);
  losses.push({ id: 901, kind: 'unit', type: 'droid', x: 42, z: 40, team: 0, killerTeam: 2, tick: 0 });
  assert.equal(at(0).rivals.size, 0);
  group(1, 'tank', 44, 10);
  structure(4, 'helipad', 44);
  const hidden = at(1, false);
  assert.equal(hidden.focusTeam, -1);
  assert.ok(Object.values(hidden.pressure).every((n) => n === 0));
  assert.ok(Object.values(hidden.defense).every((n) => n === 0));
});

test('local threats outweigh distant forces and separate opponents do not add up to a single army', () => {
  const { group, at, ai, teams } = scouting();
  group(1, 'tank', 55, 5);
  const flyers = group(4, 'gunship', 340, 20);
  const local = at(0);
  assert.equal(local.focusTeam, 1);
  assert.equal(local.pressure.heavy, 5);
  assert.ok(local.pressure.air < 1);
  assert.equal(local.defense.air, 0);
  assert.equal(ai.observedThreats.air, 20);
  for (const u of flyers) u.x = 49;
  const incoming = at(1);
  assert.equal(incoming.focusTeam, 4);
  assert.equal(incoming.defense.air, 20);
  teams[4].defeated = true;
  group(2, 'tank', 62, 5);
  group(3, 'tank', 68, 5);
  const divided = at(2);
  assert.equal(divided.rivals.has(4), false);
  assert.equal(ai.observedThreats.heavy, 15);
  assert.ok(divided.pressure.heavy > 5 && divided.pressure.heavy <= 7.5);
});

test('faction expectations yield to observed forces and do not stack on each refresh', () => {
  const { structure, group, at } = scouting();
  for (let i = 1; i <= 5; i++) structure(i, 'yard', 65);
  const clues = at(0).rivals;
  const role = (faction: string) => Array.from(clues.values()).find((r) => r.faction === faction)!.pressure;
  assert.ok(role('ironbloom').heavy > role('rustborn').heavy);
  assert.ok(role('rustborn').siege! > role('ironbloom').siege!);
  assert.ok(role('glassbone').hover > 0 && role('glassbone').air === 0);
  assert.ok(role('chitin').infantry > 0 && role('chitin').swarm > 0);
  assert.ok(role('aurelia').hover > 0 && role('aurelia').air > 0);
  group(1, 'gunship', 70, 8);
  const seen = at(1).rivals.get(1)!;
  const confirmed = at(13).rivals.get(1)!;
  assert.equal(confirmed.pressure.air, 8);
  assert.ok(confirmed.pressure.heavy < 0.5);
  assert.equal(seen.pressure.air, 8);
  assert.equal(clues.get(1)!.pressure.air, 0);
});

test('composition memory survives loss of visual contact without retaining targets or tracking hidden changes', () => {
  const { group, ai, at } = scouting();
  const tanks = group(1, 'tank', 64, 8);
  at(0);
  for (const u of tanks) {
    u.type = 'gunship';
    u.x = 250;
  }
  const fading = at(20, false);
  assert.equal(ai.getSnapshot().knownEnemyUnits.size, 0);
  assert.equal(ai.observedThreats.heavy, 0);
  assert.equal(fading.pressure.heavy, 4);
  assert.equal(fading.defense.heavy, 2);
  assert.equal(fading.pressure.air, 0);
  assert.equal(fading.rivals.get(1)?.lastSeen, 0);
  assert.equal(at(80, false).focusTeam, -1);
  assert.equal(at(81).focusTeam, 1);
  assert.equal(at(1, false).rivals.size, 0, 'a rewind cannot preserve later intelligence');
});

test('worker raids and actual own losses change priorities once per event, even when the worker is away', () => {
  const { group, at, losses } = scouting();
  const worker = group(0, 'salvager', 180)[0];
  group(1, 'tank', 56);
  group(2, 'tank', 187);
  const start = at(0);
  assert.equal(start.focusTeam, 1);
  assert.ok(start.rivals.get(2)!.defense.heavy > 0);
  for (let t = 1; t <= 4; t++) {
    worker.hp -= 10;
    at(t);
  }
  const raid = at(4);
  assert.equal(raid.focusTeam, 2);
  assert.ok(raid.rivals.get(2)!.harassment > 0.3);
  assert.deepEqual(at(4), raid, 'repeated perception alone is not a new attack');
  const loss: EntityLossRecord = {
    kind: 'unit',
    id: worker.id,
    type: worker.type,
    x: worker.x,
    z: worker.z,
    team: 0,
    killerTeam: 1,
    tick: 4 * SIM_TICK_HZ,
  };
  losses.push({ ...loss, team: 3 });
  assert.equal(at(4).rivals.get(1)!.harassment, 0, 'other teams’ losses are private');
  worker.hp = 0;
  losses.push(loss);
  const hit = at(4);
  assert.equal(hit.rivals.get(1)!.harassment, 0.35);
  assert.deepEqual(at(4), hit);
  assert.ok(at(24).rivals.get(1)!.harassment < 0.2);
});

test('nearby outposts count once and only operational defenses contribute to air and ground cover', () => {
  const { group, structure, at } = scouting();
  structure(0, 'refinery', 220);
  structure(0, 'extractor', 222);
  const sam = structure(1, 'sam', 230);
  structure(1, 'hive', 228);
  structure(1, 'turret', 226).poweredOff = true;
  structure(1, 'artillery', 225).buildProgress = 0.25;
  structure(1, 'obelisk', 235).empTimer = 5;
  group(1, 'rocket', 225);
  group(1, 'interceptor', 224);
  group(1, 'empwalker', 223);
  const observed = at(0).rivals.get(1)!;
  assert.equal(observed.antiAir, 3.5);
  assert.equal(observed.fortifications, 1);
  assert.equal(observed.defense.air, 1);
  sam.hp = 0;
  const hidden = at(2, false).rivals.get(1)!;
  assert.ok(hidden.antiAir > 2.5 && hidden.antiAir < 3.5);
  assert.equal(at(3).rivals.get(1)!.antiAir, 2.5);
});

test('an empty re-scouted site looks the same whether an unseen structure moved or was destroyed', () => {
  function rescout(moved: boolean) {
    const { structure, ai, at } = scouting();
    ai.sim.fog = { isWorldVisible: (x) => x < 120 };
    const radar = structure(1, 'sam', 60);
    assert.equal(at(0).rivals.get(1)?.antiAir, 1);
    if (moved) {
      radar.x = 204;
      radar.tx = 102;
    } else radar.hp = 0;
    const intel = at(1);
    assert.equal(ai.knownEnemyBuildings.has(radar.id), false);
    return intel;
  }
  assert.deepEqual(rescout(true), rescout(false));
});

test('a rival remaining visible does not keep long-gone aircraft or raids alive', () => {
  const { ai, group, structure, at } = scouting();
  structure(1, 'yard', 60);
  structure(1, 'turret', 57);
  const wing = group(1, 'gunship', 66, 5);
  const worker = group(0, 'harvester', 52)[0];
  assert.equal(at(0).defense.air, 5);
  for (const u of wing) u.x = 240;
  ai.sim.fog = { isWorldVisible: (x) => x < 100 };
  worker.hp -= 10;
  assert.ok(at(1).rivals.get(1)!.harassment > 0, 'a visible tower can threaten workers');
  const later = at(140);
  assert.equal(later.pressure.air, 0);
  assert.equal(later.defense.air, 0);
  assert.equal(later.focusTeam, 1);
});

test('only revealed sleeper pods count, and a pod attached to a building counts once', () => {
  const { ai, structure, at } = scouting();
  const trap = structure(1, 'sleeper', 41);
  const pod = { id: 10, team: 1, x: 49, z: 40, state: 'armed' };
  let revealed = false;
  ai.sim.sleepers = {
    sleepers: [pod, { ...pod, id: 11, buildingId: trap.id }],
    isVisibleToTeam: () => revealed,
  };
  assert.equal(at(0).focusTeam, -1);
  revealed = true;
  assert.equal(at(1).defense.sleepers, 2);
  assert.equal(ai.observedThreats.sleepers, 2);
});

test('only visible active support increases the estimated threat of covered attackers, once per service', () => {
  const { group, ai, at } = scouting();
  const tank = group(1, 'tank', 62)[0];
  const weight = (id: number) => ai.getSnapshot().knownEnemyUnits.get(id)?.threatValue;
  at(1);
  const base = weight(tank.id)!;
  const [rig] = group(1, 'logistics', 64);
  const [flagship, other] = group(1, 'leviathan', 78, 2);
  at(2);
  assert.equal(weight(flagship.id), 0);
  assert.equal(weight(rig.id), 0);
  const reinforced = weight(tank.id)!;
  assert.ok(reinforced > base);
  other.empTimer = 1;
  at(3);
  assert.equal(weight(tank.id), reinforced);
  flagship.stealthed = true;
  at(4);
  assert.ok(weight(tank.id)! > base && weight(tank.id)! < reinforced);
  rig.x = 84;
  at(5);
  assert.equal(weight(tank.id), base);
});
