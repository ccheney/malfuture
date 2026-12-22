import type { Pilot, Pilots } from './pilot.js';
import type { SurveyGridCoord } from '../../src/game/campaign/types.js';

function roster(sim: Pilot['sim'], type: string) {
  return sim.units.filter((u) => !u.dead && u.team === 0 && u.hp > 0 && u.type === type && !u.isDecoy);
}
function send(p: Pilot, coord: SurveyGridCoord, ids: number[], attackMove = false) {
  if (!ids.length) return;
  const pos = p.map.campaign.cells[coord].worldCenter;
  p.sim.issueMove(ids, pos.x, pos.z, { attackMove });
}
function salvageCar({ sim, move, wait }: Pilot) {
  const e = sim.campaignRuntime!;
  if (!e.getFlag('cargo:unit')) {
    move('D4', undefined, false);
    wait(() => !!e.getFlag('cargo:unit'), 300);
  }
  move('A4', undefined, false);
  wait(() => !!e.getFlag('garage:repaired'), 600);
}
function payFares(p: Pilot) {
  const { sim, move, wait } = p;
  const e = sim.campaignRuntime!;
  const gunners = () => roster(sim, 'droid').map((u) => u.id);
  const escort = () => [...gunners(), ...roster(sim, 'scout').map((u) => u.id)];
  function train() {
    for (let n = gunners().length; n < 6; n++) if (!sim.queueProduction(0, 'droid', 'droid')) break;
    wait(() => gunners().length >= 6, 500);
  }
  if (!e.getFlag('rb02:open')) {
    train();
    move('B2', gunners());
  }
  const paid = () => e.getState().counters['rb02:paid'] ?? 0;
  for (let n = paid(); n < 3 && !sim.gameOver; n++) {
    const key = 'rb02:truck:' + n;
    if (!wait(() => !!e.getFlag(key), 100)) return;
    if (n > 0 && !e.getFlag('rb02:sign')) {
      if (escort().length < 4) train();
      move('D5', escort());
      if (wait(() => !!e.getFlag('rb02:carrier'), 600)) {
        move('B2', escort(), false);
        wait(() => !!e.getFlag('rb02:sign'), 600);
      }
    }
    const truck = Number(e.getFlag(key));
    if (!e.getFlag(key + ':bend')) move(n === 1 ? 'D4' : 'C2', [truck], false);
    if (n === 2 && escort().length < 5) train();
    send(p, 'E4', escort(), true);
    move('E4', [truck], false);
    if (!wait(() => paid() > n, 500)) return;
  }
}
function leadHouses(p: Pilot) {
  const { sim, wait } = p;
  const e = sim.campaignRuntime!;
  for (let n = 0; n < 2; n++) sim.queueProduction(0, 'vehicle', 'tank');
  for (let n = 0; n < 4; n++) sim.queueProduction(0, 'droid', 'droid');
  wait(() => roster(sim, 'droid').length >= 4, 500);
  for (let i = 0; i < 35 && !sim.gameOver; i++) {
    const rigs = roster(sim, 'towrig').filter((u) => !e.getFlag('rb04:house:' + u.id));
    const gunners = roster(sim, 'droid');
    for (const [j, coord] of (['B3', 'D3'] as const).entries()) {
      const ids = gunners.filter((_, k) => k % 2 === j).map((u) => u.id);
      if (rigs[j]) ids.push(rigs[j].id);
      send(p, coord, ids);
      const tank = roster(sim, 'tank')[j];
      if (tank) send(p, coord, [tank.id], true);
    }
    send(
      p,
      'C3',
      roster(sim, 'scout').map((u) => u.id)
    );
    wait(() => sim.gameOver, 100);
  }
}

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

function packOriginal({ sim, wait, build }: Pilot) {
  const e = sim.campaignRuntime!;
  if (!sim.strategy.getDoctrineBonuses?.(0)?.doctrineId) {
    if (!sim.buildings.some((b) => b.team === 0 && b.type === 'tech' && b.hp > 0) && !build('tech')) return;
    if (!sim.strategy.chooseDoctrine?.(0, 'rustborn_diesel_convoy')) return;
  }
  const yard = sim.buildingById.get(Number(e.getFlag('rb05:original')));
  if (yard && !yard.packing) sim.startPackYard(0, yard.id);
  wait(() => !!e.getFlag('rb05:packed'), 200);
}

