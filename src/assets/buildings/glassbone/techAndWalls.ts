/**
 * Glassbone Collective — Tech, Orbital Telemetry, Wonder & Fortifications (7 buildings, nativeScale).
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/glassbone/06_economy_storage.png` (`relay_pylon`)
 *   - `docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png` (`radar`, `tech`, `wonder`)
 *   - `docs/art-references/buildings/glassbone/08_walls_and_defenses.png` (`wall`, `wallgate`, `wallturret`)
 */

import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addHoloRingAssembly,
  addPipeRun,
  addWallConnectors,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  addFacetedButtressRing,
  addGlassboneBase,
  addLevCrystal,
  addStealthFin,
  type GlassbonePalette,
} from './palette.js';

export function buildGlassboneTechAndWalls(
  ctx: BuildingBuilderContext,
  pal: GlassbonePalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // 1. radar (3x2) — Telemetry Needle-Spire
  // Ref: docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png (top-center-left)
  const radar = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 3, 2, pal);
    // Stepped octagonal obsidian telemetry base + lateral relay sub-wings
    body.addPrism(0, y0 + 0.34, 0, 8, 1.32, 1.66, 0.68, pal.obsidian);
    body.addPrism(0, y0 + 0.76, 0, 6, 0.96, 1.24, 0.24, pal.chromeWhite);
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 1.98, y0 + 0.42, 0, 0.98, 0.72, 1.85, 0.06, pal.obsidian);
      body.addBox(sx * 1.98, y0 + 0.82, 0, 0.72, 0.12, 1.45, pal.faction1);
      body.addBox(sx * 2.48, y0 + 0.44, 0, 0.08, 0.34, 1.15, pal.holoCyan);
      // Secondary flanking telemetry masts matching sheet 07
      body.addCylinder(sx * 2.18, y0 + 1.45, -0.58, 0.06, 0.1, 1.25, 6, pal.chromeWhite);
      body.addBox(sx * 2.18, y0 + 2.12, -0.58, 0.16, 0.16, 0.16, pal.holoBeacon);
    }
    // Soaring tapered faceted obsidian Telemetry Needle-Spire
    body.addPrism(0, y0 + 2.45, 0, 4, 0.34, 0.88, 3.45, {
      ...pal.obsidian,
      aspectX: 0.88,
      aspectZ: 1.12,
    });
    // Vertical ceramic blade edges & glowing cyan telemetry slit
    for (const sx of [-0.42, 0.42]) {
      body.addBox(sx, y0 + 2.35, 0, 0.14, 3.15, 0.38, {
        ...pal.chromeWhite,
        rot: [0, 0, sx > 0 ? 0.11 : -0.11],
      });
    }
    body.addBox(0, y0 + 2.45, 0.44, 0.14, 2.75, 0.1, pal.holoCyan);
    body.addBox(0, y0 + 2.45, -0.44, 0.14, 2.75, 0.1, pal.holoCyan);
    // Fine twin upper needle antennas
    body.addCylinder(-0.14, y0 + 4.48, -0.06, 0.025, 0.05, 0.96, 6, pal.chromeWhite);
    body.addCylinder(0.14, y0 + 4.62, 0.06, 0.02, 0.04, 1.18, 6, pal.opticalGold);
    addWindowBank(body, 0, y0 + 1.02, 0.96, 0.98, 0.28, 0.12, 3, pal.obsidianDeep, pal.holoCyan, 'x');

    // Rotating azimuth sensor yoke (parent of dish)
    const azimuthBase = new MeshBuilder();
    azimuthBase.addCylinder(0, 0, 0, 0.56, 0.62, 0.32, 8, pal.stealthSlate);
    azimuthBase.addBox(0, 0.06, 0.54, 0.28, 0.24, 0.62, pal.chromeWhite);
    azimuthBase.addBox(0, 0.06, -0.58, 0.44, 0.28, 0.46, pal.faction1);

    // Nodding faceted stealth parabolic dish parented to azimuthBase
    const dish = new MeshBuilder();
    dish.addPrism(0, 0, 0.18, 8, 0.78, 0.22, 0.28, { ...pal.chromeWhite, axis: 'z' });
    dish.addPrism(0, 0, 0.22, 8, 0.66, 0.16, 0.1, { ...pal.obsidian, axis: 'z' });
    dish.addCylinder(0, 0, 0.58, 0.04, 0.07, 0.68, 6, { ...pal.opticalGold, axis: 'z' });
    dish.addBox(0, 0, 0.94, 0.16, 0.16, 0.16, pal.holoIce);

    // Spinning pulsing apex telemetry crystal
    const uplinkCore = new MeshBuilder();
    addLevCrystal(uplinkCore, 0, 0.32, 0, 0.22, 0.64, 6, pal.holoCyan, pal.holoIce);

    return makeNativeModel(
      'radar',
      {
        body: makePart(body),
        azimuthBase: makePart(azimuthBase, [0, y0 + 2.86, 0]),
        dish: makePart(dish, [0, 0.08, 0.78], 'azimuthBase'),
        uplinkCore: makePart(uplinkCore, [0, y0 + 4.35, 0]),
      },
      { w: 3, h: 2, faction: 'glassbone' }
    );
  })();

  // 2. tech (4x3) — Refraction Synthesis Lab
  // Ref: docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png (top-center-right)
  const tech = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 4, 3, pal);
    // Broad octagonal obsidian/slate synthesis laboratory base
    body.addPrism(0, y0 + 0.42, 0, 8, 2.05, 2.52, 0.84, pal.obsidian);
    body.addPrism(0, y0 + 0.92, 0, 8, 1.56, 1.88, 0.2, pal.stealthSlate);
    body.addCylinder(0, y0 + 1.06, 0, 1.02, 1.14, 0.14, 10, pal.holoCyan);
    // 4 massive sweeping ceramic-white optical lens petals arching around the central chamber (sheet 07!)
    addFacetedButtressRing(
      body,
      4,
      1.92,
      y0 + 0.34,
      3.18,
      0.42,
      0.86,
      0.24,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );
    // Flanking lateral photonic server/data-vault wings spanning the 4x3 width
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 2.75, y0 + 0.54, 0, 1.48, 0.96, 2.55, 0.08, pal.obsidian);
      body.addBeveledBox(sx * 2.75, y0 + 1.06, 0, 1.18, 0.16, 2.15, 0.04, pal.chromeWhite);
      addWindowBank(body, sx * 2.75, y0 + 0.56, 1.32, 0.98, 0.42, 0.08, 3, pal.stealthSlate, pal.holoCyan, 'x');
      addPipeRun(
        body,
        [
          [sx * 2.15, y0 + 0.45, 0.65],
          [sx * 1.58, y0 + 0.72, 0.65],
          [sx * 1.12, y0 + 1.05, 0.35],
        ],
        0.09,
        pal.holoConduit,
        pal.stealthSlate
      );
    }

    // Outer counter-rotating holographic telemetry ring
    const ring = new MeshBuilder();
    addHoloRingAssembly(ring, 1.54, 14, 0.1, 0.12, pal.holoCyan, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ring.addBox(Math.cos(a) * 1.54, 0, Math.sin(a) * 1.54, 0.24, 0.18, 0.24, pal.chromeWhite);
    }

    // Inner counter-rotating & tilting optical synthesis halo
    const innerRing = new MeshBuilder();
    addHoloRingAssembly(innerRing, 1.12, 12, 0.08, 0.09, pal.holoIce, 0);
    addHoloRingAssembly(innerRing, 0.88, 10, 0.06, 0.07, pal.goldGlow, 0.28);

    // Floating central holographic prism synthesis cylinder & core diamond
    const researchCore = new MeshBuilder();
    researchCore.addPrism(0, 0, 0, 6, 0.58, 0.58, 1.32, pal.opticGlass);
    addLevCrystal(researchCore, 0, 0.05, 0, 0.44, 1.18, 6, pal.holoCyan, pal.holoIce);
    addHoloRingAssembly(researchCore, 0.62, 6, 0.05, 0.06, pal.holoCyan, -0.58);
    addHoloRingAssembly(researchCore, 0.62, 6, 0.05, 0.06, pal.holoCyan, 0.58);

    return makeNativeModel(
      'tech',
      {
        body: makePart(body),
        ring: makePart(ring, [0, y0 + 2.38, 0]),
        innerRing: makePart(innerRing, [0, y0 + 2.74, 0]),
        researchCore: makePart(researchCore, [0, y0 + 1.98, 0]),
      },
      { w: 4, h: 3, faction: 'glassbone' }
    );
  })();

  // 3. relay_pylon (1x1) — Refraction Relay-Node
  // Ref: docs/art-references/buildings/glassbone/06_economy_storage.png (bottom-right-right)
  const relay_pylon = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 1, 1, pal, false);
    // Compact faceted obsidian shard pylon with 4 angled ceramic stabilizer fins
    body.addPrism(0, y0 + 0.22, 0, 6, 0.54, 0.74, 0.44, pal.obsidian);
    addFacetedButtressRing(
      body,
      4,
      0.56,
      y0 + 0.14,
      1.18,
      0.16,
      0.34,
      0.26,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );
    body.addPrism(0, y0 + 1.24, 0, 4, 0.16, 0.48, 1.72, pal.obsidian);
    for (const sx of [-0.22, 0.22]) {
      body.addBox(sx, y0 + 1.28, 0, 0.06, 1.38, 0.12, pal.holoCyan);
    }

    const tetherCore = new MeshBuilder();
    tetherCore.addPrism(0, 0, 0, 6, 0.16, 0.16, 0.48, pal.holoCyan);

    const emitterTip = new MeshBuilder();
    addLevCrystal(emitterTip, 0, 0.34, 0, 0.22, 0.68, 4, pal.holoCyan, pal.holoIce);

    const ring = new MeshBuilder();
    addHoloRingAssembly(ring, 0.48, 8, 0.05, 0.06, pal.holoCyan, 0);

    return makeNativeModel(
      'relay_pylon',
      {
        body: makePart(body),
        tetherCore: makePart(tetherCore, [0, y0 + 1.88, 0]),
        emitterTip: makePart(emitterTip, [0, y0 + 2.18, 0]),
        ring: makePart(ring, [0, y0 + 2.38, 0]),
      },
      { w: 1, h: 1, faction: 'glassbone' }
    );
  })();

  // 4. wonder (5x5, S1-S3) — Refraction Obelisk
  // Ref: docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png (far-right)
  const wonder = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 5, 5, pal);
    // Monumental stepped octagonal obsidian grand plaza + 4 cardinal ceramic grand approaches
    body.addPrism(0, y0 + 0.42, 0, 8, 3.45, 4.15, 0.84, pal.obsidian);
    body.addPrism(0, y0 + 0.96, 0, 8, 2.75, 3.15, 0.26, pal.stealthSlate);
    addHoloRingAssembly(body, 2.95, 8, 0.12, 0.08, pal.holoCyan, y0 + 1.1);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const yaw = Math.atan2(-ca, -sa);
      // Grand stepped ceramic entrance ramp + glowing portal niche
      body.addBeveledBox(ca * 3.18, y0 + 0.46, sa * 3.18, 1.38, 0.82, 1.56, 0.06, {
        ...pal.chromeWhite,
        rot: [0, yaw, 0],
      });
      body.addBox(ca * 2.68, y0 + 0.72, sa * 2.68, 0.68, 0.86, 0.22, {
        ...pal.holoIce,
        rot: [0, yaw, 0],
      });
    }
    // 4 outer corner obsidian/white sentinel spear pylons (sheet 07 far-right!)
    addFacetedButtressRing(
      body,
      4,
      3.55,
      y0 + 0.24,
      2.65,
      0.34,
      0.72,
      0.14,
      pal.chromeWhite,
      pal.opticalGold,
      pal.holoCyan
    );

    // S1-only: Illuminated photonic foundation matrix before obelisk rises
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 1.48, 0, 8, 1.85, 2.25, 0.78, pal.obsidian);
    onlyTier1.addCylinder(0, y0 + 1.94, 0, 1.15, 1.28, 0.18, 8, pal.holoCyan);
    onlyTier1.addPrism(0, y0 + 2.38, 0, 6, 0.48, 0.92, 0.72, pal.chromeWhite);

    // S2: Massive lower faceted carbon-obsidian obelisk shaft + 4 soaring ceramic buttresses
    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 3.05, 0, 8, 1.48, 2.35, 3.85, pal.obsidian);
    tier2.addPrism(0, y0 + 3.65, 0, 8, 1.78, 1.92, 0.24, pal.opticalGold);
    addFacetedButtressRing(
      tier2,
      4,
      2.28,
      y0 + 1.05,
      4.15,
      0.42,
      1.04,
      0.16,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan,
      0
    );
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      tier2.addBox(Math.cos(a) * 1.72, y0 + 3.15, Math.sin(a) * 1.72, 0.16, 3.25, 0.16, pal.holoCyan);
    }

    // S3: Full monumental Refraction Obelisk upper spire, gold chevrons & aerospace telemetry needles
    const tier3 = new MeshBuilder();
    tier3.addPrism(0, y0 + 6.45, 0, 8, 0.68, 1.52, 3.45, pal.obsidian);
    tier3.addPrism(0, y0 + 6.95, 0, 8, 0.96, 1.12, 0.22, pal.opticalGold);
    tier3.addPrism(0, y0 + 8.15, 0, 8, 0.36, 0.72, 0.42, pal.chromeWhite);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      tier3.addBox(Math.cos(a) * 1.05, y0 + 6.45, Math.sin(a) * 1.05, 0.14, 3.15, 0.14, pal.holoIce);
      addStealthFin(
        tier3,
        Math.cos(a + Math.PI * 0.25) * 1.28,
        y0 + 4.75,
        Math.sin(a + Math.PI * 0.25) * 1.28,
        0.24,
        2.95,
        0.58,
        0.14,
        Math.atan2(-Math.cos(a + Math.PI * 0.25), -Math.sin(a + Math.PI * 0.25)),
        pal.ceramicBright,
        pal.opticalGold,
        pal.holoCyan
      );
    }
    // Summit triple needle array
    tier3.addCylinder(0, y0 + 8.85, 0, 0.04, 0.08, 1.15, 6, pal.chromeWhite);
    tier3.addCylinder(-0.24, y0 + 8.58, 0, 0.03, 0.05, 0.72, 6, pal.opticalGold);
    tier3.addCylinder(0.24, y0 + 8.58, 0, 0.03, 0.05, 0.72, 6, pal.opticalGold);

    // Concentric gold + cyan holographic Wonder crown rings (matches sheet 07 far-right!)
    const crownRing = new MeshBuilder();
    addHoloRingAssembly(crownRing, 1.95, 16, 0.11, 0.1, pal.goldGlow, -0.36);
    addHoloRingAssembly(crownRing, 1.52, 14, 0.1, 0.11, pal.holoCyan, 0.18);
    addHoloRingAssembly(crownRing, 1.12, 12, 0.08, 0.08, pal.goldGlow, 0.62);

    // Colossal levitating faceted ice-cyan apex prism diamond
    const apexCore = new MeshBuilder();
    addLevCrystal(apexCore, 0, 0, 0, 0.68, 1.95, 6, pal.holoCyan, pal.holoIce);

    return makeNativeModel(
      'wonder',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        crownRing: makePart(crownRing, [0, y0 + 7.25, 0]),
        apexCore: makePart(apexCore, [0, y0 + 9.25, 0]),
      },
      { w: 5, h: 5, faction: 'glassbone' }
    );
  })();

  // 5. wall (1x1, T1-T3) — Prism Barrier
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (T1-T3) + Glassbone stealth palette
  const wall = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 1, 1, pal, false);
    body.addPrism(0, y0 + 0.62, 0, 6, 0.56, 0.74, 1.24, pal.obsidian);
    body.addPrism(0, y0 + 0.78, 0, 6, 0.44, 0.56, 0.96, pal.chromeWhite);
    body.addBox(0, y0 + 0.68, 0, 0.84, 0.16, 0.84, pal.faction1);
    body.addPrism(0, y0 + 1.32, 0, 6, 0.36, 0.48, 0.14, pal.holoCyan);

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 1.44, 0, 6, 0.24, 0.36, 0.14, pal.stealthSlate);

    // T2: Tempered Prism Barrier — armored obsidian collar + 4 angled ceramic shield fins
    const tier2 = new MeshBuilder();
    tier2.addBeveledBox(0, y0 + 1.38, 0, 1.12, 0.24, 1.12, 0.04, pal.obsidian);
    addFacetedButtressRing(tier2, 4, 0.54, y0 + 1.22, 0.68, 0.16, 0.26, 0.16, pal.chromeWhite, pal.faction1);
    tier2.addBox(0, y0 + 1.62, 0, 0.98, 0.08, 0.98, pal.holoCyan);

    // T3: Monolith Aegis-Barrier — elevated gold-trimmed battlements + glowing ice-cyan prism crest
    const tier3 = new MeshBuilder();
    tier3.addBeveledBox(0, y0 + 1.78, 0, 1.18, 0.18, 1.18, 0.04, pal.opticalGold);
    addLevCrystal(tier3, 0, y0 + 2.24, 0, 0.24, 0.68, 6, pal.holoCyan, pal.holoIce);
    for (const sx of [-0.46, 0.46]) {
      for (const sz of [-0.46, 0.46]) {
        tier3.addPrism(sx, y0 + 2.02, sz, 4, 0.04, 0.14, 0.34, pal.obsidian);
      }
    }

    const conns = addWallConnectors(y0, 1.18, pal.obsidian, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, 'stealth');
    return makeNativeModel(
      'wall',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        ...conns,
      },
      { w: 1, h: 1, faction: 'glassbone' }
    );
  })();

  // 6. wallgate (1x1, T1-T3) — Aegis Portal
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (wallgate) + Glassbone stealth palette
  const wallgate = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 1, 1, pal, false);
    for (const sx of [-0.66, 0.66]) {
      body.addPrism(sx, y0 + 0.78, 0, 6, 0.2, 0.25, 1.56, pal.obsidian);
      body.addBeveledBox(sx, y0 + 0.88, 0, 0.26, 1.24, 0.7, 0.04, pal.chromeWhite);
      body.addBox(sx, y0 + 1.48, 0, 0.2, 0.12, 0.76, pal.holoCyan);
    }
    body.addBeveledBox(0, y0 + 1.62, 0, 1.72, 0.28, 0.74, 0.05, pal.obsidian);
    body.addBox(0, y0 + 1.78, 0, 1.42, 0.09, 0.46, pal.holoCyan);

    // Twin sliding iris stealth force-field portal doors (slide outward along ±X on gateOpen)
    const makeGateLeaf = (side: -1 | 1): ModelPart<CpuMesh> => {
      const leaf = new MeshBuilder();
      leaf.addBox(0, 0, 0, 0.56, 1.32, 0.14, pal.holoCyan);
      leaf.addBox(side * 0.16, 0, 0, 0.22, 1.24, 0.22, pal.obsidian);
      leaf.addBox(0, 0.26, 0, 0.52, 0.1, 0.2, pal.chromeWhite);
      leaf.addBox(0, -0.26, 0, 0.52, 0.1, 0.2, pal.chromeWhite);
      return { mesh: leaf.build(), pivot: [side * 0.28, y0 + 0.72, 0], parent: null };
    };

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBox(0, y0 + 1.86, 0, 1.08, 0.12, 0.34, pal.stealthSlate);

    const tier2 = new MeshBuilder();
    for (const sx of [-0.62, 0.62]) {
      addStealthFin(
        tier2,
        sx,
        y0 + 1.56,
        0,
        0.18,
        0.74,
        0.48,
        0.22,
        sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
        pal.chromeWhite,
        pal.faction1,
        pal.holoCyan
      );
    }
    tier2.addBox(0, y0 + 1.82, 0, 1.68, 0.12, 0.84, pal.stealthSlate);

    const tier3 = new MeshBuilder();
    tier3.addBox(0, y0 + 1.96, 0, 1.32, 0.1, 0.42, pal.opticalGold);
    addLevCrystal(tier3, 0, y0 + 2.34, 0, 0.22, 0.58, 6, pal.holoCyan, pal.holoIce);

    const conns = addWallConnectors(y0, 1.16, pal.obsidian, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, 'stealth');
    return makeNativeModel(
      'wallgate',
      {
        body: makePart(body),
        gateDoorL: makeGateLeaf(-1),
        gateDoorR: makeGateLeaf(1),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        ...conns,
      },
      { w: 1, h: 1, faction: 'glassbone' }
    );
  })();

  // 7. wallturret (1x1, T1-T3) — Pulse Wall-Node
  // Ref: docs/art-references/buildings/glassbone/08_walls_and_defenses.png (wallturret) + Glassbone stealth palette
  const wallturret = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 1, 1, pal, false);
    body.addPrism(0, y0 + 0.72, 0, 6, 0.62, 0.78, 1.44, pal.obsidian);
    body.addPrism(0, y0 + 0.96, 0, 6, 0.5, 0.62, 1.12, pal.chromeWhite);
    body.addCylinder(0, y0 + 1.56, 0, 0.52, 0.58, 0.14, 10, pal.holoCyan);

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBox(0, y0 + 1.18, 0, 0.92, 0.14, 0.92, pal.stealthSlate);

    const tier2 = new MeshBuilder();
    tier2.addBeveledBox(0, y0 + 1.24, 0, 1.16, 0.2, 1.16, 0.04, pal.obsidian);
    tier2.addCylinder(0, y0 + 1.64, 0, 0.6, 0.64, 0.1, 10, pal.faction1);

    const tier3 = new MeshBuilder();
    addHoloRingAssembly(tier3, 0.72, 8, 0.06, 0.07, pal.holoIce, y0 + 1.72);
    tier3.addCylinder(0, y0 + 1.72, 0, 0.64, 0.68, 0.08, 10, pal.opticalGold);

    const turret = new MeshBuilder();
    turret.addPrism(0, 0.24, -0.04, 4, 0.4, 0.56, 0.44, { ...pal.obsidian, aspectX: 0.96, aspectZ: 1.32 });
    turret.addBeveledBox(0, 0.42, -0.08, 0.48, 0.14, 0.68, 0.03, pal.chromeWhite);
    turret.addBox(0, 0.4, 0.3, 0.22, 0.08, 0.08, pal.holoCyan);
    turret.addBox(-0.34, 0.24, -0.1, 0.1, 0.22, 0.56, pal.faction1);
    turret.addBox(0.34, 0.24, -0.1, 0.1, 0.22, 0.56, pal.faction1);

    const barrel = new MeshBuilder();
    for (const bx of [-0.14, 0.14]) {
      barrel.addBeveledBox(bx, 0, 0.42, 0.09, 0.11, 0.82, 0.02, pal.chromeWhite);
      barrel.addBox(bx, 0.04, 0.44, 0.045, 0.045, 0.76, pal.holoCyan);
    }

    const conns = addWallConnectors(y0, 1.16, pal.obsidian, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, 'stealth');
    return makeNativeModel(
      'wallturret',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        turret: makePart(turret, [0, y0 + 1.7, 0]),
        barrel: makePart(barrel, [0, 0.24, 0.24], 'turret'),
        ...conns,
      },
      { w: 1, h: 1, faction: 'glassbone' }
    );
  })();

  return {
    radar,
    tech,
    relay_pylon,
    wonder,
    wall,
    wallgate,
    wallturret,
  };
}
