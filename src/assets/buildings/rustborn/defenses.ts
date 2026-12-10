/**
 * Rustborn Nomads (`rustborn`) Tactical Defenses & Superweapon (8 buildings):
 *   - `turret` (`2x2`): Rotary Junk-Bunker (`turret` -> `barrelL`, `barrelR`, `ammoDrum`)
 *   - `sam` (`2x2`): Salvo Rocket Rack (`turret` -> `launcherPod` -> `missile0..3`)
 *   - `hive` (`2x2`): Rivet-Drone Cage (`cellHatches`, `reserveCore`, `beacon`)
 *   - `emptower` (`2x2`): Arc-Coil Tesla Rig (`spire`, `chargeRing1`, `chargeRing2`, `crystal`)
 *   - `obelisk` (`2x2`): Meltdown Lance Rig (`crystal`, `focusPetal0..3`)
 *   - `aegis_dome` (`3x3`): Scrap-Field Projector (`shieldCore`, `projectorPylon0..3`)
 *   - `sleeper` (`1x1`): Buried Junk Trap-Pod (`camouflageLid`, `popTurret` -> `barrelL`, `barrelR`)
 *   - `superweapon` (`5x4`): Hellfire Mortar Silo (`turret` -> `elevationCradle` -> `recoilSled`, `heatVents`, `capBank0..3`)
 *
 * Authoritative Google Nano Banana 3 references:
 *   - `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png`
 *   - `docs/art-references/buildings/rustborn/08_walls_and_defenses.png`
 */

import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addFlangedStack,
  addHoloRingAssembly,
  addPipeRun,
  addRibbedArch,
  addSlopedBunker,
  addTrussTower,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  RUSTBORN_FACTION,
  addFuelDrumCluster,
  addRustbornApron,
  addRustbornHazard,
  addScrapButtress,
  addScrapJibCrane,
  addSpotlight,
  type RustbornPalette,
} from './palette.js';

/**
 * `turret` (2x2): Rotary Junk-Bunker — riveted octagonal armored pedestal with boxy twin-autocannon
 * turret (`turret` -> `barrelL`, `barrelR`, `ammoDrum`).
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (bottom-left).
 */
function buildTurret(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 2, 2, P);

  // Heavy riveted octagonal bunker pedestal & corner blast skirts
  body.addPrism(0, y0 + 0.44, 0, 8, 1.18, 1.48, 0.88, P.scrapIron);
  body.addPrism(0, y0 + 0.94, 0, 8, 1.02, 1.12, 0.16, P.burntIron);
  body.addCylinder(0, y0 + 1.12, 0, 0.82, 0.88, 0.22, 10, P.oiledSteel);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addScrapButtress(body, Math.cos(a) * 1.24, y0, Math.sin(a) * 1.24, 0.34, 0.82, 0.34, P, P.rustPlate);
  }
  addRustbornHazard(body, 0, y0 + 0.18, 1.48, 1.42, 0.16, 0.12, 6, 'x', P);

  // Rotating boxy welded flak turret housing (`turret`)
  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.46, -0.1, 1.46, 0.84, 1.48, 0.06, P.rustPlate);
  turret.addBeveledBox(0, 0.94, -0.18, 1.12, 0.24, 1.15, 0.04, P.corrugatedTin);
  // Armored twin gun mantlet + glowing gunner viewport
  turret.addBeveledBox(0, 0.46, 0.68, 1.18, 0.56, 0.32, 0.04, P.burntIron);
  turret.addBox(0, 0.78, 0.62, 0.62, 0.14, 0.08, P.weldArc);
  turret.addCylinder(-0.48, 1.12, -0.45, 0.03, 0.035, 0.52, 6, P.oiledSteel);

  // Alternating heavy twin rotary flak barrels (`barrelL`, `barrelR`)
  const makeFlakBarrel = (): InstanceType<typeof MeshBuilder> => {
    const mb = new MeshBuilder();
    mb.addCylinder(0, 0, 0.62, 0.12, 0.14, 1.18, 8, { ...P.oiledSteel, axis: 'z' });
    mb.addCylinder(0, 0, 0.34, 0.18, 0.18, 0.44, 8, { ...P.burntIron, axis: 'z' });
    mb.addCylinder(0, 0, 1.24, 0.16, 0.13, 0.2, 8, { ...P.dieselEmber, axis: 'z' });
    return mb;
  };

  // Side-mounted spinning rotary ammo drum (`ammoDrum`, rotates on `rz` when firing)
  const ammoDrum = new MeshBuilder();
  ammoDrum.addCylinder(0, 0, 0, 0.38, 0.38, 0.52, 10, { ...P.hazardAmber, axis: 'x' });
  ammoDrum.addCylinder(0, 0, 0, 0.42, 0.42, 0.12, 10, { ...P.burntIron, axis: 'x' });
  ammoDrum.addBox(0, 0.14, 0, 0.48, 0.1, 0.52, P.weldedBrass);

  return makeNativeModel(
    'turret',
    {
      body: makePart(body),
      turret: makePart(turret, [0, y0 + 1.22, 0]),
      barrelL: makePart(makeFlakBarrel(), [-0.32, 0.46, 0.72], 'turret'),
      barrelR: makePart(makeFlakBarrel(), [0.32, 0.46, 0.72], 'turret'),
      ammoDrum: makePart(ammoDrum, [-0.94, 0.44, -0.05], 'turret'),
    },
    { w: 2, h: 2, faction: RUSTBORN_FACTION }
  );
}

