/**
 * Rustborn Nomads (`rustborn`) Economy & Resource Structures (7 buildings):
 *   - `yard` (`4x4`, T1-T4): Convoy Camp -> Scrap Stronghold -> War-Yard Fortress -> Rust-Crown Citadel
 *   - `power` (`3x2`): Diesel Dynamo Stack
 *   - `refinery` (`4x3`, T1-T3): Slag & Ore Crusher -> Twin Rotary Cracker -> Catalytic Nitro-Cracker
 *   - `silo` (`2x3`, T1-T2): Bolted Hopper Tank
 *   - `extractor` (`3x2`, T1-T3): Scrapyard Smelt-Kiln -> Twin-Blower Arc Kiln -> Supercharged V12 Blast-Kiln
 *   - `alloysilo` (`3x2`, T1-T2): Scrap Ingot Cage
 *   - `geotap` (`3x3`): Borehole Steam Rig
 *
 * Authoritative Google Nano Banana 3 references:
 *   - `docs/art-references/buildings/rustborn/01_style_anchor.png`
 *   - `docs/art-references/buildings/rustborn/02_yard_t1_t4.png`
 *   - `docs/art-references/buildings/rustborn/03_refinery_t1_t3.png`
 *   - `docs/art-references/buildings/rustborn/04_extractor_t1_t3.png`
 *   - `docs/art-references/buildings/rustborn/06_economy_storage.png`
 */

import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addDockRamp,
  addFlangedStack,
  addGantryFrame,
  addHoloRingAssembly,
  addPipeRun,
  addSlopedBunker,
  addTrussTower,
  addUpgradeScaffold,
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
  addV12DieselBlock,
  type RustbornPalette,
} from './palette.js';

/**
 * `yard` (4x4): Convoy Camp (T1) -> Scrap Stronghold (T2) -> War-Yard Fortress (T3) -> Rust-Crown Citadel (T4).
 * Reference: `docs/art-references/buildings/rustborn/02_yard_t1_t4.png`.
 */
