import { SandboxWorld, footprint } from '../../src/dev/sandbox/world.ts';
import { clearGround } from './ground.mjs';

const X = 218;
const Z = 250;

// Clear a flight corridor and an apron for the two forces. Keep the generated
// city beyond the combat area, including the skyline behind the target.
function district(time) {
  const sim = new SandboxWorld('quadrant_megaplex', 1337);
  sim.setDayNightEnabled(true);
  sim.setTimeOfDay(time);
  clearGround(sim, X - 38, Z - 19, X + 38, Z + 43);
  const building = (team, type, x, z, hp) => {
    const { tx, tz } = footprint({ kind: 'building', type }, X + x, Z + z);
    const b = sim.placeBuilding(team, type, tx, tz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
      yardTier: 3,
    });
    if (!b) throw new Error(`Cannot place ${type} at ${tx}, ${tz}`);
    if (hp) b.hp = hp;
    return b;
  };
  const unit = (team, type, x, z, yaw, hp) => {
    const u = sim.spawnUnit(team, type, X + x, Z + z, yaw);
    if (hp) u.hp = hp;
    return u;
  };
  return { sim, unit, building };
}

export function airRaid() {
  const { sim, unit, building } = district(0.75);
  const raiders = 4; // Rustborn
  const defenders = 1; // Glassbone
  const battery = building(defenders, 'sam', 0, 0, 90);
  const depot = building(defenders, 'power', 7, -4, 145);
  const airfield = building(defenders, 'helipad', 14, 3, 115);
  building(defenders, 'yard', 16, -10);
  building(defenders, 'radar', -3, -10);
  building(defenders, 'sam', 20, 4);
  building(defenders, 'silo', 4, -13);
  for (const [x, z] of [
    [-4, -3],
    [8, 2],
    [17, -2],
  ])
    unit(defenders, 'rocket', x, z, -1);
  for (const [x, z] of [
    [10, -11],
    [18, -6],
  ]) {
    const fighter = unit(defenders, 'interceptor', x, z, -1, 210);
    sim.issueMove(fighter.id, X - 35, Z + 20);
  }
  const attackWing = [];
  for (let i = 0; i < 8; i++) {
    const column = i % 2;
    const row = Math.floor(i / 2);
    const x = -9 - row * 3 + column * 3;
    const z = 6 + row * 2 + column * 3;
    const gunship = unit(raiders, 'gunship', x, z, 2.2, i === 0 ? 190 : undefined);
    attackWing.push(gunship.id);
    sim.issueAttack(gunship.id, row < 2 ? battery.id : depot.id);
    if (row < 2) sim.issueAttack(gunship.id, depot.id, { queue: true });
    sim.issueAttack(gunship.id, airfield.id, { queue: true });
  }
  for (let i = 0; i < 4; i++) {
    const fighter = unit(raiders, 'interceptor', -20 - i * 5, 4 + i * 4, 2);
    sim.issueMove(fighter.id, X + 32, Z - 10 + i * 3);
  }
  const duration = 6;
  let exit = false;
  return {
    sim,
    duration,
    step(t) {
      if (!exit && (airfield.hp <= 0 || t > 5)) {
        exit = true;
        sim.issueMove(attackWing, X + 35, Z - 6);
      }
    },
    camera(t) {
      const a = t / duration;
      const travel = 1 - (1 - a) ** 2;
      return {
        x: X - 14 + 25 * a,
        z: Z + 7 - 6 * travel,
        y: sim.map.getHeightAtWorld(X, Z) + 3,
        yaw: 26 - 48 * a,
        pitch: 19 + 17 * a,
        span: 24 + 8 * travel,
      };
    },
  };
}

export function siege() {
  const { sim, unit, building } = district(0.22);
  const attackers = 0; // Ironbloom
  const defenders = 2; // Chitin
  const tower = building(defenders, 'turret', 2, -2, 480);
  const yard = building(defenders, 'yard', 10, 4);
  const battery = building(defenders, 'artillery', 10, -8, 600);
  const obelisk = building(defenders, 'obelisk', 14, 12);
  // The sappers cross under EMP cover. The captured tower comes back
  // online just as the defenders' relief column arrives.
  obelisk.empTimer = 6;
  building(defenders, 'power', 17, -4);
  building(defenders, 'droidbay', 21, 4);
  building(defenders, 'silo', 4, -11);
  for (let i = 0; i < 4; i++) {
    const mortar = unit(attackers, 'siege', -14 + (i % 2) * 3, -5 + i * 4, Math.PI / 2);
    mortar.cooldown = i * 0.17;
    sim.issueAttack(mortar.id, tower.id);
    sim.issueAttack(mortar.id, battery.id, { queue: true });
  }
  for (const [x, z] of [
    [-9, -1],
    [-6, 2],
    [-6, 9],
    [-9, 12],
  ]) {
    const tank = unit(attackers, 'tank', x, z, Math.PI / 2);
    sim.issueMove(tank.id, X + 12, Z - 6, { attackMove: true });
  }
  for (let i = 0; i < 6; i++) {
    const squad = unit(defenders, i % 2 ? 'rocket' : 'droid', 4 + i * 2, -5, -Math.PI / 2);
    sim.issueMove(squad.id, X - 12, Z + 2, { attackMove: true });
  }
  const sapper = unit(attackers, 'engineer', -12, 6, Math.PI / 2);
  sim.issueEngineerAction(sapper.id, yard.id);
  const breacher = unit(attackers, 'engineer', -10, 13, Math.PI / 2);
  sim.issueEngineerAction(breacher.id, obelisk.id);
  for (let i = 0; i < 3; i++) {
    const patrol = unit(defenders, 'tank', 36 + i * 3, 11 + i * 2, -Math.PI / 2, 195);
    sim.issueMove(patrol.id, X, Z + 10, { attackMove: true });
  }
  const duration = 6.5;
  return {
    sim,
    duration,
    camera(t) {
      const a = t / duration;
      return {
        x: X - 11 + 26 * a - 3 * a * a,
        z: Z + 13 * a * a,
        y: sim.map.getHeightAtWorld(X, Z) + 1,
        yaw: 17 - 36 * a,
        pitch: 41 - 16 * a,
        span: 37 - 9 * a,
      };
    },
  };
}
