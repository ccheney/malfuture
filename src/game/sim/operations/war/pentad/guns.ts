import { armed, distance, percent, seconds, type Cell } from '../battle.js';
import { orderWarGroup } from '../../warEnemy/index.js';
import { finalBattle, seizeControl } from './transfer.js';
import { conduitAttack, vault } from './custody.js';

export const returnFire = finalBattle({
  deploy(b) {
    vault(b, 'C1', 1, ['E5', 'A4']);
    b.post('west', 'B2', 'West hinge', 1, 'turret');
    b.post('east', 'D2', 'East hinge', 1, 'turret');
    b.post('range', 'E5', 'Range controls', 1, 'radar', 'prize');
    b.post('bridge', 'D4', 'West arsenal', 1, 'factory');
    b.post('breach', 'C2', 'Arsenal gate', 1, 'wallgate');
    b.health(b.post('foundry', 'B1', 'Triad foundry', 0, 'silo', 'protect'), 4200);
    if (b.past('I8', 'venn') === false) b.scan('D2', 30);
  },
  step(b, c) {
    if (b.past('I8', 'venn') === false && b.once('hole')) {
      b.strike('breach');
      b.strike('west');
      b.say('C2', 'The magazine blast blew out the west hinge, opening a second way in.', 'hit');
    }
    if (!b.owns('foundry')) b.fail('The flagship came down on Triad.');
    const hinges = b.count(['west', 'east']);
    const controls = seizeControl(b, 'range', 'E5', 'Range controls');
    if (c.owner >= 0 && b.once('open')) {
      b.set('pass', true);
      b.say('C1', 'The flagship has our range now that the vault is open.', 'load');
    }
    // The same live circuit feeds the targeting beam, the warning and the
    // lethal shot. Taking the line or interrupting its supply buys real time.
    const line = b.building('link1');
    const countdown =
      b.flag('pass') &&
      !controls &&
      hinges < 2 &&
      line?.team === 1 &&
      !line.poweredOff &&
      line.empTimer <= 0 &&
      !b.sim.teams[line.team].lowPower;
    if (countdown) {
      const left = b.deadline('pass', 195);
      // The Core can be on a separate hostile return circuit. Keep Triad's
      // clock visible even while the main warning reports that second shot.
      if (c.warning) b.pin('B1', 'Flagship firing in ' + seconds(left), 'primary', true);
      if (left < 36) b.fx('laser', 'E5', 'B1', 20, 1 - left / 36, left < 6);
      if (left <= 0) {
        b.strike('foundry');
        b.fail('The flagship fired through the open vault and destroyed Triad.');
      }
    }
    conduitAttack(b, 'left', b.elapsed > 23, 'B2', ['droid', 'droid', 'tank', 'tank'], 'B1', 14);
    conduitAttack(b, 'right', b.elapsed > 66, 'D2', ['rocket', 'tank', 'droid', 'droid'], 'C1', 15);
    for (const [key, cell] of [
      ['west', 'B2'],
      ['east', 'D2'],
    ] as const) {
      if (
        !b.disabled(key) &&
        b.troops(cell, 20).some(armed) &&
        b.action('shear-' + key, 'Shear ' + key + ' hinge', cell, b.secure(cell, 17), 'Hinge contested')
      ) {
        b.strike(key);
        b.cue('breach');
      }
    }
    b.targets('west', 'east');
    if (!countdown || !c.warning) b.mark('foundry');
    return {
      A: {
        label: 'Return fire',
        cell: 'E5',
        condition: controls,
        reason: 'Take range controls',
        cost: 'Return fire on the flagship and its air cover.',
      },
      B: {
        label: 'Drop the arsenal',
        impact: 'A4',
        cell: 'D4',
        condition: hinges === 2,
        reason: 'Cut both hinges',
        cost: 'Drop the arsenal on the brood at A4.',
      },
      pressure: countdown
        ? 'Flagship firing in ' + seconds(b.n('clock:pass'))
        : 'Seize range controls or cut both hinge towers.',
      metric: hinges + '/2 hinges · Triad ' + percent(b.get('foundry')),
    };
  },
  counter(b, plan) {
    orderWarGroup(b.sim, 1, plan === 'A' ? 'E5' : 'C1', 'attack');
    orderWarGroup(b.sim, 2, 'B1', 'attack');
  },
  resolve(b, plan) {
    if (plan === 'A') {
      b.strike('link1');
      b.blast('E5', 26, 5200, 0);
      for (const u of b.units) if (u.team === 1 && u.flying) b.strike(u);
    } else {
      b.strike('bridge');
      b.strike('link2');
      b.blast('A4', 32, 6500, 0);
    }
  },
});