/**
 * `sam` (2x2): Salvo Rocket Rack — hazard-striped platform with mini radar, rotating `turret`,
 * tilting quad-tube `launcherPod`, and 4 individual red-tipped salvo rockets (`missile0..3`).
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (bottom, 2nd).
 */
function buildSam(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 2, 2, P);

  // Heavy bolted platform plinth with perimeter black/amber hazard trim & mini radar dish
  body.addBeveledBox(0, y0 + 0.34, 0, 2.72, 0.66, 2.72, 0.06, P.burntIron);
  addRustbornHazard(body, 0, y0 + 0.54, 1.38, 2.48, 0.22, 0.08, 8, 'x', P);
  addRustbornHazard(body, 1.38, y0 + 0.54, 0, 2.48, 0.22, 0.08, 8, 'z', P);
  body.addCylinder(0, y0 + 0.78, 0, 0.88, 0.96, 0.24, 10, P.oiledSteel);
  // Corner target-acquisition mini dish
  body.addCylinder(1.18, y0 + 0.86, 1.12, 0.07, 0.09, 0.48, 6, P.scrapIron);
  body.addPrism(1.18, y0 + 1.18, 1.18, 8, 0.34, 0.1, 0.16, { ...P.chalkStencil, rot: [0.95, 0.3, 0] });

  // Rotating launcher yoke (`turret`, parent of `launcherPod`)
  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.26, 0, 1.56, 0.44, 1.48, 0.05, P.scrapIron);
  for (const sx of [-0.66, 0.66]) {
    turret.addBeveledBox(sx, 0.72, -0.08, 0.24, 0.92, 0.86, 0.04, P.rustPlate);
  }

  // Tilting quad-tube salvo rocket rack (`launcherPod`, child of `turret`, parent of `missile0..3`)
  const launcherPod = new MeshBuilder();
  launcherPod.addBeveledBox(0, 0.18, 0, 1.54, 0.96, 1.72, 0.06, P.rustOrange);
  launcherPod.addBox(0, 0.18, -0.88, 1.42, 0.84, 0.1, P.burntIron);
  // 4 armored launch tube collars
  const tubeCoords: ReadonlyArray<readonly [number, number]> = [
    [-0.38, 0.42],
    [0.38, 0.42],
    [-0.38, -0.06],
    [0.38, -0.06],
  ];
  for (const [tx, ty] of tubeCoords) {
    launcherPod.addCylinder(tx, ty, 0.1, 0.22, 0.22, 1.65, 8, { ...P.oiledSteel, axis: 'z' });
  }

  const parts: Record<string, ModelPart<CpuMesh>> = {
    body: makePart(body),
    turret: makePart(turret, [0, y0 + 0.9, 0]),
    launcherPod: makePart(launcherPod, [0, 0.92, 0], 'turret'),
  };

  // 4 red-warhead salvo missiles protruding from tubes (`missile0..3` hide sequentially on reload!)
  for (let i = 0; i < tubeCoords.length; i++) {
    const [tx, ty] = tubeCoords[i];
    const m = new MeshBuilder();
    m.addCylinder(0, 0, 0.76, 0.14, 0.14, 0.62, 8, { ...P.chalkStencil, axis: 'z' });
    m.addCone(0, 0, 1.24, 0.15, 0.36, 8, { ...P.warningRed, rot: [Math.PI * 0.5, 0, 0] });
    parts[`missile${i}`] = makePart(m, [tx, ty, 0.12], 'launcherPod');
  }

  return makeNativeModel('sam', parts, { w: 2, h: 2, faction: RUSTBORN_FACTION });
}

/**
 * `hive` (2x2): Rivet-Drone Cage — tall welded angle-iron & mesh cage, 4 flaring blast hatch doors (`cellHatches`),
 * rotating internal drone carousel (`reserveCore`), and antenna `beacon`.
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (bottom, 3rd).
 */