function buildYard(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 4, 4, P);

  // Permanent ground convoy core + central steel work deck + front approach plate
  body.addBeveledBox(0, y0 + 0.14, 0, 6.2, 0.28, 6.2, 0.06, P.burntIron);
  body.addBox(0, y0 + 0.3, 0, 5.4, 0.08, 5.4, P.scrapIron);
  addDockRamp(body, 0, y0 + 0.22, 3.25, 2.2, 1.05, P.corrugatedTin, P.rustPlate, P.strobeAmber, '+z');
  addFuelDrumCluster(body, -2.75, y0 + 0.28, 2.2, P, 3);
  addTireStack(body, 2.65, y0 + 0.28, 2.55, P);

  // T1 ONLY: Convoy Camp — parked tracked Nomad Land-Train command rig under twin canvas tarps
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addTrackAssembly(-1.15, y0 + 0.44, 0.35, 3.2, 0.44, 0.52, {
    beltColor: P.sootIron.color,
    frameColor: P.burntIron.color,
    fenderColor: P.rustPlate.color,
  });
  onlyTier1.addTrackAssembly(0.65, y0 + 0.44, 0.35, 3.2, 0.44, 0.52, {
    beltColor: P.sootIron.color,
    frameColor: P.burntIron.color,
    fenderColor: P.rustPlate.color,
  });
  // Armored command cab + sleeping/workshop box trailer
  onlyTier1.addBeveledBox(-0.25, y0 + 1.02, 1.32, 1.48, 0.92, 1.18, 0.05, P.rustPlate);
  addWindowBank(onlyTier1, -0.25, y0 + 1.12, 1.92, 1.18, 0.32, 0.06, 2, P.sootIron, P.weldArc, 'x');
  onlyTier1.addBeveledBox(-0.25, y0 + 1.24, -0.42, 1.72, 1.28, 2.24, 0.06, P.scrapIron);
  onlyTier1.addBox(-0.25, y0 + 1.9, -0.42, 1.76, 0.1, 2.28, P.rustOrange);
  // Twin curved diesel stacks behind cab + flanking sun-bleached canvas camp awnings
  addFlangedStack(onlyTier1, -0.68, y0 + 1.88, -1.25, 0.13, 0.17, 1.18, P.burntIron, P.scrapIron, P.dieselEmber);
  addFlangedStack(onlyTier1, 0.18, y0 + 1.88, -1.25, 0.13, 0.17, 1.06, P.burntIron, P.scrapIron, P.dieselEmber);
  addScrapAwning(onlyTier1, -2.05, y0 + 0.28, -0.25, 1.55, 1.38, 2.2, P, P.tarpCanvas, 1);
  addScrapAwning(onlyTier1, 1.75, y0 + 0.28, -0.25, 1.65, 1.42, 2.25, P, P.tarpCanvas, 1);
  // Field generator box & supply crates
  onlyTier1.addBeveledBox(-2.55, y0 + 0.6, 1.45, 0.72, 0.64, 0.95, 0.04, P.hazardAmber);
  onlyTier1.addBeveledBox(2.25, y0 + 0.68, -1.65, 1.25, 0.8, 1.15, 0.04, P.rustPlate);

  // T2+ ADDITIVE: Scrap Stronghold — welded perimeter bulkhead wall with steel buttresses & central keep
  const tier2 = new MeshBuilder();
  const wallH = 1.42;
  // Fortified scrap-plate compound walls (leaving front blast gate bay open)
  tier2.addBeveledBox(0, y0 + 0.28 + wallH * 0.5, -2.92, 6.2, wallH, 0.52, 0.04, P.scrapIron);
  tier2.addBeveledBox(-2.92, y0 + 0.28 + wallH * 0.5, 0, 0.52, wallH, 6.2, 0.04, P.scrapIron);
  tier2.addBeveledBox(2.92, y0 + 0.28 + wallH * 0.5, 0, 0.52, wallH, 6.2, 0.04, P.scrapIron);
  tier2.addBeveledBox(-1.95, y0 + 0.28 + wallH * 0.5, 2.92, 2.3, wallH, 0.52, 0.04, P.scrapIron);
  tier2.addBeveledBox(1.95, y0 + 0.28 + wallH * 0.5, 2.92, 2.3, wallH, 0.52, 0.04, P.scrapIron);
  // Front armored shutter gate + hazard lintel
  tier2.addBeveledBox(0, y0 + 0.98, 2.86, 1.78, 1.32, 0.28, 0.04, P.oiledSteel);
  addRustbornHazard(tier2, 0, y0 + 1.72, 2.98, 2.1, 0.16, 0.12, 6, 'x', P);
  // Diagonal outer buttress ribs around perimeter
  for (const bx of [-2.4, -1.2, 1.2, 2.4]) {
    addScrapButtress(tier2, bx, y0 + 0.28, 3.24, 0.24, 1.24, 0.36, P, P.burntIron);
    addScrapButtress(tier2, bx, y0 + 0.28, -3.24, 0.24, 1.24, 0.36, P, P.burntIron);
  }
  for (const bz of [-2.0, 0, 2.0]) {
    addScrapButtress(tier2, -3.24, y0 + 0.28, bz, 0.36, 1.24, 0.24, P, P.burntIron);
    addScrapButtress(tier2, 3.24, y0 + 0.28, bz, 0.36, 1.24, 0.24, P, P.burntIron);
  }
  // Central welded stronghold keep base
  addSlopedBunker(tier2, 0, y0 + 0.28, -0.35, 3.6, 3.2, 1.82, 0.82, P.scrapIron, P.rustPlate, P.burntIron);

  // T2 ONLY: Glowing amber watchtower bridge crowning the Scrap Stronghold
  const onlyTier2 = new MeshBuilder();
  onlyTier2.addBeveledBox(0, y0 + 2.66, -0.35, 2.15, 1.05, 1.95, 0.05, P.rustOrange);
  addWindowBank(onlyTier2, 0, y0 + 2.74, 0.64, 1.78, 0.38, 0.08, 4, P.sootIron, P.weldArc, 'x');
  addWindowBank(onlyTier2, 1.09, y0 + 2.74, -0.35, 0.08, 0.38, 1.48, 3, P.sootIron, P.weldArc, 'z');
  onlyTier2.addBeveledBox(0, y0 + 3.26, -0.35, 2.38, 0.16, 2.18, 0.04, P.burntIron);
  addSpotlight(onlyTier2, -0.95, y0 + 3.34, 0.55, 0.45, P);

  // T3+ ADDITIVE: War-Yard Fortress — stacked shipping containers, massive V12 diesel engine & furnace
  const tier3 = new MeshBuilder();
  addShippingContainer(tier3, -0.65, y0 + 2.12, -0.2, 2.4, 1.12, 1.48, P, P.rustOrange, 5);
  addShippingContainer(tier3, -0.55, y0 + 3.26, -0.35, 2.15, 1.06, 1.38, P, P.rustPlate, 4);
  // Supercharged V12 diesel engine mounted on the container deck + furnace grate
  addV12DieselBlock(tier3, -0.45, y0 + 4.34, -0.35, 1.05, P, 'x');
  tier3.addBeveledBox(1.42, y0 + 2.68, 0.25, 1.42, 1.18, 1.56, 0.05, P.oiledSteel);
  addWindowBank(tier3, 1.42, y0 + 2.64, 1.05, 1.05, 0.42, 0.08, 4, P.burntIron, P.dieselEmber, 'x');
  // Spiked iron parapet crenellations along compound wall
  for (let i = -2; i <= 2; i++) {
    tier3.addCone(i * 1.15, y0 + 1.98, 2.94, 0.09, 0.44, 5, P.burntIron);
    tier3.addCone(i * 1.15, y0 + 1.98, -2.94, 0.09, 0.44, 5, P.burntIron);
  }
  // Rear twin furnace exhaust stacks
  addFlangedStack(tier3, -1.75, y0 + 2.1, -2.25, 0.22, 0.3, 2.55, P.burntIron, P.rustPlate, P.dieselEmber);
  addFlangedStack(tier3, -0.92, y0 + 2.1, -2.25, 0.2, 0.28, 2.35, P.burntIron, P.rustPlate, P.dieselEmber);
  // Secondary opposing jib crane on right parapet
  addScrapJibCrane(tier3, 2.35, y0 + 1.72, -1.85, 1.65, 1.48, P, 0.7, 0.7);

  // T4 ADDITIVE: Rust-Crown Citadel — 4 corner bastion towers, floodlights, soaring keep & Jagged Rust Crown
  const tier4 = new MeshBuilder();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * 2.96;
      const tz = sz * 2.96;
      tier4.addPrism(tx, y0 + 1.58, tz, 8, 0.62, 0.74, 2.6, P.scrapIron);
      tier4.addPrism(tx, y0 + 2.96, tz, 8, 0.74, 0.68, 0.24, P.rustPlate);
      addSpotlight(tier4, tx, y0 + 3.08, tz, 0.65, P);
    }
  }
  // Soaring upper citadel tower & glowing war-furnace bridge
  tier4.addPrism(0, y0 + 5.18, -0.35, 8, 1.05, 1.34, 1.72, P.burntIron);
  addWindowBank(tier4, 0, y0 + 5.45, 0.72, 1.42, 0.36, 0.08, 4, P.sootIron, P.weldArc, 'x');
  // Iconic Jagged Welded Rust-Crown ring + 8 spiked crown teeth
  addHoloRingAssembly(tier4, 1.24, 8, 0.2, 0.42, P.rustOrange, y0 + 6.18);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sx = Math.cos(a) * 1.26;
    const sz = -0.35 + Math.sin(a) * 1.26;
    tier4.addCone(sx, y0 + 6.72, sz, 0.14, 0.84, 4, i % 2 === 0 ? P.hazardAmber : P.rustPlate);
  }
  // Triple blazing rear furnace stacks
  addFlangedStack(tier4, 0.65, y0 + 2.1, -2.35, 0.24, 0.32, 3.05, P.rustPlate, P.burntIron, P.moltenAlloy);
  addFlangedStack(tier4, 1.42, y0 + 2.1, -2.35, 0.22, 0.3, 2.85, P.rustPlate, P.burntIron, P.moltenAlloy);

  // Articulated main jib crane (rotates while building!)
  const crane = new MeshBuilder();
  addScrapJibCrane(crane, 0, 0, 0, 2.25, 1.95, P, -0.45, 0.9);

  // Communications mast & rotating dish
  const radar = new MeshBuilder();
  radar.addCylinder(0, 0.35, 0, 0.07, 0.1, 0.7, 6, P.oiledSteel);
  radar.addPrism(0, 0.72, 0.14, 8, 0.46, 0.12, 0.24, { ...P.chalkStencil, rot: [0.95, 0, 0] });
  radar.addCone(0, 0.78, 0.32, 0.06, 0.24, 6, { ...P.dieselEmber, rot: [1.2, 0, 0] });

  // Pulsing convoy beacon lamp
  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.12, 0, 0.16, 0.2, 0.24, 8, P.strobeEmber);

  // Upgrade scaffold rig
  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 4, 4, y0, 4.6, P.hazardAmber, P.dieselEmber, 'scrap');

  const parts: Record<string, ModelPart<CpuMesh>> = {
    body: makePart(body),
    onlyTier1: makePart(onlyTier1),
    tier2: makePart(tier2),
    onlyTier2: makePart(onlyTier2),
    tier3: makePart(tier3),
    tier4: makePart(tier4),
    crane: makePart(crane, [-2.15, y0 + 1.85, -1.65]),
    radar: makePart(radar, [1.85, y0 + 2.2, -1.9]),
    beacon: makePart(beacon, [-2.15, y0 + 2.35, -1.65]),
    upgradeRig: makePart(upgradeRig),
  };

  return makeNativeModel('yard', parts, {
    w: 4,
    h: 4,
    faction: RUSTBORN_FACTION,
    smokeAnchors: [
      [-1.75, y0 + 4.72, -2.25, 3],
      [-0.92, y0 + 4.52, -2.25, 3],
    ],
  });
}

