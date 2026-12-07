/**
 * Solarpunk Renewable Energy & Closed-Loop Water Prop Models (`src/assets/solarpunk/energyAndWater.ts`)
 * Modeled closely from Ref 04 (Energy & Water Sheet).
 *
 * Models (8):
 *   1. spHelixWindTurbine (1x1 — GPU spinPart == 2 vertical-axis Darrieus helical blades)
 *   2. spSolarSunflower (1x1 — 8-petal hexagonal iridescent teal-blue PV flower)
 *   3. spSolarCanopyArray (1x1 passable — arched timber-and-brass BIPV pergola over herb beds)
 *   4. spWaterwheelMill (2x2 — limestone aqueduct + GPU spinPart == 1 timber waterwheel)
 *   5. spRainCisternTower (1x1 — copper-verdigris conical rainwater funnel atop cedar barrel)
 *   6. spEarthenBatteryBank (1x1 — stepped rammed-earth terrace with 6 aquamarine battery cylinders)
 *   7. spBioswaleWeir (1x1 — stepped pale limestone waterfall cascade + reed shelves)
 *   8. spSolarRelayPylon (1x1 — sweeping S-curved Art Nouveau mast with twin solar-glass rings)
 */

import { SPIN_PART, type MeshBuilder as MeshBuilderType, type MeshVec3 } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../models.js';
import { SP_LIGHT_AQUA, SP_MAT, addSpArch, addSpPuff } from './botanyAndTerrain.js';

