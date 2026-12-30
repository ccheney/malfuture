/**
 * bun tools/deadWeightOpenings.ts [I G4 ...] [--matrix] [--clear] [--idle|--attack]
 *
 * The positive pilots demonstrate successful tactics. These negative pilots
 * use opening intel only. Flag a chapter if waiting or one attack-move to
 * an advertised target settles the entire battle.
 */
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { isCampaignConvoyUnit } from '../src/game/campaign/deadWeight/convoy.js';
import { fieldReport, type FieldPin } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { warSeed } from '../src/game/campaign/deadWeight/scenario.js';
import { isArmyUnit } from '../src/game/tacticalGauntletSystem.js';
import type { CampaignDifficultyId } from '../src/game/campaign/types.js';
import { fieldTextAudit } from './deadWeightAudit.js';
import { advance, battle } from './deadWeightTrial.js';

const args = process.argv.slice(2);
const filters = args.filter((s) => !s.startsWith('--')).map((s) => s.toUpperCase());
const idle = !args.includes('--attack'),
  rush = !args.includes('--idle');
if (
  (!idle && !rush) ||
  args.some((s) => s.startsWith('--') && !['--attack', '--idle', '--matrix', '--clear'].includes(s)) ||
  filters.some((s) => !OPERATIONS.some((o) => o.code.startsWith(s)))
)
  throw Error('Invalid opening rehearsal option');
const levels: CampaignDifficultyId[] = args.includes('--matrix') ? ['standard', 'gentle', 'hard'] : ['standard'];
let waits = 0,
  attacks = 0,
  unexpected = 0;
const audit = fieldTextAudit();
for (const level of levels) {
  for (const op of OPERATIONS) {
    if (filters.length && !filters.some((f) => op.code.startsWith(f))) continue;
    function start() {
      const b = battle(op.code, level, false, warSeed(op.id), undefined, !args.includes('--clear'));
      advance(b, 1);
      return b;
    }
    const opening = start();
    function test(pin?: FieldPin) {
      const b = pin ? start() : opening;
      if (pin) {
        const army = b.units.filter(
          (u) =>
            u.team === 0 &&
            !u.dead &&
            u.hp > 0 &&
            !isCampaignConvoyUnit(b.sim, u.id) &&
            (op.mode === 'Detachment' || isArmyUnit(u, b.sim.gameMode))
        );
        const position = pin.x !== undefined && pin.z !== undefined ? { x: pin.x, z: pin.z } : pin.cell;
        b.send(
          army.map((u) => u.id),
          position,
          true
        );
        attacks++;
      } else waits++;
      for (let time = 1; time <= (pin ? 127 : 240); time++) {
        audit.observe(b, time);
        if (b.ended || b.sim.gameOver) break;
        advance(b, 1);
      }
      const outcome = b.flag('win') ? 'WIN' : b.flag('lost') ? 'defeat' : 'ongoing';
      if (outcome === 'WIN') unexpected++;
      console.log(op.code, level, pin ? pin.cell + ' ' + pin.label : 'idle', outcome, Math.ceil(b.now) + 's');
    }
    const seen = new Set<string>();
    if (rush)
      for (const pin of fieldReport(opening.rt)?.pins ?? []) {
        const key = pin.x === undefined ? pin.cell : pin.x + ',' + pin.z;
        if (seen.has(key)) continue;
        seen.add(key);
        test(pin);
      }
    if (idle) test();
  }
}
console.log(waits + ' idle, ' + attacks + ' single orders, ' + unexpected + ' unexpected victories');
const complete = audit.complete();
process.exit(unexpected === 0 && complete ? 0 : 1);
