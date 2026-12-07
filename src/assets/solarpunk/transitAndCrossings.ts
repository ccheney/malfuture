/**
 * Solarpunk Transit, Crossings & Bridges Prop Models (`src/assets/solarpunk/transitAndCrossings.ts`)
 * Modeled closely from Ref 05 (Botany, Transit & Street Sheet) and Ref 01/02.
 *
 * Models (7):
 *   1. spStoneArchBridgePylon (1x1 — limestone & brass pier with warm amber globe lantern)
 *   2. spVinePergolaArch (1x1 passable — sweeping timber & iron vine-draped overhead arch)
 *   3. spTransitPavilion (2x2 — Guimard Art Nouveau curved verdigris-iron & stained-glass shelter)
 *   4. spAqueductSpan (1x1 passable — elevated miniature stone aqueduct carrying turquoise rill)
 *   5. spAqueductSegment (1x1 — ground-level carved limestone irrigation channel with brass valve)
 *   6. spGardenGatewayPortal (2x2 passable — grand arched limestone & solar-glass valley portal)
 *   7. spTimberFootbridge (1x1 passable — decorative arched cedar walkway)
 */

import type { MeshBuilder as MeshBuilderType } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat, Wave7SignageMount } from '../cityPropsWave7.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../models.js';
import { SP_LIGHT_AMBER, SP_MAT, addSpArch, addSpLantern, addSpPuff, addSpVine } from './botanyAndTerrain.js';

export const TRANSIT_CROSSINGS_PROP_STATS: Record<string, Wave7CityPropStat> = {
  spStoneArchBridgePylon: { hp: 260, radius: 1.15, footprint: 1, explosive: false, kind: 'civic', nonBuilding: true },
  spVinePergolaArch: {
    hp: 150,
    radius: 1.55,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spTransitPavilion: { hp: 310, radius: 1.95, footprint: 2, explosive: false, kind: 'civic', nonBuilding: true },
  spAqueductSpan: {
    hp: 210,
    radius: 1.65,
    footprint: 1,
    explosive: false,
    kind: 'urban',
    passable: true,
    nonBuilding: true,
  },
  spAqueductSegment: { hp: 190, radius: 1.35, footprint: 1, explosive: false, kind: 'urban', nonBuilding: true },
  spGardenGatewayPortal: {
    hp: 420,
    radius: 2.2,
    footprint: 2,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
  spTimberFootbridge: {
    hp: 135,
    radius: 1.4,
    footprint: 1,
    explosive: false,
    kind: 'civic',
    passable: true,
    nonBuilding: true,
  },
};

export const TRANSIT_CROSSINGS_NON_BUILDING_PROP_TYPES: readonly string[] = Object.keys(TRANSIT_CROSSINGS_PROP_STATS);

export const TRANSIT_CROSSINGS_NON_SHADOW_PROP_TYPES: readonly string[] = ['spTimberFootbridge'];

export const TRANSIT_CROSSINGS_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  spStoneArchBridgePylon: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 11.5,
    y: 1.85,
    intensity: 0.88,
  },
  spTransitPavilion: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 12.5,
    y: 2.0,
    intensity: 0.82,
  },
  spGardenGatewayPortal: {
    r: SP_LIGHT_AMBER[0],
    g: SP_LIGHT_AMBER[1],
    b: SP_LIGHT_AMBER[2],
    rad: 14.0,
    y: 3.1,
    intensity: 0.86,
  },
};

export const TRANSIT_CROSSINGS_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  spTransitPavilion: [{ x: 0, y: 2.38, z: 0.98, w: 1.92, h: 0.34, yaw: 0, slotType: 'maglev' }],
  spGardenGatewayPortal: [{ x: 0, y: 3.45, z: 0.56, w: 2.35, h: 0.48, yaw: 0, slotType: 'portal' }],
};

