/**
 * Aurelia Directorate (`aurelia`) Production & Orbital Launch structures (5 buildings):
 *   - `factory` (5x3): Orbital Fleet Hangar
 *   - `droidbay` (3x4): Vanguard Security Annex
 *   - `helipad` (4x3): Executive Flight Deck
 *   - `repairbay` (4x3): Aegis Drone Maintenance Bay
 *   - `launchpad` (4x4): Directorate Starport (exact `LAUNCHPAD_STACK` Mechazilla parity)
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/aurelia/01_style_anchor.png`
 *   - `docs/art-references/buildings/aurelia/05_factory_and_bays.png`
 *   - `docs/art-references/buildings/aurelia/07_orbital_tech_wonder.png`
 */

import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addArticulatedArm,
  addDockRamp,
  addHoloRingAssembly,
  addMicroDroneMesh,
  addPipeRun,
  addRibbedArch,
  addTrussTower,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  addAureliaHardlightHalo,
  addAureliaHexPad,
  addAureliaHoverChassis,
  addAureliaPad,
  addAureliaSteps,
  type AureliaPalette,
} from './palette.js';

function buildFactory(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 5, 3, P);

  // Sculpted twin pearl-white & gold curved aerospace hangar shells flanking central open fabrication trench (05_factory_and_bays.png)
  for (const sx of [-1, 1]) {
    // Main vaulted side hangar wing hull
    body.addBeveledBox(sx * 2.75, y0 + 1.05, -0.15, 2.35, 1.92, 4.95, 0.18, P.pearlBright);
    body.addBeveledBox(sx * 2.45, y0 + 2.08, -0.15, 1.95, 0.42, 4.55, 0.12, P.pearl);
    // Swept gold aerodynamic rib trim along outer flank
    body.addBox(sx * 3.92, y0 + 0.92, -0.15, 0.18, 0.34, 4.65, P.factionGold);
    body.addBox(sx * 3.45, y0 + 2.15, -0.15, 0.24, 0.16, 4.35, P.factionGold);
    // Recessed executive ribbon windows + faction team color stripe
    addWindowBank(body, sx * 3.92, y0 + 1.48, -0.15, 0.1, 0.32, 3.35, 6, P.navy, P.solarisGlow, 'z');
    body.addBeveledBox(sx * 2.95, y0 + 0.56, 2.32, 1.45, 0.96, 0.28, 0.06, P.factionPanel);
    body.addBox(sx * 1.65, y0 + 1.25, 2.35, 0.28, 2.15, 0.32, P.factionGold);
    // Inner gantry guide rail running along Z above the open central bay
    body.addBeveledBox(sx * 1.48, y0 + 2.32, -0.15, 0.26, 0.22, 4.55, 0.03, P.navy);
    body.addBox(sx * 1.48, y0 + 2.44, -0.15, 0.12, 0.06, 4.45, P.factionGold);
    // Flanking corner ATC watchtower turrets on rear/side corners
    body.addBeveledBox(sx * 4.25, y0 + 1.25, -2.05, 0.82, 2.35, 0.82, 0.06, P.silverPearl);
    body.addBeveledBox(sx * 4.25, y0 + 2.48, -2.05, 1.02, 0.42, 1.02, 0.05, P.navy);
    body.addBox(sx * 4.25, y0 + 2.5, -2.05, 1.06, 0.18, 1.06, P.solarisGlow);
    body.addBox(sx * 4.25, y0 + 2.74, -2.05, 1.04, 0.1, 1.04, P.factionGold);
  }
  // Rear vaulted connecting arch & armored bulkhead
  addRibbedArch(body, 0, y0 + 0.25, -2.35, 7.2, 2.75, 0.32, P.pearlBright, P.solarisSoft);
  body.addBeveledBox(0, y0 + 1.12, -2.42, 3.25, 2.1, 0.48, 0.08, P.navy);
  body.addBox(0, y0 + 1.32, -2.16, 2.35, 0.92, 0.08, P.solarisSoft);
  // Central illuminated rollout track & front exit dock ramp
  body.addBox(0, y0 + 0.06, 0.35, 2.65, 0.1, 4.75, P.navy);
  for (const sx of [-0.72, 0.72]) {
    body.addBox(sx, y0 + 0.12, 0.35, 0.14, 0.04, 4.65, P.solarisGlow);
  }
  addDockRamp(body, 0, y0, 2.62, 2.65, 0.56, P.silverPearl, P.factionGold, P.solarisGlow, '+z');

  // gantryBridge: executive golden hardlight printer bridge spanning X across open skylight (traverses tz)
  const gantryBridge = new MeshBuilder();
  gantryBridge.addBeveledBox(0, 0, 0, 3.25, 0.28, 0.52, 0.04, P.factionGold);
  gantryBridge.addBox(0, 0.18, 0, 3.15, 0.08, 0.24, P.pearlBright);
  gantryBridge.addBeveledBox(0, -0.18, 0, 0.76, 0.34, 0.62, 0.05, P.navy);
  gantryBridge.addBox(0, -0.36, 0, 0.54, 0.1, 0.42, P.solarisGlow);

  // weldArmL / weldArmR: articulated hardlight fabrication printer arms parented to gantryBridge
  const weldArmL = new MeshBuilder();
  addArticulatedArm(weldArmL, 0, 0, 0, 0.72, 0.68, 0.12, P.pearlBright, P.factionGold, P.solarisGlow);
  const weldArmR = new MeshBuilder();
  addArticulatedArm(weldArmR, 0, 0, 0, 0.72, 0.68, 0.12, P.pearlBright, P.factionGold, P.solarisGlow);

  // workUnit: sleek Aurelia Centurion hover-tank mid-fabrication on the illuminated bay track
  const workUnit = new MeshBuilder();
  addAureliaHoverChassis(workUnit, P);

  // bayDoorL / bayDoorR: split pearl-white & gold hangar blast doors sliding outward along X in Stage 3
  const bayDoorL = new MeshBuilder();
  bayDoorL.addBeveledBox(-0.68, y0 + 1.02, 2.28, 1.32, 1.88, 0.22, 0.04, P.pearl);
  bayDoorL.addBox(-0.18, y0 + 1.02, 2.38, 0.16, 1.72, 0.08, P.factionGold);
  bayDoorL.addBox(-0.68, y0 + 1.02, 2.38, 0.62, 0.18, 0.06, P.solarisGlow);

  const bayDoorR = new MeshBuilder();
  bayDoorR.addBeveledBox(0.68, y0 + 1.02, 2.28, 1.32, 1.88, 0.22, 0.04, P.pearl);
  bayDoorR.addBox(0.18, y0 + 1.02, 2.38, 0.16, 1.72, 0.08, P.factionGold);
  bayDoorR.addBox(0.68, y0 + 1.02, 2.38, 0.62, 0.18, 0.06, P.solarisGlow);

  // rolloutStrobe: pulsing exit warning beacons flanking the bay doors
  const rolloutStrobe = new MeshBuilder();
  for (const sx of [-1.52, 1.52]) {
    rolloutStrobe.addCylinder(sx, 0, 0, 0.16, 0.18, 0.24, 8, P.strobeWarn);
  }

  return makeNativeModel(
    'factory',
    {
      body: makePart(body),
      gantryBridge: makePart(gantryBridge, [0, y0 + 2.52, 0]),
      weldArmL: makePart(weldArmL, [-1.05, -0.12, 0], 'gantryBridge'),
      weldArmR: makePart(weldArmR, [1.05, -0.12, 0], 'gantryBridge'),
      workUnit: makePart(workUnit, [0, y0 + 0.12, 0.1]),
      bayDoorL: makePart(bayDoorL),
      bayDoorR: makePart(bayDoorR),
      rolloutStrobe: makePart(rolloutStrobe, [0, y0 + 2.24, 2.42]),
    },
    {
      w: 5,
      h: 3,
      faction: 'aurelia',
      smokeAnchors: [
        [-4.25, y0 + 2.86, -2.05],
        [4.25, y0 + 2.86, -2.05],
      ],
    }
  );
}

