import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { armed, distance, type Cell } from '../src/game/sim/operations/war/battle.js';
import { act, capture, construct, force, march, train, type Trial, type Orders } from './deadWeightOrders.js';

function hatch(timeout: number, decide: Orders): Trial {
  return {
    timeout,
    orders(b, t) {
      decide(b, t);
      if (t % 2 === 0) {
        if (b.op.code === 'C2') construct(b);
        train(b, 'vehicle', ['siege', 'tank', 'scout']);
        train(b, 'droid', ['rocket', 'droid']);
      }
    },
  };
}

function stomachs(pipe: boolean): Trial {
  let last: Cell | undefined;
  return {
    timeout: 260,
    orders: (b, time) => {
      if (time === 1) last = undefined;
      if (time >= 110 && b.flag('breach:east') && b.disabled('west')) {
        if (time % 2 === 1) {
          train(b, 'droid', ['rocket', 'droid']);
          train(b, 'vehicle', ['tank', 'scout']);
        }
        march(b, 'D1', ['east']);
        return;
      }
      if (time % 2 === 1) {
        train(b, 'droid', ['rocket', 'droid']);
        train(b, 'vehicle', ['railgun', 'tank', 'scout']);
      }
      act(b, pipe && b.count(['west', 'east']) > 0 ? 'pipe' : 'district');
      const target = !b.flag('breach:west') ? 'B2' : !b.disabled('west') ? 'B1' : !b.flag('breach:east') ? 'D2' : 'D1';
      const units = force(b);
      const marchers =
        target !== last || time % 14 === 0
          ? units
          : units.filter((u) => u.state === 'IDLE' && distance(u, b.at(target)) > 10);
      if (marchers.length)
        b.send(
          marchers.map((u) => u.id),
          target,
          true
        );
      last = target;
      if (time % 3 !== 0) return;
      const aim = ['east', 'west']
        .map((k) => b.get(k))
        .find((v) => v && v.team && b.visible(v) && units.some((u) => distance(u, v) <= 15));
      if (aim)
        b.sim.issueAttack(
          units.filter((u) => distance(u, aim) < 17 && u.attackTargetId !== aim.id && !u.isEngineer).map((u) => u.id),
          aim.id,
          { requireSight: true }
        );
    },
  };
}

function scale(bridge: boolean) {
  return hatch(220, (b) => {
    const guns = force(b).filter((u) => !u.isEngineer);
    if (bridge) {
      if (!b.flag('bridge')) act(b, 'bridge') || act(b, 'bridge-east');
      if (!b.flag('once:bridge:clutch')) {
        march(b, 'A4', [], true, guns);
        return;
      }
    } else if (!b.flag('mouth:canal')) {
      march(b, 'E1', [], false, guns);
      return;
    } else if (b.unit('gun-right')) {
      march(b, 'D1', ['gun-right'], true, guns);
      return;
    }
    capture(b, 'scale', 'C2');
    march(b, 'C2', ['scale'], false, guns);
  });
}