/**
 * `power` (3x2): Diesel Dynamo Stack — stacked containers, glowing flywheel generator, blazing firebox & twin stacks.
 * Reference: `docs/art-references/buildings/rustborn/06_economy_storage.png`.
 */
function buildPower(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 3, 2, P);

  // Left stacked shipping container fuel bunker
  addShippingContainer(body, -1.78, y0, -0.15, 1.56, 1.02, 2.25, P, P.rustOrange, 4);
  addShippingContainer(body, -1.78, y0 + 1.04, -0.25, 1.48, 0.96, 2.02, P, P.rustPlate, 4);
  addFuelDrumCluster(body, -1.95, y0, 1.3, P, 2);

  // Central diesel boiler & generator housing + blazing front coal/diesel firebox
  body.addBeveledBox(0.35, y0 + 0.94, -0.18, 2.38, 1.88, 2.35, 0.08, P.scrapIron);
  body.addBeveledBox(0.35, y0 + 1.92, -0.18, 2.1, 0.16, 2.05, 0.04, P.corrugatedTin);
  // Open glowing furnace hearth facing +Z
  body.addBox(0.35, y0 + 0.56, 1.02, 1.18, 0.86, 0.24, P.burntIron);
  body.addBox(0.35, y0 + 0.54, 1.09, 0.92, 0.62, 0.14, P.dieselEmber);
  body.addBox(0.35, y0 + 0.44, 1.15, 0.72, 0.34, 0.08, P.weldArc);
  addRustbornHazard(body, 0.35, y0 + 1.06, 1.06, 1.32, 0.12, 0.14, 6, 'x', P);

  // Overhead steam pipes connecting containers -> dynamo -> boiler
  addPipeRun(
    body,
    [
      [-1.02, y0 + 1.72, -0.45],
      [-0.4, y0 + 2.15, -0.45],
      [0.25, y0 + 1.98, -0.45],
    ],
    0.12,
    P.corrugatedTin,
    P.burntIron
  );

  // Twin rear tapered brick/iron smokestacks
  addFlangedStack(body, 0.05, y0 + 1.85, -1.05, 0.22, 0.32, 1.92, P.rustPlate, P.burntIron, P.dieselEmber);
  addFlangedStack(body, 0.95, y0 + 1.85, -1.05, 0.2, 0.29, 1.78, P.rustPlate, P.burntIron, P.dieselEmber);

  // Right-side ceramic insulator transformer cabinet
  body.addBeveledBox(2.08, y0 + 0.62, 0.35, 0.96, 1.24, 1.35, 0.05, P.oiledSteel);
  addWindowBank(body, 2.08, y0 + 0.78, 1.04, 0.64, 0.28, 0.06, 2, P.sootIron, P.weldArc, 'x');
  for (const dz of [-0.28, 0.28]) {
    body.addCylinder(2.08, y0 + 1.54, 0.35 + dz, 0.1, 0.16, 0.62, 8, P.chalkStencil);
    body.addCylinder(2.08, y0 + 1.88, 0.35 + dz, 0.07, 0.07, 0.1, 6, P.arcCyan);
  }

  // Spinning primary copper-wound dynamo flywheel (rotates around Y on top cradle)
  const turbine = new MeshBuilder();
  turbine.addCylinder(0, 0.18, 0, 0.64, 0.64, 0.22, 10, P.oiledSteel);
  turbine.addCylinder(0, 0.18, 0, 0.44, 0.44, 0.28, 8, P.dieselEmber);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    turbine.addBox(Math.cos(a) * 0.34, 0.22, Math.sin(a) * 0.34, 0.56, 0.1, 0.1, {
      ...P.hazardAmber,
      rot: [0, -a, 0],
    });
  }

  // Secondary counter-rotating supercharger cooling fan
  const turbine2 = new MeshBuilder();
  turbine2.addCylinder(0, 0.12, 0, 0.42, 0.42, 0.14, 8, P.burntIron);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    turbine2.addBox(Math.cos(a) * 0.22, 0.14, Math.sin(a) * 0.22, 0.36, 0.08, 0.09, {
      ...P.corrugatedTin,
      rot: [0, -a, 0],
    });
  }

  // Exhaust louver flap (`heatVent` pivots open under grid load)
  const heatVent = new MeshBuilder();
  heatVent.addBeveledBox(0, 0.04, 0.28, 0.96, 0.09, 0.56, 0.02, P.burntIron);
  heatVent.addBox(0, 0.02, 0.28, 0.82, 0.06, 0.38, P.dieselEmber);

  return makeNativeModel(
    'power',
    {
      body: makePart(body),
      turbine: makePart(turbine, [-0.52, y0 + 2.02, 0.22]),
      turbine2: makePart(turbine2, [1.2, y0 + 1.98, 0.28]),
      heatVent: makePart(heatVent, [0.35, y0 + 1.98, 0.45]),
    },
    {
      w: 3,
      h: 2,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [
        [0.05, y0 + 3.82, -1.05],
        [0.95, y0 + 3.68, -1.05],
      ],
    }
  );
}

