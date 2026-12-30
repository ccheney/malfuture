/**
 * bun tools/deadWeightHistory.ts [I G C A R] [--matrix] [--clear] [--refit=A|B|skip]
 * Optional --plans=ABAABBABB (fresh route), --replay (A followed by B),
 * --difficulty=hard or --trace=5. Each mission loads the preceding save.
 */
import assert from 'node:assert/strict';
import { OPERATIONS, type Plan } from '../src/game/campaign/deadWeight/book.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { homeForChapter, type WarHomeChoice } from '../src/game/campaign/deadWeight/preparations.js';
import {
  chooseWarHome,
  openWarStore,
  recordWarVictory,
  warCarryover,
  warHistory,
} from '../src/game/campaign/deadWeight/records.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  startCampaignRun,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  type CampaignCommandId,
  type CampaignDifficultyId,
} from '../src/game/campaign/types.js';
import { routes } from './deadWeightRoutes.js';
import { runTrial } from './deadWeightTrial.js';

const stamp = () => new Date().toISOString();
const blank = () => openWarStore(createFreshCampaignProfileStore(stamp()));
function reload(store: CampaignProfileStore) {
  return parseAndMigrateCampaignProfiles(serializeCampaignProfileEnvelope(store), { markInterruptedRuns: false }).store;
}
const args = process.argv.slice(2);
const read = (key: string) => args.find((a) => a.startsWith('--' + key + '='))?.split('=')[1];
const choose = read('refit') as WarHomeChoice | undefined;
const replay = args.includes('--replay'),
  matrix = args.includes('--matrix'),
  interval = Number(read('trace'));
if (
  args.some(
    (a) =>
      !/^([IGCAR]|--(matrix|clear|plans=[AB]{9}|difficulty=(gentle|standard|hard)|refit=(A|B|skip)|trace=\d+|replay))$/.test(
        a
      )
  ) ||
  (matrix && read('difficulty')) ||
  (replay && read('plans'))
)
  throw new Error('Invalid history options');

function campaign(
  id: CampaignCommandId,
  difficulty: CampaignDifficultyId,
  plans: string,
  prior?: CampaignProfileStore
) {
  let store = prior ?? blank();
  const chapters = OPERATIONS.filter((op) => op.commandId === id);
  assert.equal(chapters.length, 9);
  for (const op of chapters) {
    const plan = plans[op.index - 1] as Plan,
      fork = !!prior && op.index > 1;
    const pilot = op.code + plan;
    const home = homeForChapter(id, op.index);
    if (home && !prior) store = reload(chooseWarHome(store, home.id, choose ?? plan, stamp()));
    const profile = store.commands[id];
    const memories = warCarryover(profile, op.index, fork);
    if (home) {
      const choice = profile.homeVisitRecords[home.id]?.choiceId;
      assert.equal(memories['dw:home'], choice === 'A' || choice === 'B' ? choice : undefined);
      if (!prior && (choose ?? plan) !== 'skip') assert.equal(choice, choose ?? plan);
    }
    for (let i = 1; i < op.index; i++)
      assert.equal(memories['dw:plan:' + op.code[0] + i], plans[i - 1], pilot + ' history');
    store = startCampaignRun(store, {
      commandId: id,
      kind: 'mission',
      scenarioId: op.id,
      runId: 'rehearsal-' + pilot,
      difficulty,
      timestampIso: stamp(),
      warFork: fork,
    }).store;
    const b = runTrial(op.code, routes[pilot], {
      difficulty,
      memories,
      weatherEnabled: !args.includes('--clear'),
      observe: interval
        ? (battle, t) => {
            if (t % interval === 0)
              console.log(
                pilot,
                t,
                fieldReport(battle.rt)?.metric,
                fieldReport(battle.rt)
                  ?.actions.map((a) => (a.available ? '+' : '-') + a.id)
                  .join(' ')
              );
          }
        : undefined,
    });
    const result = b.flag('plan:' + op.code);
    console.log(
      pilot,
      difficulty,
      prior ? 'replay' : 'first',
      memories['dw:home'] ?? '-',
      Math.ceil(b.now) + 's',
      b.flag('win') ? (result === plan ? 'WIN' : 'wrong route ' + result) : (b.flag('reason') ?? 'timeout'),
      fieldReport(b.rt)?.metric ?? ''
    );
    assert.ok(b.flag('win'), pilot + ' failed');
    assert.equal(result, plan, pilot + ' decision');
    store = reload(
      recordWarVictory(store, {
        missionId: op.id,
        commandId: id,
        storyFlags: b.rt.getState().flags,
        durationSec: b.now,
        timestampIso: stamp(),
        fork,
        difficulty,
        ending: op.index === 9 ? plan : undefined,
      }).store
    );
    const entry = warHistory(store.commands[id], op.index);
    const saved = prior ? entry?.replay : entry?.first;
    assert.equal(saved?.flags['dw:plan:' + op.code], plan, pilot + ' saved incorrectly');
    if (op.index === 9) {
      assert.ok(store.commands[id].endingCompleted);
      assert.equal(entry?.endings?.[plan]?.ending, plan);
      if (prior) assert.deepEqual(entry?.first, warHistory(prior.commands[id], 9)?.first);
    }
  }
  return store;
}

const modes: CampaignDifficultyId[] = matrix
  ? ['standard', 'gentle', 'hard']
  : [(read('difficulty') ?? 'standard') as CampaignDifficultyId];
const requested = args.filter((a) => a.length === 1);
let total = 0,
  complete = 0;
for (const mode of modes)
  for (const id of CAMPAIGN_COMMAND_ORDER) {
    if (requested.length && !requested.includes(id[0].toUpperCase())) continue;
    let previous: CampaignProfileStore | undefined;
    for (const plans of read('plans') ? [read('plans')!] : ['AAAAAAAAA', 'BBBBBBBBB']) {
      total++;
      try {
        if (replay && plans[0] === 'B' && !previous) throw new Error('No prior history to fork');
        previous = campaign(id, mode, plans, replay ? previous : undefined);
        complete++;
      } catch (error) {
        console.error('Failed', id, mode, plans, error);
      }
    }
  }
console.log(complete + '/' + total + ' complete campaigns through saved profiles');
process.exit(complete === total ? 0 : 1);