export const chitin: Record<string, Trial> = {
  C1A: {
    timeout: 175,
    orders: (b, t) => {
      if (b.unit('cutter')) act(b, 'pincer');
      if (!b.get('lift')) {
        if (b.unit('eastCrew')) march(b, 'E3', ['eastCrew'], true);
        else if (b.unit('westCrew')) march(b, 'A3', ['westCrew'], true);
        return;
      }
      march(b, t < 19 ? 'C3' : 'C5', [], true);
      if (t % 7 === 0)
        b.send(
          b.units.filter((u) => !u.team && armed(u)).map((u) => u.id),
          t < 16 ? 'C3' : 'C5',
          true
        );
    },
  },
  C1B: {
    timeout: 170,
    orders(b) {
      // Strike the east crew on its seam while the cutting head takes
      // the western passage. Follow it to the cage after the jam.
      if (!b.flag('jammed')) march(b, 'E3', [], true);
      else march(b, 'C5', ['westCrew', 'eastCrew', 'cutter'], true);
    },
  },
  C2A: hatch(150, (b) => {
    capture(b, 'pump', 'E1');
    march(
      b,
      'E1',
      ['pump'],
      b.disabled('pump'),
      force(b).filter((u) => !u.isEngineer)
    );
  }),
  C2B: hatch(150, (b, t) => {
    if (t === 1) act(b, 'bait-east');
    // Let the seeded winch reach the pump. Clear its gunners first, then
    // finish any armed tow contesting the shaft before the next crew arrives.
    const defenders = b.enemy('E1', 16).filter((u) => armed(u) && b.visible(u));
    const gunner = defenders.filter((u) => u.type !== 'towrig').sort((a, b) => a.hp - b.hp)[0];
    const target = gunner ?? (b.disabled('pump') ? defenders[0] : undefined);
    if (!target) return march(b, 'E1', ['pump']);
    const crew = force(b);
    const shoot = crew.filter((u) => u.weapon && u.attackTargetId !== target.id);
    if (shoot.length)
      b.sim.issueAttack(
        shoot.map((u) => u.id),
        target.id,
        { requireSight: true }
      );
    march(
      b,
      'E1',
      [],
      false,
      crew.filter((u) => !u.weapon)
    );
  }),
  C3A: hatch(180, (b) => march(b, b.count(['salt', 'upper']) < 2 ? 'B1' : 'D1', ['salt', 'upper', 'lower'])),
  C3B: hatch(180, (b) => {
    const troops = force(b);
    const block = !b.flag('backflow');
    if (block)
      march(
        b,
        'C1',
        [],
        false,
        troops.filter((u) => u.type === 'tank')
      );
    march(
      b,
      b.count(['salt', 'upper']) < 2 ? 'B1' : 'D1',
      ['salt', 'upper', 'lower'],
      false,
      troops.filter((u) => !block || u.type !== 'tank')
    );
  }),
  C4A: hatch(175, (b) => {
    if (!b.flag('once:nest')) {
      act(b, 'reverse');
      march(b, 'A2');
    } else {
      capture(b, 'command', 'E5');
      march(
        b,
        'E5',
        ['command'],
        false,
        force(b).filter((u) => !u.isEngineer)
      );
    }
  }),
  C4B: hatch(175, (b, t) => {
    if (t < 21) return march(b, 'A2');
    const open = b.disabled('intake');
    const key = open ? 'command' : 'intake';
    const cell = open ? 'E5' : 'E2';
    capture(b, key, cell);
    march(
      b,
      cell,
      [key],
      false,
      force(b).filter((u) => !u.isEngineer)
    );
  }),
  C5A: hatch(190, (b, t) => {
    if (t === 1) act(b, 'molt');
    const army = force(b);
    if (!b.disabled('works')) {
      capture(b, 'works', 'E2');
      march(
        b,
        'E2',
        ['works'],
        false,
        army.filter((u) => !u.isEngineer)
      );
    } else if (b.unit('walker')) march(b, 'C3', ['walker']);
    else if (b.flag('claimed') && b.unit('salvage')) march(b, 'E4', ['salvage']);
    else march(b, 'E2', [], true);
  }),
  C5B: hatch(190, (b, t) => {
    const pack = force(b).filter((u) => !u.isEngineer);
    capture(b, 'works', 'E2');
    if (!b.flag('baited') && t < 20) {
      march(
        b,
        'B3',
        [],
        false,
        force(b)
          .filter((u) => u.type === 'scout')
          .slice(0, 1)
      );
      act(b, 'draw');
    } else if (b.unit('walker')) {
      // Keep the pack at the Heart until the trap fires. With the Ravager
      // refit, an early attack can kill the walker before it reaches B3.
      if (!b.flag('burned')) march(b, 'C3', [], false, pack);
      else march(b, 'B3', ['walker'], false, pack);
    } else if (b.flag('claimed') && b.unit('salvage')) march(b, 'E4', ['salvage'], false, pack);
    else march(b, 'E2', ['works'], b.disabled('works'), pack);
  }),
  C6A: scale(false),
  C6B: scale(true),
  C7B: stomachs(true),
  C7A: stomachs(false),
  C8B: hatch(180, (b) => {
    if (!b.disabled('brace-east')) march(b, 'E4', ['brace-east']);
    else march(b, 'C2', ['bore', 'cutter']);
  }),
  C8A: hatch(180, (b, t) => {
    if (t === 1) act(b, 'call-east');
    const shot = fieldReport(b.rt)?.actions.find((a) => a.id === 'salvo' && a.available);
    if (shot?.label.includes('2 in range')) {
      act(b, 'salvo');
    }
    if (t >= 40 && t < 64) march(b, 'C3');
    if (t >= 64) march(b, t < 105 ? 'D3' : 'D4', ['cutter', 'bore']);
  }),
};
