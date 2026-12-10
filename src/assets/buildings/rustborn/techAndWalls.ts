/**
 * Rustborn Nomads (`rustborn`) Tech, Wonder & Fortification Structures (7 buildings):
 *   - `radar` (`3x2`): Rig-Mast Dish Tower (`azimuthBase` -> `dish`, `uplinkCore`)
 *   - `tech` (`4x3`): Wasteland Skunkworks (`ring`, `innerRing`, `researchCore`)
 *   - `relay_pylon` (`1x1`): Jumper-Cable Tower (`tetherCore`, `emitterTip`, `ring`)
 *   - `wonder` (`5x5`, S1-S3): Iron-Crown Colossus (`onlyTier1`, `tier2`, `tier3`, `crownRing`, `apexCore`)
 *   - `wall` (`1x1`, T1-T3): Scrap-Plate Bulwark (`connN/E/S/W`, `onlyTier1`, `onlyTier2`, `tier2`, `tier3`)
 *   - `wallgate` (`1x1`, T1-T3): Piston Blast-Gate (`connN/E/S/W`, `gateDoorL`, `gateDoorR`, `tier2`, `tier3`)
 *   - `wallturret` (`1x1`, T1-T3): Flak-Box Turret Wall (`connN/E/S/W`, `turret` -> `barrel`, `tier2`, `tier3`)
 *
 * Authoritative Google Nano Banana 3 references:
 *   - `docs/art-references/buildings/rustborn/06_economy_storage.png`
 *   - `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png`
 *   - `docs/art-references/buildings/rustborn/08_walls_and_defenses.png`
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import {
  addFlangedStack,
  addHoloRingAssembly,
  addPipeRun,
  addSlopedBunker,
  addTrussTower,
  addWallConnectors,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  RUSTBORN_FACTION,
  addFuelDrumCluster,
  addRustbornApron,
  addRustbornHazard,
  addScrapAwning,
  addScrapButtress,
  addScrapJibCrane,
  addShippingContainer,
  addSpotlight,
  addTireStack,
  type RustbornPalette,
} from './palette.js';

/**
 * `radar` (3x2): Rig-Mast Dish Tower — corrugated comms shack, diesel genset, tall lattice radio mast,
 * rotating `azimuthBase` -> tilting parabolic `dish`, and pulsing `uplinkCore`.
 * Reference: `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png` (top-center).
 */
