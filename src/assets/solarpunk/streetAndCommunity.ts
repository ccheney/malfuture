/**
 * Solarpunk Community Street Life & Furniture Prop Models (`src/assets/solarpunk/streetAndCommunity.ts`)
 * Modeled closely from Ref 05 (Botany, Transit & Street Sheet) and Ref 02 (Twilight).
 *
 * Models (8):
 *   1. spArtNouveauLamp (1x1 passable — curved verdigris-iron tulip lamp with warm amber glow)
 *   2. spPergolaBench (1x1 passable, non-shadow — curved timber bench with terracotta planters)
 *   3. spSolarCargoTrike (1x1 passable, non-shadow — cute 3-wheeled wooden solar cargo cart)
 *   4. spToolShareKiosk (1x1 — timber & glass neighborhood repair/seed booth)
 *   5. spAmphoraPlanters (1x1 passable, non-shadow — terracotta amphorae, baskets & potted ferns)
 *   6. spWindChimeTotem (1x1 passable, non-shadow — brass & bamboo kinetic wind spire)
 *   7. spStoneFountain (1x1 — circular travertine basin with clear turquoise water & brass spout)
 *   8. spSolarBollardRow (1x1 passable, non-shadow — low stone & copper path bollards with warm glow)
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../models.js';
import { SP_LIGHT_AMBER, SP_MAT, addSpLantern, addSpPuff } from './botanyAndTerrain.js';

export const STREET_COMMUNITY_PROP_STATS: Record<string, Wave7CityPropStat> = {
  spArtNouveauLamp: {
    hp: 75,
    radius: 0.75,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spPergolaBench: {
    hp: 80,
    radius: 0.9,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spSolarCargoTrike: {
    hp: 95,
    radius: 0.95,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spToolShareKiosk: { hp: 165, radius: 1.25, footprint: 1, explosive: false, kind: 'civic', nonBuilding: true },
  spAmphoraPlanters: {
    hp: 65,
    radius: 0.85,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spWindChimeTotem: {
    hp: 70,
    radius: 0.75,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spStoneFountain: { hp: 230, radius: 1.35, footprint: 1, explosive: false, kind: 'civic', nonBuilding: true },
  spSolarBollardRow: {
    hp: 60,
    radius: 0.85,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
};

export const STREET_COMMUNITY_NON_BUILDING_PROP_TYPES: readonly string[] = Object.keys(STREET_COMMUNITY_PROP_STATS);

export const STREET_COMMUNITY_NON_SHADOW_PROP_TYPES: readonly string[] = [
  'spPergolaBench',
  'spSolarCargoTrike',
  'spAmphoraPlanters',
  'spWindChimeTotem',
  'spSolarBollardRow',
];

export const STREET_COMMUNITY_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  spArtNouveauLamp: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 11.5,
    y: 2.1,
    intensity: 0.92,
  },
  spToolShareKiosk: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 9.0,
    y: 1.35,
    intensity: 0.65,
  },
  spSolarBollardRow: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 7.5,
    y: 0.48,
    intensity: 0.48,
  },
};

export function buildSolarpunkStreetAndCommunityProps({
  MeshBuilder,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // ==========================================================================
  // 1. spArtNouveauLamp (1x1 passable — Ref 02 & Ref 05)
  // Slender curved verdigris-iron tulip streetlamp with warm amber glow!
  // ==========================================================================
  const spArtNouveauLamp = new MeshBuilder();
  // Fluted cast-verdigris botanical base
  spArtNouveauLamp.addCylinder(0, 0.08, 0, 0.22, 0.28, 0.16, 8, SP_MAT.verdigrisDark);
  spArtNouveauLamp.addCylinder(0, 0.26, 0, 0.12, 0.2, 0.24, 8, SP_MAT.verdigris);
  // Graceful whiplash curved stem rising & curling over into a shepherd's crook
  spArtNouveauLamp.addPipe(
    [
      [0, 0.34, 0],
      [0.02, 0.98, -0.06],
      [-0.02, 1.66, -0.08],
      [0, 2.26, 0.02],
      [0, 2.42, 0.26],
      [0, 2.26, 0.44],
      [0, 2.1, 0.44],
    ],
    0.048,
    7,
    SP_MAT.verdigris
  );
  // Subtle brass collar accents along stem
  spArtNouveauLamp.addCylinder(0.01, 1.02, -0.06, 0.068, 0.068, 0.07, 6, SP_MAT.brass);
  // Hanging warm honey-amber tulip-glass solar lantern
  addSpLantern(spArtNouveauLamp, 0, 1.92, 0.44, 0.145, true);

  // ==========================================================================
  // 2. spPergolaBench (1x1 passable — Ref 05)
  // Gently curved slatted cedar timber bench flanked by terracotta flower urns!
  // ==========================================================================
  const spPergolaBench = new MeshBuilder();
  const slatSegs = 5;
  for (let i = 0; i < slatSegs; i++) {
    const u = (i / (slatSegs - 1)) * 2 - 1; // -1..1
    const ang = u * 0.38;
    const bx = Math.sin(ang) * 1.45;
    const bz = -0.32 + Math.cos(ang) * 0.36;
    // Seat & slatted backrest
    spPergolaBench.addBox(bx, 0.36, bz, 0.28, 0.06, 0.36, { ...SP_MAT.timberLight, rot: [0, -ang, 0] });
    spPergolaBench.addBox(bx, 0.62, bz - 0.15, 0.28, 0.36, 0.06, {
      ...SP_MAT.cedar,
      rot: [-0.14, -ang, 0],
    });
    if (i === 0 || i === 2 || i === 4) {
      spPergolaBench.addBox(bx, 0.18, bz, 0.08, 0.34, 0.3, { ...SP_MAT.cedarDark, rot: [0, -ang, 0] });
    }
  }
  // Flanking terracotta urn planters with soft greenery
  for (const sx of [-0.82, 0.82]) {
    addSpPuff(spPergolaBench, sx, 0.32, -0.04, 0.21, 0.26, 0.21, 7, SP_MAT.terracotta);
    spPergolaBench.addCylinder(sx, 0.56, -0.04, 0.16, 0.13, 0.1, 7, SP_MAT.terracottaDark);
    addSpPuff(spPergolaBench, sx, 0.68, -0.04, 0.18, 0.14, 0.18, 5, SP_MAT.leafSun);
  }

  // ==========================================================================
  // 3. spSolarCargoTrike (1x1 passable — Ref 05)
  // Cute three-wheeled wooden solar e-cargo cart parked beside markets!
  // ==========================================================================
  const spSolarCargoTrike = new MeshBuilder();
  // Front bicycle wheel (+Z) & twin rear cargo wheels (-Z)
  spSolarCargoTrike.addCylinder(0, 0.24, 0.64, 0.22, 0.22, 0.07, 10, { axis: 'x', ...SP_MAT.recess });
  spSolarCargoTrike.addCylinder(0, 0.24, 0.64, 0.14, 0.14, 0.08, 8, { axis: 'x', ...SP_MAT.brass });
  for (const sx of [-0.42, 0.42]) {
    spSolarCargoTrike.addCylinder(sx, 0.24, -0.34, 0.22, 0.22, 0.08, 10, { axis: 'x', ...SP_MAT.recess });
    spSolarCargoTrike.addCylinder(sx, 0.24, -0.34, 0.14, 0.14, 0.09, 8, { axis: 'x', ...SP_MAT.brass });
  }
  // Verdigris bicycle frame, fork & curved handlebars
  spSolarCargoTrike.addPipe(
    [
      [0, 0.24, 0.64],
      [0, 0.68, 0.44],
      [0, 0.32, 0.12],
      [0, 0.28, -0.34],
    ],
    0.036,
    5,
    SP_MAT.verdigris
  );
  spSolarCargoTrike.addCylinder(0, 0.72, 0.42, 0.025, 0.025, 0.56, 5, { axis: 'x', ...SP_MAT.verdigrisDark });
  // Saddle seat
  spSolarCargoTrike.addBox(0, 0.66, 0.18, 0.14, 0.06, 0.2, SP_MAT.cedarDark);
  // Slatted cedar rear cargo box filled with warm market goods
  spSolarCargoTrike.addBeveledBox(0, 0.48, -0.32, 0.76, 0.46, 0.78, 0.03, SP_MAT.cedar);
  spSolarCargoTrike.addBox(0, 0.72, -0.32, 0.66, 0.08, 0.68, SP_MAT.timberLight);
  spSolarCargoTrike.addBox(-0.16, 0.78, -0.26, 0.26, 0.12, 0.28, SP_MAT.leafSun);
  spSolarCargoTrike.addBox(0.16, 0.78, -0.38, 0.26, 0.12, 0.28, SP_MAT.blossomGold);
  // 4 slim brass canopy posts supporting an overhead angled solar-panel roof!
  for (const sx of [-0.34, 0.34]) {
    for (const sz of [-0.66, 0.02]) {
      spSolarCargoTrike.addCylinder(sx, 0.98, sz, 0.022, 0.024, 0.62, 5, SP_MAT.brass);
    }
  }
  spSolarCargoTrike.addBeveledBox(0, 1.3, -0.3, 0.86, 0.06, 0.96, 0.02, {
    ...SP_MAT.brass,
    rot: [-0.08, 0, 0],
  });
  spSolarCargoTrike.addBox(0, 1.33, -0.3, 0.76, 0.04, 0.86, {
    ...SP_MAT.solarGlass,
    rot: [-0.08, 0, 0],
  });

  // ==========================================================================
  // 4. spToolShareKiosk (1x1)
  // Small timber-and-glass neighborhood repair & seed-exchange booth!
  // ==========================================================================
  const spToolShareKiosk = new MeshBuilder();
  spToolShareKiosk.addBeveledBox(0, 0.1, 0, 1.66, 0.2, 1.36, 0.03, SP_MAT.travertineWarm);
  // Cedar lower booth counter & glazed illuminated upper showcase
  spToolShareKiosk.addBeveledBox(0, 0.56, -0.06, 1.36, 0.76, 0.94, 0.04, SP_MAT.cedar);
  spToolShareKiosk.addBox(0, 1.24, -0.06, 1.24, 0.64, 0.84, SP_MAT.amberGlowSoft);
  // Timber corner columns & counter ledge
  for (const sx of [-0.66, 0.66]) {
    for (const sz of [-0.5, 0.38]) {
      spToolShareKiosk.addBox(sx, 0.94, sz, 0.12, 1.54, 0.12, SP_MAT.timberLight);
    }
  }
  spToolShareKiosk.addBeveledBox(0, 0.94, 0.48, 1.44, 0.09, 0.32, 0.02, SP_MAT.timberLight);
  // Seed/tool exchange boxes on counter
  spToolShareKiosk.addBox(-0.36, 1.04, 0.48, 0.28, 0.14, 0.22, SP_MAT.terracotta);
  spToolShareKiosk.addBox(0.32, 1.04, 0.48, 0.32, 0.14, 0.22, SP_MAT.verdigris);
  // Overhanging pitched copper & solar-tile roof
  spToolShareKiosk.addBox(0, 1.76, -0.02, 1.78, 0.1, 1.38, { ...SP_MAT.solarGlass, rot: [0.16, 0, 0] });
  spToolShareKiosk.addBox(0, 1.84, -0.02, 1.82, 0.06, 0.18, SP_MAT.copper);

  // ==========================================================================
  // 5. spAmphoraPlanters (1x1 passable — Ref 05)
  // Cluster of warm terracotta rainwater amphorae, woven basket & potted fern!
  // ==========================================================================
  const spAmphoraPlanters = new MeshBuilder();
  const addAmphora = (ax: number, az: number, scale: number, matBody = SP_MAT.terracotta): void => {
    addSpPuff(spAmphoraPlanters, ax, 0.34 * scale, az, 0.22 * scale, 0.32 * scale, 0.22 * scale, 8, matBody);
    spAmphoraPlanters.addCylinder(
      ax,
      0.66 * scale,
      az,
      0.13 * scale,
      0.1 * scale,
      0.18 * scale,
      8,
      SP_MAT.terracottaDark
    );
    spAmphoraPlanters.addCylinder(ax, 0.76 * scale, az, 0.16 * scale, 0.15 * scale, 0.06 * scale, 8, matBody);
    // Twin amphora ear handles
    for (const sx of [-1, 1]) {
      spAmphoraPlanters.addBox(
        ax + sx * 0.18 * scale,
        0.54 * scale,
        az,
        0.06 * scale,
        0.22 * scale,
        0.05 * scale,
        SP_MAT.terracottaDark
      );
    }
  };
  addAmphora(-0.32, -0.14, 1.05, SP_MAT.terracotta);
  addAmphora(0.34, -0.18, 0.82, SP_MAT.rammedEarth);
  // Wide potted terracotta planter with lush fern fronds
  spAmphoraPlanters.addCylinder(0.06, 0.2, 0.32, 0.26, 0.2, 0.4, 8, SP_MAT.terracotta);
  addSpPuff(spAmphoraPlanters, 0.06, 0.48, 0.32, 0.3, 0.2, 0.28, 6, SP_MAT.leafSun);
  // Woven timber produce basket
  spAmphoraPlanters.addCylinder(-0.36, 0.14, 0.34, 0.22, 0.18, 0.28, 7, SP_MAT.timberLight);
  addSpPuff(spAmphoraPlanters, -0.36, 0.3, 0.34, 0.18, 0.1, 0.18, 5, SP_MAT.blossomGold);

  // ==========================================================================
  // 6. spWindChimeTotem (1x1 passable)
  // Sculptural brass-and-bamboo kinetic wind spire!
  // ==========================================================================
  const spWindChimeTotem = new MeshBuilder();
  spWindChimeTotem.addCylinder(0, 0.1, 0, 0.36, 0.44, 0.2, 8, SP_MAT.travertine);
  // Graceful slightly bowed bamboo & brass twin masts
  spWindChimeTotem.addPipe(
    [
      [-0.08, 0.16, 0],
      [-0.14, 1.12, 0.05],
      [0.0, 2.28, 0],
    ],
    0.052,
    6,
    SP_MAT.bambooGreen
  );
  spWindChimeTotem.addPipe(
    [
      [0.08, 0.16, 0],
      [0.14, 1.08, -0.05],
      [0.0, 2.28, 0],
    ],
    0.042,
    6,
    SP_MAT.timberLight
  );
  // Crown brass hoop ring & spire finial
  spWindChimeTotem.addCylinder(0, 2.18, 0, 0.36, 0.36, 0.06, 10, SP_MAT.brass);
  spWindChimeTotem.addCone(0, 2.48, 0, 0.1, 0.34, 6, SP_MAT.brass);
  // 5 suspended staggered gleaming brass & copper chime tubes
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const len = 0.56 + (i % 3) * 0.18;
    spWindChimeTotem.addCylinder(
      Math.cos(a) * 0.24,
      2.12 - len * 0.5,
      Math.sin(a) * 0.24,
      0.028,
      0.028,
      len,
      6,
      i % 2 === 0 ? SP_MAT.brass : SP_MAT.copper
    );
  }

  // ==========================================================================
  // 7. spStoneFountain (1x1 — Ref 05)
  // Circular travertine drinking basin with clear bubbling turquoise water &
  // curved patinated brass gooseneck spout!
  // ==========================================================================
  const spStoneFountain = new MeshBuilder();
  // Stepped circular travertine basin rim
  spStoneFountain.addCylinder(0, 0.08, 0, 1.12, 1.18, 0.16, 14, SP_MAT.travertineWarm);
  spStoneFountain.addCylinder(0, 0.32, 0, 1.04, 0.98, 0.42, 14, SP_MAT.travertine);
  // Raised carved outer lip segments so the basin reads as genuinely recessed
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    spStoneFountain.addBox(Math.cos(a) * 0.96, 0.56, Math.sin(a) * 0.96, 0.18, 0.16, 0.52, {
      ...SP_MAT.travertine,
      rot: [0, -a, 0],
    });
  }
  // Clear turquoise water surface & foaming splash center
  spStoneFountain.addCylinder(0, 0.5, 0, 0.92, 0.92, 0.08, 14, SP_MAT.waterTurquoise);
  spStoneFountain.addCylinder(0.18, 0.55, 0, 0.26, 0.3, 0.04, 10, SP_MAT.waterFoam);
  // Curved brass gooseneck spout rising from rear edge + shimmering falling stream
  spStoneFountain.addPipe(
    [
      [0.86, 0.54, 0],
      [0.86, 1.18, 0],
      [0.64, 1.38, 0],
      [0.32, 1.34, 0],
      [0.2, 1.18, 0],
    ],
    0.055,
    7,
    SP_MAT.brass
  );
  spStoneFountain.addCylinder(0.2, 0.84, 0, 0.042, 0.068, 0.64, 6, SP_MAT.waterFoam);

  // ==========================================================================
  // 8. spSolarBollardRow (1x1 passable)
  // Row of 3 low carved travertine & copper path bollards with warm solar glow!
  // ==========================================================================
  const spSolarBollardRow = new MeshBuilder();
  for (const bx of [-0.68, 0, 0.68]) {
    spSolarBollardRow.addCylinder(bx, 0.08, 0, 0.16, 0.19, 0.16, 8, SP_MAT.travertineWarm);
    spSolarBollardRow.addCylinder(bx, 0.28, 0, 0.125, 0.14, 0.28, 8, SP_MAT.travertine);
    spSolarBollardRow.addCylinder(bx, 0.48, 0, 0.115, 0.115, 0.12, 8, SP_MAT.amberGlowSoft);
    spSolarBollardRow.addCone(bx, 0.6, 0, 0.145, 0.12, 8, SP_MAT.copper);
  }

  return {
    spArtNouveauLamp: wrap('spArtNouveauLamp', spArtNouveauLamp),
    spPergolaBench: wrap('spPergolaBench', spPergolaBench),
    spSolarCargoTrike: wrap('spSolarCargoTrike', spSolarCargoTrike),
    spToolShareKiosk: wrap('spToolShareKiosk', spToolShareKiosk),
    spAmphoraPlanters: wrap('spAmphoraPlanters', spAmphoraPlanters),
    spWindChimeTotem: wrap('spWindChimeTotem', spWindChimeTotem),
    spStoneFountain: wrap('spStoneFountain', spStoneFountain),
    spSolarBollardRow: wrap('spSolarBollardRow', spSolarBollardRow),
  };
}
