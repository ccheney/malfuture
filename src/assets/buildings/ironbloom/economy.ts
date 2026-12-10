/**
 * Ironbloom Syndicate — Economy & Command Buildings (7 native-scale structures).
 *
 * Authoritative Nano Banana 3 Reference Sheets:
 *  - `docs/art-references/buildings/ironbloom/01_style_anchor.png`
 *  - `docs/art-references/buildings/ironbloom/02_yard_t1_t4.png` (`yard` T1–T4)
 *  - `docs/art-references/buildings/ironbloom/03_refinery_t1_t3.png` (`refinery` T1–T3)
 *  - `docs/art-references/buildings/ironbloom/04_extractor_t1_t3.png` (`extractor` T1–T3)
 *  - `docs/art-references/buildings/ironbloom/06_economy_storage.png` (`power`, `silo`, `alloysilo`, `geotap`)
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import {
  addDockRamp,
  addFlangedStack,
  addGantryFrame,
  addHazardStripes,
  addHoloRingAssembly,
  addPipeRun,
  addSlopedBunker,
  addTrussTower,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import {
  addBessemerCrucible,
  addBlastDoor,
  addButtressRibs,
  addForemanCabin,
  addFoundryVat,
  addIronApron,
  addRoofCatwalk,
  addSlagTrough,
  makeIronUpgradeRig,
  type IronbloomPalette,
} from './palette.js';

export function buildIronbloomEconomyBuildings(
  ctx: BuildingBuilderContext,
  p: IronbloomPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  /* --------------------------------------------------------------------------
   * 1. yard (4x4, T1–T4): Forge Outpost -> Union Hall -> Blast Citadel -> Iron Monolith
   * Reference: `docs/art-references/buildings/ironbloom/02_yard_t1_t4.png`
   * ------------------------------------------------------------------------*/
  const yard = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 4, 4, p);

    // Core battered gunmetal command hall (shared base across T1–T4)
    addSlopedBunker(body, -0.35, y0, -0.15, 5.2, 4.9, 1.85, 0.84, p.gunmetal, p.darkIron, p.deepSteel);
    // Heavy front blast door + side furnace bay
    addBlastDoor(body, -0.85, y0, 2.38, 1.5, 1.28, '+z', p);
    addButtressRibs(body, -0.35, y0, 2.32, 4.4, 0.32, 1.78, 4, 'x', p.deepSteel, p.vermilion);
    addButtressRibs(body, -3.0, y0, -0.15, 3.8, 0.34, 1.72, 3, 'z', p.deepSteel, p.vermilion);
    // Right foundry yard apron with slag pit and ingot staging
    addSlagTrough(body, 2.48, y0, 0.65, 1.75, 0.68, '+x', p);
    body.addBeveledBox(2.55, y0 + 0.24, -1.65, 1.45, 0.48, 1.35, 0.04, p.darkIron);
    body.addBox(2.55, y0 + 0.54, -1.65, 1.15, 0.14, 1.05, p.ochre);
    // Primary rear flanged smokestack (always active)
    addFlangedStack(body, -2.55, y0, -2.25, 0.24, 0.38, 3.85, p.gunmetal, p.vermilion, p.furnaceGlow);
    // Exterior heavy steam manifold pipes
    addPipeRun(
      body,
      [
        [-2.55, y0 + 0.6, -1.85],
        [-2.55, y0 + 1.45, -1.15],
        [-1.85, y0 + 1.45, -1.15],
      ],
      0.11,
      p.deepSteel,
      p.copper
    );
    // Illuminated upper furnace slit windows
    addWindowBank(body, -0.35, y0 + 1.38, 2.15, 3.2, 0.28, 0.14, 4, p.recess, p.furnaceGlow, 'x');
    addRoofCatwalk(body, -0.35, y0 + 2.02, -0.15, 4.2, 3.9, p);

    // onlyTier1: Forge Outpost compact roof mast & low service shed
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBeveledBox(-0.4, y0 + 2.3, -0.3, 2.2, 0.56, 1.9, 0.05, p.darkIron);
    onlyTier1.addBox(-0.4, y0 + 2.64, -0.3, 1.8, 0.12, 1.5, p.vermilion);
    addWindowBank(onlyTier1, -0.4, y0 + 2.34, 0.68, 1.4, 0.22, 0.1, 3, p.recess, p.amberLamp, 'x');

    // tier2: Union Hall — vermilion armored over-ribs, second stack, cantilevered ochre foreman cabin
    const tier2 = new MeshBuilder();
    addButtressRibs(tier2, -0.35, y0, 2.48, 4.7, 0.42, 2.05, 4, 'x', p.vermilion, p.ochre);
    addFlangedStack(tier2, -1.65, y0, -2.45, 0.22, 0.34, 3.65, p.gunmetal, p.vermilion, p.furnaceGlow);
    addForemanCabin(tier2, 1.65, y0 + 2.32, 0.35, 1.55, 0.85, 1.45, p);
    // Heavy upper deck hall replacing low T1 shed
    addSlopedBunker(tier2, -0.45, y0 + 1.98, -0.25, 3.9, 3.4, 1.05, 0.86, p.gunmetal, p.vermilion, p.darkIron);
    addWindowBank(tier2, -0.45, y0 + 2.58, 1.38, 2.6, 0.3, 0.14, 5, p.recess, p.furnaceGlow, 'x');

    // tier3: Blast Citadel — twin ochre overhead gantry bridges & terraced furnace citadel
    const tier3 = new MeshBuilder();
    addGantryFrame(tier3, -0.35, y0 + 2.0, -0.15, 4.9, 3.8, 2.35, 0.22, p.ochre, p.deepSteel);
    addSlopedBunker(tier3, -0.35, y0 + 3.05, -0.25, 2.8, 2.5, 1.25, 0.8, p.darkIron, p.gunmetal, p.vermilion);
    addWindowBank(tier3, -0.35, y0 + 3.68, 0.92, 1.9, 0.34, 0.14, 4, p.recess, p.slagCore, 'x');
    addWindowBank(tier3, 0.98, y0 + 3.68, -0.25, 0.14, 0.34, 1.7, 4, p.recess, p.slagCore, 'z');
    // Armored corner floodlight stanchions
    for (const [fx, fz] of [
      [-3.35, 3.25],
      [3.35, 3.25],
    ]) {
      addTrussTower(tier3, fx, y0, fz, 0.42, 0.42, 2.15, p.deepSteel, p.darkIron);
      tier3.addBox(fx, y0 + 2.24, fz, 0.36, 0.22, 0.36, p.amberLamp);
    }

    // tier4: Iron Monolith — towering stepped brutalist foundry spire with molten vertical clefts & 4 stacks
    const tier4 = new MeshBuilder();
    addSlopedBunker(tier4, -0.35, y0 + 4.3, -0.25, 2.25, 2.1, 1.85, 0.62, p.gunmetal, p.deepSteel, p.vermilion);
    // Vertical glowing furnace cleft spires crowning the monolith
    for (const [sx, sz] of [
      [-0.62, -0.62],
      [0.62, -0.62],
      [-0.62, 0.62],
      [0.62, 0.62],
    ]) {
      tier4.addPrism(-0.35 + sx, y0 + 5.75, -0.25 + sz, 4, 0.16, 0.32, 2.2, p.darkIron);
      tier4.addBox(-0.35 + sx * 0.72, y0 + 5.45, -0.25 + sz * 0.72, 0.16, 2.15, 0.16, p.slagCore);
    }
    tier4.addPrism(-0.35, y0 + 6.95, -0.25, 8, 0.24, 0.56, 1.45, p.furnaceGlow);
    // Twin additional eastern foundry stacks for 4-stack Iron Monolith silhouette
    addFlangedStack(tier4, 2.45, y0, -2.45, 0.22, 0.34, 3.85, p.gunmetal, p.vermilion, p.furnaceGlow);
    addFlangedStack(tier4, 3.18, y0, -1.85, 0.18, 0.3, 3.35, p.darkIron, p.ochre, p.furnaceGlow);

    // Articulated crane derrick overlooking the right foundry yard
    const crane = new MeshBuilder();
    crane.addCylinder(0, 0.28, 0, 0.26, 0.34, 0.56, 8, p.deepSteel);
    crane.addBeveledBox(0, 0.68, 0.32, 0.52, 0.38, 0.72, 0.04, p.ochre);
    crane.addBox(0, 0.85, 1.35, 0.22, 0.22, 2.45, p.ochre);
    crane.addBox(0, 0.85, -0.58, 0.42, 0.32, 0.48, p.vermilion);
    crane.addCylinder(0, 0.2, 2.25, 0.035, 0.035, 1.15, 6, p.deepSteel);
    crane.addBox(0, -0.4, 2.25, 0.32, 0.24, 0.24, p.vermilion);

    // Roof tactical radar dish
    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.18, 0, 0.18, 0.24, 0.36, 8, p.deepSteel);
    radar.addPrism(0, 0.62, 0.1, 8, 0.62, 0.18, 0.24, { ...p.chalk, rot: [0.85, 0, 0] });
    radar.addCylinder(0, 0.72, 0.36, 0.05, 0.05, 0.28, 6, p.furnaceGlow);

    // Floating union beacon/holo induction halo (visible at crown)
    const holo = new MeshBuilder();
    addHoloRingAssembly(holo, 0.82, 8, 0.1, 0.14, p.furnaceGlow, 0);

    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.12, 0, 0.14, 0.18, 0.24, 6, p.beaconStrobe);

    return makeNativeModel(
      'yard',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        tier4: makePart(tier4),
        upgradeRig: makeIronUpgradeRig(ctx, 4, 4, y0, 4.4, p),
        crane: makePart(crane, [2.15, y0 + 2.02, -0.55]),
        radar: makePart(radar, [-2.05, y0 + 2.05, 1.25]),
        holo: makePart(holo, [-0.35, y0 + 3.45, -0.25]),
        beacon: makePart(beacon, [-2.55, y0 + 4.02, -2.25]),
      },
      {
        w: 4,
        h: 4,
        faction: 'ironbloom',
        smokeAnchors: [
          [-2.55, y0 + 3.92, -2.25, 1],
          [-1.65, y0 + 3.72, -2.45, 2],
        ],
      }
    );
  })();

  /* --------------------------------------------------------------------------
   * 2. power (3x2): Blast-Stack Turbine
   * Reference: `docs/art-references/buildings/ironbloom/06_economy_storage.png` (top-left)
   * ------------------------------------------------------------------------*/
  const power = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 3, 2, p);

    // Twin massive tapered cooling / blast stacks on the left
    addFlangedStack(body, -1.85, y0, -0.52, 0.44, 0.72, 3.25, p.gunmetal, p.vermilion, p.furnaceGlow);
    addFlangedStack(body, -0.82, y0, -0.82, 0.38, 0.62, 3.65, p.gunmetal, p.vermilion, p.furnaceGlow);

    // Armored right-flank generator hall with furnace slit windows & conduit headers
    addSlopedBunker(body, 1.48, y0, -0.18, 2.35, 2.45, 1.55, 0.84, p.gunmetal, p.darkIron, p.deepSteel);
    addWindowBank(body, 1.48, y0 + 0.95, 1.02, 1.5, 0.34, 0.14, 3, p.recess, p.furnaceGlow, 'x');
    addWindowBank(body, 2.62, y0 + 0.95, -0.18, 0.14, 0.34, 1.5, 3, p.recess, p.furnaceGlow, 'z');
    addButtressRibs(body, 1.48, y0, 1.08, 2.0, 0.24, 1.45, 3, 'x', p.deepSteel, p.vermilion);

    // Central horizontal turbine housing cradle with glowing molten rotor throat
    body.addBeveledBox(-0.28, y0 + 0.58, 0.62, 2.25, 1.12, 1.38, 0.08, p.darkIron);
    body.addCylinder(-0.28, y0 + 0.72, 0.62, 0.66, 0.66, 1.65, 12, { ...p.deepSteel, axis: 'x' });
    body.addCylinder(-0.28, y0 + 0.72, 0.62, 0.6, 0.6, 0.68, 12, { ...p.slagCore, axis: 'x' });
    // Front steam return manifolds + pump blocks
    addPipeRun(
      body,
      [
        [-1.38, y0 + 0.38, 1.35],
        [-0.28, y0 + 0.38, 1.52],
        [1.15, y0 + 0.38, 1.35],
      ],
      0.12,
      p.gunmetal,
      p.copper
    );
    body.addBeveledBox(1.45, y0 + 0.32, 1.35, 0.85, 0.56, 0.62, 0.04, p.vermilion);

    // Primary turbine flywheel spinning inside central furnace ring
    const turbine = new MeshBuilder();
    turbine.addCylinder(0, 0, 0, 0.28, 0.28, 0.18, 8, p.ochre);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      turbine.addBox(Math.cos(a) * 0.44, 0.04, Math.sin(a) * 0.44, 0.38, 0.08, 0.14, {
        ...p.ochre,
        rot: [0, -a, 0.22],
      });
    }

    // Secondary exhaust extractor fan spinning inside left stack collar
    const turbine2 = new MeshBuilder();
    turbine2.addCylinder(0, 0, 0, 0.16, 0.16, 0.14, 8, p.vermilion);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      turbine2.addBox(Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26, 0.28, 0.06, 0.1, {
        ...p.chalk,
        rot: [0, -a, 0],
      });
    }

    // Articulated thermal relief louver hood atop generator hall
    const heatVent = new MeshBuilder();
    heatVent.addBeveledBox(0, 0.12, 0, 1.15, 0.22, 0.85, 0.03, p.darkIron);
    heatVent.addBox(0, 0.06, 0, 0.92, 0.1, 0.64, p.furnaceGlow);
    heatVent.addBox(0, 0.24, 0, 1.05, 0.06, 0.18, p.ochre);

    return makeNativeModel(
      'power',
      {
        body: makePart(body),
        turbine: makePart(turbine, [-0.28, y0 + 1.32, 0.62]),
        turbine2: makePart(turbine2, [-1.85, y0 + 3.18, -0.52]),
        heatVent: makePart(heatVent, [1.48, y0 + 1.68, -0.18]),
      },
      {
        w: 3,
        h: 2,
        faction: 'ironbloom',
        smokeAnchors: [
          [-1.85, y0 + 3.32, -0.52],
          [-0.82, y0 + 3.72, -0.82],
        ],
      }
    );
  })();

  /* --------------------------------------------------------------------------
   * 3. refinery (4x3, T1–T3): Smelter Refinery -> Thermal Cracker -> Catalytic Refinery
   * Reference: `docs/art-references/buildings/ironbloom/03_refinery_t1_t3.png`
   * ------------------------------------------------------------------------*/
  const refinery = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 4, 3, p);

    // Main processing foundry hall (rear-right + center)
    addSlopedBunker(body, 0.45, y0, -0.55, 5.2, 3.2, 1.75, 0.84, p.gunmetal, p.darkIron, p.deepSteel);
    addButtressRibs(body, 0.45, y0, -2.18, 4.4, 0.28, 1.65, 4, 'x', p.vermilion, p.ochre);
    addWindowBank(body, 2.98, y0 + 1.02, -0.55, 0.14, 0.34, 1.85, 4, p.recess, p.furnaceGlow, 'z');
    // Front primary harvester docking bay & ramp (+Z south exit apron)
    addDockRamp(body, -0.35, y0, 2.38, 2.2, 0.92, p.asphalt, p.ochre, p.rolloutStrobe, '+z');
    addHazardStripes(body, -0.35, y0 + 0.04, 1.85, 2.15, 0.06, 0.22, 8, 'x', p.ochre, p.recess);
    addBlastDoor(body, -0.35, y0, 1.25, 1.55, 1.22, '+z', p);

    // Elevated riveted raw-Vitrix receiving hopper chute (center-front)
    body.addPrism(-0.35, y0 + 1.72, 0.45, 4, 1.38, 1.02, 0.72, { ...p.deepSteel, rot: [0, Math.PI * 0.25, 0] });
    body.addBox(-0.35, y0 + 2.08, 0.45, 1.88, 0.12, 1.48, p.darkIron);
    // Primary flanged smokestack (rear right)
    addFlangedStack(body, 2.15, y0, -1.55, 0.24, 0.38, 3.45, p.gunmetal, p.vermilion, p.furnaceGlow);
    // Exterior ore slurry pipes
    addPipeRun(
      body,
      [
        [0.65, y0 + 1.4, 0.45],
        [1.85, y0 + 1.4, 0.45],
        [1.85, y0 + 0.5, 1.35],
      ],
      0.11,
      p.deepSteel,
      p.vermilion
    );

    // onlyTier1: Smelter Refinery open left crusher bin
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBeveledBox(-2.55, y0 + 0.62, -0.45, 1.75, 1.24, 2.15, 0.05, p.darkIron);
    onlyTier1.addBox(-2.55, y0 + 1.15, -0.45, 1.45, 0.22, 1.85, p.recess);

    // tier2: Thermal Cracker — twin tall cracking columns on left + lateral perimeter multi-edge docking ramps!
    const tier2 = new MeshBuilder();
    addFoundryVat(tier2, -2.72, y0, -1.25, 0.66, 2.95, p, p.furnaceGlow);
    addFoundryVat(tier2, -1.78, y0, -1.68, 0.56, 3.35, p, p.furnaceGlow);
    addPipeRun(
      tier2,
      [
        [-2.72, y0 + 2.75, -1.25],
        [-1.78, y0 + 3.05, -1.68],
        [-0.35, y0 + 2.35, -1.05],
      ],
      0.1,
      p.gunmetal,
      p.ochre
    );
    // Second twin smokestack
    addFlangedStack(tier2, 2.85, y0, -1.05, 0.2, 0.32, 3.15, p.darkIron, p.vermilion, p.furnaceGlow);
    // Perimeter multi-edge docking ramps (+X east and -X west side docks + catwalk)
    addDockRamp(tier2, 3.38, y0, 1.25, 0.92, 1.75, p.asphalt, p.ochre, p.rolloutStrobe, '+x');
    addDockRamp(tier2, -3.38, y0, 1.25, 0.92, 1.75, p.asphalt, p.ochre, p.rolloutStrobe, '-x');
    addRoofCatwalk(tier2, -2.35, y0 + 1.38, 0.55, 1.85, 1.45, p);

    // tier3: Catalytic Refinery — massive central octagonal catalytic dome + glowing green Vitrix bridge pipes!
    const tier3 = new MeshBuilder();
    tier3.addPrism(0.25, y0 + 2.75, -0.65, 8, 1.12, 1.28, 1.55, p.gunmetal);
    tier3.addPrism(0.25, y0 + 3.65, -0.65, 8, 0.72, 1.12, 0.58, p.darkIron);
    tier3.addCylinder(0.25, y0 + 3.98, -0.65, 0.42, 0.52, 0.16, 8, p.vitrixVat);
    // Glowing green catalytic ports around dome
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      tier3.addCylinder(0.25 + Math.cos(a) * 1.18, y0 + 2.95, -0.65 + Math.sin(a) * 1.18, 0.16, 0.16, 0.14, 6, {
        ...p.vitrixVat,
        rot: [Math.PI * 0.5, -a, 0],
      });
    }
    // Glowing Vitrix overhead catalytic manifolds connecting cracking columns to dome & front vat
    addPipeRun(
      tier3,
      [
        [-2.72, y0 + 2.45, -1.25],
        [-1.35, y0 + 2.85, -0.65],
        [0.25, y0 + 2.85, -0.65],
      ],
      0.16,
      p.vitrixVat,
      p.darkIron
    );
    addPipeRun(
      tier3,
      [
        [0.25, y0 + 2.85, -0.65],
        [2.05, y0 + 2.65, 0.45],
        [2.05, y0 + 1.75, 1.15],
      ],
      0.15,
      p.vitrixVat,
      p.darkIron
    );
    // Luminous front catalytic reaction vat
    tier3.addCylinder(2.05, y0 + 1.05, 1.15, 0.62, 0.68, 1.35, 10, p.vitrixVat);
    tier3.addCylinder(2.05, y0 + 1.74, 1.15, 0.72, 0.72, 0.16, 10, p.vermilion);

    // Dynamic hopperCargo: faceted glowing green Vitrix crystal cluster rising from hopper bottom
    const hopperCargo = new MeshBuilder();
    hopperCargo.addPrism(0, 0.42, 0, 6, 0.16, 0.42, 0.84, p.vitrixVat);
    hopperCargo.addPrism(-0.36, 0.3, 0.12, 5, 0.1, 0.28, 0.6, { ...p.vitrixVat, rot: [0.18, 0.4, 0.24] });
    hopperCargo.addPrism(0.38, 0.32, -0.1, 5, 0.12, 0.3, 0.64, { ...p.vitrixDeep, rot: [-0.2, 0.8, -0.22] });
    hopperCargo.addPrism(0.08, 0.26, 0.32, 5, 0.1, 0.24, 0.52, { ...p.vitrixVat, rot: [0.25, 1.1, 0.1] });

    // Spinning ore crusher rotor inside hopper
    const crusher = new MeshBuilder();
    crusher.addCylinder(0, 0, 0, 0.24, 0.24, 0.18, 8, p.ochre);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      crusher.addBox(Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48, 0.42, 0.14, 0.12, {
        ...p.deepSteel,
        rot: [0, -a, 0],
      });
    }

    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.12, 0, 0.15, 0.18, 0.24, 6, p.beaconStrobe);

    return makeNativeModel(
      'refinery',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        hopperCargo: makePart(hopperCargo, [-0.35, y0 + 1.55, 0.45]),
        crusher: makePart(crusher, [-0.35, y0 + 1.62, 0.45]),
        beacon: makePart(beacon, [2.15, y0 + 3.55, -1.55]),
        upgradeRig: makeIronUpgradeRig(ctx, 4, 3, y0, 3.7, p),
      },
      {
        w: 4,
        h: 3,
        faction: 'ironbloom',
        smokeAnchors: [
          [2.15, y0 + 3.52, -1.55, 1],
          [2.85, y0 + 3.22, -1.05, 2],
        ],
      }
    );
  })();

  /* --------------------------------------------------------------------------
   * 4. silo (2x3, T1–T2): Pressurized Vat-Silo
   * Reference: `docs/art-references/buildings/ironbloom/06_economy_storage.png` (top-right)
   * ------------------------------------------------------------------------*/
  const silo = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 2, 3, p);

    // 4 heavy pressurized Vitrix glass-window vat frames in 2x2 cluster
    const vatCoords: Array<[number, number]> = [
      [-0.78, -0.95],
      [0.78, -0.95],
      [-0.78, 0.95],
      [0.78, 0.95],
    ];
    for (const [vx, vz] of vatCoords) {
      // Base plinth & upper dome collar
      body.addCylinder(vx, y0 + 0.16, vz, 0.64, 0.72, 0.32, 10, p.darkIron);
      body.addCylinder(vx, y0 + 2.02, vz, 0.56, 0.66, 0.34, 10, p.gunmetal);
      body.addCylinder(vx, y0 + 2.24, vz, 0.28, 0.42, 0.18, 8, p.vermilion);
      // 4 vertical cage ribs around transparent Vitrix vat chamber
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        body.addBox(vx + Math.cos(a) * 0.6, y0 + 1.1, vz + Math.sin(a) * 0.6, 0.1, 1.72, 0.1, p.deepSteel);
      }
    }
    // Cross-connecting manifold pipes
    addPipeRun(
      body,
      [
        [-0.78, y0 + 2.25, -0.95],
        [0.78, y0 + 2.25, -0.95],
        [0.78, y0 + 2.25, 0.95],
        [-0.78, y0 + 2.25, 0.95],
      ],
      0.09,
      p.gunmetal,
      p.copper
    );
    // Front gauge panel
    body.addBeveledBox(0, y0 + 0.58, 2.38, 1.35, 0.95, 0.48, 0.04, p.darkIron);
    addHazardStripes(body, 0, y0 + 0.16, 2.65, 1.25, 0.12, 0.06, 6, 'x', p.ochre, p.recess);

    // onlyTier1: low T1 cap rails
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBox(0, y0 + 2.36, 0, 1.2, 0.14, 1.6, p.darkIron);

    // tier2: pressurized ochre upper manifold deck & reinforced vault cage
    const tier2 = new MeshBuilder();
    addGantryFrame(tier2, 0, y0, 0, 3.15, 4.65, 2.65, 0.16, p.ochre, p.deepSteel);
    tier2.addBeveledBox(0, y0 + 2.86, 0, 2.75, 0.52, 4.15, 0.05, p.gunmetal);
    addRoofCatwalk(tier2, 0, y0 + 3.14, 0, 2.6, 3.95, p);
    addPipeRun(
      tier2,
      [
        [-0.95, y0 + 3.45, -1.45],
        [0, y0 + 3.55, 0],
        [0.95, y0 + 3.45, 1.45],
      ],
      0.14,
      p.deepSteel,
      p.vermilion
    );

    // Dynamic cargo: glowing green Vitrix liquid rising inside all 4 vat columns (pivot at y0 + 0.3)
    const cargo = new MeshBuilder();
    for (const [vx, vz] of vatCoords) {
      cargo.addCylinder(vx, 0.8, vz, 0.52, 0.52, 1.6, 10, p.vitrixVat);
    }

    // Pulsing upper pressure relief wheel valve
    const pressureValve = new MeshBuilder();
    pressureValve.addCylinder(0, 0.16, 0, 0.12, 0.14, 0.32, 8, p.copper);
    addHoloRingAssembly(pressureValve, 0.36, 8, 0.07, 0.08, p.vermilion, 0.34);
    pressureValve.addBox(0, 0.34, 0, 0.68, 0.06, 0.07, p.ochre);
    pressureValve.addBox(0, 0.34, 0, 0.07, 0.06, 0.68, p.ochre);

    return makeNativeModel(
      'silo',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        cargo: makePart(cargo, [0, y0 + 0.3, 0]),
        pressureValve: makePart(pressureValve, [0, y0 + 2.42, 0]),
        upgradeRig: makeIronUpgradeRig(ctx, 2, 3, y0, 3.5, p),
      },
      { w: 2, h: 3, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 5. extractor (3x2, T1–T3): Blast-Furnace Smelter -> Arc Kiln -> Foundry Kiln
   * Reference: `docs/art-references/buildings/ironbloom/04_extractor_t1_t3.png`
   * ------------------------------------------------------------------------*/
  const extractor = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 3, 2, p);

    // Left open riveted scrap receiving pit
    body.addBox(-1.45, y0 + 0.56, 0.12, 2.25, 1.05, 0.16, p.darkIron);
    body.addBox(-1.45, y0 + 0.56, -1.22, 2.25, 1.05, 0.16, p.darkIron);
    body.addBox(-2.52, y0 + 0.56, -0.55, 0.16, 1.05, 1.48, p.darkIron);
    addButtressRibs(body, -1.45, y0, 0.24, 1.85, 0.18, 0.98, 3, 'x', p.gunmetal, p.vermilion);
    addDockRamp(body, -1.45, y0, 1.38, 1.65, 0.72, p.asphalt, p.ochre, p.rolloutStrobe, '+z');

    // Right sloped blast-furnace kiln house with roaring firebox grate
    addSlopedBunker(body, 1.18, y0, -0.25, 2.75, 2.55, 1.72, 0.82, p.gunmetal, p.darkIron, p.deepSteel);
    body.addBox(1.18, y0 + 1.76, -0.25, 1.45, 0.14, 1.25, p.vermilion);
    addSlagTrough(body, 1.18, y0, 1.25, 1.05, 0.62, '+z', p);
    // Primary rear flanged smokestack
    addFlangedStack(body, 1.72, y0, -1.25, 0.22, 0.34, 3.35, p.gunmetal, p.vermilion, p.furnaceGlow);
    addPipeRun(
      body,
      [
        [1.72, y0 + 0.9, -0.95],
        [2.38, y0 + 1.25, -0.25],
        [2.38, y0 + 0.4, 0.65],
      ],
      0.1,
      p.deepSteel,
      p.copper
    );

    // onlyTier1: low dome kiln cap
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addCylinder(1.18, y0 + 1.98, -0.25, 0.52, 0.66, 0.36, 8, p.deepSteel);

    // tier2: Arc Kiln — ochre overhead magnet truss gantry + twin crackling roof arc electrodes
    const tier2 = new MeshBuilder();
    addGantryFrame(tier2, -1.35, y0, -0.45, 2.75, 2.65, 2.85, 0.18, p.ochre, p.deepSteel);
    // Hanging electromagnet hoist over scrap pit
    tier2.addBox(-1.35, y0 + 2.86, -0.45, 0.62, 0.32, 0.56, p.darkIron);
    tier2.addCylinder(-1.35, y0 + 2.25, -0.45, 0.04, 0.04, 0.98, 6, p.deepSteel);
    tier2.addCylinder(-1.35, y0 + 1.72, -0.45, 0.42, 0.46, 0.22, 10, p.ochre);
    tier2.addCylinder(-1.35, y0 + 1.6, -0.45, 0.34, 0.34, 0.06, 10, p.arcSpark);
    // Twin glowing electric arc furnace electrodes atop the kiln
    for (const ex of [0.78, 1.58]) {
      tier2.addCylinder(ex, y0 + 2.18, -0.25, 0.22, 0.26, 0.72, 8, p.slagCore);
      tier2.addCylinder(ex, y0 + 2.58, -0.25, 0.28, 0.28, 0.16, 8, p.copper);
    }
    tier2.addBox(1.18, y0 + 2.15, -0.25, 0.62, 0.12, 0.12, p.arcSpark);

    // tier3: Foundry Kiln — twin tilted Bessemer converters pouring molten alloy into conveyor ingot molds!
    const tier3 = new MeshBuilder();
    addBessemerCrucible(tier3, 0.52, y0 + 2.55, -0.35, 0.54, 1.65, p);
    addBessemerCrucible(tier3, 1.85, y0 + 2.55, -0.35, 0.54, 1.65, p);
    // Glowing cast ingot conveyor track along front bay
    tier3.addBox(1.15, y0 + 0.24, 1.15, 2.25, 0.24, 0.68, p.darkIron);
    for (let i = 0; i < 4; i++) {
      tier3.addBeveledBox(0.32 + i * 0.55, y0 + 0.42, 1.15, 0.38, 0.16, 0.42, 0.02, p.hotIngot);
    }
    // Second rear smokestack
    addFlangedStack(tier3, 2.38, y0, -1.25, 0.18, 0.3, 3.05, p.darkIron, p.ochre, p.furnaceGlow);

    // Dynamic hopperCargo: jagged scrap steel heap rising inside left pit
    const hopperCargo = new MeshBuilder();
    hopperCargo.addBeveledBox(0, 0.32, 0, 1.75, 0.64, 1.05, 0.06, p.rust);
    hopperCargo.addBox(-0.35, 0.68, 0.12, 0.72, 0.24, 0.46, { ...p.gunmetal, rot: [0.15, 0.4, -0.2] });
    hopperCargo.addBox(0.38, 0.72, -0.14, 0.66, 0.22, 0.42, { ...p.deepSteel, rot: [-0.2, -0.5, 0.18] });
    hopperCargo.addBox(0.05, 0.82, 0.04, 0.52, 0.18, 0.36, { ...p.hotIngot, rot: [0.1, 0.9, 0.12] });

    // Spinning internal kiln agitator drum
    const kilnDrum = new MeshBuilder();
    kilnDrum.addCylinder(0, 0, 0, 0.44, 0.44, 0.26, 8, p.copper);
    kilnDrum.addBox(0, 0.14, 0, 0.82, 0.1, 0.14, p.ochre);
    kilnDrum.addBox(0, 0.14, 0, 0.14, 0.1, 0.82, p.ochre);

    // Thermal exhaust damper
    const heatVent = new MeshBuilder();
    heatVent.addBeveledBox(0, 0.1, 0, 0.78, 0.16, 0.62, 0.03, p.darkIron);
    heatVent.addBox(0, 0.04, 0, 0.6, 0.08, 0.44, p.furnaceGlow);

    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.1, 0, 0.13, 0.16, 0.2, 6, p.beaconStrobe);

    return makeNativeModel(
      'extractor',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        tier3: makePart(tier3),
        hopperCargo: makePart(hopperCargo, [-1.45, y0 + 0.12, -0.55]),
        kilnDrum: makePart(kilnDrum, [1.18, y0 + 1.85, -0.25]),
        heatVent: makePart(heatVent, [0.35, y0 + 1.78, 0.55]),
        beacon: makePart(beacon, [1.72, y0 + 3.45, -1.25]),
        upgradeRig: makeIronUpgradeRig(ctx, 3, 2, y0, 3.4, p),
      },
      {
        w: 3,
        h: 2,
        faction: 'ironbloom',
        smokeAnchors: [
          [1.72, y0 + 3.42, -1.25, 1],
          [2.38, y0 + 3.12, -1.25, 3],
        ],
      }
    );
  })();

  /* --------------------------------------------------------------------------
   * 6. alloysilo (3x2, T1–T2): Ingot Gantry-Bunker
   * Reference: `docs/art-references/buildings/ironbloom/06_economy_storage.png` (bottom-left)
   * ------------------------------------------------------------------------*/
  const alloysilo = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 3, 2, p);

    // Armored ingot vault walls forming an open-top inspection bay
    body.addBeveledBox(0, y0 + 0.68, -1.35, 5.15, 1.36, 0.42, 0.04, p.gunmetal);
    body.addBeveledBox(-2.45, y0 + 0.62, 0.0, 0.44, 1.24, 2.95, 0.04, p.gunmetal);
    body.addBeveledBox(2.45, y0 + 0.62, 0.0, 0.44, 1.24, 2.95, 0.04, p.gunmetal);
    addButtressRibs(body, 0, y0, -1.56, 4.4, 0.24, 1.32, 4, 'x', p.deepSteel, p.vermilion);
    // Heavy steel ingot storage racks inside bay
    for (const rx of [-1.25, 0.0, 1.25]) {
      body.addBox(rx, y0 + 0.14, 0.05, 0.92, 0.24, 1.85, p.darkIron);
      body.addBox(rx - 0.44, y0 + 0.56, 0.05, 0.08, 0.92, 0.08, p.deepSteel);
      body.addBox(rx + 0.44, y0 + 0.56, 0.05, 0.08, 0.92, 0.08, p.deepSteel);
    }
    // Front reinforced vault gate & hazard sill
    addBlastDoor(body, 1.35, y0, 1.52, 1.15, 1.05, '+z', p);
    addHazardStripes(body, -1.05, y0 + 0.05, 1.58, 2.45, 0.08, 0.2, 8, 'x', p.ochre, p.recess);

    // onlyTier1: low perimeter tie rails
    const onlyTier1 = new MeshBuilder();
    onlyTier1.addBox(-2.45, y0 + 1.32, 0, 0.5, 0.14, 2.9, p.vermilion);
    onlyTier1.addBox(2.45, y0 + 1.32, 0, 0.5, 0.14, 2.9, p.vermilion);

    // tier2: towering ochre gantry crane frame & reinforced upper vault hood
    const tier2 = new MeshBuilder();
    addGantryFrame(tier2, 0, y0, 0, 5.15, 2.85, 2.55, 0.2, p.ochre, p.deepSteel);
    tier2.addBeveledBox(0, y0 + 1.48, -1.32, 5.25, 0.42, 0.56, 0.04, p.vermilion);
    addWindowBank(tier2, 0, y0 + 1.48, -1.02, 3.6, 0.2, 0.1, 6, p.recess, p.amberLamp, 'x');

    // Dynamic ingotCargo: stacked rows of forged chalk-steel & glowing hot alloy ingots
    const ingotCargo = new MeshBuilder();
    for (const [bx, mat] of [
      [-1.25, p.hotIngot],
      [0.0, p.chalk],
      [1.25, p.hotIngot],
    ] as const) {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 2; col++) {
          ingotCargo.addBeveledBox(
            bx + (col === 0 ? -0.22 : 0.22),
            0.16 + row * 0.34,
            0.05,
            0.36,
            0.24,
            1.45,
            0.03,
            row === 2 ? mat : p.chalk
          );
        }
      }
    }

    // Overhead traversing stackerCrane hoist (moves along tx at T2!)
    const stackerCrane = new MeshBuilder();
    stackerCrane.addBeveledBox(0, 0, 0, 0.85, 0.32, 2.95, 0.03, p.ochre);
    stackerCrane.addBox(0, -0.24, 0, 0.52, 0.26, 0.62, p.darkIron);
    stackerCrane.addCylinder(0, -0.68, 0, 0.04, 0.04, 0.72, 6, p.deepSteel);
    stackerCrane.addBox(0, -1.04, 0, 0.58, 0.16, 0.38, p.vermilion);

    return makeNativeModel(
      'alloysilo',
      {
        body: makePart(body),
        onlyTier1: makePart(onlyTier1),
        tier2: makePart(tier2),
        ingotCargo: makePart(ingotCargo, [0, y0 + 0.24, 0]),
        stackerCrane: makePart(stackerCrane, [0, y0 + 2.66, 0]),
        upgradeRig: makeIronUpgradeRig(ctx, 3, 2, y0, 2.9, p),
      },
      { w: 3, h: 2, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 7. geotap (3x3): Deep-Bore Foundry Tap
   * Reference: `docs/art-references/buildings/ironbloom/06_economy_storage.png` (bottom-center)
   * ------------------------------------------------------------------------*/
  const geotap = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 3, 3, p);

    // Central glowing geothermal borehole crater ringed by heavy curved pipe manifold
    body.addPrism(0, y0 + 0.14, 0.45, 8, 1.65, 1.85, 0.28, p.darkIron);
    body.addCylinder(0, y0 + 0.18, 0.45, 1.18, 1.18, 0.16, 12, p.recess);
    body.addCylinder(0, y0 + 0.22, 0.45, 0.92, 0.92, 0.1, 10, p.slagCore);
    // Heavy radial geothermal manifold pipes around the borehole
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const r0 = 1.28;
      const r1 = 2.08;
      addPipeRun(
        body,
        [
          [Math.cos(a) * r0, y0 + 0.32, 0.45 + Math.sin(a) * r0],
          [Math.cos(a) * r1, y0 + 0.46, 0.45 + Math.sin(a) * r1],
          [Math.cos(a) * r1, y0 + 0.08, 0.45 + Math.sin(a) * r1],
        ],
        0.13,
        p.gunmetal,
        p.copper
      );
    }

    // Rear heavy A-frame derrick & steel catwalk deck
    body.addBeveledBox(0, y0 + 1.05, -1.68, 4.45, 0.22, 1.55, 0.03, p.darkIron);
    for (const sx of [-1.85, -0.65, 0.65, 1.85]) {
      body.addBox(sx, y0 + 0.52, -1.68, 0.2, 1.05, 0.2, p.deepSteel);
    }
    addRoofCatwalk(body, 0, y0 + 1.18, -1.68, 4.3, 1.4, p);
    // Derrick mast stanchion supporting the pump jack rocker pivot
    addTrussTower(body, 0, y0 + 1.12, -1.25, 1.15, 0.95, 1.85, p.gunmetal, p.vermilion);
    // Twin rear steam exhaust pipes
    addFlangedStack(body, -1.95, y0 + 1.12, -1.75, 0.12, 0.18, 1.42, p.gunmetal, p.vermilion, p.furnaceGlow);
    addFlangedStack(body, 1.85, y0 + 1.12, -1.75, 0.12, 0.18, 1.22, p.darkIron, p.ochre, p.furnaceGlow);

    // Spinning spiral heavy boreHead auger plunging into glowing magma pit
    const boreHead = new MeshBuilder();
    boreHead.addCylinder(0, 0.85, 0, 0.32, 0.36, 2.25, 10, p.copper);
    boreHead.addCone(0, -0.58, 0, 0.38, 0.85, 8, { ...p.deepSteel, rot: [Math.PI, 0, 0] });
    for (let i = 0; i < 4; i++) {
      boreHead.addCylinder(0, -0.25 + i * 0.34, 0, 0.46, 0.34, 0.14, 8, i % 2 === 0 ? p.ochre : p.gunmetal);
    }
    boreHead.addCylinder(0, 1.98, 0, 0.44, 0.44, 0.24, 8, p.vermilion);

    // Towering ochre hydraulic pumpArm rocker beam pivoting smoothly
    const pumpArm = new MeshBuilder();
    pumpArm.addBeveledBox(0, 0.12, 0.35, 0.56, 0.46, 2.85, 0.05, p.ochre);
    pumpArm.addBeveledBox(0, 0.04, 1.68, 0.72, 0.78, 0.58, 0.05, p.vermilion);
    pumpArm.addBox(0, 0.14, -1.05, 0.68, 0.54, 0.62, p.darkIron);
    pumpArm.addCylinder(0, 0.12, 0, 0.34, 0.34, 0.78, 8, { ...p.deepSteel, axis: 'x' });

    // Pulsing steam relief valve atop right manifold deck
    const ventValve = new MeshBuilder();
    ventValve.addCylinder(0, 0.24, 0, 0.2, 0.26, 0.48, 8, p.gunmetal);
    ventValve.addCylinder(0, 0.52, 0, 0.32, 0.32, 0.12, 8, p.vermilion);
    ventValve.addCylinder(0, 0.62, 0, 0.18, 0.18, 0.1, 8, p.furnaceGlow);

    return makeNativeModel(
      'geotap',
      {
        body: makePart(body),
        boreHead: makePart(boreHead, [0, y0 + 0.88, 0.45]),
        pumpArm: makePart(pumpArm, [0, y0 + 2.95, -1.15]),
        ventValve: makePart(ventValve, [1.22, y0 + 1.18, -1.55]),
      },
      {
        w: 3,
        h: 3,
        faction: 'ironbloom',
        smokeAnchors: [
          [-1.95, y0 + 2.58, -1.75],
          [1.85, y0 + 2.38, -1.75],
        ],
      }
    );
  })();

  return { yard, power, refinery, silo, extractor, alloysilo, geotap };
}
