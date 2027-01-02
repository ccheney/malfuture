// Compiled in memory by verify-dead-weight.mjs for its disposable Chrome
// profile. The shipped app contains no test pilot or victory shortcut.
import { allowance, playSecond } from './deadWeightMuster.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { operationFor, type Plan } from '../src/game/campaign/deadWeight/book.js';
import { legendAppearance } from '../src/game/campaign/runtime/legendAppearances.js';
import { SIM_DT } from '../src/game/config.js';
import type { Field } from '../src/game/sim/operations/types.js';
import { Battle } from '../src/game/sim/operations/war/battle.js';
import { routes } from './deadWeightRoutes.js';

function playDeployedMission(sim: Field, id: string, plan: Plan, stopAtGun = false) {
  const op = operationFor(id);
  if (!op || sim.campaignRuntime?.scenarioId !== id || sim.teams.length !== op.enemies.length + 1) {
    throw new Error('Deployment mismatch at ' + id);
  }
  const b = new Battle(sim, op, SIM_DT);
  const pilot = routes[op.code + plan];
  for (
    let second = Math.max(1, Math.ceil(sim.time));
    second <= pilot.timeout + allowance(b) && !b.ended && !sim.gameOver;
    second++
  ) {
    const until = Math.round(second / SIM_DT);
    for (let tick = sim.tick; tick < until && !b.ended && !sim.gameOver; tick++) sim.step(SIM_DT);
    if (
      stopAtGun &&
      sim.campaignRuntime?.getFlag('dw:report') &&
      fieldReport(b.rt)?.actions.some((a) => a.id === 'bombard' && a.available)
    )
      return 'bombard';
    if (!b.ended && !sim.gameOver) playSecond(b, pilot, second);
  }
  if (!b.flag('win') || b.flag('plan:' + op.code) !== plan) {
    throw new Error(id + ' ' + plan + ' at tick ' + sim.tick + ' · ' + (b.flag('reason') || b.flag('report')));
  }
  const arrival = b.rt.getFlag('legend:arrival');
  const expected = legendAppearance(op.commandId, id);
  if (expected ? typeof arrival !== 'number' || arrival > SIM_DT : arrival !== undefined) {
    throw new Error(id + ' unexpected Legend arrival at ' + arrival);
  }
  return {
    tick: sim.tick,
    saves: b.rt.getState().checkpoints.length,
    command: op.code + plan,
    home: b.flag('home'),
    guest: typeof arrival === 'number',
  };
}

// Stop on the first crawler's death, then come back through a cold page
// load. A retreat away from the shift bunker lets the second ship land.
function playFoundryRecovery(sim: Field, retreat: boolean) {
  const op = operationFor('ironbloom-01')!;
  if (sim.campaignRuntime?.scenarioId !== op.id) throw new Error('Unexpected recovery field');
  const b = new Battle(sim, op, SIM_DT);
  if (retreat && (b.n('saved') !== 1 || b.rt.getState().checkpoints.length !== 2))
    throw new Error('Recovery lost the pit checkpoint');
  for (let t = 0; t < Math.round(105 / SIM_DT) && !b.ended && !sim.gameOver; t++) {
    if (retreat) {
      if (!(t % 10))
        b.send(
          b.units.filter((u) => u.team === 0).map((u) => u.id),
          'A1'
        );
    } else {
      if (b.n('saved') === 1) return sim.tick;
      if (!(t % Math.round(1 / SIM_DT))) routes.I1B.orders(b, Math.ceil(sim.time));
    }
    sim.step(SIM_DT);
  }
  if (!retreat || !b.flag('lost') || !String(b.flag('reason')).includes('1 of 2 targeting crawlers'))
    throw new Error('Expected the surviving crawler to land the ship, got ' + b.flag('reason'));
  return sim.tick;
}

// Check the actual browser assets. Every choice needs to be visible and
// deploy must be locked until the player explicitly chooses an option.
async function checkRefitPanel(id: string) {
  const panel = document.querySelector<HTMLElement>('[data-war-layer="refit"], .dwh');
  if (!panel?.checkVisibility() || !panel.querySelector('[data-war-commit]:disabled'))
    throw new Error(id + ' bypassed the pending loadout');
  const buttons = [...panel.querySelectorAll<HTMLElement>('[data-war-home]')];
  if (buttons.map((b) => b.dataset.warHome).join() !== 'A,B,skip') throw new Error(id + ' missing loadout choices');
  for (const button of buttons) {
    const key = button.dataset.warHome!;
    if (!button.checkVisibility() || button.getAttribute('aria-pressed') !== 'false')
      throw new Error(id + ' hidden or preselected option ' + key);
    if (key === 'skip') continue;
    const img = button.querySelector<HTMLImageElement>('.dw-refit-model');
    const path = '/assets/campaign/refits/' + id.replace('-0', '-') + '-' + key.toLowerCase() + '.webp';
    if (!img || !new URL(img.src).pathname.endsWith(path)) throw new Error(id + ' wrong model for ' + key);
    await img.decode();
    if (img.naturalWidth !== 640 || img.naturalHeight !== 320 || !img.checkVisibility() || !img.clientWidth)
      throw new Error(id + ' missing art for ' + key);
  }
  return true;
}

function checkFoundryLoadout(sim: Field, choice: string) {
  const b = new Battle(sim, operationFor('ironbloom-02')!, SIM_DT);
  const strikers = b.units.filter((u) => u.team === 0 && u.type === 'droid');
  const walls = b.buildings.filter((u) => u.team === 0 && u.type === 'wall');
  if (
    strikers.length !== (choice === 'A' ? 6 : 4) ||
    walls.length !== (choice === 'B' ? 3 : 0) ||
    !walls.every((wall) => b.cell(wall) === 'B3')
  )
    throw new Error(
      'Hot Metal ' + choice + ' deployed ' + strikers.length + ' Strikers and ' + walls.length + ' walls'
    );
  return true;
}

Object.assign(globalThis, { playDeployedMission, playFoundryRecovery, checkRefitPanel, checkFoundryLoadout });
