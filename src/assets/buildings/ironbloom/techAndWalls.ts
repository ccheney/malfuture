/**
 * Ironbloom Syndicate — Tech, Wonder & Wall Fortifications (7 native-scale structures).
 *
 * Authoritative Nano Banana 3 Reference Sheets:
 *  - `docs/art-references/buildings/ironbloom/06_economy_storage.png` (`relay_pylon`)
 *  - `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (`radar`, `tech`, `wonder`)
 *  - `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (`wall`, `wallgate`, `wallturret`)
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import {
  addFlangedStack,
  addHazardStripes,
  addHoloRingAssembly,
  addPipeRun,
  addSlopedBunker,
  addTrussTower,
  addWallConnectors,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import { addBlastDoor, addButtressRibs, addIronApron, addRoofCatwalk, type IronbloomPalette } from './palette.js';

export function buildIronbloomTechAndWallBuildings(
  ctx: BuildingBuilderContext,
  p: IronbloomPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  /* --------------------------------------------------------------------------
   * 13. radar (3x2): Steel Radar-Array
   * Reference: `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (top-center)
   * ------------------------------------------------------------------------*/
  const radar = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 3, 2, p);

    // Octagonal reinforced bunker plinth with vertical armor ribs & glowing perimeter slits
    body.addPrism(0, y0 + 0.56, 0, 8, 1.48, 1.68, 1.12, p.gunmetal);
    body.addPrism(0, y0 + 1.18, 0, 8, 1.56, 1.56, 0.16, p.vermilion);
    addBlastDoor(body, 0, y0, 1.58, 0.88, 0.76, '+z', p);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      body.addBox(Math.cos(a) * 1.52, y0 + 0.88, Math.sin(a) * 1.52, 0.24, 0.12, 0.14, {
        ...p.furnaceGlow,
        rot: [0, -a, 0],
      });
    }
    // Left flanking transformer cabinet with twin ceramic surge bushings
    body.addBeveledBox(-2.15, y0 + 0.44, -0.35, 1.05, 0.88, 1.35, 0.05, p.darkIron);
    for (const tz of [-0.68, -0.02]) {
      body.addCylinder(-2.15, y0 + 1.08, tz, 0.08, 0.11, 0.44, 6, p.copper);
      body.addCylinder(-2.15, y0 + 1.32, tz, 0.12, 0.12, 0.08, 6, p.amberLamp);
    }
    // Right telemetry generator box
    body.addBeveledBox(2.15, y0 + 0.38, 0.25, 0.95, 0.76, 1.25, 0.04, p.darkIron);
    addWindowBank(body, 2.15, y0 + 0.48, 0.9, 0.68, 0.18, 0.08, 2, p.recess, p.amberLamp, 'x');

    // Rotating azimuthBase turntable & heavy twin elevation trunnion yoke
    const azimuthBase = new MeshBuilder();
    azimuthBase.addCylinder(0, 0.18, 0, 1.15, 1.25, 0.36, 10, p.deepSteel);
    azimuthBase.addBeveledBox(-0.62, 0.72, -0.1, 0.28, 1.05, 0.72, 0.04, p.gunmetal);
    azimuthBase.addBeveledBox(0.62, 0.72, -0.1, 0.28, 1.05, 0.72, 0.04, p.gunmetal);
    azimuthBase.addBox(0, 0.62, -0.58, 0.96, 0.56, 0.52, p.vermilion);

    // Massive tilted faceted parabolic steel radar dish (parent = azimuthBase)
    const dish = new MeshBuilder();
    dish.addCylinder(0, 0.35, -0.18, 0.62, 0.44, 0.36, 10, { ...p.darkIron, rot: [0.68, 0, 0] });
    dish.addPrism(0, 0.78, 0.18, 12, 1.78, 0.56, 0.42, { ...p.chalk, rot: [0.68, 0, 0] });
    dish.addPrism(0, 0.88, 0.26, 12, 1.56, 0.42, 0.16, { ...p.gunmetal, rot: [0.68, 0, 0] });
    // Rim aviation warning dots & tripod feed horn
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      dish.addBox(
        Math.cos(a) * 1.62,
        0.85 + Math.sin(a) * 1.12,
        0.45 - Math.sin(a) * 0.92,
        0.12,
        0.12,
        0.12,
        p.beaconStrobe
      );
    }
    for (const [fx, fy] of [
      [0, 1.1],
      [-0.95, -0.55],
      [0.95, -0.55],
    ]) {
      dish.addPipe(
        [
          [fx, 0.78 + fy * 0.68, 0.26 - fy * 0.52],
          [0, 1.48, 1.25],
        ],
        0.045,
        5,
        p.ochre
      );
    }
    dish.addCylinder(0, 1.52, 1.3, 0.14, 0.18, 0.26, 8, { ...p.vermilion, rot: [0.68, 0, 0] });

    // Glowing central uplinkCore at feed focal point
    const uplinkCore = new MeshBuilder();
    uplinkCore.addPrism(0, 0, 0, 6, 0.18, 0.18, 0.32, p.furnaceGlow);

    return makeNativeModel(
      'radar',
      {
        body: makePart(body),
        azimuthBase: makePart(azimuthBase, [0, y0 + 1.26, 0]),
        dish: makePart(dish, [0, 1.02, 0.02], 'azimuthBase'),
        uplinkCore: makePart(uplinkCore, [0, 1.56, 1.36], 'dish'),
      },
      { w: 3, h: 2, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 14. tech (4x3): Metallurgy Lab
   * Reference: `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (top-right)
   * ------------------------------------------------------------------------*/
  const tech = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 4, 3, p);

    // Left stepped metallurgy research hall with glowing furnace windows
    addSlopedBunker(body, -2.35, y0, -0.45, 2.65, 4.15, 1.88, 0.84, p.gunmetal, p.darkIron, p.deepSteel);
    addWindowBank(body, -2.35, y0 + 1.22, 1.55, 1.85, 0.34, 0.14, 4, p.recess, p.furnaceGlow, 'x');
    addWindowBank(body, -3.62, y0 + 1.22, -0.45, 0.14, 0.34, 2.65, 5, p.recess, p.furnaceGlow, 'z');
    addRoofCatwalk(body, -2.35, y0 + 2.04, -0.45, 2.15, 3.35, p);

    // Right foundry power & blast-stack wing
    addSlopedBunker(body, 2.38, y0, -0.65, 2.45, 3.75, 1.65, 0.85, p.gunmetal, p.darkIron, p.deepSteel);
    addWindowBank(body, 3.55, y0 + 0.98, -0.65, 0.14, 0.32, 2.25, 4, p.recess, p.amberLamp, 'z');
    addFlangedStack(body, 2.05, y0, -1.78, 0.22, 0.34, 3.65, p.gunmetal, p.vermilion, p.furnaceGlow);
    addFlangedStack(body, 2.78, y0, -1.48, 0.18, 0.28, 3.35, p.darkIron, p.vermilion, p.furnaceGlow);

    // Central open-air induction furnace lab plinth & front entrance
    body.addBeveledBox(0, y0 + 0.65, 0.45, 3.45, 1.3, 3.35, 0.06, p.darkIron);
    addBlastDoor(body, 0, y0, 2.15, 1.35, 1.08, '+z', p);
    // 4 heavy vertical steel induction containment pillars around central molten core
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const px = Math.cos(a) * 1.42;
      const pz = 0.25 + Math.sin(a) * 1.42;
      body.addBox(px, y0 + 2.32, pz, 0.26, 2.15, 0.26, p.deepSteel);
      body.addBox(px, y0 + 3.42, pz, 0.36, 0.18, 0.36, p.vermilion);
    }
    // Top pipe bridge crowning the induction reactor
    addPipeRun(
      body,
      [
        [-1.0, y0 + 3.45, -0.75],
        [0, y0 + 3.78, 0.25],
        [1.0, y0 + 3.45, 1.25],
      ],
      0.13,
      p.gunmetal,
      p.copper
    );
    addRoofCatwalk(body, 0, y0 + 1.32, 1.85, 3.25, 0.65, p);

    // Outer rotating induction furnace coil ring
    const ring = new MeshBuilder();
    addHoloRingAssembly(ring, 1.28, 12, 0.18, 0.24, p.copper, 0);
    addHoloRingAssembly(ring, 1.12, 12, 0.1, 0.14, p.slagCore, 0);

    // Counter-rotating tilted inner plasma-slag ring
    const innerRing = new MeshBuilder();
    addHoloRingAssembly(innerRing, 0.88, 10, 0.14, 0.18, p.ochre, 0);
    addHoloRingAssembly(innerRing, 0.76, 10, 0.08, 0.1, p.furnaceGlow, 0);

    // Blazing levitating molten crucible core
    const researchCore = new MeshBuilder();
    researchCore.addPrism(0, 0, 0, 8, 0.42, 0.52, 0.68, p.slagCore);
    researchCore.addPrism(0, 0.45, 0, 8, 0.14, 0.42, 0.28, p.arcSpark);
    researchCore.addPrism(0, -0.45, 0, 8, 0.42, 0.14, 0.28, p.furnaceGlow);

    return makeNativeModel(
      'tech',
      {
        body: makePart(body),
        ring: makePart(ring, [0, y0 + 2.28, 0.25]),
        innerRing: makePart(innerRing, [0, y0 + 2.68, 0.25]),
        researchCore: makePart(researchCore, [0, y0 + 2.48, 0.25]),
      },
      {
        w: 4,
        h: 3,
        faction: 'ironbloom',
        smokeAnchors: [
          [2.05, y0 + 3.72, -1.78],
          [2.78, y0 + 3.42, -1.48],
        ],
      }
    );
  })();

  /* --------------------------------------------------------------------------
   * 15. relay_pylon (1x1): High-Tension Stanchion
   * Reference: `docs/art-references/buildings/ironbloom/06_economy_storage.png` (bottom-right)
   * ------------------------------------------------------------------------*/
  const relay_pylon = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 1, 1, p);

    // Twin compact base transformer cabinets with ceramic surge tips
    for (const sx of [-0.62, 0.62]) {
      body.addBeveledBox(sx, y0 + 0.26, 0.25, 0.44, 0.52, 0.56, 0.03, p.darkIron);
      body.addCylinder(sx, y0 + 0.64, 0.25, 0.05, 0.07, 0.26, 6, p.copper);
    }
    // Tall tapered steel lattice transmission tower
    addTrussTower(body, 0, y0, 0, 0.88, 0.88, 3.85, p.deepSteel, p.gunmetal);
    // Twin wide high-tension crossarms with hanging glowing amber ceramic insulators
    for (const [cy, span] of [
      [y0 + 2.55, 1.62],
      [y0 + 3.35, 1.38],
    ]) {
      body.addBox(0, cy, 0, span, 0.12, 0.16, p.gunmetal);
      body.addBox(0, cy + 0.08, 0, span * 0.72, 0.08, 0.1, p.vermilion);
      for (const sx of [-1, 1]) {
        body.addCylinder(sx * (span * 0.48), cy - 0.24, 0, 0.1, 0.12, 0.36, 8, p.amberLamp);
        body.addCylinder(sx * (span * 0.48), cy - 0.1, 0, 0.14, 0.14, 0.06, 8, p.copper);
      }
    }

    // Pulsing copper/furnace induction tether core inside middle bay
    const tetherCore = new MeshBuilder();
    tetherCore.addPrism(0, 0, 0, 6, 0.22, 0.22, 0.48, p.furnaceGlow);
    tetherCore.addCylinder(0, 0, 0, 0.28, 0.28, 0.1, 6, p.copper);

    // Rotating stabilizer collar ring
    const ring = new MeshBuilder();
    addHoloRingAssembly(ring, 0.44, 8, 0.07, 0.08, p.ochre, 0);

    // Apex lightning arrestor & glowing emitter tip
    const emitterTip = new MeshBuilder();
    emitterTip.addCylinder(0, 0.36, 0, 0.04, 0.08, 0.72, 6, p.deepSteel);
    emitterTip.addPrism(0, 0.76, 0, 6, 0.12, 0.16, 0.22, p.furnaceGlow);

    return makeNativeModel(
      'relay_pylon',
      {
        body: makePart(body),
        tetherCore: makePart(tetherCore, [0, y0 + 1.85, 0]),
        ring: makePart(ring, [0, y0 + 2.95, 0]),
        emitterTip: makePart(emitterTip, [0, y0 + 3.85, 0]),
      },
      { w: 1, h: 1, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 16. wonder (5x5, S1–S3): Monolith of Labor
   * Reference: `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (bottom-right)
   * ------------------------------------------------------------------------*/
  const wonder = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 5, 5, p);

    // Massive Stage-1 brutalist terraced foundry ziggurat base with battered corner piers
    addSlopedBunker(body, 0, y0, 0, 8.6, 8.6, 2.25, 0.86, p.gunmetal, p.darkIron, p.deepSteel);
    // 4 colossal battered corner fortress piers with vermilion shoulder caps
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        body.addBeveledBox(sx * 3.85, y0 + 1.25, sz * 3.85, 1.38, 2.48, 1.38, 0.08, p.darkIron);
        body.addBox(sx * 3.85, y0 + 2.52, sz * 3.85, 1.18, 0.18, 1.18, p.vermilion);
      }
    }
    // Grand union blast gates on +Z and +X facades + perimeter furnace alcoves
    addBlastDoor(body, 0, y0, 4.35, 1.95, 1.58, '+z', p);
    addBlastDoor(body, 4.35, y0, 0, 1.95, 1.58, '+x', p);
    addButtressRibs(body, 0, y0, 4.32, 6.2, 0.38, 2.18, 4, 'x', p.deepSteel, p.vermilion);
    addButtressRibs(body, 0, y0, -4.32, 6.2, 0.38, 2.18, 4, 'x', p.deepSteel, p.vermilion);
    addRoofCatwalk(body, 0, y0 + 2.42, 0, 7.25, 7.25, p);

    // onlyTier1: Stage 1 foundation ring & twin starter ochre construction cranes
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 2.65, 0, 8, 2.25, 2.55, 0.56, p.darkIron);
    onlyTier1.addCylinder(0, y0 + 2.95, 0, 1.65, 1.65, 0.12, 10, p.slagCore);
    for (const sx of [-3.4, 3.4]) {
      addTrussTower(onlyTier1, sx, y0 + 2.25, 0, 0.45, 0.45, 1.85, p.ochre, p.deepSteel);
      onlyTier1.addBox(sx * 0.72, y0 + 4.12, 0, 2.2, 0.2, 0.22, p.ochre);
    }

    // tier2: Stage 2 middle terraced citadel tier with illuminated furnace colonnade & external stairs
    const tier2 = new MeshBuilder();
    addSlopedBunker(tier2, 0, y0 + 2.25, 0, 6.45, 6.45, 2.15, 0.84, p.gunmetal, p.darkIron, p.vermilion);
    addWindowBank(tier2, 0, y0 + 3.25, 3.08, 4.45, 0.62, 0.16, 6, p.recess, p.furnaceGlow, 'x');
    addWindowBank(tier2, 0, y0 + 3.25, -3.08, 4.45, 0.62, 0.16, 6, p.recess, p.furnaceGlow, 'x');
    addWindowBank(tier2, 3.08, y0 + 3.25, 0, 0.16, 0.62, 4.45, 6, p.recess, p.furnaceGlow, 'z');
    addWindowBank(tier2, -3.08, y0 + 3.25, 0, 0.16, 0.62, 4.45, 6, p.recess, p.furnaceGlow, 'z');
    addRoofCatwalk(tier2, 0, y0 + 4.55, 0, 5.25, 5.25, p);
    // Flanking ochre tower cranes inspecting the rising monolith
    addTrussTower(tier2, -3.75, y0 + 2.25, -1.65, 0.42, 0.42, 2.45, p.ochre, p.deepSteel);
    tier2.addBox(-2.95, y0 + 4.72, -1.65, 2.15, 0.2, 0.22, p.ochre);
    addTrussTower(tier2, 3.75, y0 + 2.25, 1.65, 0.42, 0.42, 2.45, p.ochre, p.deepSteel);
    tier2.addBox(2.95, y0 + 4.72, 1.65, 2.15, 0.2, 0.22, p.ochre);

    // tier3: Stage 3 towering upper citadel frustum & roaring molten crucible cauldron crown!
    const tier3 = new MeshBuilder();
    addSlopedBunker(tier3, 0, y0 + 4.4, 0, 4.45, 4.45, 2.05, 0.74, p.gunmetal, p.deepSteel, p.vermilion);
    addWindowBank(tier3, 0, y0 + 5.35, 1.98, 2.65, 0.72, 0.16, 4, p.recess, p.slagCore, 'x');
    addWindowBank(tier3, 1.98, y0 + 5.35, 0, 0.16, 0.72, 2.65, 4, p.recess, p.slagCore, 'z');
    // Colossal open-top roaring molten crucible cauldron crowning the Monolith of Labor
    tier3.addPrism(0, y0 + 6.92, 0, 8, 1.48, 1.72, 0.96, p.darkIron);
    tier3.addCylinder(0, y0 + 7.25, 0, 1.24, 1.18, 0.28, 10, p.slagCore);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      tier3.addBeveledBox(Math.cos(a) * 1.56, y0 + 7.12, Math.sin(a) * 1.56, 0.34, 0.85, 0.34, 0.04, p.vermilion);
    }

    // Rotating monumental crownRing orbiting the crucible apex
    const crownRing = new MeshBuilder();
    addHoloRingAssembly(crownRing, 2.12, 12, 0.18, 0.24, p.ochre, 0);
    addHoloRingAssembly(crownRing, 1.92, 12, 0.1, 0.12, p.furnaceGlow, 0);

    // Blazing molten apexCore rising above the cauldron
    const apexCore = new MeshBuilder();
    apexCore.addPrism(0, 0, 0, 8, 0.48, 0.78, 1.15, p.slagCore);
    apexCore.addPrism(0, 0.78, 0, 8, 0.12, 0.48, 0.65, p.amberLamp);

    return makeNativeModel(
      'wonder',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        crownRing: makePart(crownRing, [0, y0 + 7.45, 0]),
        apexCore: makePart(apexCore, [0, y0 + 7.55, 0]),
      },
      {
        w: 5,
        h: 5,
        faction: 'ironbloom',
        smokeAnchors: [[0, y0 + 7.42, 0, 3]],
      }
    );
  })();

  /* --------------------------------------------------------------------------
   * 17. wall (1x1, T1–T3): Blast Wall
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (top-1..3)
   * ------------------------------------------------------------------------*/
  const wall = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 1, 1, p);
    // Heavy riveted central blast pier
    body.addBeveledBox(0, y0 + 0.52, 0, 1.05, 1.04, 1.05, 0.05, p.gunmetal);
    body.addBox(0, y0 + 0.16, 0, 1.24, 0.32, 1.24, p.darkIron);
    body.addBox(0, y0 + 0.65, 0, 1.1, 0.12, 1.1, p.vermilion);

    // onlyTier1: low T1 riveted barricade cap
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBeveledBox(0, y0 + 1.12, 0, 0.96, 0.16, 0.96, 0.03, p.deepSteel);
    onlyTier1.addBox(0, y0 + 1.22, 0, 0.32, 0.08, 0.32, p.ochre);

    // tier2: tall sloped reinforced buttressed wall + rooftop steel catwalk railing
    const tier2 = new MeshBuilder();
    tier2.addBeveledBox(0, y0 + 1.38, 0, 1.12, 0.72, 1.12, 0.05, p.gunmetal);
    tier2.addBox(0, y0 + 1.78, 0, 1.24, 0.14, 1.24, p.darkIron);
    addRoofCatwalk(tier2, 0, y0 + 1.86, 0, 1.08, 1.08, p);

    // tier3: towering Citadel armored parapet with floodlight pylons & crackling orange arc-fence crest
    const tier3 = new MeshBuilder();
    for (const sx of [-0.46, 0.46]) {
      tier3.addBeveledBox(sx, y0 + 2.25, 0, 0.28, 0.85, 0.42, 0.03, p.deepSteel);
      tier3.addBox(sx, y0 + 2.72, 0, 0.24, 0.2, 0.24, p.amberLamp);
    }
    tier3.addBox(0, y0 + 2.46, 0, 0.96, 0.14, 0.12, p.slagCore);
    tier3.addBox(0, y0 + 2.26, 0, 0.96, 0.08, 0.08, p.furnaceGlow);

    const conns = addWallConnectors(y0, 0.92, p.darkIron, p.gunmetal, p.vermilion, p.ochre, 'industrial');
    return makeNativeModel(
      'wall',
      {
        body: makePart(body),
        ...conns,
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
      },
      { w: 1, h: 1, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 18. wallgate (1x1, T1–T3): Blast Gatehouse
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (top-4)
   * ------------------------------------------------------------------------*/
  const wallgate = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 1, 1, p);

    // Flanking heavy armored gatehouse piers + ochre overhead lattice truss gantry header
    for (const sx of [-0.76, 0.76]) {
      body.addBeveledBox(sx, y0 + 0.82, 0, 0.36, 1.64, 1.04, 0.04, p.gunmetal);
      body.addBox(sx, y0 + 0.86, 0.54, 0.14, 0.56, 0.06, p.furnaceGlow);
      body.addBox(sx, y0 + 1.82, 0, 0.28, 0.42, 0.34, p.ochre);
    }
    body.addBeveledBox(0, y0 + 2.02, 0, 1.82, 0.28, 0.38, 0.03, p.ochre);
    addHazardStripes(body, 0, y0 + 0.03, 0.42, 1.24, 0.05, 0.16, 6, 'x', p.ochre, p.recess);
    addHazardStripes(body, 0, y0 + 0.03, -0.42, 1.24, 0.05, 0.16, 6, 'x', p.ochre, p.recess);

    // Twin sliding X-braced armored blast gate leaves (`gateDoorL`, `gateDoorR`)
    const gateDoorL = new MeshBuilder();
    gateDoorL.addBeveledBox(-0.3, 0.72, 0, 0.58, 1.4, 0.22, 0.03, p.darkIron);
    gateDoorL.addBox(-0.3, 0.72, 0.12, 0.48, 0.12, 0.04, p.vermilion);

    const gateDoorR = new MeshBuilder();
    gateDoorR.addBeveledBox(0.3, 0.72, 0, 0.58, 1.4, 0.22, 0.03, p.darkIron);
    gateDoorR.addBox(0.3, 0.72, 0.12, 0.48, 0.12, 0.04, p.vermilion);

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBox(0, y0 + 2.2, 0, 1.2, 0.08, 0.24, p.deepSteel);

    const tier2 = new MeshBuilder();
    tier2.addBeveledBox(0, y0 + 2.34, 0, 1.86, 0.28, 0.62, 0.03, p.gunmetal);
    tier2.addBox(0, y0 + 2.52, 0, 1.65, 0.08, 0.46, p.vermilion);

    const tier3 = new MeshBuilder();
    for (const sx of [-0.72, 0.72]) {
      tier3.addBox(sx, y0 + 2.72, 0, 0.24, 0.32, 0.24, p.amberLamp);
    }
    tier3.addBox(0, y0 + 2.68, 0, 1.28, 0.1, 0.1, p.slagCore);

    const conns = addWallConnectors(y0, 0.92, p.darkIron, p.gunmetal, p.vermilion, p.ochre, 'industrial');
    return makeNativeModel(
      'wallgate',
      {
        body: makePart(body),
        ...conns,
        gateDoorL: makePart(gateDoorL, [0, y0, 0]),
        gateDoorR: makePart(gateDoorR, [0, y0, 0]),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
      },
      { w: 1, h: 1, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 19. wallturret (1x1, T1–T3): Bastion Gun-Wall
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (top-5)
   * ------------------------------------------------------------------------*/
  const wallturret = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 1, 1, p);

    // Octagonal heavy fortified bastion gun-tower flush with adjacent Blast Walls
    body.addPrism(0, y0 + 0.72, 0, 8, 0.76, 0.88, 1.44, p.gunmetal);
    body.addPrism(0, y0 + 1.48, 0, 8, 0.86, 0.82, 0.18, p.vermilion);
    body.addBox(0, y0 + 0.72, 0.84, 0.16, 0.46, 0.08, p.furnaceGlow);
    body.addBox(0.84, y0 + 0.72, 0, 0.08, 0.46, 0.16, p.furnaceGlow);

    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 1.62, 0, 8, 0.68, 0.76, 0.12, p.darkIron);

    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 1.66, 0, 8, 0.92, 0.86, 0.22, p.darkIron);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      tier2.addBox(Math.cos(a) * 0.84, y0 + 1.78, Math.sin(a) * 0.84, 0.34, 0.24, 0.14, {
        ...p.ochre,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }

    const tier3 = new MeshBuilder();
    addHoloRingAssembly(tier3, 0.92, 8, 0.08, 0.12, p.furnaceGlow, y0 + 1.84);

    // Rotating armored twin-autocannon cupola
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.28, 0, 8, 0.58, 0.66, 0.52, p.darkIron);
    turret.addBox(0, 0.56, -0.08, 0.76, 0.12, 0.68, p.vermilion);
    turret.addBox(0, 0.32, 0.56, 0.52, 0.16, 0.14, p.amberLamp);
    turret.addCylinder(-0.34, 0.82, -0.22, 0.025, 0.035, 0.58, 5, p.deepSteel);

    // Twin recoiling heavy autocannon barrels (parent = turret)
    const barrel = new MeshBuilder();
    for (const bx of [-0.18, 0.18]) {
      barrel.addCylinder(bx, 0, 0.34, 0.065, 0.08, 0.64, 8, { ...p.deepSteel, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.66, 0.09, 0.09, 0.1, 8, { ...p.ochre, axis: 'z' });
    }

    const conns = addWallConnectors(y0, 0.92, p.darkIron, p.gunmetal, p.vermilion, p.ochre, 'industrial');
    return makeNativeModel(
      'wallturret',
      {
        body: makePart(body),
        ...conns,
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        turret: makePart(turret, [0, y0 + 1.58, 0]),
        barrel: makePart(barrel, [0, 0.28, 0.36], 'turret'),
      },
      { w: 1, h: 1, faction: 'ironbloom' }
    );
  })();

  return { radar, tech, relay_pylon, wonder, wall, wallgate, wallturret };
}
