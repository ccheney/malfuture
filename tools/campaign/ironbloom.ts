import type { Pilot, Pilots } from './pilot.js';

function crew({ sim }: Pilot) {
  return sim.units.filter((u) => u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy && !u.garrisonedIn);
}

function sendPickets(p: Pilot) {
  const { sim } = p;
  const guards = crew(p).filter((u) => u.weapon && !u.flying);
  const stops = ['B3', 'D3'] as const;
  for (const [index, coord] of stops.entries()) {
    const { x, z } = p.map.campaign.cells[coord].worldCenter;
    sim.issueMove(
      guards.filter((_, i) => i % 2 === index).map((u) => u.id),
      x,
      z,
      { attackMove: true }
    );
  }
}

function freight(p: Pilot) {
  const { sim, move, wait } = p;
  const spiders = () => crew(p).filter((u) => u.type === 'engineer');
  // Send the two pickets down the underpasses while their welders train.
  sendPickets(p);
  for (const [i, office] of (['B2', 'E3'] as const).entries()) {
    if (spiders().length <= i && sim.queueProduction(0, 'droid', 'engineer')) wait(() => spiders().length > i);
    const spider = spiders()[i] ?? spiders()[0];
    if (!spider) return;
    move(office, [spider.id], false);
    wait(() => sim.campaignRuntime?.getFlag('obj:' + p.def.id + ':coord:' + office) === true, 360);
  }
}

function lap(p: Pilot) {
  sendPickets(p);
  p.wait(() => !active(p), 1300);
}

function mill(p: Pilot) {
  const { sim, map, move, wait } = p;
  const people = crew(p);
  const cars = people.filter((u) => u.weapon && u.category === 'vehicle').map((u) => u.id);
  const foot = people.filter((u) => u.weapon && u.category === 'droid').map((u) => u.id);
  if (cars.length) move('C1', cars);
  else move('D4', foot);
  const welder = () => crew(p).find((u) => u.type === 'engineer');
  if (!welder() && sim.queueProduction(0, 'droid', 'engineer')) wait(() => !!welder());
  const spider = welder();
  if (!spider) return;
  move('D1', [spider.id], false);
  const { x, z } = map.campaign.cells.D1.worldCenter;
  const target = () =>
    sim.buildings.find(
      (b) =>
        b.type === 'power' &&
        b.hp > 0 &&
        b.team !== 0 &&
        Math.hypot(b.x - x, b.z - z) < 16 &&
        sim.getTeamFog(0).isWorldVisible?.(b.x, b.z)
    );
  wait(() => !!target(), 120);
  const plant = target();
  if (plant) {
    sim.issueEngineerAction(spider.id, plant.id);
    wait(() => plant.team === 0 || plant.hp <= 0 || spider.hp <= 0, 600);
  }
  if (!plant || plant.hp <= 0) move('E4', foot);
}

function active({ sim, def }: Pilot) {
  return sim.campaignRuntime!.getState().objectives[def.id].status === 'active';
}

function office(p: Pilot) {
  p.move('C3');
  p.wait(() => !active(p), 1100);
}

function mold(p: Pilot) {
  const { sim, wait, move } = p;
  const cargo = () => sim.campaignRuntime!.getFlag('cargo:unit');
  if (!cargo()) {
    move('D4');
    // A single fast scout may draw the truck before the foot escort arrives.
    if (!wait(() => !!cargo(), 600)) move('D4');
    if (!wait(() => !!cargo(), 600)) return;
  }
  move('B1');
  if (cargo()) move('B1', [Number(cargo())], false);
}

function sweep({ sim, map, build }: Pilot) {
  if (!sim.buildings.some((b) => b.team === 0 && b.type === 'radar') && !build('radar')) return;
  const { x, z } = map.campaign.cells.B3.worldCenter;
  sim.castPower(0, 'recon_sweep', x, z);
}

function nightShift(p: Pilot) {
  const { sim, move, wait } = p;
  if (!sim.buildings.some((b) => b.team === 0 && b.type === 'tech') && !p.build('tech')) return;
  sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'ironbloom_bastion' });
  const worker = () => Number(sim.campaignRuntime!.getFlag('cargo:unit'));
  const guards = crew(p)
    .filter((u) => u.weapon)
    .map((u) => u.id);
  if (!worker()) move('A2', guards);
  if (!wait(() => !!worker(), 100)) return;
  move(
    'D3',
    guards.filter((id) => id !== worker())
  );
  move('D3', [worker()], false);
  wait(() => !active(p), 600);
}

function stanchions(p: Pilot) {
  const { map, sim, move, wait } = p;
  const truck = crew(p).find((u) => u.type === 'scout');
  // Survey the road, then extend the real build radius north a link at a time.
  move('C3', truck ? [truck.id] : undefined);
  const avenue = map.campaign.cells.C3.center;
  for (let link = 0; link < 6 && active(p); link++) {
    const sites = [];
    for (let tz = avenue.tz; tz < map.campaign.cells.C5.center.tz; tz++) {
      for (let dx = -4; dx <= 4; dx++) {
        const tx = avenue.tx + dx;
        if (!sim.getTeamFog(0).isExplored(tx, tz) || sim.getPlacementFailureReason(0, 'relay_pylon', tx, tz)) continue;
        sites.push({ tx, tz, distance: Math.hypot(dx, tz - avenue.tz) });
      }
    }
    const next = sites.sort((a, b) => a.distance - b.distance)[0];
    if (!next) return;
    const pole = sim.placeBuilding(0, 'relay_pylon', next.tx, next.tz);
    if (!pole) return;
    wait(() => (pole.buildProgress ?? 1) >= 1);
  }
}