function buildDroidBay(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 3, 4, P);

  // Stepped twin-wing pearl-white executive security annex (05_factory_and_bays.png #2)
  // Rear elevated command block + recessed central cylindrical chassis chamber housing
  body.addBeveledBox(0, y0 + 1.48, -1.75, 4.95, 2.75, 2.85, 0.14, P.pearlBright);
  body.addBox(0, y0 + 2.9, -1.75, 4.65, 0.16, 2.55, P.factionGold);
  addWindowBank(body, 0, y0 + 2.15, -0.32, 3.85, 0.34, 0.1, 6, P.navy, P.solarisGlow, 'x');
  // Stepped left & right barracks wings framing the front muster courtyard
  for (const sx of [-1, 1]) {
    body.addBeveledBox(sx * 1.98, y0 + 0.92, 0.55, 1.55, 1.65, 3.65, 0.1, P.pearl);
    body.addBox(sx * 1.98, y0 + 1.78, 0.55, 1.6, 0.12, 3.7, P.factionGold);
    addWindowBank(body, sx * 2.76, y0 + 1.15, 0.55, 0.08, 0.28, 2.65, 5, P.navy, P.solarisGlow, 'z');
    body.addBeveledBox(sx * 1.95, y0 + 0.55, 2.45, 1.5, 0.95, 0.55, 0.06, P.factionPanel);
  }
  // Recessed central muster plaza floor & gold front archway frame (+Z)
  body.addBox(0, y0 + 0.08, 1.55, 2.35, 0.12, 3.55, P.navy);
  for (const sx of [-0.95, 0.95]) {
    body.addBeveledBox(sx, y0 + 0.85, 3.25, 0.42, 1.62, 0.45, 0.05, P.pearlBright);
    body.addBox(sx, y0 + 0.88, 3.46, 0.22, 1.42, 0.1, P.factionGold);
  }
  body.addBeveledBox(0, y0 + 1.72, 3.25, 2.35, 0.32, 0.52, 0.05, P.factionGold);
  body.addBox(0, y0 + 1.74, 3.52, 0.45, 0.22, 0.08, P.solarisGlow);
  // Rooftop satellite dish & security drone perch
  body.addCylinder(1.65, y0 + 3.18, -1.75, 0.1, 0.14, 0.42, 6, P.navy);
  body.addPrism(1.65, y0 + 3.48, -1.68, 8, 0.48, 0.16, 0.18, { ...P.pearlBright, rot: [0.5, 0, 0] });
  addAureliaHexPad(body, -1.65, y0 + 2.95, -1.75, 0.56, 0.16, P, true);

  // podLift: central tall illuminated cyan chassis fabrication tube/elevator
  const podLift = new MeshBuilder();
  podLift.addCylinder(0, 1.35, 0, 0.72, 0.76, 2.55, 10, P.solarisGlow);
  podLift.addCylinder(0, 0.16, 0, 0.86, 0.92, 0.26, 10, P.factionGold);
  podLift.addCylinder(0, 2.66, 0, 0.86, 0.82, 0.26, 10, P.pearlBright);
  podLift.addCylinder(0, 2.84, 0, 0.72, 0.76, 0.12, 10, P.factionGold);

  // fabArmL / fabArmR: flanking cleanroom chassis assembly manipulators
  const fabArmL = new MeshBuilder();
  addArticulatedArm(fabArmL, 0, 0, 0, 0.62, 0.55, 0.1, P.pearlBright, P.factionGold, P.solarisGlow);
  const fabArmR = new MeshBuilder();
  addArticulatedArm(fabArmR, 0, 0, 0, 0.62, 0.55, 0.1, P.pearlBright, P.factionGold, P.solarisGlow);

  // workDroid: sleek Aurelia Vanguard Enforcer humanoid chassis emerging toward muster gate
  const workDroid = new MeshBuilder();
  for (const sx of [-0.18, 0.18]) {
    workDroid.addBox(sx, 0.32, 0, 0.16, 0.62, 0.2, P.navy);
    workDroid.addBox(sx, 0.12, 0.04, 0.18, 0.16, 0.28, P.pearl);
  }
  workDroid.addBeveledBox(0, 0.88, 0, 0.56, 0.58, 0.36, 0.06, P.pearlBright);
  workDroid.addBox(0, 0.96, 0.18, 0.38, 0.22, 0.08, P.factionPanel);
  workDroid.addBeveledBox(0, 1.32, 0, 0.3, 0.28, 0.32, 0.05, P.pearlBright);
  workDroid.addBox(0, 1.34, 0.16, 0.24, 0.1, 0.06, P.solarisGlow);
  for (const sx of [-0.38, 0.38]) {
    workDroid.addBox(sx, 0.98, 0, 0.16, 0.24, 0.24, P.factionGold);
  }

  // musterGate: retracting photonic security archway barrier door
  const musterGate = new MeshBuilder();
  musterGate.addBeveledBox(0, 0.65, 0, 1.48, 1.28, 0.14, 0.03, P.solarisSoft);
  musterGate.addBox(0, 0.65, 0.06, 1.38, 0.14, 0.08, P.factionGold);

  return makeNativeModel(
    'droidbay',
    {
      body: makePart(body),
      podLift: makePart(podLift, [0, y0 + 0.45, -0.15]),
      fabArmL: makePart(fabArmL, [-1.18, y0 + 1.12, 0.85]),
      fabArmR: makePart(fabArmR, [1.18, y0 + 1.12, 0.85]),
      workDroid: makePart(workDroid, [0, y0 + 0.16, 1.55]),
      musterGate: makePart(musterGate, [0, y0 + 0.16, 3.25]),
    },
    { w: 3, h: 4, faction: 'aurelia' }
  );
}

