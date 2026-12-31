/**
 * bun tools/deadWeightCampaign.ts [C1 G9A ...] [--both|--alt] [--trace=5]
 * Optional --difficulty=standard|hard|gentle, --seed=343, --matrix (all three).
 * Use --clear to test with weather disabled in Settings.
 * Use --both --audit-text to check live field copy on both routes.
 * Add --checkpoints to resume each accepted checkpoint on a fresh field.
 * Use --compare to also verify the uninterrupted run against those resumes.
 * Inputs are player orders. Each completed run checks the authored ending,
 * so an accidental win along the opposite branch fails the rehearsal.
 */
import assert from 'node:assert/strict';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import type { CampaignDifficultyId } from '../src/game/campaign/types.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { runTrial, force, type Orders } from './deadWeightTrial.js';
import { fieldTextAudit } from './deadWeightAudit.js';
import { routes } from './deadWeightRoutes.js';
export { routes } from './deadWeightRoutes.js';
function trace(seconds: number): Orders {
  return (b, t) => {
    if (t !== 1 && t % seconds !== 0) return;
    const report = fieldReport(b.rt);
    const cells = force(b).map((u) => b.cell(u));
    const group = [...new Set(cells)].map((c) => c + '×' + cells.filter((s) => s === c).length).join('/');
    const available = report?.actions
      .filter((a) => a.available)
      .map((a) => a.id)
      .join(',');
    console.log(
      t + 's',
      group || 'no squad',
      Math.round(b.player.alloy) + ' Alloy',
      report?.metric,
      report?.threat,
      available
    );
  };
}

const levels: CampaignDifficultyId[] = ['standard', 'gentle', 'hard'];

// Compare gameplay, excluding rendering, interpolation and the event log.
function compareResult(a: ReturnType<typeof runTrial>, b: ReturnType<typeof runTrial>) {
  const op = a.op.code;
  if (a.sim.tick !== b.sim.tick) throw new Error(op + ' outcome tick changed ' + a.sim.tick + ' → ' + b.sim.tick);
  assert.deepEqual(a.sim.legends.serialize(), b.sim.legends.serialize(), op + ' Legend changed after checkpoint');
  for (const k of ['win', 'lost', 'plan:' + op]) {
    if (a.flag(k) !== b.flag(k)) throw new Error(op + ' outcome changed ' + k);
  }
  const state = (x: typeof a) => ({
    teams: x.sim.teams.map((t) => [t.credits, t.alloy, t.defeated]),
    units: x.units.map((u) => [u.id, u.type, u.team, u.hp, u.x, u.z, u.overshield ?? 0]),
    buildings: x.buildings.map((s) => [s.id, s.type, s.team, s.hp, s.buildProgress]),
  });
  const before = state(a),
    after = state(b);
  for (const key of ['units', 'buildings', 'teams'] as const) {
    for (let i = 0; i < Math.max(before[key].length, after[key].length); i++) {
      const prior = JSON.stringify(before[key][i]),
        next = JSON.stringify(after[key][i]);
      if (prior !== next) throw new Error(op + ' changed ' + key + ' row ' + i + ' ' + prior + ' → ' + next);
    }
  }
}

function main(args: string[]) {
  const read = (key: string) => args.find((a) => a.startsWith('--' + key + '='))?.split('=')[1];
  const every = Number(read('trace') ?? (args.includes('--trace') ? 5 : 0));
  const seed = read('seed') === undefined ? undefined : Number(read('seed'));
  const difficulty = read('difficulty') ?? 'standard';
  const alt = args.includes('--alt'),
    both = args.includes('--both'),
    matrix = args.includes('--matrix');
  if (
    args.some(
      (a) =>
        a.startsWith('--') &&
        !/^--(alt|both|clear|checkpoints|compare|trace(?:=\d+)?|audit-text|matrix|seed=\d+|difficulty=\w+)$/.test(a)
    ) ||
    (seed !== undefined && !Number.isSafeInteger(seed)) ||
    !Number.isSafeInteger(every) ||
    (both && alt) ||
    (matrix && read('difficulty'))
  )
    throw new Error('Invalid rehearsal options');
  const modes = matrix ? levels : levels.filter((d) => d === difficulty);
  if (!modes.length) throw new Error('Unknown difficulty ' + difficulty);
  const inputs = args.filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase());
  const selection = new Set<string>();
  for (const input of inputs.length ? inputs : ['']) {
    const operations = OPERATIONS.filter((op) => op.code.startsWith(input.slice(0, 2)));
    if (!operations.length || !/^([IGCAR](?:[1-9][AB]?)?)?$/.test(input)) throw new Error('Unknown route ' + input);
    const endings = input[2] ? [input[2]] : both ? ['A', 'B'] : [alt ? 'B' : 'A'];
    for (const op of operations) for (const plan of endings) selection.add(op.code + plan);
  }
  const audit = args.includes('--audit-text') ? fieldTextAudit() : undefined;
  const log = every ? trace(every) : undefined;
  const observe: Orders | undefined = audit
    ? (b, t) => {
        log?.(b, t);
        audit.observe(b, t);
      }
    : log;
  let failed = 0,
    resumes = 0,
    maxBytes = 0;
  const compare = args.includes('--compare');
  const weatherEnabled = !args.includes('--clear');
  const onResume =
    compare || args.includes('--checkpoints')
      ? (id: string, bytes: number) => {
          resumes++;
          maxBytes = Math.max(maxBytes, bytes);
          if (every) console.log('Resumed', id, bytes, 'bytes');
        }
      : undefined;
  for (const difficulty of modes) {
    for (const route of selection) {
      const code = route.slice(0, 2);
      try {
        if (!routes[route]) throw new Error('Missing campaign pilot ' + route);
        const prior = resumes;
        const original = compare ? runTrial(code, routes[route], { seed, difficulty, weatherEnabled }) : undefined;
        const b = runTrial(code, routes[route], { observe, seed, difficulty, weatherEnabled, onResume });
        if (onResume && prior === resumes) throw new Error('No saves in ' + route);
        if (original) compareResult(original, b);
        const plan = b.flag('plan:' + code);
        const result = b.flag('win')
          ? plan === route[2]
            ? 'WIN'
            : 'wrong route ' + plan
          : (b.flag('reason') ?? 'timeout');
        if (result !== 'WIN') failed++;
        const metric = fieldReport(b.rt)?.metric ?? '';
        console.log(route, difficulty, Math.ceil(b.now) + 's', result, metric === result ? '' : metric);
      } catch (error) {
        failed++;
        console.error(route, difficulty, error);
      }
    }
  }
  const attempts = selection.size * modes.length;
  console.log(
    attempts -
      failed +
      '/' +
      attempts +
      ' victories on ' +
      modes.join(', ') +
      (seed === undefined ? ' (campaign seeds)' : ' (seed ' + seed + ')') +
      (weatherEnabled ? ' with weather' : ' without weather')
  );
  if (onResume) console.log(resumes + ' checkpoints reloaded, largest ' + maxBytes + ' bytes');
  const covered = audit?.complete() ?? true;
  return failed === 0 && covered ? 0 : 1;
}
if (import.meta.main) process.exit(main(process.argv.slice(2)));