/**
 * `refinery` (4x3): T1 Slag & Ore Crusher -> T2 Twin Rotary Cracker (side ramps!) -> T3 Catalytic Nitro-Cracker.
 * Reference: `docs/art-references/buildings/rustborn/03_refinery_t1_t3.png`.
 */
function buildRefinery(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 4, 3, P);

  // Front primary harvester unload ramp (+z) & heavy riveted crusher hopper mouth
  addDockRamp(body, -1.05, y0 + 0.18, 2.08, 1.95, 1.48, P.corrugatedTin, P.rustPlate, P.strobeAmber, '+z');
  // Trapezoidal flared ore intake hopper framing `hopperCargo`
  body.addBeveledBox(-1.05, y0 + 0.62, 0.42, 2.25, 0.96, 1.65, 0.06, P.burntIron);
  body.addBox(-1.05, y0 + 1.14, 1.2, 2.38, 0.18, 0.16, P.hazardAmber);
  body.addBox(-1.05, y0 + 1.14, -0.36, 2.38, 0.18, 0.16, P.hazardAmber);
  body.addBox(-2.14, y0 + 1.14, 0.42, 0.18, 0.18, 1.72, P.rustPlate);
  body.addBox(0.04, y0 + 1.14, 0.42, 0.18, 0.18, 1.72, P.rustPlate);

  // Rear corrugated crusher shed & refinery processing hall
  addShippingContainer(body, 1.45, y0, -0.78, 3.35, 1.78, 2.65, P, P.rustPlate, 6);
  // Sloped corrugated iron gable roof on crusher house
  body.addBeveledBox(1.45, y0 + 2.08, -0.78, 3.55, 0.48, 2.82, 0.08, P.rustOrange);
  addWindowBank(body, 1.45, y0 + 1.28, 0.58, 2.2, 0.36, 0.08, 4, P.sootIron, P.dieselEmber, 'x');

  // Side conveyor belt chute + slag dump hopper + fuel drums
  body.addBox(0.95, y0 + 0.72, 1.38, 1.85, 0.18, 0.56, { ...P.oiledSteel, rot: [0, 0, -0.22] });
  body.addBeveledBox(2.45, y0 + 0.54, 1.68, 1.15, 0.72, 1.05, 0.05, P.rustPlate);
  addFuelDrumCluster(body, -2.95, y0, 1.65, P, 3);

  // Base T1 smokestack
  addFlangedStack(body, 2.55, y0 + 2.15, -1.65, 0.2, 0.28, 1.65, P.burntIron, P.scrapIron, P.dieselEmber);

  // T1 ONLY: Low corrugated roof vent cowl & single intake chute
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addBeveledBox(-1.05, y0 + 1.12, -1.25, 1.65, 1.18, 1.42, 0.05, P.scrapIron);
  addPipeRun(
    onlyTier1,
    [
      [-0.35, y0 + 1.48, -1.15],
      [0.35, y0 + 1.48, -1.15],
    ],
    0.14,
    P.corrugatedTin,
    P.burntIron
  );

  // T2+ ADDITIVE: Twin Rotary Cracker — bolted scrap side-ramps (+x / -x!), heavy drum housings, jib crane & triple stacks
  const tier2 = new MeshBuilder();
  // Bolted scrap side-ramps for multi-edge harvester unloading!
  addDockRamp(tier2, -3.32, y0 + 0.16, 0.38, 1.15, 1.68, P.rustPlate, P.hazardAmber, P.strobeAmber, '-x');
  addDockRamp(tier2, 3.32, y0 + 0.16, 0.38, 1.15, 1.68, P.rustPlate, P.hazardAmber, P.strobeAmber, '+x');
  // Twin armored rotary cracker drum cheek plates + hazard bands
  for (const dz of [-0.08, 0.92]) {
    tier2.addCylinder(-1.05, y0 + 1.44, dz, 0.68, 0.68, 0.28, 10, { ...P.burntIron, axis: 'x' });
    tier2.addCylinder(-1.05, y0 + 1.44, dz, 0.72, 0.72, 0.1, 10, { ...P.hazardAmber, axis: 'x' });
  }
  addScrapJibCrane(tier2, -2.45, y0 + 1.42, -1.45, 1.55, 1.42, P, 0.75, 0.65);
  addFlangedStack(tier2, 1.65, y0 + 2.25, -1.65, 0.18, 0.26, 1.85, P.oiledSteel, P.burntIron, P.dieselEmber);
  addFlangedStack(tier2, 0.85, y0 + 2.25, -1.65, 0.16, 0.23, 1.58, P.oiledSteel, P.burntIron, P.dieselEmber);

  // T3 ADDITIVE: Catalytic Nitro-Cracker — derrick flare tower, glowing catalytic reactor drums & overhead catwalk
  const tier3 = new MeshBuilder();
  addTrussTower(tier3, -0.45, y0 + 2.05, -1.55, 1.18, 1.18, 2.75, P.rustPlate, P.burntIron);
  // Blazing flare stack crown
  tier3.addCylinder(-0.45, y0 + 4.95, -1.55, 0.26, 0.32, 0.36, 8, P.burntIron);
  tier3.addCone(-0.45, y0 + 5.42, -1.55, 0.28, 0.68, 6, P.moltenAlloy);
  tier3.addCone(-0.45, y0 + 5.34, -1.55, 0.16, 0.42, 6, P.weldArc);
  // Glowing pressurized Vitrix catalytic reactor columns + catwalk deck
  tier3.addBeveledBox(1.25, y0 + 2.48, -0.42, 2.55, 0.14, 1.85, 0.03, P.corrugatedTin);
  for (const [rx, rz] of [
    [1.15, -0.42],
    [-1.95, -1.25],
  ] as const) {
    tier3.addCylinder(rx, y0 + 3.12, rz, 0.46, 0.48, 1.38, 10, P.scrapIron);
    tier3.addCylinder(rx, y0 + 3.12, rz, 0.5, 0.5, 0.42, 10, P.vitrixSlag);
    tier3.addCylinder(rx, y0 + 3.85, rz, 0.34, 0.46, 0.22, 10, P.hazardAmber);
  }
  addPipeRun(
    tier3,
    [
      [-1.95, y0 + 3.92, -1.25],
      [-0.45, y0 + 4.35, -1.55],
      [1.15, y0 + 3.92, -0.42],
    ],
    0.13,
    P.corrugatedTin,
    P.weldedBrass
  );

  // Raw Vitrix ore pile scaling vertically inside the intake hopper (`hopperCargo`)
  const hopperCargo = new MeshBuilder();
  hopperCargo.addCrystalCluster(0, 0.08, 0, 5, 0.72, 0.78, {
    coreColor: P.vitrixSlag.color,
    midColor: P.vitrixSlag.color,
    deepColor: P.oxidizedCopper.color,
    emissive: 1.25,
    seed: 41,
  });
  hopperCargo.addPrism(-0.32, 0.34, 0.18, 6, 0.28, 0.38, 0.52, P.vitrixSlag);
  hopperCargo.addPrism(0.36, 0.32, -0.14, 6, 0.24, 0.35, 0.48, P.vitrixSlag);

  // Rotating spiked rock-crusher rotor assembly (`crusher` spins around Y)
  const crusher = new MeshBuilder();
  crusher.addCylinder(0, 0.24, 0, 0.36, 0.36, 0.48, 8, P.oiledSteel);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    crusher.addBeveledBox(Math.cos(a) * 0.52, 0.26, Math.sin(a) * 0.52, 0.46, 0.26, 0.14, 0.02, {
      ...P.hazardAmber,
      rot: [0, -a, 0],
    });
    crusher.addCone(Math.cos(a) * 0.78, 0.28, Math.sin(a) * 0.78, 0.09, 0.24, 4, {
      ...P.corrugatedTin,
      rot: [0, -a, -Math.PI * 0.5],
    });
  }

  // Refinery status beacon
  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.12, 0, 0.14, 0.18, 0.24, 8, P.strobeEmber);

  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 4, 3, y0, 4.1, P.hazardAmber, P.vitrixSlag, 'scrap');

  return makeNativeModel(
    'refinery',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      hopperCargo: makePart(hopperCargo, [-1.05, y0 + 0.65, 0.42]),
      crusher: makePart(crusher, [-1.05, y0 + 1.24, 0.42]),
      beacon: makePart(beacon, [2.75, y0 + 2.38, 0.42]),
      upgradeRig: makePart(upgradeRig),
    },
    {
      w: 4,
      h: 3,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [
        [2.55, y0 + 3.85, -1.65, 1],
        [1.65, y0 + 4.15, -1.65, 2],
      ],
    }
  );
}

