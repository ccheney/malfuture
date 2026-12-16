import type { Pilot, Pilots } from './pilot.js';

function takeFord({ sim, move }: Pilot) {
  const engine = sim.campaignRuntime!;
  if (!engine.getFlag('rb01:crossing')) move('A2', undefined, false);
  if (!engine.getFlag('rb01:rubbing')) move('D1', undefined, false);
  const driver = Number(engine.getFlag('rb01:rubbing'));
  if (driver) move('E1', [driver], false);
}

function weighScrap({ sim, move, wait, def }: Pilot) {
  const engine = sim.campaignRuntime!;
  const done = () => engine.getFlag('obj:' + def.id + ':done') === true;
  // If the kiln left enough for a Tow-Rig, bring it to the river. Otherwise
  // the Gunners and Technicals can divide the loads between them.
  const rig = () => sim.units.find((u) => u.team === 0 && !u.dead && u.hp > 0 && u.type === 'towrig');
  if (!rig() && sim.queueProduction(0, 'vehicle', 'towrig')) wait(() => !!rig(), 600);
  const marked = (coord: string) => Boolean(engine.getFlag('stage:' + def.id + ':' + coord));
  wait(() => !!engine.getFlag('stage:' + def.id + ':marked'), 2);
  for (const coord of ['A2', 'D4', 'D5', 'B3', 'D3'] as const) {
    if (done() || sim.gameOver) return;
    if (marked(coord)) {
      move(coord, undefined, false);
      wait(() => !marked(coord), 400);
    }
    if (marked('C4')) {
      move('C4');
      wait(() => done() || !marked('C4'), 400);
    }
  }
}

function takeDrums({ sim, map, move, build, wait }: Pilot) {
  const engine = sim.campaignRuntime!;
  if (!engine.getFlag('rb04:ping')) {
    const dish = () =>
      sim.buildings.some((b) => b.team === 0 && b.hp > 0 && b.type === 'radar' && (b.buildProgress ?? 1) >= 1);
    if (!dish() && !build('radar')) return;
    const { x, z } = map.campaign.cells.B4.worldCenter;
    if (!wait(() => sim.teams[0].powerCooldowns.recon_sweep <= 0) || !sim.castPower(0, 'recon_sweep', x, z)) return;
  }

  const operators = () =>
    sim.units.filter((u) => u.team === 0 && !u.dead && u.hp > 0 && (u.type === 'towrig' || u.type === 'engineer'));
  while (operators().length < 2) {
    const existing = operators().length;
    if (!sim.queueProduction(0, 'droid', 'engineer') || !wait(() => operators().length > existing, 600)) return;
  }
  const [west, ...east] = operators();
  const p = map.campaign.cells.B3.worldCenter;
  sim.issueMove(west.id, p.x, p.z);
  move(
    'D3',
    east.map((u) => u.id),
    false
  );
  wait(() => !!engine.getFlag('rb04:B3') && !!engine.getFlag('rb04:D3'), 480);
}

export const rustbornPilots: Pilots = {
  'rustborn-01:meet-number-nine': takeFord,
  'rustborn-03:make-contract-weight': weighScrap,
  'rustborn-04:capture-span-drums': takeDrums,
};