function buildHelipad(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 4, 3, P);

  // Elevated octagonal pearl-white & gold executive flight deck perimeter (05_factory_and_bays.png #3)
  body.addPrism(0, y0 + 0.36, 0.05, 8, 2.52, 2.74, 0.72, P.navy);
  body.addPrism(0, y0 + 0.76, 0.05, 8, 2.58, 2.52, 0.16, P.pearlBright);
  body.addPrism(0, y0 + 0.86, 0.05, 8, 2.42, 2.44, 0.06, P.factionGold);
  body.addCylinder(0, y0 + 0.84, 0.05, 1.66, 1.7, 0.14, 8, P.recess);
  // Dual front flight-deck stairways & flanking perimeter beacon bollards
  addAureliaSteps(body, -1.2, y0, 2.32, 1.05, 0.88, 0.76, 4, 'z', 1, P);
  addAureliaSteps(body, 1.2, y0, 2.32, 1.05, 0.88, 0.76, 4, 'z', 1, P);
  for (const sx of [-3.35, 3.35]) {
    for (const sz of [-1.85, 1.85]) {
      body.addCylinder(sx, y0 + 0.32, sz, 0.08, 0.11, 0.62, 6, P.navy);
      body.addCylinder(sx, y0 + 0.66, sz, 0.11, 0.11, 0.1, 6, P.solarisGlow);
    }
  }
  // Rear-right pearl-white & gold ATC control tower
  body.addBeveledBox(2.55, y0 + 1.15, -1.75, 1.38, 2.15, 1.38, 0.1, P.pearlBright);
  body.addBox(2.55, y0 + 1.45, -1.75, 1.44, 0.16, 1.44, P.factionGold);
  body.addBeveledBox(2.55, y0 + 2.45, -1.75, 1.65, 0.62, 1.65, 0.1, P.navy);
  body.addBox(2.55, y0 + 2.48, -1.75, 1.7, 0.32, 1.7, P.solarisGlow);
  body.addBeveledBox(2.55, y0 + 2.86, -1.75, 1.55, 0.22, 1.55, 0.06, P.pearlBright);
  // Rear-left ordnance & telemetry substation
  body.addBeveledBox(-2.65, y0 + 0.56, -1.75, 1.35, 0.98, 1.15, 0.08, P.factionPanel);
  body.addBox(-2.65, y0 + 1.08, -1.75, 1.4, 0.1, 1.2, P.factionGold);

  // liftDeck: recessed central octagonal elevator platform with glowing cyan directional chevron pad
  const liftDeck = new MeshBuilder();
  liftDeck.addPrism(0, 0, 0, 8, 1.62, 1.66, 0.18, P.navySlate);
  addHoloRingAssembly(liftDeck, 1.42, 8, 0.1, 0.06, P.solarisGlow, 0.11);
  // Glowing H-chevron runway inlays
  liftDeck.addBox(-0.48, 0.12, 0, 0.14, 0.04, 1.25, P.solarisGlow);
  liftDeck.addBox(0.48, 0.12, 0, 0.14, 0.04, 1.25, P.solarisGlow);
  liftDeck.addBox(0, 0.12, 0, 0.96, 0.04, 0.16, P.factionGold);

  // workAir: sleek swept-wing pearl-white & gold Aurelia Seraph Gunship (parent: liftDeck)
  const workAir = new MeshBuilder();
  workAir.addBeveledBox(0, 0.34, 0.05, 0.66, 0.36, 1.95, 0.08, P.pearlBright);
  workAir.addBeveledBox(0, 0.44, 0.55, 0.46, 0.22, 0.72, 0.06, P.solarisGlow);
  // Swept aerospace delta wings with golden leading edges & twin vectored nacelles
  for (const sx of [-1, 1]) {
    workAir.addBeveledBox(sx * 0.92, 0.34, -0.15, 1.32, 0.12, 0.85, 0.04, {
      ...P.pearl,
      rot: [0, sx * -0.34, 0],
    });
    workAir.addBox(sx * 0.92, 0.36, 0.22, 1.26, 0.08, 0.12, {
      ...P.factionGold,
      rot: [0, sx * -0.34, 0],
    });
    workAir.addCylinder(sx * 0.72, 0.32, -0.68, 0.18, 0.22, 0.65, 8, { ...P.navy, axis: 'z' });
    workAir.addCylinder(sx * 0.72, 0.32, -1.02, 0.14, 0.14, 0.08, 8, { ...P.solarisGlow, axis: 'z' });
  }
  workAir.addBox(0, 0.56, -0.78, 0.12, 0.38, 0.52, P.factionPanel);

  // umbilicalL / umbilicalR: twin articulated pearl-white & gold flight-deck service arms
  const umbilicalL = new MeshBuilder();
  addArticulatedArm(umbilicalL, 0, 0, 0, 1.15, 1.05, 0.14, P.pearlBright, P.factionGold, P.solarisGlow);
  const umbilicalR = new MeshBuilder();
  addArticulatedArm(umbilicalR, 0, 0, 0, 1.15, 1.05, 0.14, P.pearlBright, P.factionGold, P.solarisGlow);

  // radar: rotating ATC surveillance radar atop the rear-right tower
  const radar = new MeshBuilder();
  radar.addCylinder(0, 0.22, 0, 0.12, 0.18, 0.42, 8, P.navy);
  radar.addBeveledBox(0, 0.52, 0, 1.15, 0.24, 0.18, 0.04, P.pearlBright);
  radar.addBox(0, 0.52, 0.1, 0.98, 0.12, 0.06, P.factionGold);

  return makeNativeModel(
    'helipad',
    {
      body: makePart(body),
      liftDeck: makePart(liftDeck, [0, y0 + 0.86, 0.05]),
      workAir: makePart(workAir, [0, 0.14, 0], 'liftDeck'),
      umbilicalL: makePart(umbilicalL, [-1.95, y0 + 0.92, -1.25]),
      umbilicalR: makePart(umbilicalR, [1.55, y0 + 0.92, -1.25]),
      radar: makePart(radar, [2.55, y0 + 3.02, -1.75]),
    },
    { w: 4, h: 3, faction: 'aurelia' }
  );
}

