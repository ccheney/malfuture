/**
 * Rustborn Nomads (`rustborn`) Production & Orbital Launch Structures (5 buildings):
 *   - `factory` (`5x3`): Diesel War-Garage (3-stage articulated assembly bay + V12 diesel roof engine)
 *   - `droidbay` (`3x4`): Junk-Forge Barracks (shipping containers + arched coal hearth + muster bay)
 *   - `helipad` (`4x3`): Rotor-Scrap Pad (scissor-lift deck + twin fuel pumps + lattice control tower)
 *   - `repairbay` (`4x3`): Grease-Pit Crane Yard (overhead hoist gantry + grease pit + 6 docked repair drones)
 *   - `launchpad` (`4x4`): Scrap-Gantry Launchpad (exact `LAUNCHPAD_STACK` mount & Mechazilla catch arms)
 *
 * Authoritative Google Nano Banana 3 references:
 *   - `docs/art-references/buildings/rustborn/01_style_anchor.png`
 *   - `docs/art-references/buildings/rustborn/05_factory_and_bays.png`
 *   - `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png`
 */

import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addArticulatedArm,
  addFlangedStack,
  addGantryFrame,
  addHoloRingAssembly,
  addMicroDroneMesh,
  addPipeRun,
  addRibbedArch,
  addTrussTower,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  RUSTBORN_FACTION,
  addFuelDrumCluster,
  addRustbornApron,
  addRustbornHazard,
  addScrapAwning,
  addScrapJibCrane,
  addShippingContainer,
  addSpotlight,
  addTireStack,
  addV12DieselBlock,
  type RustbornPalette,
} from './palette.js';

/**
 * `factory` (5x3): Diesel War-Garage — curved cutaway Quonset arch, exposed V12 diesel engine,
 * traversing `gantryBridge` (`weldArmL`/`weldArmR`), `workUnit`, sliding `bayDoorL`/`bayDoorR`, `rolloutStrobe`.
 * Reference: `docs/art-references/buildings/rustborn/05_factory_and_bays.png` (top-left).
 */
