/**
 * Wave 7 Logistics & Waste Frontier Prop Models (#69):
 *   - gantryCrane
 *   - containerStack
 *   - magnetCrane
 *   - scrapPileSmall
 *   - scrapPileMedium
 *   - scrapPileLarge
 *   - crushedCarStack
 *   - landfillMound
 *   - droneChargingPad (passable)
 *
 * Built from `docs/references/ref_w7_logistics_waste_{day,night}.png` using strictly
 * `PALETTE` colors and the 14-float MeshBuilder pipeline.
 */

import { SPIN_PART, type MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { Wave7CityPropStat, Wave7SignageMount } from '../cityPropsWave7.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const LOGISTICS_WASTE_PROP_STATS: Record<string, Wave7CityPropStat> = {
  gantryCrane: { hp: 270, radius: 1.85, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  containerStack: { hp: 230, radius: 1.75, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  magnetCrane: { hp: 250, radius: 1.75, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  scrapPileSmall: {
    hp: 90,
    radius: 0.85,
    footprint: 1,
    explosive: false,
    passable: true,
    kind: 'urban',
    nonBuilding: true,
  },
  scrapPileMedium: { hp: 145, radius: 1.25, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  scrapPileLarge: { hp: 210, radius: 1.7, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  crushedCarStack: { hp: 165, radius: 1.25, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  landfillMound: { hp: 220, radius: 1.6, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  droneChargingPad: {
    hp: 190,
    radius: 1.65,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
};

export const LOGISTICS_WASTE_PROP_SPECS = LOGISTICS_WASTE_PROP_STATS;

export const LOGISTICS_WASTE_NON_BUILDING_PROP_TYPES: string[] = Object.keys(LOGISTICS_WASTE_PROP_STATS);
export const LOGISTICS_WASTE_PASSABLE_PROP_TYPES: string[] = ['droneChargingPad', 'scrapPileSmall'];
export const LOGISTICS_WASTE_NON_SHADOW_PROP_TYPES: string[] = ['scrapPileSmall', 'droneChargingPad'];
export const LOGISTICS_WASTE_RECOLORABLE_PROP_TYPES: string[] = [];

export const LOGISTICS_WASTE_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  gantryCrane: { r: 1.0, g: 0.97, b: 0.84, rad: 14.0, y: 3.3, intensity: 0.95 },
  magnetCrane: { r: 1.0, g: 0.85, b: 0.32, rad: 11.5, y: 2.0, intensity: 0.85 },
  scrapPileMedium: { r: 1.0, g: 0.58, b: 0.22, rad: 7.0, y: 0.65, intensity: 0.46 },
  scrapPileLarge: { r: 1.0, g: 0.56, b: 0.2, rad: 8.0, y: 0.85, intensity: 0.55 },
  droneChargingPad: { r: 0.24, g: 0.75, b: 1.0, rad: 10.0, y: 0.75, intensity: 0.85 },
};

export const LOGISTICS_WASTE_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  gantryCrane: [{ x: 0, y: 2.84, z: 0.24, w: 1.28, h: 0.26, yaw: 0, slotType: 'hazard' }],
  containerStack: [{ x: -0.45, y: 1.18, z: 0.58, w: 0.68, h: 0.24, yaw: 0, slotType: 'hazard' }],
  magnetCrane: [{ x: 0, y: 0.52, z: 0.74, w: 0.52, h: 0.22, yaw: 0, slotType: 'hazard' }],
  scrapPileLarge: [{ x: 0, y: 0.65, z: 0.92, w: 0.48, h: 0.22, yaw: 0, slotType: 'hazard' }],
  droneChargingPad: [{ x: 0.92, y: 0.74, z: 0.14, w: 0.36, h: 0.22, yaw: -Math.PI * 0.25, slotType: 'power' }],
};

export function buildLogisticsWasteProps({
  MeshBuilder,
  M,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  const cargoRed: MaterialDef = {
    color: PALETTE.factions.ironbloom.primary,
    specHatch: 0.3,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const cargoOchre: MaterialDef = {
    color: PALETTE.factions.ironbloom.secondary,
    specHatch: 0.3,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const floodWhite: MaterialDef = {
    color: PALETTE.sunLight,
    specHatch: 0.25,
    emissive: 1.35,
    factionMask: 0.0,
  };
  const weldSpark: MaterialDef = {
    color: PALETTE.fx.explosionOrange,
    specHatch: 0.45,
    emissive: 1.45,
    factionMask: 0.0,
  };
  const landfillSoil: MaterialDef = {
    color: PALETTE.terrain.ramp,
    specHatch: 0.05,
    emissive: 0.0,
    factionMask: 0.0,
  };

  // 1. gantryCrane: Rail-mounted ochre/slate container crane with high-mast floodlight & hoist hook
  const gantryCrane = new MeshBuilder();
  for (const sz of [-0.95, 0.95]) {
    gantryCrane.addBox(0, 0.04, sz, 2.75, 0.08, 0.14, M.steel);
  }
  for (const sx of [-1.05, 1.05]) {
    // Bogie carriage + wheels
    gantryCrane.addBox(sx, 0.18, 0, 0.42, 0.18, 2.08, cargoRed);
    for (const wz of [-0.72, 0.72]) {
      gantryCrane.addCylinder(sx, 0.12, wz, 0.1, 0.1, 0.46, 6, { axis: 'x', ...M.steel });
    }
    // Portal legs + crossbars
    for (const sz of [-0.52, 0.52]) {
      gantryCrane.addBox(sx, 1.48, sz, 0.18, 2.42, 0.18, cargoOchre);
    }
    gantryCrane.addBox(sx, 1.05, 0, 0.12, 0.12, 0.98, M.steel);
    gantryCrane.addBox(sx, 1.85, 0, 0.12, 0.12, 0.98, M.steel);
    gantryCrane.addBox(sx, 2.74, 0, 0.34, 0.36, 1.24, cargoOchre);
  }
  // Overhead steel truss bridge + trolley + hoist hook
  gantryCrane.addBox(0, 2.86, -0.22, 2.28, 0.16, 0.14, M.gunmetal);
  gantryCrane.addBox(0, 2.86, 0.22, 2.28, 0.16, 0.14, M.gunmetal);
  gantryCrane.addBox(0, 2.52, 0, 2.24, 0.14, 0.52, M.steel);
  gantryCrane.addBox(0.18, 2.98, 0, 0.52, 0.28, 0.62, M.gunmetal);
  gantryCrane.addBox(0.18, 2.15, 0, 0.05, 0.68, 0.05, M.steel);
  gantryCrane.addBox(0.18, 1.78, 0, 0.22, 0.18, 0.18, cargoRed);
  // High-mast overhead floodlight bar
  gantryCrane.addBox(-0.35, 3.24, 0.18, 0.08, 0.32, 0.08, M.steel);
  gantryCrane.addBox(-0.35, 3.38, 0.18, 0.92, 0.1, 0.18, floodWhite);

  // 2. containerStack: Intermodal corrugated containers stacked in ochre, vermilion & slate
  const containerStack = new MeshBuilder();
  const addContainer = (cx: number, cy: number, cz: number, ry: number, mat: MaterialDef): void => {
    const c = new MeshBuilder();
    c.addBox(0, 0, 0, 1.98, 0.72, 0.74, mat);
    for (const rx of [-0.94, 0, 0.94]) {
      c.addBox(rx, 0, 0, 0.08, 0.76, 0.78, M.steel);
    }
    containerStack.merge(c, cx, cy, cz, 0, ry, 0);
  };
  addContainer(-0.18, 0.36, 0.42, 0, cargoOchre);
  addContainer(0.12, 0.36, -0.4, 0, M.gunmetal);
  addContainer(0.45, 0.36, 0.08, 0.28, cargoRed);
  addContainer(-0.12, 1.1, 0.16, 0.04, cargoRed);
  addContainer(0.18, 1.1, -0.56, -0.06, M.gunmetal);

  // 3. magnetCrane: Slewing pedestal crane with lattice boom, suspended electromagnet & arc sparks
  const magnetCrane = new MeshBuilder();
  magnetCrane.addPrism(0, 0.14, 0, 8, 0.72, 0.84, 0.28, cargoOchre);
  magnetCrane.addPrism(0, 0.56, 0, 8, 0.56, 0.72, 0.58, M.gunmetal);
  magnetCrane.addCylinder(0, 0.92, 0, 0.5, 0.54, 0.16, 8, M.steel);
  // Rotating machinery cab + amber work windows + slewing jib assembly
  const craneSlewStart = magnetCrane.vertexCount;
  magnetCrane.addBox(-0.14, 1.32, -0.18, 0.92, 0.68, 1.06, M.gunmetal);
  magnetCrane.addBox(-0.14, 1.12, -0.18, 0.96, 0.16, 1.1, cargoOchre);
  magnetCrane.addBox(0.35, 1.38, 0.14, 0.06, 0.3, 0.34, M.amberGlow);
  magnetCrane.addBox(-0.14, 1.38, 0.37, 0.42, 0.26, 0.06, M.amberGlow);
  // Angled boom arm + sheave + cable + electromagnet disc
  const boom = new MeshBuilder();
  boom.addBox(0, 1.05, 0, 0.22, 2.25, 0.26, M.steel);
  boom.addCylinder(0, 2.18, 0, 0.18, 0.18, 0.32, 6, { axis: 'x', ...cargoOchre });
  magnetCrane.merge(boom, 0, 1.46, 0.22, 0.82, 0, 0);
  // Hoist cable + circular electromagnet + weld sparks
  magnetCrane.addCylinder(0, 2.02, 1.72, 0.03, 0.03, 1.92, 5, M.steel);
  magnetCrane.addCylinder(0, 1.02, 1.72, 0.42, 0.44, 0.24, 8, M.gunmetal);
  magnetCrane.addCylinder(0, 0.88, 1.72, 0.36, 0.36, 0.08, 8, M.steel);
  magnetCrane.addBox(0.28, 0.92, 1.88, 0.08, 0.08, 0.08, weldSpark);
  magnetCrane.addBox(-0.24, 0.96, 1.56, 0.07, 0.07, 0.07, M.amberGlow);
  magnetCrane.markSpinRange(craneSlewStart, SPIN_PART.CRANE_Y, 0, 0);

  // Helper for jagged scrap metal piles in 3 sizes
  const buildScrapPile = (scale: number, girderCount: number, withSparks: boolean): MeshBuilderType => {
    const mb = new MeshBuilder();
    mb.addPrism(0, 0.14 * scale, 0, 7, 0.58 * scale, 0.88 * scale, 0.28 * scale, M.steel);
    const plates: Array<[number, number, number, number, number, number, number, number, number, MaterialDef]> = [
      [-0.24, 0.26, 0.18, 0.56, 0.08, 0.42, 0.22, 0.45, -0.32, cargoRed],
      [0.22, 0.28, -0.14, 0.52, 0.08, 0.44, -0.28, -0.5, 0.24, M.gunmetal],
      [0.02, 0.4, 0.04, 0.48, 0.09, 0.36, 0.32, 0.18, 0.28, cargoOchre],
      [-0.14, 0.34, -0.26, 0.44, 0.07, 0.38, -0.18, 0.72, -0.24, M.rust],
    ];
    for (let i = 0; i < plates.length; i++) {
      const [px, py, pz, w, h, d, rx, ry, rz, mat] = plates[i];
      mb.addBox(px * scale, py * scale, pz * scale, w * scale, h * scale, d * scale, {
        ...mat,
        rot: [rx, ry, rz],
      });
    }
    const girders: Array<[number, number, number, number, number, number, MaterialDef]> = [
      [0.14, 0.44, 0.12, 0.46, 0.55, -0.22, M.steel],
      [-0.2, 0.42, -0.06, -0.38, -0.45, 0.32, cargoRed],
      [0.04, 0.52, 0.22, 0.18, 0.24, -0.44, M.gunmetal],
      [-0.08, 0.48, -0.24, -0.26, 0.85, 0.18, cargoOchre],
    ];
    for (let i = 0; i < Math.min(girderCount, girders.length); i++) {
      const [gx, gy, gz, rx, ry, rz, mat] = girders[i];
      mb.addBox(gx * scale, gy * scale, gz * scale, 0.1 * scale, 0.1 * scale, 1.05 * scale, {
        ...mat,
        rot: [rx, ry, rz],
      });
    }
    if (withSparks) {
      mb.addBox(0.24 * scale, 0.46 * scale, 0.2 * scale, 0.08, 0.08, 0.08, weldSpark);
      mb.addBox(-0.22 * scale, 0.38 * scale, -0.14 * scale, 0.07, 0.07, 0.07, M.amberGlow);
    }
    return mb;
  };

  // 4-6. scrapPileSmall / scrapPileMedium / scrapPileLarge
  const scrapPileSmall = buildScrapPile(0.88, 2, false);
  const scrapPileMedium = buildScrapPile(1.22, 3, true);
  const scrapPileLarge = buildScrapPile(1.62, 4, true);

  // 7. crushedCarStack: 3 stacked flattened vehicle hulls (slate bottom, ochre middle, vermilion top)
  const crushedCarStack = new MeshBuilder();
  const addCrushedCar = (cy: number, ry: number, mat: MaterialDef): void => {
    const car = new MeshBuilder();
    car.addBox(0, 0, 0, 0.92, 0.24, 1.62, mat);
    car.addBox(0, 0.18, -0.08, 0.78, 0.16, 0.82, mat);
    car.addBox(0, 0.18, 0.16, 0.72, 0.12, 0.24, M.recess);
    car.addBox(0, -0.1, 0.52, 0.96, 0.08, 0.22, M.steel);
    car.addBox(0, -0.1, -0.52, 0.96, 0.08, 0.22, M.steel);
    crushedCarStack.merge(car, 0, cy, 0, 0, ry, 0);
  };
  addCrushedCar(0.16, 0.08, M.gunmetal);
  addCrushedCar(0.5, -0.14, cargoOchre);
  addCrushedCar(0.84, 0.12, cargoRed);

  // 8. landfillMound: Stepped terraced compacted waste mound topped with methane vent pipe
  const landfillMound = new MeshBuilder();
  landfillMound.addPrism(0, 0.18, 0, 7, 1.18, 1.38, 0.36, landfillSoil);
  landfillMound.addPrism(0, 0.52, 0, 7, 0.92, 1.12, 0.32, M.concrete);
  landfillMound.addPrism(0, 0.82, 0, 7, 0.64, 0.84, 0.28, landfillSoil);
  landfillMound.addPrism(0, 1.06, 0, 7, 0.36, 0.56, 0.22, M.gunmetal);
  landfillMound.addCylinder(0, 1.46, 0, 0.13, 0.15, 0.64, 6, M.steel);
  landfillMound.addCylinder(0, 1.78, 0, 0.19, 0.15, 0.12, 6, M.gunmetal);

  // 9. droneChargingPad (PASSABLE): Flat octagonal ferro-slate landing pad with glowing cyan ring & terminal
  const droneChargingPad = new MeshBuilder();
  droneChargingPad.addPrism(0, 0.07, 0, 8, 1.38, 1.48, 0.14, M.gunmetal);
  droneChargingPad.addPrism(0, 0.15, 0, 8, 1.18, 1.24, 0.03, M.steel);
  // 8-segment glowing cyan inductive charge ring on pad surface
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    droneChargingPad.addBox(Math.cos(a) * 0.72, 0.175, Math.sin(a) * 0.72, 0.52, 0.03, 0.12, {
      ...M.cyanGlow,
      rot: [0, -a + Math.PI * 0.5, 0],
    });
  }
  // Rear-right corner charging terminal pylon with stacked cyan status bars
  droneChargingPad.addBox(0.98, 0.54, -0.02, 0.42, 0.82, 0.48, M.steel);
  droneChargingPad.addBox(0.98, 0.98, -0.02, 0.34, 0.12, 0.38, M.gunmetal);
  for (const ly of [0.46, 0.62, 0.78]) {
    droneChargingPad.addBox(0.76, ly, -0.02, 0.04, 0.08, 0.24, M.cyanGlow);
  }

  return {
    gantryCrane: wrap('gantryCrane', gantryCrane),
    containerStack: wrap('containerStack', containerStack),
    magnetCrane: wrap('magnetCrane', magnetCrane),
    scrapPileSmall: wrap('scrapPileSmall', scrapPileSmall),
    scrapPileMedium: wrap('scrapPileMedium', scrapPileMedium),
    scrapPileLarge: wrap('scrapPileLarge', scrapPileLarge),
    crushedCarStack: wrap('crushedCarStack', crushedCarStack),
    landfillMound: wrap('landfillMound', landfillMound),
    droneChargingPad: wrap('droneChargingPad', droneChargingPad),
  };
}