function buildRepairBay(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 4, 3, P);

  // Elevated pearl-white & gold cleanroom nanite dockyard platform (05_factory_and_bays.png #4)
  body.addBeveledBox(0, y0 + 0.46, 0, 5.45, 0.88, 4.15, 0.12, P.pearlBright);
  body.addBox(0, y0 + 0.92, 0, 5.52, 0.1, 4.22, P.factionGold);
  addWindowBank(body, 0, y0 + 0.48, 2.08, 3.65, 0.26, 0.08, 6, P.navy, P.solarisGlow, 'x');
  addWindowBank(body, 0, y0 + 0.48, -2.08, 3.65, 0.26, 0.08, 6, P.navy, P.solarisGlow, 'x');
  // Front & side access stairs + glowing frontal diagnostic hex beacon pad
  addAureliaSteps(body, -1.65, y0, 2.48, 1.15, 0.72, 0.86, 4, 'z', 1, P);
  addAureliaSteps(body, 1.65, y0, 2.48, 1.15, 0.72, 0.86, 4, 'z', 1, P);
  addAureliaHexPad(body, 0, y0, 2.35, 0.62, 0.24, P, true);
  // Flanking crane pedestals on left & right wings
  addAureliaHexPad(body, -3.22, y0, 0, 0.66, 0.36, P, false);
  addAureliaHexPad(body, 3.22, y0, 0, 0.66, 0.36, P, false);
  // Static right-side assistant diagnostic arm
  addArticulatedArm(body, 3.22, y0 + 0.48, 0, 0.92, 0.82, 0.12, P.pearl, P.factionGold, P.solarisGlow);

  // 6 glowing circular docking pads arranged in a clean 3x2 grid on the upper deck
  const padCoords: Array<[number, number]> = [
    [-1.65, -0.95],
    [0, -0.95],
    [1.65, -0.95],
    [-1.65, 0.95],
    [0, 0.95],
    [1.65, 0.95],
  ];
  const droneParts: Record<string, ModelPart<CpuMesh>> = {};
  for (let i = 0; i < padCoords.length; i++) {
    const [dx, dz] = padCoords[i];
    body.addCylinder(dx, y0 + 0.96, dz, 0.62, 0.66, 0.08, 10, P.factionGold);
    body.addCylinder(dx, y0 + 1.01, dz, 0.5, 0.52, 0.05, 10, P.solarisGlow);
    const dMb = new MeshBuilder();
    addMicroDroneMesh(dMb, 0, 0, 0, 1.18, P.pearlBright, P.factionGold, P.solarisGlow);
    droneParts[`droneSlot${i}`] = makePart(dMb, [dx, y0 + 1.16, dz]);
  }

  // fabPrinter: glowing hardlight holographic drone-fabricator arch gliding over the deck
  const fabPrinter = new MeshBuilder();
  addRibbedArch(fabPrinter, 0, 0, 0, 1.65, 1.15, 0.12, P.solarisGlow, P.hardlightGold);
  fabPrinter.addBox(0, 1.18, 0, 0.45, 0.16, 0.32, P.factionGold);

  // crane: articulated service crane on the left hex pedestal
  const crane = new MeshBuilder();
  addArticulatedArm(crane, 0, 0, 0, 1.05, 0.92, 0.14, P.pearlBright, P.factionGold, P.solarisGlow);

  return makeNativeModel(
    'repairbay',
    {
      body: makePart(body),
      ...droneParts,
      fabPrinter: makePart(fabPrinter, [0, y0 + 0.98, 0]),
      crane: makePart(crane, [-3.22, y0 + 0.48, 0]),
    },
    { w: 4, h: 3, faction: 'aurelia' }
  );
}

