/**
 * Chitin Covenant — Production Bays & Orbital Spore-Thruster Cradle (5 native full-footprint buildings).
 *
 * Authoritative Google Nano Banana 3 Art References:
 *   - `docs/art-references/buildings/chitin/05_factory_and_bays.png`    (`factory`, `droidbay`, `helipad`, `repairbay`)
 *   - `docs/art-references/buildings/chitin/07_orbital_tech_wonder.png` (`launchpad`)
 */

import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { CpuMesh, ModelDef } from '../../models.js';
import { addHoloRingAssembly, addPipeRun, type BuildingBuilderContext } from '../primitives.js';
import {
  CHITIN_ACID_CRYSTALS,
  addCarapaceButtressLeg,
  addChitinPad,
  addOrchidBioSac,
  addSegmentedCarapaceShell,
  addSymbiontDroneMesh,
  addVertebraRibArch,
  type ChitinPalette,
} from './palette.js';

export function buildChitinProductionBuildings(
  ctx: BuildingBuilderContext,
  pal: ChitinPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  // ---------------------------------------------------------------------------
  // 1. factory (5x3): Ribcage Bio-Forge
  // Ref: docs/art-references/buildings/chitin/05_factory_and_bays.png (top-left)
  // ---------------------------------------------------------------------------
  const factory = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 5, 3, pal, true, 301);

    // Living dark-violet gestation runway + bioluminescent acid-chartreuse birth track along +Z
    body.addBeveledBox(0, y0 + 0.08, 0.15, 4.4, 0.16, 4.95, 0.06, pal.carapaceDeep);
    body.addBox(0, y0 + 0.17, 0.45, 1.38, 0.04, 4.25, pal.acidPool);
    for (const tz of [-1.2, -0.3, 0.6, 1.5, 2.25]) {
      body.addBox(0, y0 + 0.19, tz, 1.15, 0.03, 0.12, pal.acidGlow);
    }

    // 5 monumental spine-crested white bio-bone ribcage arches spanning the gestation tunnel
    for (const rz of [-2.05, -1.12, -0.18, 0.76, 1.7]) {
      addVertebraRibArch(body, 0, y0 + 0.12, rz, 6.2, 3.18, 0.3, pal, pal.orchidGlow);
    }
    // Dorsal segmented spinal ridge connecting all rib arches along Z
    body.addBeveledBox(0, y0 + 3.44, -0.18, 0.68, 0.36, 4.35, 0.08, pal.bioBoneLight);
    for (const rz of [-1.85, -0.95, 0, 0.95, 1.75]) {
      body.addCone(0, y0 + 3.82, rz, 0.16, 0.56, 4, pal.bioBoneLight);
    }

    // Translucent pulsing orchid amniotic gestation sacs lining both inner flanks
    for (const sx of [-1, 1]) {
      addOrchidBioSac(body, sx * 2.15, y0 + 1.38, -0.45, 0.88, 0.92, 1.65, pal, pal.membraneGlow, pal.bioBoneDark);
      addCarapaceButtressLeg(
        body,
        sx * 2.85,
        y0,
        -1.45,
        sx > 0 ? -0.3 : Math.PI + 0.3,
        1.45,
        1.58,
        0.34,
        pal,
        pal.faction1
      );
      addCarapaceButtressLeg(
        body,
        sx * 2.85,
        y0,
        1.15,
        sx > 0 ? 0.3 : Math.PI - 0.3,
        1.45,
        1.58,
        0.34,
        pal,
        pal.faction1
      );
      // Thick violet umbilical root-veins feeding the ribcage
      addPipeRun(
        body,
        [
          [sx * 2.55, y0 + 0.72, 0.25],
          [sx * 3.65, y0 + 0.32, 0.45],
          [sx * 4.25, y0 + 0.06, 0.65],
        ],
        0.16,
        pal.chitinPlate,
        pal.orchidGlow
      );
    }

    // Rear carapace brood wall + front toothed bone-frame birthing maw
    addSegmentedCarapaceShell(body, 0, y0 + 0.15, -2.18, 4.65, 1.15, 2.35, 4, pal, pal.faction1);
    for (const sx of [-1, 1]) {
      body.addBox(sx * 1.95, y0 + 1.05, 2.32, 0.62, 1.88, 0.72, pal.carapace);
      body.addCone(sx * 1.72, y0 + 0.68, 2.58, 0.12, 0.42, 4, { ...pal.bioBoneLight, rot: [0, 0, sx * 0.85] });
      body.addCone(sx * 1.72, y0 + 1.32, 2.58, 0.12, 0.42, 4, { ...pal.bioBoneLight, rot: [0, 0, sx * 0.85] });
    }
    body.addBeveledBox(0, y0 + 2.15, 2.32, 4.42, 0.46, 0.68, 0.08, pal.chitinPlate);

    // Rear bio-crystal nodules (matches 05_factory_and_bays.png: clean ribcage bio-forge with no smokestacks)
    body.addCrystalCluster(-3.45, y0, -1.85, 3, 0.36, 0.85, { ...CHITIN_ACID_CRYSTALS, seed: 311, emissive: 1.4 });
    body.addCrystalCluster(3.45, y0, -1.85, 3, 0.36, 0.85, { ...CHITIN_ACID_CRYSTALS, seed: 313, emissive: 1.4 });

    // Traversing bio-nerve gestation carriage (`gantryBridge`) + flexing shaping tendrils (`weldArmL/R`)
    const gantryBridge = new MeshBuilder();
    gantryBridge.addBeveledBox(0, 0.12, 0, 3.95, 0.28, 0.44, 0.06, pal.bioBone);
    gantryBridge.addPrism(0, -0.14, 0, 6, 0.38, 0.52, 0.34, pal.membranePulse);
    gantryBridge.addBox(-1.65, 0.05, 0, 0.34, 0.36, 0.56, pal.faction1);
    gantryBridge.addBox(1.65, 0.05, 0, 0.34, 0.36, 0.56, pal.faction1);

    const makeWeldTendril = (side: -1 | 1) => {
      const arm = new MeshBuilder();
      arm.addCylinder(0, 0, 0, 0.18, 0.2, 0.24, 7, pal.chitinPlate);
      arm.addPipe(
        [
          [0, 0, 0],
          [-side * 0.42, -0.58, 0.18],
          [-side * 0.65, -1.12, 0.36],
        ],
        0.1,
        6,
        pal.bioBoneLight
      );
      arm.addCone(-side * 0.68, -1.24, 0.4, 0.13, 0.32, 5, { ...pal.acidCore, rot: [2.6, 0, side * 0.35] });
      return arm;
    };
    const weldArmL = makeWeldTendril(-1);
    const weldArmR = makeWeldTendril(1);

    // Gestating carapace war-beast (`workUnit`) inside amniotic glow
    const workUnit = new MeshBuilder();
    workUnit.addPrism(0, 0.42, 0, 6, 0.68, 0.92, 0.64, { ...pal.carapace, aspectZ: 1.45 });
    workUnit.addPrism(0, 0.82, -0.06, 6, 0.42, 0.68, 0.36, { ...pal.chitinPlate, aspectZ: 1.38 });
    workUnit.addBox(0, 0.95, 0.25, 0.44, 0.22, 0.88, pal.faction1);
    for (const sx of [-1, 1]) {
      workUnit.addBox(sx * 0.78, 0.26, 0, 0.24, 0.42, 1.32, pal.bioBoneDark);
      workUnit.addCone(sx * 0.38, 0.46, 0.95, 0.11, 0.46, 4, { ...pal.acidGlow, axis: 'z' });
    }

    // Parting serrated bone-chitin mandible doors (`bayDoorL` / `bayDoorR`)
    const makeMawDoor = (side: -1 | 1) => {
      const door = new MeshBuilder();
      door.addBeveledBox(0, 0, 0, 1.28, 1.64, 0.36, 0.06, pal.carapace);
      door.addBox(side * 0.12, 0.06, 0.18, 0.88, 1.18, 0.1, pal.chitinPlate);
      // Inner jagged teeth locking when shut
      for (const ty of [-0.46, 0, 0.46]) {
        door.addCone(-side * 0.68, ty, 0.04, 0.11, 0.34, 4, { ...pal.bioBoneLight, rot: [0, 0, side * Math.PI * 0.5] });
      }
      door.addBox(-side * 0.42, 0, 0.2, 0.16, 1.32, 0.06, pal.orchidGlow);
      return door;
    };
    const bayDoorL = makeMawDoor(-1);
    const bayDoorR = makeMawDoor(1);

    // Pulsing glandular birthing crest (`rolloutStrobe`)
    const rolloutStrobe = new MeshBuilder();
    rolloutStrobe.addPrism(0, 0, 0, 6, 0.56, 0.68, 0.24, { ...pal.membranePulse, aspectX: 1.8 });
    rolloutStrobe.addBox(0, -0.06, 0.28, 1.25, 0.14, 0.12, pal.acidPulse);

    return makeNativeModel(
      'factory',
      {
        body: makePart(body),
        gantryBridge: makePart(gantryBridge, [0, y0 + 2.75, 0]),
        weldArmL: makePart(weldArmL, [-1.52, -0.08, 0], 'gantryBridge'),
        weldArmR: makePart(weldArmR, [1.52, -0.08, 0], 'gantryBridge'),
        workUnit: makePart(workUnit, [0, y0 + 0.22, 0.15]),
        bayDoorL: makePart(bayDoorL, [-0.66, y0 + 1.02, 2.38]),
        bayDoorR: makePart(bayDoorR, [0.66, y0 + 1.02, 2.38]),
        rolloutStrobe: makePart(rolloutStrobe, [0, y0 + 2.36, 2.28]),
      },
      {
        w: 5,
        h: 3,
        faction: 'chitin',
      }
    );
  })();

  // ---------------------------------------------------------------------------
  // 2. droidbay (3x4): Larval Incubator
  // Ref: docs/art-references/buildings/chitin/05_factory_and_bays.png (top-right)
  // ---------------------------------------------------------------------------
  const droidbay = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 3, 4, pal, true, 321);

    // Central luminous acid-chartreuse larval gestation pool
    body.addPrism(0, y0 + 0.14, 0.1, 8, 1.95, 2.25, 0.28, pal.carapaceDeep);
    body.addCylinder(0, y0 + 0.26, 0.1, 1.56, 1.62, 0.08, 8, pal.acidGlow);

    // Clustered tiered dark-violet segmented larval egg-spires around rear & flanks
    const eggSpires: Array<[number, number, number, number]> = [
      [0, -2.18, 0.92, 3.15],
      [-1.58, -1.48, 0.72, 2.48],
      [1.58, -1.48, 0.72, 2.48],
      [-1.88, 0.18, 0.62, 1.82],
      [1.88, 0.18, 0.62, 1.82],
    ];
    for (const [sx, sz, r, h] of eggSpires) {
      body.addPrism(sx, y0 + h * 0.34, sz, 7, r * 0.72, r * 1.05, h * 0.68, pal.carapace);
      body.addPrism(sx, y0 + h * 0.72, sz, 7, r * 0.42, r * 0.76, h * 0.34, pal.chitinPlate);
      body.addCone(sx, y0 + h * 0.98, sz, r * 0.38, h * 0.26, 6, pal.acidGlow);
      // Glowing pore dots on spire segments
      body.addBox(sx, y0 + h * 0.48, sz + r * 0.78, r * 0.36, 0.16, 0.12, pal.faction2);
    }
    // Translucent orchid brood egg-sacs nestled along the pool edge
    addOrchidBioSac(body, -1.25, y0 + 0.62, 1.38, 0.56, 0.54, 0.56, pal, pal.membraneGlow, pal.carapace);
    addOrchidBioSac(body, 1.25, y0 + 0.62, 1.38, 0.56, 0.54, 0.56, pal, pal.membraneGlow, pal.carapace);

    // Iconic spined circular bio-bone muster arch on south (+Z) exit
    addVertebraRibArch(body, 0, y0 + 0.08, 2.68, 3.35, 2.15, 0.26, pal, pal.acidGlow);
    body.addBox(0, y0 + 0.07, 3.12, 1.95, 0.12, 1.35, pal.bioBoneDark);

    // Articulated parts: larval lift cradle (`podLift`), shaping limbs (`fabArmL/R`), Mantis Stalker (`workDroid`), membrane (`musterGate`)
    const podLift = new MeshBuilder();
    podLift.addPrism(0, 0.14, 0, 6, 0.95, 1.12, 0.28, pal.chitinPlate);
    podLift.addCylinder(0, 0.3, 0, 0.74, 0.74, 0.06, 6, pal.acidCore);

    const makeFabArm = (side: -1 | 1) => {
      const arm = new MeshBuilder();
      arm.addCylinder(0, 0, 0, 0.16, 0.18, 0.22, 6, pal.carapace);
      arm.addPipe(
        [
          [0, 0, 0],
          [-side * 0.38, -0.35, 0.28],
          [-side * 0.72, -0.78, 0.42],
        ],
        0.085,
        5,
        pal.bioBoneLight
      );
      arm.addCone(-side * 0.78, -0.86, 0.46, 0.1, 0.26, 5, pal.orchidGlow);
      return arm;
    };
    const fabArmL = makeFabArm(-1);
    const fabArmR = makeFabArm(1);

    const workDroid = new MeshBuilder();
    workDroid.addPrism(0, 0.38, 0, 6, 0.3, 0.42, 0.42, { ...pal.carapace, aspectZ: 1.4 });
    workDroid.addBox(0, 0.58, 0.16, 0.32, 0.2, 0.48, pal.faction1);
    for (const sx of [-1, 1]) {
      workDroid.addBox(sx * 0.38, 0.24, 0.12, 0.1, 0.42, 0.12, { ...pal.bioBoneLight, rot: [0.3, 0, sx * 0.45] });
      workDroid.addBox(sx * 0.38, 0.24, -0.2, 0.1, 0.42, 0.12, { ...pal.bioBoneLight, rot: [-0.3, 0, sx * 0.45] });
      workDroid.addCone(sx * 0.18, 0.55, 0.52, 0.07, 0.34, 4, { ...pal.acidGlow, axis: 'z' });
    }

    const musterGate = new MeshBuilder();
    musterGate.addBeveledBox(0, 0, 0, 2.24, 1.48, 0.16, 0.04, pal.membrane);
    musterGate.addBox(0, 0, 0.09, 1.88, 0.14, 0.06, pal.acidPulse);
    musterGate.addBox(0, 0.42, 0.09, 1.56, 0.1, 0.06, pal.orchidGlow);

    return makeNativeModel(
      'droidbay',
      {
        body: makePart(body),
        podLift: makePart(podLift, [0, y0 + 0.18, 0.15]),
        fabArmL: makePart(fabArmL, [-1.45, y0 + 1.56, 0.05]),
        fabArmR: makePart(fabArmR, [1.45, y0 + 1.56, 0.05]),
        workDroid: makePart(workDroid, [0, y0 + 0.48, 0.2]),
        musterGate: makePart(musterGate, [0, y0 + 0.86, 2.68]),
      },
      { w: 3, h: 4, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 3. helipad (4x3): Chitin Perch-Roost
  // Ref: docs/art-references/buildings/chitin/05_factory_and_bays.png (bottom-left)
  // ---------------------------------------------------------------------------
  const helipad = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 4, 3, pal, true, 341);

    const deckY = y0 + 1.05;
    // Elevated muscular root-pedestal with webbed bone arches & glowing orchid core beneath deck
    body.addPrism(0, y0 + 0.52, 0, 8, 1.92, 2.38, 1.04, pal.carapace);
    addOrchidBioSac(body, 0, y0 + 0.54, 1.32, 0.64, 0.48, 0.52, pal, pal.membraneGlow, pal.bioBoneDark);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCarapaceButtressLeg(body, Math.cos(a) * 1.78, y0, Math.sin(a) * 1.58, a, 1.38, 1.15, 0.28, pal, pal.faction1);
    }

    // Wide circular ribbed organic dark-violet landing perch deck
    body.addPrism(0, deckY + 0.1, 0, 10, 2.48, 2.35, 0.22, { ...pal.chitinPlate, aspectX: 1.18, aspectZ: 0.94 });
    // Radial calcified bone landing spokes on the perch deck
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      body.addBox(Math.cos(a) * 1.48, deckY + 0.22, Math.sin(a) * 1.18, 0.12, 0.05, 1.62, {
        ...pal.bioBone,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
      // Upward-curving bone crown fangs rimming the perch
      body.addCone(Math.cos(a) * 2.68, deckY + 0.48, Math.sin(a) * 2.12, 0.14, 0.72, 5, {
        ...pal.bioBoneLight,
        rot: [-0.26, -a + Math.PI * 0.5, 0],
      });
    }
    // Glowing outer orchid beacon spikes around base perimeter
    for (const [bx, bz] of [
      [-3.18, 0.65],
      [3.18, 0.65],
      [-2.95, -1.65],
      [2.95, -1.65],
    ]) {
      body.addCone(bx, y0 + 0.58, bz, 0.12, 1.15, 5, pal.carapace);
      body.addCone(bx, y0 + 1.28, bz, 0.09, 0.36, 5, pal.orchidPulse);
    }

    // Articulated scissor-lift bio-cradle (`liftDeck`) + Venom-Wasp flyer (`workAir`)
    const liftDeck = new MeshBuilder();
    liftDeck.addPrism(0, 0.06, 0, 8, 1.22, 1.3, 0.14, pal.bioBone);
    liftDeck.addCylinder(0, 0.14, 0, 0.95, 0.95, 0.04, 8, pal.acidGlow);

    const workAir = new MeshBuilder();
    workAir.addPrism(0, 0.34, 0, 6, 0.28, 0.42, 1.28, { ...pal.carapace, axis: 'z' });
    workAir.addPrism(0, 0.42, -0.42, 6, 0.14, 0.34, 0.62, { ...pal.faction1, axis: 'z' });
    for (const sx of [-1, 1]) {
      workAir.addBox(sx * 0.85, 0.48, -0.05, 1.18, 0.06, 0.46, { ...pal.acidGlow, rot: [0, sx * 0.18, sx * 0.22] });
      workAir.addBox(sx * 0.62, 0.42, -0.45, 0.76, 0.05, 0.3, { ...pal.membraneGlow, rot: [0, sx * 0.25, sx * 0.16] });
    }

    // Articulated bio-nutrient umbilical tendrils (`umbilicalL` / `umbilicalR`)
    const makeUmbilical = (side: -1 | 1) => {
      const mb = new MeshBuilder();
      mb.addPipe(
        [
          [0, 0, 0],
          [0, 0.88, 0],
          [-side * 0.72, 1.18, -0.1],
        ],
        0.1,
        6,
        pal.bioBone
      );
      mb.addCone(-side * 0.82, 1.16, -0.1, 0.12, 0.32, 5, { ...pal.orchidGlow, rot: [0, 0, side * 1.4] });
      return mb;
    };
    const umbilicalL = makeUmbilical(-1);
    const umbilicalR = makeUmbilical(1);

    // Tall horned sensory beacon crown (`radar`) on rear rim
    const radar = new MeshBuilder();
    radar.addPrism(0, 0.32, 0, 6, 0.24, 0.36, 0.64, pal.carapace);
    for (const sx of [-1, 1]) {
      radar.addCone(sx * 0.26, 0.96, 0, 0.14, 0.96, 5, { ...pal.acidGlow, rot: [0, 0, -sx * 0.22] });
      radar.addCone(sx * 0.34, 1.48, 0, 0.08, 0.34, 4, pal.orchidPulse);
    }

    return makeNativeModel(
      'helipad',
      {
        body: makePart(body),
        liftDeck: makePart(liftDeck, [0, deckY + 0.18, 0]),
        workAir: makePart(workAir, [0, 0.18, 0], 'liftDeck'),
        umbilicalL: makePart(umbilicalL, [-2.55, y0 + 0.55, 0.35]),
        umbilicalR: makePart(umbilicalR, [2.55, y0 + 0.55, 0.35]),
        radar: makePart(radar, [-1.55, deckY + 0.16, -1.78]),
      },
      { w: 4, h: 3, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 4. repairbay (4x3): Symbiont Mend-Cradle (with 6 docked symbiont mend-drones!)
  // Ref: docs/art-references/buildings/chitin/05_factory_and_bays.png (bottom-right)
  // ---------------------------------------------------------------------------
  const repairbay = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 4, 3, pal, false);

    // Glowing chartreuse-and-orchid regenerative floor cradle
    body.addBeveledBox(0, y0 + 0.08, 0, 5.1, 0.16, 4.15, 0.06, pal.carapaceDeep);
    body.addBox(0, y0 + 0.17, 0, 2.35, 0.04, 3.65, pal.acidPool);
    body.addBox(0, y0 + 0.19, 0, 0.92, 0.03, 3.45, pal.acidGlow);

    // Segmented dark-violet arched carapace tunnel banded with heavy calcified bone ribs
    addSegmentedCarapaceShell(body, 0, y0 + 0.18, 0, 4.65, 4.15, 2.08, 6, pal, pal.faction1);
    for (const rz of [-1.62, -0.82, 0, 0.82, 1.62]) {
      addVertebraRibArch(body, 0, y0 + 0.1, rz, 5.15, 2.18, 0.2, pal, pal.acidGlow);
    }
    // Glowing orchid anterior regeneration throat arch
    body.addPrism(0, y0 + 1.05, 1.98, 6, 0.95, 1.25, 0.36, { ...pal.membraneGlow, axis: 'z' });

    // 6 curving calcified bone-stalk perches along both flanks for `droneSlot0..5`
    const droneAnchors: Array<[number, number, number, number]> = [
      [-2.85, y0 + 1.72, -1.45, 0.45],
      [-3.05, y0 + 2.02, 0.0, 0.0],
      [-2.85, y0 + 1.68, 1.45, -0.45],
      [2.85, y0 + 1.72, -1.45, -0.45],
      [3.05, y0 + 2.02, 0.0, 0.0],
      [2.85, y0 + 1.68, 1.45, 0.45],
    ];
    for (let i = 0; i < 6; i++) {
      const [dx, dy, dz] = droneAnchors[i];
      const side = dx < 0 ? -1 : 1;
      body.addPipe(
        [
          [side * 2.15, y0 + 0.18, dz],
          [dx * 0.96, dy * 0.65, dz],
          [dx, dy - 0.14, dz],
        ],
        0.11,
        5,
        pal.bioBone
      );
      body.addPrism(dx, dy - 0.1, dz, 6, 0.28, 0.18, 0.14, pal.chitinPlate);
    }

    // 6 individual docked symbiont mend-drone parts (`droneSlot0`..`droneSlot5`)
    const droneParts: Record<string, ReturnType<typeof makePart>> = {};
    for (let i = 0; i < 6; i++) {
      const [dx, dy, dz, yaw] = droneAnchors[i];
      const dmb = new MeshBuilder();
      const sub = new MeshBuilder();
      addSymbiontDroneMesh(sub, 0, 0.14, 0, 1.28, pal);
      dmb.merge(sub, 0, 0, 0, 0, yaw, 0);
      droneParts[`droneSlot${i}`] = makePart(dmb, [dx, dy, dz]);
    }

    // Active regeneration weaver gland (`fabPrinter`) + sweeping bone mend-arm (`crane`)
    const fabPrinter = new MeshBuilder();
    fabPrinter.addPrism(0, 0, 0, 6, 0.38, 0.52, 0.34, pal.bioBoneLight);
    fabPrinter.addCone(0, -0.28, 0, 0.24, 0.36, 6, { ...pal.acidPulse, rot: [Math.PI, 0, 0] });

    const crane = new MeshBuilder();
    crane.addBox(0, 0.12, 0.55, 0.26, 0.22, 1.35, pal.bioBone);
    crane.addCone(0, -0.08, 1.25, 0.16, 0.36, 5, { ...pal.orchidGlow, rot: [1.5, 0, 0] });

    return makeNativeModel(
      'repairbay',
      {
        body: makePart(body),
        ...droneParts,
        fabPrinter: makePart(fabPrinter, [0, y0 + 2.15, 0]),
        crane: makePart(crane, [0, y0 + 2.42, -0.65]),
      },
      { w: 4, h: 3, faction: 'chitin' }
    );
  })();

  // ---------------------------------------------------------------------------
  // 5. launchpad (4x4): Spore-Thruster Cradle
  // Ref: docs/art-references/buildings/chitin/07_orbital_tech_wonder.png (left)
  // CRITICAL: Preserves exact LAUNCHPAD_STACK clearances & catchCarriage / chopstick pivots!
  // ---------------------------------------------------------------------------
  const launchpad = (() => {
    const body = new MeshBuilder();
    const y0 = addChitinPad(body, 4, 4, pal, true, 361);

    // Massive stepped segmented dark-violet carapace launch crater around x=0, z=0
    // Center well stays clear (r >= 1.28) with floor at y=0.50 below LAUNCHPAD_STACK.mountY (0.56)
    body.addPrism(0, y0 + 0.18, 0, 12, 2.88, 3.28, 0.36, pal.carapace);
    body.addCylinder(0, y0 + 0.31, 0, 1.48, 1.48, 0.08, 10, pal.mawRecess);
    addHoloRingAssembly(body, 1.62, 10, 0.18, 0.14, pal.acidGlow, y0 + 0.36);

    // 10 radiating armored carapace blast segments + glowing chartreuse flame-vent slits
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      body.addBeveledBox(ca * 2.32, y0 + 0.56, sa * 2.32, 0.66, 0.58, 1.08, 0.06, {
        ...(i % 2 === 0 ? pal.chitinPlate : pal.carapace),
        rot: [0, -a + Math.PI * 0.5, 0],
      });
      body.addBox(ca * 2.95, y0 + 0.34, sa * 2.95, 0.24, 0.28, 0.24, pal.acidGlow);
    }
    // Twin flanking bio-propellant orchid sacs on ±X shoulders
    addOrchidBioSac(body, -2.85, y0 + 1.05, -0.65, 0.72, 0.82, 0.88, pal, pal.membraneGlow, pal.bioBone);
    addOrchidBioSac(body, 2.85, y0 + 1.05, -0.65, 0.72, 0.82, 0.88, pal, pal.membraneGlow, pal.bioBone);

    // Towering curved bio-bone Mechazilla catch spire at (x: 0, z: -2.35)
    body.addPrism(0, y0 + 3.72, -2.35, 7, 0.64, 0.96, 7.15, pal.bioBone);
    body.addPrism(0, y0 + 3.78, -2.02, 5, 0.24, 0.32, 6.55, pal.orchidGlow);
    // Vertebra dorsal spikes running up the rear of the catch tower
    for (let s = 0; s < 8; s++) {
      const sy = y0 + 1.05 + s * 0.82;
      body.addCone(0, sy, -2.92, 0.18, 0.58, 5, { ...pal.bioBoneLight, rot: [-0.95, 0, 0] });
    }
    body.addCone(0, y0 + 7.62, -2.35, 0.42, 0.92, 6, pal.bioBoneLight);
    // Twin sweeping buttress claws anchoring the catch tower
    for (const sx of [-1, 1]) {
      addCarapaceButtressLeg(
        body,
        sx * 0.82,
        y0,
        -2.35,
        sx > 0 ? -0.55 : Math.PI + 0.55,
        1.55,
        2.45,
        0.34,
        pal,
        pal.faction1
      );
    }
    body.addCrystalCluster(-2.95, y0, 1.85, 4, 0.44, 0.96, { ...CHITIN_ACID_CRYSTALS, seed: 365, emissive: 1.48 });
    body.addCrystalCluster(2.95, y0, 1.85, 4, 0.42, 0.88, { ...CHITIN_ACID_CRYSTALS, seed: 369, emissive: 1.42 });

    // Articulated Mechazilla catch carriage & bio-pincer chopsticks (exact LAUNCHPAD_STACK pivots!)
    const catchCarriage = new MeshBuilder();
    catchCarriage.addPrism(0, 0, -0.06, 6, 0.76, 0.64, 0.68, pal.carapace);
    catchCarriage.addBox(0, 0, 0.24, 1.32, 0.22, 0.22, pal.acidGlow);
    catchCarriage.addBox(0, 0.26, -0.1, 0.92, 0.16, 0.42, pal.faction1);

    const makeChopstick = (side: -1 | 1) => {
      const arm = new MeshBuilder();
      arm.addBeveledBox(0, 0, 1.08, 0.26, 0.34, 2.24, 0.05, pal.bioBone);
      arm.addBox(-side * 0.1, 0, 1.14, 0.1, 0.18, 1.96, pal.orchidGlow);
      // Curved pincer claw tip gripping rocket catch pins
      arm.addCone(-side * 0.14, 0, 2.26, 0.12, 0.44, 5, { ...pal.bioBoneLight, rot: [1.57, -side * 0.35, 0] });
      return arm;
    };
    const chopstickL = makeChopstick(-1);
    const chopstickR = makeChopstick(1);

    // Bioluminescent mycelial growth weld ring (`weldRing`, active during `building_rocket`)
    const weldRing = new MeshBuilder();
    addHoloRingAssembly(weldRing, 1.38, 10, 0.16, 0.2, pal.bioBone, 0);
    addHoloRingAssembly(weldRing, 1.24, 10, 0.09, 0.12, pal.acidPulse, 0.02);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      weldRing.addCone(Math.cos(a) * 1.46, 0.12, Math.sin(a) * 1.46, 0.1, 0.28, 5, pal.orchidPulse);
    }

    // Overarching clawed bone crane dangling a spore-encased Starshield satellite pod (`payloadCrane`)
    const payloadCrane = new MeshBuilder();
    payloadCrane.addPipe(
      [
        [0, 0, 0],
        [0, 0.72, 0.85],
        [0, 0.56, 2.12],
      ],
      0.16,
      6,
      pal.bioBoneLight
    );
    // Tendril tether + glowing orchid/chartreuse spore payload cocoon
    payloadCrane.addCylinder(0, -0.32, 2.12, 0.05, 0.05, 1.55, 6, pal.bioBoneDark);
    addOrchidBioSac(payloadCrane, 0, -1.25, 2.12, 0.36, 0.48, 0.36, pal, pal.acidGlow, pal.carapace);

    // Quick-disconnect bio-umbilical tendril arm (`umbilicalArm`)
    const umbilicalArm = new MeshBuilder();
    umbilicalArm.addPipe(
      [
        [0, 0, 0],
        [-0.35, 0.08, 0.85],
        [-0.48, -0.05, 1.55],
      ],
      0.11,
      6,
      pal.chitinPlate
    );
    umbilicalArm.addBox(-0.48, -0.05, 1.62, 0.24, 0.24, 0.22, pal.acidGlow);

    return makeNativeModel(
      'launchpad',
      {
        body: makePart(body),
        catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
        chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage'),
        chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage'),
        weldRing: makePart(weldRing, [0, 0.72, 0]),
        payloadCrane: makePart(payloadCrane, [0, y0 + 7.05, -2.35]),
        umbilicalArm: makePart(umbilicalArm, [0.52, y0 + 3.45, -1.92]),
      },
      { w: 4, h: 4, faction: 'chitin' }
    );
  })();

  return { factory, droidbay, helipad, repairbay, launchpad };
}