function buildRadar(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 3, 2, P);

  // Main riveted comms control shack + right-side lean-to generator annex
  body.addBeveledBox(-0.25, y0 + 0.68, 0.05, 2.55, 1.32, 2.35, 0.06, P.scrapIron);
  body.addBox(-0.25, y0 + 1.38, 0.05, 2.65, 0.12, 2.45, P.corrugatedTin);
  addWindowBank(body, -0.25, y0 + 0.78, 1.25, 1.32, 0.34, 0.08, 3, P.sootIron, P.weldArc, 'x');
  body.addBeveledBox(1.75, y0 + 0.54, 0.28, 1.48, 1.06, 1.72, 0.05, P.rustPlate);
  body.addBox(1.75, y0 + 1.12, 0.28, 1.56, 0.1, 1.8, { ...P.corrugatedTin, rot: [0.14, 0, 0] });

  // Portable yellow diesel genset & jumper cables on front-left apron
  body.addBeveledBox(-1.95, y0 + 0.38, 0.85, 0.92, 0.68, 0.78, 0.04, P.hazardAmber);
  addPipeRun(
    body,
    [
      [-1.52, y0 + 0.36, 0.85],
      [-1.12, y0 + 0.18, 0.65],
      [-0.85, y0 + 0.45, 0.65],
    ],
    0.055,
    P.sootIron,
    P.burntIron
  );
  addFuelDrumCluster(body, -2.05, y0, -0.85, P, 2);

  // Tall tapered lattice radio tower rising from shack roof
  addTrussTower(body, -0.25, y0 + 1.4, -0.15, 1.32, 1.32, 3.25, P.rustPlate, P.burntIron);
  // Secondary side microwave relay dish & tower floodlight
  body.addPrism(-1.05, y0 + 3.45, 0.28, 8, 0.42, 0.12, 0.2, { ...P.chalkStencil, rot: [0.82, -0.45, 0] });
  addSpotlight(body, 0.65, y0 + 1.44, 0.88, 0.78, P);

  // Rotating azimuth mast crown (`azimuthBase`, parent of `dish`)
  const azimuthBase = new MeshBuilder();
  azimuthBase.addCylinder(0, 0.18, 0, 0.44, 0.52, 0.36, 8, P.burntIron);
  azimuthBase.addBeveledBox(0, 0.48, 0, 0.68, 0.32, 0.62, 0.04, P.hazardAmber);
  // Rear secondary mesh antenna vane & spike rods
  azimuthBase.addBox(0, 0.65, -0.58, 0.68, 0.56, 0.08, P.scrapIron);
  azimuthBase.addCylinder(-0.22, 1.05, -0.18, 0.03, 0.04, 0.88, 6, P.corrugatedTin);
  azimuthBase.addCylinder(0.22, 0.98, -0.18, 0.03, 0.04, 0.72, 6, P.corrugatedTin);

  // Tilting patched parabolic radar dish (`dish`, child of `azimuthBase`)
  const dish = new MeshBuilder();
  dish.addPrism(0, 0.12, 0.42, 10, 0.96, 0.24, 0.36, { ...P.chalkStencil, rot: [1.18, 0, 0] });
  dish.addPrism(0, 0.14, 0.36, 10, 0.98, 0.88, 0.08, { ...P.rustPlate, rot: [1.18, 0, 0] });
  dish.addCylinder(0, 0.22, 0.72, 0.06, 0.08, 0.55, 6, { ...P.burntIron, rot: [1.18, 0, 0] });
  dish.addCone(0, 0.28, 0.98, 0.1, 0.22, 6, { ...P.strobeEmber, rot: [1.18, 0, 0] });

  // Counter-rotating luminous transceiver core inside upper mast (`uplinkCore`)
  const uplinkCore = new MeshBuilder();
  uplinkCore.addPrism(0, 0, 0, 6, 0.32, 0.32, 0.52, P.arcCyan);
  addHoloRingAssembly(uplinkCore, 0.46, 8, 0.08, 0.1, P.dieselEmber, 0);

  return makeNativeModel(
    'radar',
    {
      body: makePart(body),
      azimuthBase: makePart(azimuthBase, [-0.25, y0 + 4.65, -0.15]),
      dish: makePart(dish, [0, 0.56, 0.18], 'azimuthBase'),
      uplinkCore: makePart(uplinkCore, [-0.25, y0 + 3.45, -0.15]),
    },
    { w: 3, h: 2, faction: RUSTBORN_FACTION }
  );
}

/**
 * `tech` (4x3): Wasteland Skunkworks — corrugated workshop with patched solar panels, stacked shipping containers,
 * twin jib hoists, and rooftop cyclotron chamber (`ring`, `innerRing`, `researchCore`).
 * Reference: `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png` (top-right).
 */
