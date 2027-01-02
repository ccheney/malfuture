import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { battle, advance } from '../tools/deadWeightTrial.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { openWarStore, recordWarVictory, warCarryover } from '../src/game/campaign/deadWeight/records.js';
import { createFreshCampaignProfileStore } from '../src/game/campaign/profiles.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import { warSeed, departure } from '../src/game/campaign/deadWeight/scenario.js';

test('a victory carries the best surviving crews through a profile reload, separate from a replay', () => {
  const b = battle('I2', 'standard', false, warSeed('ironbloom-02'), { 'dw:result:I1:press': true });
  advance(b);
  const droids = b.units.filter((u) => u.team === 0 && u.type === 'droid');
  const [lost, vet] = droids;
  Object.assign(vet, { vetRank: 1, vetXp: 1650, kills: 7, hp: 50 });
  Object.assign(lost, { vetRank: 2, vetXp: 7000, kills: 15, hp: 0 });
  const loan = b.get('loan')!;
  Object.assign(loan, { vetRank: 2, vetXp: 5000, kills: 16 });
  b.spawn(0, 'C4', Array(8).fill('droid'));
  for (const key of ['garage', 'gun1', 'gun2']) b.strike(key);
  advance(b);
  assert.equal(b.flag('win'), true);
  const flags = b.rt.getState().flags;
  assert.equal(b.past('I2', 'returning'), 8);
  let store = recordWarVictory(openWarStore(createFreshCampaignProfileStore()), { missionId: 'ironbloom-01' }).store;
  store = recordWarVictory(store, { missionId: b.op.id, storyFlags: flags }).store;
  store = recordWarVictory(store, { missionId: b.op.id, storyFlags: { 'dw:plan:I2': 'B' } }).store;
  const profile = parseAndMigrateCampaignProfiles(serializeCampaignProfileEnvelope(store)).store.commands.ironbloom;
  for (const replay of [false, true]) {
    const next = battle('I3', 'standard', false, warSeed('ironbloom-03'), warCarryover(profile, 3, replay));
    const troops = next.units.filter((u) => u.team === 0);
    assert.equal(troops.filter((u) => u.type === 'droid').length, replay ? 4 : 8);
    assert.equal(
      troops.some((u) => u.vetRank === 2),
      false
    );
    const veterans = troops.filter((u) => u.vetRank === 1);
    assert.equal(veterans.length, replay ? 0 : 1);
    if (replay) continue;
    const [returned] = veterans;
    assert.equal(returned.kills, 7);
    assert.equal(returned.vetXp, 1650);
    assert.equal(returned.hp, returned.maxHp);
    assert.ok(returned.maxHp > troops.find((u) => u.type === 'droid' && !u.vetRank)!.maxHp);
    assert.ok(next.sim.restoreState(JSON.parse(JSON.stringify(next.sim.serializeState()))));
    assert.equal(next.sim.unitById.get(returned.id)?.vetXp, 1650);
  }
});

test('upgraded field works travel through a squad mission and old records keep the authored defaults', () => {
  const b = battle('I3');
  const refinery = b.buildings.find((v) => v.team === 0 && v.type === 'refinery')!;
  refinery.yardTier = 2;
  b.set('staging', false);
  b.strike('shears');
  advance(b);
  assert.equal(b.past('I3', 'refineryTier'), 2);
  const memories = {
    'dw:result:I3:refineryTier': 2,
    'dw:result:I3:yardTier': 99,
    'dw:result:I4:returning': 1,
    'dw:result:I4:crew0': 'broken',
  };
  const base = battle('I5');
  const upgraded = battle('I5', 'standard', false, 343, memories);
  const plant = (b: typeof upgraded) => b.buildings.find((v) => v.team === 0 && v.type === 'refinery')!;
  assert.equal(plant(base).yardTier, 1);
  assert.equal(plant(upgraded).yardTier, 2);
  assert.ok(plant(upgraded).maxHp > plant(base).maxHp);
  assert.ok((upgraded.building('yard')!.yardTier ?? 1) <= 4);
  assert.equal(base.units.length, upgraded.units.length);
});

test('every faction has distinct, powered field camps with space for production and a returning crew slot', () => {
  const layouts = new Set<string>();
  for (const op of OPERATIONS) {
    if (op.index < 3 || !['Build', 'Mobile'].includes(op.mode)) continue;
    const prev = 'dw:result:' + op.code[0] + (op.index - 1);
    const b = battle(op.code, 'standard', false, warSeed(op.id), {
      [prev + ':returning']: 1,
      [prev + ':crew0']: JSON.stringify(['tank', 1, 2510, 3]),
    });
    const center = b.at(departure(op));
    const works = b.buildings.filter(
      (v) => v.team === 0 && ['yard', 'factory', 'droidbay', 'refinery', 'extractor'].includes(v.type)
    );
    const layout =
      op.commandId +
      works
        .map((v) => [v.type, v.x - center.x, v.z - center.z].join('/'))
        .sort()
        .join(',');
    assert.ok(!layouts.has(layout), op.code);
    layouts.add(layout);
    assert.ok(!b.player.lowPower, op.code);
    assert.ok(b.flag('staging'));
    assert.ok(works.some((v) => v.type === 'yard') && works.some((v) => v.type === 'refinery'));
    assert.equal(
      works.some((v) => v.type === 'factory'),
      op.code === 'R5',
      op.code
    );
    // The east nursery is a separate defended objective.
    assert.deepEqual(
      works.filter((v) => v.type === 'droidbay').map((v) => v.id),
      op.code === 'C7' ? [b.n('site:eastBay')] : [],
      op.code
    );
    assert.equal(b.units.filter((u) => u.team === 0 && u.type === 'tank' && u.vetXp === 2510).length, 1, op.code);
  }
});