/**
 * `silo` (2x3): Bolted Hopper Tank — quad clustered riveted tanks with sight-glass fill & T2 upper deck expansion.
 * Reference: `docs/art-references/buildings/rustborn/06_economy_storage.png`.
 */
function buildSilo(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 2, 3, P);

  // Quad riveted cylindrical pressure tanks on steel leg cradles
  const tankCoords: ReadonlyArray<readonly [number, number]> = [
    [-0.78, -0.92],
    [0.78, -0.92],
    [-0.78, 0.92],
    [0.78, 0.92],
  ];
  for (const [tx, tz] of tankCoords) {
    body.addCylinder(tx, y0 + 0.22, tz, 0.64, 0.72, 0.36, 10, P.burntIron);
    body.addCylinder(tx, y0 + 1.18, tz, 0.66, 0.66, 1.56, 10, P.scrapIron);
    body.addCylinder(tx, y0 + 1.0, tz, 0.7, 0.7, 0.1, 10, P.rustPlate);
    body.addCylinder(tx, y0 + 1.56, tz, 0.7, 0.7, 0.1, 10, P.rustPlate);
    body.addPrism(tx, y0 + 2.1, tz, 10, 0.36, 0.66, 0.28, P.corrugatedTin);
    // Sight glass collar framing vertical glowing fill indicator
    body.addBox(tx, y0 + 1.18, tz + (tz > 0 ? 0.67 : -0.67), 0.3, 1.24, 0.08, P.burntIron);
  }
  // Overhead manifold pipe ring linking all 4 hopper tanks
  addPipeRun(
    body,
    [
      [-0.78, y0 + 2.26, -0.92],
      [0.78, y0 + 2.26, -0.92],
      [0.78, y0 + 2.26, 0.92],
      [-0.78, y0 + 2.26, 0.92],
      [-0.78, y0 + 2.26, -0.92],
    ],
    0.1,
    P.corrugatedTin,
    P.weldedBrass
  );
  // Base manifold piping around deck
  addPipeRun(
    body,
    [
      [-1.38, y0 + 0.24, 1.75],
      [1.38, y0 + 0.24, 1.75],
    ],
    0.09,
    P.rustPlate,
    P.burntIron
  );

  // T2 ADDITIVE: Elevated steel girder catwalk + upper twin-deck pressure expansion cylinders
  const tier2 = new MeshBuilder();
  addGantryFrame(tier2, 0, y0, 0, 3.15, 4.65, 2.18, 0.16, P.burntIron, P.hazardAmber);
  tier2.addBeveledBox(0, y0 + 2.26, 0, 3.25, 0.12, 4.75, 0.03, P.corrugatedTin);
  for (const [tx, tz] of tankCoords) {
    tier2.addCylinder(tx, y0 + 3.22, tz, 0.58, 0.62, 1.76, 10, P.rustPlate);
    tier2.addCylinder(tx, y0 + 3.22, tz, 0.64, 0.64, 0.1, 10, P.burntIron);
    tier2.addPrism(tx, y0 + 4.22, tz, 10, 0.3, 0.58, 0.26, P.rustOrange);
  }
  addPipeRun(
    tier2,
    [
      [-0.78, y0 + 4.38, -0.92],
      [0.78, y0 + 4.38, 0.92],
    ],
    0.09,
    P.corrugatedTin,
    P.weldedBrass
  );

  // Glowing Vitrix fill gauges scaling vertically (`cargo` anchored at base y0 + 0.58)
  const cargo = new MeshBuilder();
  for (const [tx, tz] of tankCoords) {
    const faceZ = tz + (tz > 0 ? 0.72 : -0.72);
    cargo.addBox(tx, 0.6, faceZ, 0.2, 1.18, 0.08, P.vitrixSlag);
  }
  cargo.addCylinder(0, 0.85, 0, 0.32, 0.32, 1.68, 8, P.vitrixSlag);

  // Top pressure relief valve (pulses when storage >= 85% full)
  const pressureValve = new MeshBuilder();
  pressureValve.addCylinder(0, 0.18, 0, 0.2, 0.24, 0.36, 8, P.weldedBrass);
  pressureValve.addCylinder(0, 0.4, 0, 0.28, 0.28, 0.1, 8, P.warningRed);

  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 2, 3, y0, 3.8, P.hazardAmber, P.vitrixSlag, 'scrap');

  return makeNativeModel(
    'silo',
    {
      body: makePart(body),
      tier2: makePart(tier2),
      cargo: makePart(cargo, [0, y0 + 0.58, 0]),
      pressureValve: makePart(pressureValve, [0, y0 + 2.38, 0]),
      upgradeRig: makePart(upgradeRig),
    },
    { w: 2, h: 3, faction: RUSTBORN_FACTION }
  );
}