function buildTech(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 4, 3, P);

  // Left corrugated tinkerer workshop hall with patched solar panels on pitched roof
  body.addBeveledBox(-1.62, y0 + 0.86, 0.35, 3.15, 1.68, 2.55, 0.06, P.scrapIron);
  body.addBeveledBox(-1.62, y0 + 1.94, 0.35, 3.28, 0.48, 2.68, 0.08, P.rustPlate);
  // Patched salvaged solar panel array bolted to front roof slope
  for (let i = 0; i < 3; i++) {
    body.addBox(-2.45 + i * 0.82, y0 + 2.15, 1.12, 0.68, 0.07, 0.78, { ...P.oxidizedCopper, rot: [0.32, 0, 0] });
  }
  // Open workshop bay mouth + canvas awning workbench + fuel drums & tires
  body.addBox(-2.15, y0 + 0.58, 1.66, 1.32, 1.05, 0.12, P.sootIron);
  addRustbornHazard(body, -2.15, y0 + 1.18, 1.68, 1.48, 0.14, 0.1, 6, 'x', P);
  addScrapAwning(body, 0.45, y0, 1.68, 1.85, 1.32, 1.35, P, P.tarpCanvas, 1);
  addFuelDrumCluster(body, -0.35, y0, 1.92, P, 3);
  addTireStack(body, 0.75, y0, 2.25, P);

  // Right stacked rust-orange shipping containers (electronics & ordnance lab)
  addShippingContainer(body, 2.15, y0, 0.15, 2.45, 1.08, 2.35, P, P.rustOrange, 5);
  addShippingContainer(body, 2.15, y0 + 1.1, 0.05, 2.32, 1.04, 2.15, P, P.rustPlate, 4);
  addScrapJibCrane(body, 2.45, y0 + 2.14, -0.75, 1.18, 1.18, P, -0.45, 0.85);
  addScrapJibCrane(body, -2.55, y0 + 1.85, -0.75, 1.15, 1.12, P, 0.45, 0.85);

  // Rear-center riveted skunkworks cyclotron containment housing & twin exhaust stacks
  body.addPrism(-0.15, y0 + 1.18, -1.25, 8, 1.48, 1.68, 2.32, P.oiledSteel);
  body.addPrism(-0.15, y0 + 2.42, -1.25, 8, 1.56, 1.48, 0.22, P.burntIron);
  addPipeRun(
    body,
    [
      [-1.55, y0 + 1.65, -0.85],
      [-0.85, y0 + 2.15, -1.25],
      [0.95, y0 + 2.15, -1.25],
      [1.45, y0 + 1.75, -0.55],
    ],
    0.13,
    P.corrugatedTin,
    P.weldedBrass
  );
  addFlangedStack(body, 0.95, y0 + 2.18, -2.05, 0.18, 0.26, 1.75, P.burntIron, P.rustPlate, P.dieselEmber);
  addFlangedStack(body, 1.72, y0 + 2.18, -2.05, 0.16, 0.24, 1.55, P.burntIron, P.rustPlate, P.dieselEmber);

  // Outer rotating scrap-coil accelerator ring (`ring`)
  const ring = new MeshBuilder();
  addHoloRingAssembly(ring, 1.24, 10, 0.2, 0.26, P.hazardAmber, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    ring.addBeveledBox(Math.cos(a) * 1.26, 0.12, Math.sin(a) * 1.26, 0.28, 0.34, 0.28, 0.03, P.rustOrange);
  }

  // Counter-rotating inner copper-coil gyroscope (`innerRing`)
  const innerRing = new MeshBuilder();
  addHoloRingAssembly(innerRing, 0.84, 8, 0.14, 0.2, P.oxidizedCopper, 0);
  addHoloRingAssembly(innerRing, 0.72, 8, 0.09, 0.12, P.arcCyan, 0);

  // Blazing experimental reactor core (`researchCore`)
  const researchCore = new MeshBuilder();
  researchCore.addPrism(0, 0, 0, 6, 0.36, 0.42, 0.62, P.dieselEmber);
  researchCore.addPrism(0, 0.18, 0, 6, 0.22, 0.28, 0.36, P.weldArc);

  return makeNativeModel(
    'tech',
    {
      body: makePart(body),
      ring: makePart(ring, [-0.15, y0 + 2.75, -1.25]),
      innerRing: makePart(innerRing, [-0.15, y0 + 2.92, -1.25]),
      researchCore: makePart(researchCore, [-0.15, y0 + 3.05, -1.25]),
    },
    {
      w: 4,
      h: 3,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [
        [0.95, y0 + 3.98, -2.05],
        [1.72, y0 + 3.78, -2.05],
      ],
    }
  );
}

