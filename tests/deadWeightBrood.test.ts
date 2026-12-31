import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { readFieldLog } from '../src/game/campaign/deadWeight/dispatchLog.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { aliveBed, erupt, scorch } from '../src/game/sim/operations/war/brood/colony.js';
import { advance, battle, order, runTrial, type Orders } from '../tools/deadWeightTrial.js';
import { chitin } from '../tools/deadWeightBrood.js';

function fight(route: string, observe?: Orders) {
  const b = runTrial(route.slice(0, 2), chitin[route], { observe });
  assert.equal(b.flag('win'), true, route + ' ' + (b.flag('reason') ?? fieldReport(b.rt)?.metric));
  assert.equal(b.flag('plan:' + route.slice(0, 2)), route[2]);
  return b;
}

test('C1 a fixed detachment can pin the cutter, finish three crews and break the lift', () => {
  const b = fight('C1A');
  assert.equal(b.flag('pinned'), true);
  assert.equal(b.flag('scatter'), true);
  assert.equal(b.flag('result:C1:call'), true);
  assert.equal(b.count(['lift', 'cutter', 'eastCrew', 'westCrew']), 4);
  assert.ok(b.player.alloy <= 180);
}, 20000);

test('C1 drivers abandon a contested lift, but come to rescue a jammed drill', () => {
  const rush = runTrial('C1', {
    timeout: 75,
    orders(b, t) {
      if (t === 1)
        b.send(
          b.units.filter((u) => u.team === 0).map((u) => u.id),
          'C5',
          true
        );
    },
  });
  assert.ok(!rush.get('lift') && !rush.ended);
  assert.ok(rush.near('eastCrew', 'E3') && rush.near('westCrew', 'A3'));
  assert.ok(fieldReport(rush.rt)?.threat.includes('seams'));
  const jam = fight('C1B');
  assert.equal(jam.flag('jammed'), true);
  assert.ok(!jam.flag('scatter'));
}, 20000);

test('C2 a funded clutch rides a real tow into the rig before the brood secures its bore', () => {
  const b = fight('C2B');
  assert.equal(b.flag('clutch'), true);
  assert.equal(b.flag('plan:C2'), 'B');
  assert.equal(b.n('hold:shaft'), 4);
}, 20000);

test('C3 flankers can rupture three reservoirs before the fleet draws a full charge', () => {
  const b = fight('C3A');
  assert.ok(b.n('charge') > 0 && b.n('charge') < 100);
}, 20000);

test('C4 the freight intake remains a viable alternative to capturing the west fan', () => {
  const b = fight('C4B');
  assert.ok(b.disabled('command') && b.disabled('intake'));
}, 20000);

test('C5 a lure brings the plated walker into the Voltaic bed and opens the works', () => {
  const b = fight('C5B');
  assert.equal(b.flag('burned'), true);
  assert.equal(b.flag('plan:C5'), 'B');
  assert.equal(b.n('hold:eaten'), 3);
}, 20000);

test('C6 a real Grazer load can feed the bridge and the deep nest survives the assault', () => {
  const b = fight('C6B');
  assert.ok(b.sim.stats[0].harvested >= 30);
  assert.equal(b.flag('plan:C6'), 'B');
  assert.equal(b.flag('result:C6:titan'), !!b.unit('titan'));
}, 20000);

test('C7 Tik and the flooded pipe can sustain a split-front campaign', () => {
  const b = fight('C7B');
  assert.ok(b.flag('breach:west') && b.flag('breach:east'));
  assert.equal(b.flag('bypass'), true);
}, 30000);

test('C8 waiting for two spotted engines makes one market salvo hit both', () => {
  let first = 0,
    second = 0;
  const b = fight('C8A', (b, t) => {
    const label = fieldReport(b.rt)?.actions.find((a) => a.id === 'salvo' && a.available)?.label;
    if (label?.includes('1 in range') && !first) first = t;
    if (label?.includes('2 in range') && !second) second = t;
  });
  assert.ok(first > 0 && second > first);
  assert.equal(b.flag('plan:C8'), 'A');
  assert.deepEqual(
    readFieldLog(b.rt)
      .filter((e) => e.voice === 'dw-command-C8')
      .map((e) => e.cell),
    ['D4']
  );
  assert.ok(!b.unit('bore') && !b.unit('cutter'));
}, 20000);

test('the drowned district pack emerges from the warned vent even if the other sonar takes over', () => {
  const b = battle('G6');
  const wave = ['tank', 'droid', 'droid', 'rocket'];
  assert.equal(erupt(b, 'sound', 1, 'D2', wave, 'A5', 0.09), 'warning');
  b.strike('east');
  const ids = new Set(b.units.map((u) => u.id));
  assert.equal(erupt(b, 'sound', 1, 'B2', wave, 'E3', 0.09), 'emerged');
  const pack = b.units.filter((u) => !ids.has(u.id));
  assert.equal(pack.length, 4);
  assert.ok(pack.every((u) => u.team === 1 && b.cell(u) === 'D2'));
});

test('a consumed bed keeps its roots, a scorched one cuts healing and an interrupted emergence stays sealed', () => {
  const b = battle('C2');
  const c = b.sim.crystalSim;
  assert.ok(aliveBed(b, 'B4', 12));
  const { tx, tz } = b.sim.map.campaign.cells.B4.center;
  for (let x = tx - 6; x <= tx + 6; x++) for (let z = tz - 6; z <= tz + 6; z++) c.harvestTile(x, z, 10000);
  assert.ok(aliveBed(b, 'B4', 12));
  assert.equal(erupt(b, 'test', 0, 'D3', ['droid', 'droid'], 'E1', 1), 'warning');
  assert.ok(b.flag('mouth:test:rooted'));
  scorch(b, { x: b.n('mouth:test:x'), z: b.n('mouth:test:z') }, 6);
  assert.equal(erupt(b, 'test', 0, 'D3', ['droid', 'droid'], 'E1', 1), 'sealed');
  const n = b.units.length;
  for (let i = 0; i < 40; i++) erupt(b, 'test', 0, 'D3', ['droid', 'droid'], 'E1', 1);
  assert.equal(b.units.length, n);
  scorch(b, 'B4', 15);
  scorch(b, 'E3', 15);
  advance(b);
  assert.equal(b.flag('lost'), true);
});

test('C6 captured conveyors reverse, dead guns stop firing and the Titan is expendable', () => {
  const b = battle('C6');
  b.seize('right', 1);
  b.strike('gun-left');
  b.strike('titan');
  advance(b, 7);
  assert.equal(b.flag('ranged:gun-left'), false);
  assert.equal(b.n('tide'), 0);
  assert.equal(b.owns('right', 1), true);
  assert.equal(b.flag('lost'), undefined);
  b.strike('scale');
  advance(b);
  assert.equal(b.flag('plan:C6'), 'A');
  assert.equal(b.flag('result:C6:titan'), false);
});

test('C7 can regrow one lost nest but the loss of both reproductive lines ends the hunt', () => {
  const b = battle('C7');
  b.strike('second');
  b.strike('west');
  advance(b, 0.2);
  order(b, 'restore-east');
  advance(b, 10);
  assert.ok(b.owns('restored:east'));
  b.strike('yard');
  b.strike('restored:east');
  advance(b);
  assert.equal(b.flag('lost'), true);
});