function crossDesert(p: Pilot) {
  const { sim, move, wait, build } = p;
  const e = sim.campaignRuntime!;
  for (const coord of ['C2', 'E2'] as const) {
    if (coord === 'C2' && e.getFlag('rb05:saddle')) continue;
    if (!e.getFlag('rb05:packed')) packOriginal(p);
    const rig = Number(e.getFlag('rb05:original'));
    send(
      p,
      coord,
      roster(sim, 'tank')
        .concat(roster(sim, 'scout'), roster(sim, 'towrig'))
        .map((u) => u.id),
      true
    );
    if (!move(coord, [rig], false)) return;
    const post = sim.deployMcv(0, rig);
    if (!post || !wait(() => !!post.buildProgress && post.buildProgress >= 1, 300)) return;
    wait(() => !e.getFlag('rb05:packed'), 40);
  }
  build('tech');
}

function traceSquares(p: Pilot) {
  const { sim, def, wait, move } = p;
  const e = sim.campaignRuntime!;
  const first = def.id.endsWith('test-sun-square');
  if (first && !e.getFlag('rb06:disconnect'))
    move(
      'B4',
      roster(sim, 'droid').map((u) => u.id),
      false
    );
  const rigs = roster(sim, 'towrig');
  if (rigs.length < 2) return;
  if (first) {
    sim.queueProduction(0, 'vehicle', 'tank');
    sim.queueProduction(0, 'vehicle', 'tank');
    sim.queueProduction(0, 'vehicle', 'siege');
  }
  send(p, 'B5', [rigs[0].id]);
  const convoy = [rigs[1], ...roster(sim, 'siege'), ...roster(sim, 'tank'), ...roster(sim, 'scout')].map((u) => u.id);
  for (const c of first ? (['C3'] as const) : (['C1', 'A3'] as const)) {
    const done = () => !!e.getFlag('obj:' + def.id + ':coord:' + c);
    if (done()) continue;
    if (!first) {
      send(p, c, [rigs[1].id]);
      send(
        p,
        c,
        roster(sim, 'tank')
          .concat(roster(sim, 'scout'))
          .map((u) => u.id),
        true
      );
      wait(() => !!e.getFlag('rb06:strip:' + c), 1000);
      wait(done, 220);
    }
    for (let j = 0; j < 6 && !done(); j++) {
      send(p, c, convoy);
      wait(done, 450);
    }
  }
}

function deployIsland({ sim, move, wait }: Pilot) {
  const rig = roster(sim, 'mcv')[0];
  if (!rig || !move('C3', [rig.id], false)) return;
  const yard = sim.deployMcv(0, rig.id);
  if (yard) wait(() => (yard.buildProgress ?? 1) >= 1, 150);
}

function plateConvoy(p: Pilot) {
  const { sim, wait } = p;
  const e = sim.campaignRuntime!;
  const plates = ['C1', 'A2', 'B5', 'D5', 'E2'] as const;
  for (let k = 0; k < 16 && !sim.gameOver; k++) {
    const vehicles = roster(sim, 'scout').concat(roster(sim, 'towrig'));
    if (vehicles.length < 7) sim.queueProduction(0, 'vehicle', 'scout');
    for (const [i, c] of plates.entries()) {
      const driver = vehicles[i];
      if (!driver) continue;
      if (!e.getFlag('guard:' + c)) send(p, c, [driver.id]);
      if (i >= 3) {
        const escort = vehicles[i + 2];
        if (escort) send(p, c, [escort.id], true);
      }
    }
    wait(() => sim.gameOver, 200);
  }
}