function buildHive(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 2, 2, P);

  // Heavy welded cage frame + recessed base plinth
  body.addBeveledBox(0, y0 + 0.24, 0, 2.75, 0.48, 2.75, 0.05, P.burntIron);
  for (const sx of [-1.22, 1.22]) {
    for (const sz of [-1.22, 1.22]) {
      body.addBox(sx, y0 + 1.38, sz, 0.22, 2.28, 0.22, P.rustPlate);
    }
  }
  // Cage horizontal reinforcement collars + mesh side mullions
  for (const ry of [0.92, 1.68, 2.42]) {
    body.addBox(0, y0 + ry, 1.22, 2.6, 0.12, 0.14, P.scrapIron);
    body.addBox(0, y0 + ry, -1.22, 2.6, 0.12, 0.14, P.scrapIron);
    body.addBox(-1.22, y0 + ry, 0, 0.14, 0.12, 2.6, P.scrapIron);
    body.addBox(1.22, y0 + ry, 0, 0.14, 0.12, 2.6, P.scrapIron);
  }
  // Upper quad-rotor launch deck collar with 4 circular drone launch ports
  body.addBeveledBox(0, y0 + 2.48, 0, 2.68, 0.18, 2.68, 0.04, P.oiledSteel);
  for (const sx of [-0.56, 0.56]) {
    for (const sz of [-0.56, 0.56]) {
      body.addCylinder(sx, y0 + 2.58, sz, 0.44, 0.44, 0.08, 10, P.sootIron);
      body.addCylinder(sx, y0 + 2.62, sz, 0.32, 0.32, 0.06, 8, P.dieselEmber);
    }
  }
  addRustbornHazard(body, 0, y0 + 0.34, 1.4, 2.2, 0.18, 0.08, 6, 'x', P);

  // Flaring hinged rusted blast roof doors (`cellHatches` tilts open on `rx`)
  const cellHatches = new MeshBuilder();
  cellHatches.addBeveledBox(0, 0.32, -0.45, 2.38, 0.12, 1.15, 0.03, { ...P.rustPlate, rot: [0.58, 0, 0] });
  cellHatches.addBeveledBox(-1.42, 0.32, 0.92, 0.95, 0.12, 2.25, 0.03, { ...P.rustOrange, rot: [0, 0, -0.58] });
  cellHatches.addBeveledBox(1.42, 0.32, 0.92, 0.95, 0.12, 2.25, 0.03, { ...P.rustOrange, rot: [0, 0, 0.58] });

  // Internal rotating buzzsaw drone reserve carousel (`reserveCore`)
  const reserveCore = new MeshBuilder();
  reserveCore.addCylinder(0, 0, 0, 0.52, 0.52, 1.32, 8, P.hazardAmber);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    reserveCore.addCylinder(Math.cos(a) * 0.72, 0.2, Math.sin(a) * 0.72, 0.28, 0.28, 0.1, 8, P.corrugatedTin);
    reserveCore.addCylinder(Math.cos(a) * 0.72, -0.25, Math.sin(a) * 0.72, 0.28, 0.28, 0.1, 8, P.dieselEmber);
  }

  // Side telemetry antenna beacon (`beacon`)
  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.45, 0, 0.04, 0.06, 0.92, 6, P.corrugatedTin);
  beacon.addCylinder(0, 0.96, 0, 0.12, 0.12, 0.18, 8, P.strobeEmber);

  return makeNativeModel(
    'hive',
    {
      body: makePart(body),
      cellHatches: makePart(cellHatches, [0, y0 + 2.56, -1.2]),
      reserveCore: makePart(reserveCore, [0, y0 + 1.38, 0]),
      beacon: makePart(beacon, [-1.22, y0 + 2.56, -1.22]),
    },
    { w: 2, h: 2, faction: RUSTBORN_FACTION }
  );
}

/**
 * `emptower` (2x2): Arc-Coil Tesla Rig — tapered open iron truss tower, base breaker cabinets,
 * drooping copper jumper cables, counter-rotating coils (`chargeRing1`, `chargeRing2`), ceramic `spire`, and cyan `crystal`.
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (bottom, 4th).
 */
function buildEmpTower(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 2, 2, P);

  // Heavy base plinth, electrical breaker cabinets & tapered open truss tower
  body.addBeveledBox(0, y0 + 0.22, 0, 2.38, 0.44, 2.38, 0.05, P.burntIron);
  addTrussTower(body, 0, y0 + 0.44, 0, 1.75, 1.75, 2.75, P.rustPlate, P.burntIron);
  // Corner insulator pylons at upper platform
  body.addBeveledBox(0, y0 + 3.24, 0, 1.72, 0.18, 1.72, 0.04, P.scrapIron);
  for (const sx of [-0.72, 0.72]) {
    for (const sz of [-0.72, 0.72]) {
      body.addCylinder(sx, y0 + 3.62, sz, 0.12, 0.16, 0.62, 8, P.chalkStencil);
      body.addCylinder(sx, y0 + 3.98, sz, 0.09, 0.09, 0.12, 8, P.arcCyan);
    }
  }
  // Base transformer boxes & drooping copper jumper cables
  body.addBeveledBox(1.18, y0 + 0.52, 0.85, 0.72, 0.88, 0.68, 0.04, P.oiledSteel);
  body.addBeveledBox(-1.18, y0 + 0.38, -0.78, 0.68, 0.62, 0.62, 0.04, P.hazardAmber);
  addPipeRun(
    body,
    [
      [1.18, y0 + 0.96, 0.85],
      [0.85, y0 + 2.25, 0.75],
      [0.72, y0 + 3.24, 0.72],
    ],
    0.065,
    P.oxidizedCopper,
    P.weldedBrass
  );

  // Stacked central ceramic Tesla insulator spire (`spire`)
  const spire = new MeshBuilder();
  spire.addCylinder(0, 0.56, 0, 0.22, 0.34, 1.12, 10, P.chalkStencil);
  for (const sy of [0.22, 0.52, 0.82]) {
    spire.addCylinder(0, sy, 0, 0.42, 0.42, 0.1, 10, P.oxidizedCopper);
  }

  // Twin counter-rotating copper induction rings (`chargeRing1`, `chargeRing2`)
  const chargeRing1 = new MeshBuilder();
  addHoloRingAssembly(chargeRing1, 0.88, 10, 0.12, 0.18, P.oxidizedCopper, 0);
  addHoloRingAssembly(chargeRing1, 0.76, 10, 0.07, 0.09, P.arcCyan, 0);

  const chargeRing2 = new MeshBuilder();
  addHoloRingAssembly(chargeRing2, 0.66, 8, 0.1, 0.14, P.hazardAmber, 0);

  // Crackling cyan plasma terminal orb (`crystal`)
  const crystal = new MeshBuilder();
  crystal.addPrism(0, 0, 0, 8, 0.32, 0.32, 0.46, P.arcCyan);
  crystal.addPrism(0, 0.14, 0, 6, 0.18, 0.18, 0.32, P.weldArc);

  return makeNativeModel(
    'emptower',
    {
      body: makePart(body),
      spire: makePart(spire, [0, y0 + 3.32, 0]),
      chargeRing1: makePart(chargeRing1, [0, y0 + 3.72, 0]),
      chargeRing2: makePart(chargeRing2, [0, y0 + 4.18, 0]),
      crystal: makePart(crystal, [0, y0 + 4.68, 0]),
    },
    { w: 2, h: 2, faction: RUSTBORN_FACTION }
  );
}

