/**
 * Wave 7 Energy & Signal Frontier Prop Models (#67):
 *   - substationYard
 *   - heliostatReceiverTower
 *   - relayMast
 *   - windTurbine
 *   - batteryBank
 *   - geothermalWellhead
 *
 * Built from `docs/references/ref_w7_energy_signal_{day,night}.png` using strictly
 * `PALETTE` colors and the 14-float MeshBuilder pipeline.
 */

import { SPIN_PART, type MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { Wave7CityPropStat, Wave7SignageMount } from '../cityPropsWave7.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const ENERGY_SIGNAL_PROP_STATS: Record<string, Wave7CityPropStat> = {
  substationYard: { hp: 230, radius: 1.8, footprint: 1, explosive: true, kind: 'urban', nonBuilding: true },
  heliostatReceiverTower: { hp: 260, radius: 1.45, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  relayMast: { hp: 155, radius: 1.15, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  windTurbine: { hp: 195, radius: 1.25, footprint: 2, explosive: false, kind: 'urban', nonBuilding: true },
  batteryBank: { hp: 210, radius: 1.65, footprint: 1, explosive: true, kind: 'urban', nonBuilding: true },
  geothermalWellhead: { hp: 240, radius: 1.6, footprint: 2, explosive: true, kind: 'urban', nonBuilding: true },
};

export const ENERGY_SIGNAL_PROP_SPECS = ENERGY_SIGNAL_PROP_STATS;

export const ENERGY_SIGNAL_NON_BUILDING_PROP_TYPES: string[] = Object.keys(ENERGY_SIGNAL_PROP_STATS);
export { ENERGY_SIGNAL_PASSABLE_PROP_TYPES } from '../passablePropTypes.js';
export const ENERGY_SIGNAL_NON_SHADOW_PROP_TYPES: string[] = [];
export const ENERGY_SIGNAL_RECOLORABLE_PROP_TYPES: string[] = [];

export const ENERGY_SIGNAL_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  substationYard: { r: 0.45, g: 0.82, b: 1.0, rad: 12.5, y: 2.5, intensity: 0.88 },
  heliostatReceiverTower: { r: 1.0, g: 0.78, b: 0.34, rad: 14.5, y: 4.1, intensity: 1.05 },
  relayMast: { r: 1.0, g: 0.28, b: 0.22, rad: 10.5, y: 4.5, intensity: 0.78 },
  windTurbine: { r: 1.0, g: 0.28, b: 0.22, rad: 10.0, y: 4.85, intensity: 0.74 },
  batteryBank: { r: 0.26, g: 0.75, b: 1.0, rad: 9.5, y: 1.1, intensity: 0.72 },
  geothermalWellhead: { r: 1.0, g: 0.72, b: 0.28, rad: 8.5, y: 1.45, intensity: 0.62 },
};

export const ENERGY_SIGNAL_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  substationYard: [{ x: 0.48, y: 0.34, z: 1.08, w: 0.95, h: 0.24, yaw: 0, slotType: 'power' }],
  heliostatReceiverTower: [{ x: 0, y: 0.92, z: 0.68, w: 0.68, h: 0.22, yaw: 0, slotType: 'power' }],
  relayMast: [{ x: 0, y: 0.65, z: 0.48, w: 0.56, h: 0.2, yaw: 0, slotType: 'power' }],
  windTurbine: [{ x: 0, y: 0.52, z: 0.42, w: 0.42, h: 0.2, yaw: 0, slotType: 'hazard' }],
  batteryBank: [{ x: 0.52, y: 0.72, z: 0.84, w: 0.96, h: 0.24, yaw: 0, slotType: 'power' }],
  geothermalWellhead: [{ x: 0, y: 0.76, z: 0.62, w: 0.52, h: 0.22, yaw: 0, slotType: 'hazard' }],
};