function buildFactory(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 5, 3, P);

  // Interior workshop floor & front dual steel rollout rails along +Z
  body.addBox(0, y0 + 0.04, 0, 5.2, 0.08, 4.8, P.oiledSteel);
  for (const rx of [-0.72, 0.72]) {
    body.addBox(rx, y0 + 0.08, 2.38, 0.14, 0.08, 1.05, P.corrugatedTin);
  }
  addRustbornHazard(body, 0, y0 + 0.07, 2.75, 2.9, 0.08, 0.24, 8, 'x', P);

  // Heavy Quonset arched corrugated hangar frame (front portal, rear shell, open cutaway center!)
  addRibbedArch(body, 0, y0, 1.98, 5.4, 2.65, 0.34, P.rustPlate, P.dieselEmber);
  addRibbedArch(body, 0, y0, -1.85, 5.4, 2.65, 0.36, P.rustPlate);
  addRibbedArch(body, 0, y0, -0.95, 5.4, 2.65, 0.28, P.rustOrange);
  // Rear enclosed vault roof panels & flank walls leaving top-center open for gantry visibility
  body.addBeveledBox(0, y0 + 1.25, -2.08, 5.2, 2.42, 0.36, 0.05, P.burntIron);
  body.addBeveledBox(-2.65, y0 + 0.92, 0.05, 0.42, 1.82, 4.18, 0.05, P.rustPlate);
  body.addBeveledBox(2.65, y0 + 0.92, 0.05, 0.42, 1.82, 4.18, 0.05, P.rustPlate);
  // Front upper transom lintel above sliding blast doors
  body.addBeveledBox(0, y0 + 2.12, 2.02, 3.85, 0.56, 0.38, 0.05, P.rustOrange);
  body.addBox(0, y0 + 1.84, 2.22, 3.1, 0.16, 0.1, P.burntIron);
  // Longitudinal steel gantry tracks mounted inside hangar side walls
  for (const sx of [-2.35, 2.35]) {
    body.addBox(sx, y0 + 1.86, 0.0, 0.22, 0.2, 3.65, P.hazardAmber);
  }

  // Massive exposed V12 diesel supercharger engine perched on the rear hangar crown
  addV12DieselBlock(body, 0.0, y0 + 2.48, -1.42, 1.08, P, 'x');
  addFlangedStack(body, -1.78, y0 + 2.15, -1.78, 0.16, 0.22, 1.48, P.burntIron, P.scrapIron, P.dieselEmber);
  addFlangedStack(body, 1.78, y0 + 2.15, -1.78, 0.16, 0.22, 1.56, P.burntIron, P.scrapIron, P.dieselEmber);

  // Left side compressed-air reservoir tank, workbenches & spare tires
  body.addCylinder(-3.65, y0 + 0.68, 0.95, 0.52, 0.52, 1.85, 10, { ...P.scrapIron, axis: 'z' });
  body.addCylinder(-3.65, y0 + 0.68, 0.95, 0.57, 0.57, 0.1, 10, { ...P.rustPlate, axis: 'z' });
  addPipeRun(
    body,
    [
      [-3.65, y0 + 1.18, 0.45],
      [-2.85, y0 + 1.48, 0.45],
    ],
    0.1,
    P.corrugatedTin,
    P.weldedBrass
  );
  addTireStack(body, -3.72, y0, 2.15, P);
  addFuelDrumCluster(body, -3.78, y0, -1.35, P, 3);

  // Right side tarp shade awning, scrap workbench & fuel drums
  addScrapAwning(body, 3.72, y0, 0.55, 1.68, 1.38, 2.35, P, P.tarpCanvas, 1);
  body.addBeveledBox(3.55, y0 + 0.42, 0.45, 0.85, 0.72, 1.25, 0.04, P.burntIron);
  addFuelDrumCluster(body, 3.85, y0, -1.35, P, 3);
  addTireStack(body, 3.65, y0, 2.15, P);

  // Overhead traversing A-frame hoist bridge (`gantryBridge`, parent of `weldArmL`/`weldArmR`)
  const gantryBridge = new MeshBuilder();
  gantryBridge.addBeveledBox(0, 0, 0, 4.88, 0.28, 0.38, 0.03, P.hazardAmber);
  gantryBridge.addBox(0, 0.18, 0, 4.72, 0.12, 0.16, P.burntIron);
  gantryBridge.addBeveledBox(0, -0.22, 0, 0.78, 0.24, 0.46, 0.03, P.oiledSteel);
  gantryBridge.addCylinder(0, -0.45, 0, 0.04, 0.04, 0.36, 6, P.sootIron);

  // Articulated sparking torch weld arms hanging from gantryBridge
  const weldArmL = new MeshBuilder();
  addArticulatedArm(weldArmL, 0, 0, 0, 0.62, 0.58, 0.11, P.rustOrange, P.burntIron, P.weldArc);

  const weldArmR = new MeshBuilder();
  addArticulatedArm(weldArmR, 0, 0, 0, 0.62, 0.58, 0.11, P.rustOrange, P.burntIron, P.weldArc);

  // Vehicle hull under fabrication (`workUnit` — Wasteland War-Rig chassis!)
  const workUnit = new MeshBuilder();
  workUnit.addBeveledBox(0, 0.44, 0, 1.48, 0.56, 2.28, 0.06, P.rustOrange);
  workUnit.addBeveledBox(0, 0.86, -0.18, 1.18, 0.42, 1.12, 0.05, P.scrapIron);
  workUnit.addBox(0, 0.88, 0.4, 0.84, 0.22, 0.08, P.weldArc);
  for (const sx of [-0.78, 0.78]) {
    for (const sz of [-0.74, 0.74]) {
      workUnit.addCylinder(sx, 0.28, sz, 0.28, 0.28, 0.24, 8, { ...P.sootIron, axis: 'x' });
    }
  }
  workUnit.addBox(0, 0.54, 1.18, 1.38, 0.22, 0.14, P.hazardAmber);

  // Double sliding corrugated blast doors (`bayDoorL` slides -X, `bayDoorR` slides +X)
  const bayDoorL = new MeshBuilder();
  bayDoorL.addBeveledBox(0, 0, 0, 1.46, 1.68, 0.18, 0.03, P.corrugatedTin);
  addRustbornHazard(bayDoorL, 0, -0.32, 0.1, 1.34, 0.26, 0.06, 4, 'x', P);

  const bayDoorR = new MeshBuilder();
  bayDoorR.addBeveledBox(0, 0, 0, 1.46, 1.68, 0.18, 0.03, P.corrugatedTin);
  addRustbornHazard(bayDoorR, 0, -0.32, 0.1, 1.34, 0.26, 0.06, 4, 'x', P);

  // Rollout strobe beacon above bay portal
  const rolloutStrobe = new MeshBuilder();
  rolloutStrobe.addCylinder(0, 0.1, 0, 0.18, 0.22, 0.22, 8, P.strobeAmber);

  return makeNativeModel(
    'factory',
    {
      body: makePart(body),
      gantryBridge: makePart(gantryBridge, [0, y0 + 1.98, 0.0]),
      weldArmL: makePart(weldArmL, [-1.32, -0.1, 0.05], 'gantryBridge'),
      weldArmR: makePart(weldArmR, [1.32, -0.1, 0.05], 'gantryBridge'),
      workUnit: makePart(workUnit, [0, y0 + 0.08, 0.1]),
      bayDoorL: makePart(bayDoorL, [-0.74, y0 + 0.92, 2.02]),
      bayDoorR: makePart(bayDoorR, [0.74, y0 + 0.92, 2.02]),
      rolloutStrobe: makePart(rolloutStrobe, [0, y0 + 2.48, 2.12]),
    },
    {
      w: 5,
      h: 3,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [
        [-1.78, y0 + 3.68, -1.78],
        [1.78, y0 + 3.76, -1.78],
      ],
    }
  );
}