/**
 * `obelisk` (2x2): Meltdown Lance Rig — tapered oil-derrick lattice frame over a pressurized slag tank,
 * enclosing a roaring vertical orange-white plasma column (`crystal`) & 4 flaring emitter petals (`focusPetal0..3`).
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (bottom, 5th).
 */
function buildObelisk(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 2, 2, P);

  // Heavy pressurized circular slag reactor pedestal + side feed tanks & exhaust pipe
  body.addCylinder(0, y0 + 0.36, 0, 1.38, 1.54, 0.72, 10, P.burntIron);
  body.addCylinder(0, y0 + 0.76, 0, 1.18, 1.24, 0.16, 10, P.rustPlate);
  addHoloRingAssembly(body, 1.02, 10, 0.1, 0.12, P.arcCyan, y0 + 0.88);
  // Side pressurized fuel/slag feed canister + exhaust stack
  body.addCylinder(-1.35, y0 + 0.68, 0.38, 0.32, 0.34, 1.22, 8, P.rustOrange);
  addFlangedStack(body, -1.35, y0 + 1.28, 0.38, 0.11, 0.15, 0.92, P.oiledSteel, P.burntIron, P.dieselEmber);
  addFuelDrumCluster(body, 1.28, y0, -0.68, P, 2);

  // Tapered open iron oil-derrick lattice frame surrounding the glowing plasma lance
  addTrussTower(body, 0, y0 + 0.82, 0, 1.58, 1.58, 3.45, P.rustPlate, P.burntIron);
  body.addCylinder(0, y0 + 4.38, 0, 0.56, 0.72, 0.32, 10, P.oiledSteel);

  // Roaring vertical incandescent plasma lance core & emitter tip (`crystal`)
  const crystal = new MeshBuilder();
  crystal.addCylinder(0, 1.72, 0, 0.32, 0.44, 3.55, 8, P.moltenAlloy);
  crystal.addCylinder(0, 1.72, 0, 0.18, 0.24, 3.72, 8, P.weldArc);
  crystal.addPrism(0, 3.95, 0, 8, 0.24, 0.34, 0.86, P.moltenAlloy);
  crystal.addCone(0, 4.54, 0, 0.2, 0.44, 6, P.weldArc);

  const parts: Record<string, ModelPart<CpuMesh>> = {
    body: makePart(body),
    crystal: makePart(crystal, [0, y0 + 0.88, 0]),
  };

  // 4 flaring armored slag-focus petals at the crown (`focusPetal0..3`)
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI * 0.5);
    const px = Math.sin(a) * 0.62;
    const pz = Math.cos(a) * 0.62;
    const petal = new MeshBuilder();
    petal.addBeveledBox(0, 0.42, 0, 0.26, 0.92, 0.18, 0.03, P.hazardAmber);
    petal.addBox(0, 0.58, 0, 0.16, 0.58, 0.22, P.dieselEmber);
    parts[`focusPetal${i}`] = makePart(petal, [px, y0 + 4.35, pz]);
  }

  return makeNativeModel('obelisk', parts, { w: 2, h: 2, faction: RUSTBORN_FACTION });
}

/**
 * `artillery` (2x2): Scrap-Howitzer Pit — welded scrap-plate sandbagged gun emplacement,
 * salvaged heavy diesel howitzer carriage with bolted ammo rack & long elevated rifled barrel.
 */