export function buildEnergySignalProps({
  MeshBuilder,
  M,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  const coldFlood: MaterialDef = {
    color: PALETTE.metal.chalk,
    specHatch: 0.3,
    emissive: 1.25,
    factionMask: 0.0,
  };
  const solarAmber: MaterialDef = {
    color: PALETTE.fx.gold,
    specHatch: 0.45,
    emissive: 1.35,
    factionMask: 0.0,
  };
  const beaconRed: MaterialDef = {
    color: PALETTE.fx.attackRed,
    specHatch: 0.5,
    emissive: 1.5,
    factionMask: 0.0,
    blinkMode: 1,
  };
  const copperTrim: MaterialDef = {
    color: PALETTE.factions.rustborn.primary,
    specHatch: 0.5,
    emissive: 0.0,
    factionMask: 0.0,
  };

  // 1. substationYard: Transformer tanks, ceramic bushings, steel gantry & cyan/amber status bar
  const substationYard = new MeshBuilder();
  substationYard.addBox(0, 0.08, 0, 2.84, 0.16, 2.4, M.concrete);
  substationYard.addBox(0, 0.18, 0, 2.6, 0.05, 2.16, M.pad);
  // Left transformer bays with radiator fins & bushings
  for (const tz of [-0.46, 0.36]) {
    substationYard.addBox(-0.74, 0.62, tz, 0.92, 0.84, 0.62, M.gunmetal);
    substationYard.addBox(-1.24, 0.54, tz, 0.14, 0.68, 0.48, M.steel);
    for (const bx of [-0.94, -0.56]) {
      substationYard.addCylinder(bx, 1.22, tz, 0.055, 0.075, 0.36, 6, M.chalk);
    }
  }
  // Right switchgear pedestals with tall ribbed ceramic insulator stacks
  for (const sx of [0.22, 0.82]) {
    substationYard.addBox(sx, 0.48, 0.14, 0.44, 0.56, 0.96, M.chalk);
    for (const sz of [-0.14, 0.42]) {
      substationYard.addCylinder(sx, 1.18, sz, 0.05, 0.09, 0.84, 6, M.chalk);
      substationYard.addCylinder(sx, 1.12, sz, 0.11, 0.11, 0.08, 6, M.steel);
      substationYard.addCylinder(sx, 1.38, sz, 0.1, 0.1, 0.08, 6, M.steel);
    }
  }
  // Overhead steel lattice gantry + cold floodlight strip
  for (const gx of [-1.18, 1.18]) {
    substationYard.addBox(gx, 1.38, -0.78, 0.14, 2.36, 0.14, M.steel);
    substationYard.addBox(gx, 1.38, -0.44, 0.1, 2.36, 0.1, M.gunmetal);
  }
  substationYard.addBox(0, 2.48, -0.61, 2.54, 0.14, 0.46, M.steel);
  substationYard.addBox(0, 2.2, -0.61, 2.4, 0.1, 0.42, M.gunmetal);
  substationYard.addBox(0, 2.13, -0.58, 1.48, 0.06, 0.12, coldFlood);
  // Front-right cyan/amber status LED bar on concrete curb
  substationYard.addBox(0.52, 0.28, 0.98, 1.12, 0.18, 0.16, M.steel);
  substationYard.addBox(0.24, 0.28, 1.07, 0.52, 0.1, 0.04, M.cyanGlow);
  substationYard.addBox(0.8, 0.28, 1.07, 0.52, 0.1, 0.04, solarAmber);

  // 2. heliostatReceiverTower: Tapered octagonal chalk tower with glowing amber-white solar focal core
  const heliostatReceiverTower = new MeshBuilder();
  heliostatReceiverTower.addPrism(0, 0.12, 0, 8, 0.96, 1.06, 0.24, M.concrete);
  heliostatReceiverTower.addPrism(0, 0.72, 0, 8, 0.62, 0.74, 0.96, M.chalk);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    heliostatReceiverTower.addBox(Math.cos(a) * 0.66, 0.54, Math.sin(a) * 0.66, 0.22, 0.62, 0.26, {
      ...M.gunmetal,
      rot: [0, -a, 0],
    });
  }
  heliostatReceiverTower.addPrism(0, 1.98, 0, 8, 0.46, 0.58, 1.56, M.chalk);
  heliostatReceiverTower.addPrism(0, 2.84, 0, 8, 0.62, 0.5, 0.24, M.gunmetal);
  heliostatReceiverTower.addPrism(0, 3.1, 0, 8, 0.56, 0.62, 0.28, M.chalk);
  // Solar focal core + 4 vertical collector ribs + crown cap
  heliostatReceiverTower.addPrism(0, 3.84, 0, 8, 0.38, 0.42, 1.18, M.amberGlow);
  heliostatReceiverTower.addPrism(0, 3.84, 0, 8, 0.26, 0.28, 1.04, solarAmber);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    heliostatReceiverTower.addBox(Math.cos(a) * 0.48, 3.84, Math.sin(a) * 0.48, 0.12, 1.24, 0.12, {
      ...M.steel,
      rot: [0, -a, 0],
    });
  }
  heliostatReceiverTower.addPrism(0, 4.54, 0, 8, 0.36, 0.54, 0.22, M.chalk);
  heliostatReceiverTower.addPrism(0, 4.68, 0, 8, 0.2, 0.34, 0.1, M.steel);

  // 3. relayMast: Lattice radio tower with 3 offset parabolic dishes & apex red obstruction beacon
  const relayMast = new MeshBuilder();
  relayMast.addBox(0, 0.1, 0, 1.36, 0.2, 1.36, M.concrete);
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.46, 0.46]) {
      relayMast.addBox(sx, 0.24, sz, 0.22, 0.16, 0.22, M.gunmetal);
      relayMast.addPipe(
        [
          [sx, 0.28, sz],
          [sx * 0.26, 3.92, sz * 0.26],
        ],
        0.055,
        4,
        M.steel
      );
    }
  }
  for (const [cy, cw] of [
    [1.15, 0.72],
    [2.15, 0.54],
    [3.15, 0.38],
    [3.92, 0.28],
  ]) {
    relayMast.addBox(0, cy, 0, cw, 0.08, cw, M.gunmetal);
  }
  // 3 staggered parabolic relay dishes (shader-rotated around their mast mounts)
  const addDish = (dx: number, dy: number, dz: number, ry: number, r: number): void => {
    const dishStart = relayMast.vertexCount;
    const dish = new MeshBuilder();
    dish.addCylinder(0, 0, 0, r, r * 0.42, 0.18, 8, { axis: 'z', ...M.chalk });
    dish.addCylinder(0, 0, -0.1, r * 0.36, r * 0.36, 0.12, 6, { axis: 'z', ...M.gunmetal });
    dish.addCylinder(0, 0, 0.16, 0.025, 0.04, 0.24, 5, { axis: 'z', ...M.steel });
    relayMast.merge(dish, dx, dy, dz, -0.18, ry, 0);
    relayMast.markSpinRange(dishStart, SPIN_PART.RADAR_Y, dx, dz);
  };
  addDish(-0.46, 2.38, 0.28, -0.55, 0.38);
  addDish(0.42, 2.86, 0.24, 0.65, 0.36);
  addDish(0.05, 3.35, -0.34, Math.PI + 0.35, 0.32);
  // Top spire + red beacon
  relayMast.addCylinder(0, 4.22, 0, 0.04, 0.08, 0.62, 6, M.steel);
  relayMast.addCylinder(0, 4.58, 0, 0.1, 0.12, 0.18, 6, beaconRed);

  // 4. windTurbine: Tapered chalk pylon, streamlined nacelle, 3-blade rotor & red beacon
  const windTurbine = new MeshBuilder();
  windTurbine.addCylinder(0, 0.1, 0, 0.72, 0.82, 0.2, 8, M.concrete);
  windTurbine.addCylinder(0, 0.24, 0, 0.44, 0.52, 0.12, 8, M.gunmetal);
  windTurbine.addCylinder(0, 2.38, 0, 0.18, 0.36, 4.18, 8, M.chalk);
  // Nacelle body + rear intake + top red beacon
  windTurbine.addBeveledBox(0, 4.56, -0.08, 0.48, 0.46, 0.96, 0.07, M.chalk);
  windTurbine.addBox(0, 4.58, -0.58, 0.36, 0.32, 0.16, M.gunmetal);
  windTurbine.addBox(0, 4.84, -0.22, 0.12, 0.08, 0.12, M.steel);
  windTurbine.addCylinder(0, 4.94, -0.22, 0.08, 0.09, 0.14, 6, beaconRed);
  // Rotor nose cone + 3 blades at 120 deg intervals (shader-rotated around Z at hub (0, 4.56))
  const rotorStart = windTurbine.vertexCount;
  windTurbine.addCone(0, 4.56, 0.56, 0.18, 0.34, 6, { axis: 'z', ...M.gunmetal });
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2 + 0.25;
    const blade = new MeshBuilder();
    blade.addPrism(0, 0.88, 0, 4, 0.045, 0.14, 1.72, {
      ...M.chalk,
      aspectX: 0.45,
      aspectZ: 1.0,
      rot: [0, 0.22, 0],
    });
    windTurbine.merge(blade, 0, 4.56, 0.44, 0, 0, angle);
  }
  windTurbine.markSpinRange(rotorStart, SPIN_PART.TURBINE_Z, 0, 4.56);

  // 5. batteryBank: Twin containerized grid storage modules with copper busbars & cyan/amber status bar
  const batteryBank = new MeshBuilder();
  batteryBank.addBox(0, 0.08, 0, 2.75, 0.16, 2.15, M.concrete);
  // Twin battery containers
  for (const bz of [-0.46, 0.44]) {
    batteryBank.addBox(0.1, 0.64, bz, 2.18, 0.96, 0.74, M.steel);
    // Corner framing & vertical rib plates
    for (const rx of [-0.94, -0.3, 0.34, 1.14]) {
      batteryBank.addBox(rx, 0.64, bz, 0.08, 1.0, 0.78, M.gunmetal);
    }
    // Rooftop HVAC unit & copper busbar conduit
    batteryBank.addBox(-0.32, 1.18, bz, 0.86, 0.14, 0.44, M.gunmetal);
    batteryBank.addCylinder(0.28, 1.2, bz, 0.055, 0.055, 1.76, 6, { axis: 'x', ...copperTrim });
  }
  // Auxiliary end switchgear cabinet
  batteryBank.addBox(-1.12, 0.5, 0, 0.38, 0.68, 1.48, M.gunmetal);
  // Front status LED strip (cyan -> amber)
  batteryBank.addBox(0.42, 0.72, 0.83, 1.18, 0.16, 0.05, M.recess);
  batteryBank.addBox(0.14, 0.72, 0.86, 0.56, 0.1, 0.04, M.cyanGlow);
  batteryBank.addBox(0.7, 0.72, 0.86, 0.56, 0.1, 0.04, solarAmber);

  // 6. geothermalWellhead: Chalk pressure dome, twin arched extraction manifolds & steam vent stack
  const geothermalWellhead = new MeshBuilder();
  geothermalWellhead.addPrism(0, 0.12, 0, 8, 0.68, 0.74, 0.24, M.steel);
  geothermalWellhead.addPrism(0, 0.76, 0, 8, 0.56, 0.6, 1.04, M.chalk);
  geothermalWellhead.addPrism(0, 1.42, 0, 8, 0.34, 0.56, 0.28, M.chalk);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    geothermalWellhead.addBox(Math.cos(a) * 0.56, 0.76, Math.sin(a) * 0.56, 0.12, 1.02, 0.12, {
      ...M.gunmetal,
      rot: [0, -a, 0],
    });
  }
  // Rear-right steam vent stack
  geothermalWellhead.addCylinder(0.76, 1.28, -0.58, 0.16, 0.2, 2.56, 8, M.chalk);
  geothermalWellhead.addCylinder(0.76, 2.56, -0.58, 0.22, 0.22, 0.1, 8, M.gunmetal);
  geothermalWellhead.addPipe(
    [
      [0.36, 0.72, -0.36],
      [0.76, 0.72, -0.58],
    ],
    0.1,
    6,
    M.gunmetal
  );
  // Left & right arched extraction pipes into flanged ground sockets
  for (const sx of [-1, 1]) {
    geothermalWellhead.addPipe(
      [
        [sx * 0.52, 0.74, 0.06],
        [sx * 1.18, 0.74, 0.06],
        [sx * 1.26, 0.42, 0.06],
        [sx * 1.26, 0.08, 0.06],
      ],
      0.13,
      6,
      M.gunmetal
    );
    geothermalWellhead.addCylinder(sx * 1.26, 0.1, 0.06, 0.24, 0.26, 0.2, 6, M.steel);
    geothermalWellhead.addCylinder(sx * 0.96, 0.74, 0.06, 0.18, 0.18, 0.1, 6, { axis: 'x', ...M.steel });
  }
  // Front-facing pipe stub + amber valve gauge
  geothermalWellhead.addPipe(
    [
      [0, 0.62, 0.52],
      [0, 0.62, 0.98],
      [0, 0.1, 1.06],
    ],
    0.11,
    6,
    M.gunmetal
  );
  geothermalWellhead.addCylinder(0, 0.1, 1.06, 0.2, 0.22, 0.18, 6, M.steel);
  geothermalWellhead.addBox(0, 1.12, 0.58, 0.16, 0.16, 0.1, solarAmber);

  return {
    substationYard: wrap('substationYard', substationYard),
    heliostatReceiverTower: wrap('heliostatReceiverTower', heliostatReceiverTower),
    relayMast: wrap('relayMast', relayMast),
    windTurbine: wrap('windTurbine', windTurbine),
    batteryBank: wrap('batteryBank', batteryBank),
    geothermalWellhead: wrap('geothermalWellhead', geothermalWellhead),
  };
}