function barricade(p: Pilot) {
  const { sim, map, move, wait } = p;
  const mcv = roster(sim, 'mcv').find((u) => !u.packedBuildingType);
  if (mcv) {
    move('C4', [mcv.id], false);
    const yard = sim.deployMcv(0, mcv.id);
    if (yard) wait(() => (yard.buildProgress ?? 1) >= 1, 120);
  }
  const { tx, tz } = map.campaign.cells.C4.center;
  for (let r = 0; r <= 6; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const xs = [tx + dx - 1, tx + dx, tx + dx + 1];
        if (xs.some((x) => sim.getPlacementFailureReason(0, 'wall', x, tz + dz) !== null)) continue;
        const row = xs.map((x) => sim.placeBuilding(0, 'wall', x, tz + dz));
        wait(() => row.every((b) => !!b && (b.buildProgress ?? 1) >= 1), 500);
        move(
          'C3',
          Array.from({ length: 9 }, (_, i) => Number(sim.campaignRuntime!.getFlag('rb08:tractor:' + i))),
          false
        );
        return;
      }
}
function climb(p: Pilot) {
  const { sim, move, wait, def } = p;
  const e = sim.campaignRuntime!;
  for (let n = roster(sim, 'tank').length; n < 2; n++) if (!sim.queueProduction(0, 'vehicle', 'tank')) break;
  wait(() => roster(sim, 'tank').length >= 2, 500);
  const heavy = [...roster(sim, 'tank'), ...roster(sim, 'leviathan')].map((u) => u.id);
  const tractors = Array.from({ length: 9 }, (_, i) => Number(e.getFlag('rb08:tractor:' + i)));
  if (!e.getFlag('obj:' + def.id + ':coord:D3')) {
    send(p, 'D3', heavy, true);
    if (!wait(() => !!e.getFlag('obj:' + def.id + ':coord:D3'), 1500)) return;
  }
  move('D3', tractors, false);
  wait(() => tractors.every((id) => e.getFlag('rb08:climb:' + id) || !sim.unitById.has(id)), 500);
  send(p, 'E1', tractors);
  wait(() => sim.gameOver, 900);
  if (!sim.gameOver) move('D2', heavy, true);
}
function towBus(p: Pilot) {
  const { sim, move, wait } = p;
  const e = sim.campaignRuntime!;
  send(
    p,
    'D2',
    roster(sim, 'leviathan').map((u) => u.id),
    true
  );
  const rigs = roster(sim, 'towrig').map((u) => u.id);
  move('C3', rigs, false);
  wait(() => rigs.every((id) => sim.unitById.get(id)?.towingTargetKind === 'wreck'), 450);
  move('E4', rigs, false);
  wait(() => !!e.getFlag('obj:' + p.def.id + ':done'), 500);
}
function takeBell({ sim, move, wait }: Pilot) {
  if (!roster(sim, 'scout').length) {
    if (!sim.queueProduction(0, 'vehicle', 'scout')) return;
    wait(() => !!roster(sim, 'scout').length, 500);
  }
  move(
    'A5',
    roster(sim, 'scout').map((u) => u.id),
    false
  );
}
function passSchool(p: Pilot) {
  const { sim, move, wait } = p;
  const e = sim.campaignRuntime!;
  const driver = Number(e.getFlag('cargo:unit'));
  if (!driver) return;
  if (!e.getFlag('rb09:passed')) {
    move('C3', [driver], false);
    if (!wait(() => !!e.getFlag('rb09:passed'), 1500)) return;
  }
  send(
    p,
    'B1',
    roster(sim, 'leviathan').map((u) => u.id),
    true
  );
  move('A1', [driver], false);
  wait(() => sim.gameOver, 1800);
}

export const rustbornPilots: Pilots = {
  'rustborn-01:meet-number-nine': takeFord,
  'rustborn-01:tow-survey-wreck': salvageCar,
  'rustborn-02:escort-three-trucks': payFares,
  'rustborn-03:make-contract-weight': weighScrap,
  'rustborn-04:capture-span-drums': takeDrums,
  'rustborn-04:cross-town-free-span': leadHouses,
  'rustborn-05:choose-doctrine-pack': packOriginal,
  'rustborn-05:rebuild-at-oasis': crossDesert,
  'rustborn-06:test-sun-square': traceSquares,
  'rustborn-06:verify-high-and-west': traceSquares,
  'rustborn-07:claim-middle-island': deployIsland,
  'rustborn-07:hold-five-plates': plateConvoy,
  'rustborn-08:barricade-cheap-lane': barricade,
  'rustborn-08:escort-school-mine': climb,
  'rustborn-09:clear-passing-bay': towBus,
  'rustborn-09:deliver-tide-plate': passSchool,
  'rustborn-09:take-bell-mine-plate': takeBell,
};