function buildArtillery(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 2, 2, P);

  // Welded scrap-plate & sandbagged octagonal gunpit parapet + recessed oiled-steel ring
  body.addPrism(0, y0 + 0.34, 0, 8, 1.44, 1.62, 0.68, P.scrapIron);
  body.addCylinder(0, y0 + 0.66, 0, 1.18, 1.24, 0.16, 10, P.sootIron);
  body.addCylinder(0, y0 + 0.76, 0, 1.02, 1.08, 0.16, 10, P.oiledSteel);
  // Segmented welded scrap-plate blast walls & stacked sandbag berms around the gunpit
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    body.addBeveledBox(ca * 1.48, y0 + 0.42, sa * 1.48, 0.92, 0.68, 0.26, 0.05, {
      ...(i % 2 === 0 ? P.rustPlate : P.corrugatedTin),
      rot: [0, -a + Math.PI * 0.5, 0],
    });
    // Stacked sandbag / ballast bolsters along outer berm base
    body.addBeveledBox(ca * 1.66, y0 + 0.16, sa * 1.66, 0.66, 0.28, 0.24, 0.06, {
      ...P.burntIron,
      rot: [0, -a + Math.PI * 0.5, 0],
    });
  }
  addRustbornHazard(body, 0, y0 + 0.22, 1.68, 1.24, 0.16, 0.08, 6, 'x', P);
  // Tucked corner fuel drums & spare artillery shell crate inside footprint
  addFuelDrumCluster(body, -1.24, y0, -1.22, P, 2);
  body.addBeveledBox(1.28, y0 + 0.22, -1.24, 0.56, 0.42, 0.46, 0.04, P.hazardAmber);

  // Salvaged heavy diesel howitzer carriage with bolted ammo rack & riveted shield (`turret`)
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0.16, 0, 0.94, 1.0, 0.32, 10, P.burntIron);
  // Heavy riveted side trunnion cheeks & slanted corrugated gun shield
  for (const sx of [-0.58, 0.58]) {
    turret.addBeveledBox(sx, 0.72, -0.06, 0.26, 1.04, 1.18, 0.04, P.rustPlate);
    turret.addCylinder(sx * 1.16, 0.98, 0.12, 0.2, 0.2, 0.24, 8, { ...P.oiledSteel, axis: 'x' });
  }
  turret.addBeveledBox(0, 0.84, 0.58, 1.46, 0.86, 0.2, 0.04, { ...P.rustOrange, rot: [-0.22, 0, 0] });
  addRustbornHazard(turret, 0, 0.52, 0.72, 1.14, 0.14, 0.06, 6, 'x', P);
  // Bolted side ammo rack loaded with 4 salvaged brass-cased artillery shells
  turret.addBeveledBox(0.86, 0.62, -0.14, 0.34, 0.62, 0.88, 0.03, P.burntIron);
  for (const sz of [-0.3, -0.1, 0.1, 0.3]) {
    turret.addCylinder(0.86, 0.76, sz - 0.14, 0.07, 0.07, 0.34, 6, P.weldedBrass);
    turret.addCone(0.86, 1.0, sz - 0.14, 0.07, 0.16, 6, P.warningRed);
  }
  // Rear diesel autoloader engine box, exhaust stub & gunner spotlight
  turret.addBeveledBox(0, 0.62, -0.82, 1.14, 0.74, 0.66, 0.05, P.scrapIron);
  addFlangedStack(turret, -0.44, 0.96, -0.88, 0.08, 0.11, 0.58, P.burntIron, P.rustPlate, P.dieselEmber);
  addSpotlight(turret, -0.58, 1.24, 0.42, 0.24, P);

  // Long salvaged rifled heavy howitzer barrel (`barrel`, parent = turret)
  const barrelRaw = new MeshBuilder();
  barrelRaw.addBeveledBox(0, 0.02, -0.32, 0.66, 0.6, 0.94, 0.05, P.oiledSteel);
  barrelRaw.addBox(0, 0.06, -0.82, 0.4, 0.3, 0.08, P.dieselEmber);
  // Underslung heavy salvaged diesel recoil recuperator cylinder
  barrelRaw.addCylinder(0, -0.26, 0.58, 0.15, 0.16, 1.32, 8, { ...P.rustPlate, axis: 'z' });
  barrelRaw.addCylinder(0, -0.26, 1.32, 0.08, 0.08, 0.48, 8, { ...P.corrugatedTin, axis: 'z' });
  // Long heavy rifled barrel tube with welded reinforcement rings & amber collar
  barrelRaw.addCylinder(0, 0.06, 0.56, 0.28, 0.33, 1.08, 10, { ...P.burntIron, axis: 'z' });
  barrelRaw.addCylinder(0, 0.06, 1.56, 0.2, 0.25, 1.66, 10, { ...P.oiledSteel, axis: 'z' });
  for (const bz of [1.06, 1.72]) {
    barrelRaw.addCylinder(0, 0.06, bz, 0.29 - (bz - 1.0) * 0.04, 0.29 - (bz - 1.0) * 0.04, 0.18, 10, {
      ...(bz < 1.4 ? P.rustOrange : P.hazardAmber),
      axis: 'z',
    });
  }
  // Welded chunky muzzle brake with blazing molten-ember throat
  barrelRaw.addBeveledBox(0, 0.06, 2.48, 0.48, 0.42, 0.44, 0.04, P.burntIron);
  barrelRaw.addBox(0, 0.06, 2.48, 0.52, 0.16, 0.14, P.hazardAmber);
  barrelRaw.addCylinder(0, 0.06, 2.72, 0.16, 0.16, 0.08, 8, { ...P.moltenAlloy, axis: 'z' });

  const barrel = new MeshBuilder();
  barrel.merge(barrelRaw, 0, 0, 0, -0.44, 0, 0);

  return makeNativeModel(
    'artillery',
    {
      body: makePart(body),
      turret: makePart(turret, [0, y0 + 0.84, 0]),
      barrel: makePart(barrel, [0, 0.98, 0.14], 'turret'),
    },
    { w: 2, h: 2, faction: RUSTBORN_FACTION }
  );
}