/**
 * `extractor` (3x2): T1 Scrapyard Smelt-Kiln -> T2 Twin-Blower Arc Kiln -> T3 Supercharged V12 Blast-Kiln.
 * Reference: `docs/art-references/buildings/rustborn/04_extractor_t1_t3.png`.
 */
function buildExtractor(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 3, 2, P);

  // Left scrap intake hopper trough & conveyor rollers
  body.addBeveledBox(-1.42, y0 + 0.38, 0.55, 1.92, 0.72, 1.48, 0.05, P.burntIron);
  body.addBox(-1.42, y0 + 0.78, 1.24, 2.02, 0.14, 0.14, P.hazardAmber);
  body.addBox(-1.42, y0 + 0.78, -0.14, 2.02, 0.14, 0.14, P.hazardAmber);

  // Right furnace hearth plinth + base riveted kiln body
  body.addBeveledBox(1.08, y0 + 0.76, -0.15, 2.35, 1.52, 2.28, 0.06, P.scrapIron);
  body.addBox(1.08, y0 + 0.62, 1.02, 1.08, 0.84, 0.18, P.burntIron);
  body.addBox(1.08, y0 + 0.58, 1.08, 0.82, 0.6, 0.12, P.moltenAlloy);
  addFuelDrumCluster(body, 2.35, y0, 1.18, P, 2);
  addFlangedStack(body, 1.75, y0 + 1.52, -0.95, 0.19, 0.27, 1.78, P.rustPlate, P.burntIron, P.dieselEmber);

  // T1 ONLY: Giant buzzsaw shredder hood + corrugated corrugated tin awning shed
  const onlyTier1 = new MeshBuilder();
  onlyTier1.addCylinder(-2.22, y0 + 0.96, 0.52, 0.62, 0.62, 0.12, 12, { ...P.corrugatedTin, axis: 'x' });
  onlyTier1.addCylinder(-2.22, y0 + 1.02, 0.52, 0.68, 0.68, 0.24, 8, { ...P.rustOrange, axis: 'x' });
  addScrapAwning(onlyTier1, -0.48, y0, -0.58, 1.95, 1.56, 1.42, P, P.corrugatedTin, 1);
  addScrapJibCrane(onlyTier1, 2.15, y0 + 0.95, -0.55, 1.15, 1.15, P, -0.7, 0.7);

  // T2+ ADDITIVE: Tall welded A-frame chain hoist gantry + twin centrifugal air blowers + twin stacks
  const tier2 = new MeshBuilder();
  // Iconic tall A-frame gantry over the scrap hopper
  for (const sz of [-0.95, 0.95]) {
    tier2.addPipe(
      [
        [-2.38, y0, sz],
        [-1.62, y0 + 2.85, sz * 0.52],
      ],
      0.11,
      6,
      P.rustPlate
    );
    tier2.addPipe(
      [
        [-0.86, y0, sz],
        [-1.62, y0 + 2.85, sz * 0.52],
      ],
      0.11,
      6,
      P.rustPlate
    );
  }
  tier2.addBeveledBox(-1.62, y0 + 2.9, 0, 0.28, 0.26, 2.18, 0.03, P.hazardAmber);
  tier2.addCylinder(-1.62, y0 + 2.18, 0.22, 0.04, 0.04, 1.28, 6, P.sootIron);
  tier2.addBeveledBox(-1.62, y0 + 1.54, 0.22, 0.56, 0.42, 0.56, 0.04, P.corrugatedTin);
  // Twin snail-shell air blowers along right-front skirt
  for (const bx of [0.55, 1.48]) {
    tier2.addCylinder(bx, y0 + 0.52, 1.42, 0.36, 0.36, 0.32, 10, { ...P.oiledSteel, axis: 'z' });
    tier2.addCylinder(bx, y0 + 0.52, 1.59, 0.22, 0.22, 0.08, 8, { ...P.hazardAmber, axis: 'z' });
  }
  addFlangedStack(tier2, 0.92, y0 + 1.52, -0.95, 0.18, 0.25, 2.05, P.burntIron, P.scrapIron, P.dieselEmber);

  // T3 ADDITIVE: Supercharged V12 Blast-Kiln — exposed V12 diesel block, blazing molten slag sluice & ingot molds
  const tier3 = new MeshBuilder();
  addV12DieselBlock(tier3, 1.08, y0 + 1.56, -0.15, 0.92, P, 'x');
  // Glowing molten alloy pour trough descending into casting molds
  tier3.addBox(0.32, y0 + 0.58, 1.18, 0.56, 0.14, 1.12, { ...P.burntIron, rot: [0.42, 0, 0] });
  tier3.addBox(0.32, y0 + 0.65, 1.18, 0.34, 0.08, 1.06, { ...P.moltenAlloy, rot: [0.42, 0, 0] });
  tier3.addBeveledBox(0.32, y0 + 0.16, 1.62, 0.92, 0.22, 0.62, 0.03, P.burntIron);
  tier3.addBox(0.32, y0 + 0.28, 1.62, 0.72, 0.06, 0.44, P.weldArc);
  // Freshly cast stacked rust-bronze alloy ingots
  for (let i = 0; i < 3; i++) {
    tier3.addBeveledBox(1.42 + i * 0.28, y0 + 0.14, 1.56, 0.22, 0.16, 0.42, 0.02, P.weldedBrass);
  }
  addFlangedStack(tier3, 1.35, y0 + 2.38, -0.95, 0.2, 0.28, 1.55, P.rustPlate, P.burntIron, P.moltenAlloy);

  // Raw scrap heap inside intake trough (`hopperCargo` scales Y)
  const hopperCargo = new MeshBuilder();
  hopperCargo.addBeveledBox(-0.26, 0.22, 0.1, 0.74, 0.34, 0.62, 0.03, { ...P.corrugatedTin, rot: [0.18, 0.4, -0.14] });
  hopperCargo.addBeveledBox(0.28, 0.28, -0.12, 0.68, 0.3, 0.56, 0.03, { ...P.rustPlate, rot: [-0.22, -0.35, 0.2] });
  hopperCargo.addBox(0, 0.36, 0.04, 1.24, 0.12, 0.16, { ...P.oiledSteel, rot: [0.12, 0.26, -0.28] });

  // Rotating furnace agitator drum (`kilnDrum` spins around Y atop smelter)
  const kilnDrum = new MeshBuilder();
  kilnDrum.addCylinder(0, 0.32, 0, 0.76, 0.84, 0.62, 10, P.rustOrange);
  kilnDrum.addCylinder(0, 0.32, 0, 0.88, 0.88, 0.12, 10, P.burntIron);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    kilnDrum.addBox(Math.cos(a) * 0.86, 0.32, Math.sin(a) * 0.86, 0.14, 0.48, 0.22, {
      ...P.dieselEmber,
      rot: [0, -a, 0],
    });
  }

  // Heat vent louver on smelter casing
  const heatVent = new MeshBuilder();
  heatVent.addBeveledBox(0, 0.04, 0.22, 0.82, 0.08, 0.44, 0.02, P.burntIron);
  heatVent.addBox(0, 0.02, 0.22, 0.68, 0.05, 0.3, P.moltenAlloy);

  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.12, 0, 0.13, 0.17, 0.22, 8, P.strobeEmber);

  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 3, 2, y0, 3.6, P.hazardAmber, P.moltenAlloy, 'scrap');

  return makeNativeModel(
    'extractor',
    {
      body: makePart(body),
      onlyTier1: makePart(onlyTier1),
      tier2: makePart(tier2),
      tier3: makePart(tier3),
      hopperCargo: makePart(hopperCargo, [-1.42, y0 + 0.52, 0.55]),
      kilnDrum: makePart(kilnDrum, [0.35, y0 + 1.52, -0.15]),
      heatVent: makePart(heatVent, [1.55, y0 + 1.55, 0.45]),
      beacon: makePart(beacon, [-2.55, y0 + 1.48, -1.25]),
      upgradeRig: makePart(upgradeRig),
    },
    {
      w: 3,
      h: 2,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [
        [1.75, y0 + 3.35, -0.95, 1],
        [0.92, y0 + 3.62, -0.95, 2],
      ],
    }
  );
}