/**
 * `relay_pylon` (1x1): Jumper-Cable Tower — tapered transmission pylon with twin cross-arms,
 * ceramic insulators, breaker box, rotating `ring`, `tetherCore`, and glowing `emitterTip`.
 * Reference: `docs/art-references/buildings/rustborn/06_economy_storage.png` (bottom-right).
 */
function buildRelayPylon(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 1, 1, P);

  // Tapered electrical transmission truss pylon
  addTrussTower(body, 0, y0, 0, 1.15, 1.15, 3.15, P.rustPlate, P.burntIron);
  // Twin transmission cross-arms with drooping ceramic insulator stacks
  for (const [cy, span] of [
    [y0 + 1.98, 1.65],
    [y0 + 2.68, 1.38],
  ] as const) {
    body.addBeveledBox(0, cy, 0, span, 0.12, 0.14, 0.02, P.burntIron);
    for (const sx of [-1, 1]) {
      body.addCylinder(sx * (span * 0.45), cy - 0.18, 0, 0.07, 0.09, 0.28, 6, P.chalkStencil);
    }
  }
  // Base breaker cabinet + jumper cable
  body.addBeveledBox(0.55, y0 + 0.36, 0.42, 0.44, 0.64, 0.38, 0.03, P.oiledSteel);
  body.addBox(0.55, y0 + 0.46, 0.62, 0.24, 0.18, 0.04, P.hazardAmber);

  // Rotating jumper-coil induction ring (`ring`)
  const ring = new MeshBuilder();
  addHoloRingAssembly(ring, 0.56, 8, 0.09, 0.12, P.hazardAmber, 0);

  // Floating energized relay core (`tetherCore`)
  const tetherCore = new MeshBuilder();
  tetherCore.addPrism(0, 0, 0, 6, 0.22, 0.22, 0.44, P.arcCyan);

  // Apex amber strobe warning lantern (`emitterTip`)
  const emitterTip = new MeshBuilder();
  emitterTip.addCylinder(0, 0.16, 0, 0.16, 0.22, 0.34, 8, P.weldArc);
  emitterTip.addCylinder(0, 0.38, 0, 0.08, 0.14, 0.16, 8, P.strobeEmber);

  return makeNativeModel(
    'relay_pylon',
    {
      body: makePart(body),
      ring: makePart(ring, [0, y0 + 2.35, 0]),
      tetherCore: makePart(tetherCore, [0, y0 + 2.35, 0]),
      emitterTip: makePart(emitterTip, [0, y0 + 3.22, 0]),
    },
    { w: 1, h: 1, faction: RUSTBORN_FACTION }
  );
}

/**
 * `wonder` (5x5, Stages 1-3): Iron-Crown Colossus — crenellated scrap fortress keep (S1),
 * rising citadel tier with crane & braziers (S2), soaring furnace spire with 4 eternal flame chimneys
 * & colossal rotating jagged Iron-Crown gear-ring (`crownRing` + `apexCore`) (S3).
 * Reference: `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png` (right).
 */
