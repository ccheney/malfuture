/**
 * Wave 7 Crossing Hardware Prop Family (#71).
 * Reference sheets: docs/references/ref_w7_crossing_hardware_{day,night}.png
 *
 * Props (6):
 *   - viaductPier (flared concrete buttress pier with Y-saddle & crossing-plate mount)
 *   - viaductDeck (passable elevated road deck with side trusses & deck lamps)
 *   - roofedTunnelPortal (passable louvered concrete tunnel portal with amber lamps & crossing-plate mount)
 *   - causewayCulvert (passable causeway deck with twin culvert pipes & 4 side lamps)
 *   - interchangeRamp (passable curved highway ramp deck with side parapets & under-truss)
 *   - reflectorPostRow (passable row of 5 chevron reflector bollards)
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { PALETTE } from '../palette.js';

export const CROSSING_HARDWARE_PASSABLE_PROP_TYPES: readonly string[] = [
  'viaductDeck',
  'roofedTunnelPortal',
  'causewayCulvert',
  'interchangeRamp',
  'reflectorPostRow',
];

export const CROSSING_HARDWARE_NON_SHADOW_PROP_TYPES: readonly string[] = [
  'viaductDeck',
  'causewayCulvert',
  'interchangeRamp',
  'reflectorPostRow',
];

export const CROSSING_HARDWARE_NON_BUILDING_PROP_TYPES: readonly string[] = [
  'viaductPier',
  'viaductDeck',
  'roofedTunnelPortal',
  'causewayCulvert',
  'interchangeRamp',
  'reflectorPostRow',
];

export const CROSSING_HARDWARE_COLORED_PROP_TYPES: readonly string[] = [];

export const CROSSING_HARDWARE_PROP_STATS: Record<string, Wave7CityPropStat> = {
  viaductPier: {
    hp: 360,
    radius: 1.45,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    nonBuilding: true,
  },
  viaductDeck: {
    hp: 310,
    radius: 1.85,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  roofedTunnelPortal: {
    hp: 380,
    radius: 2.05,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  causewayCulvert: {
    hp: 320,
    radius: 1.85,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  interchangeRamp: {
    hp: 260,
    radius: 1.75,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  reflectorPostRow: {
    hp: 90,
    radius: 0.95,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
};

export const CROSSING_HARDWARE_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  viaductDeck: { r: 1.0, g: 0.78, b: 0.36, rad: 12.0, y: 2.35, intensity: 0.85 },
  roofedTunnelPortal: { r: 1.0, g: 0.74, b: 0.28, rad: 11.5, y: 2.2, intensity: 0.82 },
  causewayCulvert: { r: 1.0, g: 0.78, b: 0.36, rad: 11.0, y: 2.3, intensity: 0.78 },
};

export function buildCrossingHardwareProps({
  MeshBuilder,
  M,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  const pierConcrete: MaterialDef = {
    color: PALETTE.terrain.concrete,
    specHatch: 0.06,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const deckConcrete: MaterialDef = {
    color: PALETTE.terrain.concreteLight,
    specHatch: 0.06,
    emissive: 0.0,
    factionMask: 0.0,
  };
  const deckLampAmber: MaterialDef = {
    color: PALETTE.factions.ironbloom.secondary,
    specHatch: 0.5,
    emissive: 1.35,
    factionMask: 0.0,
  };
  const plateCyan: MaterialDef = {
    color: PALETTE.vitrix.voltaicMid,
    specHatch: 0.7,
    emissive: 1.25,
    factionMask: 0.0,
  };

  const addDeckLamp = (mb: MeshBuilderType, x: number, y: number, z: number, inwardSign: number): void => {
    mb.addCylinder(x, y + 0.85, z, 0.045, 0.06, 1.7, 6, M.steel);
    mb.addBox(x + inwardSign * 0.22, y + 1.68, z, 0.46, 0.06, 0.08, M.gunmetal);
    mb.addBox(x + inwardSign * 0.36, y + 1.62, z, 0.18, 0.06, 0.12, deckLampAmber);
  };

  // 1. viaductPier: Flared concrete buttress column with Y-saddle cap & crossing-plate marker
  const viaductPier = new MeshBuilder();
  viaductPier.addPrism(0, 0.2, 0, 8, 0.85, 1.02, 0.4, pierConcrete);
  viaductPier.addBox(0, 1.25, 0, 0.88, 1.78, 0.74, deckConcrete);
  // Splayed buttress ribs
  for (const sx of [-0.52, 0.52]) {
    viaductPier.addBox(sx, 1.02, 0, 0.26, 1.48, 0.84, { ...pierConcrete, rot: [0, 0, sx * -0.14] });
  }
  // Flared V/Y saddle crown
  viaductPier.addBox(-0.56, 2.34, 0, 0.46, 0.64, 0.76, { ...deckConcrete, rot: [0, 0, 0.44] });
  viaductPier.addBox(0.56, 2.34, 0, 0.46, 0.64, 0.76, { ...deckConcrete, rot: [0, 0, -0.44] });
  viaductPier.addBox(0, 2.66, 0, 2.25, 0.26, 0.86, M.gunmetal);
  // Crossing-plate sign mount frame on pier front shaft
  viaductPier.addBox(0, 1.5, 0.39, 0.72, 0.38, 0.06, M.steel);
  viaductPier.addBox(0, 1.5, 0.43, 0.58, 0.26, 0.03, plateCyan);

  // 2. viaductDeck: Passable elevated road deck span with side trusses, flush deck & overhead lamps
  const viaductDeck = new MeshBuilder();
  // Flush driving apron so ground units cross cleanly at terrain deckH
  viaductDeck.addBox(0, 0.02, 0, 2.86, 0.04, 3.6, M.asphalt);
  for (const lz of [-1.15, 0, 1.15]) {
    viaductDeck.addBox(0, 0.045, lz, 0.1, 0.02, 0.55, M.chalk);
  }
  for (const sx of [-1.62, 1.62]) {
    // Raised concrete parapet curbs & under-deck steel truss beams
    viaductDeck.addBox(sx, 0.24, 0, 0.28, 0.44, 3.6, deckConcrete);
    viaductDeck.addBox(sx, -0.42, 0, 0.22, 0.24, 3.6, M.steel);
    viaductDeck.addBox(sx, -0.16, -0.95, 0.14, 0.48, 0.12, { ...M.gunmetal, rot: [0.55, 0, 0] });
    viaductDeck.addBox(sx, -0.16, 0, 0.14, 0.48, 0.12, { ...M.gunmetal, rot: [-0.55, 0, 0] });
    viaductDeck.addBox(sx, -0.16, 0.95, 0.14, 0.48, 0.12, { ...M.gunmetal, rot: [0.55, 0, 0] });
    const inward = sx < 0 ? 1 : -1;
    addDeckLamp(viaductDeck, sx, 0.46, -1.15, inward);
    addDeckLamp(viaductDeck, sx, 0.46, 1.15, inward);
  }
  // Crossing-plate sign mount on outer parapet
  viaductDeck.addBox(1.78, 0.3, 0, 0.06, 0.28, 1.32, M.steel);

  // 3. roofedTunnelPortal: Passable louvered armored concrete tunnel portal with amber sconces & sign mount
  const roofedTunnelPortal = new MeshBuilder();
  for (const sx of [-1.84, 1.84]) {
    roofedTunnelPortal.addBox(sx, 1.1, 0, 0.68, 2.2, 2.05, pierConcrete);
    // Sloped outer buttress cheek
    roofedTunnelPortal.addBox(sx + Math.sign(sx) * 0.42, 0.72, 0, 0.42, 1.44, 1.95, {
      ...deckConcrete,
      rot: [0, 0, Math.sign(sx) * 0.34],
    });
    // Amber portal sconce lamp on front cheek
    roofedTunnelPortal.addBox(sx - Math.sign(sx) * 0.24, 1.38, 1.05, 0.18, 0.32, 0.14, deckLampAmber);
  }
  // Overhead sloped roof & louvered exhaust housing
  roofedTunnelPortal.addBox(0, 2.38, 0, 4.38, 0.46, 2.15, deckConcrete);
  roofedTunnelPortal.addBox(0, 2.84, -0.12, 3.65, 0.54, 1.56, { ...pierConcrete, rot: [-0.24, 0, 0] });
  for (const gx of [-0.9, 0.9]) {
    roofedTunnelPortal.addBox(gx, 2.86, 0.44, 1.32, 0.42, 0.16, { ...M.recess, rot: [-0.24, 0, 0] });
    roofedTunnelPortal.addBox(gx, 2.94, 0.48, 1.24, 0.08, 0.12, M.gunmetal);
    roofedTunnelPortal.addBox(gx, 2.74, 0.52, 1.24, 0.08, 0.12, M.gunmetal);
  }
  // Crossing-plate sign mount & warm interior portal ceiling spill
  roofedTunnelPortal.addBox(0, 2.22, 1.1, 2.22, 0.42, 0.1, M.steel);
  roofedTunnelPortal.addBox(0, 2.22, 1.16, 2.04, 0.26, 0.04, plateCyan);
  roofedTunnelPortal.addBox(0, 2.12, 0, 2.75, 0.06, 1.65, deckLampAmber);

  // 4. causewayCulvert: Passable causeway deck with twin under-deck culvert pipes & 4 side lamps
  const causewayCulvert = new MeshBuilder();
  causewayCulvert.addBox(0, 0.02, 0, 2.95, 0.04, 3.2, M.asphalt);
  for (const sx of [-1.72, 1.72]) {
    causewayCulvert.addBox(sx, 0.18, 0, 0.38, 0.36, 3.2, deckConcrete);
    causewayCulvert.addBox(sx + Math.sign(sx) * 0.26, -0.16, 0, 0.46, 0.62, 2.7, {
      ...pierConcrete,
      rot: [0, 0, Math.sign(sx) * 0.38],
    });
    // Twin protruding circular culvert pipe mouths under each causeway side
    for (const pz of [-0.52, 0.52]) {
      causewayCulvert.addCylinder(sx + Math.sign(sx) * 0.14, -0.2, pz, 0.36, 0.36, 0.72, 8, {
        ...M.gunmetal,
        axis: 'x',
      });
      causewayCulvert.addCylinder(sx + Math.sign(sx) * 0.48, -0.2, pz, 0.26, 0.26, 0.08, 8, {
        ...M.recess,
        axis: 'x',
      });
    }
    const inward = sx < 0 ? 1 : -1;
    addDeckLamp(causewayCulvert, sx, 0.36, -1.05, inward);
    addDeckLamp(causewayCulvert, sx, 0.36, 1.05, inward);
  }
  causewayCulvert.addBox(1.88, 0.92, 0, 0.08, 0.28, 0.92, M.steel);

  // 5. interchangeRamp: Passable curved highway ramp apron with side parapets & under-truss
  const interchangeRamp = new MeshBuilder();
  const rampSegs = [
    { x: -0.92, z: -0.85, yaw: -0.52 },
    { x: 0, z: 0, yaw: 0 },
    { x: 0.92, z: 0.85, yaw: -0.52 },
  ];
  for (const seg of rampSegs) {
    const sub = new MeshBuilder();
    sub.addBox(0, 0.02, 0, 2.25, 0.04, 1.55, M.asphalt);
    sub.addBox(0, 0.045, 0, 0.08, 0.02, 0.65, M.chalk);
    sub.addBox(-1.22, 0.22, 0, 0.22, 0.4, 1.58, deckConcrete);
    sub.addBox(1.22, 0.22, 0, 0.22, 0.4, 1.58, deckConcrete);
    sub.addBox(-1.18, -0.28, 0, 0.18, 0.22, 1.52, M.steel);
    sub.addBox(1.18, -0.28, 0, 0.18, 0.22, 1.52, M.steel);
    interchangeRamp.merge(sub, seg.x, 0, seg.z, 0, seg.yaw, 0);
  }

  // 6. reflectorPostRow: Passable row of 5 low chevron reflector bollards (NON_SHADOW)
  const seqStrobeAmber: MaterialDef = { ...deckLampAmber, blinkMode: 2 };
  const seqStrobeRed: MaterialDef = { ...M.redNeon, blinkMode: 2 };
  const reflectorPostRow = new MeshBuilder();
  for (let i = 0; i < 5; i++) {
    const pz = -1.2 + i * 0.6;
    reflectorPostRow.addBox(0, 0.08, pz, 0.24, 0.16, 0.2, pierConcrete);
    reflectorPostRow.addBox(0, 0.36, pz, 0.14, 0.44, 0.12, M.gunmetal);
    reflectorPostRow.addBox(0.08, 0.4, pz, 0.03, 0.24, 0.09, i >= 3 ? seqStrobeRed : seqStrobeAmber);
    reflectorPostRow.addBox(-0.08, 0.4, pz, 0.03, 0.24, 0.09, i >= 3 ? seqStrobeRed : seqStrobeAmber);
  }

  return {
    viaductPier: wrap('viaductPier', viaductPier),
    viaductDeck: wrap('viaductDeck', viaductDeck),
    roofedTunnelPortal: wrap('roofedTunnelPortal', roofedTunnelPortal),
    causewayCulvert: wrap('causewayCulvert', causewayCulvert),
    interchangeRamp: wrap('interchangeRamp', interchangeRamp),
    reflectorPostRow: wrap('reflectorPostRow', reflectorPostRow),
  };
}