export function buildSolarpunkTransitAndCrossingsProps({
  MeshBuilder,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // ==========================================================================
  // 1. spStoneArchBridgePylon (1x1 — Ref 05)
  // Carved limestone & brass bridge balustrade pier topped with a glowing warm
  // honey-amber globe lantern!
  // ==========================================================================
  const spStoneArchBridgePylon = new MeshBuilder();
  // Base plinth & twin balustered balustrade wings
  spStoneArchBridgePylon.addBeveledBox(0, 0.14, 0, 1.92, 0.28, 0.56, 0.04, SP_MAT.travertineWarm);
  // Central square sculpted limestone pier
  spStoneArchBridgePylon.addBeveledBox(0, 0.78, 0, 0.62, 1.04, 0.62, 0.04, SP_MAT.travertine);
  spStoneArchBridgePylon.addBeveledBox(0, 1.36, 0, 0.72, 0.14, 0.72, 0.03, SP_MAT.travertineWarm);
  // Ornate carved stone balusters along left & right wings + top railing
  for (const sx of [-0.74, -0.5, 0.5, 0.74]) {
    spStoneArchBridgePylon.addCylinder(sx, 0.64, 0, 0.075, 0.095, 0.68, 7, SP_MAT.travertine);
    spStoneArchBridgePylon.addCylinder(sx, 0.64, 0, 0.11, 0.11, 0.14, 7, SP_MAT.travertineWarm);
  }
  spStoneArchBridgePylon.addBeveledBox(-0.62, 1.02, 0, 0.66, 0.12, 0.34, 0.025, SP_MAT.travertine);
  spStoneArchBridgePylon.addBeveledBox(0.62, 1.02, 0, 0.66, 0.12, 0.34, 0.025, SP_MAT.travertine);
  // Brass pedestal collar + radiant honey-amber glass globe lantern
  spStoneArchBridgePylon.addCylinder(0, 1.52, 0, 0.18, 0.24, 0.18, 8, SP_MAT.brass);
  addSpPuff(spStoneArchBridgePylon, 0, 1.84, 0, 0.26, 0.26, 0.26, 8, SP_MAT.amberGlow);
  spStoneArchBridgePylon.addCone(0, 2.15, 0, 0.14, 0.16, 6, SP_MAT.brassDark);

  // ==========================================================================
  // 2. spVinePergolaArch (1x1 passable overhead — Ref 05)
  // Sweeping arched cedar timber & iron trellis draped in climbing vines & flowers,
  // spanning roads cleanly overhead with generous unit clearance!
  // ==========================================================================
  const spVinePergolaArch = new MeshBuilder();
  // Twin stone column footings + double curved timber arch ribs (clear span 2.75u)
  for (const sx of [-1.42, 1.42]) {
    spVinePergolaArch.addBeveledBox(sx, 0.16, 0, 0.42, 0.32, 0.86, 0.03, SP_MAT.travertineWarm);
    // Lattice timber side posts
    spVinePergolaArch.addBox(sx, 1.04, -0.28, 0.1, 1.52, 0.1, SP_MAT.cedar);
    spVinePergolaArch.addBox(sx, 1.04, 0.28, 0.1, 1.52, 0.1, SP_MAT.cedar);
    for (const ly of [0.62, 1.02, 1.42]) {
      spVinePergolaArch.addBox(sx, ly, 0, 0.07, 0.06, 0.56, SP_MAT.timberLight);
    }
  }
  for (const sz of [-0.28, 0.28]) {
    addSpArch(spVinePergolaArch, 0, 1.72, sz, 2.84, 1.08, 0.072, SP_MAT.cedar, { steps: 12 });
  }
  // Overhead timber purlins connecting the twin arches + lush climbing vines & blossoms
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * (1 - i / 8);
    const px = Math.cos(a) * 1.42;
    const py = 1.72 + Math.sin(a) * 1.08;
    spVinePergolaArch.addBox(px, py, 0, 0.08, 0.08, 0.68, SP_MAT.timberLight);
    // Lush climbing vine clusters & coral/cream blooms wrapping the arch crown
    if (i >= 1 && i <= 7) {
      addSpPuff(
        spVinePergolaArch,
        px,
        py + 0.08,
        (i % 2 === 0 ? 1 : -1) * 0.22,
        0.24,
        0.16,
        0.22,
        6,
        i % 2 === 0 ? SP_MAT.leafSun : SP_MAT.leafMid,
        i
      );
      if (i % 2 === 1) {
        spVinePergolaArch.addBox(px, py + 0.18, 0.24, 0.1, 0.1, 0.1, SP_MAT.blossomCoral);
        spVinePergolaArch.addBox(px, py + 0.16, -0.24, 0.09, 0.09, 0.09, SP_MAT.blossomGold);
      }
    }
  }
  // Trailing vine tendrils hanging down sides
  addSpVine(spVinePergolaArch, -1.32, 1.85, 0.34, 0.9, 3201, true);
  addSpVine(spVinePergolaArch, 1.32, 1.85, -0.34, 0.85, 3202, true);
  addSpVine(spVinePergolaArch, -0.45, 2.7, 0.32, 0.45, 3203, false);
  addSpVine(spVinePergolaArch, 0.52, 2.66, -0.32, 0.48, 3204, true);

  // ==========================================================================
  // 3. spTransitPavilion (2x2 — Guimard Art Nouveau Shelter, Ref 05)
  // Curved verdigris-iron & arched translucent teal/amber stained-glass shelter
  // with interior wooden waiting bench & overhead civic transit sign mount!
  // ==========================================================================
  const spTransitPavilion = new MeshBuilder();
  spTransitPavilion.addBeveledBox(0, 0.12, 0, 3.24, 0.24, 2.08, 0.04, SP_MAT.travertine);
  // 3 sweeping Guimard Art Nouveau verdigris-iron arch frames along X
  for (const sx of [-1.36, 0, 1.36]) {
    addSpArch(spTransitPavilion, sx, 0.22, 0, 1.72, 0.72, 0.075, SP_MAT.verdigris, {
      alongZ: true,
      steps: 10,
      legHeight: 1.48,
    });
    // Ornamental Art Nouveau ironwork brackets
    spTransitPavilion.addBox(sx, 1.56, 0.72, 0.09, 0.34, 0.26, SP_MAT.verdigrisDark);
    spTransitPavilion.addBox(sx, 1.56, -0.72, 0.09, 0.34, 0.26, SP_MAT.verdigrisDark);
  }
  // Sweeping vaulted stained-glass canopy roof
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const ang = (t - 0.5) * Math.PI * 0.78;
    const rz = Math.sin(ang) * 0.92;
    const ry = 1.7 + Math.cos(ang) * 0.74;
    spTransitPavilion.addBox(0, ry, rz, 2.94, 0.06, 0.38, {
      ...(i === 2 || i === 3 ? SP_MAT.solarGlassLight : SP_MAT.solarGlass),
      rot: [ang * 0.9, 0, 0],
    });
  }
  // Rear stained-glass windbreak panels (warm amber lower strip for twilight glow!)
  spTransitPavilion.addBox(0, 0.96, -0.82, 2.68, 1.24, 0.06, SP_MAT.solarGlassLight);
  spTransitPavilion.addBox(0, 0.72, -0.8, 2.48, 0.44, 0.07, SP_MAT.amberGlowSoft);
  // Curved cedar waiting bench inside
  spTransitPavilion.addBeveledBox(0, 0.54, -0.34, 2.18, 0.1, 0.44, 0.02, SP_MAT.cedar);
  spTransitPavilion.addBeveledBox(0, 0.78, -0.54, 2.18, 0.34, 0.08, 0.02, SP_MAT.cedar);
  for (const bx of [-0.88, 0, 0.88]) {
    spTransitPavilion.addBox(bx, 0.38, -0.34, 0.1, 0.32, 0.38, SP_MAT.verdigrisDark);
  }
  // Front frieze frame for live transit signage mount
  spTransitPavilion.addBeveledBox(0, 2.38, 0.88, 2.08, 0.42, 0.14, 0.03, SP_MAT.verdigris);
  // Twin hanging warm amber lanterns under eaves
  addSpLantern(spTransitPavilion, -0.92, 1.54, 0.62, 0.09, true);
  addSpLantern(spTransitPavilion, 0.92, 1.54, 0.62, 0.09, true);

  // ==========================================================================
  // 4. spAqueductSpan (1x1 passable overhead — replaces pipeBridge)
  // Elevated miniature stone aqueduct carrying a visible turquoise water rill!
  // ==========================================================================
  const spAqueductSpan = new MeshBuilder();
  // Twin limestone piers with clear 2.5u road span
  for (const sx of [-1.42, 1.42]) {
    spAqueductSpan.addBeveledBox(sx, 0.14, 0, 0.58, 0.28, 0.84, 0.03, SP_MAT.travertineWarm);
    spAqueductSpan.addBeveledBox(sx, 1.12, 0, 0.48, 1.72, 0.68, 0.04, SP_MAT.travertine);
  }
  // Semicircular limestone arch & spandrel bridge deck
  addSpArch(spAqueductSpan, 0, 1.56, 0, 2.52, 0.68, 0.16, SP_MAT.travertineWarm, { steps: 10 });
  spAqueductSpan.addBeveledBox(0, 2.26, 0, 3.36, 0.28, 0.76, 0.03, SP_MAT.travertine);
  // Overhead open water channel walls + flowing turquoise water rill
  spAqueductSpan.addBox(0, 2.52, 0.32, 3.36, 0.24, 0.12, SP_MAT.travertine);
  spAqueductSpan.addBox(0, 2.52, -0.32, 3.36, 0.24, 0.12, SP_MAT.travertine);
  spAqueductSpan.addBox(0, 2.48, 0, 3.32, 0.12, 0.52, SP_MAT.waterTurquoise);
  spAqueductSpan.addBox(0, 2.55, 0, 1.2, 0.04, 0.34, SP_MAT.waterFoam);

  // ==========================================================================
  // 5. spAqueductSegment (1x1 — replaces pipelineSegmentRun)
  // Ground-level carved limestone irrigation channel run with brass sluice valve!
  // ==========================================================================
  const spAqueductSegment = new MeshBuilder();
  spAqueductSegment.addBeveledBox(0, 0.22, 0, 2.18, 0.44, 0.96, 0.04, SP_MAT.travertineWarm);
  spAqueductSegment.addBox(0, 0.56, 0.38, 2.18, 0.28, 0.18, SP_MAT.travertine);
  spAqueductSegment.addBox(0, 0.56, -0.38, 2.18, 0.28, 0.18, SP_MAT.travertine);
  spAqueductSegment.addBox(0, 0.52, 0, 2.14, 0.14, 0.58, SP_MAT.waterTurquoise);
  // Side stone buttresses
  for (const bx of [-0.72, 0.72]) {
    spAqueductSegment.addBeveledBox(bx, 0.32, 0.52, 0.24, 0.52, 0.18, 0.02, SP_MAT.travertine);
    spAqueductSegment.addBeveledBox(bx, 0.32, -0.52, 0.24, 0.52, 0.18, 0.02, SP_MAT.travertine);
  }
  // Brass sluice gate yoke & control handwheel in center
  spAqueductSegment.addBox(0, 0.78, 0, 0.14, 0.62, 0.98, SP_MAT.brassDark);
  spAqueductSegment.addCylinder(0, 1.14, 0, 0.04, 0.04, 0.28, 6, SP_MAT.brass);
  spAqueductSegment.addCylinder(0, 1.28, 0, 0.2, 0.2, 0.045, 8, SP_MAT.brass);

  // ==========================================================================
  // 6. spGardenGatewayPortal (2x2 passable — Ref 05)
  // Grand arched limestone & solar-glass valley entrance portal framing roads!
  // ==========================================================================
  const spGardenGatewayPortal = new MeshBuilder();
  // Massive twin carved pale-limestone piers (3.4u clear drive-through width!)
  for (const sx of [-1.96, 1.96]) {
    spGardenGatewayPortal.addBeveledBox(sx, 0.2, 0, 0.96, 0.4, 1.22, 0.05, SP_MAT.travertineWarm);
    spGardenGatewayPortal.addBeveledBox(sx, 1.56, 0, 0.78, 2.48, 0.96, 0.06, SP_MAT.travertine);
    spGardenGatewayPortal.addBeveledBox(sx, 2.9, 0, 0.92, 0.26, 1.1, 0.04, SP_MAT.travertineWarm);
    // Decorative solar-glass lancet inset on pier face
    spGardenGatewayPortal.addBox(sx, 1.52, 0.5, 0.34, 1.48, 0.06, SP_MAT.solarGlassLight);
    spGardenGatewayPortal.addBox(sx, 1.52, -0.5, 0.34, 1.48, 0.06, SP_MAT.solarGlassLight);
    // Warm amber gateway lantern mounted on inner pier shoulder
    addSpLantern(spGardenGatewayPortal, sx * 0.76, 2.42, 0.42, 0.11, true);
  }
  // Sweeping grand limestone & brass double arch overhead (y = 2.65 .. 4.15)
  addSpArch(spGardenGatewayPortal, 0, 2.52, 0, 3.92, 1.52, 0.24, SP_MAT.travertine, { steps: 14 });
  addSpArch(spGardenGatewayPortal, 0, 2.44, 0.28, 3.68, 1.38, 0.085, SP_MAT.brass, { steps: 12 });
  addSpArch(spGardenGatewayPortal, 0, 2.44, -0.28, 3.68, 1.38, 0.085, SP_MAT.brass, { steps: 12 });
  // Crown signage frieze & botanical crest
  spGardenGatewayPortal.addBeveledBox(0, 3.45, 0.44, 2.52, 0.58, 0.18, 0.04, SP_MAT.travertineWarm);
  addSpPuff(spGardenGatewayPortal, -1.78, 3.16, 0, 0.34, 0.2, 0.34, 6, SP_MAT.leafSun);
  addSpPuff(spGardenGatewayPortal, 1.78, 3.16, 0, 0.34, 0.2, 0.34, 6, SP_MAT.leafSun);

  // ==========================================================================
  // 7. spTimberFootbridge (1x1 passable)
  // Decorative low arched cedar walkway ornamenting minor canal crossings!
  // ==========================================================================
  const spTimberFootbridge = new MeshBuilder();
  const plankCount = 9;
  for (let i = 0; i < plankCount; i++) {
    const t = i / (plankCount - 1);
    const px = (t - 0.5) * 2.2;
    const py = 0.06 + Math.sin(t * Math.PI) * 0.28;
    const tilt = Math.cos(t * Math.PI) * 0.28;
    spTimberFootbridge.addBox(px, py, 0, 0.24, 0.07, 1.24, {
      ...(i % 2 === 0 ? SP_MAT.cedar : SP_MAT.timberLight),
      rot: [0, 0, tilt],
    });
  }
  // Curved wooden handrails & posts along both edges
  for (const sz of [-0.58, 0.58]) {
    addSpArch(spTimberFootbridge, 0, 0.42, sz, 2.26, 0.34, 0.042, SP_MAT.cedarDark, { steps: 8 });
    for (const px of [-1.05, -0.52, 0, 0.52, 1.05]) {
      const t = (px + 1.1) / 2.2;
      const py = 0.06 + Math.sin(t * Math.PI) * 0.28;
      spTimberFootbridge.addCylinder(px, py + 0.24, sz, 0.036, 0.042, 0.48, 5, SP_MAT.cedar);
    }
  }

  return {
    spStoneArchBridgePylon: wrap('spStoneArchBridgePylon', spStoneArchBridgePylon),
    spVinePergolaArch: wrap('spVinePergolaArch', spVinePergolaArch),
    spTransitPavilion: wrap('spTransitPavilion', spTransitPavilion),
    spAqueductSpan: wrap('spAqueductSpan', spAqueductSpan),
    spAqueductSegment: wrap('spAqueductSegment', spAqueductSegment),
    spGardenGatewayPortal: wrap('spGardenGatewayPortal', spGardenGatewayPortal),
    spTimberFootbridge: wrap('spTimberFootbridge', spTimberFootbridge),
  };
}