function buildWonder(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 5, 5, P);

  // Stage 1 permanent base: monumental crenellated fortress walls, twin arched gates & 4 corner watchtowers
  const wallH = 2.05;
  body.addBeveledBox(0, y0 + wallH * 0.5, -3.72, 7.6, wallH, 0.72, 0.06, P.scrapIron);
  body.addBeveledBox(-3.72, y0 + wallH * 0.5, 0, 0.72, wallH, 7.6, 0.06, P.scrapIron);
  // Front & right perimeter walls leaving wide arched gateway bays
  for (const s of [-2.45, 2.45]) {
    body.addBeveledBox(s, y0 + wallH * 0.5, 3.72, 2.75, wallH, 0.72, 0.06, P.scrapIron);
    body.addBeveledBox(3.72, y0 + wallH * 0.5, s, 0.72, wallH, 2.75, 0.06, P.scrapIron);
  }
  // Heavy studded double fortress gates on +Z and +X
  body.addBeveledBox(0, y0 + 0.92, 3.68, 2.25, 1.76, 0.34, 0.05, P.burntIron);
  body.addBeveledBox(3.68, y0 + 0.92, 0, 0.34, 1.76, 2.25, 0.05, P.burntIron);
  addRustbornHazard(body, 0, y0 + 1.92, 3.88, 2.55, 0.18, 0.14, 8, 'x', P);
  addRustbornHazard(body, 3.88, y0 + 1.92, 0, 2.55, 0.18, 0.14, 8, 'z', P);

  // 4 octagonal corner bastion watchtowers with glowing floodlights
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * 3.82;
      const tz = sz * 3.82;
      body.addPrism(tx, y0 + 1.48, tz, 8, 0.86, 1.02, 2.95, P.rustPlate);
      body.addPrism(tx, y0 + 3.08, tz, 8, 0.98, 0.92, 0.28, P.burntIron);
      addSpotlight(body, tx, y0 + 3.22, tz, 0.55, P);
    }
  }
  // Stepped central lower citadel keep
  addSlopedBunker(body, 0, y0, 0, 5.4, 5.4, 2.45, 0.82, P.scrapIron, P.rustPlate, P.burntIron);

  // Stage 1 ONLY: Open scaffolding cap on lower keep waiting for upper citadel tiers
  const onlyTier1 = new MeshBuilder();
  addHoloRingAssembly(onlyTier1, 1.95, 8, 0.18, 0.28, P.hazardAmber, y0 + 2.68);
  addScrapJibCrane(onlyTier1, -1.65, y0 + 2.52, -1.45, 1.75, 1.55, P, 0.75, 0.75);

  // Stage 2 ADDITIVE: Second riveted bastion citadel tier + catwalk balcony + crane hoist
  const tier2 = new MeshBuilder();
  addSlopedBunker(tier2, 0, y0 + 2.45, 0, 4.35, 4.35, 2.15, 0.8, P.rustPlate, P.burntIron, P.scrapIron);
  // Steel perimeter catwalk collar + glowing slit windows
  tier2.addBeveledBox(0, y0 + 3.65, 0, 4.65, 0.14, 4.65, 0.04, P.corrugatedTin);
  addWindowBank(tier2, 0, y0 + 3.25, 2.02, 2.4, 0.42, 0.12, 4, P.sootIron, P.dieselEmber, 'x');
  addWindowBank(tier2, 2.02, y0 + 3.25, 0, 0.12, 0.42, 2.4, 4, P.sootIron, P.dieselEmber, 'z');
  addScrapJibCrane(tier2, 1.95, y0 + 3.72, -1.65, 1.65, 1.48, P, 0.72, 0.72);
  // Lower pedestal sections of the 4 eternal flame chimneys
  for (const [cx, cz] of [
    [-1.85, 0],
    [1.85, 0],
    [0, -1.85],
    [0, 1.85],
  ] as const) {
    addFlangedStack(tier2, cx, y0 + 3.65, cz, 0.34, 0.44, 1.95, P.scrapIron, P.burntIron);
  }

  // Stage 3 ADDITIVE: Soaring central furnace spire + 4 blazing eternal diesel flame chimneys
  const tier3 = new MeshBuilder();
  tier3.addPrism(0, y0 + 5.75, 0, 8, 1.25, 1.78, 2.45, P.burntIron);
  tier3.addPrism(0, y0 + 7.22, 0, 8, 0.86, 1.25, 0.72, P.rustOrange);
  // 4 blazing flame chimney crowns shooting molten plumes into the sky
  for (const [cx, cz] of [
    [-1.85, 0],
    [1.85, 0],
    [0, -1.85],
    [0, 1.85],
  ] as const) {
    tier3.addCylinder(cx, y0 + 5.95, cz, 0.32, 0.36, 0.75, 8, P.rustPlate);
    tier3.addCone(cx, y0 + 6.72, cz, 0.34, 0.92, 6, P.moltenAlloy);
    tier3.addCone(cx, y0 + 6.62, cz, 0.18, 0.56, 6, P.weldArc);
  }
  // Central support pedestal cradling the colossal Iron-Crown gear-ring
  tier3.addCylinder(0, y0 + 7.82, 0, 0.52, 0.68, 0.78, 8, P.oiledSteel);

  // Colossal rotating jagged Iron-Crown gear-ring (`crownRing`, active across stages & grand at S3)
  const crownRing = new MeshBuilder();
  addHoloRingAssembly(crownRing, 1.85, 12, 0.28, 0.46, P.rustPlate, 0);
  addHoloRingAssembly(crownRing, 1.62, 12, 0.16, 0.24, P.hazardAmber, 0);
  // 8 heavy radial spokes + 8 towering jagged gear-crown teeth
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    crownRing.addBox(dx * 0.92, 0, dz * 0.92, 1.75, 0.18, 0.18, { ...P.burntIron, rot: [0, -a, 0] });
    crownRing.addBeveledBox(dx * 1.96, 0.48, dz * 1.96, 0.28, 0.98, 0.38, 0.04, {
      ...P.rustOrange,
      rot: [0, -a, 0],
    });
  }

  // Incandescent Iron-Crown furnace core (`apexCore`)
  const apexCore = new MeshBuilder();
  apexCore.addPrism(0, 0, 0, 8, 0.62, 0.62, 0.88, P.moltenAlloy);
  apexCore.addCone(0, 0.68, 0, 0.44, 0.72, 6, P.weldArc);

  return makeNativeModel(
    'wonder',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      crownRing: makePart(crownRing, [0, y0 + 8.35, 0]),
      apexCore: makePart(apexCore, [0, y0 + 8.42, 0]),
    },
    {
      w: 5,
      h: 5,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [
        [-1.85, y0 + 7.1, 0, 3],
        [1.85, y0 + 7.1, 0, 3],
      ],
    }
  );
}

