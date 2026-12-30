import { SandboxWorld, footprint } from '../../src/dev/sandbox/world.ts';
import { SIM_DT } from '../../src/game/config.ts';
import { CRYSTAL_VOLTAIC, getCrystalUnitValue } from '../../src/game/crystalSim.ts';
import { clearGround } from './ground.mjs';

const glassbone = 1;
const rustborn = 4;
const ironbloom = 0;
const east = Math.PI / 2;

// Open up the sightline across the freight district without losing the city beyond it.
function district(team) {
  const sim = new SandboxWorld('quadrant_megaplex', 1337);
  sim.control(team);
  sim.setDayNightEnabled(true);
  sim.setTimeOfDay(team === glassbone ? 0.69 : 0.63);
  for (const arch of sim.worldMechanics.collapsibleChokes) {
    if (arch.x === 193 && arch.z === 265) arch.state = 'cleared';
  }
  clearGround(sim, 155, 236, 243, 295);
  sim._rebuildCrystalObstructGrid();
  return sim;
}

function roll(sim, seconds) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) sim.step(SIM_DT);
}

function prop(sim, type, x, z, yaw = 0) {
  sim.stamp({ kind: 'prop', type }, x, z, yaw);
}

export function harvest() {
  const sim = district(glassbone);
  sim.stamp({ kind: 'building', type: 'refinery' }, 198, 249);
  const { tx, tz } = footprint({ kind: 'building', type: 'power' }, 207, 250);
  sim.placeBuilding(glassbone, 'power', tx, tz, { free: true, ignoreInfluence: true, buildDuration: 4.3 });
  prop(sim, 'worksBellowsHall', 188, 248);
  prop(sim, 'neonCapsuleHotel', 199, 241);
  prop(sim, 'ramenArcade', 214, 246, -east);
  prop(sim, 'cyberCrateCluster', 193, 254);
  prop(sim, 'hologramProjectorPad', 194, 259);
  prop(sim, 'streetLamp', 192, 258);
  const seams = {
    Voltaic: [
      [207, 255],
      [209, 259],
      [209, 255],
      [209, 253],
    ],
    Starfire: [
      [209, 257],
      [211, 255],
      [211, 257],
      [211, 259],
      [213, 257],
    ],
    Viridian: [
      [211, 251],
      [211, 253],
      [213, 253],
      [215, 255],
      [213, 259],
      [213, 261],
    ],
  };
  for (const [type, tiles] of Object.entries(seams)) {
    for (const [x, z] of tiles) sim.stamp({ kind: 'resource', type }, x, z);
  }

  // Stagger the natural work cycle so one unloads as the next leaves the field.
  function worker(x, z, load) {
    const unit = sim.spawnUnit(glassbone, 'harvester', x, z, load === 1 ? -east : east);
    unit.cargo = unit.cargoVoltaic = Math.floor(load * unit.cargoCapacity);
    unit.cargoVariant = CRYSTAL_VOLTAIC;
    unit.cargoValue = getCrystalUnitValue(CRYSTAL_VOLTAIC) * unit.cargo;
  }
  worker(203, 254, 1);
  worker(204, 257, 0.8);
  worker(206, 259.7, 0.1);
  for (const x of [173, 182, 191]) {
    const escort = sim.spawnUnit(glassbone, 'skimmer', x, 261, east);
    sim.issueMove(escort.id, 226, 261);
  }
  roll(sim, 0.85);
  return {
    sim,
    duration: 4.5,
    camera: (t) => ({
      x: 205 - 2.05 * t,
      z: 256.8 - 1.28 * t,
      yaw: 9 + 5 * t,
      pitch: 27 + 3.55 * t,
      span: 15.8 + 1.2 * t,
      fov: 39,
    }),
  };
}

export function tow() {
  const sim = district(rustborn);
  sim.stamp({ kind: 'building', type: 'refinery' }, 226, 259);
  for (const [type, x] of [
    ['neonCapsuleHotel', 181],
    ['transitArcade', 191],
    ['worksLadleYard', 201],
    ['ramenArcade', 210],
    ['synthBroadcastSpire', 219],
  ]) {
    prop(sim, type, x, 249);
    prop(sim, 'streetLamp', x, 253);
  }
  for (const [x, z] of [
    [185, 261],
    [190, 264],
  ]) {
    const rig = sim.spawnUnit(rustborn, 'towrig', x, z, east);
    sim._pushWreckage(x - 2, z, 1.45, 0, east);
    sim.executeNetCommand(rustborn, 'towTarget', {
      unitIds: [rig.id],
      targetId: sim.wreckage.at(-1).id,
      targetKind: 'wreck',
    });
    sim.issueMove(rig.id, 220, z);
  }
  for (const x of [184, 190, 196]) {
    const guard = sim.spawnUnit(rustborn, 'tank', x, 258, east);
    sim.issueMove(guard.id, 220, 258, { attackMove: true });
  }
  for (const x of [194, 201, 209, 216]) {
    const raider = sim.spawnUnit(ironbloom, 'scout', x, 255, -east);
    raider.hp = 100;
    raider.stance = 'hold';
  }
  roll(sim, 0.4);
  return {
    sim,
    duration: 4.5,
    camera: (t) => ({
      x: 186 + 5.55 * t,
      z: 261,
      yaw: -9 + 5 * t,
      pitch: 28 - 0.65 * t,
      span: 20 - 0.2 * t,
      fov: 37,
    }),
  };
}
