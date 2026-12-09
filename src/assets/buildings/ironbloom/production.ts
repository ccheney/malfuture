/**
 * Ironbloom Syndicate — Production Bays & Orbital Launchpad (5 native-scale structures).
 *
 * Authoritative Nano Banana 3 Reference Sheets:
 *  - `docs/art-references/buildings/ironbloom/05_factory_and_bays.png` (`factory`, `droidbay`, `helipad`, `repairbay`)
 *  - `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (`launchpad`)
 */

import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addArticulatedArm,
  addDockRamp,
  addFlangedStack,
  addGantryFrame,
  addHazardStripes,
  addHoloRingAssembly,
  addMicroDroneMesh,
  addPipeRun,
  addSlopedBunker,
  addTrussTower,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  addBlastDoor,
  addButtressRibs,
  addForemanCabin,
  addIronApron,
  addRoofCatwalk,
  type IronbloomPalette,
} from './palette.js';

export function buildIronbloomProductionBuildings(
  ctx: BuildingBuilderContext,
  p: IronbloomPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  /* --------------------------------------------------------------------------
   * 8. factory (5x3): Heavy War-Foundry
   * Reference: `docs/art-references/buildings/ironbloom/05_factory_and_bays.png` (top-left)
   * ------------------------------------------------------------------------*/
  const factory = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 5, 3, p);

    // Left heavy smelter & power bunker wing
    addSlopedBunker(body, -3.28, y0, -0.35, 2.85, 4.45, 2.05, 0.84, p.gunmetal, p.darkIron, p.deepSteel);
    body.addBox(-3.28, y0 + 2.15, -0.35, 2.25, 0.16, 3.65, p.vermilion);
    addBlastDoor(body, -3.28, y0, 1.92, 1.35, 1.18, '+z', p);
    addButtressRibs(body, -4.72, y0, -0.35, 3.6, 0.24, 1.92, 4, 'z', p.deepSteel, p.vermilion);
    // Twin massive rear flanged foundry stacks
    addFlangedStack(body, -3.55, y0, -1.85, 0.26, 0.4, 3.85, p.gunmetal, p.vermilion, p.furnaceGlow);
    addFlangedStack(body, -2.55, y0, -2.05, 0.22, 0.34, 3.55, p.darkIron, p.vermilion, p.furnaceGlow);

    // Right armored munitions & plate-rolling wing
    addSlopedBunker(body, 3.45, y0, -0.45, 2.45, 4.25, 1.85, 0.85, p.gunmetal, p.darkIron, p.deepSteel);
    addButtressRibs(body, 4.68, y0, -0.45, 3.4, 0.24, 1.75, 4, 'z', p.deepSteel, p.ochre);
    addWindowBank(body, 3.45, y0 + 1.18, 1.65, 1.65, 0.32, 0.14, 3, p.recess, p.furnaceGlow, 'x');
    addForemanCabin(body, 2.95, y0 + 2.38, -0.65, 1.35, 0.78, 1.45, p);

    // Rear furnace hearth wall bridging the open central assembly bay
    body.addBeveledBox(0.15, y0 + 1.15, -2.28, 4.45, 2.25, 0.78, 0.05, p.darkIron);
    addWindowBank(body, 0.15, y0 + 1.12, -1.86, 3.45, 0.92, 0.16, 3, p.recess, p.slagCore, 'x');
    // Overhead heavy gantry runway rails spanning the open assembly bay
    addGantryFrame(body, 0.15, y0, -0.15, 4.45, 4.25, 2.95, 0.22, p.ochre, p.deepSteel);
    // Central assembly jig rails & south (+Z) rollout dock ramp
    body.addBox(-0.65, y0 + 0.06, 0.25, 0.24, 0.12, 3.55, p.deepSteel);
    body.addBox(0.95, y0 + 0.06, 0.25, 0.24, 0.12, 3.55, p.deepSteel);
    addDockRamp(body, 0.15, y0, 2.38, 3.35, 0.96, p.asphalt, p.ochre, p.rolloutStrobe, '+z');
    addHazardStripes(body, 0.15, y0 + 0.04, 1.85, 3.25, 0.06, 0.24, 10, 'x', p.ochre, p.recess);
    // Flanking blast door pockets
    body.addBeveledBox(-1.95, y0 + 0.85, 1.72, 0.55, 1.65, 0.42, 0.03, p.darkIron);
    body.addBeveledBox(2.25, y0 + 0.85, 1.72, 0.55, 1.65, 0.42, 0.03, p.darkIron);

    // Overhead traversing ochre gantry bridge (moves along tz)
    const gantryBridge = new MeshBuilder();
    gantryBridge.addBeveledBox(0, 0.12, -0.22, 4.65, 0.34, 0.28, 0.03, p.ochre);
    gantryBridge.addBeveledBox(0, 0.12, 0.22, 4.65, 0.34, 0.28, 0.03, p.ochre);
    gantryBridge.addBeveledBox(0, 0.34, 0, 1.15, 0.36, 0.78, 0.04, p.darkIron);
    gantryBridge.addCylinder(0, -0.36, 0, 0.05, 0.05, 0.92, 6, p.deepSteel);
    gantryBridge.addBox(0, -0.82, 0, 0.38, 0.22, 0.32, p.vermilion);

    // Dual articulated welding arms suspended from gantryBridge
    const weldArmL = new MeshBuilder();
    addArticulatedArm(weldArmL, 0, 0, 0, 0.75, 0.85, 0.12, p.ochre, p.deepSteel, p.arcSpark);

    const weldArmR = new MeshBuilder();
    addArticulatedArm(weldArmR, 0, 0, 0, 0.75, 0.85, 0.12, p.ochre, p.deepSteel, p.arcSpark);

    // Work-in-progress Ironbloom Blast-Furnace heavy tank chassis on assembly rails
    const workUnit = new MeshBuilder();
    workUnit.addBeveledBox(-0.68, 0.24, 0, 0.38, 0.44, 1.95, 0.05, p.sootIron);
    workUnit.addBeveledBox(0.68, 0.24, 0, 0.38, 0.44, 1.95, 0.05, p.sootIron);
    workUnit.addBeveledBox(0, 0.48, 0, 1.25, 0.52, 1.78, 0.06, p.gunmetal);
    workUnit.addBox(0, 0.74, -0.22, 1.18, 0.14, 1.25, p.vermilion);
    workUnit.addBeveledBox(0, 0.98, -0.05, 0.92, 0.42, 1.05, 0.06, p.darkIron);
    workUnit.addCylinder(0, 1.0, 0.88, 0.1, 0.12, 1.15, 8, { ...p.deepSteel, axis: 'z' });
    workUnit.addBox(0, 0.88, 0.48, 0.52, 0.16, 0.1, p.furnaceGlow);

    // Twin sliding armored blast doors flanking the south bay opening
    const bayDoorL = new MeshBuilder();
    bayDoorL.addBeveledBox(-0.78, 0.75, 0, 1.54, 1.48, 0.18, 0.03, p.darkIron);
    bayDoorL.addBox(-0.78, 0.75, 0.1, 1.32, 0.16, 0.04, p.vermilion);
    addHazardStripes(bayDoorL, -0.78, 0.18, 0.1, 1.46, 0.14, 0.05, 4, 'x', p.ochre, p.recess);

    const bayDoorR = new MeshBuilder();
    bayDoorR.addBeveledBox(0.78, 0.75, 0, 1.54, 1.48, 0.18, 0.03, p.darkIron);
    bayDoorR.addBox(0.78, 0.75, 0.1, 1.32, 0.16, 0.04, p.vermilion);
    addHazardStripes(bayDoorR, 0.78, 0.18, 0.1, 1.46, 0.14, 0.05, 4, 'x', p.ochre, p.recess);

    // Rollout warning strobe bar over the exit portal
    const rolloutStrobe = new MeshBuilder();
    rolloutStrobe.addBox(-1.45, 0, 0, 0.32, 0.22, 0.22, p.rolloutStrobe);
    rolloutStrobe.addBox(1.45, 0, 0, 0.32, 0.22, 0.22, p.rolloutStrobe);

    return makeNativeModel(
      'factory',
      {
        body: makePart(body),
        gantryBridge: makePart(gantryBridge, [0.15, y0 + 2.98, -0.15]),
        weldArmL: makePart(weldArmL, [-1.45, -0.18, -0.1], 'gantryBridge'),
        weldArmR: makePart(weldArmR, [1.45, -0.18, -0.1], 'gantryBridge'),
        workUnit: makePart(workUnit, [0.15, y0 + 0.08, 0.05]),
        bayDoorL: makePart(bayDoorL, [0.15, y0, 1.72]),
        bayDoorR: makePart(bayDoorR, [0.15, y0, 1.72]),
        rolloutStrobe: makePart(rolloutStrobe, [0.15, y0 + 1.82, 1.85]),
      },
      {
        w: 5,
        h: 3,
        faction: 'ironbloom',
        smokeAnchors: [
          [-3.55, y0 + 3.92, -1.85],
          [-2.55, y0 + 3.62, -2.05],
        ],
      }
    );
  })();

  /* --------------------------------------------------------------------------
   * 9. droidbay (3x4): UGV Assembly Bunker
   * Reference: `docs/art-references/buildings/ironbloom/05_factory_and_bays.png` (top-right)
   * ------------------------------------------------------------------------*/
  const droidbay = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 3, 4, p);

    // Massive sloped trapezoidal armored UGV bunker wings framing open central assembly trench
    addSlopedBunker(body, -1.88, y0, -0.25, 1.85, 5.85, 1.78, 0.78, p.gunmetal, p.darkIron, p.deepSteel);
    addSlopedBunker(body, 1.88, y0, -0.25, 1.85, 5.85, 1.78, 0.78, p.gunmetal, p.darkIron, p.deepSteel);
    addButtressRibs(body, -2.74, y0, -0.25, 4.8, 0.22, 1.65, 5, 'z', p.deepSteel, p.vermilion);
    addButtressRibs(body, 2.74, y0, -0.25, 4.8, 0.22, 1.65, 5, 'z', p.deepSteel, p.vermilion);

    // Rear assembly foundry block with glowing furnace core door
    addSlopedBunker(body, 0, y0, -2.55, 4.95, 2.15, 2.08, 0.84, p.darkIron, p.gunmetal, p.vermilion);
    addWindowBank(body, 0, y0 + 1.12, -1.42, 1.95, 0.92, 0.18, 2, p.recess, p.furnaceGlow, 'x');
    body.addBox(-1.95, y0 + 1.92, -2.65, 0.14, 0.85, 0.14, p.deepSteel);
    body.addBox(-1.95, y0 + 2.4, -2.65, 0.2, 0.2, 0.2, p.beaconStrobe);

    // Overhead steel hazard arch spanning the assembly pit
    body.addBox(-1.45, y0 + 2.38, -0.45, 0.24, 1.25, 0.34, p.deepSteel);
    body.addBox(1.45, y0 + 2.38, -0.45, 0.24, 1.25, 0.34, p.deepSteel);
    body.addBeveledBox(0, y0 + 2.98, -0.45, 3.25, 0.32, 0.38, 0.03, p.darkIron);
    addHazardStripes(body, 0, y0 + 2.98, -0.24, 2.85, 0.2, 0.06, 8, 'x', p.ochre, p.recess);

    // Recessed central hydraulic lift pit & south (+Z) muster ramp
    body.addBox(0, y0 + 0.03, 0.35, 2.15, 0.06, 3.65, p.recess);
    addDockRamp(body, 0, y0, 3.28, 2.25, 1.05, p.asphalt, p.ochre, p.rolloutStrobe, '+z');
    addHazardStripes(body, 0, y0 + 0.05, 2.68, 2.2, 0.06, 0.22, 8, 'x', p.ochre, p.recess);
    // Front portal header
    body.addBeveledBox(0, y0 + 1.65, 2.55, 2.85, 0.42, 0.56, 0.04, p.darkIron);
    body.addBox(0, y0 + 1.72, 2.85, 1.45, 0.14, 0.08, p.furnaceGlow);

    // Central hydraulic podLift platform rising inside the bay
    const podLift = new MeshBuilder();
    podLift.addBeveledBox(0, 0.1, 0, 1.78, 0.2, 1.95, 0.03, p.deepSteel);
    podLift.addBox(0, 0.22, 0, 1.48, 0.06, 1.65, p.ochre);
    podLift.addCylinder(0, -0.28, 0, 0.34, 0.38, 0.62, 8, p.darkIron);

    // Twin yellow robotic UGV fabrication arms
    const fabArmL = new MeshBuilder();
    addArticulatedArm(fabArmL, 0, 0, 0, 0.68, 0.72, 0.11, p.ochre, p.deepSteel, p.arcSpark);

    const fabArmR = new MeshBuilder();
    addArticulatedArm(fabArmR, 0, 0, 0, 0.68, 0.72, 0.11, p.ochre, p.deepSteel, p.arcSpark);

    // Chunky Ironbloom K-9 Striker / Tread-Mule UGV chassis riding podLift
    const workDroid = new MeshBuilder();
    workDroid.addBeveledBox(-0.42, 0.2, 0, 0.24, 0.32, 1.05, 0.04, p.sootIron);
    workDroid.addBeveledBox(0.42, 0.2, 0, 0.24, 0.32, 1.05, 0.04, p.sootIron);
    workDroid.addBeveledBox(0, 0.42, 0, 0.78, 0.36, 0.92, 0.05, p.gunmetal);
    workDroid.addBox(0, 0.62, -0.08, 0.62, 0.18, 0.62, p.vermilion);
    workDroid.addBox(0, 0.56, 0.44, 0.38, 0.14, 0.14, p.amberLamp);
    workDroid.addCylinder(0.24, 0.68, 0.45, 0.06, 0.07, 0.55, 6, { ...p.deepSteel, axis: 'z' });

    // Heavy armored muster gate rolling upward on rollout
    const musterGate = new MeshBuilder();
    musterGate.addBeveledBox(0, 0, 0, 2.08, 1.38, 0.16, 0.03, p.darkIron);
    musterGate.addBox(0, 0.28, 0.09, 1.88, 0.14, 0.04, p.vermilion);
    addHazardStripes(musterGate, 0, -0.52, 0.09, 1.98, 0.16, 0.05, 6, 'x', p.ochre, p.recess);

    return makeNativeModel(
      'droidbay',
      {
        body: makePart(body),
        podLift: makePart(podLift, [0, y0 + 0.12, 0.15]),
        fabArmL: makePart(fabArmL, [-1.15, y0 + 1.55, -0.75]),
        fabArmR: makePart(fabArmR, [1.15, y0 + 1.55, -0.75]),
        workDroid: makePart(workDroid, [0, 0.24, 0], 'podLift'),
        musterGate: makePart(musterGate, [0, y0 + 0.75, 2.52]),
      },
      { w: 3, h: 4, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 10. helipad (4x3): Armored VTOL Deck
   * Reference: `docs/art-references/buildings/ironbloom/05_factory_and_bays.png` (bottom-left)
   * ------------------------------------------------------------------------*/
  const helipad = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 4, 3, p);

    // Recessed hydraulic X-scissor lift pit on left/center
    body.addBox(-0.85, y0 + 0.05, 0.15, 4.65, 0.1, 4.45, p.asphalt);
    // Heavy steel X-scissor hydraulic struts supporting the elevated VTOL deck
    for (const sz of [-1.55, 1.75]) {
      body.addPipe(
        [
          [-2.65, y0 + 0.12, sz],
          [0.95, y0 + 1.48, sz],
        ],
        0.14,
        6,
        p.deepSteel
      );
      body.addPipe(
        [
          [0.95, y0 + 0.12, sz],
          [-2.65, y0 + 1.48, sz],
        ],
        0.14,
        6,
        p.gunmetal
      );
    }
    // 4 heavy corner lattice guide columns around the lift deck
    for (const [cx, cz] of [
      [-3.15, -1.95],
      [-3.15, 2.15],
      [1.35, -1.95],
      [1.35, 2.15],
    ]) {
      addTrussTower(body, cx, y0, cz, 0.42, 0.42, 1.65, p.deepSteel, p.darkIron);
    }
    // Fuel conduit bundle along deck edge
    addPipeRun(
      body,
      [
        [1.95, y0 + 0.32, -1.35],
        [0.45, y0 + 0.32, -2.15],
        [-2.45, y0 + 0.32, -2.15],
      ],
      0.11,
      p.ochre,
      p.vermilion
    );

    // Right-flank octagonal flight control tower with orange panoramic observation windows
    body.addPrism(2.52, y0 + 1.15, -0.35, 8, 1.0, 1.14, 2.3, p.gunmetal);
    body.addPrism(2.52, y0 + 1.15, -0.35, 8, 1.12, 1.12, 0.22, p.vermilion);
    // Flared upper octagonal ATC bridge cab
    body.addPrism(2.52, y0 + 2.68, -0.35, 8, 1.28, 1.02, 0.82, p.darkIron);
    body.addPrism(2.52, y0 + 2.74, -0.35, 8, 1.2, 1.08, 0.36, p.furnaceGlow);
    body.addPrism(2.52, y0 + 3.22, -0.35, 8, 1.34, 1.34, 0.18, p.deepSteel);
    addRoofCatwalk(body, 2.52, y0 + 3.32, -0.35, 2.05, 2.05, p);
    // Comm masts on tower roof
    body.addCylinder(2.95, y0 + 3.95, -0.75, 0.04, 0.05, 1.25, 6, p.deepSteel);
    body.addBox(2.95, y0 + 4.6, -0.75, 0.16, 0.16, 0.16, p.beaconStrobe);

    // Elevated armored VTOL scissor-lift deck (translates vertically via liftDeck)
    const liftDeck = new MeshBuilder();
    liftDeck.addBeveledBox(0, 0, 0, 4.65, 0.26, 4.35, 0.05, p.gunmetal);
    liftDeck.addBox(0, 0.15, 0, 4.05, 0.04, 3.75, p.asphalt);
    // Crisp octagonal chalk landing pad markings + hazard rim + 4 corner strobes
    addHoloRingAssembly(liftDeck, 1.38, 8, 0.12, 0.05, p.chalk, 0.16);
    addHazardStripes(liftDeck, 0, 0.16, 2.02, 4.1, 0.05, 0.18, 10, 'x', p.ochre, p.recess);
    addHazardStripes(liftDeck, -2.18, 0.16, 0, 3.85, 0.05, 0.18, 10, 'z', p.ochre, p.recess);
    for (const sx of [-2.12, 2.12]) {
      for (const sz of [-1.98, 1.98]) {
        liftDeck.addCylinder(sx, 0.22, sz, 0.09, 0.11, 0.16, 6, p.beaconStrobe);
      }
    }

    // Chunky Ironbloom Rivet-Hind twin-ducted-rotor armored VTOL resting on liftDeck
    const workAir = new MeshBuilder();
    workAir.addBeveledBox(0, 0.42, 0.1, 0.92, 0.62, 2.15, 0.12, p.gunmetal);
    workAir.addBeveledBox(0, 0.38, 1.12, 0.68, 0.42, 0.56, 0.08, p.furnaceGlow);
    workAir.addBox(0, 0.76, -0.15, 0.72, 0.16, 1.35, p.vermilion);
    // Twin stub wings + ducted tilt-rotor shrouds
    workAir.addBox(0, 0.54, 0.08, 2.65, 0.14, 0.68, p.darkIron);
    for (const sx of [-1.35, 1.35]) {
      workAir.addCylinder(sx, 0.56, 0.08, 0.54, 0.54, 0.18, 10, p.deepSteel);
      workAir.addCylinder(sx, 0.57, 0.08, 0.42, 0.42, 0.19, 10, p.recess);
      workAir.addCylinder(sx, 0.58, 0.08, 0.12, 0.12, 0.24, 6, p.ochre);
      workAir.addBox(sx, 0.62, 0.08, 0.82, 0.04, 0.1, p.chalk);
      workAir.addBox(sx, 0.62, 0.08, 0.1, 0.04, 0.82, p.chalk);
    }
    // Tail boom & twin vertical stabilizers
    workAir.addBox(0, 0.54, -1.35, 0.34, 0.32, 0.95, p.gunmetal);
    workAir.addBox(-0.42, 0.82, -1.68, 0.08, 0.58, 0.42, p.vermilion);
    workAir.addBox(0.42, 0.82, -1.68, 0.08, 0.58, 0.42, p.vermilion);

    // Twin articulated ochre refueling/maintenance umbilical arms at rear edge
    const umbilicalL = new MeshBuilder();
    addArticulatedArm(umbilicalL, 0, 0, 0, 0.82, 0.88, 0.13, p.ochre, p.deepSteel, p.amberLamp);

    const umbilicalR = new MeshBuilder();
    addArticulatedArm(umbilicalR, 0, 0, 0, 0.82, 0.88, 0.13, p.ochre, p.deepSteel, p.amberLamp);

    // Rotating ATC radar dish atop right control tower
    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.18, 0, 0.18, 0.22, 0.36, 8, p.deepSteel);
    radar.addPrism(0, 0.62, 0.12, 8, 0.64, 0.18, 0.24, { ...p.chalk, rot: [0.88, 0, 0] });
    radar.addCylinder(0, 0.72, 0.36, 0.05, 0.05, 0.28, 6, p.furnaceGlow);

    return makeNativeModel(
      'helipad',
      {
        body: makePart(body),
        liftDeck: makePart(liftDeck, [-0.85, y0 + 1.56, 0.15]),
        workAir: makePart(workAir, [0, 0.2, 0], 'liftDeck'),
        umbilicalL: makePart(umbilicalL, [-2.15, y0 + 1.72, -1.95]),
        umbilicalR: makePart(umbilicalR, [0.45, y0 + 1.72, -1.95]),
        radar: makePart(radar, [2.36, y0 + 3.36, -0.15]),
      },
      { w: 4, h: 3, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 11. repairbay (4x3): Union Crane-Depot (6 visible rooftop micro-repair drones!)
   * Reference: `docs/art-references/buildings/ironbloom/05_factory_and_bays.png` (bottom-right)
   * ------------------------------------------------------------------------*/
  const repairbay = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 4, 3, p);

    // U-shaped armored union depot walls flanking central vehicle service pit
    addSlopedBunker(body, -2.85, y0, -0.35, 1.85, 4.45, 1.82, 0.86, p.gunmetal, p.darkIron, p.deepSteel);
    addSlopedBunker(body, 2.85, y0, -0.35, 1.85, 4.45, 1.82, 0.86, p.gunmetal, p.darkIron, p.deepSteel);
    addSlopedBunker(body, 0, y0, -2.05, 7.15, 1.45, 1.98, 0.88, p.gunmetal, p.darkIron, p.deepSteel);
    addWindowBank(body, 0, y0 + 1.25, -1.28, 3.6, 0.32, 0.14, 5, p.recess, p.furnaceGlow, 'x');
    addButtressRibs(body, 0, y0, -2.78, 6.2, 0.22, 1.88, 6, 'x', p.deepSteel, p.vermilion);

    // Recessed vehicle inspection & repair pit + front drive-in ramp
    body.addBox(0, y0 + 0.04, 0.45, 3.45, 0.08, 2.85, p.asphalt);
    body.addBox(0, y0 + 0.06, 0.45, 1.55, 0.06, 2.15, p.recess);
    addHazardStripes(body, 0, y0 + 0.06, 1.95, 3.45, 0.06, 0.22, 10, 'x', p.ochre, p.recess);
    addDockRamp(body, 0, y0, 2.48, 3.45, 0.78, p.asphalt, p.ochre, p.rolloutStrobe, '+z');

    // Overhead ochre gantry rails framing the service bay
    addGantryFrame(body, 0, y0, 0.45, 4.15, 3.25, 2.65, 0.18, p.ochre, p.deepSteel);

    // 6 rooftop circular micro-drone docking pads (3 along rear wall, 3 along wing roofs)
    const droneCoords: Array<[number, number, number]> = [
      [-2.35, y0 + 2.12, -2.05],
      [0.0, y0 + 2.12, -2.05],
      [2.35, y0 + 2.12, -2.05],
      [-2.85, y0 + 1.96, 0.15],
      [-2.85, y0 + 1.96, 1.35],
      [2.85, y0 + 1.96, 0.75],
    ];
    for (const [dx, dy, dz] of droneCoords) {
      body.addCylinder(dx, dy - 0.04, dz, 0.56, 0.62, 0.1, 8, p.darkIron);
      body.addCylinder(dx, dy + 0.02, dz, 0.44, 0.44, 0.04, 8, p.ochre);
    }

    // Swiveling overhead crane trolley boom over the service pit
    const crane = new MeshBuilder();
    crane.addBeveledBox(0, 0.12, 0, 3.95, 0.28, 0.48, 0.03, p.ochre);
    crane.addBox(0, -0.18, 0, 0.72, 0.28, 0.52, p.darkIron);
    crane.addCylinder(0, -0.62, 0, 0.04, 0.04, 0.76, 6, p.deepSteel);
    crane.addBox(0, -1.0, 0, 0.34, 0.2, 0.24, p.vermilion);

    // Sparking overhead drone-fabricator printer head
    const fabPrinter = new MeshBuilder();
    fabPrinter.addBeveledBox(0, 0.18, 0, 0.68, 0.32, 0.68, 0.04, p.darkIron);
    fabPrinter.addCylinder(0, -0.16, 0, 0.12, 0.22, 0.38, 6, p.ochre);
    fabPrinter.addCone(0, -0.44, 0, 0.12, 0.24, 6, { ...p.arcSpark, rot: [Math.PI, 0, 0] });

    // 6 distinct docked vermilion/ochre micro-repair drones (`droneSlot0`..`droneSlot5`)
    const parts: Record<string, ModelPart<CpuMesh>> = {
      body: makePart(body),
      crane: makePart(crane, [0, y0 + 2.68, 0.45]),
      fabPrinter: makePart(fabPrinter, [0, y0 + 2.12, -0.55]),
    };
    for (let i = 0; i < droneCoords.length; i++) {
      const [dx, dy, dz] = droneCoords[i];
      const dm = new MeshBuilder();
      addMicroDroneMesh(dm, 0, 0.04, 0, 1.35, p.vermilion, p.deepSteel, p.amberLamp);
      parts[`droneSlot${i}`] = makePart(dm, [dx, dy, dz]);
    }

    return makeNativeModel('repairbay', parts, { w: 4, h: 3, faction: 'ironbloom' });
  })();

  /* --------------------------------------------------------------------------
   * 12. launchpad (4x4): Blast-Trench Launchpad (EXACT LAUNCHPAD_STACK coordinates!)
   * Reference: `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (left)
   * ------------------------------------------------------------------------*/
  const launchpad = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 4, 4, p);

    // Sunken glowing blast flame trench & octagonal orbital launch mount (top = LAUNCHPAD_STACK.mountY = 0.56)
    const mountTop = LAUNCHPAD_STACK.mountY;
    body.addPrism(0, (y0 + mountTop) * 0.5, 0, 8, 1.98, 2.35, mountTop - y0, p.darkIron);
    body.addCylinder(0, mountTop - 0.06, 0, 1.32, 1.38, 0.1, 12, p.recess);
    addHoloRingAssembly(body, 1.54, 8, 0.2, 0.1, p.furnaceGlow, mountTop - 0.04);
    // 4 heavy hold-down clamp shoes around rocket mount perimeter (clear of booster center radius 1.15)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBeveledBox(Math.cos(a) * 1.62, mountTop + 0.14, Math.sin(a) * 1.62, 0.38, 0.34, 0.38, 0.04, p.ochre);
    }

    // Angled heavy steel flame deflectors flanking the trench (+Z and +X)
    body.addBeveledBox(0, y0 + 0.42, 2.68, 2.95, 0.52, 0.88, 0.05, { ...p.deepSteel, rot: [-0.42, 0, 0] });
    body.addBeveledBox(2.68, y0 + 0.42, 0, 0.88, 0.52, 2.95, 0.05, { ...p.deepSteel, rot: [0, 0, 0.42] });
    addHazardStripes(body, 0, y0 + 0.06, 3.45, 3.2, 0.06, 0.22, 10, 'x', p.ochre, p.recess);

    // Towering Mechazilla steel lattice catch tower at (0, y0, -2.35) rising to y0 + 8.55
    addTrussTower(body, 0, y0, -2.35, 1.24, 1.12, 8.55, p.deepSteel, p.gunmetal);
    for (let tier = 0; tier < 7; tier++) {
      body.addBeveledBox(
        0,
        y0 + 0.85 + tier * 1.22,
        -2.35,
        1.38,
        0.22,
        1.24,
        0.04,
        tier % 2 === 0 ? p.vermilion : p.ochre
      );
    }
    // Tower base blast bunker & lightning mast
    body.addBeveledBox(0, y0 + 0.45, -2.35, 1.68, 0.9, 1.48, 0.05, p.darkIron);
    body.addBox(0, y0 + 0.45, -1.58, 0.72, 0.52, 0.08, p.furnaceGlow);

    // Left auxiliary umbilical service mast (-1.78, -1.25) & armored launch control bunker
    addTrussTower(body, -1.85, y0, -1.35, 0.58, 0.58, 4.15, p.gunmetal, p.ochre);
    body.addBeveledBox(-2.45, y0 + 0.62, 2.45, 2.05, 1.24, 1.45, 0.06, p.darkIron);
    addWindowBank(body, -2.45, y0 + 0.82, 1.7, 1.45, 0.24, 0.1, 4, p.recess, p.furnaceGlow, 'x');

    // Right cryogenic chalk propellant tanks with vermilion collars + heavy feed conduits
    for (const cz of [-2.45, -0.95]) {
      body.addCylinder(2.65, y0 + 0.98, cz, 0.62, 0.62, 1.56, 10, p.chalk);
      body.addCylinder(2.65, y0 + 1.82, cz, 0.42, 0.62, 0.28, 10, p.chalk);
      body.addCylinder(2.65, y0 + 0.98, cz, 0.68, 0.68, 0.24, 10, p.vermilion);
    }
    addPipeRun(
      body,
      [
        [2.65, y0 + 0.45, -1.7],
        [1.75, y0 + 0.45, -1.7],
        [1.45, y0 + 0.45, -0.45],
      ],
      0.11,
      p.chalk,
      p.vermilion
    );

    // Articulated Mechazilla carriage & hydraulic chopstick catch arms (exact LAUNCHPAD_STACK pivot!)
    const catchCarriage = new MeshBuilder();
    catchCarriage.addBeveledBox(0, 0, -0.1, 1.46, 0.56, 0.74, 0.05, p.darkIron);
    catchCarriage.addBox(0, 0, 0.24, 1.38, 0.26, 0.24, p.ochre);

    const chopstickL = new MeshBuilder();
    chopstickL.addBeveledBox(0, 0, 1.12, 0.26, 0.34, 2.35, 0.04, p.ochre);
    chopstickL.addBox(0.1, 0.04, 1.15, 0.12, 0.22, 2.05, p.vermilion);

    const chopstickR = new MeshBuilder();
    chopstickR.addBeveledBox(0, 0, 1.12, 0.26, 0.34, 2.35, 0.04, p.ochre);
    chopstickR.addBox(-0.1, 0.04, 1.15, 0.12, 0.22, 2.05, p.vermilion);

    // Active-build circular orbital weldRing framing the rocket stack during `building_rocket`
    const weldRing = new MeshBuilder();
    addHoloRingAssembly(weldRing, 1.18, 12, 0.14, 0.24, p.ochre, 0);
    addHoloRingAssembly(weldRing, 1.02, 12, 0.08, 0.1, p.arcSpark, 0);

    // Top Mechazilla ochre truss jib payloadCrane for loading Starshield satellites (`building_sat`)
    const payloadCrane = new MeshBuilder();
    payloadCrane.addBeveledBox(0, 0.28, 0, 0.85, 0.52, 0.85, 0.04, p.ochre);
    payloadCrane.addBeveledBox(0, 0.56, 1.15, 0.36, 0.34, 3.15, 0.03, p.ochre);
    payloadCrane.addBox(0, 0.56, -0.78, 0.62, 0.42, 0.72, p.vermilion);
    payloadCrane.addCylinder(0, -0.15, 2.35, 0.04, 0.04, 1.15, 6, p.deepSteel);
    payloadCrane.addBox(0, -0.72, 2.35, 0.42, 0.24, 0.42, p.amberLamp);

    // Retractable armored umbilicalArm extending from left service mast toward stack
    const umbilicalArm = new MeshBuilder();
    umbilicalArm.addBeveledBox(0.65, 0, 0.42, 1.45, 0.22, 0.24, 0.03, { ...p.gunmetal, rot: [0, -0.58, 0] });
    umbilicalArm.addBox(1.18, 0, 0.78, 0.24, 0.28, 0.28, p.ochre);

    return makeNativeModel(
      'launchpad',
      {
        body: makePart(body),
        catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
        chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage'),
        chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage'),
        weldRing: makePart(weldRing, [0, mountTop + 0.16, 0]),
        payloadCrane: makePart(payloadCrane, [0, y0 + 8.62, -2.35]),
        umbilicalArm: makePart(umbilicalArm, [-1.68, y0 + 2.85, -1.28]),
      },
      { w: 4, h: 4, faction: 'ironbloom' }
    );
  })();

  return { factory, droidbay, helipad, repairbay, launchpad };
}