/**
 * `wall` (1x1, T1-T3): Scrap-Plate Bulwark — T1 braced corrugated scrap plates, T2 stacked shipping container,
 * T3 heavy buttressed fortress bulkhead with floodlights & razor-wire parapet.
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (top-left 3).
 */
function buildWall(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 1, 1, P);

  // Base welded concrete-and-iron sill
  body.addBeveledBox(0, y0 + 0.16, 0, 1.38, 0.32, 0.96, 0.04, P.burntIron);

  // T1 ONLY: Asymmetric bolted scrap-plate barricade with diagonal timber/iron struts & rebar spikes
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addBox(-0.22, y0 + 0.78, 0, 0.92, 1.15, 0.24, P.scrapIron);
  onlyTier1.addBox(0.32, y0 + 0.72, 0.04, 0.78, 1.04, 0.22, P.rustPlate);
  onlyTier1.addBox(0.02, y0 + 0.56, 0.18, 0.52, 0.62, 0.08, P.corrugatedTin);
  // Diagonal rear bracing struts + top rebar spikes
  for (const bx of [-0.45, 0.45]) {
    onlyTier1.addPipe(
      [
        [bx, y0 + 0.12, -0.58],
        [bx, y0 + 1.05, -0.05],
      ],
      0.06,
      5,
      P.burntIron
    );
  }
  for (let i = -2; i <= 2; i++) {
    onlyTier1.addCone(i * 0.28, y0 + 1.52, 0, 0.045, 0.38, 4, P.oiledSteel);
  }

  // T2+ ADDITIVE: Armored bulkhead core + hazard plate
  const tier2 = new MeshBuilder();
  tier2.addBeveledBox(0, y0 + 0.88, 0, 1.54, 1.48, 0.88, 0.05, P.rustPlate);
  addRustbornHazard(tier2, 0, y0 + 0.46, 0.46, 1.36, 0.16, 0.06, 6, 'x', P);

  // T2 ONLY: Stacked orange shipping-container bastion top + corner watchbox
  const onlyTier2 = new MeshBuilder();
  addShippingContainer(onlyTier2, -0.18, y0 + 1.42, 0, 1.18, 0.72, 0.78, P, P.rustOrange, 3);
  onlyTier2.addBeveledBox(0.54, y0 + 1.92, 0, 0.48, 0.64, 0.56, 0.03, P.scrapIron);

  // T3 ADDITIVE: Heavy sloped fortress bulkhead, front buttresses, twin floodlights & razor-wire crown
  const tier3 = new MeshBuilder();
  tier3.addBeveledBox(0, y0 + 1.72, 0, 1.62, 0.72, 0.96, 0.06, P.scrapIron);
  addRustbornHazard(tier3, 0, y0 + 1.78, 0.5, 1.46, 0.18, 0.08, 6, 'x', P);
  for (const bx of [-0.52, 0.52]) {
    addScrapButtress(tier3, bx, y0 + 0.16, 0.54, 0.26, 1.35, 0.34, P, P.burntIron);
    addSpotlight(tier3, bx, y0 + 2.08, 0.24, 0.32, P);
  }
  // Jagged razor-wire coils along parapet crest
  for (let i = -2; i <= 2; i++) {
    tier3.addPrism(i * 0.32, y0 + 2.28, -0.1, 6, 0.14, 0.14, 0.22, { ...P.corrugatedTin, axis: 'x' });
  }

  const conns = addWallConnectors(y0, 1.18, P.burntIron, P.scrapIron, P.rustPlate, P.hazardAmber, 'scrap');

  return makeNativeModel(
    'wall',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      onlyTier2: makePart(onlyTier2),
      tier3: makePart(tier3),
      ...conns,
    },
    { w: 1, h: 1, faction: RUSTBORN_FACTION }
  );
}

