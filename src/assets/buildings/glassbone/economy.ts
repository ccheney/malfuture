/**
 * Glassbone Collective — Economy & Command Structures (7 buildings, nativeScale).
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/glassbone/01_style_anchor.png`
 *   - `docs/art-references/buildings/glassbone/02_yard_t1_t4.png` (`yard` T1-T4)
 *   - `docs/art-references/buildings/glassbone/03_refinery_t1_t3.png` (`refinery` T1-T3)
 *   - `docs/art-references/buildings/glassbone/04_extractor_t1_t3.png` (`extractor` T1-T3)
 *   - `docs/art-references/buildings/glassbone/06_economy_storage.png` (`power`, `silo`, `alloysilo`, `geotap`)
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import {
  addArticulatedArm,
  addDockRamp,
  addHoloRingAssembly,
  addPipeRun,
  addUpgradeScaffold,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  addConduitArc,
  addFacetedButtressRing,
  addGlassboneBase,
  addLevCrystal,
  addStealthFin,
  type GlassbonePalette,
} from './palette.js';

export function buildGlassboneEconomy(
  ctx: BuildingBuilderContext,
  pal: GlassbonePalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // 1. yard (4x4, T1-T4) — Prism Node -> Sector Arcology -> Refraction Spire -> Obsidian Monolith
  // Ref: docs/art-references/buildings/glassbone/02_yard_t1_t4.png
  const yard = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 4, 4, pal);
    // Stepped octagonal obsidian foundation + recessed cyan atrium canyon
    body.addPrism(0, y0 + 0.28, 0, 8, 2.75, 3.25, 0.56, pal.obsidian);
    body.addPrism(0, y0 + 0.62, 0, 8, 2.25, 2.55, 0.16, pal.stealthSlate);
    body.addBox(0, y0 + 0.36, 1.55, 1.75, 0.52, 2.25, pal.obsidianDeep);
    body.addBox(0, y0 + 0.08, 2.35, 1.38, 0.08, 1.75, pal.deckMatte);
    body.addBox(0, y0 + 0.13, 2.25, 0.52, 0.04, 1.85, pal.holoCyan);
    addDockRamp(body, 0, y0, 3.22, 1.48, 0.96, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, '+z');
    // Flanking stepped ceramic radiator ribs along left/right aprons
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const rz = -0.9 + i * 0.9;
        body.addBeveledBox(sx * 2.55, y0 + 0.42, rz, 0.72, 0.58, 0.42, 0.05, pal.chromeWhite);
        body.addBox(sx * 2.78, y0 + 0.48, rz, 0.12, 0.34, 0.26, pal.holoCyan);
      }
      body.addBox(sx * 2.15, y0 + 0.74, 0.15, 0.24, 0.14, 2.65, pal.faction1);
    }
    // Luminous front atrium portal
    body.addBox(0, y0 + 0.84, 1.78, 1.42, 0.96, 0.14, pal.holoIce);
    body.addBeveledBox(-0.84, y0 + 0.88, 1.84, 0.24, 1.12, 0.36, 0.04, pal.chromeWhite);
    body.addBeveledBox(0.84, y0 + 0.88, 1.84, 0.24, 1.12, 0.36, 0.04, pal.chromeWhite);
    body.addBox(0, y0 + 1.44, 1.84, 1.94, 0.18, 0.38, pal.obsidian);

    // T1-only: Compact faceted obsidian Prism Node pyramid with gold edge trim & twin chrome fins
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 1.48, -0.15, 4, 0.72, 2.15, 1.56, {
      ...pal.obsidian,
      aspectX: 1.08,
      aspectZ: 1.05,
    });
    onlyTier1.addPrism(0, y0 + 2.34, -0.15, 4, 0.44, 0.72, 0.18, pal.opticalGold);
    onlyTier1.addCylinder(0, y0 + 2.52, -0.15, 0.28, 0.38, 0.22, 6, pal.holoCyan);
    for (const sx of [-1, 1]) {
      addStealthFin(
        onlyTier1,
        sx * 1.48,
        y0 + 0.95,
        0.1,
        0.24,
        1.55,
        1.15,
        0.38,
        sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
        pal.chromeWhite,
        pal.faction1,
        pal.holoCyan
      );
    }

    // T2: Sweeping Sector Arcology gull-wing stealth canopy + ceramic dorsal blades
    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 1.62, -0.1, 6, 1.35, 2.05, 1.72, pal.obsidian);
    tier2.addBeveledBox(0, y0 + 2.15, 0.22, 4.95, 0.34, 2.35, 0.08, pal.stealthSlate);
    for (const sx of [-1, 1]) {
      // Swept gull-wing stealth eaves
      tier2.addBeveledBox(sx * 2.18, y0 + 2.26, 0.05, 2.15, 0.24, 2.55, 0.06, {
        ...pal.chromeWhite,
        rot: [0.06, 0, sx * 0.24],
      });
      tier2.addBox(sx * 2.22, y0 + 2.4, 0.05, 1.65, 0.08, 0.44, {
        ...pal.faction1,
        rot: [0.06, 0, sx * 0.24],
      });
      tier2.addBox(sx * 1.15, y0 + 2.54, -0.15, 0.22, 0.65, 2.25, pal.ceramicBright);
    }
    addWindowBank(tier2, 0, y0 + 2.16, 1.44, 2.15, 0.22, 0.14, 5, pal.obsidianDeep, pal.holoCyan, 'x');

    // T3: Refraction Spire — tall split-blade obsidian tower + 4 tall white ceramic buttress fins
    const tier3 = new MeshBuilder();
    addFacetedButtressRing(
      tier3,
      4,
      2.35,
      y0 + 0.6,
      3.55,
      0.34,
      0.86,
      0.22,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );
    // Split twin obsidian prism monolith blades framing luminous cyan core canyon
    for (const sx of [-0.56, 0.56]) {
      tier3.addPrism(sx, y0 + 3.65, -0.12, 4, 0.34, 0.72, 3.6, {
        ...pal.obsidian,
        aspectX: 0.72,
        aspectZ: 1.38,
      });
      tier3.addBox(sx * 1.38, y0 + 3.45, -0.12, 0.1, 2.95, 0.18, pal.faction1);
    }
    tier3.addBox(0, y0 + 3.55, -0.12, 0.26, 3.35, 0.56, pal.holoCyan);
    tier3.addBox(0, y0 + 3.65, -0.12, 0.12, 3.15, 0.68, pal.holoIce);

    // T4: Obsidian Monolith — monumental armored obelisk cladding, gold chevron collars & crown needles
    const tier4 = new MeshBuilder();
    tier4.addPrism(0, y0 + 4.45, -0.12, 6, 0.78, 1.48, 3.65, pal.obsidian);
    tier4.addPrism(0, y0 + 5.15, -0.12, 6, 0.98, 1.12, 0.22, pal.opticalGold);
    tier4.addPrism(0, y0 + 6.38, -0.12, 6, 0.58, 0.82, 0.32, pal.stealthSlate);
    addFacetedButtressRing(
      tier4,
      4,
      1.68,
      y0 + 2.35,
      3.85,
      0.26,
      0.66,
      0.16,
      pal.ceramicBright,
      pal.opticalGold,
      pal.holoIce,
      0
    );
    // Four vertical cyan refraction channels running up the T4 monolith
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      tier4.addBox(Math.cos(a) * 1.05, y0 + 4.4, -0.12 + Math.sin(a) * 1.05, 0.12, 3.2, 0.12, pal.holoCyan);
    }
    addLevCrystal(tier4, 0, y0 + 7.45, -0.12, 0.56, 1.65, 6, pal.holoCyan, pal.holoIce);

    const crane = new MeshBuilder();
    crane.addCylinder(0, 0.12, 0, 0.24, 0.3, 0.24, 6, pal.obsidian);
    crane.addBeveledBox(0, 0.28, 0.68, 0.24, 0.18, 1.85, 0.04, pal.chromeWhite);
    crane.addBox(0, 0.24, 1.62, 0.54, 0.12, 0.36, pal.holoCyan);
    crane.addBox(0, 0.32, -0.35, 0.42, 0.24, 0.52, pal.faction1);

    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.18, 0, 0.12, 0.18, 0.36, 6, pal.obsidian);
    radar.addBeveledBox(0, 0.54, 0, 1.64, 0.2, 0.18, 0.04, pal.chromeWhite);
    radar.addBox(0, 0.54, 0.1, 1.38, 0.09, 0.06, pal.holoCyan);

    const holo = new MeshBuilder();
    addHoloRingAssembly(holo, 1.48, 12, 0.09, 0.1, pal.holoCyan, 0);
    addHoloRingAssembly(holo, 1.06, 10, 0.07, 0.08, pal.goldGlow, 0.42);

    const beacon = new MeshBuilder();
    addLevCrystal(beacon, 0, 0.28, 0, 0.2, 0.56, 4, pal.holoCyan, pal.holoBeacon);

    const upgradeRig = new MeshBuilder();
    addUpgradeScaffold(upgradeRig, 4, 4, y0, 4.8, pal.stealthSlate, pal.holoCyan, 'stealth');

    return makeNativeModel(
      'yard',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        tier4: makePart(tier4),
        crane: makePart(crane, [-2.25, y0 + 1.45, 0.45]),
        radar: makePart(radar, [2.25, y0 + 1.65, -0.85]),
        holo: makePart(holo, [0, y0 + 4.85, -0.12]),
        beacon: makePart(beacon, [0, y0 + 2.85, -0.12]),
        upgradeRig: makePart(upgradeRig),
      },
      { w: 4, h: 4, faction: 'glassbone' }
    );
  })();

  // 2. power (3x2) — Torus Prism-Cell
  // Ref: docs/art-references/buildings/glassbone/06_economy_storage.png (top-left)
  const power = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 3, 2, pal);
    // Octagonal stepped obsidian reactor plinth
    body.addPrism(0, y0 + 0.34, 0, 8, 1.38, 1.72, 0.68, pal.obsidian);
    body.addPrism(0, y0 + 0.72, 0, 8, 1.08, 1.24, 0.14, pal.stealthSlate);
    // Central glowing photonic plasma column
    body.addCylinder(0, y0 + 1.35, 0, 0.42, 0.56, 1.25, 8, pal.holoCyan);
    body.addCylinder(0, y0 + 1.45, 0, 0.24, 0.34, 1.45, 8, pal.holoIce);
    // 4 massive inward-leaning ceramic-white containment petals matching sheet 06
    addFacetedButtressRing(
      body,
      4,
      1.54,
      y0 + 0.24,
      2.38,
      0.46,
      0.74,
      0.28,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );
    // Lateral phase-capacitor pods spanning the 3x2 width
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 2.26, y0 + 0.48, 0, 0.96, 0.88, 1.95, 0.07, pal.obsidian);
      body.addBeveledBox(sx * 2.28, y0 + 0.96, 0, 0.76, 0.16, 1.65, 0.04, pal.chromeWhite);
      body.addBox(sx * 2.26, y0 + 0.56, 0.99, 0.58, 0.36, 0.08, pal.holoCyan);
      body.addBox(sx * 2.26, y0 + 0.56, -0.99, 0.58, 0.36, 0.08, pal.holoCyan);
      body.addBox(sx * 1.74, y0 + 0.48, 0, 0.28, 0.22, 0.44, pal.opticalGold);
    }

    const turbine = new MeshBuilder();
    addHoloRingAssembly(turbine, 1.04, 12, 0.11, 0.14, pal.holoCyan, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      turbine.addBox(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62, 0.46, 0.08, 0.12, {
        ...pal.chromeWhite,
        rot: [0, -a, 0],
      });
    }

    const turbine2 = new MeshBuilder();
    addHoloRingAssembly(turbine2, 0.74, 10, 0.08, 0.1, pal.holoIce, 0);
    addHoloRingAssembly(turbine2, 0.52, 8, 0.06, 0.07, pal.goldGlow, 0.24);

    const heatVent = new MeshBuilder();
    for (const sx of [-1.98, 1.98]) {
      heatVent.addBeveledBox(sx, 0.06, 0, 0.58, 0.1, 0.76, 0.02, pal.stealthSlate);
      heatVent.addBox(sx, 0.02, 0, 0.42, 0.05, 0.58, pal.holoCyan);
    }

    return makeNativeModel(
      'power',
      {
        body: makePart(body),
        turbine: makePart(turbine, [0, y0 + 2.08, 0]),
        turbine2: makePart(turbine2, [0, y0 + 2.58, 0]),
        heatVent: makePart(heatVent, [0, y0 + 1.06, -0.58]),
      },
      {
        w: 3,
        h: 2,
        faction: 'glassbone',
        smokeAnchors: [
          [-2.12, y0 + 1.18, -0.68],
          [2.12, y0 + 1.18, -0.68],
        ],
      }
    );
  })();

  // 3. refinery (4x3, T1-T3) — Prism Siphon-Terminal -> Thermal Cracker -> Catalytic Refinery
  // Ref: docs/art-references/buildings/glassbone/03_refinery_t1_t3.png
  const refinery = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 4, 3, pal);
    // Main obsidian refining core + front reception dock (+Z)
    body.addPrism(0, y0 + 0.36, -0.35, 8, 2.05, 2.45, 0.72, pal.obsidian);
    body.addBox(0, y0 + 0.1, 1.45, 2.35, 0.16, 2.15, pal.obsidianDeep);
    body.addBox(0, y0 + 0.2, 1.35, 1.56, 0.06, 1.45, pal.vitrixGlow);
    addDockRamp(body, 0, y0, 2.48, 1.85, 0.84, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, '+z');
    // Flanking vertical faceted ice-cyan prism separation crystals (sheet 03 signature!)
    for (const sx of [-1.72, 1.72]) {
      body.addPrism(sx, y0 + 0.65, -0.25, 6, 0.48, 0.62, 0.92, pal.obsidian);
      addLevCrystal(body, sx, y0 + 1.72, -0.25, 0.36, 1.48, 6, pal.holoCyan, pal.holoIce);
    }
    // Twin sleek rear cryo-vapor condenser vents (smokeAnchors aligned here)
    for (const sx of [-2.25, 2.25]) {
      body.addPrism(sx, y0 + 1.12, -1.65, 6, 0.22, 0.34, 1.88, pal.obsidian);
      body.addPrism(sx, y0 + 2.1, -1.65, 6, 0.26, 0.22, 0.14, pal.chromeWhite);
      body.addPrism(sx, y0 + 2.2, -1.65, 6, 0.18, 0.18, 0.08, pal.holoCyan);
    }
    // Cleanroom side optical manifolds
    for (const sx of [-1, 1]) {
      addPipeRun(
        body,
        [
          [sx * 1.1, y0 + 0.32, 1.25],
          [sx * 1.95, y0 + 0.32, 0.95],
          [sx * 1.95, y0 + 0.62, -0.65],
        ],
        0.1,
        pal.stealthSlate,
        pal.chromeWhite
      );
    }

    // T1-only: Sleek cantilevered white/obsidian stealth hood overhanging the Vitrix hopper
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBeveledBox(0, y0 + 1.42, 0.15, 2.15, 0.62, 2.65, 0.1, pal.chromeWhite);
    onlyTier1.addBeveledBox(0, y0 + 1.56, 0.35, 1.48, 0.42, 2.38, 0.08, pal.obsidian);
    onlyTier1.addBox(0, y0 + 1.38, 1.52, 1.22, 0.14, 0.12, pal.holoCyan);
    onlyTier1.addBox(0, y0 + 1.8, -0.15, 1.12, 0.1, 1.45, pal.faction1);

    // T2: Thermal Cracker — octagonal cracking drum + 4 tall white/blue stealth fins + lateral hover-docks!
    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 1.72, -0.35, 8, 1.15, 1.48, 1.95, pal.obsidian);
    tier2.addPrism(0, y0 + 2.74, -0.35, 8, 0.92, 1.15, 0.22, pal.chromeWhite);
    tier2.addCylinder(0, y0 + 2.88, -0.35, 0.68, 0.78, 0.14, 8, pal.holoCyan);
    addWindowBank(tier2, 0, y0 + 1.95, 0.92, 1.45, 0.68, 0.14, 3, pal.stealthSlate, pal.holoCyan, 'x');
    addFacetedButtressRing(
      tier2,
      4,
      1.78,
      y0 + 0.68,
      2.72,
      0.32,
      0.64,
      0.16,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan
    );
    // Cantilevered lateral perimeter hover-dock aprons (-X and +X, strictly inside ±3.90!)
    for (const sx of [-1, 1]) {
      tier2.addPrism(sx * 3.05, y0 + 0.28, 0.25, 6, 0.76, 0.84, 0.2, pal.stealthSlate);
      tier2.addPrism(sx * 3.05, y0 + 0.4, 0.25, 6, 0.64, 0.64, 0.06, pal.holoCyan);
      tier2.addBeveledBox(sx * 2.15, y0 + 1.35, 0.25, 1.18, 0.22, 0.84, 0.05, pal.chromeWhite);
      addDockRamp(
        tier2,
        sx * 3.45,
        y0,
        0.25,
        0.72,
        1.12,
        pal.obsidian,
        pal.chromeWhite,
        pal.holoCyan,
        sx > 0 ? '+x' : '-x'
      );
    }

    // T3: Catalytic Refinery — stepped upper catalytic spire + curving cyan & gold optical conduits + diamond crystal
    const tier3 = new MeshBuilder();
    tier3.addPrism(0, y0 + 3.58, -0.35, 6, 0.56, 0.96, 1.56, pal.obsidian);
    tier3.addPrism(0, y0 + 4.44, -0.35, 6, 0.36, 0.56, 0.34, pal.chromeWhite);
    tier3.addCylinder(0, y0 + 4.65, -0.35, 0.22, 0.3, 0.32, 6, pal.holoIce);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      addConduitArc(
        tier3,
        ca * 1.48,
        y0 + 1.65,
        -0.35 + sa * 1.48,
        ca * 1.68,
        y0 + 3.15,
        -0.35 + sa * 1.68,
        ca * 0.62,
        y0 + 3.85,
        -0.35 + sa * 0.62,
        0.1,
        i % 2 === 0 ? pal.holoConduit : pal.goldGlow,
        pal.obsidian
      );
    }
    addHoloRingAssembly(tier3, 1.18, 12, 0.08, 0.08, pal.holoCyan, y0 + 5.18);
    addHoloRingAssembly(tier3, 0.82, 10, 0.07, 0.07, pal.goldGlow, y0 + 4.92);
    addLevCrystal(tier3, 0, y0 + 5.55, -0.35, 0.42, 1.28, 6, pal.holoCyan, pal.holoIce);

    // Raw Vitrix hopper cargo (scales vertically with rawVtx / rawVtxCap)
    const hopperCargo = new MeshBuilder();
    hopperCargo.addCrystalCluster(0, 0.04, 0, 7, 0.72, 1.05, {
      seed: 1307,
      coreColor: pal.vitrixGlow.color,
      midColor: pal.holoCyan.color,
      deepColor: pal.opticGlass.color,
      emissive: 1.35,
    });

    // Rotating optical prism-cleaver drum inside cracking core
    const crusher = new MeshBuilder();
    crusher.addPrism(0, 0, 0, 6, 0.76, 0.76, 0.22, pal.stealthSlate);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      crusher.addBox(Math.cos(a) * 0.44, 0.04, Math.sin(a) * 0.44, 0.56, 0.14, 0.14, {
        ...pal.holoCyan,
        rot: [0, -a, 0],
      });
    }

    const beacon = new MeshBuilder();
    addLevCrystal(beacon, 0, 0.22, 0, 0.16, 0.44, 4, pal.holoCyan, pal.holoBeacon);

    const upgradeRig = new MeshBuilder();
    addUpgradeScaffold(upgradeRig, 4, 3, y0, 4.4, pal.stealthSlate, pal.holoCyan, 'stealth');

    return makeNativeModel(
      'refinery',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        hopperCargo: makePart(hopperCargo, [0, y0 + 0.16, 1.35]),
        crusher: makePart(crusher, [0, y0 + 0.88, -0.35]),
        beacon: makePart(beacon, [0, y0 + 2.96, -1.55]),
        upgradeRig: makePart(upgradeRig),
      },
      {
        w: 4,
        h: 3,
        faction: 'glassbone',
        smokeAnchors: [
          [-2.25, y0 + 2.28, -1.65],
          [2.25, y0 + 2.28, -1.65],
        ],
      }
    );
  })();

  // 4. silo (2x3, T1-T2) — Faceted Prism-Vault
  // Ref: docs/art-references/buildings/glassbone/06_economy_storage.png (top-right)
  const silo = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 2, 3, pal);
    const podCoords: Array<[number, number]> = [
      [-0.86, -1.18],
      [0.86, -1.18],
      [-0.86, 1.18],
      [0.86, 1.18],
    ];
    for (const [px, pz] of podCoords) {
      body.addPrism(px, y0 + 0.24, pz, 6, 0.68, 0.78, 0.48, pal.obsidian);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI * 0.16;
        body.addBox(px + Math.cos(a) * 0.62, y0 + 1.12, pz + Math.sin(a) * 0.62, 0.12, 1.62, 0.18, pal.chromeWhite);
      }
    }
    // Perimeter cyan transfer conduit linking all 4 vaults
    addPipeRun(
      body,
      [
        [-0.86, y0 + 0.34, -1.18],
        [0.86, y0 + 0.34, -1.18],
        [0.86, y0 + 0.34, 1.18],
        [-0.86, y0 + 0.34, 1.18],
        [-0.86, y0 + 0.34, -1.18],
      ],
      0.09,
      pal.holoConduit,
      pal.obsidian
    );
    body.addBeveledBox(0, y0 + 0.42, 0, 1.25, 0.56, 1.45, 0.06, pal.stealthSlate);

    const onlyTier1 = new MeshBuilder();
    for (const [px, pz] of podCoords) {
      onlyTier1.addPrism(px, y0 + 1.98, pz, 6, 0.42, 0.66, 0.34, pal.chromeWhite);
      onlyTier1.addPrism(px, y0 + 2.18, pz, 6, 0.24, 0.42, 0.1, pal.holoCyan);
    }

    // T2: Armored obsidian exoskeleton ribs around vaults + tall central crystal prism spire
    const tier2 = new MeshBuilder();
    for (const [px, pz] of podCoords) {
      tier2.addPrism(px, y0 + 2.12, pz, 6, 0.54, 0.74, 0.44, pal.obsidian);
      tier2.addPrism(px, y0 + 2.42, pz, 6, 0.36, 0.52, 0.16, pal.faction1);
    }
    tier2.addPrism(0, y0 + 1.65, 0, 6, 0.76, 0.92, 2.05, pal.obsidian);
    tier2.addPrism(0, y0 + 2.86, 0, 6, 0.56, 0.72, 0.85, pal.holoCyan);
    tier2.addPrism(0, y0 + 3.55, 0, 6, 0.04, 0.56, 0.68, pal.holoIce);

    // Rising optical Vitrix crystal cores inside the 4 open-ribbed vaults (scales in sy with credits fill)
    const cargo = new MeshBuilder();
    for (const [px, pz] of podCoords) {
      cargo.addPrism(px, 0.76, pz, 6, 0.46, 0.48, 1.52, pal.holoCyan);
      cargo.addPrism(px, 1.58, pz, 6, 0.18, 0.46, 0.24, pal.holoIce);
    }

    const pressureValve = new MeshBuilder();
    pressureValve.addPrism(0, 0.12, 0, 6, 0.28, 0.38, 0.24, pal.opticalGold);
    pressureValve.addPrism(0, 0.32, 0, 6, 0.16, 0.24, 0.18, pal.holoIce);

    const upgradeRig = new MeshBuilder();
    addUpgradeScaffold(upgradeRig, 2, 3, y0, 3.2, pal.stealthSlate, pal.holoCyan, 'stealth');

    return makeNativeModel(
      'silo',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        cargo: makePart(cargo, [0, y0 + 0.26, 0]),
        pressureValve: makePart(pressureValve, [0, y0 + 0.78, 0]),
        upgradeRig: makePart(upgradeRig),
      },
      { w: 2, h: 3, faction: 'glassbone' }
    );
  })();

  // 5. extractor (3x2, T1-T3) — Molecular Reclaimer -> Arc Kiln -> Foundry Kiln
  // Ref: docs/art-references/buildings/glassbone/04_extractor_t1_t3.png
  const extractor = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 3, 2, pal);
    // Open hexagonal reclamation crucible basin + front intake ramp (+Z)
    body.addPrism(0, y0 + 0.36, -0.05, 6, 1.38, 1.66, 0.72, pal.obsidian);
    body.addPrism(0, y0 + 0.68, -0.05, 6, 1.12, 1.12, 0.14, pal.opticGlass);
    addDockRamp(body, 0, y0, 1.48, 1.24, 0.76, pal.stealthSlate, pal.chromeWhite, pal.holoCyan, '+z');
    // 3 inward-leaning white ceramic prism arms gripping the basin
    addFacetedButtressRing(
      body,
      3,
      1.38,
      y0 + 0.28,
      1.68,
      0.34,
      0.56,
      0.34,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan,
      -Math.PI * 0.5
    );
    // Twin lateral articulated scrap-sorting micro-arms
    addArticulatedArm(body, -1.78, y0 + 0.42, 0.35, 0.68, 0.52, 0.12, pal.stealthSlate, pal.chromeWhite, pal.holoCyan);
    addArticulatedArm(body, 1.78, y0 + 0.42, 0.35, 0.68, 0.52, 0.12, pal.stealthSlate, pal.chromeWhite, pal.holoCyan);
    // Twin compact rear cryo-condenser exhausts (aligned to smokeAnchors)
    for (const sx of [-1.96, 1.96]) {
      body.addPrism(sx, y0 + 0.88, -1.12, 6, 0.18, 0.28, 1.56, pal.obsidian);
      body.addPrism(sx, y0 + 1.7, -1.12, 6, 0.2, 0.2, 0.1, pal.holoCyan);
    }

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBox(0, y0 + 0.82, -1.08, 1.18, 0.28, 0.38, pal.stealthSlate);
    onlyTier1.addBox(0, y0 + 0.98, -1.08, 0.78, 0.1, 0.18, pal.holoCyan);

    // T2: Arc Kiln — heavy arched white/obsidian containment ribs + suspended 3-blade plasma arc emitter
    const tier2 = new MeshBuilder();
    addFacetedButtressRing(
      tier2,
      4,
      1.65,
      y0 + 0.32,
      1.95,
      0.36,
      0.66,
      0.32,
      pal.chromeWhite,
      pal.obsidian,
      pal.holoCyan
    );
    addHoloRingAssembly(tier2, 1.02, 10, 0.08, 0.08, pal.holoCyan, y0 + 1.98);
    // Levitating 3-blade arc emitter head + vertical plasma column into basin
    tier2.addCylinder(0, y0 + 2.48, -0.05, 0.28, 0.32, 0.56, 6, pal.obsidian);
    tier2.addCylinder(0, y0 + 1.52, -0.05, 0.14, 0.24, 1.68, 8, pal.holoIce);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      tier2.addBox(Math.cos(a) * 0.48, y0 + 2.52, -0.05 + Math.sin(a) * 0.48, 0.12, 0.78, 0.26, {
        ...pal.chromeWhite,
        rot: [0, -a, 0],
      });
    }

    // T3: Foundry Kiln — towering split-blade synthesis spire + dual GOLD holo-rings + lateral alloy ingot pads!
    const tier3 = new MeshBuilder();
    for (const sx of [-0.46, 0.46]) {
      tier3.addPrism(sx, y0 + 3.05, -0.05, 4, 0.24, 0.48, 2.55, {
        ...pal.chromeWhite,
        aspectX: 0.72,
        aspectZ: 1.25,
      });
      tier3.addBox(sx * 1.25, y0 + 2.85, -0.05, 0.08, 2.05, 0.14, pal.obsidian);
    }
    tier3.addCylinder(0, y0 + 2.95, -0.05, 0.2, 0.26, 2.15, 8, pal.holoIce);
    addHoloRingAssembly(tier3, 0.94, 12, 0.08, 0.07, pal.goldGlow, y0 + 3.45);
    addHoloRingAssembly(tier3, 0.78, 10, 0.07, 0.07, pal.goldGlow, y0 + 3.85);
    // Elevated lateral hover-pads carrying stacked silver cryo-alloy ingots (sheet 04 T3!)
    for (const sx of [-2.22, 2.22]) {
      tier3.addBeveledBox(sx, y0 + 1.48, 0.15, 0.96, 0.18, 0.96, 0.04, pal.stealthSlate);
      tier3.addBox(sx, y0 + 1.6, 0.15, 0.86, 0.05, 0.86, pal.holoCyan);
      tier3.addBox(sx, y0 + 1.72, 0.02, 0.62, 0.18, 0.24, pal.cryoAlloy);
      tier3.addBox(sx, y0 + 1.72, 0.3, 0.62, 0.18, 0.24, pal.cryoAlloy);
      tier3.addBox(sx, y0 + 1.9, 0.16, 0.56, 0.16, 0.24, pal.ceramicBright);
    }

    // Raw scrap cargo blocks inside crucible (scales vertically with rawScrap / rawScrapCap)
    const hopperCargo = new MeshBuilder();
    hopperCargo.addBeveledBox(-0.24, 0.22, 0.1, 0.38, 0.38, 0.38, 0.04, pal.holoCyan);
    hopperCargo.addBeveledBox(0.28, 0.26, -0.14, 0.42, 0.44, 0.4, 0.04, pal.cryoAlloy);
    hopperCargo.addBeveledBox(0.06, 0.18, 0.28, 0.34, 0.3, 0.34, 0.03, pal.stealthSlate);

    // Spinning magnetic crucible induction rotor
    const kilnDrum = new MeshBuilder();
    addHoloRingAssembly(kilnDrum, 0.96, 6, 0.1, 0.16, pal.stealthSlate, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      kilnDrum.addBox(Math.cos(a) * 0.78, 0.06, Math.sin(a) * 0.78, 0.16, 0.14, 0.26, {
        ...pal.holoCyan,
        rot: [0, -a, 0],
      });
    }

    const heatVent = new MeshBuilder();
    heatVent.addBeveledBox(0, 0.04, 0, 1.25, 0.12, 0.56, 0.03, pal.chromeWhite);
    heatVent.addBox(0, 0.01, 0, 1.04, 0.05, 0.36, pal.holoCyan);

    const beacon = new MeshBuilder();
    addLevCrystal(beacon, 0, 0.2, 0, 0.14, 0.4, 4, pal.holoCyan, pal.holoBeacon);

    const upgradeRig = new MeshBuilder();
    addUpgradeScaffold(upgradeRig, 3, 2, y0, 3.8, pal.stealthSlate, pal.holoCyan, 'stealth');

    return makeNativeModel(
      'extractor',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        hopperCargo: makePart(hopperCargo, [0, y0 + 0.72, -0.05]),
        kilnDrum: makePart(kilnDrum, [0, y0 + 0.86, -0.05]),
        heatVent: makePart(heatVent, [0, y0 + 1.05, -1.18]),
        beacon: makePart(beacon, [-1.45, y0 + 1.42, -0.95]),
        upgradeRig: makePart(upgradeRig),
      },
      {
        w: 3,
        h: 2,
        faction: 'glassbone',
        smokeAnchors: [
          [-1.96, y0 + 1.78, -1.12],
          [1.96, y0 + 1.78, -1.12],
        ],
      }
    );
  })();

  // 6. alloysilo (3x2, T1-T2) — Cryo-Alloy Pods
  // Ref: docs/art-references/buildings/glassbone/06_economy_storage.png (bottom-left)
  const alloysilo = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 3, 2, pal);
    const podCoords: Array<[number, number]> = [
      [-1.18, -0.78],
      [1.18, -0.78],
      [-1.18, 0.78],
      [1.18, 0.78],
    ];
    for (const [px, pz] of podCoords) {
      body.addPrism(px, y0 + 0.68, pz, 6, 0.56, 0.68, 1.36, pal.obsidian);
      body.addPrism(px, y0 + 0.78, pz, 6, 0.44, 0.52, 0.96, pal.stealthSlate);
      body.addBox(px, y0 + 0.8, pz + 0.56, 0.28, 0.88, 0.08, pal.holoDim);
    }
    // Central cryo-manifold plinth + coolant lines
    body.addBeveledBox(0, y0 + 0.28, 0, 1.65, 0.56, 2.25, 0.06, pal.obsidianDeep);
    addPipeRun(
      body,
      [
        [-1.18, y0 + 0.26, 0.78],
        [-1.18, y0 + 0.26, -0.78],
        [1.18, y0 + 0.26, -0.78],
        [1.18, y0 + 0.26, 0.78],
      ],
      0.08,
      pal.holoIce,
      pal.stealthSlate
    );

    const onlyTier1 = new MeshBuilder();
    for (const [px, pz] of podCoords) {
      onlyTier1.addPrism(px, y0 + 1.44, pz, 6, 0.48, 0.58, 0.22, pal.chromeWhite);
      onlyTier1.addPrism(px, y0 + 1.56, pz, 6, 0.34, 0.42, 0.06, pal.holoIce);
    }

    // T2: Tall reinforced frosted cryo-pods + overhead magnetic stacker gantry & cryo-halo
    const tier2 = new MeshBuilder();
    for (const [px, pz] of podCoords) {
      tier2.addPrism(px, y0 + 1.78, pz, 6, 0.58, 0.64, 0.88, pal.chromeWhite);
      tier2.addPrism(px, y0 + 2.28, pz, 6, 0.44, 0.56, 0.18, pal.faction1);
      tier2.addBox(px, y0 + 1.78, pz + 0.56, 0.26, 0.72, 0.08, pal.holoCyan);
    }
    // Overhead rail spanning left/right pods for stackerCrane
    tier2.addBeveledBox(0, y0 + 2.48, 0, 3.15, 0.18, 0.42, 0.04, pal.obsidian);
    tier2.addBox(0, y0 + 2.58, 0, 2.85, 0.06, 0.14, pal.holoCyan);
    addHoloRingAssembly(tier2, 0.78, 10, 0.07, 0.07, pal.holoIce, y0 + 2.95);

    // Rising stacks of refined cryo-alloy ingots in the central bay (scales in sy with alloy fill)
    const ingotCargo = new MeshBuilder();
    for (let row = 0; row < 3; row++) {
      const iy = 0.14 + row * 0.32;
      for (const iz of [-0.46, 0, 0.46]) {
        ingotCargo.addBeveledBox(0, iy, iz, 1.06, 0.24, 0.34, 0.03, row % 2 === 0 ? pal.cryoAlloy : pal.chromeWhite);
      }
    }

    // Sliding magnetic hoist carriage (translates tx/ty at T2)
    const stackerCrane = new MeshBuilder();
    stackerCrane.addBeveledBox(0, 0, 0, 0.54, 0.24, 0.64, 0.04, pal.chromeWhite);
    stackerCrane.addBox(0, -0.22, 0, 0.22, 0.26, 0.22, pal.faction1);
    stackerCrane.addBox(0, -0.38, 0, 0.46, 0.08, 0.34, pal.holoCyan);

    const upgradeRig = new MeshBuilder();
    addUpgradeScaffold(upgradeRig, 3, 2, y0, 2.8, pal.stealthSlate, pal.holoCyan, 'stealth');

    return makeNativeModel(
      'alloysilo',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        ingotCargo: makePart(ingotCargo, [0, y0 + 0.56, 0]),
        stackerCrane: makePart(stackerCrane, [0, y0 + 2.34, 0]),
        upgradeRig: makePart(upgradeRig),
      },
      { w: 3, h: 2, faction: 'glassbone' }
    );
  })();

  // 7. geotap (3x3) — Thermal Optic-Tap
  // Ref: docs/art-references/buildings/glassbone/06_economy_storage.png (bottom-right-left)
  const geotap = (() => {
    const body = new MeshBuilder();
    const y0 = addGlassboneBase(body, 3, 3, pal);
    // Heavy octagonal stepped obsidian geothermal plinth
    body.addPrism(0, y0 + 0.42, 0, 8, 1.85, 2.45, 0.84, pal.obsidian);
    body.addPrism(0, y0 + 0.94, 0, 8, 1.38, 1.65, 0.24, pal.stealthSlate);
    // 4 heavy ceramic-white radial stabilizer clamps gripping central optic bore tower
    addFacetedButtressRing(
      body,
      4,
      1.78,
      y0 + 0.36,
      1.82,
      0.44,
      1.18,
      0.34,
      pal.chromeWhite,
      pal.faction1,
      pal.holoCyan,
      0
    );
    // Central slotted optic siphon tower
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBeveledBox(Math.cos(a) * 0.64, y0 + 1.98, Math.sin(a) * 0.64, 0.28, 2.05, 0.38, 0.04, {
        ...pal.obsidian,
        rot: [0, -a, 0],
      });
      body.addBox(Math.cos(a) * 0.54, y0 + 1.98, Math.sin(a) * 0.54, 0.1, 1.78, 0.14, {
        ...pal.holoCyan,
        rot: [0, -a, 0],
      });
    }
    addHoloRingAssembly(body, 0.86, 10, 0.07, 0.08, pal.holoCyan, y0 + 2.86);

    // High-RPM optical geothermal bore drill / energy column
    const boreHead = new MeshBuilder();
    boreHead.addCylinder(0, 0, 0, 0.26, 0.34, 1.85, 6, pal.holoCyan);
    boreHead.addCylinder(0, 0.2, 0, 0.14, 0.14, 2.25, 6, pal.holoIce);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      boreHead.addBox(Math.cos(a) * 0.34, -0.35, Math.sin(a) * 0.34, 0.12, 0.72, 0.24, {
        ...pal.chromeWhite,
        rot: [0, -a, 0],
      });
    }

    // Oscillating harmonic thermal stabilizer lever
    const pumpArm = new MeshBuilder();
    pumpArm.addCylinder(0, 0, 0, 0.2, 0.22, 0.34, 8, pal.opticalGold);
    pumpArm.addBeveledBox(0, 0.28, 0.56, 0.24, 0.18, 1.28, 0.04, pal.chromeWhite);
    pumpArm.addBox(0, 0.28, 1.16, 0.34, 0.22, 0.22, pal.holoCyan);

    // Pulsing crown optic pressure emitter
    const ventValve = new MeshBuilder();
    addHoloRingAssembly(ventValve, 0.52, 8, 0.07, 0.08, pal.holoIce, 0);
    addLevCrystal(ventValve, 0, 0.32, 0, 0.22, 0.64, 6, pal.holoCyan, pal.holoIce);

    return makeNativeModel(
      'geotap',
      {
        body: makePart(body),
        boreHead: makePart(boreHead, [0, y0 + 1.82, 0]),
        pumpArm: makePart(pumpArm, [-1.52, y0 + 1.08, -0.58]),
        ventValve: makePart(ventValve, [0, y0 + 3.12, 0]),
      },
      {
        w: 3,
        h: 3,
        faction: 'glassbone',
        smokeAnchors: [[0, y0 + 3.55, 0]],
      }
    );
  })();

  return {
    yard,
    power,
    refinery,
    silo,
    extractor,
    alloysilo,
    geotap,
  };
}
