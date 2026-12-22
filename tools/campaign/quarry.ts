import type { Pilot, Pilots } from './pilot.js';

function battery({ sim, wait }: Pilot) {
  const engine = sim.campaignRuntime!;
  const guns = sim.units.filter((u) => u.team === 0 && u.type === 'siege' && u.hp > 0).sort((a, b) => a.x - b.x);
  for (const [index, key] of ['west', 'east'].entries()) {
    const target = Number(engine.getFlag('ib06:' + key + '-loader'));
    const gun = guns[index];
    if (!gun || !target || !sim.buildingById.get(target)) continue;
    const at = index === 0 ? 'B2' : 'D2';
    const x = Number(engine.getFlag('ib06:site:' + at + ':x'));
    const z = Number(engine.getFlag('ib06:site:' + at + ':z'));
    if (!gun.anchored) {
      sim.issueMove(gun.id, x, z);
      wait(() => Math.hypot(gun.x - x, gun.z - z) < 1.2, 650);
      sim.toggleSiegeAnchor(0, gun.id);
      wait(() => !!gun.anchored, 60);
    }
    const obstacle = sim.buildingById.get(target);
    if (!obstacle) continue;
    if (!sim.getTeamFog(0).isWorldVisible(obstacle.x, obstacle.z)) {
      wait(() => sim.teams[0].powerCooldowns.recon_sweep <= 0, 1100);
      sim.castPower(0, 'recon_sweep', obstacle.x, obstacle.z);
      wait(() => sim.getTeamFog(0).isWorldVisible(obstacle.x, obstacle.z), 40);
    }
    sim.issueAttack(gun.id, target);
    wait(() => obstacle.hp <= 0, 760);
  }
}
function escort({ sim, map, wait }: Pilot) {
  const e = sim.campaignRuntime!;
  const armored = sim.units.filter((u) => u.team === 0 && u.hp > 0 && u.type === 'tank');
  const home = sim.units.filter((u) => u.team === 0 && u.hp > 0 && u.type === 'rocket');
  const cutters = sim.units.filter((u) => u.team === 0 && u.hp > 0 && u.type === 'towrig');
  const move = (party: typeof armored, coord: 'C2' | 'C4') => {
    const { x, z } = map.campaign.cells[coord].worldCenter;
    if (party.length)
      sim.issueMove(
        party.map((u) => u.id),
        x,
        z
      );
  };
  move(home, 'C2');
  sim.setUnitStance(
    home.map((u) => u.id),
    'hold'
  );
  move(armored, 'C4');
  move(cutters, 'C4');
  wait(() => sim.gameOver || !!e.getFlag('obj:ironbloom-06:guard-cutters:done'), 1450);
}
export const quarryPilots: Pilots = {
  'ironbloom-06:clear-loaders': battery,
  'ironbloom-06:guard-cutters': escort,
};