/**
 * `wallgate` (1x1, T1-T3): Piston Blast-Gate — twin riveted gate piers, overhead hoist beam with chains,
 * sliding armored doors (`gateDoorL`, `gateDoorR`) & T2/T3 bastion upgrades.
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (top, 4th).
 */
function buildWallGate(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 1, 1, P);

  // Twin armored flanking piers
  for (const sx of [-0.7, 0.7]) {
    body.addBeveledBox(sx, y0 + 0.88, 0, 0.36, 1.76, 0.82, 0.04, P.scrapIron);
    body.addBox(sx, y0 + 1.82, 0, 0.42, 0.12, 0.88, P.burntIron);
  }
  // Overhead welded hoist lintel girder & twin chain drops
  body.addBeveledBox(0, y0 + 1.94, 0, 1.82, 0.26, 0.42, 0.04, P.rustPlate);
  for (const cx of [-0.36, 0.36]) {
    body.addCylinder(cx, y0 + 1.56, 0, 0.04, 0.04, 0.56, 6, P.oiledSteel);
  }
  addRustbornHazard(body, 0, y0 + 0.06, 0.55, 1.56, 0.08, 0.2, 6, 'x', P);

  // Sliding armored left & right blast doors (`gateDoorL`/`gateDoorR` slide outward on `tx`)
  const gateDoorL = new MeshBuilder();
  gateDoorL.addBeveledBox(0, 0, 0, 0.56, 1.48, 0.24, 0.03, P.oiledSteel);
  addRustbornHazard(gateDoorL, 0, -0.52, 0.14, 0.5, 0.2, 0.05, 3, 'x', P);

  const gateDoorR = new MeshBuilder();
  gateDoorR.addBeveledBox(0, 0, 0, 0.56, 1.48, 0.24, 0.03, P.oiledSteel);
  addRustbornHazard(gateDoorR, 0, -0.52, 0.14, 0.5, 0.2, 0.05, 3, 'x', P);

  // T2 & T3 reinforced gate battlements
  const tier2 = new MeshBuilder();
  tier2.addBeveledBox(0, y0 + 2.22, 0, 1.82, 0.32, 0.68, 0.04, P.rustOrange);
  const tier3 = new MeshBuilder();
  addSpotlight(tier3, -0.68, y0 + 2.38, 0.18, 0.32, P);
  addSpotlight(tier3, 0.68, y0 + 2.38, 0.18, 0.32, P);

  const conns = addWallConnectors(y0, 1.18, P.burntIron, P.scrapIron, P.rustPlate, P.hazardAmber, 'scrap');

  return makeNativeModel(
    'wallgate',
    {
      body: makePart(body),
      gateDoorL: makePart(gateDoorL, [-0.29, y0 + 0.76, 0]),
      gateDoorR: makePart(gateDoorR, [0.29, y0 + 0.76, 0]),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      ...conns,
    },
    { w: 1, h: 1, faction: RUSTBORN_FACTION }
  );
}