/**
 * `aegis_dome` (3x3): Scrap-Field Projector — welded geodesic iron-ribbed hemispherical cage,
 * perimeter spotlights, central spinning generator `shieldCore`, and 4 rising `projectorPylon0..3`.
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (bottom, 6th).
 */
function buildAegisDome(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 3, 3, P);

  // Heavy octagonal projector plinth with glowing energy collar
  body.addPrism(0, y0 + 0.34, 0, 10, 2.28, 2.52, 0.68, P.burntIron);
  body.addPrism(0, y0 + 0.72, 0, 10, 2.05, 2.18, 0.14, P.scrapIron);
  addHoloRingAssembly(body, 2.08, 12, 0.14, 0.14, P.arcCyan, y0 + 0.84);

  // Welded geodesic iron-ribbed hemispherical dome arches crossing over the central coil
  addRibbedArch(body, 0, y0 + 0.76, 0, 4.15, 2.25, 0.18, P.rustPlate, P.arcCyan);
  addRibbedArch(body, 0, y0 + 0.76, 0, 3.35, 2.12, 0.14, P.corrugatedTin);
  // Cross-axis ribs along Z
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI;
    const a1 = ((i + 1) / 8) * Math.PI;
    const z0 = -Math.cos(a0) * 2.05;
    const yA = y0 + 0.76 + Math.sin(a0) * 2.22;
    const z1 = -Math.cos(a1) * 2.05;
    const yB = y0 + 0.76 + Math.sin(a1) * 2.22;
    const segLen = Math.hypot(z1 - z0, yB - yA) * 1.06;
    const rotX = -Math.atan2(yB - yA, z1 - z0);
    body.addBeveledBox(0, (yA + yB) * 0.5, (z0 + z1) * 0.5, 0.18, 0.18, segLen, 0.03, {
      ...P.rustPlate,
      rot: [rotX, 0, 0],
    });
  }
  addHoloRingAssembly(body, 1.56, 12, 0.12, 0.14, P.oiledSteel, y0 + 1.98);
  addHoloRingAssembly(body, 0.78, 10, 0.12, 0.14, P.hazardAmber, y0 + 2.86);

  // Central spinning scrap-coil shield generator core (`shieldCore`)
  const shieldCore = new MeshBuilder();
  shieldCore.addCylinder(0, 0, 0, 0.72, 0.84, 1.18, 10, P.oiledSteel);
  shieldCore.addCylinder(0, 0.04, 0, 0.88, 0.88, 0.34, 10, P.dieselEmber);
  shieldCore.addCylinder(0, 0.62, 0, 0.52, 0.64, 0.42, 10, P.arcCyan);
  shieldCore.addCone(0, 1.02, 0, 0.34, 0.48, 8, P.weldArc);

  const parts: Record<string, ModelPart<CpuMesh>> = {
    body: makePart(body),
    shieldCore: makePart(shieldCore, [0, y0 + 1.38, 0]),
  };

  // 4 outer rising electromagnetic emitter pylons with warm spotlights (`projectorPylon0..3`)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const px = Math.cos(a) * 2.38;
    const pz = Math.sin(a) * 2.38;
    const pylon = new MeshBuilder();
    pylon.addBeveledBox(0, 0.62, 0, 0.48, 1.24, 0.48, 0.04, P.rustOrange);
    pylon.addCylinder(0, 1.38, 0, 0.22, 0.28, 0.32, 8, P.oxidizedCopper);
    pylon.addPrism(0, 1.68, 0, 6, 0.18, 0.24, 0.32, P.arcCyan);
    addSpotlight(pylon, 0, 1.24, 0.22, 0.26, P);
    parts[`projectorPylon${i}`] = makePart(pylon, [px, y0 + 0.14, pz]);
  }

  return makeNativeModel('aegis_dome', parts, { w: 3, h: 3, faction: RUSTBORN_FACTION });
}

/**
 * `sleeper` (1x1): Buried Junk Trap-Pod — flush riveted trapdoor pit (`body`), hinged diamond-plate
 * `camouflageLid` (swings open on `rx = -1.18`), and spring-loaded `popTurret` -> `barrelL`, `barrelR`.
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (bottom-right).
 */
