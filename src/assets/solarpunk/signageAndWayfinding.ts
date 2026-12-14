/**
 * Solarpunk Signage & Wayfinding Hardware Prop Models (`src/assets/solarpunk/signageAndWayfinding.ts`)
 * Modeled closely from Ref 05 (Botany, Transit & Street Sheet — bottom row).
 *
 * Models (5):
 *   1. spCivicMosaicArch (1x1 passable — ceramic mosaic & brass district arch with wide live signage mount)
 *   2. spBotanicalSignpost (1x1 passable — carved cedar & iron directional signpost)
 *   3. spSundialTotem (1x1 — travertine & brass plaza sundial monolith with live telemetry plaque)
 *   4. spNoticeBoard (1x1 passable — shaded cedar community bulletin board)
 *   5. spCanalMarkerPost (1x1 passable, non-shadow — patinated copper & stone waterway marker)
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat, Wave7SignageMount } from '../cityPropsWave7.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../models.js';
import { SP_LIGHT_AMBER, SP_MAT, addSpArch, addSpLantern, addSpPuff } from './botanyAndTerrain.js';

export const SIGNAGE_WAYFINDING_PROP_STATS: Record<string, Wave7CityPropStat> = {
  spCivicMosaicArch: {
    hp: 175,
    radius: 1.5,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spBotanicalSignpost: {
    hp: 90,
    radius: 0.9,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spSundialTotem: { hp: 220, radius: 1.05, footprint: 1, explosive: false, kind: 'civic', nonBuilding: true },
  spNoticeBoard: {
    hp: 105,
    radius: 1.05,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spCanalMarkerPost: {
    hp: 85,
    radius: 0.75,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
};

export const SIGNAGE_WAYFINDING_NON_BUILDING_PROP_TYPES: readonly string[] = Object.keys(SIGNAGE_WAYFINDING_PROP_STATS);

export const SIGNAGE_WAYFINDING_NON_SHADOW_PROP_TYPES: readonly string[] = ['spCanalMarkerPost'];

export const SIGNAGE_WAYFINDING_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  spCivicMosaicArch: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 11.5,
    y: 2.55,
    intensity: 0.82,
  },
  spBotanicalSignpost: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 8.5,
    y: 2.25,
    intensity: 0.62,
  },
  spSundialTotem: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 9.0,
    y: 1.55,
    intensity: 0.66,
  },
  spNoticeBoard: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 8.5,
    y: 1.65,
    intensity: 0.64,
  },
  spCanalMarkerPost: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 7.5,
    y: 1.68,
    intensity: 0.56,
  },
};

export const SIGNAGE_WAYFINDING_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  spCivicMosaicArch: [
    { x: 0, y: 2.66, z: 0.24, w: 1.64, h: 0.44, yaw: 0, slotType: 'billboard' },
    { x: 0, y: 2.66, z: -0.24, w: 1.64, h: 0.44, yaw: Math.PI, slotType: 'billboard' },
  ],
  spBotanicalSignpost: [{ x: 0.36, y: 1.88, z: 0.14, w: 0.96, h: 0.28, yaw: 0, slotType: 'highway' }],
  spSundialTotem: [{ x: 0, y: 1.32, z: 0.42, w: 0.56, h: 0.56, yaw: 0, slotType: 'monument' }],
  spNoticeBoard: [
    { x: 0, y: 1.24, z: 0.16, w: 1.24, h: 0.64, yaw: 0, slotType: 'billboard' },
    { x: 0, y: 1.24, z: -0.16, w: 1.24, h: 0.64, yaw: Math.PI, slotType: 'billboard' },
  ],
};

export function buildSolarpunkSignageAndWayfindingProps({
  MeshBuilder,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // ==========================================================================
  // 1. spCivicMosaicArch (1x1 passable — Ref 05)
  // Curved brass, limestone & colorful ceramic mosaic district archway with a
  // wide live civic marquee mount!
  // ==========================================================================
  const spCivicMosaicArch = new MeshBuilder();
  // Twin limestone & mosaic base piers (2.2u clear road width)
  for (const sx of [-1.26, 1.26]) {
    spCivicMosaicArch.addBeveledBox(sx, 0.16, 0, 0.52, 0.32, 0.56, 0.03, SP_MAT.travertineWarm);
    spCivicMosaicArch.addBeveledBox(sx, 1.02, 0, 0.38, 1.44, 0.42, 0.04, SP_MAT.travertine);
    // Colorful Art Nouveau ceramic mosaic inlay panels (teal, gold, coral)
    spCivicMosaicArch.addBox(sx, 0.72, 0.21, 0.22, 0.34, 0.04, SP_MAT.solarGlassLight);
    spCivicMosaicArch.addBox(sx, 1.12, 0.21, 0.22, 0.34, 0.04, SP_MAT.blossomGold);
    spCivicMosaicArch.addBox(sx, 1.48, 0.21, 0.22, 0.28, 0.04, SP_MAT.coralGlow);
    spCivicMosaicArch.addBox(sx, 1.02, -0.21, 0.22, 0.96, 0.04, SP_MAT.solarGlass);
  }
  // Sweeping semicircular limestone + brass outer crown arch
  addSpArch(spCivicMosaicArch, 0, 1.62, 0, 2.52, 1.12, 0.18, SP_MAT.travertine, { steps: 12 });
  addSpArch(spCivicMosaicArch, 0, 1.62, 0, 2.8, 1.28, 0.068, SP_MAT.brass, { steps: 12 });
  // Crown mosaic plaque backing frame for live signage mount
  spCivicMosaicArch.addBeveledBox(0, 2.66, 0, 1.82, 0.48, 0.38, 0.04, SP_MAT.brass);
  spCivicMosaicArch.addBox(0, 2.66, 0.2, 1.66, 0.38, 0.04, SP_MAT.canvas);
  spCivicMosaicArch.addBox(0, 2.66, -0.2, 1.66, 0.38, 0.04, SP_MAT.canvas);
  // Warm twin lanterns tucked beneath the arch shoulders
  addSpLantern(spCivicMosaicArch, -0.96, 1.84, 0, 0.085, true);
  addSpLantern(spCivicMosaicArch, 0.96, 1.84, 0, 0.085, true);

  // ==========================================================================
  // 2. spBotanicalSignpost (1x1 passable — Ref 05)
  // Carved cedar & verdigris-iron directional signpost with enameled wayfinding plaques!
  // ==========================================================================
  const spBotanicalSignpost = new MeshBuilder();
  spBotanicalSignpost.addBeveledBox(0, 0.14, 0, 0.46, 0.28, 0.46, 0.03, SP_MAT.travertineWarm);
  spBotanicalSignpost.addBeveledBox(0, 1.26, 0, 0.18, 2.08, 0.18, 0.025, SP_MAT.cedar);
  spBotanicalSignpost.addCone(0, 2.42, 0, 0.12, 0.22, 6, SP_MAT.brass);
  // Ornate wrought-verdigris botanical scroll bracket
  spBotanicalSignpost.addPipe(
    [
      [0, 1.56, 0],
      [0.32, 1.64, 0],
      [0.64, 1.72, 0],
    ],
    0.028,
    5,
    SP_MAT.verdigris
  );
  // Primary enameled directional plaque (carries live wayfinding mount on +Z)
  spBotanicalSignpost.addBeveledBox(0.36, 1.88, 0.06, 1.04, 0.34, 0.12, 0.02, SP_MAT.cedarDark);
  spBotanicalSignpost.addBox(0.36, 1.88, 0.12, 0.94, 0.26, 0.03, SP_MAT.canvas);
  // Secondary angled pointer blade pointing left (-X)
  spBotanicalSignpost.addBeveledBox(-0.42, 2.12, -0.02, 0.86, 0.24, 0.09, 0.02, {
    ...SP_MAT.timberLight,
    rot: [0, 0.22, 0],
  });
  // Small warm amber top guide lantern
  addSpLantern(spBotanicalSignpost, -0.34, 1.74, 0, 0.075, true);

  // ==========================================================================
  // 3. spSundialTotem (1x1 — Ref 05)
  // Sculpted pale travertine & brass civic plaza monolith with bronze sundial
  // gnomon & live square telemetry plaque!
  // ==========================================================================
  const spSundialTotem = new MeshBuilder();
  spSundialTotem.addBeveledBox(0, 0.14, 0, 1.18, 0.28, 1.18, 0.04, SP_MAT.travertineWarm);
  spSundialTotem.addBeveledBox(0, 0.38, 0, 0.96, 0.22, 0.96, 0.03, SP_MAT.travertine);
  // Tapered limestone obelisk / monolith shaft
  spSundialTotem.addPrism(0, 1.24, 0, 4, 0.44, 0.56, 1.54, {
    ...SP_MAT.travertine,
    angleOffset: Math.PI * 0.25,
  });
  // Top carved cornice cap & brass sundial dial plate
  spSundialTotem.addBeveledBox(0, 2.06, 0, 0.82, 0.14, 0.82, 0.03, SP_MAT.travertineWarm);
  spSundialTotem.addCylinder(0, 2.16, 0, 0.34, 0.36, 0.06, 10, SP_MAT.brass);
  // Angled bronze-brass sundial gnomon fin
  spSundialTotem.addBox(0, 2.38, 0.04, 0.045, 0.44, 0.38, {
    ...SP_MAT.brassDark,
    rot: [-0.42, 0, 0],
  });
  // Brass recessed frame on front (+Z) for live square botanical/solar telemetry plaque
  spSundialTotem.addBeveledBox(0, 1.32, 0.36, 0.66, 0.66, 0.1, 0.02, SP_MAT.brass);
  spSundialTotem.addBox(0, 1.32, 0.41, 0.54, 0.54, 0.02, SP_MAT.amberGlowSoft);

  // ==========================================================================
  // 4. spNoticeBoard (1x1 passable)
  // Shaded timber-roofed community bulletin board with planter base & warm eaves glow!
  // ==========================================================================
  const spNoticeBoard = new MeshBuilder();
  // Low stone planter base beneath the notice board
  spNoticeBoard.addBeveledBox(0, 0.14, 0, 1.48, 0.28, 0.56, 0.03, SP_MAT.travertineWarm);
  addSpPuff(spNoticeBoard, -0.44, 0.34, 0.14, 0.16, 0.11, 0.14, 5, SP_MAT.leafSun);
  addSpPuff(spNoticeBoard, 0.44, 0.34, 0.14, 0.16, 0.11, 0.14, 5, SP_MAT.leafMid);
  // Twin cedar timber posts
  for (const sx of [-0.74, 0.74]) {
    spNoticeBoard.addBox(sx, 1.04, 0, 0.12, 1.82, 0.12, SP_MAT.cedar);
  }
  // Framed community bulletin panel (+Z carries live news signage mount)
  spNoticeBoard.addBeveledBox(0, 1.24, 0, 1.38, 0.78, 0.22, 0.03, SP_MAT.cedarDark);
  spNoticeBoard.addBox(0, 1.24, 0.12, 1.24, 0.64, 0.04, SP_MAT.canvas);
  spNoticeBoard.addBox(0, 1.24, -0.12, 1.24, 0.64, 0.04, SP_MAT.timberLight);
  // Shaded pitched cedar & copper eaves roof + warm under-eave light strip
  spNoticeBoard.addBox(0, 1.96, 0.24, 1.78, 0.08, 0.56, { ...SP_MAT.terracotta, rot: [0.38, 0, 0] });
  spNoticeBoard.addBox(0, 1.96, -0.24, 1.78, 0.08, 0.56, { ...SP_MAT.terracotta, rot: [-0.38, 0, 0] });
  spNoticeBoard.addBox(0, 2.08, 0, 1.82, 0.08, 0.12, SP_MAT.brass);
  spNoticeBoard.addBox(0, 1.72, 0.18, 1.12, 0.05, 0.06, SP_MAT.amberGlow);

  // ==========================================================================
  // 5. spCanalMarkerPost (1x1 passable, non-shadow)
  // Patinated copper-verdigris & stone waterway crossing marker post!
  // ==========================================================================
  const spCanalMarkerPost = new MeshBuilder();
  spCanalMarkerPost.addCylinder(0, 0.14, 0, 0.28, 0.34, 0.28, 8, SP_MAT.travertine);
  spCanalMarkerPost.addCylinder(0, 0.88, 0, 0.12, 0.18, 1.24, 8, SP_MAT.verdigris);
  // Brass waterway elevation bands & warm amber beacon collar
  spCanalMarkerPost.addCylinder(0, 1.12, 0, 0.16, 0.16, 0.08, 8, SP_MAT.brass);
  spCanalMarkerPost.addCylinder(0, 1.62, 0, 0.135, 0.135, 0.24, 8, SP_MAT.amberGlow);
  spCanalMarkerPost.addCone(0, 1.88, 0, 0.18, 0.28, 8, SP_MAT.copper);
  // Directional brass compass vanes
  spCanalMarkerPost.addBox(0, 1.82, 0, 0.52, 0.05, 0.04, SP_MAT.brass);
  spCanalMarkerPost.addBox(0, 1.82, 0, 0.04, 0.05, 0.52, SP_MAT.brass);

  return {
    spCivicMosaicArch: wrap('spCivicMosaicArch', spCivicMosaicArch),
    spBotanicalSignpost: wrap('spBotanicalSignpost', spBotanicalSignpost),
    spSundialTotem: wrap('spSundialTotem', spSundialTotem),
    spNoticeBoard: wrap('spNoticeBoard', spNoticeBoard),
    spCanalMarkerPost: wrap('spCanalMarkerPost', spCanalMarkerPost),
  };
}
