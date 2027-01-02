import { act, capture, construct, force, march, train, type Trial, type Orders } from './deadWeightOrders.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { type Cell } from '../src/game/sim/operations/war/battle.js';

function foundry(orders: Orders, timeout = 205): Trial {
  return {
    timeout,
    orders(b, t) {
      orders(b, t);
      if (t % 2) return;
      train(b, 'vehicle', ['railgun', 'tank', 'scout']);
      train(b, 'droid', ['rocket', 'droid']);
    },
  };
}

const punch = (drop: boolean): Trial => ({
  timeout: 150,
  orders(b) {
    if (drop) act(b, 'drop-hopper');
    const target = b.unit('lead') ? 'lead' : 'rear';
    march(b, drop && b.get('hopper') ? 'C3' : target === 'lead' ? 'D2' : 'D4', [target]);
  },
});

const casting = (both: boolean): Trial => ({
  timeout: 320,
  orders(b, t) {
    if (t % 2 === 1) {
      const plan = ['power', 'refinery', 'droidbay'];
      if (both || !b.get('west')) plan.push('power');
      construct(b, plan);
      const turbines = b.buildings.filter((s) => s.type === 'power' && s.team === 0 && s.hp > 0);
      if (turbines.length >= (both ? 2 : 1) && b.player.credits >= 180) train(b, 'droid', ['rocket', 'droid']);
    }
    if (act(b, 'melt-bed')) return;
    const road: Record<string, Cell> = { gun2: 'D2', garage: 'C1', gun1: 'B2' };
    const key = Object.keys(road).find((k) => !b.disabled(k));
    if (!key) return;
    const power = b.buildings.find((s) => s.type === 'power' && s.team === 0 && s.hp > 0);
    if (t >= 170) march(b, road[key], [key]);
    else if (!both && t >= 43 && power && b.unit('west-rig')) march(b, power, [], true);
    else march(b, 'D3', [], true);
  },
});

const shears = (blow: boolean): Trial => ({
  timeout: 150,
  orders(b, t) {
    if (blow) act(b, 'cart');
    if (t % 2 === 0) {
      train(b, 'vehicle', ['tank', 'scout']);
      train(b, 'droid', ['engineer', 'rocket', 'droid']);
    }
    const lane = blow && b.get('span') ? 'B3' : t < 20 ? 'A3' : 'B5';
    const bodies = force(b);
    march(
      b,
      lane,
      lane === 'B5' ? ['shears'] : [],
      false,
      bodies.filter((u) => !u.isEngineer)
    );
    if (lane !== 'B5')
      march(
        b,
        lane,
        [],
        false,
        bodies.filter((u) => u.isEngineer)
      );
    else capture(b, 'shears', 'B5');
  },
});

const intercept = (stop: boolean) =>
  foundry((b) => {
    act(b, 'force-lock');
    if (stop) act(b, 'lock-spur');
    else act(b, 'drop-viaduct');
    const board = fieldReport(b.rt)?.pins.find((p) => p.label === 'Copy wreck' || p.label === 'Board car');
    if (board)
      march(b, board.x !== undefined && board.z !== undefined ? { x: board.x, z: board.z } : board.cell, [], true);
    else if (stop) march(b, 'E5', ['cannon']);
    else march(b, 'B3', ['car']);
  });

const bridges = (spare: boolean) =>
  foundry((b) => {
    if (!spare) act(b, 'drop-deck');
    act(b, 'rebuild');
    act(b, 'bombard');
    const army = force(b).filter((u) => !spare || !u.isEngineer);
    if (spare) march(b, 'C4', [], true, army.slice(0, 1));
    const assault = army.slice(spare ? 1 : 0);
    if (b.owns('mill')) march(b, 'E5', ['landing'], false, assault);
    else if (!b.get('mill')) march(b, 'C3', [], true, assault);
    else if (!spare && b.get('weight')) march(b, 'B4');
    else if (spare && !b.disabled('station')) {
      capture(b, 'station', 'D1');
      march(b, 'D1', ['station'], false, assault);
    } else march(b, 'D3', [], true, assault);
  });