function buildSleeper(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 1, 1, P);

  // Flush buried concrete-and-steel hatch rim surrounding recessed dark weapon pit
  body.addBox(0, y0 + 0.05, 0, 1.62, 0.1, 1.62, P.sootIron);
  body.addBox(0, y0 + 0.1, 0.78, 1.68, 0.16, 0.14, P.burntIron);
  body.addBox(0, y0 + 0.1, -0.78, 1.68, 0.16, 0.14, P.burntIron);
  body.addBox(-0.78, y0 + 0.1, 0, 0.14, 0.16, 1.68, P.burntIron);
  body.addBox(0.78, y0 + 0.1, 0, 0.14, 0.16, 1.68, P.burntIron);
  // Rear hinge knuckles
  for (const hx of [-0.45, 0.45]) {
    body.addCylinder(hx, y0 + 0.18, -0.76, 0.08, 0.08, 0.22, 6, { ...P.oiledSteel, axis: 'x' });
  }

  // Hinged weathered scrap diamond-plate hatch lid (`camouflageLid`, pivoted at rear hinge z=-0.76)
  const camouflageLid = new MeshBuilder();
  camouflageLid.addBeveledBox(0, 0.05, 0.76, 1.48, 0.12, 1.48, 0.03, P.rustPlate);
  camouflageLid.addBox(0, 0.12, 0.76, 1.18, 0.04, 1.18, P.scrapIron);
  addRustbornHazard(camouflageLid, 0, 0.12, 1.4, 1.16, 0.05, 0.12, 5, 'x', P);

  // Pop-up spring-loaded ambush turret (`popTurret`, parent of `barrelL`/`barrelR`)
  const popTurret = new MeshBuilder();
  popTurret.addCylinder(0, 0.28, 0, 0.42, 0.48, 0.56, 8, P.oiledSteel);
  popTurret.addBeveledBox(0, 0.64, -0.04, 0.88, 0.48, 0.88, 0.04, P.rustOrange);
  popTurret.addBox(0, 0.74, 0.42, 0.42, 0.12, 0.06, P.warningRed);

  const makeTrapBarrel = (): InstanceType<typeof MeshBuilder> => {
    const mb = new MeshBuilder();
    mb.addCylinder(0, 0, 0.44, 0.085, 0.1, 0.86, 8, { ...P.burntIron, axis: 'z' });
    mb.addCylinder(0, 0, 0.88, 0.12, 0.1, 0.14, 8, { ...P.dieselEmber, axis: 'z' });
    return mb;
  };

  return makeNativeModel(
    'sleeper',
    {
      body: makePart(body),
      camouflageLid: makePart(camouflageLid, [0, y0 + 0.18, -0.76]),
      popTurret: makePart(popTurret, [0, y0 + 0.1, 0]),
      barrelL: makePart(makeTrapBarrel(), [-0.22, 0.64, 0.42], 'popTurret'),
      barrelR: makePart(makeTrapBarrel(), [0.22, 0.64, 0.42], 'popTurret'),
    },
    { w: 1, h: 1, faction: RUSTBORN_FACTION }
  );
}

/**
 * `superweapon` (5x4): Hellfire Mortar Silo — colossal octagonal sloped-armor bastion pit,
 * double vault doors + ammo rail tracks, twin shell-loading jib cranes, 4 rising `capBank0..3`,
 * `heatVents`, and recessed `turret` -> `elevationCradle` -> blazing slotted mortar `recoilSled`.
 * Reference: `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png` (bottom-center).
 */
