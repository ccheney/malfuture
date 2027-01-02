import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { FieldReport } from '../../../campaign/deadWeight/fieldOrders.js';
import { type Battle, type OperationScript, seconds, live } from './battle.js';

// An early departure is earned by fielding the capability this battle uses.
// The clock is a grace period, not a failure condition. A different build
// order, a lost facility or a packed yard cannot strand the player here.
interface Assignment {
  works: readonly string[];
  unit?: string;
  count: number;
}
const line = ['factory'];
const crew = ['droidbay', 'radar'];
const motor = [...crew, 'factory'];
const flight = [...motor, 'helipad'];
const heavy = [...motor, 'tech'];
const train = (works: readonly string[], unit: string, count = 1): Assignment => ({ works, unit, count });
export const assignments: Readonly<Record<string, Assignment>> = {
  I3: train(line, 'tank'),
  I5: train(crew, 'engineer'),
  I6: train(heavy, 'siege'),
  I7: train(flight, 'interceptor', 2),
  I8: train(heavy, 'railgun'),
  I9: train(heavy, 'siege', 2),
  G3: train(line, 'scout', 2),
  G5: train(crew, 'engineer'),
  G6: train(motor, 'skimmer', 2),
  G7: train(motor, 'empwalker'),
  G9: train(flight, 'gunship', 2),
  C3: train(['droidbay'], 'droid', 3),
  C5: train(heavy, 'purge', 2),
  C6: train(heavy, 'siege'),
  C7: train(heavy, 'siege', 2),
  C8: train(heavy, 'siege', 2),
  C9: train(heavy, 'railgun', 2),
  A3: train(line, 'tank'),
  A5: train(motor, 'skimmer', 2),
  A6: { works: [...crew, 'launchpad'], count: 0 },
  A7: train(heavy, 'engineer'),
  A9: train(flight, 'gunship', 2),
  R3: train(line, 'towrig'),
  R4: train(line, 'tank'),
  R5: train(['droidbay'], 'rocket', 2),
  R6: train(heavy, 'siege'),
  R7: train(flight, 'gunship', 2),
  R9: train(heavy, 'railgun', 2),
};

export function constructionGrant(op: WarOperation) {
  const plan = assignments[op.code];
  if (!plan) return;
  if (op.code === 'A6') return { credits: 20200, alloy: 4700, seconds: 210 };
  if (op.code === 'A7') return { credits: 17400, alloy: 4200, seconds: 160 };
  if (op.code === 'R5') return { credits: 4700, alloy: 700, seconds: 90 };
  if (op.index <= 4) return { credits: 6900, alloy: 1050, seconds: 105 };
  if (plan.works.length <= 3) return { credits: 11500, alloy: 2350, seconds: 125 };
  return { credits: op.index >= 8 ? 18750 : 15400, alloy: op.index >= 8 ? 4400 : 3550, seconds: 160 };
}

export function prepareField(b: Battle) {
  const grant = constructionGrant(b.op);
  if (!grant) return;
  b.set('staging', true);
  b.reset('muster', grant.seconds);
  // Count newly trained troops, including replacements for this mission's
  // missing specialists. Returning veterans keep their place in the opening.
  b.set('musterFirst', Math.max(0, ...b.units.map((u) => u.id)));
}

export function musterGoal(b: Battle): FieldReport['goal'] {
  const plan = assignments[b.op.code];
  if (!plan) return;
  const faction = b.op.commandId;
  const building = b.player.lowPower
    ? 'power'
    : plan.works.find(
        (type) =>
          !b.buildings.some(
            (a) => a.team === 0 && a.hp > 0 && a.type === type && a.buildProgress >= 1 && !a.poweredOff && !a.packing
          )
      );
  if (building) return { faction, building };
  if (plan.unit) {
    const trained = b.units.filter(
      (u) => u.id > b.n('musterFirst') && u.team === 0 && live(u) && u.type === plan.unit
    ).length;
    if (trained < plan.count) return { faction, unit: plan.unit, trained, total: plan.count };
  }
}

export function mobilizing(b: Battle, mission: OperationScript) {
  if (!b.flag('staging')) return false;
  const left = b.clock('muster', 0);
  const goal = musterGoal(b);
  if (left > 0 && b.owns('yard') && !b.sim.orbitalSats[0]?.launchingRockets.length) {
    if (b.op.code === 'A6' && !goal) {
      mission.step(b);
      return true;
    }
    if (goal || !b.action('move-out', 'Move out', undefined)) {
      b.mark('yard');
      b.show('Prepare your force', 'Enemy offensive in ' + seconds(left), '', '', goal);
      return true;
    }
    b.actions.length = 0;
  }
  b.set('staging', false);
  b.set('attackStart', b.now);
  // The opening ambush has its own short reconnaissance pulse.
  if (b.op.code === 'C9') b.scan('C2', 10, 11);
  return false;
}