/**
 * `droidbay` (3x4): Junk-Forge Barracks — stacked shipping containers, central glowing forge chimney,
 * catwalk & radio tower, muster pad (`podLift`, `fabArmL`/`fabArmR`, `workDroid`, `musterGate`).
 * Reference: `docs/art-references/buildings/rustborn/05_factory_and_bays.png` (top-right).
 */
function buildDroidBay(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 3, 4, P);

  // Left stacked shipping containers (bunk & armor workshop)
  addShippingContainer(body, -1.65, y0, -1.35, 1.95, 1.15, 2.45, P, P.rustOrange, 5);
  addShippingContainer(body, -1.65, y0 + 1.16, -1.55, 1.85, 1.12, 2.05, P, P.rustPlate, 4);

  // Right elevated shipping container command barracks + steel catwalk & exterior stairs
  body.addBeveledBox(1.55, y0 + 0.62, -1.82, 2.15, 1.24, 2.18, 0.05, P.scrapIron);
  addShippingContainer(body, 1.55, y0 + 1.26, -1.85, 2.12, 1.18, 1.95, P, P.rustOrange, 4);
  // Connecting catwalk bridge & right-side stair ramp
  body.addBox(0.0, y0 + 1.28, -1.55, 1.95, 0.12, 0.85, P.corrugatedTin);
  body.addBox(2.25, y0 + 0.66, -0.05, 0.56, 0.14, 1.85, { ...P.burntIron, rot: [0.62, 0, 0] });

  // Central riveted Junk-Forge hearth + tall brick-and-iron furnace chimney
  body.addBeveledBox(-0.15, y0 + 0.82, -0.68, 1.62, 1.62, 1.56, 0.06, P.scrapIron);
  body.addBox(-0.15, y0 + 0.56, 0.12, 0.96, 0.84, 0.18, P.burntIron);
  body.addBox(-0.15, y0 + 0.52, 0.18, 0.74, 0.62, 0.12, P.dieselEmber);
  body.addBox(-0.15, y0 + 0.42, 0.23, 0.5, 0.34, 0.08, P.weldArc);
  addFlangedStack(body, -0.15, y0 + 1.62, -0.78, 0.24, 0.36, 2.15, P.rustPlate, P.burntIron, P.dieselEmber);

  // Rooftop radio lattice mast & dish atop right barracks container
  addTrussTower(body, 1.25, y0 + 2.46, -2.15, 0.52, 0.52, 1.48, P.oiledSteel, P.burntIron);
  body.addPrism(2.1, y0 + 2.75, -1.45, 8, 0.38, 0.1, 0.18, { ...P.chalkStencil, rot: [0.9, -0.4, 0] });

  // Front muster courtyard perimeter hazard striping & overhead gantry portal
  addRustbornHazard(body, 0, y0 + 0.04, 2.95, 3.6, 0.07, 0.26, 8, 'x', P);
  addRustbornHazard(body, -1.82, y0 + 0.04, 1.68, 2.4, 0.07, 0.22, 6, 'z', P);
  addRustbornHazard(body, 1.82, y0 + 0.04, 1.68, 2.4, 0.07, 0.22, 6, 'z', P);
  addGantryFrame(body, 0, y0, 1.65, 3.5, 1.85, 1.92, 0.16, P.burntIron, P.hazardAmber);
  addFuelDrumCluster(body, -2.35, y0, 0.55, P, 2);

  // Hydraulic assembly lift pad (`podLift`)
  const podLift = new MeshBuilder();
  podLift.addBeveledBox(0, 0.12, 0, 1.92, 0.22, 1.72, 0.04, P.corrugatedTin);
  podLift.addCylinder(0, -0.24, 0, 0.26, 0.28, 0.52, 8, P.oiledSteel);

  // Articulated fabrication/riveting arms (`fabArmL`, `fabArmR`)
  const fabArmL = new MeshBuilder();
  addArticulatedArm(fabArmL, 0, 0, 0, 0.55, 0.52, 0.09, P.hazardAmber, P.burntIron, P.weldArc);

  const fabArmR = new MeshBuilder();
  addArticulatedArm(fabArmR, 0, 0, 0, 0.55, 0.52, 0.09, P.hazardAmber, P.burntIron, P.weldArc);

  // Scrapjack combat droid / tracked rig under assembly (`workDroid`)
  const workDroid = new MeshBuilder();
  workDroid.addTrackAssembly(-0.34, 0.18, 0, 0.85, 0.24, 0.2, {
    beltColor: P.sootIron.color,
    frameColor: P.burntIron.color,
    fenderColor: P.rustPlate.color,
  });
  workDroid.addTrackAssembly(0.34, 0.18, 0, 0.85, 0.24, 0.2, {
    beltColor: P.sootIron.color,
    frameColor: P.burntIron.color,
    fenderColor: P.rustPlate.color,
  });
  workDroid.addBeveledBox(0, 0.56, 0, 0.64, 0.52, 0.56, 0.05, P.rustOrange);
  workDroid.addBeveledBox(0, 0.96, 0.04, 0.44, 0.34, 0.42, 0.04, P.corrugatedTin);
  workDroid.addBox(0, 0.98, 0.26, 0.28, 0.1, 0.06, P.weldArc);

  // Overhead muster shutter bar (`musterGate` rolls upward during Stage 3 rollout)
  const musterGate = new MeshBuilder();
  musterGate.addBeveledBox(0, 0, 0, 3.1, 1.38, 0.16, 0.03, P.scrapIron);
  addRustbornHazard(musterGate, 0, -0.45, 0.1, 2.95, 0.22, 0.06, 8, 'x', P);

  return makeNativeModel(
    'droidbay',
    {
      body: makePart(body),
      podLift: makePart(podLift, [0, y0 + 0.12, 1.65]),
      fabArmL: makePart(fabArmL, [-1.45, y0 + 1.35, 1.35]),
      fabArmR: makePart(fabArmR, [1.45, y0 + 1.35, 1.35]),
      workDroid: makePart(workDroid, [0, y0 + 0.24, 1.65]),
      musterGate: makePart(musterGate, [0, y0 + 0.82, 2.58]),
    },
    {
      w: 3,
      h: 4,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [[-0.15, y0 + 3.82, -0.78]],
    }
  );
}