/**
 * `alloysilo` (3x2): Scrap Ingot Cage — welded steel mesh salvage cage + T2 double-height vault with `stackerCrane`.
 * Reference: `docs/art-references/buildings/rustborn/06_economy_storage.png`.
 */
function buildAlloySilo(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 3, 2, P);

  // Heavy corner girder cage posts & perimeter containment bars
  addGantryFrame(body, 0, y0, 0, 4.75, 3.05, 1.52, 0.18, P.rustPlate, P.burntIron);
  // Horizontal rebar cage rails around perimeter
  for (const ry of [0.46, 0.96, 1.42]) {
    body.addBox(0, y0 + ry, 1.52, 4.75, 0.08, 0.08, P.scrapIron);
    body.addBox(0, y0 + ry, -1.52, 4.75, 0.08, 0.08, P.scrapIron);
    body.addBox(-2.38, y0 + ry, 0, 0.08, 0.08, 3.05, P.scrapIron);
    body.addBox(2.38, y0 + ry, 0, 0.08, 0.08, 3.05, P.scrapIron);
  }
  // Front padlocked scrap gate panel + hazard sill
  body.addBeveledBox(0, y0 + 0.72, 1.56, 1.38, 1.32, 0.14, 0.03, P.burntIron);
  body.addBox(0, y0 + 0.76, 1.66, 0.24, 0.3, 0.08, P.hazardAmber);
  addRustbornHazard(body, 0, y0 + 0.08, 1.72, 2.2, 0.12, 0.16, 6, 'x', P);

  // T2 ADDITIVE: Tall reinforced double-height ingot vault cage + outer ingot pallet
  const tier2 = new MeshBuilder();
  addGantryFrame(tier2, 0, y0 + 1.52, 0, 4.75, 3.05, 1.58, 0.18, P.rustOrange, P.hazardAmber);
  for (const ry of [2.02, 2.54]) {
    tier2.addBox(0, y0 + ry, 1.52, 4.75, 0.08, 0.08, P.corrugatedTin);
    tier2.addBox(0, y0 + ry, -1.52, 4.75, 0.08, 0.08, P.corrugatedTin);
    tier2.addBox(-2.38, y0 + ry, 0, 0.08, 0.08, 3.05, P.corrugatedTin);
    tier2.addBox(2.38, y0 + ry, 0, 0.08, 0.08, 3.05, P.corrugatedTin);
  }
  // Neat cast ingots stacked outside front-right corner
  for (let i = 0; i < 3; i++) {
    tier2.addBeveledBox(1.85, y0 + 0.16 + i * 0.18, 1.72, 0.78, 0.14, 0.28, 0.02, P.chalkStencil);
  }

  // Traversing twin-pulley overhead stacker crane (moves along X at T2!)
  const stackerCrane = new MeshBuilder();
  stackerCrane.addBeveledBox(0, 0, 0, 0.34, 0.24, 3.22, 0.03, P.hazardAmber);
  for (const dz of [-0.62, 0.62]) {
    stackerCrane.addCylinder(0, -0.22, dz, 0.16, 0.16, 0.14, 8, { ...P.weldedBrass, axis: 'x' });
    stackerCrane.addCylinder(0, -0.58, dz, 0.03, 0.03, 0.56, 6, P.sootIron);
  }
  stackerCrane.addBeveledBox(0, -0.92, 0, 0.64, 0.26, 1.48, 0.03, P.chalkStencil);

  // Stacked salvaged alloy slabs & cast ingots (`ingotCargo` scales Y from cage floor)
  const ingotCargo = new MeshBuilder();
  for (let row = 0; row < 3; row++) {
    const ry = 0.22 + row * 0.44;
    for (let col = -1; col <= 1; col++) {
      ingotCargo.addBeveledBox(
        col * 1.25,
        ry,
        (row % 2 === 0 ? -0.35 : 0.35) + col * 0.08,
        1.05,
        0.34,
        1.15,
        0.04,
        row === 2 ? P.chalkStencil : col === 0 ? P.corrugatedTin : P.oiledSteel
      );
    }
  }
  ingotCargo.addBox(0, 1.44, 0, 2.4, 0.14, 0.22, { ...P.rustPlate, rot: [0, 0.28, 0.08] });

  const upgradeRig = new MeshBuilder();
  addUpgradeScaffold(upgradeRig, 3, 2, y0, 3.4, P.hazardAmber, P.dieselEmber, 'scrap');

  return makeNativeModel(
    'alloysilo',
    {
      body: makePart(body),
      tier2: makePart(tier2),
      ingotCargo: makePart(ingotCargo, [0, y0 + 0.06, 0]),
      stackerCrane: makePart(stackerCrane, [0, y0 + 2.95, 0]),
      upgradeRig: makePart(upgradeRig),
    },
    { w: 3, h: 2, faction: RUSTBORN_FACTION }
  );
}

