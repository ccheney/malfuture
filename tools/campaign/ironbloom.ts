import type { Pilot, Pilots } from './pilot.js';

function crew({ sim }: Pilot) {
  return sim.units.filter((u) => u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy && !u.garrisonedIn);
}

function freight(p: Pilot) {
  const { sim, move, wait } = p;
  const spiders = () => crew(p).filter((u) => u.type === 'engineer');
  const guards = crew(p).filter((u) => u.weapon && !u.flying);
  const stops = ['B3', 'D3'] as const;
  // Send the two pickets down the underpasses while their welders train.
  for (const [index, coord] of stops.entries()) {
    const { x, z } = p.map.campaign.cells[coord].worldCenter;
    sim.issueMove(
      guards.filter((_, i) => i % 2 === index).map((u) => u.id),
      x,
      z,
      { attackMove: true }
    );
  }
  for (const [i, office] of (['B2', 'E3'] as const).entries()) {
    if (spiders().length <= i && sim.queueProduction(0, 'droid', 'engineer')) wait(() => spiders().length > i);
    const spider = spiders()[i] ?? spiders()[0];
    if (!spider) return;
    move(office, [spider.id], false);
    wait(() => sim.campaignRuntime?.getFlag('obj:' + p.def.id + ':coord:' + office) === true, 360);
  }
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

export const ironbloomPilots: Pilots = {
  'ironbloom-04:capture-freight-offices': freight,
  'ironbloom-05:capture-power-house': mill,
};