/**
 * `helipad` (4x3): Rotor-Scrap Pad — bolted VTOL landing deck, recessed scissor-lift (`liftDeck` + `workAir`),
 * twin retro fuel pumps (`umbilicalL`/`umbilicalR`), and lattice flight control tower (`radar`).
 * Reference: `docs/art-references/buildings/rustborn/05_factory_and_bays.png` (bottom-left).
 */
function buildHelipad(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 4, 3, P);

  // Recessed central hydraulic lift pit frame + hazard perimeter stripes
  body.addBeveledBox(-0.65, y0 + 0.08, 0.15, 2.85, 0.16, 2.85, 0.04, P.sootIron);
  addRustbornHazard(body, -0.65, y0 + 0.14, 1.65, 2.95, 0.1, 0.22, 8, 'x', P);
  addRustbornHazard(body, -0.65, y0 + 0.14, -1.35, 2.95, 0.1, 0.22, 8, 'x', P);
  addRustbornHazard(body, -0.65, y0 + 0.06, 2.65, 3.8, 0.08, 0.24, 10, 'x', P);

  // Left-side twin retro diesel fuel pump stations + drums
  for (const [px, pz] of [
    [-3.05, 0.95],
    [-2.85, -1.35],
  ] as const) {
    body.addBeveledBox(px, y0 + 0.56, pz, 0.68, 1.12, 0.62, 0.04, P.rustOrange);
    body.addBox(px + 0.35, y0 + 0.72, pz, 0.06, 0.34, 0.36, P.chalkStencil);
    body.addCylinder(px, y0 + 1.2, pz, 0.12, 0.14, 0.16, 8, P.strobeEmber);
  }
  addFuelDrumCluster(body, -3.15, y0, -0.2, P, 2);

  // Right-side tall lattice flight control tower + glowing amber observation cab + stairs
  addTrussTower(body, 2.55, y0, -0.45, 1.65, 1.65, 2.15, P.rustPlate, P.burntIron);
  body.addBeveledBox(2.55, y0 + 2.68, -0.45, 2.08, 1.02, 2.08, 0.06, P.scrapIron);
  addWindowBank(body, 2.55, y0 + 2.74, 0.61, 1.72, 0.42, 0.08, 4, P.sootIron, P.weldArc, 'x');
  addWindowBank(body, 1.49, y0 + 2.74, -0.45, 0.08, 0.42, 1.72, 4, P.sootIron, P.weldArc, 'z');
  body.addBeveledBox(2.55, y0 + 3.26, -0.45, 2.28, 0.16, 2.28, 0.04, P.burntIron);
  // Exterior steel stairway ascending tower side
  body.addBox(2.55, y0 + 1.05, 0.85, 0.58, 0.14, 2.35, { ...P.oiledSteel, rot: [-0.74, 0, 0] });
  // Deck perimeter spotlights
  addSpotlight(body, 0.95, y0, 2.25, 0.68, P);
  addSpotlight(body, -3.25, y0, 2.25, 0.68, P);

  // Hydraulic scissor-lift flight platform (`liftDeck`, parent of `workAir`)
  const liftDeck = new MeshBuilder();
  liftDeck.addBeveledBox(0, 0.14, 0, 2.45, 0.24, 2.45, 0.04, P.corrugatedTin);
  addRustbornHazard(liftDeck, 0, 0.14, 1.24, 2.4, 0.18, 0.06, 8, 'x', P);
  addRustbornHazard(liftDeck, 0, 0.14, -1.24, 2.4, 0.18, 0.06, 8, 'x', P);
  // X-scissor hydraulic struts under the platform
  for (const sx of [-0.85, 0.85]) {
    liftDeck.addPipe(
      [
        [sx, -0.52, -0.78],
        [sx, 0.04, 0.78],
      ],
      0.07,
      6,
      P.hazardAmber
    );
    liftDeck.addPipe(
      [
        [sx, -0.52, 0.78],
        [sx, 0.04, -0.78],
      ],
      0.07,
      6,
      P.burntIron
    );
  }

  // Junk-Wasp Gyro gunship under fabrication (`workAir`, child of `liftDeck`)
  const workAir = new MeshBuilder();
  workAir.addBeveledBox(0, 0.48, 0, 0.92, 0.56, 1.78, 0.08, P.rustOrange);
  workAir.addBox(0, 0.54, 0.88, 0.62, 0.26, 0.16, P.weldArc);
  workAir.addBox(0, 0.52, -1.18, 0.22, 0.28, 0.86, P.rustPlate);
  // Twin side rotor booms + rotor hubs
  workAir.addBox(0, 0.58, -0.08, 2.25, 0.14, 0.34, P.scrapIron);
  for (const sx of [-1.06, 1.06]) {
    workAir.addCylinder(sx, 0.78, -0.08, 0.54, 0.54, 0.06, 10, P.corrugatedTin);
    workAir.addCylinder(sx, 0.82, -0.08, 0.16, 0.18, 0.16, 8, P.hazardAmber);
  }

  // Articulated fuel umbilical hose booms (`umbilicalL`, `umbilicalR`)
  const umbilicalL = new MeshBuilder();
  addArticulatedArm(umbilicalL, 0, 0, 0, 0.95, 0.82, 0.09, P.sootIron, P.rustPlate, P.dieselEmber);

  const umbilicalR = new MeshBuilder();
  addArticulatedArm(umbilicalR, 0, 0, 0, 0.95, 0.82, 0.09, P.sootIron, P.rustPlate, P.dieselEmber);

  // Rotating flight-control radar dish atop control tower (`radar`)
  const radar = new MeshBuilder();
  radar.addCylinder(0, 0.28, 0, 0.08, 0.12, 0.56, 6, P.oiledSteel);
  radar.addPrism(0, 0.62, 0.12, 8, 0.48, 0.12, 0.22, { ...P.chalkStencil, rot: [0.95, 0, 0] });
  radar.addCylinder(0, 0.96, 0, 0.04, 0.04, 0.45, 6, P.strobeEmber);

  return makeNativeModel(
    'helipad',
    {
      body: makePart(body),
      liftDeck: makePart(liftDeck, [-0.65, y0 + 0.48, 0.15]),
      workAir: makePart(workAir, [0, 0.26, 0], 'liftDeck'),
      umbilicalL: makePart(umbilicalL, [-2.75, y0 + 0.92, 0.95]),
      umbilicalR: makePart(umbilicalR, [-2.55, y0 + 0.92, -1.35]),
      radar: makePart(radar, [2.55, y0 + 3.34, -0.45]),
    },
    { w: 4, h: 3, faction: RUSTBORN_FACTION }
  );
}