function buildSuperweapon(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 5, 4, P);

  // Colossal sloped octagonal blast bunker enclosing central recessed mortar pit
  addSlopedBunker(body, 0, y0, 0, 8.6, 6.8, 2.05, 0.82, P.scrapIron, P.rustPlate, P.burntIron);
  // Recessed central armored gun-pit ring collar
  body.addCylinder(0, y0 + 2.16, 0, 2.55, 2.75, 0.32, 12, P.oiledSteel);
  body.addCylinder(0, y0 + 2.18, 0, 2.18, 2.18, 0.34, 12, P.sootIron);
  addHoloRingAssembly(body, 2.48, 12, 0.18, 0.14, P.hazardAmber, y0 + 2.36);

  // Heavy diagonal corner bastion buttresses around the silo hull
  for (const sx of [-3.65, 3.65]) {
    for (const sz of [-2.45, 2.45]) {
      addScrapButtress(body, sx, y0, sz, 0.62, 1.95, 0.62, P, P.burntIron);
    }
  }
  // Front armored double munitions vault doors & steel shell-cart tracks (+z)
  body.addBeveledBox(0, y0 + 0.92, 3.38, 2.25, 1.68, 0.34, 0.05, P.oiledSteel);
  addRustbornHazard(body, 0, y0 + 1.88, 3.48, 2.52, 0.18, 0.12, 8, 'x', P);
  for (const rx of [-0.55, 0.55]) {
    body.addBox(rx, y0 + 0.06, 3.62, 0.12, 0.08, 0.58, P.corrugatedTin);
  }
  // Twin flanking shell-loading jib cranes + hanging bombs + twin rear exhaust stacks
  addScrapJibCrane(body, -3.15, y0 + 2.12, -1.65, 1.85, 1.65, P, 0.72, 0.68);
  addScrapJibCrane(body, 3.15, y0 + 2.12, -1.65, 1.85, 1.65, P, -0.72, 0.68);
  addFlangedStack(body, -2.65, y0 + 2.12, -2.55, 0.24, 0.34, 1.78, P.burntIron, P.rustPlate, P.dieselEmber);
  addFlangedStack(body, 2.65, y0 + 2.12, -2.55, 0.24, 0.34, 1.78, P.burntIron, P.rustPlate, P.dieselEmber);
  addFuelDrumCluster(body, 3.92, y0, 2.58, P, 3);

  // Recessed rotating mortar turntable (`turret`, parent of `elevationCradle`)
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0.28, 0, 2.02, 2.08, 0.52, 12, P.burntIron);
  // Heavy triangular A-frame gun trunnion cheeks supporting the mortar cradle
  for (const sx of [-1.05, 1.05]) {
    turret.addBeveledBox(sx, 1.08, -0.1, 0.42, 1.65, 1.72, 0.06, P.rustPlate);
    turret.addCylinder(sx, 1.65, 0, 0.32, 0.32, 0.54, 8, { ...P.oiledSteel, axis: 'x' });
  }

  // Elevating mortar breech cradle (`elevationCradle`, pitches `rx = 0 -> -0.72`, parent of `recoilSled`)
  const elevationCradle = new MeshBuilder();
  elevationCradle.addBeveledBox(0, 0, -0.45, 1.68, 1.38, 2.25, 0.08, P.oiledSteel);
  elevationCradle.addBeveledBox(0, -0.25, -1.68, 1.48, 1.08, 0.62, 0.06, P.burntIron);
  elevationCradle.addBox(0, 0.48, -1.25, 1.25, 0.24, 0.82, P.hazardAmber);

  // Colossal slotted Hellfire siege mortar barrel (`recoilSled`, recoils along -Z!)
  const recoilSled = new MeshBuilder();
  // Massive tapered mortar tube extending along +Z (elevates skyward when `elevationCradle.rx = -0.72`)
  recoilSled.addCylinder(0, 0.1, 1.85, 0.66, 0.86, 3.65, 12, { ...P.scrapIron, axis: 'z' });
  // Reinforced barrel jacket bands
  for (const bz of [0.85, 1.95, 3.05]) {
    recoilSled.addCylinder(0, 0.1, bz, 0.88 - bz * 0.04, 0.88 - bz * 0.04, 0.24, 12, { ...P.burntIron, axis: 'z' });
  }
  // Iconic glowing orange-amber thermal accelerator slots along barrel flanks & blazing muzzle throat!
  for (const side of [-1, 1]) {
    for (const bz of [1.15, 1.75, 2.35]) {
      recoilSled.addBox(side * 0.72, 0.18, bz, 0.16, 0.34, 0.36, P.moltenAlloy);
    }
  }
  recoilSled.addCylinder(0, 0.1, 3.62, 0.74, 0.72, 0.22, 12, { ...P.rustOrange, axis: 'z' });
  recoilSled.addCylinder(0, 0.1, 3.72, 0.48, 0.48, 0.1, 10, { ...P.weldArc, axis: 'z' });

  // Post-fire rear thermal exhaust louver deck (`heatVents`)
  const heatVents = new MeshBuilder();
  heatVents.addBeveledBox(0, 0.06, 0.36, 2.45, 0.12, 0.78, 0.03, P.burntIron);
  heatVents.addBox(0, 0.02, 0.36, 2.15, 0.08, 0.56, P.moltenAlloy);

  const parts: Record<string, ModelPart<CpuMesh>> = {
    body: makePart(body),
    turret: makePart(turret, [0, y0 + 1.85, 0]),
    elevationCradle: makePart(elevationCradle, [0, 1.65, 0], 'turret'),
    recoilSled: makePart(recoilSled, [0, 0, 0.35], 'elevationCradle'),
    heatVents: makePart(heatVents, [0, y0 + 2.15, -2.62]),
  };

  // 4 armored thermal propellant / capacitor banks (`capBank0..3`, rise & glow sequentially with charge)
  const capCoords: ReadonlyArray<readonly [number, number]> = [
    [-3.18, 1.35],
    [3.18, 1.35],
    [-3.18, -0.35],
    [3.18, -0.35],
  ];
  for (let i = 0; i < capCoords.length; i++) {
    const [cx, cz] = capCoords[i];
    const bank = new MeshBuilder();
    bank.addCylinder(0, 0.62, 0, 0.48, 0.54, 1.24, 10, P.rustPlate);
    bank.addCylinder(0, 0.68, 0, 0.54, 0.54, 0.38, 10, P.dieselEmber);
    bank.addCylinder(0, 1.28, 0, 0.36, 0.46, 0.16, 10, P.hazardAmber);
    parts[`capBank${i}`] = makePart(bank, [cx, y0 + 2.08, cz]);
  }

  return makeNativeModel('superweapon', parts, {
    w: 5,
    h: 4,
    faction: RUSTBORN_FACTION,
    smokeAnchors: [
      [-2.65, y0 + 3.95, -2.55],
      [2.65, y0 + 3.95, -2.55],
    ],
  });
}

export function buildRustbornDefenses(
  ctx: BuildingBuilderContext,
  P: RustbornPalette
): Record<string, ModelDef<CpuMesh>> {
  return {
    turret: buildTurret(ctx, P),
    sam: buildSam(ctx, P),
    hive: buildHive(ctx, P),
    emptower: buildEmpTower(ctx, P),
    obelisk: buildObelisk(ctx, P),
    artillery: buildArtillery(ctx, P),
    aegis_dome: buildAegisDome(ctx, P),
    sleeper: buildSleeper(ctx, P),
    superweapon: buildSuperweapon(ctx, P),
  };
}
