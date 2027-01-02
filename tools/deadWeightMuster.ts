import { type Trial, construct, act, train, force } from './deadWeightOrders.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { UNITS } from '../src/game/config.js';
import type { Battle } from '../src/game/sim/operations/war/battle.js';
import { constructionGrant } from '../src/game/sim/operations/war/mobilization.js';

export function allowance(b: Battle) {
  return constructionGrant(b.op)?.seconds ?? 0;
}

function shieldPad(b: Battle) {
  const port = b.building('port');
  if (!port || b.buildings.some((w) => w.team === 0 && w.hp > 0 && w.type === 'aegis_dome')) return false;
  const c = b.sim.map.worldToTile(port.x, port.z);
  // A two-tile dome must cover the actual launch site, wherever the player built it.
  for (let dx = -6; dx <= 6; dx++) {
    for (let dz = -6; dz <= 6; dz++) {
      const tx = c.tx + dx,
        tz = c.tz + dz;
      if (Math.hypot(dx + 1, dz + 1) > 6.7) continue;
      if (b.sim.canPlaceBuilding(0, 'aegis_dome', tx, tz) && b.sim.placeBuilding(0, 'aegis_dome', tx, tz)) return true;
    }
  }
  return false;
}

function departureTime({ op }: Battle) {
  switch (op.code) {
    case 'R5':
      return 32;
    case 'A7':
      return 55;
    case 'R7':
      return 145;
    default:
      return op.index === 9 ? 120 : op.index < 5 ? 65 : 100;
  }
}

// Both the browser and CLI use normal placement, queues and field orders.
// Time-sensitive maneuvers start when the enemy offensive clock is released.
export function playSecond(b: Battle, trial: Trial, second: number) {
  if (!b.flag('staging')) {
    trial.orders(b, Math.max(1, second - Math.floor(b.n('attackStart') + 0.000001)));
    return;
  }
  const { code, index } = b.op;
  const goal = fieldReport(b.rt)?.goal;
  const line = ['droidbay', 'factory'];
  if (code === 'A6') line.push('radar', 'launchpad', 'power', 'tech', 'power');
  else if (index >= 5 && code !== 'R5') line.push('radar', 'power');
  if (b.player.lowPower) line.unshift('power');
  const works = b.buildings.filter((a) => a.team === 0 && a.hp > 0);
  const has = (type: string) => works.some((a) => a.type === type && a.buildProgress >= 1);
  if (goal && 'building' in goal && !works.some((v) => v.type === goal.building)) construct(b, [goal.building]);
  else construct(b, line);
  if (code === 'A6') {
    if (act(b, 'assemble-ship') || act(b, 'load-shields')) return;
    if (has('tech') && shieldPad(b)) return;
    if (has('aegis_dome') || second > 145) act(b, 'orbital-launch');
  }

  // Reserve production capacity for the specialist before adding escorts.
  const need = goal && 'unit' in goal ? goal.unit : '';
  const queue = need && UNITS[need].category;
  if (need) train(b, queue === 'droid' ? 'droid' : 'vehicle', [need]);
  if (code === 'R7' && !goal && has('factory')) train(b, 'vehicle', ['tank']);
  const troops = force(b);
  const limit = code === 'A7' ? 11 : index === 9 ? 30 : index < 5 ? 14 : 23;
  // Leave funds for the Spire and the auction bid.
  const reserve = code === 'A7' ? 6100 : code === 'G3' ? 1500 : 0;
  if (troops.length < limit && code !== 'R5' && b.player.credits > reserve) {
    const support =
      ['C9', 'G7', 'G5', 'I9', 'R9'].includes(code) && has('radar') && troops.filter((u) => u.isEngineer).length < 3;
    if (has('droidbay') && queue !== 'droid')
      train(b, 'droid', support ? ['engineer'] : troops.length % 3 === 0 ? ['droid'] : ['rocket', 'droid']);
    const alloy = index > 5 && !has('tech') && code !== 'G6' && code !== 'G7' ? 1900 : 210;
    const saveBay = ['C9', 'R9', 'I8', 'I9', 'R7', 'R6'].includes(code) && goal && second < 80;
    if (has('factory') && queue !== 'vehicle' && b.player.alloy > alloy && !saveBay) train(b, 'vehicle', ['tank']);
  }
  if (!goal && second >= departureTime(b)) act(b, 'move-out');
}
