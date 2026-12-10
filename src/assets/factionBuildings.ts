/**
 * Bespoke Cyberpunk Faction-Unique 3D Building Library for MALFUTURE.
 * 57 distinct architectural silhouettes: 19 buildings x 3 factions
 *   - ironbloom : Brutalist heavy cyber-industrial foundry / Cyberdyne mega-complex
 *   - glassbone : Stealth-faceted F-117 / Anduril corporate arcology with cyan holo-rings
 *   - chitin    : Bio-cybernetic exoskeleton / Vitrix hive-tech with orchid-violet & acid-chartreuse crystals
 *
 * Zero circular imports: receives { MeshBuilder, M, addConcretePad, addRoofRailing,
 * addSlitWindow, addPipeBundle, addLatticeLeg, addCantileverCabin, addPadMossCorners,
 * makePart, makeModel } from models.js.
 */

import type { MeshBuilder as MeshBuilderType } from '../engine/meshBuilder.js';
import type { CpuMesh, FactionBuildingHelpers, MaterialDef, ModelMap, ModelPart } from './models.js';
import { LAUNCHPAD_STACK } from '../game/launchpadStack.js';

const TILE_SIZE = 2.0;
const PAD_H = 0.18;

export function buildFactionBuildings(helpers: FactionBuildingHelpers): Record<string, ModelMap<CpuMesh>> {
  const { MeshBuilder, M, addConcretePad, addSlitWindow, addPipeBundle, addCantileverCabin, makePart, makeModel } =
    helpers;

  // Faction-signature custom material tokens (preserve M.faction1/M.faction2 for team color clarity)
  const FM: Record<string, MaterialDef> = {
    // Ironbloom brutalist accents
    furnaceGlow: { color: [1.0, 0.5, 0.12], specHatch: 0.55, emissive: 1.45, factionMask: 0.0 },
    ironDark: { color: [0.2, 0.22, 0.26], specHatch: 0.72, emissive: 0.0, factionMask: 0.0 },
    // Glassbone stealth composite & ceramic
    obsidian: { color: [0.11, 0.13, 0.18], specHatch: 0.8, emissive: 0.0, factionMask: 0.0 },
    stealthSlate: { color: [0.22, 0.26, 0.34], specHatch: 0.75, emissive: 0.0, factionMask: 0.0 },
    chromeWhite: { color: [0.84, 0.88, 0.93], specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    holoCyan: { color: [0.18, 0.94, 1.0], specHatch: 0.85, emissive: 1.48, factionMask: 0.0 },
    holoIce: { color: [0.68, 0.96, 1.0], specHatch: 0.75, emissive: 1.25, factionMask: 0.0 },
    // Chitin bio-cybernetic exoskeleton & Vitrix symbiont sacs
    carapace: { color: [0.17, 0.11, 0.23], specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
    chitinPlate: { color: [0.29, 0.19, 0.39], specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
    bioBone: { color: [0.56, 0.5, 0.6], specHatch: 0.32, emissive: 0.0, factionMask: 0.0 },
    orchidGlow: { color: [0.78, 0.26, 1.0], specHatch: 0.72, emissive: 1.38, factionMask: 0.0 },
    acidGlow: { color: [0.62, 1.0, 0.22], specHatch: 0.68, emissive: 1.32, factionMask: 0.0 },
  };

  /* --------------------------------------------------------------------------
   * Faction Base Pads (strictly within w*TILE_SIZE - 0.14 x h*TILE_SIZE - 0.14)
   * ------------------------------------------------------------------------*/
  function addIronPad(mb: MeshBuilderType, wTiles: number, hTiles: number): number {
    const y0 = addConcretePad(mb, wTiles, hTiles);
    const hw = (wTiles * TILE_SIZE - 0.2) * 0.5;
    const hd = (hTiles * TILE_SIZE - 0.2) * 0.5;
    // Heavy corner steel anchor bollards
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * (hw - 0.14), y0 + 0.06, sz * (hd - 0.14), 0.24, 0.12, 0.24, FM.ironDark);
      }
    }
    return y0;
  }

  function addStealthPad(mb: MeshBuilderType, wTiles: number, hTiles: number): number {
    const w = wTiles * TILE_SIZE - 0.16;
    const d = hTiles * TILE_SIZE - 0.16;
    mb.addBeveledBox(0, PAD_H * 0.5, 0, w, PAD_H, d, 0.07, FM.obsidian);
    mb.addBox(0, PAD_H + 0.02, 0, w - 0.26, 0.04, d - 0.26, FM.stealthSlate);
    // Crisp cyan perimeter corner light ticks
    const hx = w * 0.5 - 0.14;
    const hz = d * 0.5 - 0.14;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * hx, PAD_H + 0.03, sz * hz, 0.22, 0.04, 0.07, FM.holoCyan);
      }
    }
    return PAD_H + 0.04;
  }

  function addChitinPad(mb: MeshBuilderType, wTiles: number, hTiles: number): number {
    const w = wTiles * TILE_SIZE - 0.16;
    const d = hTiles * TILE_SIZE - 0.16;
    const rad = Math.min(w, d) * 0.5;
    const ax = (w * 0.5) / rad;
    const az = (d * 0.5) / rad;
    mb.addPrism(0, PAD_H * 0.5, 0, 8, rad * 0.94, rad * 1.02, PAD_H, {
      ...FM.carapace,
      aspectX: ax,
      aspectZ: az,
    });
    mb.addPrism(0, PAD_H + 0.025, 0, 8, rad * 0.8, rad * 0.86, 0.05, {
      ...FM.chitinPlate,
      aspectX: ax,
      aspectZ: az,
    });
    // Glowing bio-root tendrils radiating to corners
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      mb.addBox(Math.cos(a) * rad * 0.72 * ax, PAD_H + 0.03, Math.sin(a) * rad * 0.72 * az, 0.14, 0.05, 0.42, {
        ...FM.orchidGlow,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
    return PAD_H + 0.05;
  }

  function addHazardBar(
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    len: number,
    h: number,
    thick: number,
    segs = 4,
    axis: 'x' | 'z' = 'x'
  ): void {
    const segLen = len / segs;
    const start = -len * 0.5 + segLen * 0.5;
    for (let i = 0; i < segs; i++) {
      const mat = i % 2 === 0 ? M.faction2 : M.recess;
      const off = start + i * segLen;
      if (axis === 'x') mb.addBox(cx + off, cy, cz, segLen, h, thick, mat);
      else mb.addBox(cx, cy, cz + off, thick, h, segLen, mat);
    }
  }

  function addHoloRing(
    mb: MeshBuilderType,
    radius: number,
    segs: number,
    thickness: number,
    height: number,
    mat: MaterialDef,
    yOff = 0
  ): void {
    const segLen = ((2 * Math.PI * radius) / segs) * 0.82;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      mb.addBox(Math.cos(a) * radius, yOff, Math.sin(a) * radius, segLen, height, thickness, {
        ...mat,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
  }

  function addSteelGantryLeg(
    mb: MeshBuilderType,
    x: number,
    z: number,
    baseY: number,
    topY: number,
    span: number,
    mat: MaterialDef
  ): void {
    const h = topY - baseY;
    const midY = baseY + h * 0.5;
    const s = span * 0.5;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(x + sx * s, midY, z + sz * s, 0.13, h, 0.13, mat);
      }
    }
    mb.addBox(x, baseY + h * 0.35, z, span + 0.08, 0.1, span + 0.08, mat);
    mb.addBox(x, baseY + h * 0.72, z, span + 0.08, 0.1, span + 0.08, mat);
    mb.addBox(x, midY, z - s, 0.08, h * 0.85, 0.06, { ...mat, rot: [0, 0, 0.24] });
    mb.addBox(x, midY, z + s, 0.08, h * 0.85, 0.06, { ...mat, rot: [0, 0, -0.24] });
  }

  function addChitinRibArch(
    mb: MeshBuilderType,
    cx: number,
    y0: number,
    cz: number,
    spanX: number,
    height: number,
    thick: number,
    mat: MaterialDef = FM.carapace
  ): void {
    const hs = spanX * 0.5;
    mb.addBox(cx - hs, y0 + height * 0.45, cz, thick, height * 0.92, thick * 1.15, {
      ...mat,
      rot: [0, 0, -0.22],
    });
    mb.addBox(cx + hs, y0 + height * 0.45, cz, thick, height * 0.92, thick * 1.15, {
      ...mat,
      rot: [0, 0, 0.22],
    });
    mb.addBox(cx, y0 + height * 0.94, cz, spanX * 0.88, thick * 0.85, thick * 1.1, mat);
  }

  /* ==========================================================================
   * 1. IRONBLOOM SYNDICATE — Brutalist Heavy Cyber-Industrial Foundry (17)
   * ========================================================================*/
  function buildIronbloom() {
    // 1. yard (3x3)
    const yard = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 3, 3);
      // Heavy sloped command citadel on left
      body.addPrism(-1.05, y0 + 0.65, 0.15, 4, 1.32, 1.72, 1.3, { ...M.gunmetal, aspectX: 0.95, aspectZ: 1.12 });
      body.addBox(-1.05, y0 + 1.36, 0.05, 1.75, 0.24, 1.95, M.faction1);
      body.addBox(-1.05, y0 + 1.15, 1.18, 1.18, 0.22, 0.16, { ...FM.furnaceGlow, rot: [-0.28, 0, 0] });
      // Hydraulic armored front blast door & hazard lintel
      body.addBox(-1.05, y0 + 0.4, 1.54, 0.96, 0.72, 0.24, FM.ironDark);
      body.addBox(-1.05, y0 + 0.36, 1.66, 0.62, 0.58, 0.08, M.recess);
      addHazardBar(body, -1.05, y0 + 0.8, 1.62, 1.04, 0.12, 0.08, 4, 'x');
      // Twin smelter exhaust stacks & exterior conduit bundle
      body.addCylinder(-2.05, y0 + 1.38, -0.78, 0.14, 0.2, 1.65, 7, M.steel);
      body.addCylinder(-1.62, y0 + 1.24, -0.96, 0.12, 0.17, 1.38, 7, FM.ironDark);
      addPipeBundle(body, -2.26, y0 + 0.08, y0 + 1.26, 0.25, 3, 0.045, 0.12, 'z', M.steel);
      // Cantilevered yellow foreman deck overlooking right gantry bay
      addCantileverCabin(body, 0.18, y0 + 1.02, 0.35, 0.68, 0.48, 0.88, M.faction2, FM.furnaceGlow, '+x');
      // Massive right-flank industrial gantry frame
      const gx = 1.48,
        gh = 2.85;
      addSteelGantryLeg(body, gx, -1.72, y0, y0 + gh, 0.42, M.faction1);
      addSteelGantryLeg(body, gx, 1.72, y0, y0 + gh, 0.42, M.faction1);
      body.addBox(gx, y0 + gh + 0.18, 0, 0.56, 0.3, 4.1, M.faction1);
      body.addBox(gx, y0 + gh + 0.34, -1.9, 0.62, 0.1, 0.3, M.faction2);
      body.addBox(gx, y0 + gh + 0.34, 1.9, 0.62, 0.1, 0.3, M.faction2);
      // Steel ingots / armor plates in foundry bay
      body.addBox(0.95, y0 + 0.26, 0.18, 0.92, 0.48, 1.15, M.steel);
      body.addBox(0.95, y0 + 0.22, -1.05, 0.72, 0.4, 0.72, M.faction2);

      const radar = new MeshBuilder();
      radar.addCylinder(0, 0.14, 0, 0.16, 0.22, 0.26, 8, M.steel);
      radar.addPrism(0, 0.52, 0.12, 8, 0.58, 0.16, 0.2, { ...M.chalk, rot: [0.92, 0, 0] });
      radar.addCylinder(0, 0.68, 0.34, 0.05, 0.05, 0.22, 6, FM.furnaceGlow);

      const crane = new MeshBuilder();
      crane.addBox(0, 0.24, 0, 0.66, 0.24, 0.6, M.faction2);
      crane.addCylinder(0, -0.36, 0, 0.03, 0.03, 1.1, 6, M.steel);
      crane.addBox(0, -0.96, 0, 0.26, 0.2, 0.2, M.faction1);

      return makeModel(
        'yard',
        {
          body: makePart(body),
          radar: makePart(radar, [-1.05, y0 + 1.5, -0.15]),
          crane: makePart(crane, [gx, y0 + gh + 0.05, 0]),
        },
        { w: 3, h: 3 }
      );
    })();

    // 2. power (2x2)
    const power = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      // Twin massive brutalist power stacks
      for (const [tx, tz, h] of [
        [-0.78, -0.58, 2.05],
        [0.72, -0.74, 2.38],
      ]) {
        body.addCylinder(tx, y0 + 0.16, tz, 0.78, 0.86, 0.32, 10, FM.ironDark);
        body.addCylinder(tx, y0 + 0.32 + h * 0.45, tz, 0.52, 0.74, h * 0.9, 10, M.pad);
        body.addCylinder(tx, y0 + 0.32 + h * 0.76, tz, 0.58, 0.56, 0.22, 10, M.faction2);
        body.addCylinder(tx, y0 + 0.32 + h * 0.92, tz, 0.46, 0.46, 0.14, 10, M.recess);
      }
      // Armored front generator hall with glowing molten-amber furnace grates
      body.addBeveledBox(0.05, y0 + 0.5, 0.68, 2.35, 0.98, 1.48, 0.08, M.gunmetal);
      body.addBox(-0.68, y0 + 0.48, 1.43, 0.56, 0.54, 0.08, M.recess);
      body.addBox(-0.68, y0 + 0.48, 1.46, 0.44, 0.38, 0.05, FM.furnaceGlow);
      body.addBox(0.68, y0 + 0.48, 1.43, 0.56, 0.54, 0.08, M.recess);
      body.addBox(0.68, y0 + 0.48, 1.46, 0.44, 0.38, 0.05, FM.furnaceGlow);
      body.addBox(0.05, y0 + 0.54, 1.44, 0.32, 0.68, 0.1, M.faction1);
      body.addPipe(
        [
          [-0.78, y0 + 1.15, -0.08],
          [0.05, y0 + 1.05, 0.48],
        ],
        0.11,
        6,
        M.faction1
      );
      body.addCylinder(0.05, y0 + 1.04, 0.66, 0.66, 0.72, 0.18, 10, M.steel);

      const ring = new MeshBuilder();
      ring.addCylinder(0, 0, 0, 0.52, 0.52, 0.1, 10, FM.furnaceGlow);
      ring.addCylinder(0, 0.04, 0, 0.18, 0.2, 0.14, 8, M.steel);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ring.addBox(Math.cos(a) * 0.34, 0.04, Math.sin(a) * 0.34, 0.28, 0.06, 0.09, {
          ...M.faction2,
          rot: [0.35, -a, 0],
        });
      }
      return makeModel(
        'power',
        {
          body: makePart(body),
          ring: makePart(ring, [0.05, y0 + 1.12, 0.66]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 3. refinery (3x2)
    const refinery = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 3, 2);
      body.addBeveledBox(-0.88, y0 + 0.62, -0.1, 2.88, 1.22, 2.74, 0.1, M.gunmetal);
      body.addBox(-0.88, y0 + 1.38, -0.1, 2.66, 0.36, 2.42, M.faction1);
      // Furnace intake grates & twin smelter stacks
      body.addBox(-0.88, y0 + 0.58, 1.28, 1.65, 0.68, 0.18, FM.ironDark);
      body.addBox(-0.88, y0 + 0.54, 1.38, 1.18, 0.42, 0.08, FM.furnaceGlow);
      addHazardBar(body, -0.88, y0 + 0.98, 1.34, 1.62, 0.12, 0.08, 6, 'x');
      body.addCylinder(-1.95, y0 + 1.88, -0.82, 0.12, 0.16, 1.05, 7, M.steel);
      body.addCylinder(-1.55, y0 + 1.76, -0.82, 0.1, 0.14, 0.85, 7, FM.ironDark);
      addCantileverCabin(body, -2.36, y0 + 1.04, 0.22, 0.68, 0.64, 1.05, M.faction2, FM.furnaceGlow, '-x');
      // Right-side harvester docking ramp + elevated crystal hopper lattice
      body.addBox(1.42, y0 + 0.08, 0.72, 1.54, 0.14, 2.1, M.asphalt);
      body.addBox(0.72, y0 + 0.2, 0.82, 0.18, 0.32, 1.92, M.concrete);
      body.addBox(2.12, y0 + 0.2, 0.82, 0.18, 0.32, 1.92, M.concrete);
      addSteelGantryLeg(body, 1.62, -0.86, y0, y0 + 1.65, 1.04, M.steel);
      body.addPrism(1.62, y0 + 2.08, -0.86, 6, 0.58, 0.38, 0.72, M.gunmetal);
      body.addCrystalCluster(1.62, y0 + 2.42, -0.86, 4, 0.48, 0.95, { seed: 707, emissive: 1.45 });
      body.addPipe(
        [
          [1.22, y0 + 1.85, -0.86],
          [0.22, y0 + 1.25, -0.4],
        ],
        0.14,
        6,
        M.faction1
      );

      const beacon = new MeshBuilder();
      beacon.addCylinder(0, 0.12, 0, 0.09, 0.13, 0.24, 6, M.steel);
      beacon.addCylinder(0, 0.3, 0, 0.14, 0.14, 0.18, 6, FM.furnaceGlow);
      return makeModel(
        'refinery',
        {
          body: makePart(body),
          beacon: makePart(beacon, [-1.85, y0 + 1.58, 0.55]),
        },
        { w: 3, h: 2, smokeAnchors: [[-1.95, y0 + 2.4, -0.82]] }
      );
    })();

    // 4. silo (2x2)
    const silo = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      const cargo = new MeshBuilder();
      for (const [tx, tz] of [
        [-0.82, -0.82],
        [0.82, -0.82],
        [-0.82, 0.82],
        [0.82, 0.82],
      ]) {
        body.addCylinder(tx, y0 + 0.18, tz, 0.62, 0.68, 0.34, 6, FM.ironDark);
        body.addCylinder(tx, y0 + 1.7, tz, 0.54, 0.62, 0.28, 6, M.gunmetal);
        body.addCylinder(tx, y0 + 0.38, tz, 0.64, 0.64, 0.09, 6, M.faction2);
        for (let r = 0; r < 4; r++) {
          const a = (r / 4) * Math.PI * 2 + Math.PI * 0.25;
          body.addBox(tx + Math.cos(a) * 0.54, y0 + 0.96, tz + Math.sin(a) * 0.54, 0.12, 1.28, 0.12, M.steel);
        }
        cargo.addCylinder(tx, 0.62, tz, 0.44, 0.44, 1.22, 6, M.greenGlow);
      }
      body.addBox(0, y0 + 0.94, 0, 1.48, 0.24, 0.34, M.steel);
      body.addBox(0, y0 + 0.94, 0, 0.34, 0.24, 1.48, M.steel);
      body.addCylinder(0, y0 + 1.14, 0, 0.24, 0.28, 0.28, 8, M.faction1);
      return makeModel(
        'silo',
        {
          body: makePart(body),
          cargo: makePart(cargo, [0, y0 + 0.2, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 5. extractor (2x2)
    const extractor = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addBeveledBox(-0.38, y0 + 0.56, 0.06, 1.84, 1.12, 2.24, 0.07, M.gunmetal);
      body.addBox(0.76, y0 + 0.44, 0.34, 1.04, 0.86, 1.46, M.faction1);
      body.addPrism(0.76, y0 + 1.04, -0.48, 8, 0.64, 0.74, 0.56, FM.ironDark);
      body.addCylinder(0.76, y0 + 1.26, -0.48, 0.42, 0.46, 0.26, 8, FM.furnaceGlow);
      addSlitWindow(body, -0.38, y0 + 0.66, 1.2, 1.06, 0.24, 0.06, FM.furnaceGlow, 0);
      body.addCylinder(-0.92, y0 + 1.56, -0.62, 0.16, 0.22, 1.08, 7, M.steel);
      body.addCylinder(-0.46, y0 + 1.46, -0.62, 0.14, 0.18, 0.9, 7, M.rust);
      addHazardBar(body, 0.76, y0 + 0.16, 1.12, 0.98, 0.18, 0.08, 4, 'x');

      const ring = new MeshBuilder();
      addHoloRing(ring, 0.56, 6, 0.12, 0.14, FM.furnaceGlow, 0);
      return makeModel(
        'extractor',
        {
          body: makePart(body),
          ring: makePart(ring, [0.76, y0 + 1.48, -0.48]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 5b. alloysilo (2x2) — Heavy Ingot Vault Bunker with crane rails & stacked alloy bars
    const alloysilo = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addBeveledBox(0, y0 + 0.42, 0, 2.74, 0.84, 2.34, 0.08, FM.ironDark);
      body.addBox(0, y0 + 0.88, 0, 2.28, 0.14, 1.88, M.steel);
      // Stacked salvage alloy ingots in open armored bay
      for (const sx of [-0.62, 0.62]) {
        for (const sz of [-0.46, 0.46]) {
          body.addBeveledBox(sx, y0 + 1.12, sz, 0.82, 0.34, 0.64, 0.04, M.faction2);
          body.addBox(sx, y0 + 1.32, sz, 0.66, 0.12, 0.46, M.faction1);
        }
      }
      // Twin overhead gantry arch frames & amber status lamp
      for (const gz of [-0.88, 0.88]) {
        body.addBox(-1.18, y0 + 1.24, gz, 0.18, 0.92, 0.18, M.gunmetal);
        body.addBox(1.18, y0 + 1.24, gz, 0.18, 0.92, 0.18, M.gunmetal);
        body.addBox(0, y0 + 1.66, gz, 2.54, 0.16, 0.18, M.steel);
      }
      body.addBox(0, y0 + 1.78, 0, 0.42, 0.16, 1.92, FM.furnaceGlow);
      addHazardBar(body, 0, y0 + 0.14, 1.2, 2.1, 0.16, 0.08, 6, 'x');
      return makeModel('alloysilo', { body: makePart(body) }, { w: 2, h: 2 });
    })();

    // 6. droidbay (2x2)
    const droidbay = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      // Heavy sloped Cyberdyne UGV hangar bunker
      body.addPrism(0, y0 + 0.72, -0.06, 4, 1.16, 1.66, 1.42, { ...M.gunmetal, aspectX: 1.06, aspectZ: 0.96 });
      for (const sx of [-1, 1]) {
        body.addBox(sx * 1.08, y0 + 0.56, -0.48, 0.34, 1.14, 0.34, { ...FM.ironDark, rot: [0, 0, sx * 0.28] });
        body.addBox(sx * 1.08, y0 + 0.56, 0.48, 0.34, 1.14, 0.34, { ...FM.ironDark, rot: [0, 0, sx * 0.28] });
      }
      // Front armored roll-out blast door + amber sign beam
      body.addBox(0, y0 + 0.56, 1.32, 1.76, 1.1, 0.52, FM.ironDark);
      body.addBox(0, y0 + 0.42, 1.58, 1.18, 0.74, 0.1, M.recess);
      body.addBox(0, y0 + 0.92, 1.58, 1.32, 0.18, 0.1, FM.furnaceGlow);
      addHazardBar(body, 0, y0 + 0.1, 1.6, 1.66, 0.14, 0.08, 6, 'x');
      body.addBox(-0.88, y0 + 1.28, 1.15, 0.16, 0.56, 0.16, M.faction1);
      body.addBox(0.88, y0 + 1.28, 1.15, 0.16, 0.56, 0.16, M.faction1);
      body.addBox(0, y0 + 1.54, 1.15, 1.94, 0.18, 0.2, M.faction2);
      // Left industrial robotic assembly arm
      body.addBox(-1.46, y0 + 0.24, 1.18, 0.42, 0.44, 0.42, M.steel);
      body.addPipe(
        [
          [-1.46, y0 + 0.48, 1.18],
          [-1.52, y0 + 1.28, 1.02],
          [-0.88, y0 + 1.16, 1.32],
        ],
        0.08,
        6,
        M.faction1
      );

      const beacon = new MeshBuilder();
      beacon.addCylinder(0, 0.12, 0, 0.1, 0.14, 0.22, 6, M.steel);
      beacon.addBox(0, 0.28, 0, 0.18, 0.18, 0.18, FM.furnaceGlow);
      return makeModel(
        'droidbay',
        {
          body: makePart(body),
          beacon: makePart(beacon, [0.52, y0 + 1.46, -0.32]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 7. factory (3x2)
    const factory = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 3, 2);
      body.addBox(0, y0 + 0.05, 0, 4.45, 0.08, 3.3, M.asphalt);
      for (const sx of [-1, 1]) {
        body.addBeveledBox(sx * 2.15, y0 + 0.88, 0, 0.64, 1.76, 3.38, 0.07, M.gunmetal);
        body.addBox(sx * 2.02, y0 + 1.8, 0, 0.9, 0.22, 3.44, FM.ironDark);
        for (const rz of [-1.1, 0, 1.1]) {
          body.addBox(sx * 2.48, y0 + 0.78, rz, 0.26, 1.54, 0.28, M.steel);
        }
        addSlitWindow(body, sx * 2.48, y0 + 1.18, 0.55, 0.54, 0.18, 0.06, FM.furnaceGlow, Math.PI * 0.5);
      }
      // Heavy front arch blast portal + rear furnace wall
      body.addBox(0, y0 + 1.56, 1.56, 4.1, 0.52, 0.36, FM.ironDark);
      body.addBox(-1.68, y0 + 0.62, 1.58, 0.46, 1.16, 0.38, M.faction1);
      body.addBox(1.68, y0 + 0.62, 1.58, 0.46, 1.16, 0.38, M.faction1);
      addHazardBar(body, 0, y0 + 1.48, 1.76, 1.8, 0.18, 0.08, 6, 'x');
      body.addBox(0, y0 + 0.96, -1.56, 3.8, 1.65, 0.28, M.steel);
      addCantileverCabin(body, -2.54, y0 + 1.38, 0.6, 0.58, 0.5, 0.88, M.faction2, FM.furnaceGlow, '-x');
      body.addCylinder(2.15, y0 + 2.22, -1.12, 0.12, 0.15, 0.74, 7, M.steel);

      const crane = new MeshBuilder();
      crane.addBox(0, 0.04, 0, 3.65, 0.22, 0.36, M.faction2);
      crane.addBox(0.28, -0.08, 0, 0.54, 0.24, 0.48, M.faction1);
      crane.addCylinder(0.28, -0.38, 0, 0.03, 0.03, 0.44, 6, M.steel);
      return makeModel(
        'factory',
        {
          body: makePart(body),
          crane: makePart(crane, [0, y0 + 1.82, 0]),
        },
        { w: 3, h: 2 }
      );
    })();

    // 8. radar (2x2)
    const radar = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addBeveledBox(0, y0 + 0.48, 0.1, 2.55, 0.96, 2.24, 0.08, M.gunmetal);
      addCantileverCabin(body, -0.58, y0 + 0.98, 1.24, 1.24, 0.54, 0.68, M.faction2, FM.furnaceGlow, '+z');
      addSlitWindow(body, 0.74, y0 + 0.62, 1.24, 0.6, 0.18, 0.08, FM.furnaceGlow, 0);
      addSteelGantryLeg(body, 0.54, -0.34, y0 + 0.94, y0 + 2.86, 0.78, M.steel);
      body.addBox(0.54, y0 + 2.92, -0.34, 1.04, 0.16, 1.04, FM.ironDark);
      body.addCylinder(-1.05, y0 + 1.72, -0.45, 0.03, 0.05, 1.18, 6, M.steel);
      body.addBox(-1.05, y0 + 2.34, -0.45, 0.12, 0.12, 0.12, M.redNeon);

      const dish = new MeshBuilder();
      dish.addCylinder(0, 0.16, 0, 0.22, 0.28, 0.3, 8, FM.ironDark);
      dish.addBox(0, 0.4, 0, 0.22, 0.26, 0.28, M.faction1);
      dish.addPrism(0, 0.78, 0.22, 10, 0.92, 0.24, 0.28, { ...M.chalk, rot: [0.98, 0, 0] });
      dish.addCylinder(0, 0.98, 0.56, 0.04, 0.06, 0.58, 6, { ...M.steel, rot: [0.98, 0, 0] });
      dish.addBox(0, 1.08, 0.72, 0.14, 0.14, 0.14, FM.furnaceGlow);
      return makeModel(
        'radar',
        {
          body: makePart(body),
          radar: makePart(dish, [0.54, y0 + 2.98, -0.34]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 9. repairbay (2x2)
    const repairbay = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addBox(0, y0 + 0.05, 0, 2.85, 0.08, 3.24, M.asphalt);
      body.addBox(0, y0 + 0.09, 0, 0.36, 0.03, 2.5, FM.furnaceGlow);
      for (const sz of [-1, 1]) addHazardBar(body, 0, y0 + 0.08, sz * 1.56, 2.4, 0.06, 0.18, 8, 'x');
      body.addBox(-1.54, y0 + 0.46, -0.25, 0.58, 0.9, 2.15, M.gunmetal);
      body.addBox(1.54, y0 + 0.5, 0.15, 0.58, 0.98, 1.85, M.steel);
      addCantileverCabin(body, -1.52, y0 + 1.12, 0.55, 0.62, 0.46, 0.8, M.faction2, FM.furnaceGlow, '+x');
      for (const sx of [-1.42, 1.42]) {
        for (const sz of [-0.95, 0.95]) body.addBox(sx, y0 + 0.96, sz, 0.2, 1.9, 0.2, M.steel);
        body.addBox(sx, y0 + 1.92, 0, 0.22, 0.18, 2.28, FM.ironDark);
      }

      const crane = new MeshBuilder();
      crane.addBox(0, 0.06, 0, 3.04, 0.2, 0.34, M.faction2);
      for (const sx of [-0.82, 0.82]) {
        crane.addBox(sx, -0.06, 0, 0.42, 0.22, 0.42, M.faction1);
        crane.addPipe(
          [
            [sx, -0.14, 0],
            [sx * 0.7, -0.78, 0.14],
          ],
          0.055,
          6,
          M.gunmetal
        );
        crane.addBox(sx * 0.66, -0.88, 0.14, 0.12, 0.16, 0.12, FM.furnaceGlow);
      }
      return makeModel(
        'repairbay',
        {
          body: makePart(body),
          crane: makePart(crane, [0, y0 + 1.98, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 10. tech (2x2)
    const tech = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addPrism(0, y0 + 0.44, 0, 8, 1.12, 1.44, 0.86, M.gunmetal);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 1.18, y0 + 0.5, Math.sin(a) * 1.18, 0.36, 1.0, 0.68, {
          ...FM.ironDark,
          rot: [0.34, -a + Math.PI * 0.5, 0],
        });
      }
      addCantileverCabin(body, 0, y0 + 0.9, 1.24, 0.96, 0.48, 0.62, M.faction2, FM.furnaceGlow, '+z');
      body.addPrism(0, y0 + 1.56, 0, 8, 0.56, 0.84, 1.5, M.steel);
      body.addCylinder(0, y0 + 2.08, 0, 0.68, 0.68, 0.16, 8, M.faction1);
      body.addPrism(0, y0 + 2.68, 0, 8, 0.34, 0.52, 0.92, FM.ironDark);
      body.addCylinder(0, y0 + 3.6, 0, 0.05, 0.12, 1.2, 6, M.steel);
      body.addBox(0, y0 + 4.22, 0, 0.16, 0.2, 0.16, FM.furnaceGlow);

      const ring = new MeshBuilder();
      addHoloRing(ring, 0.82, 8, 0.12, 0.14, FM.furnaceGlow, 0);
      addHoloRing(ring, 0.82, 8, 0.14, 0.08, M.faction2, 0.16);
      return makeModel(
        'tech',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 3.05, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 11. helipad (2x2)
    const helipad = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      const deckY = y0 + 0.46;
      body.addPrism(0, y0 + 0.22, 0, 8, 1.32, 1.56, 0.44, FM.ironDark);
      body.addPrism(0, deckY + 0.08, 0, 8, 1.8, 1.84, 0.18, M.asphalt);
      body.addBox(-0.34, deckY + 0.175, 0, 0.16, 0.03, 0.98, M.faction2);
      body.addBox(0.34, deckY + 0.175, 0, 0.16, 0.03, 0.98, M.faction2);
      body.addBox(0, deckY + 0.175, 0, 0.68, 0.03, 0.16, M.faction2);
      for (const [bx, bz] of [
        [-1.38, -1.04],
        [1.38, -1.04],
        [-1.38, 1.04],
        [1.38, 1.04],
      ]) {
        body.addBox(bx, deckY + 0.22, bz, 0.18, 0.14, 0.18, M.steel);
        body.addBox(bx, deckY + 0.32, bz, 0.12, 0.08, 0.12, FM.furnaceGlow);
      }
      // Armored ATC corner bunker & twin pressurized fuel drums
      body.addBox(-1.34, y0 + 0.72, -1.32, 0.78, 1.38, 0.78, M.gunmetal);
      addCantileverCabin(body, -1.3, y0 + 1.48, -1.26, 0.9, 0.44, 0.88, M.faction2, FM.furnaceGlow, '+z');
      body.addCylinder(0.95, y0 + 0.36, -1.46, 0.2, 0.2, 0.82, 8, { ...M.faction1, axis: 'z' });
      body.addCylinder(1.38, y0 + 0.36, -1.46, 0.2, 0.2, 0.82, 8, { ...M.rust, axis: 'z' });

      const beacon = new MeshBuilder();
      beacon.addCylinder(0, 0.22, 0, 0.04, 0.05, 0.44, 6, M.steel);
      beacon.addBox(0, 0.48, 0, 0.13, 0.13, 0.13, M.redNeon);
      return makeModel(
        'helipad',
        {
          body: makePart(body),
          beacon: makePart(beacon, [-1.38, y0 + 1.78, -1.34]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 12. turret (1x1)
    const turret = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 1, 1);
      body.addPrism(0, y0 + 0.34, 0, 8, 0.72, 0.88, 0.68, M.gunmetal);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 0.74, y0 + 0.3, Math.sin(a) * 0.74, 0.24, 0.6, 0.24, FM.ironDark);
      }
      addSlitWindow(body, 0, y0 + 0.4, 0.74, 0.34, 0.1, 0.06, FM.furnaceGlow, 0);
      body.addCylinder(0, y0 + 0.72, 0, 0.54, 0.6, 0.14, 10, M.steel);

      const t = new MeshBuilder();
      t.addPrism(0, 0.24, -0.06, 4, 0.38, 0.56, 0.48, { ...M.gunmetal, aspectX: 0.98, aspectZ: 1.24 });
      t.addBox(0, 0.32, -0.44, 0.58, 0.32, 0.34, M.steel);
      t.addBox(-0.46, 0.22, 0.02, 0.12, 0.3, 0.58, M.faction1);
      t.addBox(0.46, 0.22, 0.02, 0.12, 0.3, 0.58, M.faction1);
      t.addBox(0.18, 0.5, 0.06, 0.16, 0.12, 0.16, FM.furnaceGlow);

      const barrel = new MeshBuilder();
      for (const bx of [-0.17, 0.17]) {
        barrel.addCylinder(bx, 0, 0.22, 0.08, 0.09, 0.44, 7, { ...M.steel, axis: 'z' });
        barrel.addCylinder(bx, 0, 0.64, 0.048, 0.056, 0.48, 7, { ...FM.ironDark, axis: 'z' });
        barrel.addCylinder(bx, 0, 0.9, 0.07, 0.06, 0.12, 7, { ...M.faction2, axis: 'z' });
      }
      return makeModel(
        'turret',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.78, 0]),
          barrel: makePart(barrel, [0, 0.22, 0.34], 'turret'),
        },
        { w: 1, h: 1 }
      );
    })();

    // 13. hive (2x2) — Armored hexagonal drone-launch citadel
    const hive = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addPrism(0, y0 + 0.42, 0, 6, 1.38, 1.66, 0.84, M.gunmetal);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        body.addBox(Math.cos(a) * 1.48, y0 + 0.38, Math.sin(a) * 1.48, 0.3, 0.74, 0.32, {
          ...FM.ironDark,
          rot: [0.22, -a + Math.PI * 0.5, 0],
        });
      }
      addHazardBar(body, 0, y0 + 0.2, 1.58, 1.6, 0.22, 0.08, 6, 'x');
      body.addCylinder(0, y0 + 0.88, 0, 0.96, 1.06, 0.16, 10, M.steel);

      const t = new MeshBuilder();
      t.addPrism(0, 0.28, 0, 6, 0.96, 1.08, 0.52, FM.ironDark);
      t.addBox(0, 0.54, -0.22, 0.86, 0.18, 0.68, M.faction1);
      // 6-cell hexagonal launch tubes glowing molten-amber
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const lx = Math.cos(a) * 0.48;
        const lz = Math.sin(a) * 0.44 + 0.12;
        t.addCylinder(lx, 0.62, lz, 0.13, 0.14, 0.42, 6, { ...M.steel, rot: [0.28, 0, 0] });
        t.addCylinder(lx, 0.8, lz + 0.08, 0.09, 0.09, 0.08, 6, { ...FM.furnaceGlow, rot: [0.28, 0, 0] });
      }
      return makeModel(
        'hive',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.94, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 14. emptower (2x2)
    const emptower = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addPrism(0, y0 + 0.36, 0, 8, 1.32, 1.56, 0.72, M.gunmetal);
      addHazardBar(body, 0, y0 + 0.18, 1.48, 1.32, 0.2, 0.08, 6, 'x');
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 1.16, y0 + 0.58, Math.sin(a) * 1.16, 0.28, 1.16, 0.46, {
          ...M.faction1,
          rot: [0.22, -a + Math.PI * 0.5, 0],
        });
      }
      body.addCylinder(0, y0 + 1.88, 0, 0.28, 0.44, 1.98, 8, M.steel);
      for (let r = 0; r < 3; r++) {
        const ry = y0 + 1.34 + r * 0.52;
        const rad = 0.68 - r * 0.11;
        body.addCylinder(0, ry, 0, rad, rad, 0.12, 10, M.copper);
        body.addCylinder(0, ry + 0.09, 0, rad * 0.8, rad * 0.8, 0.06, 10, M.cyanGlow);
      }
      const ring = new MeshBuilder();
      addHoloRing(ring, 0.64, 8, 0.1, 0.12, M.cyanGlow, 0);
      ring.addPrism(0, 0.26, 0, 8, 0.28, 0.4, 0.32, M.chalk);
      ring.addCylinder(0, 0.52, 0, 0.2, 0.24, 0.22, 8, M.cyanGlow);
      return makeModel(
        'emptower',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.86, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 15. sam (1x1)
    const sam = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 1, 1);
      body.addPrism(0, y0 + 0.34, 0, 8, 0.7, 0.86, 0.68, M.concrete);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 0.72, y0 + 0.32, Math.sin(a) * 0.72, 0.22, 0.64, 0.22, FM.ironDark);
      }
      body.addCylinder(0, y0 + 0.72, 0, 0.54, 0.6, 0.14, 10, M.steel);

      const t = new MeshBuilder();
      t.addBox(0, 0.22, -0.06, 0.46, 0.38, 0.56, M.gunmetal);
      t.addBox(0, 0.52, -0.08, 0.22, 0.18, 0.18, M.chalk);
      t.addBox(0, 0.52, 0.03, 0.16, 0.1, 0.05, FM.furnaceGlow);
      t.addCylinder(0, 0.3, 0.04, 0.09, 0.09, 1.18, 8, { ...M.steel, axis: 'x' });
      for (const sx of [-1, 1]) {
        const pod = new MeshBuilder();
        pod.addBox(0, 0, 0, 0.38, 0.4, 0.76, FM.ironDark);
        pod.addBox(sx * 0.19, 0, 0, 0.05, 0.24, 0.64, M.faction1);
        for (const ox of [-0.09, 0.09]) {
          for (const oy of [-0.09, 0.09]) {
            pod.addCone(ox, oy, 0.44, 0.05, 0.16, 6, { ...M.faction2, axis: 'z' });
          }
        }
        t.merge(pod, sx * 0.44, 0.36, 0.06, -0.48, 0, 0);
      }
      return makeModel(
        'sam',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.78, 0]),
        },
        { w: 1, h: 1 }
      );
    })();

    // 16. obelisk (1x1)
    const obelisk = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 1, 1);
      body.addPrism(0, y0 + 1.06, 0, 8, 0.32, 0.6, 2.12, FM.ironDark);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 0.58, y0 + 0.4, Math.sin(a) * 0.58, 0.24, 0.8, 0.46, {
          ...M.gunmetal,
          rot: [0.28, -a + Math.PI * 0.5, 0],
        });
        body.addBox(Math.cos(a) * 0.6, y0 + 0.44, Math.sin(a) * 0.6, 0.1, 0.48, 0.1, {
          ...M.faction1,
          rot: [0.28, -a + Math.PI * 0.5, 0],
        });
        body.addBox(Math.cos(a) * 0.28, y0 + 2.2, Math.sin(a) * 0.28, 0.14, 0.38, 0.14, M.steel);
      }
      addSlitWindow(body, 0, y0 + 1.25, 0.42, 0.18, 0.56, 0.06, FM.furnaceGlow, 0);

      const crystal = new MeshBuilder();
      crystal.addPrism(0, 0.24, 0, 6, 0.26, 0.15, 0.46, { ...FM.furnaceGlow, capTop: false });
      crystal.addPrism(0, 0.64, 0, 6, 0, 0.26, 0.36, { ...M.amberGlow, capBottom: false });
      return makeModel(
        'obelisk',
        {
          body: makePart(body),
          crystal: makePart(crystal, [0, y0 + 2.26, 0]),
        },
        { w: 1, h: 1 }
      );
    })();

    // 16b. artillery (2x2) — Earthshaker Counter-Battery Howitzer
    const artillery = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 2, 2);
      body.addPrism(0, y0 + 0.36, 0, 8, 1.32, 1.56, 0.72, M.gunmetal);
      addHazardBar(body, 0, y0 + 0.18, 1.48, 1.28, 0.16, 0.08, 6, 'x');
      body.addCylinder(0, y0 + 0.78, 0, 0.92, 0.98, 0.16, 10, M.steel);

      const t = new MeshBuilder();
      t.addCylinder(0, 0.16, 0, 0.84, 0.92, 0.32, 10, FM.ironDark);
      t.addBeveledBox(0, 0.62, -0.14, 1.18, 0.76, 1.12, 0.06, M.gunmetal);
      t.addBox(0, 0.82, 0.48, 1.24, 0.64, 0.2, M.faction1);

      const bRaw = new MeshBuilder();
      bRaw.addCylinder(0, 0, 1.1, 0.2, 0.28, 2.35, 10, { ...M.steel, axis: 'z' });
      bRaw.addCylinder(0, 0, 2.32, 0.28, 0.24, 0.32, 8, { ...M.faction2, axis: 'z' });
      const barrel = new MeshBuilder();
      barrel.merge(bRaw, 0, 0, 0, -0.44, 0, 0);

      return makeModel(
        'artillery',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.84, 0]),
          barrel: makePart(barrel, [0, 0.76, 0.2], 'turret'),
        },
        { w: 2, h: 2 }
      );
    })();

    // 17. superweapon (3x3) — Brutalist orbital-cannon silo
    const superweapon = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 3, 3);
      body.addPrism(0, y0 + 0.52, 0, 8, 2.15, 2.54, 1.04, M.gunmetal);
      body.addPrism(0, y0 + 1.24, 0, 8, 1.54, 1.92, 0.48, FM.ironDark);
      addHazardBar(body, 0, y0 + 0.2, 2.42, 1.66, 0.24, 0.08, 8, 'x');
      addCantileverCabin(body, -1.68, y0 + 0.94, 1.44, 0.82, 0.56, 0.82, M.faction2, FM.furnaceGlow, '+z');
      // Towering central heavy orbital-cannon silo barrel
      body.addCylinder(0, y0 + 2.55, 0, 0.66, 0.92, 2.35, 8, M.steel);
      body.addCylinder(0, y0 + 2.3, 0, 0.94, 0.98, 0.24, 8, M.faction1);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.48, y0 + 1.82, sa * 1.48, 0.34, 3.25, 0.42, {
          ...FM.ironDark,
          rot: [0.34, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 0.84, y0 + 3.72, sa * 0.84, 0.26, 0.78, 0.26, { ...M.faction1, rot: [0, -a, 0] });
      }

      const ring = new MeshBuilder();
      addHoloRing(ring, 1.12, 8, 0.14, 0.16, FM.furnaceGlow, -0.26);
      addHoloRing(ring, 1.04, 8, 0.12, 0.14, M.faction2, 0.28);

      const crystal = new MeshBuilder();
      crystal.addCylinder(0, 0.28, 0, 0.46, 0.34, 0.56, 8, FM.furnaceGlow);
      crystal.addPrism(0, 0.76, 0, 6, 0, 0.46, 0.48, M.amberGlow);
      return makeModel(
        'superweapon',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.86, 0]),
          crystal: makePart(crystal, [0, y0 + 3.5, 0]),
        },
        { w: 3, h: 3 }
      );
    })();

    // Helper for Ironbloom directional wall spans (seamless +-1.04 tile welding)
    function makeIronConnParts(y0: number, wallHeight: number): Record<string, ModelPart<CpuMesh>> {
      const dirs: Array<[string, number, number, boolean]> = [
        ['connN', 0, -0.72, false],
        ['connE', 0.72, 0, true],
        ['connS', 0, 0.72, false],
        ['connW', -0.72, 0, true],
      ];
      const out: Record<string, ModelPart<CpuMesh>> = {};
      for (const [key, cx, cz, alongX] of dirs) {
        const mb = new MeshBuilder();
        const wMain = alongX ? 0.66 : 0.72;
        const dMain = alongX ? 0.72 : 0.66;
        mb.addBeveledBox(cx, y0 + 0.14, cz, alongX ? 0.68 : 0.92, 0.28, alongX ? 0.92 : 0.68, 0.04, FM.ironDark);
        mb.addBox(cx, y0 + wallHeight * 0.5 + 0.1, cz, wMain, wallHeight, dMain, M.gunmetal);
        mb.addBox(cx, y0 + wallHeight + 0.18, cz, alongX ? 0.68 : 0.8, 0.14, alongX ? 0.8 : 0.68, M.steel);
        mb.addBox(cx, y0 + 0.34, cz, alongX ? 0.64 : 0.78, 0.1, alongX ? 0.78 : 0.64, M.faction1);
        out[key] = makePart(mb);
      }
      return out;
    }

    // 18. wall (1x1) — Ironbloom Heavy Ribbed Steel Blast Wall (3 tiers)
    const wall = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 1, 1);
      body.addBeveledBox(0, y0 + 0.72, 0, 1.04, 1.44, 1.04, 0.08, FM.ironDark);
      body.addBox(0, y0 + 0.82, 0, 0.9, 1.24, 0.9, M.gunmetal);
      body.addBox(0, y0 + 1.5, 0, 1.06, 0.16, 1.06, M.steel);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          body.addBox(sx * 0.44, y0 + 0.76, sz * 0.44, 0.22, 1.48, 0.22, M.faction1);
        }
      }
      addHazardBar(body, 0, y0 + 0.22, 0.53, 0.76, 0.14, 0.05, 4, 'x');
      addHazardBar(body, 0, y0 + 0.22, -0.53, 0.76, 0.14, 0.05, 4, 'x');

      const tier2 = new MeshBuilder();
      tier2.addBeveledBox(0, y0 + 1.66, 0, 1.18, 0.26, 1.18, 0.05, FM.ironDark);
      for (const s of [-0.38, 0.38]) {
        tier2.addBox(s, y0 + 1.88, -0.44, 0.24, 0.22, 0.18, M.steel);
        tier2.addBox(s, y0 + 1.88, 0.44, 0.24, 0.22, 0.18, M.steel);
      }
      tier2.addBox(0, y0 + 0.96, 0, 1.16, 0.28, 1.16, M.steel);

      const tier3 = new MeshBuilder();
      tier3.addBox(0, y0 + 1.98, 0, 0.92, 0.18, 0.92, FM.furnaceGlow);
      tier3.addBox(0, y0 + 2.12, 0, 0.62, 0.14, 0.62, M.steel);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          tier3.addBox(sx * 0.52, y0 + 1.4, sz * 0.52, 0.18, 0.86, 0.18, M.faction2);
        }
      }

      const conns = makeIronConnParts(y0, 1.24);
      return makeModel(
        'wall',
        {
          body: makePart(body),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
        },
        { w: 1, h: 1 }
      );
    })();

    // 19. wallturret (1x1) — Ironbloom Twin-Autocannon Blast Bastion
    const wallturret = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 1, 1);
      body.addBeveledBox(0, y0 + 0.72, 0, 1.14, 1.44, 1.14, 0.08, FM.ironDark);
      body.addBox(0, y0 + 0.84, 0, 1.0, 1.26, 1.0, M.gunmetal);
      body.addCylinder(0, y0 + 1.54, 0, 0.56, 0.62, 0.18, 10, M.steel);
      addSlitWindow(body, 0, y0 + 0.96, 0.53, 0.42, 0.1, 0.05, FM.furnaceGlow, 0);

      const tier2 = new MeshBuilder();
      tier2.addCylinder(0, y0 + 1.62, 0, 0.66, 0.7, 0.14, 10, M.faction1);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          tier2.addBox(sx * 0.54, y0 + 0.88, sz * 0.54, 0.24, 1.18, 0.24, M.steel);
        }
      }

      const tier3 = new MeshBuilder();
      tier3.addCylinder(0, y0 + 1.72, 0, 0.7, 0.72, 0.09, 10, FM.furnaceGlow);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          tier3.addBox(sx * 0.56, y0 + 1.52, sz * 0.56, 0.14, 0.36, 0.14, M.faction2);
        }
      }

      const wt = new MeshBuilder();
      wt.addPrism(0, 0.2, -0.04, 8, 0.44, 0.5, 0.38, M.gunmetal);
      wt.addBox(0, 0.28, -0.34, 0.52, 0.24, 0.26, FM.ironDark);
      wt.addBox(0.24, 0.4, 0.04, 0.14, 0.1, 0.14, FM.furnaceGlow);

      const barrel = new MeshBuilder();
      for (const bx of [-0.14, 0.14]) {
        barrel.addCylinder(bx, 0, 0.2, 0.055, 0.065, 0.4, 7, { ...M.steel, axis: 'z' });
        barrel.addCylinder(bx, 0, 0.56, 0.04, 0.045, 0.42, 7, { ...FM.ironDark, axis: 'z' });
        barrel.addCylinder(bx, 0, 0.78, 0.06, 0.05, 0.09, 7, { ...M.faction1, axis: 'z' });
      }

      const conns = makeIronConnParts(y0, 1.18);
      return makeModel(
        'wallturret',
        {
          body: makePart(body),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
          turret: makePart(wt, [0, y0 + 1.66, 0]),
          barrel: makePart(barrel, [0, 0.2, 0.28], 'turret'),
        },
        { w: 1, h: 1 }
      );
    })();

    // 20. wallgate (1x1) — Ironbloom Blast Gatehouse
    const wallgate = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 1, 1);
      // Twin heavily armored gatehouse bastions flanking the pass-through portal
      for (const sx of [-1, 1]) {
        body.addBeveledBox(sx * 0.72, y0 + 0.72, 0, 0.48, 1.44, 1.1, 0.06, FM.ironDark);
        body.addBox(sx * 0.72, y0 + 0.8, 0, 0.36, 1.24, 0.96, M.gunmetal);
        body.addBox(sx * 0.72, y0 + 1.48, 0, 0.42, 0.16, 1.02, M.steel);
      }
      // Overhead reinforced gatehouse bridge arch & status chevrons
      body.addBeveledBox(0, y0 + 1.54, 0, 1.76, 0.34, 0.92, 0.05, FM.ironDark);
      body.addBox(0, y0 + 1.74, 0, 1.46, 0.14, 0.74, M.steel);
      addSlitWindow(body, 0, y0 + 1.56, 0.47, 0.72, 0.1, 0.05, FM.furnaceGlow, 0);
      addSlitWindow(body, 0, y0 + 1.56, -0.47, 0.72, 0.1, 0.05, FM.furnaceGlow, 0);

      // Retractable central blast door slab
      const gateDoor = new MeshBuilder();
      gateDoor.addBox(0, 0, 0, 0.94, 1.24, 0.42, M.gunmetal);
      gateDoor.addBox(0, 0.12, 0, 0.86, 0.16, 0.48, M.faction1);
      gateDoor.addBox(0, -0.22, 0, 0.86, 0.14, 0.48, M.steel);

      const tier2 = new MeshBuilder();
      for (const sx of [-1, 1]) {
        tier2.addBox(sx * 0.72, y0 + 1.62, 0, 0.5, 0.24, 1.12, M.faction1);
      }
      const tier3 = new MeshBuilder();
      tier3.addBox(0, y0 + 1.84, 0, 1.2, 0.1, 0.42, FM.furnaceGlow);

      const conns = makeIronConnParts(y0, 1.18);
      return makeModel(
        'wallgate',
        {
          body: makePart(body),
          gateDoor: makePart(gateDoor, [0, y0 + 0.68, 0]),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
        },
        { w: 1, h: 1 }
      );
    })();

    // 22. launchpad (4x4) — Ironbloom Mechazilla Steel Lattice Spaceport & Flame-Trench Pad
    const launchpad = (() => {
      const body = new MeshBuilder();
      const y0 = addIronPad(body, 4, 4);
      // Central oct-ring flame trench & blast deflector deck
      body.addPrism(0, y0 + 0.22, 0, 8, 2.25, 2.55, 0.44, FM.ironDark);
      body.addCylinder(0, y0 + 0.46, 0, 1.48, 1.48, 0.1, 12, M.recess);
      body.addPrism(0, y0 + 0.52, 0, 8, 1.65, 1.72, 0.08, FM.furnaceGlow);
      // Angled dual blast deflectors flanking the trench
      body.addBeveledBox(0, y0 + 0.54, 2.25, 2.6, 0.46, 0.85, 0.06, { ...M.steel, rot: [-0.42, 0, 0] });
      body.addBeveledBox(2.25, y0 + 0.54, 0, 0.85, 0.46, 2.6, 0.06, { ...M.steel, rot: [0, 0, 0.42] });
      // Towering Mechazilla steel lattice catch tower (x: 0, z: -2.35)
      for (const ox of [-0.42, 0.42]) {
        for (const oz of [-0.36, 0.36]) {
          body.addBox(ox, y0 + 3.45, -2.35 + oz, 0.16, 6.8, 0.16, M.steel);
        }
      }
      for (let tier = 0; tier < 6; tier++) {
        body.addBeveledBox(
          0,
          y0 + 0.72 + tier * 1.12,
          -2.35,
          1.12,
          0.22,
          1.0,
          0.04,
          tier % 2 === 0 ? M.faction1 : FM.ironDark
        );
      }
      body.addBox(0, y0 + 7.15, -2.35, 0.14, 0.9, 0.14, M.steel);
      body.addBox(0, y0 + 7.62, -2.35, 0.28, 0.2, 0.28, FM.furnaceGlow);
      // Twin cryogenic propellant spheres + fueling pipes
      for (const cz of [-2.35, -0.85]) {
        body.addCylinder(2.45, y0 + 0.92, cz, 0.58, 0.58, 1.35, 10, M.chalk);
        body.addBox(2.45, y0 + 0.95, cz, 1.24, 0.2, 1.24, M.faction1);
      }
      addPipeBundle(body, 1.72, y0 + 0.3, y0 + 0.32, -1.6, 2, 0.08, 0.24, 'z', M.steel);
      // Launch control bunker
      body.addBeveledBox(-2.15, y0 + 0.65, 2.25, 1.95, 1.12, 1.35, 0.08, FM.ironDark);
      addSlitWindow(body, -2.15, y0 + 0.82, 1.56, 1.35, 0.22, 0.06, FM.furnaceGlow, 0);

      // Articulated Mechazilla carriage & hydraulic chopstick catch arms
      const catchCarriage = new MeshBuilder();
      catchCarriage.addBeveledBox(0, 0, -0.1, 1.32, 0.52, 0.68, 0.05, FM.ironDark);
      catchCarriage.addBox(0, 0, 0.22, 1.26, 0.22, 0.22, M.faction1);

      const chopstickL = new MeshBuilder();
      chopstickL.addBeveledBox(0, 0, 1.1, 0.24, 0.32, 2.25, 0.04, M.steel);
      chopstickL.addBox(0.08, 0.04, 1.15, 0.12, 0.2, 2.0, M.faction2);

      const chopstickR = new MeshBuilder();
      chopstickR.addBeveledBox(0, 0, 1.1, 0.24, 0.32, 2.25, 0.04, M.steel);
      chopstickR.addBox(-0.08, 0.04, 1.15, 0.12, 0.2, 2.0, M.faction2);

      return makeModel(
        'launchpad',
        {
          body: makePart(body),
          catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
          chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage'),
          chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage'),
        },
        { w: 4, h: 4 }
      );
    })();

    return {
      yard,
      power,
      refinery,
      silo,
      extractor,
      alloysilo,
      droidbay,
      factory,
      radar,
      launchpad,
      repairbay,
      tech,
      helipad,
      turret,
      hive,
      emptower,
      sam,
      obelisk,
      artillery,
      superweapon,
      wall,
      wallturret,
      wallgate,
    };
  }

  /* ==========================================================================
   * 2. GLASSBONE COLLECTIVE — Stealth-Faceted Anduril / Corporate Arcology (20)
   * ========================================================================*/
  function buildGlassbone() {
    // 1. yard (3x3) — Sweeping split-wing F-117 stealth corporate command arcology
    const yard = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 3, 3);
      // Left & right angular swept stealth wings framing glowing cyan atrium canyon
      body.addPrism(-1.26, y0 + 0.92, -0.1, 4, 0.78, 1.38, 1.84, { ...FM.chromeWhite, aspectX: 0.82, aspectZ: 1.48 });
      body.addPrism(1.26, y0 + 1.18, -0.22, 4, 0.72, 1.34, 2.36, { ...FM.obsidian, aspectX: 0.8, aspectZ: 1.45 });
      // Cantilevered central sky-bridge & faction-colored stealth chevron crown
      body.addBeveledBox(0, y0 + 1.38, 0.35, 3.35, 0.46, 1.42, 0.08, FM.obsidian);
      body.addBox(0, y0 + 1.64, 0.35, 3.12, 0.14, 0.56, M.faction1);
      body.addBox(0, y0 + 1.38, 1.08, 2.55, 0.18, 0.08, FM.holoCyan);
      // Recessed glowing glass canyon floor & angled wing fins
      body.addBox(0, y0 + 0.24, 0.15, 0.96, 0.44, 2.75, FM.obsidian);
      body.addBox(0, y0 + 0.48, 0.15, 0.52, 0.08, 2.55, FM.holoCyan);
      for (const sx of [-1, 1]) {
        body.addBox(sx * 2.08, y0 + 0.72, 0.25, 0.16, 1.42, 2.1, { ...M.faction1, rot: [0, 0, sx * 0.26] });
      }
      // Tall white ceramic telemetry fin on right tower
      body.addBox(1.28, y0 + 2.68, -0.45, 0.18, 1.25, 0.92, FM.chromeWhite);
      body.addBox(1.28, y0 + 2.72, 0.04, 0.1, 1.05, 0.08, FM.holoCyan);

      const radar = new MeshBuilder();
      radar.addCylinder(0, 0.18, 0, 0.1, 0.16, 0.36, 6, FM.obsidian);
      radar.addBox(0, 0.52, 0, 1.22, 0.16, 0.14, FM.chromeWhite);
      radar.addBox(0, 0.52, 0.09, 1.04, 0.08, 0.05, FM.holoCyan);

      const crane = new MeshBuilder();
      crane.addBox(0, 0.1, 0.32, 0.18, 0.14, 1.42, FM.chromeWhite);
      crane.addBox(0, 0.06, 1.05, 0.62, 0.08, 0.36, FM.holoCyan);
      crane.addBox(0, 0.16, -0.34, 0.36, 0.22, 0.42, M.faction1);

      return makeModel(
        'yard',
        {
          body: makePart(body),
          radar: makePart(radar, [1.28, y0 + 3.28, -0.45]),
          crane: makePart(crane, [-1.2, y0 + 1.92, 0.05]),
        },
        { w: 3, h: 3 }
      );
    })();

    // 2. power (2x2) — Faceted stealth petal cradle with levitating cyan holographic torus
    const power = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.32, 0, 6, 1.1, 1.48, 0.64, FM.obsidian);
      body.addCylinder(0, y0 + 1.18, 0, 0.24, 0.38, 1.56, 8, FM.holoCyan);
      // 4 razor-angled white/obsidian stealth containment petals leaning inward
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.08, y0 + 1.04, sa * 1.08, 0.46, 1.62, 0.18, {
          ...FM.chromeWhite,
          rot: [0.3, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 1.18, y0 + 0.88, sa * 1.18, 0.22, 1.12, 0.08, {
          ...M.faction1,
          rot: [0.3, -a + Math.PI * 0.5, 0],
        });
      }
      const ring = new MeshBuilder();
      addHoloRing(ring, 0.88, 10, 0.1, 0.12, FM.holoCyan, 0);
      addHoloRing(ring, 0.62, 8, 0.08, 0.08, FM.holoIce, 0.22);
      return makeModel(
        'power',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 1.72, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 3. refinery (3x2) — Cantilevered white-chrome magnetic prism-siphon terminal
    const refinery = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 3, 2);
      // Left sweeping stealth processing wing
      body.addPrism(-1.05, y0 + 0.72, -0.05, 4, 1.12, 1.56, 1.44, { ...FM.chromeWhite, aspectX: 1.05, aspectZ: 1.15 });
      body.addBox(-1.05, y0 + 0.74, 1.24, 1.85, 0.24, 0.14, FM.holoCyan);
      body.addBox(-1.05, y0 + 1.48, -0.05, 2.2, 0.18, 1.95, FM.obsidian);
      body.addBox(-1.05, y0 + 1.6, 0.45, 1.65, 0.1, 0.42, M.faction1);
      // Clean recessed right docking deck + cantilevered white bridge arch
      body.addBox(1.38, y0 + 0.06, 0.55, 1.65, 0.1, 2.35, FM.obsidian);
      body.addBox(1.38, y0 + 0.12, 0.55, 0.26, 0.04, 2.05, FM.holoCyan);
      body.addBox(1.38, y0 + 1.42, -0.45, 1.86, 0.24, 0.96, FM.chromeWhite);
      body.addBox(2.22, y0 + 0.74, -0.45, 0.22, 1.38, 0.92, FM.obsidian);
      // Twin vertical crystalline prism separation columns
      for (const sx of [1.05, 1.72]) {
        body.addPrism(sx, y0 + 2.05, -0.58, 6, 0.22, 0.32, 1.05, FM.obsidian);
        body.addPrism(sx, y0 + 2.25, -0.58, 6, 0.14, 0.14, 0.85, M.greenGlow);
      }
      // Sleek rear-left cryo-vapor condenser exhaust stack
      body.addPrism(-1.78, y0 + 1.94, -0.76, 6, 0.13, 0.19, 1.02, FM.obsidian);
      body.addPrism(-1.78, y0 + 2.4, -0.76, 6, 0.16, 0.16, 0.1, FM.holoCyan);

      const beacon = new MeshBuilder();
      beacon.addPrism(0, 0.22, 0, 4, 0.04, 0.22, 0.44, FM.holoCyan);
      return makeModel(
        'refinery',
        {
          body: makePart(body),
          beacon: makePart(beacon, [-1.55, y0 + 1.68, -0.55]),
        },
        { w: 3, h: 2, smokeAnchors: [[-1.78, y0 + 2.45, -0.76]] }
      );
    })();

    // 4. silo (2x2) — 4 faceted stealth prism vaults
    const silo = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      const cargo = new MeshBuilder();
      for (const [tx, tz] of [
        [-0.78, -0.78],
        [0.78, -0.78],
        [-0.78, 0.78],
        [0.78, 0.78],
      ]) {
        body.addPrism(tx, y0 + 0.18, tz, 6, 0.56, 0.64, 0.36, FM.obsidian);
        body.addPrism(tx, y0 + 1.66, tz, 6, 0.34, 0.56, 0.3, FM.chromeWhite);
        for (let r = 0; r < 3; r++) {
          const a = (r / 3) * Math.PI * 2;
          body.addBox(tx + Math.cos(a) * 0.5, y0 + 0.92, tz + Math.sin(a) * 0.5, 0.09, 1.24, 0.14, M.faction1);
        }
        cargo.addPrism(tx, 0.6, tz, 6, 0.38, 0.38, 1.2, FM.holoCyan);
      }
      body.addBox(0, y0 + 0.86, 0, 1.65, 0.16, 0.26, FM.obsidian);
      body.addBox(0, y0 + 0.86, 0, 0.26, 0.16, 1.65, FM.obsidian);
      return makeModel(
        'silo',
        {
          body: makePart(body),
          cargo: makePart(cargo, [0, y0 + 0.22, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 5. extractor (2x2) — Triangular stealth molecular reclaimer
    const extractor = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.38, 0, 3, 1.38, 1.72, 0.74, FM.obsidian);
      body.addPrism(0, y0 + 0.8, 0, 6, 0.78, 0.96, 0.24, FM.chromeWhite);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI * 0.16;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.12, y0 + 1.15, sa * 1.12, 0.24, 1.48, 0.42, {
          ...FM.chromeWhite,
          rot: [0.34, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 0.96, y0 + 1.18, sa * 0.96, 0.1, 1.24, 0.1, {
          ...M.faction1,
          rot: [0.34, -a + Math.PI * 0.5, 0],
        });
      }
      body.addCylinder(0, y0 + 1.16, 0, 0.3, 0.3, 0.56, 8, FM.holoCyan);

      const ring = new MeshBuilder();
      addHoloRing(ring, 0.74, 9, 0.09, 0.1, FM.holoCyan, 0);
      return makeModel(
        'extractor',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 1.62, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 5b. alloysilo (2x2) — Faceted Hexagonal Cryo-Alloy Vault Pods
    const alloysilo = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addBeveledBox(0, y0 + 0.24, 0, 2.66, 0.48, 2.46, 0.07, FM.obsidian);
      for (const [vx, vz] of [
        [-0.64, -0.58],
        [0.64, -0.58],
        [-0.64, 0.58],
        [0.64, 0.58],
      ]) {
        body.addPrism(vx, y0 + 0.88, vz, 6, 0.44, 0.52, 0.88, FM.chromeWhite);
        body.addPrism(vx, y0 + 1.38, vz, 6, 0.28, 0.44, 0.22, M.faction1);
        body.addCylinder(vx, y0 + 0.9, vz, 0.24, 0.24, 0.96, 6, FM.holoCyan);
      }
      body.addBox(0, y0 + 1.18, 0, 1.56, 0.14, 1.46, FM.stealthSlate);
      body.addBox(0, y0 + 1.28, 0, 0.56, 0.12, 0.56, FM.holoIce);
      return makeModel('alloysilo', { body: makePart(body) }, { w: 2, h: 2 });
    })();

    // 6. droidbay (2x2) — Razor-angled stealth delta drone fabrication pavilion
    const droidbay = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.56, -0.18, 4, 1.24, 1.72, 1.12, { ...FM.obsidian, aspectX: 1.08, aspectZ: 0.92 });
      // Swept forward-canted white stealth roof wing
      body.addBeveledBox(0, y0 + 1.22, 0.12, 2.75, 0.26, 2.45, 0.07, { ...FM.chromeWhite, rot: [0.1, 0, 0] });
      body.addBox(0, y0 + 1.38, -0.05, 1.65, 0.1, 1.85, M.faction1);
      // Wide luminous cyan front assembly aperture
      body.addBox(0, y0 + 0.44, 1.26, 1.85, 0.76, 0.16, M.recess);
      body.addBox(0, y0 + 0.86, 1.32, 1.98, 0.12, 0.1, FM.holoCyan);
      for (const sx of [-1, 1]) {
        body.addBox(sx * 1.28, y0 + 1.56, -0.45, 0.12, 0.78, 1.12, { ...FM.obsidian, rot: [0, 0, -sx * 0.26] });
      }
      const ring = new MeshBuilder();
      addHoloRing(ring, 0.56, 8, 0.07, 0.08, FM.holoCyan, 0);
      return makeModel(
        'droidbay',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 1.76, 0.1]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 7. factory (3x2) — Sweeping clean-room gull-wing stealth hangar
    const factory = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 3, 2);
      body.addBox(0, y0 + 0.05, 0, 4.6, 0.08, 3.28, FM.obsidian);
      body.addBox(0, y0 + 0.095, 0.25, 0.34, 0.03, 2.75, FM.holoCyan);
      // Angled white gull-wing side walls
      for (const sx of [-1, 1]) {
        body.addBox(sx * 2.15, y0 + 0.92, 0, 0.48, 1.78, 3.24, { ...FM.chromeWhite, rot: [0, 0, -sx * 0.18] });
        body.addBox(sx * 2.38, y0 + 0.92, 0, 0.12, 1.24, 2.85, { ...M.faction1, rot: [0, 0, -sx * 0.18] });
      }
      // Cantilevered upper stealth canopy beam & glass observation deck
      body.addBeveledBox(0, y0 + 1.82, -0.35, 4.45, 0.32, 2.35, 0.07, FM.obsidian);
      body.addBox(0, y0 + 1.84, 0.84, 3.85, 0.14, 0.1, FM.holoCyan);
      body.addBox(0, y0 + 0.94, -1.52, 3.85, 1.62, 0.22, FM.stealthSlate);
      body.addBox(0, y0 + 2.16, -0.55, 2.15, 0.38, 1.15, FM.chromeWhite);
      body.addBox(0, y0 + 2.18, 0.05, 1.82, 0.16, 0.08, FM.holoCyan);

      const crane = new MeshBuilder();
      crane.addBox(0, 0.04, 0, 3.4, 0.14, 0.26, FM.chromeWhite);
      crane.addBox(0, -0.1, 0, 0.72, 0.16, 0.46, M.faction1);
      crane.addBox(0, -0.24, 0, 0.48, 0.08, 0.22, FM.holoCyan);
      return makeModel(
        'factory',
        {
          body: makePart(body),
          crane: makePart(crane, [0, y0 + 1.64, 0.25]),
        },
        { w: 3, h: 2 }
      );
    })();

    // 8. radar (2x2) — Tall needle-spire corporate telemetry tower
    const radar = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.44, 0, 3, 1.15, 1.62, 0.88, FM.obsidian);
      body.addPrism(0, y0 + 1.15, 0, 6, 0.56, 0.94, 0.74, FM.chromeWhite);
      // Twin razor-thin vertical chrome mast blades framing cyan core
      body.addBox(-0.22, y0 + 2.38, 0, 0.12, 2.45, 0.44, FM.chromeWhite);
      body.addBox(0.22, y0 + 2.38, 0, 0.12, 2.45, 0.44, FM.obsidian);
      body.addBox(0, y0 + 2.38, 0, 0.1, 2.3, 0.12, FM.holoCyan);
      body.addBox(0, y0 + 0.95, 0.94, 0.96, 0.26, 0.46, M.faction1);

      const dish = new MeshBuilder();
      dish.addBox(0, 0.2, 0, 1.56, 0.22, 0.18, FM.obsidian);
      dish.addBox(0, 0.2, 0.11, 1.38, 0.1, 0.06, FM.holoCyan);
      dish.addPrism(0, 0.58, 0, 4, 0.04, 0.26, 0.58, FM.chromeWhite);
      return makeModel(
        'radar',
        {
          body: makePart(body),
          radar: makePart(dish, [0, y0 + 3.56, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 9. repairbay (2x2) — Open magnetic nano-repair cradle
    const repairbay = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addBox(0, y0 + 0.04, 0, 3.15, 0.08, 3.15, FM.obsidian);
      for (const sx of [-0.72, 0, 0.72]) {
        body.addBox(sx, y0 + 0.09, 0, 0.14, 0.03, 2.65, FM.holoCyan);
      }
      // 4 angled white nano-emitter pylons at corners
      for (const sx of [-1.42, 1.42]) {
        for (const sz of [-1.22, 1.22]) {
          body.addBox(sx, y0 + 0.88, sz, 0.24, 1.72, 0.28, { ...FM.chromeWhite, rot: [0, 0, sx > 0 ? 0.16 : -0.16] });
          body.addBox(sx * 0.88, y0 + 1.55, sz, 0.12, 0.22, 0.12, FM.holoCyan);
        }
        body.addBox(sx * 0.92, y0 + 1.72, 0, 0.18, 0.14, 2.55, M.faction1);
      }
      const crane = new MeshBuilder();
      crane.addBox(0, 0.05, 0, 2.86, 0.12, 0.24, FM.chromeWhite);
      crane.addBox(0, -0.06, 0, 1.15, 0.08, 0.14, FM.holoCyan);
      return makeModel(
        'repairbay',
        {
          body: makePart(body),
          crane: makePart(crane, [0, y0 + 1.82, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 10. tech (2x2) — 4 sweeping ceramic blades suspending cyan holographic telemetry ring
    const tech = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.36, 0, 8, 1.22, 1.56, 0.72, FM.obsidian);
      body.addPrism(0, y0 + 1.48, 0, 4, 0.42, 0.74, 1.85, FM.obsidian);
      body.addCylinder(0, y0 + 2.85, 0, 0.12, 0.22, 1.25, 8, FM.holoCyan);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.18, y0 + 1.62, sa * 1.18, 0.24, 2.75, 0.56, {
          ...FM.chromeWhite,
          rot: [0.22, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 1.28, y0 + 1.56, sa * 1.28, 0.1, 2.25, 0.12, {
          ...M.faction1,
          rot: [0.22, -a + Math.PI * 0.5, 0],
        });
      }
      const ring = new MeshBuilder();
      addHoloRing(ring, 1.02, 12, 0.09, 0.1, FM.holoCyan, 0);
      addHoloRing(ring, 0.72, 10, 0.07, 0.08, FM.holoIce, 0.38);
      return makeModel(
        'tech',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.95, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 11. helipad (2x2) — Glowing neon-lit diamond-hex stealth VTOL pad
    const helipad = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      const deckY = y0 + 0.38;
      body.addPrism(0, y0 + 0.19, 0, 6, 1.38, 1.62, 0.38, FM.obsidian);
      body.addPrism(0, deckY + 0.06, 0, 6, 1.84, 1.88, 0.12, FM.stealthSlate);
      // Glowing cyan perimeter ring + crisp stealth landing chevron
      addHoloRing(body, 1.52, 6, 0.1, 0.05, FM.holoCyan, deckY + 0.14);
      body.addBox(-0.28, deckY + 0.14, 0, 0.14, 0.03, 0.92, FM.chromeWhite);
      body.addBox(0.28, deckY + 0.14, 0, 0.14, 0.03, 0.92, FM.chromeWhite);
      body.addBox(0, deckY + 0.14, 0, 0.56, 0.03, 0.14, FM.holoCyan);
      // Sleek cantilevered glass-and-chrome ATC blade on back-left
      body.addBox(-1.38, y0 + 0.96, -1.32, 0.24, 1.88, 0.88, { ...FM.chromeWhite, rot: [0, 0.45, -0.14] });
      body.addBox(-1.26, y0 + 1.54, -1.16, 0.68, 0.36, 0.64, FM.obsidian);
      body.addBox(-1.2, y0 + 1.54, -0.84, 0.56, 0.14, 0.08, FM.holoCyan);

      const beacon = new MeshBuilder();
      beacon.addPrism(0, 0.2, 0, 4, 0.03, 0.14, 0.4, FM.holoCyan);
      return makeModel(
        'helipad',
        {
          body: makePart(body),
          beacon: makePart(beacon, [-1.3, y0 + 1.78, -1.2]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 12. turret (1x1) — F-117 stealth delta rail-turret
    const turret = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 1, 1);
      body.addPrism(0, y0 + 0.3, 0, 6, 0.66, 0.88, 0.6, FM.obsidian);
      body.addPrism(0, y0 + 0.62, 0, 6, 0.52, 0.64, 0.14, FM.chromeWhite);

      const t = new MeshBuilder();
      t.addPrism(0, 0.22, -0.04, 3, 0.36, 0.62, 0.4, { ...FM.obsidian, aspectX: 1.05, aspectZ: 1.32 });
      t.addBox(0, 0.38, -0.1, 0.44, 0.1, 0.68, FM.chromeWhite);
      t.addBox(0, 0.35, 0.26, 0.22, 0.07, 0.08, FM.holoCyan);
      t.addBox(-0.38, 0.22, -0.08, 0.09, 0.22, 0.58, M.faction1);
      t.addBox(0.38, 0.22, -0.08, 0.09, 0.22, 0.58, M.faction1);

      const barrel = new MeshBuilder();
      for (const bx of [-0.11, 0.11]) {
        barrel.addBox(bx, 0, 0.48, 0.06, 0.11, 0.96, FM.chromeWhite);
        barrel.addBox(bx, 0.05, 0.52, 0.04, 0.04, 0.86, FM.holoCyan);
      }
      return makeModel(
        'turret',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.7, 0]),
          barrel: makePart(barrel, [0, 0.22, 0.26], 'turret'),
        },
        { w: 1, h: 1 }
      );
    })();

    // 13. hive (2x2) — Sleek vertical VLS honeycomb stealth deck
    const hive = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.38, 0, 6, 1.48, 1.74, 0.76, FM.obsidian);
      body.addPrism(0, y0 + 0.8, 0, 6, 1.26, 1.44, 0.16, FM.chromeWhite);
      addHoloRing(body, 1.34, 6, 0.08, 0.06, FM.holoCyan, y0 + 0.89);

      const t = new MeshBuilder();
      t.addPrism(0, 0.2, 0, 6, 1.06, 1.18, 0.4, FM.obsidian);
      t.addPrism(0, 0.42, 0, 6, 0.88, 0.96, 0.08, M.faction1);
      // Sleek flush cyan-lit VLS honeycomb cells
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        t.addPrism(Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5, 6, 0.18, 0.2, 0.18, FM.chromeWhite);
        t.addPrism(Math.cos(a) * 0.5, 0.6, Math.sin(a) * 0.5, 6, 0.12, 0.12, 0.05, FM.holoCyan);
      }
      t.addPrism(0, 0.64, 0, 6, 0.16, 0.22, 0.28, FM.holoIce);
      return makeModel(
        'hive',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.9, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 14. emptower (2x2) — Twin-blade obsidian prism pylon with levitating concentric cyan halo
    const emptower = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.34, 0, 6, 1.18, 1.56, 0.68, FM.obsidian);
      for (const sx of [-0.46, 0.46]) {
        body.addBox(sx, y0 + 1.62, 0, 0.2, 2.55, 0.62, { ...FM.chromeWhite, rot: [0, 0, -sx * 0.14] });
        body.addBox(sx * 1.14, y0 + 1.52, 0, 0.09, 2.15, 0.18, { ...M.faction1, rot: [0, 0, -sx * 0.14] });
      }
      body.addCylinder(0, y0 + 1.85, 0, 0.14, 0.22, 2.4, 8, FM.holoCyan);

      const ring = new MeshBuilder();
      addHoloRing(ring, 0.96, 12, 0.09, 0.1, FM.holoCyan, 0);
      addHoloRing(ring, 0.64, 8, 0.07, 0.08, FM.holoIce, 0.34);
      ring.addPrism(0, 0.34, 0, 4, 0, 0.26, 0.46, FM.holoIce);
      return makeModel(
        'emptower',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.88, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 15. sam (1x1) — Triangular stealth precision interceptor launcher
    const sam = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 1, 1);
      body.addPrism(0, y0 + 0.3, 0, 3, 0.72, 0.96, 0.6, FM.obsidian);
      body.addPrism(0, y0 + 0.62, 0, 6, 0.48, 0.56, 0.12, FM.chromeWhite);

      const t = new MeshBuilder();
      t.addPrism(0, 0.24, -0.04, 4, 0.28, 0.42, 0.4, FM.obsidian);
      t.addBox(0, 0.48, 0.08, 0.22, 0.12, 0.14, FM.holoCyan);
      for (const sx of [-1, 1]) {
        const pod = new MeshBuilder();
        pod.addBeveledBox(0, 0, 0, 0.34, 0.3, 0.84, 0.04, FM.chromeWhite);
        pod.addBox(sx * 0.17, 0, 0, 0.05, 0.18, 0.7, M.faction1);
        pod.addBox(0, 0, 0.43, 0.24, 0.18, 0.06, FM.holoCyan);
        t.merge(pod, sx * 0.4, 0.36, 0.04, -0.52, 0, 0);
      }
      return makeModel(
        'sam',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.7, 0]),
        },
        { w: 1, h: 1 }
      );
    })();

    // 16. obelisk (1x1) — Split-prong stealth prism-lance spire
    const obelisk = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 1, 1);
      body.addPrism(0, y0 + 0.32, 0, 4, 0.64, 0.88, 0.64, FM.obsidian);
      // Twin razor-angled chrome/obsidian vertical prism blades
      for (const sx of [-0.3, 0.3]) {
        body.addBox(sx, y0 + 1.48, 0, 0.16, 2.24, 0.44, { ...FM.chromeWhite, rot: [0, 0, sx > 0 ? 0.08 : -0.08] });
        body.addBox(sx * 1.18, y0 + 1.38, 0, 0.08, 1.85, 0.14, { ...M.faction1, rot: [0, 0, sx > 0 ? 0.08 : -0.08] });
      }
      body.addBox(0, y0 + 1.38, 0, 0.09, 1.95, 0.09, FM.holoCyan);

      const crystal = new MeshBuilder();
      crystal.addPrism(0, 0.26, 0, 4, 0.24, 0.04, 0.36, { ...FM.holoCyan, capTop: false });
      crystal.addPrism(0, 0.62, 0, 4, 0, 0.24, 0.38, { ...FM.holoIce, capBottom: false });
      return makeModel(
        'obelisk',
        {
          body: makePart(body),
          crystal: makePart(crystal, [0, y0 + 2.34, 0]),
        },
        { w: 1, h: 1 }
      );
    })();

    // 16b. artillery (2x2) — Refractor Mortar-Spire
    const artillery = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 2, 2);
      body.addPrism(0, y0 + 0.4, 0, 6, 1.18, 1.52, 0.8, FM.obsidian);
      body.addPrism(0, y0 + 0.86, 0, 6, 0.88, 1.06, 0.16, FM.chromeWhite);

      const t = new MeshBuilder();
      t.addPrism(0, 0.24, 0, 6, 0.68, 0.82, 0.48, FM.obsidian);
      t.addBeveledBox(0, 0.64, -0.16, 0.96, 0.64, 0.96, 0.05, FM.stealthSlate);

      const bRaw = new MeshBuilder();
      bRaw.addCylinder(0, 0, 1.15, 0.18, 0.24, 2.25, 8, { ...FM.chromeWhite, axis: 'z' });
      bRaw.addCylinder(0, 0, 1.25, 0.1, 0.12, 2.38, 6, { ...FM.holoCyan, axis: 'z' });
      const barrel = new MeshBuilder();
      barrel.merge(bRaw, 0, 0, 0, -0.46, 0, 0);

      return makeModel(
        'artillery',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.92, 0]),
          barrel: makePart(barrel, [0, 0.72, 0.14], 'turret'),
        },
        { w: 2, h: 2 }
      );
    })();

    // 17. superweapon (3x3) — Sweeping 4-wing F-117 orbital-prism accelerator array
    const superweapon = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 3, 3);
      body.addPrism(0, y0 + 0.42, 0, 8, 2.15, 2.62, 0.84, FM.obsidian);
      body.addPrism(0, y0 + 0.96, 0, 4, 1.56, 2.02, 0.36, FM.stealthSlate);
      body.addCylinder(0, y0 + 2.2, 0, 0.28, 0.48, 2.85, 8, FM.holoCyan);
      // 4 tall inward-leaning white ceramic stealth accelerator fins
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.56, y0 + 2.18, sa * 1.56, 0.34, 3.65, 0.86, {
          ...FM.chromeWhite,
          rot: [0.24, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 1.76, y0 + 2.08, sa * 1.76, 0.14, 3.1, 0.2, {
          ...M.faction1,
          rot: [0.24, -a + Math.PI * 0.5, 0],
        });
      }

      const ring = new MeshBuilder();
      addHoloRing(ring, 1.38, 12, 0.1, 0.12, FM.holoCyan, -0.32);
      addHoloRing(ring, 1.02, 10, 0.08, 0.1, FM.holoIce, 0.34);

      const crystal = new MeshBuilder();
      crystal.addPrism(0, 0.34, 0, 6, 0.42, 0.06, 0.54, { ...FM.holoCyan, capTop: false });
      crystal.addPrism(0, 0.9, 0, 6, 0, 0.42, 0.62, { ...FM.holoIce, capBottom: false });
      return makeModel(
        'superweapon',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.95, 0]),
          crystal: makePart(crystal, [0, y0 + 3.55, 0]),
        },
        { w: 3, h: 3 }
      );
    })();

    function makeGlassConnParts(y0: number, wallHeight: number): Record<string, ModelPart<CpuMesh>> {
      const dirs: Array<[string, number, number, boolean]> = [
        ['connN', 0, -0.72, false],
        ['connE', 0.72, 0, true],
        ['connS', 0, 0.72, false],
        ['connW', -0.72, 0, true],
      ];
      const out: Record<string, ModelPart<CpuMesh>> = {};
      for (const [key, cx, cz, alongX] of dirs) {
        const mb = new MeshBuilder();
        mb.addBox(cx, y0 + 0.12, cz, alongX ? 0.68 : 0.76, 0.24, alongX ? 0.76 : 0.68, FM.obsidian);
        mb.addBox(
          cx,
          y0 + wallHeight * 0.5 + 0.12,
          cz,
          alongX ? 0.66 : 0.56,
          wallHeight,
          alongX ? 0.56 : 0.66,
          FM.chromeWhite
        );
        mb.addBox(cx, y0 + wallHeight + 0.18, cz, alongX ? 0.68 : 0.24, 0.1, alongX ? 0.24 : 0.68, FM.holoCyan);
        out[key] = makePart(mb);
      }
      return out;
    }

    // 18. wall (1x1) — Glassbone Ceramic Aegis & Laser Fence Barrier (3 tiers)
    const wall = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 1, 1);
      body.addPrism(0, y0 + 0.68, 0, 6, 0.54, 0.68, 1.36, FM.stealthSlate);
      body.addPrism(0, y0 + 0.88, 0, 6, 0.42, 0.54, 1.12, FM.chromeWhite);
      body.addPrism(0, y0 + 1.5, 0, 6, 0.34, 0.46, 0.14, FM.holoCyan);
      body.addBox(0, y0 + 0.72, 0, 0.82, 0.18, 0.82, M.faction1);

      const tier2 = new MeshBuilder();
      tier2.addBox(0, y0 + 1.24, 0, 1.06, 0.2, 1.06, FM.obsidian);
      for (const a of [0.25, 0.75, 1.25, 1.75]) {
        const ang = a * Math.PI;
        tier2.addBox(Math.cos(ang) * 0.48, y0 + 1.62, Math.sin(ang) * 0.48, 0.16, 0.38, 0.16, FM.chromeWhite);
      }

      const tier3 = new MeshBuilder();
      tier3.addPrism(0, y0 + 1.94, 0, 6, 0.22, 0.34, 0.36, FM.holoIce);
      tier3.addBox(0, y0 + 1.72, 0, 1.12, 0.08, 1.12, FM.holoCyan);

      const conns = makeGlassConnParts(y0, 1.16);
      return makeModel(
        'wall',
        {
          body: makePart(body),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
        },
        { w: 1, h: 1 }
      );
    })();

    // 19. wallturret (1x1) — Glassbone Twin-Rail Sentinel Pylon
    const wallturret = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 1, 1);
      body.addPrism(0, y0 + 0.7, 0, 6, 0.6, 0.74, 1.4, FM.obsidian);
      body.addPrism(0, y0 + 0.94, 0, 6, 0.48, 0.6, 1.12, FM.chromeWhite);
      body.addCylinder(0, y0 + 1.54, 0, 0.5, 0.56, 0.14, 10, FM.holoCyan);

      const tier2 = new MeshBuilder();
      tier2.addBox(0, y0 + 1.18, 0, 1.12, 0.18, 1.12, FM.stealthSlate);
      tier2.addCylinder(0, y0 + 1.62, 0, 0.58, 0.62, 0.1, 10, M.faction1);

      const tier3 = new MeshBuilder();
      tier3.addCylinder(0, y0 + 1.72, 0, 0.66, 0.68, 0.08, 10, FM.holoIce);

      const wt = new MeshBuilder();
      wt.addPrism(0, 0.22, -0.02, 4, 0.38, 0.52, 0.4, { ...FM.chromeWhite, aspectX: 0.92, aspectZ: 1.32 });
      wt.addBox(0, 0.3, -0.26, 0.46, 0.18, 0.28, FM.obsidian);
      wt.addBox(0, 0.44, 0.04, 0.18, 0.08, 0.22, FM.holoCyan);

      const barrel = new MeshBuilder();
      for (const bx of [-0.14, 0.14]) {
        barrel.addBox(bx, 0, 0.44, 0.075, 0.085, 0.86, FM.chromeWhite);
        barrel.addBox(bx, 0.02, 0.48, 0.036, 0.036, 0.8, FM.holoCyan);
      }

      const conns = makeGlassConnParts(y0, 1.12);
      return makeModel(
        'wallturret',
        {
          body: makePart(body),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
          turret: makePart(wt, [0, y0 + 1.64, 0]),
          barrel: makePart(barrel, [0, 0.22, 0.22], 'turret'),
        },
        { w: 1, h: 1 }
      );
    })();

    // 20. wallgate (1x1) — Glassbone Aegis Portal
    const wallgate = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 1, 1);
      for (const sx of [-1, 1]) {
        body.addPrism(sx * 0.72, y0 + 0.74, 0, 6, 0.28, 0.36, 1.48, FM.obsidian);
        body.addBox(sx * 0.72, y0 + 0.9, 0, 0.32, 1.18, 0.76, FM.chromeWhite);
        body.addBox(sx * 0.72, y0 + 1.46, 0, 0.22, 0.12, 0.82, FM.holoCyan);
      }
      body.addBox(0, y0 + 1.56, 0, 1.74, 0.28, 0.72, FM.obsidian);
      body.addBox(0, y0 + 1.72, 0, 1.44, 0.1, 0.5, FM.holoCyan);

      const gateDoor = new MeshBuilder();
      gateDoor.addBox(0, 0, 0, 0.96, 1.24, 0.14, FM.holoCyan);
      gateDoor.addBox(0, 0.18, 0, 0.9, 0.12, 0.22, FM.chromeWhite);
      gateDoor.addBox(0, -0.22, 0, 0.9, 0.12, 0.22, FM.chromeWhite);

      const tier2 = new MeshBuilder();
      tier2.addBox(0, y0 + 1.7, 0, 1.64, 0.14, 0.84, FM.stealthSlate);
      const tier3 = new MeshBuilder();
      tier3.addBox(0, y0 + 1.82, 0, 1.24, 0.1, 0.32, FM.holoIce);

      const conns = makeGlassConnParts(y0, 1.12);
      return makeModel(
        'wallgate',
        {
          body: makePart(body),
          gateDoor: makePart(gateDoor, [0, y0 + 0.68, 0]),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
        },
        { w: 1, h: 1 }
      );
    })();

    // 22. launchpad (4x4) — Glassbone Monolith Mechazilla & Electromagnetic Catch Rails
    const launchpad = (() => {
      const body = new MeshBuilder();
      const y0 = addStealthPad(body, 4, 4);
      // Faceted stealth launch plinth & illuminated magnetic launch well
      body.addPrism(0, y0 + 0.24, 0, 8, 2.3, 2.75, 0.48, FM.obsidian);
      body.addCylinder(0, y0 + 0.5, 0, 1.5, 1.5, 0.09, 12, M.recess);
      body.addPrism(0, y0 + 0.56, 0, 8, 1.62, 1.68, 0.06, FM.holoCyan);
      // Twin side magnetic field stabilizer fins
      for (const sx of [-2.45, 2.45]) {
        body.addBeveledBox(sx, y0 + 1.85, 0.3, 0.54, 3.2, 0.86, 0.08, FM.stealthSlate);
        body.addBox(sx * 0.92, y0 + 1.9, 0.3, 0.14, 2.7, 0.2, FM.holoCyan);
      }
      // Monolith Mechazilla tower mast (x: 0, z: -2.35)
      body.addPrism(0, y0 + 3.55, -2.35, 6, 0.68, 0.68, 6.9, FM.obsidian);
      body.addBox(0, y0 + 3.6, -1.96, 0.2, 6.4, 0.16, FM.holoCyan);
      body.addPrism(0, y0 + 7.1, -2.35, 6, 0.36, 0.36, 0.5, FM.holoIce);
      // Telemetry wing & coolant manifolds
      body.addBeveledBox(-2.2, y0 + 0.68, 2.35, 2.2, 0.98, 1.15, 0.07, FM.chromeWhite);
      body.addBox(-2.2, y0 + 1.05, 1.75, 1.65, 0.14, 0.08, FM.holoCyan);

      const catchCarriage = new MeshBuilder();
      catchCarriage.addBeveledBox(0, 0, -0.08, 1.34, 0.48, 0.62, 0.05, FM.obsidian);
      catchCarriage.addBox(0, 0, 0.22, 1.24, 0.16, 0.16, FM.holoCyan);

      const chopstickL = new MeshBuilder();
      chopstickL.addBeveledBox(0, 0, 1.1, 0.22, 0.3, 2.25, 0.04, FM.chromeWhite);
      chopstickL.addBox(0.08, 0, 1.12, 0.1, 0.14, 2.05, FM.holoCyan);

      const chopstickR = new MeshBuilder();
      chopstickR.addBeveledBox(0, 0, 1.1, 0.22, 0.3, 2.25, 0.04, FM.chromeWhite);
      chopstickR.addBox(-0.08, 0, 1.12, 0.1, 0.14, 2.05, FM.holoCyan);

      return makeModel(
        'launchpad',
        {
          body: makePart(body),
          catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
          chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage'),
          chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage'),
        },
        { w: 4, h: 4 }
      );
    })();

    return {
      yard,
      power,
      refinery,
      silo,
      extractor,
      alloysilo,
      droidbay,
      factory,
      radar,
      launchpad,
      repairbay,
      tech,
      helipad,
      turret,
      hive,
      emptower,
      sam,
      obelisk,
      artillery,
      superweapon,
      wall,
      wallturret,
      wallgate,
    };
  }

  /* ==========================================================================
   * 3. CHITIN COVENANT — Bio-Cybernetic Exoskeleton / Vitrix Hive-Tech (20)
   * ========================================================================*/
  function buildChitin() {
    // 1. yard (3x3) — Towering Brood Nexus Hive-Citadel
    const yard = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 3, 3);
      // Central ribbed carapace dome + luminous orchid bio-membrane core
      body.addPrism(0, y0 + 0.72, 0, 6, 1.56, 2.28, 1.44, FM.carapace);
      body.addPrism(0, y0 + 1.68, 0, 6, 0.92, 1.56, 0.68, FM.chitinPlate);
      body.addPrism(0, y0 + 2.08, 0, 6, 0.54, 0.88, 0.34, FM.orchidGlow);
      // 6 curved armored exoskeleton buttress legs/claws
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 2.02, y0 + 0.92, sa * 2.02, 0.38, 1.95, 0.62, {
          ...FM.carapace,
          rot: [0.36, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 1.72, y0 + 1.56, sa * 1.72, 0.16, 0.96, 0.18, {
          ...M.faction1,
          rot: [0.46, -a + Math.PI * 0.5, 0],
        });
      }
      // Glowing acid-chartreuse brood crystal clusters on flanks
      body.addCrystalCluster(-1.25, y0 + 1.25, 1.15, 4, 0.42, 0.92, {
        seed: 301,
        coreColor: [0.78, 1.0, 0.42],
        midColor: [0.58, 0.96, 0.22],
        deepColor: [0.3, 0.68, 0.14],
        emissive: 1.35,
      });

      const radar = new MeshBuilder();
      radar.addCylinder(0, 0.42, 0, 0.14, 0.24, 0.84, 6, FM.bioBone);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        radar.addBox(Math.cos(a) * 0.46, 0.86, Math.sin(a) * 0.46, 0.14, 0.62, 0.22, {
          ...FM.orchidGlow,
          rot: [-0.42, -a + Math.PI * 0.5, 0],
        });
      }

      const crane = new MeshBuilder();
      crane.addBox(0, 0.18, 0.58, 0.24, 0.24, 1.48, { ...FM.chitinPlate, rot: [0.22, 0, 0] });
      crane.addBox(-0.22, -0.06, 1.34, 0.12, 0.14, 0.54, { ...FM.acidGlow, rot: [0.42, -0.25, 0] });
      crane.addBox(0.22, -0.06, 1.34, 0.12, 0.14, 0.54, { ...FM.acidGlow, rot: [0.42, 0.25, 0] });

      return makeModel(
        'yard',
        {
          body: makePart(body),
          radar: makePart(radar, [0, y0 + 2.24, 0]),
          crane: makePart(crane, [1.15, y0 + 1.56, 0.68]),
        },
        { w: 3, h: 3 }
      );
    })();

    // 2. power (2x2) — Clawed carapace cradle hugging pulsing Vitrix bio-sac
    const power = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.34, 0, 6, 1.05, 1.42, 0.68, FM.carapace);
      // Pulsing central bio-sac
      body.addPrism(0, y0 + 1.15, 0, 6, 0.52, 0.72, 1.08, FM.acidGlow);
      body.addPrism(0, y0 + 1.88, 0, 6, 0.16, 0.52, 0.48, FM.orchidGlow);
      // 4 curved protective carapace claws
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.14, y0 + 0.96, sa * 1.14, 0.32, 1.65, 0.42, {
          ...FM.chitinPlate,
          rot: [0.34, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 0.92, y0 + 1.88, sa * 0.92, 0.22, 0.72, 0.26, {
          ...M.faction1,
          rot: [-0.36, -a + Math.PI * 0.5, 0],
        });
      }
      const ring = new MeshBuilder();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ring.addPrism(Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86, 4, 0, 0.14, 0.32, {
          ...(i % 2 === 0 ? FM.acidGlow : FM.orchidGlow),
          rot: [0.3, -a, 0],
        });
      }
      return makeModel(
        'power',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 1.48, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 3. refinery (3x2) — Bio-digestive Vitrix assimilator shell
    const refinery = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 3, 2);
      // Left-center ribbed carapace cavern
      body.addPrism(-0.88, y0 + 0.74, -0.06, 6, 1.18, 1.72, 1.48, { ...FM.carapace, aspectX: 1.12, aspectZ: 0.95 });
      for (const rz of [-0.88, 0, 0.88]) {
        addChitinRibArch(body, -0.88, y0 + 0.08, rz, 2.48, 1.72, 0.26, FM.chitinPlate);
      }
      body.addBox(-0.88, y0 + 0.56, 1.38, 1.18, 0.56, 0.18, FM.orchidGlow);
      // Right curved chitinous docking ribs + dorsal crystal growth spire
      for (const sx of [0.84, 2.02]) {
        body.addBox(sx, y0 + 0.42, 0.65, 0.26, 0.76, 1.85, { ...FM.carapace, rot: [0, 0, sx > 1.4 ? 0.26 : -0.26] });
      }
      body.addBox(1.42, y0 + 0.08, 0.65, 1.12, 0.1, 1.95, FM.chitinPlate);
      body.addPrism(1.52, y0 + 0.96, -0.78, 6, 0.62, 0.96, 1.76, FM.carapace);
      body.addCrystalCluster(1.52, y0 + 1.82, -0.78, 5, 0.58, 1.18, {
        seed: 717,
        coreColor: [0.78, 1.0, 0.42],
        midColor: [0.68, 0.26, 1.0],
        deepColor: [0.35, 0.14, 0.56],
        emissive: 1.42,
      });

      // Rear-left organic bio-vent exhaust chimney
      body.addPrism(-1.72, y0 + 1.88, -0.78, 6, 0.15, 0.24, 1.08, FM.carapace);
      body.addPrism(-1.72, y0 + 2.4, -0.78, 6, 0.19, 0.16, 0.12, FM.chitinPlate);

      const beacon = new MeshBuilder();
      beacon.addPrism(0, 0.24, 0, 6, 0.16, 0.28, 0.44, FM.acidGlow);
      return makeModel(
        'refinery',
        {
          body: makePart(body),
          beacon: makePart(beacon, [-0.88, y0 + 1.86, 0]),
        },
        { w: 3, h: 2, smokeAnchors: [[-1.72, y0 + 2.46, -0.78]] }
      );
    })();

    // 4. silo (2x2) — 4 organic ribbed exoskeleton nutrient sacs
    const silo = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      const cargo = new MeshBuilder();
      for (const [tx, tz] of [
        [-0.8, -0.8],
        [0.8, -0.8],
        [-0.8, 0.8],
        [0.8, 0.8],
      ]) {
        body.addPrism(tx, y0 + 0.22, tz, 6, 0.58, 0.72, 0.42, FM.carapace);
        for (let r = 0; r < 3; r++) {
          const a = (r / 3) * Math.PI * 2;
          body.addBox(tx + Math.cos(a) * 0.52, y0 + 0.96, tz + Math.sin(a) * 0.52, 0.14, 1.38, 0.18, {
            ...FM.chitinPlate,
            rot: [0.16, -a + Math.PI * 0.5, 0],
          });
        }
        cargo.addPrism(tx, 0.62, tz, 6, 0.34, 0.46, 1.24, FM.acidGlow);
      }
      body.addBox(0, y0 + 0.42, 0, 1.56, 0.22, 0.28, FM.orchidGlow);
      body.addBox(0, y0 + 0.42, 0, 0.28, 0.22, 1.56, FM.orchidGlow);
      return makeModel(
        'silo',
        {
          body: makePart(body),
          cargo: makePart(cargo, [0, y0 + 0.2, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 5. extractor (2x2) — 6-clawed bio-thermal slag siphon maw
    const extractor = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.42, 0, 6, 1.28, 1.62, 0.84, FM.carapace);
      body.addCylinder(0, y0 + 0.92, 0, 0.68, 0.82, 0.26, 8, FM.orchidGlow);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.24, y0 + 0.98, sa * 1.24, 0.26, 1.36, 0.38, {
          ...FM.chitinPlate,
          rot: [0.38, -a + Math.PI * 0.5, 0],
        });
      }
      const ring = new MeshBuilder();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ring.addBox(Math.cos(a) * 0.64, 0.08, Math.sin(a) * 0.64, 0.24, 0.32, 0.14, {
          ...FM.acidGlow,
          rot: [0.25, -a + Math.PI * 0.5, 0],
        });
      }
      return makeModel(
        'extractor',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 1.32, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 5b. alloysilo (2x2) — Ribbed Chitin Alloy-Calcification Cistern
    const alloysilo = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.36, 0, 8, 1.24, 1.38, 0.72, FM.carapace);
      for (const [cx, cz] of [
        [-0.58, 0],
        [0.58, 0],
      ]) {
        body.addPrism(cx, y0 + 0.92, cz, 7, 0.42, 0.56, 0.76, FM.chitinPlate);
        body.addCone(cx, y0 + 1.46, cz, 0.24, 0.44, 7, FM.orchidGlow);
      }
      addChitinRibArch(body, 0, y0 + 0.08, -0.78, 2.38, 1.32, 0.2, FM.bioBone);
      addChitinRibArch(body, 0, y0 + 0.08, 0.78, 2.38, 1.32, 0.2, FM.bioBone);
      body.addBox(0, y0 + 0.82, 0, 0.48, 0.32, 1.12, FM.acidGlow);
      return makeModel('alloysilo', { body: makePart(body) }, { w: 2, h: 2 });
    })();

    // 6. droidbay (2x2) — Pulsing larval bio-incubator carapace
    const droidbay = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.64, -0.06, 6, 1.18, 1.68, 1.26, FM.carapace);
      for (const rz of [-0.62, 0.12, 0.78]) {
        addChitinRibArch(body, 0, y0 + 0.06, rz, 2.35, 1.54, 0.24, FM.chitinPlate);
      }
      // Glowing chartreuse birthing aperture & curved sensory horns
      body.addBox(0, y0 + 0.52, 1.38, 1.24, 0.76, 0.18, M.recess);
      body.addBox(0, y0 + 0.66, 1.44, 0.96, 0.42, 0.1, FM.acidGlow);
      for (const sx of [-1, 1]) {
        body.addBox(sx * 0.88, y0 + 1.62, -0.42, 0.2, 0.92, 0.26, { ...M.faction1, rot: [-0.36, 0, sx * 0.28] });
      }
      const ring = new MeshBuilder();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ring.addPrism(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62, 4, 0, 0.14, 0.34, FM.orchidGlow);
      }
      return makeModel(
        'droidbay',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 1.78, -0.06]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 7. factory (3x2) — Colossal chitinous ribcage bio-forge
    const factory = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 3, 2);
      body.addBox(0, y0 + 0.06, 0, 4.35, 0.1, 3.15, FM.carapace);
      body.addBox(0, y0 + 0.12, 0.2, 0.88, 0.04, 2.65, FM.acidGlow);
      // 4 massive arched exoskeleton ribs forming a living gestation tunnel
      for (const rz of [-1.2, -0.4, 0.4, 1.2]) {
        addChitinRibArch(body, 0, y0 + 0.08, rz, 4.15, 2.02, 0.32, rz === 1.2 ? M.faction1 : FM.carapace);
      }
      // Glowing orchid-violet dorsal brood sacs along ridge
      for (const rz of [-0.8, 0, 0.8]) {
        body.addPrism(0, y0 + 2.18, rz, 6, 0.44, 0.64, 0.42, FM.orchidGlow);
      }
      body.addBox(0, y0 + 0.88, -1.52, 3.45, 1.48, 0.32, FM.chitinPlate);

      const crane = new MeshBuilder();
      crane.addBox(0, 0.04, 0, 3.1, 0.22, 0.28, FM.bioBone);
      crane.addPrism(0, -0.22, 0, 6, 0.22, 0.38, 0.38, FM.acidGlow);
      return makeModel(
        'factory',
        {
          body: makePart(body),
          crane: makePart(crane, [0, y0 + 1.76, 0.15]),
        },
        { w: 3, h: 2 }
      );
    })();

    // 8. radar (2x2) — Spiked bio-neural cortex spire
    const radar = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.48, 0, 6, 0.92, 1.46, 0.96, FM.carapace);
      // 4 splayed arachnid armored root-legs
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 1.18, y0 + 0.84, Math.sin(a) * 1.18, 0.28, 1.65, 0.34, {
          ...FM.chitinPlate,
          rot: [0.42, -a + Math.PI * 0.5, 0],
        });
      }
      // Tall curved bio-neural stalk with glowing vein
      body.addPrism(0, y0 + 1.88, 0, 6, 0.32, 0.68, 2.05, FM.carapace);
      body.addCylinder(0, y0 + 1.92, 0, 0.18, 0.24, 1.95, 6, FM.orchidGlow);

      const dish = new MeshBuilder();
      dish.addPrism(0, 0.24, 0, 6, 0.36, 0.24, 0.42, FM.acidGlow);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        dish.addBox(Math.cos(a) * 0.62, 0.52, Math.sin(a) * 0.62, 0.16, 0.92, 0.22, {
          ...FM.bioBone,
          rot: [-0.48, -a + Math.PI * 0.5, 0],
        });
        dish.addBox(Math.cos(a) * 0.74, 0.66, Math.sin(a) * 0.74, 0.1, 0.56, 0.1, {
          ...FM.orchidGlow,
          rot: [-0.48, -a + Math.PI * 0.5, 0],
        });
      }
      return makeModel(
        'radar',
        {
          body: makePart(body),
          radar: makePart(dish, [0, y0 + 2.92, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 9. repairbay (2x2) — Bio-symbiont regeneration cradle
    const repairbay = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.08, 0, 6, 1.56, 1.68, 0.16, FM.carapace);
      body.addPrism(0, y0 + 0.16, 0, 6, 1.05, 1.15, 0.05, FM.acidGlow);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.48, y0 + 0.88, sa * 1.48, 0.28, 1.68, 0.34, {
          ...FM.chitinPlate,
          rot: [0.28, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 1.24, y0 + 1.62, sa * 1.24, 0.18, 0.22, 0.18, FM.orchidGlow);
      }
      const crane = new MeshBuilder();
      crane.addBox(0, 0.04, 0, 2.65, 0.18, 0.24, FM.bioBone);
      crane.addPrism(0, -0.18, 0, 6, 0.24, 0.12, 0.32, FM.acidGlow);
      return makeModel(
        'repairbay',
        {
          body: makePart(body),
          crane: makePart(crane, [0, y0 + 1.76, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 10. tech (2x2) — Vitrix synapse cathedral wrapped in spiraling claws
    const tech = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.44, 0, 6, 1.22, 1.62, 0.88, FM.carapace);
      body.addPrism(0, y0 + 1.76, 0, 6, 0.42, 0.84, 1.98, FM.chitinPlate);
      body.addPrism(0, y0 + 3.05, 0, 6, 0, 0.44, 0.82, FM.orchidGlow);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.12, y0 + 1.56, sa * 1.12, 0.32, 2.65, 0.42, {
          ...FM.carapace,
          rot: [0.3, -a + Math.PI * 0.5, 0.14],
        });
        body.addBox(ca * 1.02, y0 + 1.75, sa * 1.02, 0.14, 1.65, 0.14, {
          ...M.faction1,
          rot: [0.3, -a + Math.PI * 0.5, 0.14],
        });
      }
      const ring = new MeshBuilder();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ring.addPrism(Math.cos(a) * 1.02, 0, Math.sin(a) * 1.02, 4, 0, 0.16, 0.42, {
          ...(i % 2 === 0 ? FM.orchidGlow : FM.acidGlow),
          rot: [0.32, -a, 0],
        });
      }
      return makeModel(
        'tech',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.68, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 11. helipad (2x2) — Elevated 6-lobed bio-chitinous perch roost
    const helipad = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      const deckY = y0 + 0.42;
      body.addPrism(0, y0 + 0.21, 0, 6, 1.32, 1.62, 0.42, FM.carapace);
      body.addPrism(0, deckY + 0.07, 0, 6, 1.82, 1.86, 0.14, FM.chitinPlate);
      // 6 curved outer chitin petals & glowing acid veins
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.66, deckY + 0.24, sa * 1.66, 0.62, 0.26, 0.22, {
          ...FM.carapace,
          rot: [-0.36, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 1.02, deckY + 0.15, sa * 1.02, 0.12, 0.04, 0.72, {
          ...FM.acidGlow,
          rot: [0, -a + Math.PI * 0.5, 0],
        });
      }
      body.addPrism(-1.32, y0 + 0.92, -1.28, 6, 0.3, 0.56, 1.68, FM.carapace);

      const beacon = new MeshBuilder();
      beacon.addPrism(0, 0.22, 0, 6, 0, 0.22, 0.44, FM.orchidGlow);
      return makeModel(
        'helipad',
        {
          body: makePart(body),
          beacon: makePart(beacon, [-1.32, y0 + 1.78, -1.28]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 12. turret (1x1) — Hunched armored beetle-head plasma nest
    const turret = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 1, 1);
      body.addPrism(0, y0 + 0.34, 0, 6, 0.68, 0.92, 0.68, FM.carapace);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 0.72, y0 + 0.34, Math.sin(a) * 0.72, 0.22, 0.62, 0.28, {
          ...FM.chitinPlate,
          rot: [0.32, -a + Math.PI * 0.5, 0],
        });
      }

      const t = new MeshBuilder();
      t.addPrism(0, 0.26, -0.08, 6, 0.42, 0.58, 0.46, { ...FM.carapace, aspectX: 1.02, aspectZ: 1.24 });
      t.addPrism(0, 0.46, -0.18, 6, 0.22, 0.36, 0.22, FM.orchidGlow);
      t.addBox(-0.42, 0.24, 0.08, 0.14, 0.22, 0.62, { ...M.faction1, rot: [0, 0.18, 0] });
      t.addBox(0.42, 0.24, 0.08, 0.14, 0.22, 0.62, { ...M.faction1, rot: [0, -0.18, 0] });

      const barrel = new MeshBuilder();
      for (const bx of [-0.18, 0.18]) {
        barrel.addPrism(bx, 0, 0.36, 5, 0.05, 0.1, 0.76, { ...FM.bioBone, axis: 'z' });
        barrel.addBox(bx, 0.04, 0.54, 0.06, 0.06, 0.34, FM.acidGlow);
      }
      return makeModel(
        'turret',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.72, 0]),
          barrel: makePart(barrel, [0, 0.22, 0.28], 'turret'),
        },
        { w: 1, h: 1 }
      );
    })();

    // 13. hive (2x2) — Pulsing brood-chamber swarm mound
    const hive = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.48, 0, 6, 1.32, 1.76, 0.96, FM.carapace);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        body.addBox(Math.cos(a) * 1.44, y0 + 0.54, Math.sin(a) * 1.44, 0.32, 0.98, 0.36, {
          ...FM.chitinPlate,
          rot: [0.34, -a + Math.PI * 0.5, 0],
        });
      }

      const t = new MeshBuilder();
      t.addPrism(0, 0.32, 0, 6, 0.88, 1.18, 0.64, FM.chitinPlate);
      t.addPrism(0, 0.68, 0, 6, 0.48, 0.84, 0.26, FM.orchidGlow);
      // Angled glowing chartreuse brood launch pores
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        t.addPrism(ca * 0.68, 0.54, sa * 0.68, 6, 0.16, 0.22, 0.36, {
          ...FM.carapace,
          rot: [-0.45, -a + Math.PI * 0.5, 0],
        });
        t.addPrism(ca * 0.76, 0.66, sa * 0.76, 6, 0.11, 0.11, 0.1, {
          ...FM.acidGlow,
          rot: [-0.45, -a + Math.PI * 0.5, 0],
        });
      }
      return makeModel(
        'hive',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.94, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 14. emptower (2x2) — Bio-electric arc-conduit spire with curved armored arcs
    const emptower = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.38, 0, 6, 1.14, 1.56, 0.76, FM.carapace);
      body.addPrism(0, y0 + 1.72, 0, 6, 0.24, 0.54, 2.15, FM.chitinPlate);
      body.addPrism(0, y0 + 2.94, 0, 6, 0.38, 0.24, 0.48, FM.orchidGlow);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addPipe(
          [
            [ca * 1.38, y0 + 0.32, sa * 1.38],
            [ca * 1.12, y0 + 1.56, sa * 1.12],
            [ca * 0.52, y0 + 2.74, sa * 0.52],
          ],
          0.11,
          6,
          FM.bioBone
        );
      }
      const ring = new MeshBuilder();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ring.addPrism(Math.cos(a) * 0.82, 0, Math.sin(a) * 0.82, 4, 0, 0.16, 0.38, FM.acidGlow);
      }
      return makeModel(
        'emptower',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.86, 0]),
        },
        { w: 2, h: 2 }
      );
    })();

    // 15. sam (1x1) — Spiked bio-spore mortar nest
    const sam = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 1, 1);
      body.addPrism(0, y0 + 0.32, 0, 6, 0.66, 0.9, 0.64, FM.carapace);

      const t = new MeshBuilder();
      t.addPrism(0, 0.24, 0, 6, 0.34, 0.48, 0.44, FM.chitinPlate);
      for (const sx of [-1, 1]) {
        const pod = new MeshBuilder();
        pod.addPrism(0, 0, 0, 6, 0.22, 0.28, 0.74, { ...FM.carapace, axis: 'z' });
        pod.addCone(0, 0.06, 0.42, 0.13, 0.22, 6, { ...FM.acidGlow, axis: 'z' });
        pod.addCone(0, -0.08, 0.4, 0.1, 0.18, 6, { ...FM.orchidGlow, axis: 'z' });
        t.merge(pod, sx * 0.36, 0.38, 0.04, -0.52, 0, 0);
      }
      return makeModel(
        'sam',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.68, 0]),
        },
        { w: 1, h: 1 }
      );
    })();

    // 16. obelisk (1x1) — Towering 4-fang bio-crystal lance spire
    const obelisk = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 1, 1);
      body.addPrism(0, y0 + 0.42, 0, 6, 0.56, 0.88, 0.84, FM.carapace);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 0.46, y0 + 1.48, sa * 0.46, 0.18, 2.28, 0.26, {
          ...FM.chitinPlate,
          rot: [0.16, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 0.36, y0 + 2.38, sa * 0.36, 0.12, 0.58, 0.14, {
          ...FM.bioBone,
          rot: [-0.28, -a + Math.PI * 0.5, 0],
        });
      }

      const crystal = new MeshBuilder();
      crystal.addPrism(0, 0.26, 0, 5, 0.26, 0.12, 0.5, { ...FM.orchidGlow, capTop: false });
      crystal.addPrism(0, 0.68, 0, 5, 0, 0.26, 0.42, { ...FM.acidGlow, capBottom: false });
      return makeModel(
        'obelisk',
        {
          body: makePart(body),
          crystal: makePart(crystal, [0, y0 + 2.24, 0]),
        },
        { w: 1, h: 1 }
      );
    })();

    // 16b. artillery (2x2) — Bile-Lobber Cyst
    const artillery = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 2, 2);
      body.addPrism(0, y0 + 0.42, 0, 7, 1.18, 1.54, 0.84, FM.carapace);
      body.addPrism(0, y0 + 0.9, 0, 7, 0.92, 1.12, 0.2, FM.chitinPlate);

      const t = new MeshBuilder();
      t.addPrism(0, 0.34, -0.06, 7, 0.78, 0.96, 0.62, FM.carapace);
      t.addPrism(0, 0.72, -0.48, 6, 0.48, 0.56, 0.48, FM.acidGlow);

      const bRaw = new MeshBuilder();
      bRaw.addPrism(0, 0, 1.05, 7, 0.26, 0.38, 2.15, { ...FM.chitinPlate, axis: 'z' });
      bRaw.addCylinder(0, 0, 2.16, 0.22, 0.22, 0.12, 7, { ...FM.acidGlow, axis: 'z' });
      const barrel = new MeshBuilder();
      barrel.merge(bRaw, 0, 0, 0, -0.48, 0, 0);

      return makeModel(
        'artillery',
        {
          body: makePart(body),
          turret: makePart(t, [0, y0 + 0.96, 0]),
          barrel: makePart(barrel, [0, 0.78, 0.16], 'turret'),
        },
        { w: 2, h: 2 }
      );
    })();

    // 17. superweapon (3x3) — Colossal Apex Vitrix Catalyst Hive Cathedral
    const superweapon = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 3, 3);
      body.addPrism(0, y0 + 0.54, 0, 6, 2.02, 2.66, 1.08, FM.carapace);
      body.addPrism(0, y0 + 1.42, 0, 6, 1.24, 1.88, 0.78, FM.chitinPlate);
      body.addPrism(0, y0 + 2.28, 0, 6, 0.62, 1.08, 1.15, FM.orchidGlow);
      // 6 towering curved exoskeleton horn-ribs converging skyward
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.92, y0 + 1.56, sa * 1.92, 0.42, 2.85, 0.66, {
          ...FM.carapace,
          rot: [0.34, -a + Math.PI * 0.5, 0],
        });
        body.addBox(ca * 1.24, y0 + 3.22, sa * 1.24, 0.26, 1.52, 0.34, {
          ...FM.bioBone,
          rot: [-0.26, -a + Math.PI * 0.5, 0],
        });
      }

      const ring = new MeshBuilder();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ring.addPrism(Math.cos(a) * 1.28, 0, Math.sin(a) * 1.28, 4, 0, 0.18, 0.48, {
          ...(i % 2 === 0 ? FM.acidGlow : FM.orchidGlow),
          rot: [0.35, -a, 0],
        });
      }

      const crystal = new MeshBuilder();
      crystal.addCrystalCluster(0, 0, 0, 6, 0.48, 1.24, {
        seed: 999,
        coreColor: [0.78, 1.0, 0.42],
        midColor: [0.78, 0.26, 1.0],
        deepColor: [0.36, 0.12, 0.58],
        emissive: 1.65,
        tiltSpread: 0.36,
      });
      return makeModel(
        'superweapon',
        {
          body: makePart(body),
          ring: makePart(ring, [0, y0 + 2.88, 0]),
          crystal: makePart(crystal, [0, y0 + 3.45, 0]),
        },
        { w: 3, h: 3 }
      );
    })();

    function makeChitinConnParts(y0: number, wallHeight: number): Record<string, ModelPart<CpuMesh>> {
      const dirs: Array<[string, number, number, boolean]> = [
        ['connN', 0, -0.72, false],
        ['connE', 0.72, 0, true],
        ['connS', 0, 0.72, false],
        ['connW', -0.72, 0, true],
      ];
      const out: Record<string, ModelPart<CpuMesh>> = {};
      for (const [key, cx, cz, alongX] of dirs) {
        const mb = new MeshBuilder();
        mb.addBox(cx, y0 + 0.14, cz, alongX ? 0.68 : 0.76, 0.28, alongX ? 0.76 : 0.68, FM.carapace);
        mb.addBox(
          cx,
          y0 + wallHeight * 0.5 + 0.14,
          cz,
          alongX ? 0.66 : 0.6,
          wallHeight,
          alongX ? 0.6 : 0.66,
          FM.chitinPlate
        );
        mb.addBox(cx, y0 + wallHeight + 0.18, cz, alongX ? 0.64 : 0.22, 0.14, alongX ? 0.22 : 0.64, FM.acidGlow);
        out[key] = makePart(mb);
      }
      return out;
    }

    // 18. wall (1x1) — Chitin Ribbed Exoskeleton Spine Wall (3 tiers, passive regen)
    const wall = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 1, 1);
      body.addPrism(0, y0 + 0.68, 0, 7, 0.58, 0.7, 1.36, FM.carapace);
      body.addPrism(0, y0 + 0.96, 0, 7, 0.44, 0.56, 1.06, FM.chitinPlate);
      body.addPrism(0, y0 + 1.56, 0, 6, 0.28, 0.42, 0.24, FM.orchidGlow);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(Math.cos(a) * 0.48, y0 + 0.82, Math.sin(a) * 0.48, 0.18, 1.24, 0.22, {
          ...FM.bioBone,
          rot: [0.18, -a + Math.PI * 0.5, 0],
        });
      }

      const tier2 = new MeshBuilder();
      tier2.addPrism(0, y0 + 1.26, 0, 7, 0.54, 0.66, 0.26, FM.bioBone);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        tier2.addPrism(Math.cos(a) * 0.44, y0 + 1.66, Math.sin(a) * 0.44, 5, 0.04, 0.14, 0.42, FM.acidGlow);
      }

      const tier3 = new MeshBuilder();
      tier3.addCrystalCluster(0, y0 + 1.72, 0, 5, 0.24, 0.56, {
        seed: 713,
        coreColor: [0.74, 1.0, 0.38],
        midColor: [0.78, 0.26, 1.0],
        deepColor: [0.34, 0.12, 0.54],
        emissive: 1.45,
        tiltSpread: 0.28,
      });

      const conns = makeChitinConnParts(y0, 1.14);
      return makeModel(
        'wall',
        {
          body: makePart(body),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
        },
        { w: 1, h: 1 }
      );
    })();

    // 19. wallturret (1x1) — Chitin Venom-Spine Turret Node
    const wallturret = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 1, 1);
      body.addPrism(0, y0 + 0.68, 0, 7, 0.62, 0.74, 1.36, FM.carapace);
      body.addPrism(0, y0 + 0.96, 0, 7, 0.48, 0.6, 1.08, FM.chitinPlate);
      body.addCylinder(0, y0 + 1.54, 0, 0.46, 0.52, 0.16, 8, FM.orchidGlow);

      const tier2 = new MeshBuilder();
      tier2.addPrism(0, y0 + 1.24, 0, 7, 0.6, 0.7, 0.22, FM.bioBone);

      const tier3 = new MeshBuilder();
      tier3.addCylinder(0, y0 + 1.66, 0, 0.56, 0.58, 0.12, 8, FM.acidGlow);

      const wt = new MeshBuilder();
      wt.addPrism(0, 0.22, -0.02, 6, 0.4, 0.52, 0.42, FM.chitinPlate);
      wt.addPrism(0, 0.34, -0.18, 5, 0.24, 0.32, 0.28, FM.orchidGlow);

      const barrel = new MeshBuilder();
      barrel.addCylinder(0, 0, 0.44, 0.08, 0.14, 0.78, 7, { ...FM.bioBone, axis: 'z' });
      barrel.addCylinder(0, 0.02, 0.8, 0.1, 0.06, 0.14, 7, { ...FM.acidGlow, axis: 'z' });

      const conns = makeChitinConnParts(y0, 1.12);
      return makeModel(
        'wallturret',
        {
          body: makePart(body),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
          turret: makePart(wt, [0, y0 + 1.64, 0]),
          barrel: makePart(barrel, [0, 0.22, 0.24], 'turret'),
        },
        { w: 1, h: 1 }
      );
    })();

    // 20. wallgate (1x1) — Chitin Carapace Maw-Gate
    const wallgate = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 1, 1);
      for (const sx of [-1, 1]) {
        body.addPrism(sx * 0.72, y0 + 0.72, 0, 7, 0.3, 0.38, 1.44, FM.carapace);
        body.addPrism(sx * 0.72, y0 + 1.1, 0, 6, 0.24, 0.3, 0.86, FM.chitinPlate);
        body.addCone(sx * 0.72, y0 + 1.62, 0, 0.16, 0.4, 6, FM.bioBone);
      }
      body.addBox(0, y0 + 1.54, 0, 1.72, 0.3, 0.76, FM.carapace);
      body.addBox(0, y0 + 1.7, 0, 1.32, 0.12, 0.44, FM.orchidGlow);

      const gateDoor = new MeshBuilder();
      gateDoor.addBox(0, 0, 0, 0.92, 1.2, 0.28, FM.chitinPlate);
      gateDoor.addBox(0, 0.08, 0, 0.84, 0.14, 0.34, FM.acidGlow);
      gateDoor.addBox(0, -0.24, 0, 0.84, 0.14, 0.34, FM.bioBone);

      const tier2 = new MeshBuilder();
      tier2.addBox(0, y0 + 1.68, 0, 1.56, 0.14, 0.88, FM.bioBone);
      const tier3 = new MeshBuilder();
      tier3.addBox(0, y0 + 1.82, 0, 1.16, 0.1, 0.32, FM.acidGlow);

      const conns = makeChitinConnParts(y0, 1.12);
      return makeModel(
        'wallgate',
        {
          body: makePart(body),
          gateDoor: makePart(gateDoor, [0, y0 + 0.66, 0]),
          ...conns,
          tier2: makePart(tier2),
          tier3: makePart(tier3),
        },
        { w: 1, h: 1 }
      );
    })();

    // 22. launchpad (4x4) — Chitin Bio-Spire Mechazilla & Articulated Pincer Catch Arms
    const launchpad = (() => {
      const body = new MeshBuilder();
      const y0 = addChitinPad(body, 4, 4);
      // Stepped bio-carapace launch crater with orchid energy throat
      body.addPrism(0, y0 + 0.26, 0, 8, 2.2, 2.65, 0.52, FM.carapace);
      body.addCylinder(0, y0 + 0.54, 0, 1.45, 1.45, 0.1, 10, M.recess);
      body.addPrism(0, y0 + 0.6, 0, 8, 1.58, 1.66, 0.07, FM.orchidGlow);
      // 3 perimeter chitinous buttresses
      for (const a of [0.4, 2.74, -1.57]) {
        body.addPrism(Math.cos(a) * 2.55, y0 + 1.2, Math.sin(a) * 2.55, 5, 0.42, 0.64, 1.9, {
          ...FM.chitinPlate,
          rot: [0, -a, 0.18],
        });
      }
      // Towering central dorsal bio-spire catch tower (x: 0, z: -2.35)
      body.addPrism(0, y0 + 3.55, -2.35, 7, 0.68, 0.72, 6.8, FM.carapace);
      body.addPrism(0, y0 + 3.65, -2.02, 5, 0.24, 0.28, 6.2, FM.orchidGlow);
      body.addCone(0, y0 + 7.25, -2.35, 0.36, 0.85, 6, FM.bioBone);
      // Bio-fuel sacs & pulsing neural nexus
      body.addPrism(-2.35, y0 + 0.85, 0, 6, 0.65, 0.78, 1.45, M.faction1);
      body.addPrism(2.35, y0 + 0.85, 0, 6, 0.65, 0.78, 1.45, M.faction1);

      const catchCarriage = new MeshBuilder();
      catchCarriage.addPrism(0, 0, -0.06, 6, 0.72, 0.58, 0.6, FM.carapace);
      catchCarriage.addBox(0, 0, 0.22, 1.24, 0.18, 0.18, FM.acidGlow);

      const chopstickL = new MeshBuilder();
      chopstickL.addBeveledBox(0, 0, 1.1, 0.24, 0.32, 2.25, 0.04, FM.chitinPlate);
      chopstickL.addBox(0.08, 0, 1.15, 0.1, 0.16, 1.95, FM.orchidGlow);

      const chopstickR = new MeshBuilder();
      chopstickR.addBeveledBox(0, 0, 1.1, 0.24, 0.32, 2.25, 0.04, FM.chitinPlate);
      chopstickR.addBox(-0.08, 0, 1.15, 0.1, 0.16, 1.95, FM.orchidGlow);

      return makeModel(
        'launchpad',
        {
          body: makePart(body),
          catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
          chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage'),
          chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage'),
        },
        { w: 4, h: 4 }
      );
    })();

    return {
      yard,
      power,
      refinery,
      silo,
      extractor,
      alloysilo,
      droidbay,
      factory,
      radar,
      launchpad,
      repairbay,
      tech,
      helipad,
      turret,
      hive,
      emptower,
      sam,
      obelisk,
      artillery,
      superweapon,
      wall,
      wallturret,
      wallgate,
    };
  }

  return {
    ironbloom: buildIronbloom(),
    glassbone: buildGlassbone(),
    chitin: buildChitin(),
  };
}