export const deadAir = finalBattle({
  deploy(b) {
    vault(b, 'C1', 1, ['E1', 'E5']);
    b.post('west', 'B3', 'West fire control', 1, 'radar', 'prize');
    b.post('east', 'D3', 'East fire control', 2, 'radar', 'prize');
    b.health(b.post('receiver', 'C1', 'Index receiver', 1, 'relay_pylon', 'prize'), 3650);
    b.post('battery', 'D1', 'Ironbloom rail gun', 1, 'artillery');
    b.post('shore', 'E4', 'Aurelia rail gun', 2, 'artillery');
    b.health(b.post('hospital', 'A1', 'Hospital slab', 0, 'silo', 'protect'), 4600);
    b.pawn('auditor', 'E5', 'Hostile Auditor', 2, 'engineer');
  },
  step(b, c) {
    if (!b.owns('hospital')) b.fail('The final shot hit the hospital.');
    const receiver = b.building('receiver');
    const original = b.past('G7') === 'A';
    const forged = b.past('G7') === 'B';
    const holder = seizeControl(b, 'receiver', 'C1', 'Index receiver');
    const west = seizeControl(b, 'west', 'B3', 'West fire control'),
      east = seizeControl(b, 'east', 'D3', 'East fire control');
    if (b.unit('auditor') && b.elapsed > 25) {
      const target = b.get('east')?.team === 0 ? b.get('east') : b.get('receiver');
      if (target && target.team !== 2 && b.every('audit', 5, 0)) {
        const unit = b.unit('auditor')!;
        if (distance(unit, target) < 14) b.sim.issueAttack(unit.id, target.id);
        else b.send(unit.id, target);
      }
    }
    for (const [key, from, deflect] of [
      ['battery', 'D1', west],
      ['shore', 'E4', east],
    ] as const) {
      const gun = b.building(key);
      if (!gun || gun.team === 0 || deflect || gun.poweredOff || gun.empTimer > 0 || b.sim.teams[gun.team].lowPower)
        continue;
      const first = !b.flag('first:' + key);
      // It was Ironbloom that heard the G7 order. A captured gun obeys
      // whoever crews it now, even on the opposite side of the quarry.
      const target: Cell = gun.team === 1 && original ? 'C1' : gun.team === 1 && first && forged ? 'B2' : 'A1';
      const left = b.deadline('volley:' + key, key === 'battery' ? 57 : 72);
      if (left < 12) {
        b.fx('strike', from, target, 17, 1 - left / 12);
        b.pin(target, 'Salvo ' + seconds(left), 'primary', true);
      }
      if (left <= 0) {
        b.set('first:' + key, true);
        b.reset('volley:' + key, key === 'battery' ? 62 : 77);
        b.blast(target, 17, 430, gun.team);
        // Ironbloom occupies the Index receiver at the start. It is the
        // intended demolition target even while the crew still owns it.
        if (target === 'C1' && receiver?.team === gun.team) b.strike(receiver, 430);
        b.cue('volley');
      }
    }
    if (!receiver && b.troops('C1', 20).length === 0) b.pin('C1', 'Receiver wreck');
    if (!west) b.targets('battery');
    if (!east) b.targets('shore');
    b.mark('hospital');
    const stable = holder && !!receiver && !receiver.poweredOff && receiver.empTimer <= 0;
    if (stable) b.radio('G9', 'C1');
    return {
      A: {
        label: 'Crush Ironbloom',
        impact: 'E1',
        cell: 'C1',
        condition: stable,
        reason: 'Seize or refit receiver',
        cost: 'Keep the receiver and take out the Ironbloom rail gun.',
      },
      B: {
        label: 'Sever the receiver',
        cell: 'C1',
        condition: west && east,
        reason: 'Take both fire controls',
        cost: 'Destroy the receiver and both fire controls.',
      },
      pressure:
        c.owner === 2
          ? 'Cut power at E5 before the Auditor can use the return line.'
          : original
            ? 'Ironbloom fire targets the Index receiver.'
            : forged
              ? 'The forgery diverted the opening salvo.'
              : 'Both batteries range the hospital.',
      metric: Number(west) + Number(east) + '/2 controls · Hospital ' + percent(b.get('hospital')),
    };
  },
  counter(b, plan) {
    orderWarGroup(b.sim, 2, plan === 'A' ? 'C1' : 'D3', 'attack');
    orderWarGroup(b.sim, 1, plan === 'A' ? 'C1' : 'B3', 'attack');
  },
  resolve(b, plan) {
    if (plan === 'A') {
      b.strike('battery');
      b.strike('link1');
      b.blast('E1', 35, 6800, 0);
    } else {
      b.strike('receiver');
      b.strike('west');
      b.strike('east');
      b.blast('C1', 17, 3400, 0);
    }
  },
});