const weight = (turn: boolean) =>
  foundry((b) => {
    act(b, 'shell-left');
    if (!turn) act(b, 'shell-right');
    const team = force(b).filter((u) => u.type !== 'siege');
    if (turn && !b.disabled('right')) {
      capture(b, 'right', 'D3');
      march(
        b,
        'D2',
        ['titan'],
        false,
        team.filter((u) => !u.isEngineer)
      );
    } else march(b, 'C3', ['titan'], true, team);
  });

const barge = (flank: boolean): Trial =>
  flank
    ? {
        timeout: 160,
        orders(b, t) {
          if (t % 2 === 0) {
            train(b, 'vehicle', ['tank', 'scout']);
            train(b, 'droid', ['engineer', 'rocket', 'droid']);
          }
          capture(b, 'port', 'E3');
          const units = force(b).filter((u) => !u.isEngineer);
          // Leave a clear approach for the engineers. A veteran wing can
          // shoot the barge down on its first pass over the heliport.
          if (!b.flag('flanked') && t < 40) march(b, 'E5', [], false, units);
          else {
            const returning = fieldReport(b.rt)?.pins.some((pin) => pin.cell === 'D1' && pin.urgent);
            march(
              b,
              'D4',
              ['barge'],
              true,
              units.filter((u) => !u.flying)
            );
            march(
              b,
              returning ? 'D1' : 'D4',
              ['barge'],
              false,
              units.filter((u) => u.flying)
            );
          }
        },
      }
    : foundry((b) => {
        const all = force(b);
        const interceptors = all.filter((u) => u.flying);
        const ground = all.filter((u) => !u.flying && !u.isEngineer);
        march(b, 'D4', ['barge'], false, interceptors);
        march(
          b,
          'B4',
          [],
          true,
          ground.filter((u) => u.id % 3 === 0)
        );
        march(
          b,
          'D4',
          ['barge'],
          true,
          ground.filter((u) => u.id % 3 !== 0)
        );
      });

const breach = (spare: boolean) =>
  foundry((b) => {
    act(b, spare ? 'free-venn' : 'magazine');
    if (!spare && !b.flag('resolution')) return march(b, 'C2', [], true);
    const guns = ['gun0', 'gun1', 'wall', 'gun2'];
    const targets = spare && !b.flag('resolution') ? ['eye0', 'gun0', 'eye1', 'gun1'] : guns;
    const key = targets.find((k) => !b.disabled(k));
    if (key) {
      const cell = b.sites.find((s) => s.key === key)!.cell;
      if (!spare) capture(b, key, cell);
      // Walk the warden up with the armor and shield the crossing to
      // the last battery once the magazine opens the wall.
      const warden = b.sim.legends.unit(b.sim.legends.get(0)?.id ?? 0);
      if (!spare && warden) {
        march(b, cell, [], false, [warden]);
        if (key === 'gun2' && b.cell(warden) === 'D3') {
          const { x, z } = b.at(cell);
          b.sim.executeNetCommand(0, 'legend', { action: 1, x, z });
        }
      }
      march(
        b,
        cell,
        [key],
        false,
        force(b).filter((u) => spare || !u.isEngineer)
      );
    } else if (!b.flag('resolution')) march(b, 'C2', [], true);
  }, 300);

export const ironbloom: Record<string, Trial> = {
  I1A: punch(true),
  I1B: punch(false),
  I2A: casting(false),
  I2B: casting(true),
  I3A: shears(true),
  I3B: shears(false),
  I4A: intercept(true),
  I4B: intercept(false),
  I5A: bridges(true),
  I5B: bridges(false),
  I6A: weight(false),
  I6B: weight(true),
  I7A: barge(false),
  I7B: barge(true),
  I8A: breach(true),
  I8B: breach(false),
};