function buildLaunchpad(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 4, 4, P);

  // Octagonal recessed flame-trench launch deck centered on (0, 0) preserving exact LAUNCHPAD_STACK.mountY = 0.56!
  const mountY = LAUNCHPAD_STACK.mountY;
  body.addPrism(0, y0 + 0.16, 0, 8, 2.58, 2.95, 0.32, P.pearlBright);
  body.addPrism(0, y0 + 0.34, 0, 8, 2.48, 2.52, 0.08, P.factionGold);
  // Deep flame trench cavity + blast exhaust ports
  body.addCylinder(0, y0 + 0.24, 0, 1.72, 1.82, 0.22, 12, P.recess);
  // Precision orbital launch mount ring at exact world height `mountY` (0.56)
  addHoloRingAssembly(body, 1.52, 12, 0.22, 0.16, P.navy, mountY - 0.08);
  addHoloRingAssembly(body, 1.38, 12, 0.1, 0.08, P.solarisGlow, mountY - 0.02);
  // 4 sloped pearl-white perimeter blast-deflector ribs & walkways
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    body.addBeveledBox(ca * 2.95, y0 + 0.38, sa * 2.95, 1.15, 0.52, 0.58, 0.06, {
      ...P.pearl,
      rot: [0, -a, 0],
    });
    body.addBox(ca * 2.95, y0 + 0.66, sa * 2.95, 1.1, 0.08, 0.52, {
      ...P.factionGold,
      rot: [0, -a, 0],
    });
  }

  // Towering pearl-white & executive-gold aerodynamic Mechazilla catch tower at (0, y0, -2.55) (07_orbital_tech_wonder.png)
  const towerH = 8.45;
  const towerZ = -2.55;
  body.addBeveledBox(0, y0 + towerH * 0.5, towerZ, 1.24, towerH, 1.12, 0.1, P.pearlBright);
  // Recessed glowing cyan magnetic carriage rail facing the launch mount (+Z side of tower)
  body.addBox(0, y0 + towerH * 0.5, towerZ + 0.56, 0.42, towerH - 0.5, 0.14, P.navy);
  body.addBox(0, y0 + towerH * 0.5, towerZ + 0.62, 0.22, towerH - 0.7, 0.08, P.solarisGlow);
  // Swept executive gold structural spine & side fins climbing the tower
  for (const sx of [-0.68, 0.68]) {
    body.addBeveledBox(sx, y0 + towerH * 0.46, towerZ - 0.08, 0.24, towerH * 0.9, 0.88, 0.04, P.factionGold);
  }
  body.addBeveledBox(0, y0 + towerH + 0.14, towerZ, 1.42, 0.32, 1.28, 0.06, P.factionGold);
  // Flanking secondary golden service lattice truss + elevated catwalk bridge (-X side)
  addTrussTower(body, -2.55, y0, -2.45, 0.72, 0.72, 3.85, P.factionGold, P.navy);
  body.addBox(-1.45, y0 + 3.25, -2.5, 1.85, 0.16, 0.48, P.silverPearl);
  // Propellant cryo-spheres, feed manifold & umbilical pylon base (+X side)
  for (const cz of [1.25, 2.35]) {
    body.addCylinder(2.65, y0 + 0.82, cz, 0.48, 0.52, 1.38, 10, P.pearlBright);
    body.addCylinder(2.65, y0 + 0.82, cz, 0.54, 0.54, 0.16, 10, P.factionGold);
  }
  addPipeRun(
    body,
    [
      [2.65, y0 + 0.42, 2.35],
      [2.65, y0 + 0.42, 1.25],
      [1.95, y0 + 0.42, 0.65],
    ],
    0.1,
    P.silverPearl,
    P.factionGold
  );
  body.addBeveledBox(2.05, y0 + 1.45, -1.75, 0.65, 2.75, 0.65, 0.06, P.pearl);
  body.addBox(2.05, y0 + 2.86, -1.75, 0.7, 0.12, 0.7, P.factionGold);
  // Launch telemetry control bunker (-X, +Z)
  body.addBeveledBox(-2.45, y0 + 0.55, 2.35, 1.75, 0.96, 1.25, 0.08, P.factionPanel);
  addWindowBank(body, -2.45, y0 + 0.72, 1.72, 1.25, 0.22, 0.08, 3, P.navy, P.solarisGlow, 'x');

  // catchCarriage: articulated navy & gold Mechazilla carriage at EXACT LAUNCHPAD_STACK.carriagePivotY (1.42)
  const catchCarriage = new MeshBuilder();
  catchCarriage.addBeveledBox(0, 0, -0.1, 1.52, 0.56, 0.72, 0.06, P.navy);
  catchCarriage.addBox(0, 0, 0.24, 1.44, 0.24, 0.2, P.factionGold);
  catchCarriage.addBox(0, 0.2, -0.05, 1.26, 0.1, 0.58, P.pearlBright);

  // chopstickL / chopstickR: sleek pearl-white & gold aerodynamic Mechazilla catch arms embracing z = 0
  const buildChopstick = (side: -1 | 1) => {
    const mb = new MeshBuilder();
    mb.addBeveledBox(0, 0, 1.15, 0.26, 0.34, 2.32, 0.05, P.pearlBright);
    mb.addBox(side * -0.09, 0.02, 1.18, 0.12, 0.22, 2.08, P.factionGold);
    mb.addBox(side * -0.12, 0.02, 1.22, 0.06, 0.1, 1.85, P.solarisGlow);
    return mb;
  };
  const chopstickL = buildChopstick(-1);
  const chopstickR = buildChopstick(1);

  // weldRing: glowing golden hardlight fabrication halo climbing the Starship stack during `building_rocket`
  const weldRing = new MeshBuilder();
  addAureliaHardlightHalo(weldRing, 1.28, 12, 0.18, 0.22, 0, P, false);

  // payloadCrane: executive golden top lattice jib crane extending over the stack to load Starshield satellites
  const payloadCrane = new MeshBuilder();
  payloadCrane.addCylinder(0, 0.24, 0, 0.42, 0.48, 0.48, 8, P.factionGold);
  payloadCrane.addBeveledBox(0, 0.58, 0.85, 0.44, 0.38, 3.25, 0.04, P.factionGold);
  payloadCrane.addBox(0, 0.58, -0.95, 0.62, 0.42, 0.68, P.navy);
  // Suspended Starshield payload hoist cable & glowing grapple
  payloadCrane.addPipe(
    [
      [0, 0.42, 2.35],
      [0, -0.85, 2.35],
    ],
    0.05,
    5,
    P.silverPearl
  );
  payloadCrane.addPrism(0, -0.95, 2.35, 6, 0.36, 0.28, 0.24, P.solarisGlow);

  // umbilicalArm: side quick-disconnect propellant arm retracting on launch
  const umbilicalArm = new MeshBuilder();
  umbilicalArm.addBeveledBox(-0.85, 0, 0.65, 1.75, 0.24, 0.28, 0.04, {
    ...P.pearlBright,
    rot: [0, 0.65, 0],
  });
  umbilicalArm.addBox(-1.45, 0, 1.05, 0.32, 0.32, 0.36, P.factionGold);
  umbilicalArm.addBox(-1.55, 0, 1.12, 0.18, 0.18, 0.18, P.solarisGlow);

  return makeNativeModel(
    'launchpad',
    {
      body: makePart(body),
      catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]),
      chopstickL: makePart(chopstickL, [-0.62, 0, 0.25], 'catchCarriage'),
      chopstickR: makePart(chopstickR, [0.62, 0, 0.25], 'catchCarriage'),
      weldRing: makePart(weldRing, [0, mountY + 0.15, 0]),
      payloadCrane: makePart(payloadCrane, [0, y0 + towerH + 0.28, towerZ]),
      umbilicalArm: makePart(umbilicalArm, [2.05, y0 + 2.65, -1.75]),
    },
    { w: 4, h: 4, faction: 'aurelia' }
  );
}

export function buildAureliaProductionBuildings(
  ctx: BuildingBuilderContext,
  P: AureliaPalette
): Record<string, ModelDef<CpuMesh>> {
  return {
    factory: buildFactory(ctx, P),
    droidbay: buildDroidBay(ctx, P),
    helipad: buildHelipad(ctx, P),
    repairbay: buildRepairBay(ctx, P),
    launchpad: buildLaunchpad(ctx, P),
  };
}
