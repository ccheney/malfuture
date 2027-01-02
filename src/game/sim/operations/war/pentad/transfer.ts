import { launch, inFlight } from '../ordnance.js';
import { armed, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import type { Plan } from '../../../../campaign/deadWeight/book.js';
import { custody, type Custody } from './custody.js';

export interface Objective {
  label: string;
  impact?: Cell;
  cell: Cell;
  condition: boolean;
  reason: string;
  cost: string;
}
export interface Choices {
  A: Objective;
  B: Objective;
  pressure: string;
  metric: string;
  launch?: boolean;
}
interface Finale {
  deploy: (b: Battle) => void;
  step: (b: Battle, c: Custody) => Choices;
  resolve: (b: Battle, plan: Plan) => void;
  counter?: (b: Battle, plan: Plan) => void;
}

export function seizeControl(b: Battle, key: string, cell: Cell, name: string, seconds = 6, engineer = false) {
  const station = b.get(key);
  if (station?.team === 0) return true;
  const place = station ?? cell;
  const crew = b.troops(place, 18).filter((u) => !u.flying);
  const staffed = crew.some((u) => u.type === 'engineer') || (!engineer && crew.some(armed));
  const progress = b.hold('crew:' + key, staffed && b.secure(place, 18), seconds, 1);
  if (progress > 0) b.fx('load', place, undefined, 14, progress / seconds);
  if (progress >= seconds) {
    if (station) b.seize(key);
    else b.post(key, cell, name, 0, 'wallgate', 'support');
    b.say(cell, name + ' taken.', 'load');
    return true;
  }
  if (station) b.mark(key);
  else b.pin(cell, name + (engineer ? ' · engineer' : ' · wreck'));
  return false;
}

function blocked(c: Custody) {
  if (c.owner !== 0) return 'Core not held';
  if (!c.installed) return 'Power connection required';
  if (!c.powered) return 'Socket offline';
  if (!c.clear) return 'Socket contested';
  return '';
}

export function finalBattle(script: Finale): OperationScript {
  return {
    deploy: script.deploy,
    step(b) {
      const released = b.flag('released');
      if (released === 'A' || released === 'B') {
        if (inFlight(b, 'final')) return b.show(String(b.flag('order')), 'Salvo');
        script.resolve(b, released);
        b.result('order', String(b.flag('order')));
        b.cue('hit');
        b.win(released);
        return;
      }
      const c = custody(b);
      if (b.ended) return;
      const state = script.step(b, c);
      if (b.ended) return;
      const reason = blocked(c),
        warning = c.warning || state.pressure;
      const selected = b.flag('choice');
      if (selected !== 'A' && selected !== 'B') {
        for (const plan of ['A', 'B'] as const) {
          const option = state[plan];
          if (!reason && option.condition) b.save(2);
          if (
            b.action(
              'arm-' + plan.toLowerCase(),
              option.label,
              option.cell,
              !reason && option.condition,
              option.condition ? reason : option.reason
            )
          ) {
            b.set('choice', plan);
            b.say(option.cell, option.cost, 'load');
          }
        }
        b.show(
          c.owner === 0 ? 'Control the Singularity Core' : 'Seize the Singularity Core',
          c.message + ' · ' + state.metric,
          warning,
          'Both final orders require confirmation.'
        );
        return;
      }
      const plan = selected,
        option = state[plan];
      const error = reason || (!option.condition ? option.reason : '');
      const locked = b.flag('transfer') === true;
      if (b.action('cancel', 'Cancel order', option.cell)) {
        b.set('choice', '');
        b.set('transfer', false);
        b.set('mass', 0);
        b.say(option.cell, 'Interrupting the transfer released the controls.', 'static');
        return;
      }
      if (!locked) {
        if (
          b.action('confirm', 'Confirm · ' + option.label, option.cell, !error, error, option.impact ?? option.cell)
        ) {
          b.set('transfer', true);
          b.cue('load');
          if (b.once('counter')) script.counter?.(b, plan);
        }
        b.show(option.label, c.message, option.cost, warning);
        return;
      }
      const unopposed =
        !b.units.some((u) => u.team > 0 && armed(u)) &&
        !b.buildings.some((x) => x.team > 0 && x.hp > 0 && ['factory', 'droidbay', 'helipad'].includes(x.type));
      const total = unopposed ? 3 : b.gentle ? 14 : b.hard ? 24 : 18;
      const mass = error ? b.n('mass') : Math.min(1, b.add('mass', b.dt / total));
      b.fx('load', c.core, option.cell, 14, mass, mass >= 1);
      b.fx('warning', option.cell, undefined, 22, mass, mass >= 1);
      if (mass >= 1 && !error && state.launch !== false) {
        // Once committed, the order cannot be cancelled or interrupted.
        // Show the actual strike area, which can differ from the controls.
        b.actions.length = 0;
        b.set('released', plan);
        b.set('order', option.label);
        launch(b, 'final', c.core, option.impact ?? option.cell, 2.8);
        b.show(option.label, 'Salvo');
        return;
      }
      b.show(
        option.label,
        Math.floor(mass * 100) +
          '% load · ' +
          (error ? 'Paused' : mass === 1 ? 'Awaiting landing' : seconds((1 - mass) * total)),
        // A rival can start a lethal return strike while our own load is
        // paused. Keep its deadline and the junction to cut on the board.
        c.warning || error || state.pressure,
        option.cost
      );
    },
  };
}
