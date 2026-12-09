/**
 * Chitin Covenant — Economy & Resource Structures (7 native full-footprint buildings).
 *
 * Authoritative Google Nano Banana 3 Art References:
 *   - `docs/art-references/buildings/chitin/02_yard_t1_t4.png`       (`yard` T1-T4)
 *   - `docs/art-references/buildings/chitin/03_refinery_t1_t3.png`   (`refinery` T1-T3)
 *   - `docs/art-references/buildings/chitin/04_extractor_t1_t3.png`  (`extractor` T1-T3)
 *   - `docs/art-references/buildings/chitin/06_economy_storage.png`  (`power`, `silo` T1-T2, `alloysilo` T1-T2, `geotap`)
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import { addHoloRingAssembly, addPipeRun, type BuildingBuilderContext } from '../primitives.js';
import {
  CHITIN_ACID_CRYSTALS,
  CHITIN_ORCHID_CRYSTALS,
  addCarapaceButtressLeg,
  addChitinPad,
  addCrystalCalyxCrown,
  addCurvedClaw,
  addDigestiveMaw,
  addOrchidBioSac,
  addPeristalticDock,
  addSegmentedCarapaceShell,
  addSporeVentStack,
  addVertebraRibArch,
  buildChitinUpgradeRig,
  type ChitinPalette,
} from './palette.js';

export function buildChitinEconomyBuildings(
  ctx: BuildingBuilderContext,
  pal: ChitinPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // ---------------------------------------------------------------------------
  // 1. yard (4x4, T1-T4): Spore Pod -> Brood Warren -> Hive Heart -> Apex Over-Hive
  // Ref: docs/art-references/buildings/chitin/02_yard_t1_t4.png
  // ---------------------------------------------------------------------------
  const yard = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 4, 4, pal, true, 201);

    // Core dark-violet carapace mound with luminous orchid spore pores
    body.addPrism(0, y0 + 0.56, 0, 8, 1.95, 2.55, 1.12, pal.carapace);
    body.addPrism(0, y0 + 1.18, 0, 8, 1.56, 1.98, 0.34, pal.chitinPlate);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Articulated root-legs gripping the mycelial mat
      addCarapaceButtressLeg(body, ca * 1.48, y0, sa * 1.48, a, 1.95, 1.25, 0.34, pal, pal.faction1);
      // Bioluminescent orchid pore nodes set into base shell
      body.addPrism(ca * 1.92, y0 + 0.72, sa * 1.92, 6, 0.16, 0.24, 0.22, {
        ...pal.orchidGlow,
        rot: [0.42, -a + Math.PI * 0.5, 0],
      });
    }
    // Front acid-chartreuse brood crystal cluster & metabolic root conduits
    body.addCrystalCluster(0, y0, 2.72, 4, 0.42, 0.85, { ...CHITIN_ACID_CRYSTALS, seed: 205, emissive: 1.45 });

    // T1 Only: Spore Pod low overlapping domed cap + small bone spikes
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addPrism(0, y0 + 1.56, 0, 7, 0.78, 1.48, 0.52, pal.chitinPlate);
    onlyTier1.addPrism(0, y0 + 1.88, 0, 7, 0.36, 0.72, 0.26, pal.membraneGlow);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      onlyTier1.addCone(Math.cos(a) * 1.18, y0 + 1.62, Math.sin(a) * 1.18, 0.12, 0.46, 5, {
        ...pal.bioBoneLight,
        rot: [-0.24, -a + Math.PI * 0.5, 0],
      });
    }

    // T2+: Brood Warren — Calcified bio-bone ribcage arching over pulsing orchid gestation sac
    const tier2 = new MeshBuilder();
    addOrchidBioSac(tier2, 0, y0 + 1.85, 0, 1.12, 1.05, 1.38, pal, pal.membraneGlow, pal.bioBoneDark);
    for (const rz of [-1.25, -0.62, 0, 0.62, 1.25]) {
      addVertebraRibArch(tier2, 0, y0 + 0.62, rz, 3.15, 2.15, 0.22, pal, pal.orchidGlow);
    }
    // Twin front armored carapace mandibles curving over the sac
    for (const sx of [-1, 1]) {
      addCurvedClaw(
        tier2,
        sx * 0.92,
        y0 + 0.8,
        1.32,
        Math.PI * 0.5 - sx * 0.35,
        1.55,
        -0.45,
        0.28,
        pal.carapace,
        pal.bioBoneLight,
        pal.faction1
      );
    }

    // T3+: Hive Heart — Pointed vertical bone-rib cathedral cage & elevated stacked orchid heart
    const tier3 = new MeshBuilder();
    addOrchidBioSac(tier3, 0, y0 + 3.15, 0, 0.88, 0.98, 0.88, pal, pal.membranePulse, pal.bioBone);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      addCurvedClaw(
        tier3,
        ca * 1.95,
        y0 + 1.05,
        sa * 1.95,
        a,
        3.35,
        -0.82,
        0.34,
        pal.bioBone,
        pal.bioBoneLight,
        pal.orchidGlow
      );
      // Outer jagged carapace buttress spurs
      tier3.addCone(ca * 2.48, y0 + 1.65, sa * 2.48, 0.22, 0.96, 5, {
        ...pal.bioBoneLight,
        rot: [-0.28, -a + Math.PI * 0.5, 0],
      });
    }
    tier3.addPrism(0, y0 + 2.42, 0, 6, 1.24, 1.56, 0.42, pal.chitinPlate);

    // T4: Apex Over-Hive — Colossal armored spire bristling with bone horns & orchid-acid crystal crown
    const tier4 = new MeshBuilder();
    tier4.addPrism(0, y0 + 4.35, 0, 6, 0.72, 1.22, 1.65, pal.carapace);
    tier4.addPrism(0, y0 + 5.15, 0, 6, 0.54, 0.82, 0.65, pal.chitinPlate);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      tier4.addCone(ca * 1.38, y0 + 4.18, sa * 1.38, 0.2, 1.15, 5, {
        ...pal.bioBoneLight,
        rot: [-0.46, -a + Math.PI * 0.5, 0],
      });
      tier4.addBox(ca * 0.92, y0 + 4.65, sa * 0.92, 0.22, 0.52, 0.22, pal.faction1);
    }
    addCrystalCalyxCrown(tier4, 0, y0 + 5.38, 0, 0.66, 1.85, pal, pal.membraneGlow, pal.acidCore);

    // Articulated parts: crane tendril, sensory radar, synapse holo-ring, pulsing spore beacon, upgrade cocoon
    const crane = new MeshBuilder();
    crane.addBox(0, 0.14, 0.68, 0.24, 0.24, 1.48, { ...pal.bioBone, rot: [0.18, 0, 0] });
    crane.addCone(-0.22, -0.05, 1.48, 0.1, 0.56, 5, { ...pal.acidGlow, rot: [1.35, -0.25, 0] });
    crane.addCone(0.22, -0.05, 1.48, 0.1, 0.56, 5, { ...pal.acidGlow, rot: [1.35, 0.25, 0] });

    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.36, 0, 0.14, 0.22, 0.72, 6, pal.bioBone);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      radar.addBox(Math.cos(a) * 0.44, 0.78, Math.sin(a) * 0.44, 0.12, 0.64, 0.18, {
        ...pal.orchidGlow,
        rot: [-0.45, -a + Math.PI * 0.5, 0],
      });
    }

    const holo = new MeshBuilder();
    addHoloRingAssembly(holo, 1.42, 8, 0.11, 0.12, pal.orchidGlow, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      holo.addCone(Math.cos(a) * 1.42, 0.18, Math.sin(a) * 1.42, 0.1, 0.28, 5, pal.acidGlow);
    }

    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.24, 0, 6, 0.12, 0.24, 0.48, pal.acidPulse);

    const upgradeRig = buildChitinUpgradeRig(4, 4, y0, 4.4, pal);

    return makeNativeModel(
      'yard',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        tier4: makePart(tier4),
        crane: makePart(crane, [1.55, y0 + 1.92, 0.82]),
        radar: makePart(radar, [-1.1, y0 + 1.55, -0.95]),
        holo: makePart(holo, [0, y0 + 2.95, 0]),
        beacon: makePart(beacon, [-1.45, y0 + 1.42, 1.25]),
        upgradeRig: makePart(upgradeRig),
      },
      { w: 4, h: 4, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 2. power (3x2): Vitrix Bio-Sac
  // Ref: docs/art-references/buildings/chitin/06_economy_storage.png (top-left)
  // ---------------------------------------------------------------------------
  const power = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 3, 2, pal, true, 221);

    // Main pulsing central orchid bio-sac & twin flanking gestation lobes
    addOrchidBioSac(body, -0.25, y0 + 1.05, 0, 1.08, 0.96, 1.02, pal, pal.membraneGlow, pal.bioBone);
    addOrchidBioSac(body, 1.38, y0 + 0.82, -0.1, 0.72, 0.68, 0.74, pal, pal.membrane, pal.carapace);
    addOrchidBioSac(body, -1.55, y0 + 0.68, 0.28, 0.66, 0.56, 0.64, pal, pal.orchidGlow, pal.bioBoneDark);

    // Spine-crested calcified bio-bone ribcage arching over primary sac
    for (const rx of [-1.05, -0.52, 0.02, 0.56]) {
      addVertebraRibArch(body, rx, y0 + 0.08, 0, 2.38, 1.98, 0.18, pal, pal.faction1);
    }
    // Ribbed violet feeder root-conduits plunging into earth
    for (const sx of [-1, 1]) {
      addPipeRun(
        body,
        [
          [sx * 0.95, y0 + 0.82, 0.82],
          [sx * 1.45, y0 + 0.45, 1.38],
          [sx * 1.85, y0 + 0.06, 1.56],
        ],
        0.13,
        pal.chitinPlate,
        pal.bioBone
      );
      addPipeRun(
        body,
        [
          [sx * 0.85, y0 + 0.82, -0.82],
          [sx * 1.35, y0 + 0.42, -1.35],
          [sx * 1.75, y0 + 0.06, -1.52],
        ],
        0.12,
        pal.chitinPlate,
        pal.bioBone
      );
    }

    const ventY1 = addSporeVentStack(body, -2.05, y0, -1.02, 1.38, 0.24, pal);
    const ventY2 = addSporeVentStack(body, 2.02, y0, -0.92, 1.24, 0.22, pal);

    // Rotating bio-cilia energy whorls (`turbine`, `turbine2`) + breathing gill flap (`heatVent`)
    const turbine = new MeshBuilder();
    addHoloRingAssembly(turbine, 0.74, 6, 0.09, 0.1, pal.acidGlow, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      turbine.addCone(Math.cos(a) * 0.74, 0.14, Math.sin(a) * 0.74, 0.09, 0.34, 5, {
        ...(i % 2 === 0 ? pal.orchidGlow : pal.acidCore),
        rot: [0.35, -a, 0],
      });
    }

    const turbine2 = new MeshBuilder();
    addHoloRingAssembly(turbine2, 0.52, 6, 0.08, 0.08, pal.orchidGlow, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      turbine2.addCone(Math.cos(a) * 0.52, 0.12, Math.sin(a) * 0.52, 0.08, 0.26, 4, pal.acidGlow);
    }

    const heatVent = new MeshBuilder();
    heatVent.addBeveledBox(0, 0.08, 0.22, 0.74, 0.14, 0.52, 0.04, pal.chitinPlate);
    heatVent.addBox(0, 0.04, 0.22, 0.58, 0.06, 0.36, pal.acidPulse);

    return makeNativeModel(
      'power',
      {
        body: makePart(body),
        turbine: makePart(turbine, [-0.25, y0 + 2.15, 0]),
        turbine2: makePart(turbine2, [1.38, y0 + 1.62, -0.1]),
        heatVent: makePart(heatVent, [0.1, y0 + 1.96, -0.68]),
      },
      {
        w: 3,
        h: 2,
        faction: 'chitin',
        smokeAnchors: [
          [-2.05, ventY1, -1.02],
          [2.02, ventY2, -0.92],
        ],
      }
    );
  })();

  // ---------------------------------------------------------------------------
  // 3. refinery (4x3, T1-T3): Vitrix Assimilator -> Thermal Bio-Cracker -> Catalytic Hive-Heart
  // Ref: docs/art-references/buildings/chitin/03_refinery_t1_t3.png
  // ---------------------------------------------------------------------------
  const refinery = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 4, 3, pal, true, 241);

    // Front segmented violet carapace hood & gaping bone-toothed crystal-chewing maw
    addSegmentedCarapaceShell(body, -0.82, y0 + 0.15, 0.45, 2.65, 2.35, 1.55, 5, pal, pal.faction1);
    addDigestiveMaw(body, -0.82, y0 + 0.06, 1.72, 1.05, pal, pal.acidPool, 8);
    // Flanking leg-struts gripping the ground around the maw
    for (const sx of [-1, 1]) {
      addCarapaceButtressLeg(
        body,
        -0.82 + sx * 1.05,
        y0,
        0.65,
        sx > 0 ? 0.3 : Math.PI - 0.3,
        1.15,
        1.05,
        0.26,
        pal,
        pal.faction2
      );
    }

    // Rear arched calcified bio-bone ribcage over pulsing orchid metabolic stomach
    addOrchidBioSac(body, -0.45, y0 + 1.25, -1.05, 1.22, 0.96, 1.08, pal, pal.membraneGlow, pal.bioBone);
    for (const rz of [-1.72, -1.12, -0.52]) {
      addVertebraRibArch(body, -0.45, y0 + 0.12, rz, 2.92, 2.15, 0.2, pal, pal.orchidGlow);
    }

    // Right-side webbed bone peristaltic root-dock for Myriapod Grazers
    addPeristalticDock(body, 2.28, y0, 0.58, 1.78, 2.35, '+z', pal);
    body.addCrystalCluster(2.38, y0, -1.55, 4, 0.42, 0.92, { ...CHITIN_ACID_CRYSTALS, seed: 247, emissive: 1.4 });

    // T1 rear-left bio-spore chimney stack
    const ventY1 = addSporeVentStack(body, -2.52, y0, -1.48, 2.18, 0.28, pal);

    // Growing raw Vitrix crystal pile inside digestive maw (`hopperCargo`)
    const hopperCargo = new MeshBuilder();
    hopperCargo.addCrystalCluster(0, 0, 0, 7, 0.72, 1.08, { ...CHITIN_ACID_CRYSTALS, seed: 249, emissive: 1.55 });

    // Spinning serrated enzymatic grinder mandibles (`crusher`)
    const crusher = new MeshBuilder();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      crusher.addCone(Math.cos(a) * 0.58, 0.08, Math.sin(a) * 0.58, 0.14, 0.48, 5, {
        ...(i % 2 === 0 ? pal.bioBoneLight : pal.acidGlow),
        rot: [0.52, -a + Math.PI * 0.5, 0],
      });
    }

    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.22, 0, 6, 0.12, 0.26, 0.46, pal.acidPulse);

    // T2+: Thermal Bio-Cracker — Twin tall curving carapace spore chimneys + radial peristaltic root-docks
    const tier2 = new MeshBuilder();
    const ventY2 = addSporeVentStack(tier2, 0.95, y0 + 0.2, -1.78, 2.85, 0.34, pal);
    addSporeVentStack(tier2, -2.18, y0 + 0.2, -1.78, 2.75, 0.32, pal);
    // Additional radial webbed peristaltic docks on left (-X) and right (+X) edges
    addPeristalticDock(tier2, -2.72, y0, 0.35, 1.38, 1.75, '-x', pal);
    addPeristalticDock(tier2, 2.65, y0, -0.78, 1.32, 1.65, '+x', pal);
    // Jagged shoulder carapace plates
    for (const sx of [-1, 1]) {
      addCurvedClaw(
        tier2,
        sx * 1.95,
        y0 + 0.4,
        -1.68,
        sx > 0 ? -0.4 : Math.PI + 0.4,
        1.85,
        0.35,
        0.28,
        pal.bioBone,
        pal.bioBoneLight
      );
    }

    // T3: Catalytic Hive-Heart — Giant bone-claw crown cradling blazing orchid catalytic heart + acid crystal spire
    const tier3 = new MeshBuilder();
    addOrchidBioSac(tier3, -0.25, y0 + 3.05, -0.82, 1.05, 1.08, 1.05, pal, pal.membranePulse, pal.bioBoneLight);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCurvedClaw(
        tier3,
        -0.25 + Math.cos(a) * 1.32,
        y0 + 1.95,
        -0.82 + Math.sin(a) * 1.32,
        a,
        2.35,
        -0.38,
        0.26,
        pal.bioBone,
        pal.bioBoneLight,
        pal.orchidGlow
      );
    }
    addCrystalCalyxCrown(tier3, -0.25, y0 + 4.02, -0.82, 0.64, 1.72, pal, pal.acidCore, pal.acidGlow);
    // Secondary glowing green metabolic intake pore on right flank
    tier3.addCylinder(1.22, y0 + 1.08, 0.35, 0.42, 0.48, 0.16, 8, { ...pal.acidGlow, rot: [0, 0, Math.PI * 0.5] });

    const upgradeRig = buildChitinUpgradeRig(4, 3, y0, 3.8, pal);

    return makeNativeModel(
      'refinery',
      {
        body: makePart(body),
        hopperCargo: makePart(hopperCargo, [-0.82, y0 + 0.35, 1.72]),
        crusher: makePart(crusher, [-0.45, y0 + 0.92, -0.25]),
        beacon: makePart(beacon, [-0.82, y0 + 1.95, 0.55]),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        upgradeRig: makePart(upgradeRig),
      },
      {
        w: 4,
        h: 3,
        faction: 'chitin',
        smokeAnchors: [
          [-2.52, ventY1, -1.48],
          [0.95, ventY2, -1.78],
        ],
      }
    );
  })();

  // ---------------------------------------------------------------------------
  // 4. silo (2x3, T1-T2): Nutrient Cyst-Cluster
  // Ref: docs/art-references/buildings/chitin/06_economy_storage.png (top-center & top-right)
  // ---------------------------------------------------------------------------
  const silo = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 2, 3, pal, false);

    // Armored dark-violet calyx basket with 6 curving calcified bone claws cradling the cysts
    body.addPrism(0, y0 + 0.32, 0, 7, 1.38, 1.66, 0.64, { ...pal.carapace, aspectZ: 1.36 });
    body.addPrism(0, y0 + 0.64, 0, 7, 1.24, 1.42, 0.18, { ...pal.chitinPlate, aspectZ: 1.36 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCurvedClaw(
        body,
        Math.cos(a) * 1.42,
        y0 + 0.18,
        Math.sin(a) * 1.98,
        a,
        1.78,
        -0.32,
        0.24,
        pal.bioBone,
        pal.bioBoneLight,
        pal.faction1
      );
    }

    // Dynamic `cargo` cluster of glowing faceted acid-green nutrient cysts scaling vertically with credits fill
    const cargo = new MeshBuilder();
    const cystOffsets: Array<[number, number, number, number]> = [
      [0, 0, 0.68, 1.55],
      [0, -1.05, 0.52, 1.28],
      [0, 1.05, 0.52, 1.28],
      [-0.78, -0.42, 0.44, 1.15],
      [0.78, -0.42, 0.44, 1.15],
      [-0.74, 0.55, 0.42, 1.12],
      [0.74, 0.55, 0.42, 1.12],
    ];
    for (const [cx, cz, r, h] of cystOffsets) {
      cargo.addPrism(cx, h * 0.48, cz, 7, r * 0.72, r * 0.96, h * 0.72, pal.acidGlow);
      cargo.addPrism(cx, h * 0.9, cz, 7, r * 0.24, r * 0.72, h * 0.24, pal.acidCore);
    }

    // Dorsal pulsing spore pressure valve (`pressureValve` reacts at >=85% storage!)
    const pressureValve = new MeshBuilder();
    pressureValve.addPrism(0, 0.16, 0, 6, 0.34, 0.44, 0.32, pal.chitinPlate);
    pressureValve.addCone(0, 0.42, 0, 0.26, 0.34, 6, pal.acidPulse);

    // T2: Towering second-story cyst cluster locked in dark-violet carapace collar & upper bone fangs
    const tier2 = new MeshBuilder();
    tier2.addPrism(0, y0 + 1.88, 0, 7, 1.26, 1.02, 0.56, { ...pal.carapace, aspectZ: 1.32 });
    tier2.addPrism(0, y0 + 2.22, 0, 7, 1.34, 1.24, 0.26, { ...pal.chitinPlate, aspectZ: 1.32 });
    for (const [cx, cz, r, h] of [
      [0, 0, 0.62, 1.32],
      [0, -0.92, 0.46, 1.08],
      [0, 0.92, 0.46, 1.08],
      [-0.68, 0, 0.42, 1.04],
      [0.68, 0, 0.42, 1.04],
    ] as const) {
      tier2.addPrism(cx, y0 + 2.38 + h * 0.48, cz, 7, r * 0.68, r * 0.92, h * 0.74, pal.acidGlow);
      tier2.addPrism(cx, y0 + 2.38 + h * 0.92, cz, 7, r * 0.2, r * 0.68, h * 0.24, pal.acidCore);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      addCurvedClaw(
        tier2,
        Math.cos(a) * 1.28,
        y0 + 2.1,
        Math.sin(a) * 1.72,
        a,
        1.65,
        -0.28,
        0.22,
        pal.bioBone,
        pal.bioBoneLight
      );
    }

    const upgradeRig = buildChitinUpgradeRig(2, 3, y0, 3.6, pal);

    return makeNativeModel(
      'silo',
      {
        body: makePart(body),
        cargo: makePart(cargo, [0, y0 + 0.25, 0]),
        pressureValve: makePart(pressureValve, [0, y0 + 1.88, 0]),
        tier2: makePart(tier2),
        upgradeRig: makePart(upgradeRig),
      },
      { w: 2, h: 3, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 5. extractor (3x2, T1-T3): Slag-Siphon Maw -> Enzymatic Arc-Cyst -> Calcified Bio-Kiln
  // Ref: docs/art-references/buildings/chitin/04_extractor_t1_t3.png
  // ---------------------------------------------------------------------------
  const extractor = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 3, 2, pal, true, 261);

    // Wide low segmented violet carapace shell with huge toothed acid-filled slag maw facing +Z
    addSegmentedCarapaceShell(body, 0, y0 + 0.14, -0.32, 3.45, 2.25, 1.38, 5, pal, pal.faction1);
    addDigestiveMaw(body, 0, y0 + 0.06, 0.62, 1.06, pal, pal.acidPool, 8);
    // 4 splayed armored root-legs gripping the earth
    for (const sx of [-1, 1]) {
      addCarapaceButtressLeg(
        body,
        sx * 1.48,
        y0,
        -0.45,
        sx > 0 ? -0.2 : Math.PI + 0.2,
        1.05,
        0.96,
        0.24,
        pal,
        pal.faction2
      );
      addCarapaceButtressLeg(
        body,
        sx * 1.42,
        y0,
        0.62,
        sx > 0 ? 0.45 : Math.PI - 0.45,
        0.98,
        0.88,
        0.24,
        pal,
        pal.faction1
      );
    }

    // Raw scrap & bubbling digestive acid rising inside the maw (`hopperCargo`)
    const hopperCargo = new MeshBuilder();
    hopperCargo.addCylinder(0, 0.16, 0, 0.76, 0.82, 0.28, 8, pal.acidGlow);
    hopperCargo.addBox(-0.22, 0.34, 0.08, 0.36, 0.26, 0.28, { ...pal.alloyCalc, rot: [0.3, 0.4, 0.2] });
    hopperCargo.addBox(0.24, 0.4, -0.06, 0.28, 0.34, 0.24, { ...pal.bioBoneDark, rot: [-0.25, 0.8, 0.35] });

    // Spinning enzymatic tooth-vortex (`kilnDrum`)
    const kilnDrum = new MeshBuilder();
    addHoloRingAssembly(kilnDrum, 0.68, 6, 0.1, 0.16, pal.acidGlow, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      kilnDrum.addCone(Math.cos(a) * 0.62, 0.12, Math.sin(a) * 0.62, 0.11, 0.34, 5, {
        ...pal.bioBoneLight,
        rot: [0.45, -a + Math.PI * 0.5, 0],
      });
    }

    const heatVent = new MeshBuilder();
    heatVent.addBeveledBox(0, 0.08, 0.18, 0.92, 0.14, 0.48, 0.04, pal.chitinPlate);
    heatVent.addBox(0, 0.03, 0.18, 0.72, 0.06, 0.32, pal.acidPulse);

    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.22, 0, 6, 0.1, 0.22, 0.44, pal.orchidPulse);

    // T2+: Enzymatic Arc-Cyst — Twin pulsing orchid enzymatic cysts bridged by bone spine dripping acid into basins
    const tier2 = new MeshBuilder();
    for (const sx of [-1, 1]) {
      addOrchidBioSac(tier2, sx * 1.15, y0 + 1.56, -0.42, 0.72, 0.74, 0.72, pal, pal.membraneGlow, pal.bioBone);
      // Acid enzyme drip tendrils reaching down from sac to boiling basins
      tier2.addCylinder(sx * 1.12, y0 + 0.76, 0.24, 0.08, 0.12, 0.88, 6, pal.acidGlow);
      tier2.addCylinder(sx * 1.12, y0 + 0.36, 0.48, 0.52, 0.58, 0.18, 7, pal.acidPool);
    }
    addVertebraRibArch(tier2, 0, y0 + 0.55, -0.45, 3.45, 1.98, 0.2, pal, pal.acidGlow);
    const ventY1 = addSporeVentStack(tier2, -1.85, y0 + 0.15, -1.08, 2.05, 0.24, pal);
    const ventY2 = addSporeVentStack(tier2, 1.85, y0 + 0.15, -1.08, 2.05, 0.24, pal);

    // T3: Calcified Bio-Kiln — Towering armored kiln-spire with crystal crown & front alloy-ingot acid sluice
    const tier3 = new MeshBuilder();
    tier3.addPrism(0, y0 + 2.15, -0.52, 6, 0.62, 1.18, 2.15, pal.carapace);
    tier3.addPrism(0, y0 + 2.85, -0.52, 6, 0.46, 0.74, 0.82, pal.chitinPlate);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      tier3.addCone(Math.cos(a) * 1.05, y0 + 2.25, -0.52 + Math.sin(a) * 1.05, 0.16, 0.82, 5, {
        ...pal.bioBoneLight,
        rot: [-0.38, -a + Math.PI * 0.5, 0],
      });
    }
    addCrystalCalyxCrown(tier3, 0, y0 + 3.22, -0.52, 0.52, 1.38, pal, pal.membraneGlow, pal.acidCore);
    // Front bone-ribbed glowing acid sluice extruding gleaming alloy ingots
    tier3.addBox(0, y0 + 0.56, 1.18, 0.92, 0.14, 1.25, { ...pal.acidGlow, rot: [0.34, 0, 0] });
    for (const sx of [-0.48, 0.48]) {
      tier3.addBox(sx, y0 + 0.64, 1.18, 0.14, 0.28, 1.3, { ...pal.bioBone, rot: [0.34, 0, 0] });
    }
    tier3.addBeveledBox(0, y0 + 0.72, 0.95, 0.52, 0.14, 0.36, 0.03, { ...pal.alloyCalc, rot: [0.34, 0, 0] });
    tier3.addBeveledBox(0, y0 + 0.46, 1.48, 0.52, 0.14, 0.36, 0.03, pal.alloyCalc);

    const upgradeRig = buildChitinUpgradeRig(3, 2, y0, 3.6, pal);

    return makeNativeModel(
      'extractor',
      {
        body: makePart(body),
        hopperCargo: makePart(hopperCargo, [0, y0 + 0.32, 0.62]),
        kilnDrum: makePart(kilnDrum, [0, y0 + 0.82, -0.1]),
        heatVent: makePart(heatVent, [0, y0 + 1.56, -0.78]),
        beacon: makePart(beacon, [-1.45, y0 + 1.35, -0.45]),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        upgradeRig: makePart(upgradeRig),
      },
      {
        w: 3,
        h: 2,
        faction: 'chitin',
        smokeAnchors: [
          [-1.85, ventY1, -1.08],
          [1.85, ventY2, -1.08],
        ],
      }
    );
  })();

  // ---------------------------------------------------------------------------
  // 6. alloysilo (3x2, T1-T2): Calcification Cistern
  // Ref: docs/art-references/buildings/chitin/06_economy_storage.png (bottom-left)
  // ---------------------------------------------------------------------------
  const alloysilo = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 3, 2, pal, false);

    // Armored segmented carapace basin framing the open calcification vat
    body.addPrism(0, y0 + 0.52, 0, 8, 1.72, 2.02, 1.04, { ...pal.carapace, aspectX: 1.24, aspectZ: 0.82 });
    body.addPrism(0, y0 + 0.98, 0, 8, 1.56, 1.74, 0.16, { ...pal.chitinPlate, aspectX: 1.22, aspectZ: 0.8 });
    body.addCylinder(0, y0 + 1.02, 0, 1.32, 1.32, 0.08, 8, { ...pal.mawRecess, aspectX: 1.28, aspectZ: 0.78 });
    // Calcified bone fangs lining the basin lip
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      body.addCone(Math.cos(a) * 1.98, y0 + 1.18, Math.sin(a) * 1.32, 0.13, 0.42, 5, {
        ...pal.bioBoneLight,
        rot: [0.35, -a + Math.PI * 0.5, 0],
      });
    }
    // Glowing orchid front access portal
    body.addBeveledBox(0, y0 + 0.45, 1.54, 0.78, 0.74, 0.36, 0.06, pal.bioBone);
    body.addBox(0, y0 + 0.42, 1.72, 0.48, 0.52, 0.08, pal.orchidGlow);

    // Dynamic `ingotCargo` rising inside the cistern as alloy fills
    const ingotCargo = new MeshBuilder();
    ingotCargo.addPrism(0, 0.34, 0, 8, 1.22, 1.28, 0.68, { ...pal.alloyCalc, aspectX: 1.25, aspectZ: 0.75 });
    for (const [ix, iz] of [
      [-0.72, -0.32],
      [0.72, -0.32],
      [-0.72, 0.32],
      [0.72, 0.32],
      [0, 0],
    ]) {
      ingotCargo.addBeveledBox(ix, 0.78, iz, 0.62, 0.24, 0.42, 0.04, pal.alloyCalc);
      ingotCargo.addBox(ix, 0.92, iz, 0.42, 0.08, 0.24, pal.faction2);
    }

    // T2: Tall arched bone-ribbed vault with stacked cantilevered calcified alloy racks
    const tier2 = new MeshBuilder();
    for (const rx of [-1.42, -0.48, 0.48, 1.42]) {
      addVertebraRibArch(tier2, rx, y0 + 0.55, 0, 2.75, 2.15, 0.19, pal, pal.orchidGlow);
    }
    tier2.addPrism(0, y0 + 1.72, 0, 6, 1.55, 1.65, 1.35, { ...pal.chitinPlate, aspectX: 1.32, aspectZ: 0.78 });
    // Protruding stacked alloy ingot shelves along front and back
    for (const sz of [-1, 1]) {
      for (const sx of [-1.1, 0, 1.1]) {
        for (const sy of [1.45, 2.02]) {
          tier2.addBeveledBox(sx, y0 + sy, sz * 1.38, 0.72, 0.16, 0.52, 0.03, pal.alloyCalc);
        }
      }
    }

    // T2 active bone-tendril alloy stacker crane (`stackerCrane`)
    const stackerCrane = new MeshBuilder();
    stackerCrane.addBox(0, 0.12, 0, 0.42, 0.24, 1.85, pal.bioBoneLight);
    stackerCrane.addBox(0, -0.22, 0, 0.24, 0.46, 0.28, pal.faction1);
    stackerCrane.addCone(0, -0.52, 0, 0.16, 0.32, 5, pal.acidPulse);

    const upgradeRig = buildChitinUpgradeRig(3, 2, y0, 3.2, pal);

    return makeNativeModel(
      'alloysilo',
      {
        body: makePart(body),
        ingotCargo: makePart(ingotCargo, [0, y0 + 0.3, 0]),
        tier2: makePart(tier2),
        stackerCrane: makePart(stackerCrane, [0, y0 + 2.76, 0]),
        upgradeRig: makePart(upgradeRig),
      },
      { w: 3, h: 2, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 7. geotap (3x3): Geothermal Root-Tap
  // Ref: docs/art-references/buildings/chitin/06_economy_storage.png (bottom-center)
  // ---------------------------------------------------------------------------
  const geotap = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 3, 3, pal, true, 281);

    // Glowing geothermal vent fissure basin at center
    addDigestiveMaw(body, 0, y0 + 0.02, 0, 1.35, pal, pal.acidCore, 8);
    body.addCylinder(0, y0 + 0.14, 0, 0.96, 0.96, 0.08, 8, pal.orchidGlow);

    // Massive arachnid-bone arched spine straddling the fissure on 4 splayed armored root-legs
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      addCarapaceButtressLeg(body, Math.cos(a) * 1.15, y0, Math.sin(a) * 1.15, a, 1.55, 1.72, 0.32, pal, pal.faction1);
    }
    addVertebraRibArch(body, 0, y0 + 0.25, 0, 3.35, 2.45, 0.24, pal, pal.orchidGlow);
    addVertebraRibArch(body, 0, y0 + 0.25, -0.75, 2.85, 2.08, 0.2, pal);

    // Twin steaming bio-condenser domes flanking the rear spine
    addOrchidBioSac(body, -1.65, y0 + 0.72, -1.18, 0.76, 0.68, 0.76, pal, pal.membrane, pal.carapace);
    addOrchidBioSac(body, 1.65, y0 + 0.72, -1.18, 0.76, 0.68, 0.76, pal, pal.membrane, pal.carapace);
    const ventY1 = addSporeVentStack(body, -1.92, y0 + 0.22, -1.48, 1.88, 0.24, pal);
    const ventY2 = addSporeVentStack(body, 1.92, y0 + 0.22, -1.48, 1.88, 0.24, pal);
    body.addCrystalCluster(0, y0, -2.15, 3, 0.34, 0.78, { ...CHITIN_ORCHID_CRYSTALS, seed: 285, emissive: 1.4 });

    // Corkscrew calcified bio-bone taproot drill plunging into the glowing geothermal vent (`boreHead`)
    const boreHead = new MeshBuilder();
    boreHead.addCone(0, -0.42, 0, 0.42, 1.48, 7, { ...pal.bioBoneLight, rot: [Math.PI, 0, 0] });
    for (let r = 0; r < 3; r++) {
      const ry = -0.78 + r * 0.36;
      const rad = 0.2 + r * 0.1;
      boreHead.addPrism(0, ry, 0, 6, rad * 1.25, rad * 0.85, 0.14, { ...pal.acidGlow, rot: [0.18, r * 0.9, 0] });
    }

    // Rocking peristaltic spine pump (`pumpArm`)
    const pumpArm = new MeshBuilder();
    pumpArm.addBeveledBox(0, 0.18, 0.42, 0.48, 0.36, 1.56, 0.06, pal.bioBone);
    pumpArm.addPrism(0, 0.32, -0.25, 6, 0.34, 0.42, 0.42, pal.membraneGlow);
    pumpArm.addBox(0, 0.14, 1.05, 0.36, 0.28, 0.36, pal.faction1);

    // Pulsing thermal pressure blossom (`ventValve`)
    const ventValve = new MeshBuilder();
    ventValve.addPrism(0, 0.16, 0, 6, 0.32, 0.42, 0.32, pal.chitinPlate);
    ventValve.addCone(0, 0.42, 0, 0.26, 0.36, 6, pal.acidPulse);

    return makeNativeModel(
      'geotap',
      {
        body: makePart(body),
        boreHead: makePart(boreHead, [0, y0 + 1.38, 0]),
        pumpArm: makePart(pumpArm, [0, y0 + 2.25, -0.35]),
        ventValve: makePart(ventValve, [1.65, y0 + 1.42, -1.18]),
      },
      {
        w: 3,
        h: 3,
        faction: 'chitin',
        smokeAnchors: [
          [-1.92, ventY1, -1.48],
          [1.92, ventY2, -1.48],
        ],
      }
    );
  })();

  return { yard, power, refinery, silo, extractor, alloysilo, geotap };
}
