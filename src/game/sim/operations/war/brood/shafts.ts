import { CRYSTAL_VOLTAIC } from '../../../../crystalSim.js';
import { spawnDetachmentFormation } from '../../encounter.js';
import { armed, distance, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import { aliveBed, grow, scorch, takeOre } from './colony.js';

const crews = ['eastCrew', 'westCrew', 'cutter'];
const fallback = 'The hit on the cage sent the crews running back to the seams.';

function wheel(b: Battle, key: string, at: Cell, label: string) {
  const u = b.pawn(key, at, label, 1, 'tank');
  u.hp = Math.floor(u.maxHp * 0.57);
}

function retreat(b: Battle, key: string, seam: Cell, turn: Cell): void {
  const tank = b.unit(key);
  if (!tank || b.flag(key + ':home')) return;
  // A jammed cutter needs both crews to pull it free. Otherwise the drivers
  // abandon a compromised extraction point and cover their separate flanks.
  // Their original survey sites remain valid even if the hunters lost sight.
  if (b.flag('scatter')) {
    if (b.once('break:' + key)) {
      b.set('route:' + key, 0);
      b.sim.issueStop(tank.id);
    }
    if (b.travel(key, [seam], false, 10)) {
      b.set(key + ':home', true);
      b.sim.issueStop(tank.id);
      b.sim.setUnitStance(tank.id, 'hold');
    }
    return;
  }
  if (tank.hp >= tank.maxHp * 0.57 - 2 && b.elapsed < 28 && !b.troops(tank, 22).length) return;
  if (b.travel(key, [seam, turn, 'C5'], false, 12)) {
    b.set(key + ':home', true);
    b.sim.setUnitStance(tank.id, 'guard');
  }
}

export const drill: OperationScript = {
  deploy(b) {
    b.health(b.post('lift', 'C5', 'Cage lift', 1, 'droidbay'), 1900);
    wheel(b, 'westCrew', 'A3', 'West drill crew');
    wheel(b, 'eastCrew', 'E3', 'East drill crew');
    b.pawn('cutter', 'C3', 'Cutting head', 1, 'flamer');
    grow(b, 'A3', 10);
    grow(b, 'E3', 10);
    grow(b, 'C3', 8);
  },
  step(b) {
    const lift = b.building('lift');
    if (
      !b.flag('jammed') &&
      (!lift || lift.hp < lift.maxHp * 0.75) &&
      ['eastCrew', 'westCrew'].some((k) => b.unit(k) && !b.flag(k + ':home')) &&
      !b.flag('scatter')
    ) {
      b.set('scatter', true);
      b.say('C5', fallback, 'rail');
    }
    retreat(b, 'eastCrew', 'E3', 'D4');
    retreat(b, 'westCrew', 'A3', 'B4');
    const cutter = b.unit('cutter');
    const jammed = !!b.flag('jammed');
    if (cutter && !jammed) {
      if (b.every('teeth', 0.8)) scorch(b, cutter, 5);
      if (b.visible(cutter)) {
        b.fx('burrow', cutter, undefined, 5, 0, true);
        const hunters = b.troops(cutter, 23).filter(armed);
        const flanked = hunters.some((u) => u.x < cutter.x - 3) && hunters.some((u) => u.x > cutter.x + 3);
        if (
          !b.flag('pinned') &&
          b.action('pincer', 'Close the jaws', b.cell(cutter), flanked, 'Hunters needed on both flanks')
        ) {
          b.set('pinned', true);
          b.sim.issueAttack(
            hunters.map((u) => u.id),
            cutter.id,
            { requireSight: true }
          );
          b.say(cutter, 'Both drives exposed.', 'hit');
          cutter.empTimer = Math.max(cutter.empTimer, 4);
        }
      }
      if (b.elapsed >= 12 && b.travel('cutter', ['B3', 'A3', 'B4', 'C5'], false, 13) && b.owns('lift', 1)) {
        b.set('jammed', true);
        b.sim.issueStop(cutter.id);
        cutter.empTimer = 18;
        b.strike('lift', 820);
        b.say('C5', 'The teeth caught in the lift chain.', 'breach');
        b.save(1);
      }
    }
    const killed = b.count(crews);
    if (killed > 0) b.save(1);
    if (killed === 3 && b.disabled('lift')) {
      b.result('call', true);
      b.win(b.flag('jammed') ? 'B' : 'A');
    }
    b.targets(...crews, 'lift');
    for (const seam of ['A3', 'E3'] as const) if (aliveBed(b, seam, 10)) b.pin(seam, 'Healing seam', 'secondary');
    b.show(
      killed === 3 ? 'Tear down the lift' : 'Kill the drill crews and wreck the lift',
      `${killed}/3 crews · ${Math.floor(b.player.alloy)} Alloy`,
      b.flag('scatter') && (b.unit('westCrew') || b.unit('eastCrew'))
        ? fallback
        : !cutter
          ? 'Cutting head destroyed'
          : jammed
            ? 'Cutter jammed at the lift'
            : 'The cutting head strips living roots',
      'Wounded hunters mend on green ground'
    );
  },
};

const loads = [
  ['westTow', 'B4', 'B2'],
  ['eastTow', 'E3', 'D2'],
] as const;
function bedState(b: Battle, cell: Cell): boolean {
  return !b.flag('cooked:' + cell) && aliveBed(b, cell, 12);
}

function feedPump(b: Battle, key: string, cell: Cell, bend: Cell): void {
  const tow = b.unit(key);
  const cargo = b.n('load:' + key);
  const trap = b.flag('trap:' + key);
  const pump = b.building('pump');
  if (!tow) {
    if (cargo && b.once('spill:' + key)) {
      const spill = { x: b.n('loadX:' + key), z: b.n('loadZ:' + key) };
      grow(b, spill, 7);
      if (b.visible(spill)) {
        b.say(spill, 'The bed is growing back now that the winch is cut.', 'tow');
        spawnDetachmentFormation(b.sim, 0, ['droid', 'droid', 'rocket'], spill.x, spill.z, 0);
      }
      b.save(1);
    }
    return;
  }
  if (!pump || pump.team !== 1 || !bedState(b, cell)) return;
  if (!cargo) {
    if (!b.travel(key, [bend, cell], false, 10)) return;
    const gathered = takeOre(b, cell, 13, 72);
    if (!gathered) return;
    b.set('load:' + key, gathered);
    if (trap && b.visible(tow)) b.radio('C2');
    b.set('route:' + key, 0);
    b.set('loadX:' + key, tow.x);
    b.set('loadZ:' + key, tow.z);
    return;
  }
  b.set('loadX:' + key, tow.x);
  b.set('loadZ:' + key, tow.z);
  if (b.visible(tow)) {
    if (trap) b.radio('C2');
    b.fx('tow', tow, undefined, 5, 1, !!trap);
    b.mark(key, true, trap ? 'Seeded tow' : 'Crystal tow');
  }
  if (!b.travel(key, [bend, 'E1'], false, 11)) return;
  b.set('route:' + key, 0);
  b.set('load:' + key, 0);
  if (trap) {
    b.set('clutch', true);
    b.set('trap:' + key, false);
    b.strike(pump, 2200);
    grow(b, 'E1', 10);
    const young = b.spawn(0, 'E1', ['droid', 'droid', 'droid', 'rocket']);
    if (pump.hp > 0)
      b.sim.issueAttack(
        young.map((u) => u.id),
        pump.id,
        { requireSight: true }
      );
    b.say('E1', 'The clutch is inside the pump.', 'burrow');
    b.save(2);
  } else {
    pump.maxHp += 360;
    pump.hp += 360;
    if (b.add('loads:' + cell, 1) >= 2) {
      scorch(b, cell, 14);
      b.set('cooked:' + cell, true);
      b.say(cell, 'The pump boiled a bed dry.', 'breach');
      b.save(1);
    }
  }
}

export const bait: OperationScript = {
  deploy(b) {
    b.post('pump', 'E1', 'Well rig', 1, 'factory');
    for (const [key, bed, bend] of loads) {
      grow(b, bed, 12);
      b.pawn(key, bend, 'Root winch', 1, 'towrig');
    }
  },
  step(b) {
    const down = b.disabled('pump');
    if (!down)
      for (const [key, cell, bend] of loads) {
        if (!b.flag('clutch') && !b.flag('trap:' + key) && b.unit(key) && bedState(b, cell)) {
          // A clutch sent during the opening rides an intact root. After a
          // first extraction another clutch has to be laid by hunters on site.
          const opening = b.owns('yard') && !b.n('loads:' + cell);
          const possible = (opening || b.troops(cell, 19).some(armed)) && b.player.alloy >= 30 && !b.n('load:' + key);
          if (
            b.action(
              cell === 'B4' ? 'bait-west' : 'bait-east',
              'Seed ' + cell + ' · 30 Alloy',
              cell,
              possible,
              b.player.alloy < 30 ? 'The clutch needs 30 Alloy' : 'A hunter must reach the bed before reloading'
            )
          ) {
            b.player.alloy -= 30;
            b.set('trap:' + key, true);
            b.scan(cell, 12, 11);
            b.say(cell, 'A clutch lies under the next load.', 'burrow');
          }
        }
        feedPump(b, key, cell, bend);
      }
    const live = loads.filter(([, cell]) => bedState(b, cell)).length;
    if (!live) {
      b.fail('Both crystal beds boiled dry before the feeding shaft could take root.');
      return;
    }
    if (live === 1 && !down) {
      const empty = loads.find(([, cell]) => !bedState(b, cell))![1];
      if (
        b.action(
          'reseed',
          'Reseed ' + empty + ' · 55 Alloy',
          empty,
          b.player.alloy >= 55 && b.secure(empty, 20),
          'Hold the bare bed'
        )
      ) {
        b.player.alloy -= 55;
        grow(b, empty, 12);
        b.set('cooked:' + empty, false);
        b.set('loads:' + empty, 0);
      }
    }
    if (down) {
      b.set('halt:1', true);
      b.save(2);
      b.pin('E1', 'Feeding shaft', 'primary', true);
      const growth = b.hold('shaft', b.secure('E1', 16), 4, 1);
      b.fx('burrow', 'E1', undefined, 10, growth / 4);
      if (growth >= 4) {
        grow(b, 'E1', 12);
        b.win(b.flag('clutch') ? 'B' : 'A');
      }
      b.show('Clear the bore and grow a feeding shaft', seconds(4 - growth), 'Winch crews can still interrupt growth');
    } else {
      b.mark('pump');
      for (const [, cell] of loads)
        b.pin(cell, bedState(b, cell) ? 'Live bed' : 'Cooked bed', 'secondary', b.n('loads:' + cell) === 1);
      b.show(
        'Break the well rig',
        live + '/2 beds alive',
        'A second load boils its bed dry',
        'A seeded tow hatches inside the pump'
      );
    }
  },
};

const reservoirs = ['salt', 'upper', 'lower'];
const collectors = ['first', 'second'];

function siphon(b: Battle, key: string): void {
  const u = b.unit(key);
  const cargo = b.n('last:' + key);
  if (!u) {
    if (cargo > 0 && b.once('lost:' + key)) {
      b.set('charge', Math.max(0, b.n('charge') - 12));
      b.say('C1', 'Losing a full load reduced the fleet’s charge.', 'hit');
    }
    return;
  }
  const works = b.building('refinery');
  if (works && works.team === 1 && cargo > u.cargo && distance(works, u) < 18) {
    b.add('charge', Math.min(8, (cargo - u.cargo) * 0.04));
  }
  b.set('last:' + key, u.cargo);
  if (b.visible(u) && u.cargo > 0) b.mark(key, true, 'Loaded collector');
}

export const brake: OperationScript = {
  deploy(b) {
    b.post('refinery', 'C1', 'Brake refinery', 1, 'refinery', 'support');
    for (const [index, key] of reservoirs.entries()) {
      const cell = index === 2 ? 'D1' : 'B1';
      b.health(b.post(key, cell, 'Brake reservoir', 1, 'silo'), 1250);
    }
    b.spawn(0, 'B5', ['scout', 'scout', 'scout']);
    // A refinery supplies a collector. Two more pull from the basin.
    b.pawn('first', 'B3', 'West collector', 1, 'harvester', 'support', false);
    b.pawn('second', 'D3', 'East collector', 1, 'harvester', 'support', false);
  },
  step(b) {
    const down = b.count(reservoirs);
    if (down === 3) {
      b.win(b.flag('backflow') ? 'B' : 'A');
      return;
    }
    for (const key of collectors) siphon(b, key);
    if (down) b.save(down);
    if (!b.disabled('refinery'))
      b.add('charge', b.dt * (0.2 + (3 - down) * 0.084) * (b.hard ? 1.12 : b.gentle ? 0.77 : 1));
    else b.set('halt:1', true);
    const blocked = b.troops('C1', 23).filter((u) => u.type === 'tank').length >= 2;
    const waiting = collectors.some((key) => {
      const u = b.unit(key);
      return !!u && u.cargo > 0 && distance(u, b.at('C1')) < 33;
    });
    for (const key of reservoirs) {
      const tank = b.building(key);
      if (!tank || !tank.team) continue;
      if (tank.hp < tank.maxHp && b.once('leak:' + key)) {
        grow(b, tank, 9, CRYSTAL_VOLTAIC);
        if (b.visible(tank)) b.say(tank, 'Voltaic spill under the brake tank.', 'load');
      }
      if (tank.hp < tank.maxHp && b.visible(tank)) {
        b.fx('warning', tank, undefined, 10, 1, true);
        b.radio('C3');
      }
    }
    if (blocked && waiting && !b.flag('backflow')) {
      const weak = reservoirs.find((key) => {
        const tank = b.building(key);
        return tank && tank.team !== 0 && tank.hp < tank.maxHp;
      });
      if (weak) {
        b.set('backflow', true);
        b.strike(weak);
        b.strike('refinery', 1800);
        b.say('C1', 'Back pressure tore through the leaking bank.', 'breach');
        b.set('charge', Math.max(0, b.n('charge') - 20));
      }
    }
    if (b.n('charge') >= 100) b.fail('The fleet charged its brakes and burned every nest in the basin.');
    b.targets(...reservoirs);
    b.pin('C1', 'Brake refinery', 'secondary');
    b.show(
      'Rupture the brake reservoirs',
      down + '/3 dry · ' + Math.floor(b.n('charge')) + '% charge',
      b.disabled('refinery') ? 'Fleet feed cut' : 'Returning collectors charge the sterilizers',
      'Pin a loaded collector at the leaking bank with Crushers'
    );
  },
};