function vote(p: Pilot) {
  const { sim, wait, move } = p;
  const guards = () => crew(p).filter((u) => u.weapon && !u.flying);
  const engine = sim.campaignRuntime!;
  for (let i = guards().length; i < 9; i++) sim.queueProduction(0, 'droid', 'droid');
  wait(() => guards().length >= 9, 900);
  const teams = guards();
  for (const [i, [from, hall]] of (
    [
      ['A3', 'B3'],
      ['D4', 'D3'],
      ['D5', 'C1'],
    ] as const
  ).entries()) {
    const ids = teams.filter((_, n) => n % 3 === i).map((u) => u.id);
    const seated = () => !!engine.getFlag('obj:' + p.def.id + ':coord:' + hall);
    const driver = () => Number(engine.getFlag('ib07:escort:' + hall));
    if (seated()) move(hall, ids);
    for (let attempt = 0; attempt < 3 && !seated(); attempt++) {
      if (!driver()) move(from, ids);
      if (driver() && !ids.includes(driver())) ids.push(driver());
      move(hall, ids);
      wait(() => seated() || !driver(), 600);
    }
  }
  wait(() => !active(p), 1200);
}

function rods(p: Pilot) {
  const { sim, wait, move } = p;
  const engine = sim.campaignRuntime!;
  const last = p.def.id.endsWith('third-rod');
  const cart = () => crew(p).find((u) => engine.getFlag('ib08:cutter:' + u.id));
  if (last && !engine.getFlag('ib08:secured')) {
    const spider = crew(p).find((u) => u.type === 'engineer');
    if (spider) {
      move('D1', [spider.id], false);
      move('E2', [spider.id], false);
      wait(() => !!engine.getFlag('ib08:secured'), 240);
    }
  }
  for (const rod of last ? (['E3'] as const) : (['B3', 'C3'] as const)) {
    const done = () => !!engine.getFlag('obj:' + p.def.id + ':coord:' + rod);
    if (done()) continue;
    const guards = crew(p)
      .filter((u) => u.weapon && !engine.getFlag('ib08:cutter:' + u.id))
      .map((u) => u.id);
    move(rod, guards);
    const cutter = cart();
    if (!cutter) return;
    move(rod, [cutter.id], false);
    wait(done, 650);
  }
}

function gate(p: Pilot) {
  const { sim, wait, move } = p;
  const engine = sim.campaignRuntime!;
  const striker = () => crew(p).find((u) => u.type === 'droid');
  const carrier = () => Number(engine.getFlag('cargo:unit'));
  if (!striker() && sim.queueProduction(0, 'droid', 'droid')) wait(() => !!striker());
  if (!carrier() && striker()) move('E5', [striker()!.id]);
  if (!wait(() => !!carrier(), 100)) return;
  const hinges = crew(p).filter((u) => u.id !== carrier() && u.weapon && !u.flying);
  for (const [i, post] of (['B2', 'D2'] as const).entries())
    move(
      post,
      hinges.filter((_, n) => n % 2 === i).map((u) => u.id)
    );
  move('C2', [carrier()], false);
  wait(() => !active(p), 480);
}

function escortBell(p: Pilot) {
  const { sim, wait, move } = p;
  const e = sim.campaignRuntime!;
  const carrier = () => Number(e.getFlag('cargo:unit'));
  if (e.getFlag('cargo:dropped')) {
    const striker = crew(p).find((u) => u.type === 'droid');
    if (!striker) return;
    sim.issueMove(striker.id, Number(e.getFlag('cargo:x')), Number(e.getFlag('cargo:z')));
    if (!wait(() => !!carrier())) return;
  }
  move(
    'C1',
    crew(p)
      .filter((u) => u.weapon && u.id !== carrier())
      .map((u) => u.id)
  );
  move('C1', [carrier()], false);
  wait(() => !active(p), 600);
}

export const ironbloomPilots: Pilots = {
  'ironbloom-03:preserve-weigh-office': office,
  'ironbloom-03:recover-half-mold': mold,
  'ironbloom-04:scan-escort': sweep,
  'ironbloom-04:capture-freight-offices': freight,
  'ironbloom-04:hold-full-circuit': lap,
  'ironbloom-05:capture-power-house': mill,
  'ironbloom-05:escort-mill-workers': nightShift,
  'ironbloom-07:power-halls': stanchions,
  'ironbloom-07:hold-quorum': vote,
  'ironbloom-08:shear-first-two-rods': rods,
  'ironbloom-08:shear-third-rod': rods,
  'ironbloom-09:take-bell-and-drop-leaf': gate,
  'ironbloom-09:escort-striker-yard': escortBell,
};