export const ENERGY_WATER_PROP_STATS: Record<string, Wave7CityPropStat> = {
  spHelixWindTurbine: { hp: 195, radius: 1.1, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  spSolarSunflower: { hp: 165, radius: 1.15, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  spSolarCanopyArray: {
    hp: 155,
    radius: 1.35,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spWaterwheelMill: { hp: 340, radius: 2.1, footprint: 2, explosive: false, kind: 'civic', nonBuilding: true },
  spRainCisternTower: { hp: 210, radius: 1.15, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  spEarthenBatteryBank: { hp: 220, radius: 1.4, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  spBioswaleWeir: { hp: 205, radius: 1.35, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  spSolarRelayPylon: { hp: 165, radius: 1.05, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
};

export const ENERGY_WATER_NON_BUILDING_PROP_TYPES: readonly string[] = Object.keys(ENERGY_WATER_PROP_STATS);

export const ENERGY_WATER_NON_SHADOW_PROP_TYPES: readonly string[] = [];

export const ENERGY_WATER_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  spEarthenBatteryBank: {
    r: SP_LIGHT_AQUA[0],
    g: SP_LIGHT_AQUA[1],
    b: SP_LIGHT_AQUA[2],
    rad: 10.0,
    y: 1.15,
    intensity: 0.78,
  },
  spSolarRelayPylon: {
    r: SP_LIGHT_AQUA[0],
    g: SP_LIGHT_AQUA[1],
    b: SP_LIGHT_AQUA[2],
    rad: 9.5,
    y: 2.75,
    intensity: 0.64,
  },
};

export function buildSolarpunkEnergyAndWaterProps({
  MeshBuilder,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // ==========================================================================
  // 1. spHelixWindTurbine (1x1 — Ref 04)
  // Fluted ivory pedestal + brass hub + 3 curved white vertical-axis Darrieus
  // helical blades spinning around local Y via GPU spinPart == 2 (SPIN_PART.RADAR_Y)!
  // ==========================================================================
  const spHelixWindTurbine = new MeshBuilder();
  // Pedestal base & gently fluted ivory shaft
  spHelixWindTurbine.addCylinder(0, 0.1, 0, 0.44, 0.5, 0.2, 10, SP_MAT.travertine);
  spHelixWindTurbine.addCylinder(0, 0.24, 0, 0.34, 0.4, 0.12, 10, SP_MAT.brass);
  spHelixWindTurbine.addCylinder(0, 0.78, 0, 0.24, 0.3, 0.96, 10, SP_MAT.ivory);
  spHelixWindTurbine.addCylinder(0, 1.32, 0, 0.3, 0.24, 0.16, 10, SP_MAT.ivory);
  spHelixWindTurbine.addCylinder(0, 1.46, 0, 0.22, 0.26, 0.14, 10, SP_MAT.brass);

  // Rotating vertical-axis helical rotor assembly (pivot at local XZ = (0, 0), spinPart == 2)
  const rotorStart = spHelixWindTurbine.vertexCount;
  spHelixWindTurbine.addCylinder(0, 2.48, 0, 0.085, 0.095, 2.02, 8, SP_MAT.brass);
  spHelixWindTurbine.addCylinder(0, 1.66, 0, 0.18, 0.18, 0.16, 8, SP_MAT.brassDark);
  spHelixWindTurbine.addCylinder(0, 3.28, 0, 0.16, 0.16, 0.14, 8, SP_MAT.brassDark);
  spHelixWindTurbine.addCone(0, 3.48, 0, 0.14, 0.24, 8, SP_MAT.brass);

  // 3 graceful Darrieus helical blades spiraling 135 deg around local Y
  for (let b = 0; b < 3; b++) {
    const baseAng = (b / 3) * Math.PI * 2;
    const endAng = baseAng + Math.PI * 0.75;
    // Lower & upper brass strut arms connecting central shaft to blade ends
    spHelixWindTurbine.addPipe(
      [
        [0, 1.66, 0],
        [Math.cos(baseAng) * 0.62, 1.62, Math.sin(baseAng) * 0.62],
      ],
      0.042,
      5,
      SP_MAT.brass
    );
    spHelixWindTurbine.addPipe(
      [
        [0, 3.28, 0],
        [Math.cos(endAng) * 0.62, 3.32, Math.sin(endAng) * 0.62],
      ],
      0.042,
      5,
      SP_MAT.brass
    );

    // Sweeping curved ivory blade ribbon constructed from angled airfoil segments
    const steps = 10;
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const tm = (t0 + t1) * 0.5;
      const a0 = baseAng + t0 * (endAng - baseAng);
      const a1 = baseAng + t1 * (endAng - baseAng);
      const am = (a0 + a1) * 0.5;
      // Gentle Darrieus bulge at mid-height
      const r0 = 0.62 + Math.sin(t0 * Math.PI) * 0.12;
      const r1 = 0.62 + Math.sin(t1 * Math.PI) * 0.12;
      const y0 = 1.56 + t0 * 1.82;
      const y1 = 1.56 + t1 * 1.82;
      const p0: MeshVec3 = [Math.cos(a0) * r0, y0, Math.sin(a0) * r0];
      const p1: MeshVec3 = [Math.cos(a1) * r1, y1, Math.sin(a1) * r1];
      const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
      const midX = (p0[0] + p1[0]) * 0.5;
      const midY = (p0[1] + p1[1]) * 0.5;
      const midZ = (p0[2] + p1[2]) * 0.5;
      const bladeW = 0.18 + Math.sin(tm * Math.PI) * 0.08;
      spHelixWindTurbine.addBox(midX, midY, midZ, bladeW, segLen * 1.12, 0.048, {
        ...SP_MAT.ivory,
        rot: [0.22, -am + Math.PI * 0.5, -0.34],
      });
    }
  }
  spHelixWindTurbine.markSpinRange(rotorStart, SPIN_PART.RADAR_Y, 0, 0);

  // ==========================================================================
  // 2. spSolarSunflower (1x1 — Ref 04)
  // Ivory-and-brass pedestal + angled 8-petal hexagonal iridescent teal-blue PV
  // flower with brass ribs!
  // ==========================================================================
  const spSolarSunflower = new MeshBuilder();
  // Stepped circular ivory & brass pedestal
  spSolarSunflower.addCylinder(0, 0.12, 0, 0.48, 0.54, 0.24, 10, SP_MAT.ivory);
  spSolarSunflower.addCylinder(0, 0.64, 0, 0.18, 0.24, 0.88, 10, SP_MAT.ivory);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    spSolarSunflower.addBox(Math.cos(a) * 0.24, 0.42, Math.sin(a) * 0.24, 0.06, 0.62, 0.12, {
      ...SP_MAT.brass,
      rot: [0, -a, 0],
    });
  }
  spSolarSunflower.addCylinder(0, 1.12, 0, 0.22, 0.2, 0.18, 8, SP_MAT.brass);

  // Angled 8-petal solar flower head (built locally in XY plane then merged tilted toward +Z)
  const flowerHead = new MeshBuilder();
  // Central brass solar hub & radial gimbal collar
  flowerHead.addCylinder(0, 0, 0, 0.24, 0.24, 0.16, 10, { axis: 'z', ...SP_MAT.brass });
  flowerHead.addCylinder(0, 0, 0.08, 0.15, 0.15, 0.08, 8, { axis: 'z', ...SP_MAT.brassDark });
  for (let p = 0; p < 8; p++) {
    const ang = (p / 8) * Math.PI * 2;
    const petal = new MeshBuilder();
    // Brass stem rib
    petal.addBox(0, 0.26, -0.02, 0.075, 0.34, 0.06, SP_MAT.brass);
    // Hexagonal brass petal frame
    petal.addPrism(0, 0.72, 0, 6, 0.34, 0.34, 0.055, {
      axis: 'z',
      aspectX: 0.72,
      aspectZ: 1.16,
      ...SP_MAT.brass,
    });
    // Iridescent teal-blue PV cell inset on front face
    petal.addPrism(0, 0.72, 0.026, 6, 0.29, 0.29, 0.032, {
      axis: 'z',
      aspectX: 0.7,
      aspectZ: 1.12,
      ...(p % 2 === 0 ? SP_MAT.solarGlass : SP_MAT.solarGlassDeep),
    });
    flowerHead.merge(petal, 0, 0, 0, 0, 0, ang);
  }
  spSolarSunflower.merge(flowerHead, 0, 1.72, 0.1, -0.46, 0, 0);

  // ==========================================================================
  // 3. spSolarCanopyArray (1x1 passable — Ref 04)
  // Elevated arched timber-and-brass pergola supporting translucent teal BIPV
  // solar glass over two low herb planter beds!
  // ==========================================================================
  const spSolarCanopyArray = new MeshBuilder();
  // Two low cedar herb planter beds along left & right edges (clear central walkway!)
  for (const sx of [-0.72, 0.72]) {
    spSolarCanopyArray.addBeveledBox(sx, 0.14, 0, 0.42, 0.24, 1.56, 0.025, SP_MAT.cedar);
    spSolarCanopyArray.addBox(sx, 0.26, 0, 0.34, 0.04, 1.44, SP_MAT.soil);
    for (let iz = -2; iz <= 2; iz++) {
      addSpPuff(
        spSolarCanopyArray,
        sx,
        0.34,
        iz * 0.28,
        0.13,
        0.1,
        0.13,
        5,
        iz % 2 === 0 ? SP_MAT.leafSun : SP_MAT.leafMid
      );
    }
  }
  // 3 graceful curved laminated-timber & brass pergola arches
  for (const tz of [-0.78, 0, 0.78]) {
    addSpArch(spSolarCanopyArray, 0, 0.04, tz, 2.02, 0.64, 0.055, SP_MAT.timberLight, {
      steps: 10,
      legHeight: 1.18,
    });
  }
  // Curved translucent teal BIPV solar-glass roof panels + longitudinal brass purlins
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const ang = (t - 0.5) * Math.PI * 0.76;
    const rx = Math.sin(ang) * 1.04;
    const ry = 1.2 + Math.cos(ang) * 0.68;
    spSolarCanopyArray.addBox(rx, ry, 0, 0.42, 0.055, 1.78, {
      ...(i % 2 === 0 ? SP_MAT.solarGlassLight : SP_MAT.solarGlass),
      rot: [0, 0, -ang * 0.9],
    });
  }
  for (const sx of [-0.94, 0, 0.94]) {
    const py = sx === 0 ? 1.9 : 1.42;
    spSolarCanopyArray.addBox(sx, py, 0, 0.06, 0.06, 1.84, SP_MAT.brass);
  }

  // ==========================================================================
  // 4. spWaterwheelMill (2x2 — Ref 04)
  // Carved limestone aqueduct arch with clear turquoise water trough & spinning
  // timber undershot waterwheel animated via GPU spinPart == 1 (around local Z)!
  // ==========================================================================
  const spWaterwheelMill = new MeshBuilder();
  // Lower carved limestone millrace channel running along X (passing under the wheel!)
  spWaterwheelMill.addBeveledBox(0, 0.14, 0, 3.55, 0.28, 1.38, 0.04, SP_MAT.travertineWarm);
  spWaterwheelMill.addBox(0, 0.34, 0.56, 3.5, 0.34, 0.24, SP_MAT.travertine);
  spWaterwheelMill.addBox(0, 0.34, -0.56, 3.5, 0.34, 0.24, SP_MAT.travertine);
  // Clear turquoise canal water inside lower trough + white-mint foam splash under wheel
  spWaterwheelMill.addBox(0, 0.35, 0, 3.42, 0.14, 0.88, SP_MAT.waterTurquoise);
  spWaterwheelMill.addBox(0.32, 0.44, 0, 0.78, 0.06, 0.82, SP_MAT.waterFoam);

  // Tall carved limestone aqueduct arch wall straddling the waterwheel along Z = -0.68
  spWaterwheelMill.addBeveledBox(-1.18, 1.42, -0.68, 0.78, 2.52, 0.88, 0.05, SP_MAT.travertine);
  spWaterwheelMill.addBeveledBox(1.18, 1.42, -0.68, 0.78, 2.52, 0.88, 0.05, SP_MAT.travertine);
  spWaterwheelMill.addBeveledBox(0, 2.46, -0.68, 3.16, 0.58, 0.84, 0.05, SP_MAT.travertine);
  addSpArch(spWaterwheelMill, 0, 1.12, -0.68, 1.72, 0.92, 0.12, SP_MAT.travertineWarm, { steps: 10 });
  // Elevated turquoise aqueduct channel flowing across the top lintel
  spWaterwheelMill.addBox(0, 2.78, -0.4, 3.16, 0.26, 0.18, SP_MAT.travertine);
  spWaterwheelMill.addBox(0, 2.78, -0.96, 3.16, 0.26, 0.18, SP_MAT.travertine);
  spWaterwheelMill.addBox(0, 2.76, -0.68, 3.08, 0.14, 0.44, SP_MAT.waterTurquoise);

  // Brass axle pillow blocks supporting the waterwheel shaft along Z
  const wheelY = 1.04;
  spWaterwheelMill.addBeveledBox(0, wheelY - 0.12, 0.54, 0.34, 0.44, 0.24, 0.03, SP_MAT.travertine);
  spWaterwheelMill.addCylinder(0, wheelY, -0.1, 0.12, 0.12, 1.32, 8, { axis: 'z', ...SP_MAT.brass });

  // Spinning timber undershot waterwheel (spinPart == 1 around local Z at hub (0, wheelY))
  const wheelStart = spWaterwheelMill.vertexCount;
  const wheelR = 0.84;
  // Brass center hub
  spWaterwheelMill.addCylinder(0, wheelY, 0, 0.22, 0.22, 0.74, 8, { axis: 'z', ...SP_MAT.brass });
  // 8 radial timber spokes + 12 outer rim segments & paddle buckets
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sx = Math.cos(a) * wheelR * 0.5;
    const sy = wheelY + Math.sin(a) * wheelR * 0.5;
    spWaterwheelMill.addBox(sx, sy, 0.24, wheelR, 0.085, 0.075, { ...SP_MAT.cedar, rot: [0, 0, a] });
    spWaterwheelMill.addBox(sx, sy, -0.24, wheelR, 0.085, 0.075, { ...SP_MAT.cedar, rot: [0, 0, a] });
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rx = Math.cos(a) * wheelR;
    const ry = wheelY + Math.sin(a) * wheelR;
    // Twin circular timber wheel rims
    spWaterwheelMill.addBox(rx, ry, 0.25, 0.14, 0.46, 0.08, { ...SP_MAT.cedarDark, rot: [0, 0, a] });
    spWaterwheelMill.addBox(rx, ry, -0.25, 0.14, 0.46, 0.08, { ...SP_MAT.cedarDark, rot: [0, 0, a] });
    // Paddle blade spanning between rims
    spWaterwheelMill.addBox(
      Math.cos(a) * (wheelR + 0.05),
      wheelY + Math.sin(a) * (wheelR + 0.05),
      0,
      0.26,
      0.06,
      0.56,
      {
        ...SP_MAT.timberLight,
        rot: [0, 0, a],
      }
    );
  }
  spWaterwheelMill.markSpinRange(wheelStart, SPIN_PART.TURBINE_Z, 0, wheelY);

  // ==========================================================================
  // 5. spRainCisternTower (1x1 — Ref 04)
  // Patinated copper-verdigris conical rainwater collector funnel atop a slatted
  // cedar stave storage cylinder!
  // ==========================================================================
  const spRainCisternTower = new MeshBuilder();
  spRainCisternTower.addCylinder(0, 0.09, 0, 0.78, 0.84, 0.18, 12, SP_MAT.travertineWarm);
  // Slatted cedar stave barrel tank
  spRainCisternTower.addCylinder(0, 0.74, 0, 0.68, 0.64, 1.16, 12, SP_MAT.cedar);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    spRainCisternTower.addBox(Math.cos(a) * 0.67, 0.74, Math.sin(a) * 0.67, 0.04, 1.16, 0.08, {
      ...SP_MAT.cedarDark,
      rot: [0, -a, 0],
    });
  }
  // 3 patinated brass barrel hoops
  for (const hy of [0.32, 0.74, 1.18]) {
    spRainCisternTower.addCylinder(0, hy, 0, 0.71, 0.71, 0.075, 12, SP_MAT.brass);
  }
  // Central downspout column & 3 brass funnel struts
  spRainCisternTower.addCylinder(0, 1.54, 0, 0.16, 0.18, 0.62, 8, SP_MAT.verdigris);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    spRainCisternTower.addPipe(
      [
        [Math.cos(a) * 0.54, 1.24, Math.sin(a) * 0.54],
        [Math.cos(a) * 0.24, 1.66, Math.sin(a) * 0.24],
      ],
      0.036,
      5,
      SP_MAT.brass
    );
  }
  // Inverted conical copper exterior + verdigris rainwater catchment funnel
  spRainCisternTower.addCylinder(0, 2.02, 0, 0.96, 0.22, 0.68, 12, SP_MAT.copper);
  spRainCisternTower.addCylinder(0, 2.28, 0, 0.92, 0.42, 0.22, 12, SP_MAT.verdigris);
  spRainCisternTower.addCylinder(0, 2.4, 0, 0.99, 0.99, 0.07, 12, SP_MAT.brass);
  // Radial brass filter ribs inside funnel
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    spRainCisternTower.addPipe(
      [
        [0, 2.22, 0],
        [Math.cos(a) * 0.94, 2.38, Math.sin(a) * 0.94],
      ],
      0.025,
      4,
      SP_MAT.brassDark
    );
  }

  // ==========================================================================
  // 6. spEarthenBatteryBank (1x1 — Ref 04)
  // Stepped terracotta rammed-earth terrace holding 6 brass-capped glowing
  // aquamarine thermal battery glass cylinders!
  // ==========================================================================
  const spEarthenBatteryBank = new MeshBuilder();
  // Lower & upper rounded rammed-earth stepped base
  spEarthenBatteryBank.addBeveledBox(0, 0.24, 0.16, 1.96, 0.48, 1.38, 0.08, SP_MAT.rammedEarth);
  spEarthenBatteryBank.addBeveledBox(0, 0.52, -0.3, 1.88, 0.44, 0.72, 0.07, SP_MAT.terracotta);
  // Subtle earthen strata accent band
  spEarthenBatteryBank.addBox(0, 0.24, 0.86, 1.72, 0.08, 0.04, SP_MAT.rammedEarthDark);
  // 6 brass-capped glowing aquamarine thermal battery glass cylinders (3 front low, 3 back high)
  const podCoords: ReadonlyArray<[number, number, number]> = [
    [-0.58, 0.46, 0.42],
    [0.0, 0.46, 0.42],
    [0.58, 0.46, 0.42],
    [-0.58, 0.72, -0.28],
    [0.0, 0.72, -0.28],
    [0.58, 0.72, -0.28],
  ];
  for (const [px, py, pz] of podCoords) {
    spEarthenBatteryBank.addCylinder(px, py + 0.06, pz, 0.18, 0.2, 0.12, 8, SP_MAT.brassDark);
    spEarthenBatteryBank.addCylinder(px, py + 0.52, pz, 0.155, 0.155, 0.82, 8, SP_MAT.aquaGlow);
    spEarthenBatteryBank.addCylinder(px, py + 0.98, pz, 0.175, 0.175, 0.12, 8, SP_MAT.brass);
    // Twin vertical brass guard ribs
    spEarthenBatteryBank.addBox(px - 0.16, py + 0.52, pz, 0.032, 0.84, 0.032, SP_MAT.brassDark);
    spEarthenBatteryBank.addBox(px + 0.16, py + 0.52, pz, 0.032, 0.84, 0.032, SP_MAT.brassDark);
  }

  // ==========================================================================
  // 7. spBioswaleWeir (1x1 — Ref 04)
  // Stepped pale limestone cascade basin with turquoise waterfall steps &
  // lush green reed planter shelves!
  // ==========================================================================
  const spBioswaleWeir = new MeshBuilder();
  // 3 stepped limestone basin terraces descending toward +Z
  const steps: ReadonlyArray<[number, number, number, number]> = [
    [-0.56, 0.44, 0.88, 0.72],
    [0.0, 0.28, 0.56, 0.74],
    [0.58, 0.14, 0.28, 0.78],
  ];
  for (let i = 0; i < steps.length; i++) {
    const [sz, cy, h, d] = steps[i];
    spBioswaleWeir.addBeveledBox(0, cy, sz, 1.88, h, d, 0.03, SP_MAT.travertine);
    // Turquoise water pool inset on each terrace
    spBioswaleWeir.addBox(0, h + 0.02, sz, 1.02, 0.06, d * 0.78, SP_MAT.waterTurquoise);
    // Falling waterfall curtain lip between tiers
    if (i < 2) {
      spBioswaleWeir.addBox(0, h - 0.14, sz + d * 0.48, 0.86, 0.34, 0.12, SP_MAT.waterFoam);
    }
    // Flanking green reed/moss planter shelves on left & right wings
    if (i < 2) {
      for (const sx of [-0.68, 0.68]) {
        spBioswaleWeir.addBox(sx, h + 0.06, sz, 0.38, 0.1, d * 0.72, SP_MAT.soil);
        addSpPuff(spBioswaleWeir, sx, h + 0.18, sz, 0.18, 0.14, 0.18, 5, i === 0 ? SP_MAT.leafMid : SP_MAT.leafSun);
        for (let r = -1; r <= 1; r++) {
          spBioswaleWeir.addCylinder(sx + r * 0.08, h + 0.32, sz + r * 0.05, 0.014, 0.02, 0.36, 4, SP_MAT.leafDeep);
        }
      }
    }
  }

  // ==========================================================================
  // 8. spSolarRelayPylon (1x1 — Ref 04)
  // Graceful sweeping S-curved Art Nouveau wood-and-brass energy mast topped
  // with twin floating turquoise solar-glass rings!
  // ==========================================================================
  const spSolarRelayPylon = new MeshBuilder();
  spSolarRelayPylon.addCylinder(0, 0.1, 0, 0.44, 0.52, 0.2, 8, SP_MAT.travertine);
  // Sweeping S-curved Art Nouveau cedar & brass spine
  spSolarRelayPylon.addPipe(
    [
      [0, 0.16, 0],
      [-0.18, 0.88, 0.08],
      [0.2, 1.78, -0.06],
      [0.14, 2.48, 0.0],
      [0.0, 2.98, 0.0],
    ],
    0.115,
    7,
    SP_MAT.cedar
  );
  spSolarRelayPylon.addPipe(
    [
      [0.1, 0.16, 0],
      [-0.08, 0.9, 0.08],
      [0.28, 1.78, -0.06],
      [0.22, 2.46, 0.0],
    ],
    0.048,
    5,
    SP_MAT.brass
  );
  // Central copper-wound induction spire at head
  spSolarRelayPylon.addCylinder(0, 2.74, 0, 0.16, 0.18, 0.78, 10, SP_MAT.copper);
  for (const ry of [2.46, 2.6, 2.74, 2.88, 3.02]) {
    spSolarRelayPylon.addCylinder(0, ry, 0, 0.19, 0.19, 0.035, 10, SP_MAT.brass);
  }
  spSolarRelayPylon.addCone(0, 3.24, 0, 0.16, 0.24, 8, SP_MAT.brass);
  // Twin floating turquoise solar-glass collector halos
  for (const [ry, rr] of [
    [2.54, 0.56],
    [2.96, 0.48],
  ]) {
    const haloPts: MeshVec3[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      haloPts.push([Math.cos(a) * rr, ry, Math.sin(a) * rr]);
    }
    spSolarRelayPylon.addPipe(haloPts, 0.072, 6, SP_MAT.aquaGlowSoft);
    // Thin brass inner rim
    spSolarRelayPylon.addPipe(
      haloPts.map(([hx, hy, hz]) => [hx * 0.86, hy, hz * 0.86]),
      0.025,
      4,
      SP_MAT.brass
    );
  }

  return {
    spHelixWindTurbine: wrap('spHelixWindTurbine', spHelixWindTurbine),
    spSolarSunflower: wrap('spSolarSunflower', spSolarSunflower),
    spSolarCanopyArray: wrap('spSolarCanopyArray', spSolarCanopyArray),
    spWaterwheelMill: wrap('spWaterwheelMill', spWaterwheelMill),
    spRainCisternTower: wrap('spRainCisternTower', spRainCisternTower),
    spEarthenBatteryBank: wrap('spEarthenBatteryBank', spEarthenBatteryBank),
    spBioswaleWeir: wrap('spBioswaleWeir', spBioswaleWeir),
    spSolarRelayPylon: wrap('spSolarRelayPylon', spSolarRelayPylon),
  };
}