/**
 * Solarpunk expansion bridge variants (`sp_bridge_span_solid`, `sp_bridge_arch_pylon`,
 * `sp_bridge_kiosk`) rendered by ExpansionRenderer exclusively on Solarpunk maps so
 * destructible canal bridges match Helios Commons limestone, brass, and verdigris craft.
 */
export function buildSolarpunkBridgeExpansionModels(MeshBuilder: typeof MeshBuilderType) {
  // 1. sp_bridge_span_solid — warm travertine deck, sandstone cobbles, brass inlay & stone-verdigris balustrades
  const span = new MeshBuilder();
  span.addBeveledBox(0, 0.22, 0, 5.6, 0.44, 2.2, 0.06, SP_MAT.travertine);
  span.addBox(0, 0.46, 0, 4.44, 0.06, 2.18, SP_MAT.travertineWarm);
  // Warm inlaid brass median strips instead of cyberpunk hazard stripes
  span.addBox(0, 0.5, -0.55, 0.14, 0.03, 0.68, SP_MAT.brass);
  span.addBox(0, 0.5, 0.55, 0.14, 0.03, 0.68, SP_MAT.brass);
  // Side carved limestone curbs, verdigris iron balustrades, terracotta coping & trailing ivy
  for (const sx of [-2.48, 2.48]) {
    span.addBeveledBox(sx, 0.62, 0, 0.46, 0.34, 2.18, 0.04, SP_MAT.travertine);
    span.addBox(sx, 0.84, 0, 0.5, 0.08, 2.2, SP_MAT.terracotta);
    // Verdigris iron balusters + brass top rail
    for (const sz of [-0.82, -0.28, 0.28, 0.82]) {
      span.addCylinder(sx, 1.04, sz, 0.04, 0.045, 0.36, 5, SP_MAT.verdigris);
    }
    span.addBeveledBox(sx, 1.24, 0, 0.22, 0.09, 2.2, 0.02, SP_MAT.brass);
    // Warm amber sill accent facing roadway
    span.addBox(sx - Math.sign(sx) * 0.24, 0.66, 0, 0.05, 0.09, 1.55, SP_MAT.amberGlowSoft);
    // Fluted sandstone arch piers underneath
    span.addBeveledBox(sx * 0.84, -0.46, 0, 0.64, 1.12, 0.78, 0.06, SP_MAT.sandstone);
    // Subtle outer ledge greenery
    addSpPuff(span, sx + Math.sign(sx) * 0.24, 0.54, 0, 0.18, 0.14, 0.36, 5, SP_MAT.leafMid);
  }

  // 2. sp_bridge_arch_pylon — Art Nouveau travertine & verdigris-iron arched gateway piers with honey-gold lanterns
  const pylon = new MeshBuilder();
  for (const sx of [-2.68, 2.68]) {
    pylon.addBeveledBox(sx, -0.55, 0, 1.04, 1.38, 1.24, 0.08, SP_MAT.sandstone);
    pylon.addBeveledBox(sx, 2.42, 0, 0.62, 4.95, 0.78, 0.07, SP_MAT.travertine);
    pylon.addBeveledBox(sx, 0.78, 0, 0.76, 0.28, 0.92, 0.04, SP_MAT.terracotta);
    pylon.addBeveledBox(sx, 4.96, 0, 0.78, 0.3, 0.94, 0.05, SP_MAT.terracotta);
    // Vertical verdigris Art Nouveau flutes & warm brass capitals
    pylon.addBox(sx + Math.sign(sx) * 0.32, 2.65, 0, 0.08, 4.1, 0.26, SP_MAT.verdigris);
    pylon.addCylinder(sx, 5.38, 0, 0.14, 0.2, 0.54, 7, SP_MAT.brass);
    addSpLantern(pylon, sx, 5.82, 0, 0.26);
  }
  // Sweeping overhead Art Nouveau stone & verdigris arch rib spanning x = -2.68..2.68
  addSpArch(pylon, 0, 4.18, 0, 5.26, 1.38, 0.24, SP_MAT.travertine, { steps: 12 });
  addSpArch(pylon, 0, 4.18, 0.18, 5.18, 1.32, 0.09, SP_MAT.verdigris, { steps: 12 });
  addSpArch(pylon, 0, 4.18, -0.18, 5.18, 1.32, 0.09, SP_MAT.verdigris, { steps: 12 });
  // Crown solar-glass & brass sunburst crest medallion at apex
  pylon.addCylinder(0, 5.56, 0, 0.42, 0.42, 0.24, 10, { ...SP_MAT.brass, axis: 'z' });
  pylon.addCylinder(0, 5.56, 0, 0.26, 0.26, 0.28, 10, { ...SP_MAT.amberGlowSoft, axis: 'z' });

  // 3. sp_bridge_kiosk — limestone & verdigris Art Nouveau civic sluice/bridge control kiosk
  const kiosk = new MeshBuilder();
  kiosk.addBeveledBox(0, 0.12, 0, 1.36, 0.24, 1.36, 0.05, SP_MAT.travertine);
  kiosk.addBeveledBox(0, 0.78, -0.08, 0.9, 1.12, 0.76, 0.06, SP_MAT.travertineWarm);
  kiosk.addBox(0, 0.96, 0.31, 0.66, 0.44, 0.09, { ...SP_MAT.solarGlassLight, rot: [-0.26, 0, 0] });
  kiosk.addBox(0, 0.6, 0.36, 0.7, 0.14, 0.26, { ...SP_MAT.verdigris, rot: [0.32, 0, 0] });
  kiosk.addCylinder(0.32, 1.62, -0.22, 0.035, 0.05, 0.68, 6, SP_MAT.brass);
  addSpLantern(kiosk, 0.32, 2.02, -0.22, 0.15);

  return {
    sp_bridge_span_solid: {
      id: 'sp_bridge_span_solid',
      parts: { body: { mesh: span.build(), pivot: [0, 0, 0] as [number, number, number], parent: null } },
    },
    sp_bridge_arch_pylon: {
      id: 'sp_bridge_arch_pylon',
      parts: { body: { mesh: pylon.build(), pivot: [0, 0, 0] as [number, number, number], parent: null } },
    },
    sp_bridge_kiosk: {
      id: 'sp_bridge_kiosk',
      parts: { body: { mesh: kiosk.build(), pivot: [0, 0, 0] as [number, number, number], parent: null } },
    },
  };
}