/**
 * `geotap` (3x3): Borehole Steam Rig — wasteland nodding-donkey pumpjack, truss derrick & steam boiler.
 * Reference: `docs/art-references/buildings/rustborn/06_economy_storage.png`.
 */
function buildGeotap(ctx: BuildingBuilderContext, P: RustbornPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addRustbornApron(body, 3, 3, P);

  // Bolted borehole wellhead pit collar at (0, y0, +1.45)
  body.addPrism(0, y0 + 0.16, 1.45, 8, 0.72, 0.86, 0.28, P.burntIron);
  body.addCylinder(0, y0 + 0.32, 1.45, 0.42, 0.48, 0.12, 8, P.dieselEmber);
  addRustbornHazard(body, 0, y0 + 0.06, 2.38, 2.2, 0.1, 0.2, 6, 'x', P);

  // Central tapered rust-iron Samson-post A-frame derrick tower
  addTrussTower(body, 0, y0, -0.15, 1.52, 1.42, 2.72, P.rustPlate, P.burntIron);
  // Saddle pivot bearing block at derrick crown
  body.addBeveledBox(0, y0 + 2.78, -0.15, 0.86, 0.34, 0.62, 0.04, P.oiledSteel);

  // Rear horizontal steam boiler drum & pressure tank on left
  body.addCylinder(-1.72, y0 + 0.68, 0.45, 0.56, 0.56, 1.95, 10, { ...P.rustPlate, axis: 'z' });
  body.addCylinder(-1.72, y0 + 0.68, 0.45, 0.61, 0.61, 0.12, 10, { ...P.burntIron, axis: 'z' });
  addFlangedStack(body, -1.72, y0 + 1.18, -0.25, 0.15, 0.22, 1.25, P.burntIron, P.scrapIron, P.dieselEmber);

  // Rear drive gearbox & steam condenser cylinder
  body.addBeveledBox(0.15, y0 + 0.68, -1.65, 1.65, 1.18, 1.18, 0.06, P.oiledSteel);
  body.addCylinder(1.62, y0 + 0.92, -1.42, 0.42, 0.46, 1.65, 10, P.scrapIron);
  addPipeRun(
    body,
    [
      [-1.18, y0 + 0.82, -0.25],
      [-0.4, y0 + 1.15, -1.42],
      [1.22, y0 + 1.28, -1.42],
    ],
    0.11,
    P.corrugatedTin,
    P.weldedBrass
  );

  // Right-side corrugated tin workshop awning + fuel drums
  addScrapAwning(body, 1.85, y0, 0.62, 1.48, 1.26, 1.65, P, P.corrugatedTin, 1);
  addFuelDrumCluster(body, 2.08, y0, 1.72, P, 2);

  // Rocking nodding-donkey horsehead walking beam (`pumpArm` rocks around X at derrick crown!)
  const pumpArm = new MeshBuilder();
  pumpArm.addBeveledBox(0, 0.12, 0.05, 0.36, 0.36, 3.25, 0.04, P.rustOrange);
  pumpArm.addBox(0, 0.32, 0.05, 0.42, 0.1, 3.15, P.hazardAmber);
  // Iconic curved horsehead counterweight arc at +Z over borehole
  pumpArm.addBeveledBox(0, -0.02, 1.62, 0.44, 1.08, 0.56, 0.06, P.rustPlate);
  pumpArm.addBox(0, -0.02, 1.92, 0.34, 0.96, 0.1, P.hazardAmber);
  // Rear counterweight crank & pitman rod at -Z
  pumpArm.addBeveledBox(0, 0.02, -1.52, 0.58, 0.62, 0.52, 0.05, P.burntIron);
  pumpArm.addCylinder(0, -0.95, -1.52, 0.07, 0.07, 1.65, 6, P.oiledSteel);

  // Vertical spinning drill auger descending into borehole (`boreHead` spins Y & bobs Y)
  const boreHead = new MeshBuilder();
  boreHead.addCylinder(0, 0.85, 0, 0.11, 0.11, 1.95, 8, P.corrugatedTin);
  for (let i = 0; i < 4; i++) {
    boreHead.addPrism(0, 0.25 + i * 0.36, 0, 6, 0.28, 0.16, 0.18, P.hazardAmber);
  }

  // Pulsing steam pressure vent valve (`ventValve` pops up on steam bursts)
  const ventValve = new MeshBuilder();
  ventValve.addCylinder(0, 0.18, 0, 0.22, 0.28, 0.36, 8, P.weldedBrass);
  ventValve.addCylinder(0, 0.42, 0, 0.18, 0.18, 0.12, 8, P.weldArc);

  return makeNativeModel(
    'geotap',
    {
      body: makePart(body),
      pumpArm: makePart(pumpArm, [0, y0 + 2.86, -0.15]),
      boreHead: makePart(boreHead, [0, y0 + 0.12, 1.45]),
      ventValve: makePart(ventValve, [1.62, y0 + 1.78, -1.42]),
    },
    {
      w: 3,
      h: 3,
      faction: RUSTBORN_FACTION,
      smokeAnchors: [
        [-1.72, y0 + 2.48, -0.25],
        [1.62, y0 + 2.28, -1.42],
      ],
    }
  );
}

export function buildRustbornEconomy(
  ctx: BuildingBuilderContext,
  P: RustbornPalette
): Record<string, ModelDef<CpuMesh>> {
  return {
    yard: buildYard(ctx, P),
    power: buildPower(ctx, P),
    refinery: buildRefinery(ctx, P),
    silo: buildSilo(ctx, P),
    extractor: buildExtractor(ctx, P),
    alloysilo: buildAlloySilo(ctx, P),
    geotap: buildGeotap(ctx, P),
  };
}
