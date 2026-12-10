/**
 * Ironbloom Syndicate — Tactical Defenses & Superweapon (8 native-scale structures).
 *
 * Authoritative Nano Banana 3 Reference Sheets:
 *  - `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (`superweapon`)
 *  - `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png`
 *    (`turret`, `sam`, `hive`, `emptower`, `obelisk`, `aegis_dome`, `sleeper`)
 */

import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import {
  addHazardStripes,
  addHoloRingAssembly,
  addPipeRun,
  addRibbedArch,
  addWindowBank,
  type BuildingBuilderContext,
} from '../primitives.js';
import { addBlastDoor, addButtressRibs, addIronApron, type IronbloomPalette } from './palette.js';

export function buildIronbloomDefenseBuildings(
  ctx: BuildingBuilderContext,
  p: IronbloomPalette
): Record<string, ModelDef<CpuMesh>> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;

  /* --------------------------------------------------------------------------
   * 20. turret (2x2): Twin-Flak Pillbox
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (bottom-1)
   * ------------------------------------------------------------------------*/
  const turret = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 2, 2, p);

    // Heavy octagonal riveted gun plinth + 4 bolted stabilizer outriggers
    body.addPrism(0, y0 + 0.38, 0, 8, 1.18, 1.48, 0.76, p.gunmetal);
    body.addPrism(0, y0 + 0.82, 0, 8, 1.24, 1.24, 0.16, p.vermilion);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBeveledBox(Math.cos(a) * 1.38, y0 + 0.24, Math.sin(a) * 1.38, 0.36, 0.44, 0.56, 0.04, {
        ...p.darkIron,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }

    // Rotating armored twin-flak turret carriage with slanted gun shield
    const turretMesh = new MeshBuilder();
    turretMesh.addCylinder(0, 0.18, 0, 0.92, 1.02, 0.34, 10, p.deepSteel);
    turretMesh.addBeveledBox(0, 0.72, -0.18, 1.28, 0.82, 1.35, 0.06, p.gunmetal);
    // Heavy frontal blast shield cheeks & amber targeting optics
    turretMesh.addBeveledBox(-0.56, 0.78, 0.52, 0.24, 0.88, 0.52, 0.04, p.darkIron);
    turretMesh.addBeveledBox(0.56, 0.78, 0.52, 0.24, 0.88, 0.52, 0.04, p.darkIron);
    turretMesh.addBox(0, 1.18, -0.12, 1.08, 0.14, 1.05, p.vermilion);
    turretMesh.addBox(0, 0.92, 0.54, 0.48, 0.2, 0.14, p.amberLamp);

    // Twin independent recoiling heavy flak barrels (`barrelL`, `barrelR`, parent = turret)
    const makeFlakBarrel = (): ModelPart<CpuMesh> => {
      const mb = new MeshBuilder();
      mb.addCylinder(0, 0, 0.65, 0.11, 0.13, 1.35, 8, { ...p.deepSteel, axis: 'z' });
      mb.addCylinder(0, 0, 0.38, 0.15, 0.15, 0.52, 8, { ...p.gunmetal, axis: 'z' });
      mb.addCylinder(0, 0, 1.36, 0.14, 0.13, 0.24, 8, { ...p.ochre, axis: 'z' });
      return makePart(mb, [0, 0.74, 0.45], 'turret');
    };

    const barrelL = makeFlakBarrel();
    barrelL.pivot = [-0.26, 0.74, 0.45];
    const barrelR = makeFlakBarrel();
    barrelR.pivot = [0.26, 0.74, 0.45];

    // Side rotary belt-fed ammoDrum spinning when firing (parent = turret)
    const ammoDrum = new MeshBuilder();
    ammoDrum.addCylinder(0, 0, 0, 0.34, 0.34, 0.42, 10, { ...p.ochre, axis: 'x' });
    ammoDrum.addCylinder(0, 0, 0, 0.22, 0.22, 0.46, 8, { ...p.copper, axis: 'x' });

    return makeNativeModel(
      'turret',
      {
        body: makePart(body),
        turret: makePart(turretMesh, [0, y0 + 0.9, 0]),
        barrelL,
        barrelR,
        ammoDrum: makePart(ammoDrum, [0.84, 0.62, -0.12], 'turret'),
      },
      { w: 2, h: 2, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 21. sam (2x2): Quad-Flak SAM Cage
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (bottom-2)
   * ------------------------------------------------------------------------*/
  const sam = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 2, 2, p);

    // Octagonal reinforced missile battery plinth
    body.addPrism(0, y0 + 0.36, 0, 8, 1.24, 1.52, 0.72, p.gunmetal);
    body.addPrism(0, y0 + 0.78, 0, 8, 1.32, 1.32, 0.14, p.ochre);
    addHazardStripes(body, 0, y0 + 0.14, 1.52, 1.24, 0.16, 0.08, 6, 'x', p.ochre, p.recess);

    // Rotating azimuth pedestal + twin elevation support stanchions
    const turretMesh = new MeshBuilder();
    turretMesh.addCylinder(0, 0.2, 0, 0.96, 1.06, 0.4, 10, p.deepSteel);
    turretMesh.addBeveledBox(-0.52, 0.78, -0.08, 0.24, 0.95, 0.62, 0.04, p.gunmetal);
    turretMesh.addBeveledBox(0.52, 0.78, -0.08, 0.24, 0.95, 0.62, 0.04, p.gunmetal);
    turretMesh.addBox(0, 0.68, -0.42, 0.85, 0.42, 0.34, p.vermilion);

    // Elevated quad box armored SAM launcherPod (parent = turret)
    const launcherPod = new MeshBuilder();
    launcherPod.addBeveledBox(-0.62, 0.16, 0, 0.82, 0.82, 1.56, 0.05, p.gunmetal);
    launcherPod.addBeveledBox(0.62, 0.16, 0, 0.82, 0.82, 1.56, 0.05, p.gunmetal);
    launcherPod.addBox(0, 0.16, -0.1, 0.52, 0.46, 0.95, p.darkIron);
    // Ochre reinforcement cage bands around twin pods
    launcherPod.addBox(-0.62, 0.16, 0.42, 0.88, 0.88, 0.14, p.ochre);
    launcherPod.addBox(0.62, 0.16, 0.42, 0.88, 0.88, 0.14, p.ochre);
    launcherPod.addBox(-0.62, 0.16, -0.52, 0.88, 0.88, 0.14, p.vermilion);
    launcherPod.addBox(0.62, 0.16, -0.52, 0.88, 0.88, 0.14, p.vermilion);

    // 4 visible SAM warhead tips (`missile0`..`missile3`, parent = launcherPod)
    const missileOffsets: Array<[number, number]> = [
      [-0.78, 0.34],
      [-0.46, 0.0],
      [0.46, 0.34],
      [0.78, 0.0],
    ];
    const parts: Record<string, ModelPart<CpuMesh>> = {
      body: makePart(body),
      turret: makePart(turretMesh, [0, y0 + 0.85, 0]),
      launcherPod: makePart(launcherPod, [0, 1.08, 0], 'turret'),
    };
    for (let i = 0; i < 4; i++) {
      const [mx, my] = missileOffsets[i];
      const mm = new MeshBuilder();
      mm.addCylinder(0, 0, 0, 0.12, 0.12, 0.46, 8, { ...p.chalk, axis: 'z' });
      mm.addCone(0, 0, 0.34, 0.12, 0.24, 8, { ...p.vermilion, rot: [Math.PI * 0.5, 0, 0] });
      parts[`missile${i}`] = makePart(mm, [mx, my, 0.68], 'launcherPod');
    }

    return makeNativeModel('sam', parts, { w: 2, h: 2, faction: 'ironbloom' });
  })();

  /* --------------------------------------------------------------------------
   * 22. hive (2x2): Hex-Cell Launch Citadel
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (bottom-3)
   * ------------------------------------------------------------------------*/
  const hive = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 2, 2, p);

    // Heavy octagonal armored drone launch citadel with recessed VLS bays
    body.addPrism(0, y0 + 0.82, 0, 8, 1.38, 1.62, 1.64, p.gunmetal);
    body.addPrism(0, y0 + 1.72, 0, 8, 1.52, 1.48, 0.2, p.vermilion);
    // Recessed dark launch hangar portals on +Z and +X faces
    body.addBox(0, y0 + 0.72, 1.45, 1.15, 0.92, 0.24, p.recess);
    body.addBox(1.45, y0 + 0.72, 0, 0.24, 0.92, 1.15, p.recess);
    addWindowBank(body, 0, y0 + 1.36, 1.48, 0.96, 0.18, 0.1, 3, p.recess, p.furnaceGlow, 'x');
    // Armored roof communications suite & vertical sensor aerials
    body.addBeveledBox(-0.22, y0 + 2.02, -0.18, 1.05, 0.36, 0.98, 0.04, p.darkIron);
    for (const [ax, az, ah] of [
      [0.45, -0.45, 1.15],
      [0.68, -0.22, 0.85],
      [0.28, -0.68, 0.95],
    ]) {
      body.addCylinder(ax, y0 + 1.82 + ah * 0.5, az, 0.03, 0.04, ah, 5, p.deepSteel);
    }

    // Hinged angled blast-awning hatch opening over the launch bay (`cellHatches`)
    const cellHatches = new MeshBuilder();
    cellHatches.addBeveledBox(0, -0.08, 0.42, 1.35, 0.14, 0.84, 0.03, p.ochre);
    cellHatches.addBox(0, -0.12, 0.76, 1.24, 0.1, 0.12, p.vermilion);

    // Spinning glowing central drone reserve core visible inside upper VLS well
    const reserveCore = new MeshBuilder();
    reserveCore.addPrism(0, 0, 0, 6, 0.46, 0.46, 0.56, p.furnaceGlow);
    addHoloRingAssembly(reserveCore, 0.56, 6, 0.08, 0.12, p.ochre, 0.12);

    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.12, 0, 0.14, 0.18, 0.24, 6, p.beaconStrobe);

    return makeNativeModel(
      'hive',
      {
        body: makePart(body),
        cellHatches: makePart(cellHatches, [0, y0 + 1.28, 1.38]),
        reserveCore: makePart(reserveCore, [0, y0 + 1.72, 0]),
        beacon: makePart(beacon, [-0.22, y0 + 2.24, -0.18]),
      },
      { w: 2, h: 2, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 23. emptower (2x2): Copper Arc-Pylon
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (bottom-4)
   * ------------------------------------------------------------------------*/
  const emptower = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 2, 2, p);

    // Reinforced octagonal surge transformer plinth + 4 corner copper arrestor pylons
    body.addPrism(0, y0 + 0.42, 0, 8, 1.28, 1.56, 0.84, p.gunmetal);
    body.addPrism(0, y0 + 0.92, 0, 8, 1.05, 1.26, 0.24, p.vermilion);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const px = Math.cos(a) * 1.44;
      const pz = Math.sin(a) * 1.44;
      body.addCylinder(px, y0 + 0.72, pz, 0.14, 0.2, 1.44, 8, p.copper);
      body.addCylinder(px, y0 + 1.52, pz, 0.18, 0.18, 0.18, 8, p.amberLamp);
      addPipeRun(
        body,
        [
          [px * 0.92, y0 + 0.98, pz * 0.92],
          [px * 0.52, y0 + 1.12, pz * 0.52],
        ],
        0.07,
        p.deepSteel,
        p.copper
      );
    }

    // Tall stepped copper Tesla coil spire rising cleanly from center
    const spire = new MeshBuilder();
    spire.addCylinder(0, 1.35, 0, 0.32, 0.56, 2.7, 10, p.copper);
    for (let i = 0; i < 5; i++) {
      spire.addCylinder(0, 0.35 + i * 0.52, 0, 0.58 - i * 0.04, 0.58 - i * 0.04, 0.14, 10, p.darkIron);
    }

    // Twin counter-rotating copper/arc-glow induction rings (`chargeRing1`, `chargeRing2`)
    const chargeRing1 = new MeshBuilder();
    addHoloRingAssembly(chargeRing1, 0.88, 10, 0.12, 0.14, p.copper, 0);
    addHoloRingAssembly(chargeRing1, 0.76, 10, 0.07, 0.08, p.arcSpark, 0);

    const chargeRing2 = new MeshBuilder();
    addHoloRingAssembly(chargeRing2, 0.72, 10, 0.11, 0.12, p.ochre, 0);
    addHoloRingAssembly(chargeRing2, 0.62, 10, 0.06, 0.08, p.amberLamp, 0);

    // Apex crackling copper-arc discharge sphere
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0, 0, 8, 0.34, 0.34, 0.56, p.amberLamp);
    crystal.addPrism(0, 0.36, 0, 6, 0.08, 0.24, 0.34, p.arcSpark);

    return makeNativeModel(
      'emptower',
      {
        body: makePart(body),
        spire: makePart(spire, [0, y0 + 1.0, 0]),
        chargeRing1: makePart(chargeRing1, [0, y0 + 2.05, 0]),
        chargeRing2: makePart(chargeRing2, [0, y0 + 2.95, 0]),
        crystal: makePart(crystal, [0, y0 + 3.92, 0]),
      },
      { w: 2, h: 2, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 24. obelisk (2x2): Furnace Lance-Tower
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (bottom-5)
   * ------------------------------------------------------------------------*/
  const obelisk = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 2, 2, p);

    // Heavy stepped industrial plinth with 4 armored furnace intakes & copper conduits
    body.addPrism(0, y0 + 0.56, 0, 8, 1.18, 1.56, 1.12, p.darkIron);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      body.addBeveledBox(Math.cos(a) * 1.15, y0 + 0.52, Math.sin(a) * 1.15, 0.62, 0.88, 0.42, 0.04, {
        ...p.gunmetal,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
      body.addBox(Math.cos(a) * 1.38, y0 + 0.48, Math.sin(a) * 1.38, 0.32, 0.48, 0.08, {
        ...p.furnaceGlow,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
    // Tall tapered brutalist gunmetal monolith shaft
    body.addPrism(0, y0 + 2.25, 0, 6, 0.58, 0.96, 2.55, p.gunmetal);
    body.addPrism(0, y0 + 1.75, 0, 6, 0.86, 0.88, 0.24, p.vermilion);
    body.addPrism(0, y0 + 2.85, 0, 6, 0.72, 0.74, 0.22, p.ochre);
    // Vertical copper power busbars up the shaft
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addPipe(
        [
          [Math.cos(a) * 1.12, y0 + 0.82, Math.sin(a) * 1.12],
          [Math.cos(a) * 0.66, y0 + 3.45, Math.sin(a) * 0.66],
        ],
        0.075,
        6,
        p.copper
      );
    }

    // Blazing central focal thermal-lance crystal core
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.22, 0, 6, 0.28, 0.36, 0.78, p.fieldCyan);
    crystal.addPrism(0, 0.78, 0, 6, 0.04, 0.28, 0.38, p.arcSpark);
    crystal.addPrism(0, -0.32, 0, 6, 0.36, 0.08, 0.32, p.slagCore);

    // 4 heavy bronze/ochre armored focus petals (`focusPetal0`..`focusPetal3`) flaring outward on charge
    const parts: Record<string, ModelPart<CpuMesh>> = {
      body: makePart(body),
      crystal: makePart(crystal, [0, y0 + 3.92, 0]),
    };
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const pm = new MeshBuilder();
      pm.addBeveledBox(0, 0.45, 0, 0.24, 1.05, 0.36, 0.04, p.ochre);
      pm.addBox(0, 0.96, 0, 0.16, 0.24, 0.26, p.vermilion);
      parts[`focusPetal${i}`] = makePart(pm, [Math.cos(a) * 0.56, y0 + 3.38, Math.sin(a) * 0.56]);
    }

    return makeNativeModel('obelisk', parts, { w: 2, h: 2, faction: 'ironbloom' });
  })();

  /* --------------------------------------------------------------------------
   * 24b. artillery (2x2): Earthshaker Battery (Counter-Battery Siege Howitzer)
   * Heavy riveted octagonal gunpit, armored breech shield, long elevated siege
   * howitzer barrel with hydraulic recoil piston & hazard stripes.
   * ------------------------------------------------------------------------*/
  const artillery = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 2, 2, p);

    // Heavy riveted octagonal recessed gunpit parapet + reinforced blast collar
    body.addPrism(0, y0 + 0.36, 0, 8, 1.42, 1.64, 0.72, p.gunmetal);
    body.addPrism(0, y0 + 0.76, 0, 8, 1.32, 1.44, 0.14, p.darkIron);
    body.addCylinder(0, y0 + 0.78, 0, 1.06, 1.12, 0.16, 10, p.recess);
    body.addCylinder(0, y0 + 0.86, 0, 1.02, 1.08, 0.14, 10, p.deepSteel);
    // 4 heavy bolted hydraulic recoil outrigger spades gripping the pad corners
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      body.addBeveledBox(ca * 1.42, y0 + 0.28, sa * 1.42, 0.42, 0.52, 0.62, 0.04, {
        ...p.darkIron,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
      body.addBox(ca * 1.48, y0 + 0.44, sa * 1.48, 0.24, 0.16, 0.36, {
        ...p.vermilion,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
    // Front & rear hazard warning skirts + side ready-rack of heavy brass howitzer shells
    addHazardStripes(body, 0, y0 + 0.16, 1.56, 1.36, 0.16, 0.08, 6, 'x', p.ochre, p.recess);
    addHazardStripes(body, 0, y0 + 0.16, -1.56, 1.36, 0.16, 0.08, 6, 'x', p.ochre, p.recess);
    body.addBeveledBox(-1.46, y0 + 0.24, 0, 0.36, 0.34, 0.96, 0.03, p.darkIron);
    for (const sz of [-0.28, 0, 0.28]) {
      body.addCylinder(-1.46, y0 + 0.54, sz, 0.08, 0.09, 0.32, 6, p.ochre);
      body.addCone(-1.46, y0 + 0.78, sz, 0.08, 0.16, 6, p.vermilion);
    }

    // Rotating armored howitzer gun carriage & sloped breech shield (`turret`)
    const turretMesh = new MeshBuilder();
    turretMesh.addCylinder(0, 0.16, 0, 0.96, 1.04, 0.32, 10, p.deepSteel);
    // Heavy twin trunnion cheek walls & sloped frontal armored gun shield
    for (const sx of [-0.62, 0.62]) {
      turretMesh.addBeveledBox(sx, 0.76, -0.08, 0.28, 1.12, 1.18, 0.05, p.gunmetal);
      turretMesh.addBox(sx * 1.18, 0.76, -0.08, 0.12, 0.78, 0.78, p.vermilion);
      turretMesh.addCylinder(sx * 1.14, 1.02, 0.14, 0.2, 0.2, 0.22, 8, { ...p.ochre, axis: 'x' });
    }
    // Sloped frontal breech blast shield with hazard stripe brow
    turretMesh.addBeveledBox(0, 0.88, 0.62, 1.52, 0.88, 0.24, 0.05, { ...p.darkIron, rot: [-0.24, 0, 0] });
    addHazardStripes(turretMesh, 0, 0.54, 0.76, 1.18, 0.14, 0.06, 6, 'x', p.ochre, p.recess);
    // Rear armored counterweight ammo bustle + glowing amber ballistic rangefinder
    turretMesh.addBeveledBox(0, 0.66, -0.82, 1.18, 0.78, 0.68, 0.05, p.darkIron);
    turretMesh.addBox(0, 1.08, -0.78, 0.96, 0.12, 0.52, p.ochre);
    turretMesh.addBeveledBox(0.56, 1.38, -0.32, 0.34, 0.28, 0.42, 0.03, p.deepSteel);
    turretMesh.addBox(0.56, 1.38, -0.09, 0.22, 0.14, 0.08, p.amberLamp);

    // Long elevated heavy siege howitzer barrel with hydraulic recoil piston (`barrel`, parent = turret)
    const barrelRaw = new MeshBuilder();
    // Heavy breech block & glowing chamber heat-slit
    barrelRaw.addBeveledBox(0, 0.02, -0.34, 0.64, 0.62, 0.92, 0.05, p.gunmetal);
    barrelRaw.addBox(0, 0.06, -0.82, 0.42, 0.32, 0.08, p.furnaceGlow);
    // Underslung heavy ochre hydraulic recoil piston & recuperator cylinder
    barrelRaw.addCylinder(0, -0.26, 0.62, 0.14, 0.15, 1.38, 8, { ...p.ochre, axis: 'z' });
    barrelRaw.addCylinder(0, -0.26, 1.36, 0.08, 0.08, 0.52, 8, { ...p.chalk, axis: 'z' });
    // Main heavy rifled siege howitzer tube + armored thermal jacket + vermilion collar
    barrelRaw.addCylinder(0, 0.06, 0.54, 0.28, 0.32, 1.05, 10, { ...p.darkIron, axis: 'z' });
    barrelRaw.addCylinder(0, 0.06, 1.56, 0.2, 0.24, 1.62, 10, { ...p.deepSteel, axis: 'z' });
    barrelRaw.addCylinder(0, 0.06, 1.06, 0.3, 0.3, 0.22, 10, { ...p.vermilion, axis: 'z' });
    barrelRaw.addCylinder(0, 0.06, 1.88, 0.24, 0.24, 0.16, 10, { ...p.ochre, axis: 'z' });
    // Heavy slotted double-baffle muzzle brake & incandescent bore throat
    barrelRaw.addBeveledBox(0, 0.06, 2.48, 0.48, 0.42, 0.44, 0.04, p.darkIron);
    barrelRaw.addBox(0, 0.06, 2.48, 0.52, 0.16, 0.16, p.ochre);
    barrelRaw.addCylinder(0, 0.06, 2.72, 0.16, 0.16, 0.08, 8, { ...p.furnaceGlow, axis: 'z' });

    const barrel = new MeshBuilder();
    barrel.merge(barrelRaw, 0, 0, 0, -0.44, 0, 0);

    return makeNativeModel(
      'artillery',
      {
        body: makePart(body),
        turret: makePart(turretMesh, [0, y0 + 0.9, 0]),
        barrel: makePart(barrel, [0, 1.02, 0.16], 'turret'),
      },
      { w: 2, h: 2, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 25. aegis_dome (3x3): Blast-Field Projector
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (bottom-6)
   * ------------------------------------------------------------------------*/
  const aegis_dome = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 3, 3, p);

    // Heavy octagonal armored projector plinth
    body.addPrism(0, y0 + 0.45, 0, 8, 2.08, 2.42, 0.9, p.gunmetal);
    body.addPrism(0, y0 + 0.96, 0, 8, 2.18, 2.14, 0.16, p.vermilion);
    // Geodesic ribbed industrial dome frame (crossed vaulted iron ribs)
    addRibbedArch(body, 0, y0 + 0.96, 0, 3.65, 1.95, 0.18, p.ochre, p.amberLamp);
    const crossArch = new MeshBuilder();
    addRibbedArch(crossArch, 0, 0, 0, 3.65, 1.95, 0.18, p.ochre, p.amberLamp);
    body.merge(crossArch, 0, y0 + 0.96, 0, 0, Math.PI * 0.5, 0, 1, 1, 1);
    body.merge(crossArch, 0, y0 + 0.96, 0, 0, Math.PI * 0.25, 0, 1, 1, 1);
    body.merge(crossArch, 0, y0 + 0.96, 0, 0, -Math.PI * 0.25, 0, 1, 1, 1);
    // Equatorial containment ring + top telemetry dish
    addHoloRingAssembly(body, 1.82, 12, 0.14, 0.16, p.deepSteel, y0 + 1.55);
    body.addCylinder(0, y0 + 3.02, 0, 0.36, 0.46, 0.22, 8, p.darkIron);
    body.addPrism(0, y0 + 3.42, 0.08, 8, 0.58, 0.16, 0.22, { ...p.chalk, rot: [0.65, 0, 0] });

    // Luminous central blast-field shieldCore pulsing beneath the geodesic dome
    const shieldCore = new MeshBuilder();
    shieldCore.addPrism(0, 0, 0, 10, 1.24, 1.38, 1.28, p.fieldDeep);
    shieldCore.addPrism(0, 0.55, 0, 10, 0.72, 1.18, 0.56, p.fieldCyan);
    addHoloRingAssembly(shieldCore, 1.42, 10, 0.1, 0.12, p.fieldCyan, 0.12);

    // 4 heavy perimeter curved-conduit field projector pylons (`projectorPylon0`..`projectorPylon3`)
    const parts: Record<string, ModelPart<CpuMesh>> = {
      body: makePart(body),
      shieldCore: makePart(shieldCore, [0, y0 + 1.48, 0]),
    };
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const pm = new MeshBuilder();
      pm.addBeveledBox(0, 0.58, 0, 0.48, 1.16, 0.48, 0.04, p.darkIron);
      pm.addCylinder(0, 1.32, 0, 0.18, 0.24, 0.42, 8, p.copper);
      pm.addPrism(0, 1.62, 0, 6, 0.22, 0.22, 0.28, p.fieldCyan);
      parts[`projectorPylon${i}`] = makePart(pm, [Math.cos(a) * 2.38, y0 + 0.08, Math.sin(a) * 2.38]);
    }

    return makeNativeModel('aegis_dome', parts, { w: 3, h: 3, faction: 'ironbloom' });
  })();

  /* --------------------------------------------------------------------------
   * 26. sleeper (1x1): Sub-Floor Blast-Trap
   * Reference: `docs/art-references/buildings/ironbloom/08_walls_and_defenses.png` (bottom-7)
   * ------------------------------------------------------------------------*/
  const sleeper = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 1, 1, p);

    // Low-profile armored hatch rim surrounding recessed subterranean ambush pit
    body.addBox(0, y0 + 0.05, 0, 1.48, 0.1, 1.48, p.darkIron);
    body.addBox(0, y0 + 0.07, 0, 1.18, 0.08, 1.18, p.recess);
    addHazardStripes(body, 0, y0 + 0.09, 0.76, 1.38, 0.05, 0.1, 6, 'x', p.ochre, p.recess);

    // Hinged flush blast-plate lid pivoted at back edge (-Z) so rx = -1.18 flips it open cleanly
    const camouflageLid = new MeshBuilder();
    camouflageLid.addBeveledBox(0, 0.05, 0.66, 1.24, 0.1, 1.24, 0.02, p.padOuter);
    camouflageLid.addBox(0, 0.1, 0.66, 0.92, 0.04, 0.92, p.gunmetal);
    camouflageLid.addBox(0, 0.11, 1.18, 0.44, 0.04, 0.12, p.ochre);

    // Recessed twin-gun subterranean ambush popTurret
    const popTurret = new MeshBuilder();
    popTurret.addCylinder(0, 0.22, 0, 0.48, 0.52, 0.44, 8, p.deepSteel);
    popTurret.addBeveledBox(0, 0.56, 0, 0.68, 0.36, 0.64, 0.04, p.vermilion);
    popTurret.addBox(0, 0.62, 0.32, 0.32, 0.12, 0.08, p.furnaceGlow);

    const makeTrapBarrel = (bx: number): ModelPart<CpuMesh> => {
      const mb = new MeshBuilder();
      mb.addCylinder(0, 0, 0.42, 0.07, 0.085, 0.84, 8, { ...p.darkIron, axis: 'z' });
      mb.addCylinder(0, 0, 0.84, 0.09, 0.09, 0.12, 8, { ...p.ochre, axis: 'z' });
      return makePart(mb, [bx, 0.56, 0.28], 'popTurret');
    };

    return makeNativeModel(
      'sleeper',
      {
        body: makePart(body),
        camouflageLid: makePart(camouflageLid, [0, y0 + 0.08, -0.66]),
        popTurret: makePart(popTurret, [0, y0 + 0.08, 0]),
        barrelL: makeTrapBarrel(-0.18),
        barrelR: makeTrapBarrel(0.18),
      },
      { w: 1, h: 1, faction: 'ironbloom' }
    );
  })();

  /* --------------------------------------------------------------------------
   * 27. superweapon (5x4): Orbital Slag-Silo
   * Reference: `docs/art-references/buildings/ironbloom/07_orbital_tech_wonder.png` (bottom-center)
   * ------------------------------------------------------------------------*/
  const superweapon = (() => {
    const body = new MeshBuilder();
    const y0 = addIronApron(body, 5, 4, p);

    // Colossal octagonal fortified artillery bastion with battered concrete buttresses
    body.addPrism(0, y0 + 0.92, 0, 8, 3.35, 3.85, 1.84, p.gunmetal);
    body.addPrism(0, y0 + 1.92, 0, 8, 3.48, 3.42, 0.22, p.vermilion);
    addButtressRibs(body, 0, y0, 3.45, 4.2, 0.46, 1.78, 4, 'x', p.padOuter, p.darkIron);
    addButtressRibs(body, 0, y0, -3.45, 4.2, 0.46, 1.78, 4, 'x', p.padOuter, p.darkIron);
    addBlastDoor(body, 0, y0, 3.55, 1.48, 1.24, '+z', p);
    addBlastDoor(body, 3.55, y0, 0, 1.48, 1.24, '+x', p);

    // Twin armored flank cryogenic/slag propellant drums (east & west corners)
    for (const sx of [-3.68, 3.68]) {
      body.addCylinder(sx, y0 + 1.28, 0.95, 0.78, 0.84, 2.45, 10, p.gunmetal);
      body.addCylinder(sx, y0 + 2.58, 0.95, 0.56, 0.78, 0.34, 10, p.darkIron);
      body.addCylinder(sx, y0 + 1.82, 0.95, 0.86, 0.86, 0.24, 10, p.vermilion);
      addPipeRun(
        body,
        [
          [sx, y0 + 0.45, 1.75],
          [sx, y0 + 1.65, 1.82],
          [sx * 0.72, y0 + 1.92, 1.15],
        ],
        0.13,
        p.furnaceGlow,
        p.darkIron
      );
    }
    // High-voltage capacitor bank mounting deck on left flank (-X)
    body.addBeveledBox(-2.95, y0 + 2.08, -1.25, 1.85, 0.26, 3.35, 0.04, p.darkIron);
    // Upper parapet safety railing & glow trims
    addHoloRingAssembly(body, 2.85, 8, 0.14, 0.16, p.ochre, y0 + 2.08);

    // Massive rotating heavy ordnance turntable & trunnion cheeks (`turret`)
    const turretMesh = new MeshBuilder();
    turretMesh.addCylinder(0, 0.28, 0, 2.15, 2.35, 0.56, 12, p.deepSteel);
    turretMesh.addBeveledBox(-1.18, 1.42, -0.15, 0.56, 2.25, 1.85, 0.06, p.ochre);
    turretMesh.addBeveledBox(1.18, 1.42, -0.15, 0.56, 2.25, 1.85, 0.06, p.ochre);
    turretMesh.addBox(-1.18, 1.42, -0.15, 0.62, 1.45, 0.85, p.darkIron);
    turretMesh.addBox(1.18, 1.42, -0.15, 0.62, 1.45, 0.85, p.darkIron);
    turretMesh.addBeveledBox(0, 0.88, -1.35, 2.05, 1.05, 1.15, 0.06, p.gunmetal);

    // Colossal armored breech & elevation cradle (`elevationCradle`, parent = turret)
    const elevationCradle = new MeshBuilder();
    elevationCradle.addBeveledBox(0, 0.15, -0.35, 1.75, 1.45, 2.65, 0.08, p.gunmetal);
    elevationCradle.addBox(0, 0.92, -0.35, 1.42, 0.24, 2.15, p.vermilion);
    // Twin hydraulic recoil recuperator cylinders atop breech
    for (const bx of [-0.54, 0.54]) {
      elevationCradle.addCylinder(bx, 0.82, 0.68, 0.24, 0.24, 2.25, 8, { ...p.ochre, axis: 'z' });
    }
    elevationCradle.addBox(0, 0.25, -1.68, 1.15, 0.72, 0.18, p.slagCore);

    // Giant rifled Orbital Slag-Hammer cannon barrel (`recoilSled`, parent = elevationCradle)
    const recoilSled = new MeshBuilder();
    recoilSled.addCylinder(0, 0.18, 1.85, 0.52, 0.68, 3.65, 12, { ...p.deepSteel, axis: 'z' });
    recoilSled.addCylinder(0, 0.18, 2.85, 0.62, 0.62, 0.42, 12, { ...p.vermilion, axis: 'z' });
    recoilSled.addCylinder(0, 0.18, 3.75, 0.6, 0.54, 0.52, 12, { ...p.ochre, axis: 'z' });
    recoilSled.addCylinder(0, 0.18, 4.02, 0.36, 0.36, 0.1, 10, { ...p.slagCore, axis: 'z' });

    // Rear articulated thermal louver hood venting during cooldown (`heatVents`, parent = turret)
    const heatVents = new MeshBuilder();
    heatVents.addBeveledBox(0, 0.24, -0.35, 1.75, 0.42, 1.15, 0.04, p.darkIron);
    heatVents.addBox(0, 0.08, -0.35, 1.45, 0.16, 0.85, p.furnaceGlow);
    heatVents.addBox(0, 0.46, -0.35, 1.65, 0.08, 0.26, p.ochre);

    // 4 horizontal glowing high-voltage slag capacitor coil banks (`capBank0`..`capBank3`)
    const parts: Record<string, ModelPart<CpuMesh>> = {
      body: makePart(body),
      turret: makePart(turretMesh, [0, y0 + 2.02, 0]),
      elevationCradle: makePart(elevationCradle, [0, 1.65, -0.05], 'turret'),
      recoilSled: makePart(recoilSled, [0, 0, 0.35], 'elevationCradle'),
      heatVents: makePart(heatVents, [0, 1.42, -1.35], 'turret'),
    };
    for (let i = 0; i < 4; i++) {
      const cz = -2.42 + i * 0.78;
      const cm = new MeshBuilder();
      cm.addCylinder(0, 0.38, 0, 0.28, 0.28, 1.38, 10, { ...p.slagCore, axis: 'x' });
      cm.addCylinder(-0.62, 0.38, 0, 0.34, 0.34, 0.18, 8, { ...p.copper, axis: 'x' });
      cm.addCylinder(0.62, 0.38, 0, 0.34, 0.34, 0.18, 8, { ...p.copper, axis: 'x' });
      cm.addCylinder(0, 0.38, 0, 0.33, 0.33, 0.14, 8, { ...p.darkIron, axis: 'x' });
      parts[`capBank${i}`] = makePart(cm, [-2.95, y0 + 2.2, cz]);
    }

    return makeNativeModel('superweapon', parts, { w: 5, h: 4, faction: 'ironbloom' });
  })();

  return { turret, sam, hive, emptower, obelisk, artillery, aegis_dome, sleeper, superweapon };
}