/**
 * `repairbay` (4x3): Grease-Pit Crane Yard — heavy overhead hoist gantry spanning a recessed grease pit,
 * flanking canvas awnings, workshop jib `crane`, welding `fabPrinter`, and 6 visible docked `droneSlot0..5`!
 * Reference: `docs/art-references/buildings/rustborn/05_factory_and_bays.png` (bottom-right).
 */
function buildRepairBay(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 4, 3, P);

  // Recessed central mechanic grease pit with access ladder & hazard rim
  body.addBox(0.35, y0 + 0.03, 0.1, 2.65, 0.06, 1.38, P.sootIron);
  body.addBox(0.35, y0 + 0.08, 0.84, 2.78, 0.1, 0.14, P.burntIron);
  body.addBox(0.35, y0 + 0.08, -0.64, 2.78, 0.1, 0.14, P.burntIron);
  // Heavy 4-post overhead hoist girder frame spanning the yard (holding 6 docked repair drones!)
  addGantryFrame(body, 0.35, y0, 0.0, 4.45, 3.65, 2.38, 0.22, P.rustPlate, P.burntIron);
  // Twin interior longitudinal drone hoist rails
  for (const dz of [-0.95, 0.95]) {
    body.addBeveledBox(0.35, y0 + 2.34, dz, 4.35, 0.18, 0.22, 0.03, P.hazardAmber);
  }

  // Flanking canvas shade awnings, toolboxes, tires & fuel drums
  addScrapAwning(body, -2.85, y0, -1.05, 1.72, 1.48, 2.15, P, P.tarpCanvas, 1);
  addScrapAwning(body, 3.05, y0, 0.72, 1.48, 1.42, 2.15, P, P.tarpCanvas, 1);
  body.addBeveledBox(-2.95, y0 + 0.42, -0.95, 0.95, 0.76, 1.15, 0.04, P.rustOrange);
  addFuelDrumCluster(body, -3.05, y0, 1.45, P, 3);
  addTireStack(body, 2.92, y0, 2.05, P);
  addRustbornHazard(body, 0.35, y0 + 0.05, 2.58, 3.6, 0.08, 0.22, 8, 'x', P);

  // Left-front yellow hydraulic jib crane (`crane`)
  const crane = new MeshBuilder();
  addScrapJibCrane(crane, 0, 0, 0, 1.68, 1.65, P, 0.85, -0.45);

  // Overhead drone welder / fabricator trolley (`fabPrinter`)
  const fabPrinter = new MeshBuilder();
  fabPrinter.addBeveledBox(0, 0, 0, 0.72, 0.34, 0.62, 0.04, P.rustOrange);
  fabPrinter.addCylinder(0, -0.32, 0, 0.12, 0.18, 0.36, 6, P.weldArc);

  const parts: Record<string, ModelPart<CpuMesh>> = {
    body: makePart(body),
    crane: makePart(crane, [-2.45, y0 + 0.08, 1.25]),
    fabPrinter: makePart(fabPrinter, [-0.95, y0 + 2.18, -0.95]),
  };

  // 6 docked boxy welded amber Rustborn repair drones (`droneSlot0..5`) suspended along twin hoist rails!
  const slotCoords: ReadonlyArray<readonly [number, number]> = [
    [-0.85, -0.95],
    [0.35, -0.95],
    [1.55, -0.95],
    [-0.85, 0.95],
    [0.35, 0.95],
    [1.55, 0.95],
  ];
  for (let i = 0; i < slotCoords.length; i++) {
    const [sx, sz] = slotCoords[i];
    const drone = new MeshBuilder();
    // Overhead hoist cable + compact welded amber repair drone
    drone.addCylinder(0, 0.42, 0, 0.03, 0.03, 0.46, 6, P.sootIron);
    addMicroDroneMesh(drone, 0, 0, 0, 1.22, P.hazardAmber, P.scrapIron, P.weldArc);
    // Welded dual repair claw prongs
    drone.addBox(-0.18, -0.1, 0.24, 0.07, 0.18, 0.14, P.burntIron);
    drone.addBox(0.18, -0.1, 0.24, 0.07, 0.18, 0.14, P.burntIron);
    parts[`droneSlot${i}`] = makePart(drone, [sx, y0 + 1.65, sz]);
  }

  return makeNativeModel('repairbay', parts, { w: 4, h: 3, faction: RUSTBORN_FACTION });
}