/**
 * `wallturret` (1x1, T1-T3): Flak-Box Turret Wall — sloped armored bastion base crowned with
 * an octagonal welded gun cupola (`turret`), spotlight & twin flak barrels (`barrel`).
 * Reference: `docs/art-references/buildings/rustborn/08_walls_and_defenses.png` (top-right).
 */
function buildWallTurret(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 1, 1, P);

  // Sloped armored perimeter bastion base
  addSlopedBunker(body, 0, y0, 0, 1.56, 1.56, 1.24, 0.84, P.scrapIron, P.burntIron, P.rustPlate);
  body.addBox(0, y0 + 0.68, 0.74, 0.68, 0.16, 0.1, P.sootIron);
  body.addCylinder(0, y0 + 1.38, 0, 0.56, 0.62, 0.16, 8, P.oiledSteel);

  // T2 & T3 bastion reinforcement plates
  const tier2 = new MeshBuilder();
  for (const bx of [-0.62, 0.62]) {
    addScrapButtress(tier2, bx, y0, 0.74, 0.24, 1.12, 0.26, P, P.rustOrange);
  }
  const tier3 = new MeshBuilder();
  addRustbornHazard(tier3, 0, y0 + 1.18, 0.74, 1.32, 0.16, 0.08, 6, 'x', P);
  tier3.addPrism(0, y0 + 1.44, 0, 8, 0.74, 0.76, 0.14, P.hazardAmber);

  // Rotating armored octagonal flak cupola (`turret`, parent of `barrel`)
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.34, 0, 8, 0.54, 0.66, 0.64, P.rustPlate);
  turret.addBeveledBox(0, 0.42, 0.44, 0.52, 0.38, 0.34, 0.04, P.burntIron);
  addSpotlight(turret, 0.34, 0.66, 0.12, 0.24, P);
  turret.addCylinder(-0.28, 0.82, -0.18, 0.025, 0.03, 0.45, 6, P.corrugatedTin);

  // Twin recoiling flak barrels (`barrel`, child of `turret`)
  const barrel = new MeshBuilder();
  for (const sx of [-0.14, 0.14]) {
    barrel.addCylinder(sx, 0, 0.34, 0.065, 0.08, 0.64, 8, { ...P.oiledSteel, axis: 'z' });
    barrel.addCylinder(sx, 0, 0.66, 0.09, 0.075, 0.12, 8, { ...P.dieselEmber, axis: 'z' });
  }

  const conns = addWallConnectors(y0, 1.18, P.burntIron, P.scrapIron, P.rustPlate, P.hazardAmber, 'scrap');

  return makeNativeModel(
    'wallturret',
    {
      body: makePart(body),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      turret: makePart(turret, [0, y0 + 1.48, 0]),
      barrel: makePart(barrel, [0, 0.36, 0.38], 'turret'),
      ...conns,
    },
    { w: 1, h: 1, faction: RUSTBORN_FACTION }
  );
}

export function buildRustbornTechAndWalls(
  ctx: BuildingBuilderContext,
  P: RustbornPalette
): Record<string, ModelDef<CpuMesh>> {
  return {
    radar: buildRadar(ctx, P),
    tech: buildTech(ctx, P),
    relay_pylon: buildRelayPylon(ctx, P),
    wonder: buildWonder(ctx, P),
    wall: buildWall(ctx, P),
    wallgate: buildWallGate(ctx, P),
    wallturret: buildWallTurret(ctx, P),
  };
}
