import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { missionImpactPoint } from '../src/engine/render/missionImpactPoint.js';
import type { Simulation } from '../src/game/simulation.js';
import { advance, battle, force } from './deadWeightArmiesSupport.js';

function deploy(code: string, ...sites: string[]) {
  const b = battle(code);
  advance(b, 0.25);
  for (const key of sites) b.scan(b.get(key)!);
  advance(b, 0.25);
  return b;
}

function blast(sim: Simulation, target: { x: number; z: number }) {
  const fx = sim.effects.find((e) => e.destruction && e.x === target.x && e.z === target.z);
  assert.ok(fx);
  return { x: fx.x, y: fx.y, z: fx.z };
}

test('the last crawler takes precedence over later collateral and the camera reads the exact blast without mutating the result', () => {
  const b = deploy('I1', 'lead', 'rear', 'hopper');
  const rear = b.unit('rear')!;
  b.strike('lead');
  b.strike(rear);
  b.strike('hopper');
  assert.equal(missionImpactPoint(b.sim), null);
  advance(b);
  const { sim } = b;
  assert.ok(b.flag('win') && !sim.unitById.has(rear.id));
  const state = () => JSON.stringify([sim.serializeState(), sim._recentLosses, sim.effects, sim.structuralBreakups]);
  const before = state();
  assert.deepEqual(missionImpactPoint(sim), blast(sim, rear));
  assert.ok(state() === before);
  assert.equal(missionImpactPoint({ gameOver: true } as Simulation), null);
});

test('a simultaneous bunker defeat follows the bunker even if both crawlers and another friendly structure also die', () => {
  const b = deploy('I1', 'bunker', 'lead', 'rear', 'press');
  const bunker = b.get('bunker')!;
  for (const key of ['bunker', 'lead', 'rear', 'press']) b.strike(key);
  advance(b);
  assert.ok(b.flag('lost'));
  assert.deepEqual(missionImpactPoint(b.sim), blast(b.sim, bunker));
});

test('a rout can follow the last player gun without a named structure', () => {
  const b = deploy('G1');
  for (const u of force(b)) b.strike(u);
  advance(b);
  assert.ok(b.flag('lost'));
  assert.ok(missionImpactPoint(b.sim));
});

test('a capture victory does not send the camera to an optional kill', () => {
  const b = deploy('I2', 'east-rig');
  for (const key of ['garage', 'gun1', 'gun2']) b.seize(key);
  b.strike('east-rig');
  advance(b);
  assert.ok(b.flag('win'));
  assert.equal(missionImpactPoint(b.sim), null);
});

test('the sterilizer follows its own blast, ignoring ordinary combat on the very same tick', () => {
  for (const target of ['empty', 'tank', 'hidden']) {
    const b = deploy('A3', 'westTank');
    const tank = target === 'empty' ? null : b.spawn(1, 'C3', ['tank'])[0];
    if (tank) tank.concealed = target === 'hidden';
    b.building('westTank')!.hp = 0;
    b.set('burn', true);
    b.set('clock:firing', 0);
    advance(b);
    assert.ok(b.flag('win'));
    assert.deepEqual(missionImpactPoint(b.sim), target === 'tank' ? blast(b.sim, tank!) : null);
  }
});

test('the Chitin mortar can kill the last engine a tick before the operation checks it', () => {
  const b = deploy('C8', 'bore', 'cutter');
  const motor = b.unit('cutter')!;
  b.strike('bore');
  b.set('markX', motor.x);
  b.set('markZ', motor.z);
  b.set('shells', 4);
  b.set('salvo', true);
  b.set('clock:impact', 0);
  advance(b);
  assert.ok(!b.ended && !b.unit('cutter'));
  advance(b);
  assert.ok(b.flag('win'));
  assert.deepEqual(missionImpactPoint(b.sim), blast(b.sim, motor));
});

test('a finale can sacrifice the player flagship while other targets explode on the far shore', () => {
  const b = deploy('A9', 'flagship', 'link2');
  const { sim } = b;
  const ship = b.unit('flagship')!;
  const core = sim.relics.relics[0];
  const carrier = b.units.find((u) => u.team === 0 && u.type === 'droid' && !sim.legends.special(u.id))!;
  const yard = b.building('yard')!;
  carrier.x = core.x;
  carrier.z = core.z;
  assert.ok(sim.relics.tryPickup(carrier, core.id));
  carrier.x = yard.x;
  carrier.z = yard.z;
  assert.ok(sim.relics.trySocket(carrier, yard));
  b.set('landed:flight1', true);
  b.set('detached', true);
  b.set('choice', 'B');
  b.set('transfer', true);
  b.set('mass', 1);
  advance(b);
  assert.equal(b.flag('released'), 'B');
  advance(b, 2.6);
  assert.ok(!b.ended && b.unit('flagship'));
  assert.equal(missionImpactPoint(sim), null);
  advance(b, 0.3);
  assert.ok(b.flag('win') && sim._recentLosses.length > 1);
  assert.deepEqual(missionImpactPoint(sim), blast(sim, ship));
});

test('fog and concealment suppress a dying barge even with a visible explosion record', () => {
  for (const concealed of [false, true]) {
    const b = deploy('I7', 'barge');
    const ship = b.unit('barge')!;
    ship.stealthed = concealed;
    ship.exposedTimer = ship.firingRevealTimer = 0;
    b.strike(ship);
    advance(b);
    assert.ok(b.flag('win'));
    if (concealed) assert.equal(missionImpactPoint(b.sim), null);
    else assert.deepEqual(missionImpactPoint(b.sim), blast(b.sim, ship));
    const hidden = Object.create(b.sim, { fog: { value: { isWorldVisible: () => false } } });
    assert.equal(missionImpactPoint(hidden), null);
  }
});