/**
 * `launchpad` (4x4): Scrap-Gantry Launchpad — raised flame-trench deck, exact `LAUNCHPAD_STACK`
 * launch mount (`y = 0.56`), towering lattice Mechazilla mast + `catchCarriage`/`chopstickL`/`chopstickR`,
 * `weldRing`, `payloadCrane`, and `umbilicalArm`.
 * Reference: `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png` (left).
 */
function buildLaunchpad(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 4, 4, P);

  // Raised riveted launch deck with top strictly at `LAUNCHPAD_STACK.mountY` (0.56) so Starship sits flush!
  const mountH = LAUNCHPAD_STACK.mountY - y0; // 0.36
  body.addBeveledBox(0, y0 + mountH * 0.5, 0, 5.4, mountH, 5.4, 0.08, P.burntIron);
  // Central scorched flame-deflector pad collar + glowing diesel ignition ring at y = 0.56
  body.addCylinder(0, LAUNCHPAD_STACK.mountY - 0.02, 0, 1.52, 1.62, 0.06, 12, P.sootIron);
  addHoloRingAssembly(body, 1.68, 12, 0.12, 0.08, P.dieselEmber, LAUNCHPAD_STACK.mountY);
  // Perimeter hazard safety bars & flame deflector vents around deck edges
  addRustbornHazard(body, 0, LAUNCHPAD_STACK.mountY + 0.02, 2.38, 4.2, 0.08, 0.24, 10, 'x', P);
  addRustbornHazard(body, 0, LAUNCHPAD_STACK.mountY + 0.02, -2.38, 3.2, 0.08, 0.24, 8, 'x', P);
  for (const sx of [-2.4, 2.4]) {
    body.addBox(sx, y0 + 0.18, 2.88, 1.15, 0.32, 0.65, P.scrapIron);
    body.addBox(sx, y0 + 0.18, -2.88, 1.15, 0.32, 0.65, P.scrapIron);
  }

  // Towering Scrap-Gantry Mechazilla lattice crane mast centered at (0, y0, -2.65)
  addTrussTower(body, 0, y0, -2.65, 1.48, 1.38, 7.65, P.rustPlate, P.burntIron);
  // Vertical twin steel carriage guide rails facing the rocket (+Z side of mast at z = -2.02)
  for (const rx of [-0.46, 0.46]) {
    body.addBox(rx, y0 + 3.9, -1.96, 0.14, 7.45, 0.14, P.oiledSteel);
  }
  // Upper crane operator cab + counterweight lattice cross-boom at tower crown (clears rocket above y=7.6)
  body.addBeveledBox(0, y0 + 7.82, -2.65, 1.52, 0.68, 1.48, 0.05, P.hazardAmber);
  addWindowBank(body, 0, y0 + 7.84, -1.9, 1.05, 0.28, 0.06, 3, P.sootIron, P.weldArc, 'x');
  body.addBeveledBox(0, y0 + 8.02, -3.22, 0.72, 0.56, 0.92, 0.04, P.burntIron);
  body.addCylinder(0, y0 + 8.45, -2.65, 0.12, 0.16, 0.58, 6, P.strobeEmber);

  // Ground prop details: salvaged orange propellant container, fuel tanks & 4 corner floodlights
  addShippingContainer(body, -2.88, y0, 1.55, 1.38, 0.96, 2.15, P, P.rustOrange, 4);
  for (const dx of [2.68, 3.28]) {
    body.addCylinder(dx, y0 + 0.95, -2.35, 0.36, 0.36, 1.85, 8, P.hazardAmber);
    body.addCylinder(dx, y0 + 1.25, -2.35, 0.4, 0.4, 0.08, 8, P.burntIron);
  }
  addSpotlight(body, -3.25, y0, 3.15, 1.45, P);
  addSpotlight(body, 3.25, y0, 3.15, 1.45, P);
  addSpotlight(body, -3.25, y0, -3.15, 1.45, P);

  // Mechazilla catch carriage (exact `LAUNCHPAD_STACK.carriagePivotY = 1.42` at z = -2.05)
  const catchCarriage = new MeshBuilder();
  catchCarriage.addBeveledBox(0, 0, -0.06, 1.42, 0.56, 0.7, 0.05, P.burntIron);
  catchCarriage.addBox(0, 0, 0.26, 1.3, 0.24, 0.2, P.hazardAmber);
  catchCarriage.addBox(0, 0.22, -0.06, 1.46, 0.12, 0.62, P.rustPlate);

  // Left & Right heavy welded scrap-claw Mechazilla chopsticks (children of `catchCarriage`)
  const chopstickL = new MeshBuilder();
  chopstickL.addBeveledBox(0, 0, 1.12, 0.26, 0.36, 2.28, 0.04, P.hazardAmber);
  chopstickL.addBox(0.11, 0.04, 1.18, 0.1, 0.18, 2.02, P.burntIron);
  chopstickL.addBeveledBox(0.08, 0, 2.24, 0.32, 0.34, 0.22, 0.03, P.rustOrange);

  const chopstickR = new MeshBuilder();
  chopstickR.addBeveledBox(0, 0, 1.12, 0.26, 0.36, 2.28, 0.04, P.hazardAmber);
  chopstickR.addBox(-0.11, 0.04, 1.18, 0.1, 0.18, 2.02, P.burntIron);
  chopstickR.addBeveledBox(-0.08, 0, 2.24, 0.32, 0.34, 0.22, 0.03, P.rustOrange);

  // Chain-weld assembly ring climbing the rocket during `building_rocket` (`weldRing`)
  const weldRing = new MeshBuilder();
  addHoloRingAssembly(weldRing, 1.18, 10, 0.16, 0.24, P.hazardAmber, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    weldRing.addBox(Math.cos(a) * 1.0, 0, Math.sin(a) * 1.0, 0.24, 0.14, 0.14, {
      ...P.weldArc,
      rot: [0, -a, 0],
    });
  }

  // Deck-mounted payload crane swinging satellites into the stack during `building_sat` (`payloadCrane`)
  const payloadCrane = new MeshBuilder();
  addScrapJibCrane(payloadCrane, 0, 0, 0, 1.95, 2.45, P, -0.92, 0.32);

  // Retractable fuel/power umbilical boom on the tower (`umbilicalArm`)
  const umbilicalArm = new MeshBuilder();
  umbilicalArm.addPipe(
    [
      [0, 0, 0],
      [0.35, 0.12, 1.28],
    ],
    0.09,
    6,
    P.corrugatedTin
  );
  umbilicalArm.addBeveledBox(0.35, 0.12, 1.34, 0.24, 0.24, 0.26, 0.03, P.dieselEmber);

  return makeNativeModel(
    'launchpad',
    {
      body: makePart(body),
      catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
      chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage'),
      chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage'),
      weldRing: makePart(weldRing, [0, LAUNCHPAD_STACK.mountY + 0.12, 0]),
      payloadCrane: makePart(payloadCrane, [2.75, y0 + 0.36, 0.55]),
      umbilicalArm: makePart(umbilicalArm, [-0.55, y0 + 2.85, -2.0]),
    },
    { w: 4, h: 4, faction: RUSTBORN_FACTION }
  );
}

export function buildRustbornProduction(
  ctx: BuildingBuilderContext,
  P: RustbornPalette
): Record<string, ModelDef<CpuMesh>> {
  return {
    factory: buildFactory(ctx, P),
    droidbay: buildDroidBay(ctx, P),
    helipad: buildHelipad(ctx, P),
    repairbay: buildRepairBay(ctx, P),
    launchpad: buildLaunchpad(ctx, P),
  };
}
