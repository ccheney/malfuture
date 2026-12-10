/**
 * Aurelia Directorate (`aurelia`) Tactical Defenses & Superweapon (8 buildings):
 *   - `turret` (2x2): Precision Flak Turret (Twin-Beam Rail-Pod)
 *   - `sam` (2x2): Executive Interceptor Battery (Starlight SAM Battery)
 *   - `hive` (2x2): Swarm Intercept Nest (Geodesic Drone Hive)
 *   - `emptower` (2x2): Ion Lockout Spire
 *   - `obelisk` (2x2): Solaris Beam Tower
 *   - `aegis_dome` (3x3): Sovereign Aegis Dome
 *   - `sleeper` (1x1): Stealth Compliance Pod
 *   - `superweapon` (5x4): Directorate Orbital Lance
 *
 * Authoritative Nano Banana 3 references:
 *   - `docs/art-references/buildings/aurelia/07_orbital_tech_wonder.png`
 *   - `docs/art-references/buildings/aurelia/08_walls_and_defenses.png`
 */

import type { CpuMesh, ModelDef, ModelPart } from '../../models.js';
import { addHoloRingAssembly, type BuildingBuilderContext } from '../primitives.js';
import {
  addAureliaArmillaryRing,
  addAureliaButtress,
  addAureliaCoreOrb,
  addAureliaPad,
  addAureliaSteps,
  type AureliaPalette,
} from './palette.js';

function buildTurret(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 2, 2, P);

  // Circular stepped gold-collared turret plinth with cyan perimeter panels (08_walls_and_defenses.png #6)
  body.addPrism(0, y0 + 0.34, 0, 8, 1.15, 1.38, 0.68, P.pearl);
  body.addPrism(0, y0 + 0.72, 0, 8, 1.2, 1.18, 0.16, P.factionGold);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 1.22, y0 + 0.36, Math.sin(a) * 1.22, 0.12, 0.34, 0.42, {
      ...P.solarisGlow,
      rot: [0, -a, 0],
    });
  }

  // turret: sleek sculpted pearl-white & gold twin-rail turret housing
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0.2, 0, 0.88, 0.96, 0.36, 10, P.navy);
  turret.addBeveledBox(0, 0.66, -0.1, 1.18, 0.68, 1.32, 0.1, P.pearlBright);
  turret.addBeveledBox(0, 0.72, -0.35, 1.24, 0.42, 0.68, 0.06, P.factionPanel);
  // Twin side circular golden trunnion pods
  for (const sx of [-0.66, 0.66]) {
    turret.addCylinder(sx, 0.7, 0.18, 0.28, 0.28, 0.18, 8, { ...P.factionGold, axis: 'x' });
    turret.addCylinder(sx * 1.08, 0.7, 0.18, 0.14, 0.14, 0.1, 8, { ...P.solarisGlow, axis: 'x' });
  }

  // barrelL / barrelR: parallel twin precision accelerator barrels with cyan channels
  const buildRailBarrel = () => {
    const mb = new MeshBuilder();
    mb.addBeveledBox(0, 0, 0.78, 0.24, 0.26, 1.56, 0.04, P.pearlBright);
    mb.addBox(0, 0.06, 0.82, 0.1, 0.12, 1.44, P.solarisGlow);
    mb.addCylinder(0, 0, 1.56, 0.14, 0.16, 0.18, 8, { ...P.factionGold, axis: 'z' });
    return mb;
  };
  const barrelL = buildRailBarrel();
  const barrelR = buildRailBarrel();

  // ammoDrum: rear gold-banded rotary capacitor drum spinning during rapid fire
  const ammoDrum = new MeshBuilder();
  ammoDrum.addCylinder(0, 0, 0, 0.32, 0.32, 0.62, 8, { ...P.navy, axis: 'z' });
  ammoDrum.addCylinder(0, 0, 0, 0.36, 0.36, 0.16, 8, { ...P.factionGold, axis: 'z' });
  ammoDrum.addCylinder(0, 0, -0.26, 0.22, 0.22, 0.12, 8, { ...P.solarisGlow, axis: 'z' });

  return makeNativeModel(
    'turret',
    {
      body: makePart(body),
      turret: makePart(turret, [0, y0 + 0.82, 0]),
      barrelL: makePart(barrelL, [-0.36, 0.72, 0.38], 'turret'),
      barrelR: makePart(barrelR, [0.36, 0.72, 0.38], 'turret'),
      ammoDrum: makePart(ammoDrum, [0, 0.64, -0.92], 'turret'),
    },
    { w: 2, h: 2, faction: 'aurelia' }
  );
}

function buildSam(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 2, 2, P);

  // Octagonal pearl-white & gold Skyguard plinth (08_walls_and_defenses.png #7)
  body.addPrism(0, y0 + 0.32, 0, 8, 1.24, 1.46, 0.64, P.pearl);
  body.addPrism(0, y0 + 0.7, 0, 8, 1.28, 1.26, 0.18, P.factionGold);
  body.addCylinder(0, y0 + 0.84, 0, 0.96, 1.02, 0.18, 10, P.navy);

  // turret: rotating azimuth yoke pedestal
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0.24, 0, 0.82, 0.9, 0.48, 8, P.pearlBright);
  for (const sx of [-0.54, 0.54]) {
    turret.addBeveledBox(sx, 0.78, -0.06, 0.26, 0.96, 0.56, 0.04, P.pearlBright);
    turret.addBox(sx, 0.82, -0.06, 0.3, 0.26, 0.62, P.factionGold);
  }
  turret.addBeveledBox(0, 0.66, -0.35, 0.86, 0.48, 0.48, 0.05, P.factionPanel);

  // launcherPod: quad-tube pearl-white & gold Starlight SAM launcher housing (parent: turret)
  const launcherPod = new MeshBuilder();
  launcherPod.addBeveledBox(0, 0, 0, 1.44, 0.82, 1.38, 0.06, P.navy);
  for (const sx of [-0.46, 0.46]) {
    for (const sy of [-0.22, 0.22]) {
      launcherPod.addCylinder(sx, sy, 0.06, 0.22, 0.22, 1.44, 8, { ...P.pearlBright, axis: 'z' });
      launcherPod.addCylinder(sx, sy, 0.72, 0.25, 0.25, 0.14, 8, { ...P.factionGold, axis: 'z' });
      launcherPod.addCylinder(sx, sy, -0.62, 0.25, 0.25, 0.14, 8, { ...P.factionGold, axis: 'z' });
    }
  }

  // missile0..3: 4 crisp white-and-gold Starlight interceptor warheads peeking out of the quad tubes (parent: launcherPod)
  const missileOffsets: Array<[number, number]> = [
    [-0.46, 0.22],
    [0.46, 0.22],
    [-0.46, -0.22],
    [0.46, -0.22],
  ];
  const missileParts: Record<string, ModelPart<CpuMesh>> = {};
  for (let i = 0; i < missileOffsets.length; i++) {
    const [mx, my] = missileOffsets[i];
    const mMb = new MeshBuilder();
    mMb.addCylinder(0, 0, 0, 0.13, 0.13, 0.36, 8, { ...P.pearlBright, axis: 'z' });
    mMb.addCone(0, 0, 0.36, 0.13, 0.38, 8, { ...P.solarisGlow, rot: [Math.PI * 0.5, 0, 0] });
    missileParts[`missile${i}`] = makePart(mMb, [mx, my, 0.78], 'launcherPod');
  }

  return makeNativeModel(
    'sam',
    {
      body: makePart(body),
      turret: makePart(turret, [0, y0 + 0.9, 0]),
      launcherPod: makePart(launcherPod, [0, 1.05, 0.06], 'turret'),
      ...missileParts,
    },
    { w: 2, h: 2, faction: 'aurelia' }
  );
}

function buildHive(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 2, 2, P);

  // Faceted octagonal pearl-white & gold geodesic drone-nest bastion (08_walls_and_defenses.png #8)
  body.addPrism(0, y0 + 0.56, 0, 8, 1.38, 1.52, 1.12, P.pearlBright);
  body.addPrism(0, y0 + 1.18, 0, 8, 1.44, 1.44, 0.14, P.factionGold);
  // Recessed dark hexagonal drone egress ports around the octagonal perimeter
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    body.addBox(ca * 1.38, y0 + 0.58, sa * 1.38, 0.14, 0.68, 0.58, {
      ...P.navy,
      rot: [0, -a, 0],
    });
    body.addBox(ca * 1.42, y0 + 0.58, sa * 1.42, 0.08, 0.42, 0.36, {
      ...P.solarisSoft,
      rot: [0, -a, 0],
    });
  }
  // Sloped upper geodesic golden-ribbed dome skirt leaving top launch bay open
  body.addPrism(0, y0 + 1.62, 0, 8, 0.96, 1.42, 0.78, P.navy);
  addHoloRingAssembly(body, 1.24, 8, 0.16, 0.68, P.factionGold, y0 + 1.62);

  // cellHatches: hinged hexagonal gold-trimmed top launch bay hatch cover
  const cellHatches = new MeshBuilder();
  cellHatches.addPrism(0, 0.06, 0.72, 6, 0.88, 0.94, 0.12, P.factionGold);
  cellHatches.addPrism(0, 0.14, 0.72, 6, 0.72, 0.74, 0.06, P.navySlate);
  cellHatches.addBox(0, 0.16, 0.72, 0.62, 0.05, 0.1, P.solarisGlow);

  // reserveCore: glowing cyan swarm-fabricator core pulsing inside the geodesic hive
  const reserveCore = new MeshBuilder();
  addAureliaCoreOrb(reserveCore, 0, 0, 0, 0.58, P, P.solarisGlow);

  // beacon: slender telemetry spire mounted on the rim
  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.35, 0, 0.04, 0.07, 0.7, 6, P.pearlBright);
  beacon.addCylinder(0, 0.76, 0, 0.1, 0.1, 0.12, 6, P.solarisGlow);

  return makeNativeModel(
    'hive',
    {
      body: makePart(body),
      cellHatches: makePart(cellHatches, [0, y0 + 1.98, -0.72]),
      reserveCore: makePart(reserveCore, [0, y0 + 1.48, 0]),
      beacon: makePart(beacon, [1.15, y0 + 1.26, -0.82]),
    },
    { w: 2, h: 2, faction: 'aurelia' }
  );
}

function buildEmpTower(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 2, 2, P);

  // Fluted sculpted pearl-white & gold pedestal with glowing vertical ion conduits (08_walls_and_defenses.png #9)
  body.addPrism(0, y0 + 0.32, 0, 8, 1.15, 1.48, 0.64, P.pearl);
  body.addPrism(0, y0 + 1.32, 0, 8, 0.62, 1.05, 1.48, P.pearlBright);
  body.addCylinder(0, y0 + 1.28, 0, 0.58, 0.78, 1.22, 8, P.solarisGlow);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addAureliaButtress(body, Math.cos(a) * 0.72, y0, Math.sin(a) * 0.72, a, 2.05, 0.52, 0.28, P, false);
  }
  body.addCylinder(0, y0 + 2.15, 0, 0.78, 0.68, 0.24, 10, P.factionGold);

  // spire: upper rotating gilded crown emitter column
  const spire = new MeshBuilder();
  spire.addCylinder(0, 0.28, 0, 0.42, 0.56, 0.56, 8, P.pearlBright);
  spire.addCylinder(0, 0.62, 0, 0.52, 0.46, 0.16, 8, P.factionGold);

  // chargeRing1 / chargeRing2: two dramatic counter-rotating interlocking golden gyroscopic ion rings!
  const chargeRing1 = new MeshBuilder();
  addAureliaArmillaryRing(chargeRing1, 1.16, 14, 0.14, 0.52, 0.24, P);
  addHoloRingAssembly(chargeRing1, 1.26, 12, 0.07, 0.08, P.solarisGlow, 0);

  const chargeRing2 = new MeshBuilder();
  addAureliaArmillaryRing(chargeRing2, 0.92, 12, 0.13, -0.68, -0.32, P);

  // crystal: blazing Solaris cyan ion plasma orb suspended at the ring center
  const crystal = new MeshBuilder();
  addAureliaCoreOrb(crystal, 0, 0, 0, 0.52, P, P.solarisGlow);

  return makeNativeModel(
    'emptower',
    {
      body: makePart(body),
      spire: makePart(spire, [0, y0 + 2.24, 0]),
      chargeRing1: makePart(chargeRing1, [0, y0 + 3.65, 0]),
      chargeRing2: makePart(chargeRing2, [0, y0 + 3.65, 0]),
      crystal: makePart(crystal, [0, y0 + 3.65, 0]),
    },
    { w: 2, h: 2, faction: 'aurelia' }
  );
}

function buildObelisk(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 2, 2, P);

  // Tall tapered pearl-white & gold fluted Solaris Beam Tower (08_walls_and_defenses.png #10)
  body.addPrism(0, y0 + 0.42, 0, 8, 1.15, 1.48, 0.84, P.pearl);
  addAureliaSteps(body, 0, y0, 1.42, 0.92, 0.65, 0.58, 3, 'z', 1, P);
  body.addPrism(0, y0 + 2.15, 0, 8, 0.54, 1.05, 2.75, P.pearlBright);
  // 4 golden corner buttress fins + vertical glowing cyan focal channels
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addAureliaButtress(body, Math.cos(a) * 0.86, y0 + 0.2, Math.sin(a) * 0.86, a, 2.85, 0.48, 0.26, P, false);
    const fa = (i / 4) * Math.PI * 2;
    body.addBox(Math.cos(fa) * 0.72, y0 + 2.15, Math.sin(fa) * 0.72, 0.16, 2.35, 0.16, {
      ...P.solarisGlow,
      rot: [0, -fa, 0],
    });
  }
  // Upper gilded sunburst focus collar
  body.addPrism(0, y0 + 3.62, 0, 8, 0.68, 0.56, 0.28, P.factionGold);

  // crystal: tall vertical faceted diamond Solaris cyan focal crystal
  const crystal = new MeshBuilder();
  crystal.addPrism(0, -0.35, 0, 6, 0.36, 0.08, 0.72, P.solarisGlow);
  crystal.addPrism(0, 0.38, 0, 6, 0.08, 0.36, 0.82, P.solarisGlow);

  // focusPetal0..3: 4 sculpted golden sunburst focal prongs flaring outward with charge
  const petalParts: Record<string, ModelPart<CpuMesh>> = {};
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pMb = new MeshBuilder();
    pMb.addBeveledBox(0, 0.68, 0, 0.24, 1.36, 0.18, 0.04, { ...P.factionGold, rot: [0, -a, 0] });
    pMb.addPrism(0, 1.52, 0, 4, 0.04, 0.18, 0.42, { ...P.hardlightGold, rot: [0, -a, 0] });
    petalParts[`focusPetal${i}`] = makePart(pMb, [ca * 0.58, y0 + 3.68, sa * 0.58]);
  }

  return makeNativeModel(
    'obelisk',
    {
      body: makePart(body),
      crystal: makePart(crystal, [0, y0 + 4.45, 0]),
      ...petalParts,
    },
    { w: 2, h: 2, faction: 'aurelia' }
  );
}

function buildArtillery(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 2, 2, P);

  // Sleek white/gold hexagonal orbital plinth with navy recoil cradle well
  body.addPrism(0, y0 + 0.38, 0, 6, 1.32, 1.62, 0.76, P.pearlBright);
  body.addPrism(0, y0 + 0.82, 0, 6, 1.36, 1.32, 0.16, P.factionGold);
  body.addCylinder(0, y0 + 0.94, 0, 1.02, 1.08, 0.16, 12, P.navy);
  addHoloRingAssembly(body, 1.18, 6, 0.08, 0.08, P.solarisGlow, y0 + 0.96);
  // Front & rear executive approach steps
  addAureliaSteps(body, 0, y0, 1.54, 0.88, 0.44, 0.42, 2, 'z', 1, P);
  addAureliaSteps(body, 0, y0, -1.54, 0.88, 0.44, 0.42, 2, 'z', -1, P);
  // Twin sculpted white/gold stabilizer pylons flanking the plinth
  for (const sx of [-1.42, 1.42]) {
    body.addBeveledBox(sx, y0 + 0.68, 0, 0.38, 1.32, 0.62, 0.05, P.pearl);
    body.addBeveledBox(sx, y0 + 1.38, 0, 0.42, 0.18, 0.68, 0.03, P.factionGold);
    body.addBox(sx * 1.12, y0 + 0.74, 0, 0.08, 0.96, 0.24, P.solarisGlow);
    body.addPrism(sx, y0 + 1.64, 0, 4, 0.06, 0.18, 0.34, P.hardlightGold);
  }

  // Rotating pearl-white & gold electromagnetic mass-driver turret carriage (`turret`)
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0.18, 0, 0.94, 1.0, 0.36, 10, P.navy);
  turret.addCylinder(0, 0.38, 0, 0.98, 0.98, 0.1, 10, P.factionGold);
  // Twin sculpted pearl-white & gold trunnion uprights
  for (const sx of [-0.58, 0.58]) {
    turret.addBeveledBox(sx, 0.82, -0.06, 0.26, 0.98, 1.06, 0.05, P.pearlBright);
    turret.addBox(sx * 1.14, 0.84, -0.06, 0.1, 0.56, 0.78, P.factionPanel);
    turret.addCylinder(sx * 1.18, 1.04, 0.08, 0.22, 0.22, 0.16, 8, { ...P.factionGold, axis: 'x' });
    turret.addCylinder(sx * 1.24, 1.04, 0.08, 0.1, 0.1, 0.08, 8, { ...P.solarisGlow, axis: 'x' });
  }
  // Rear executive electromagnetic capacitor bustle
  turret.addBeveledBox(0, 0.68, -0.78, 1.08, 0.64, 0.64, 0.07, P.pearlBright);
  turret.addBox(0, 1.02, -0.76, 0.86, 0.12, 0.48, P.factionGold);
  turret.addBox(0, 0.7, -1.12, 0.62, 0.24, 0.08, P.solarisGlow);

  // Long elevated electromagnetic mass-driver cannon (`barrel`, parent = turret)
  const barrelRaw = new MeshBuilder();
  // Armored electromagnetic breech housing
  barrelRaw.addBeveledBox(0, 0.04, -0.28, 0.66, 0.58, 1.02, 0.07, P.navy);
  barrelRaw.addBeveledBox(0, 0.12, -0.44, 0.56, 0.46, 0.66, 0.05, P.pearlBright);
  barrelRaw.addBox(0, 0.36, -0.32, 0.42, 0.1, 0.72, P.factionGold);
  // Long twin parallel pearl-white ceramic rail spars with glowing cyan acceleration channel
  for (const sx of [-0.24, 0.24]) {
    barrelRaw.addBeveledBox(sx, 0.04, 1.32, 0.18, 0.34, 2.58, 0.04, P.pearlBright);
    barrelRaw.addBox(sx * 1.36, 0.04, 1.24, 0.06, 0.16, 2.32, P.navy);
  }
  barrelRaw.addBox(0, 0.04, 1.36, 0.18, 0.14, 2.56, P.solarisGlow);
  barrelRaw.addBox(0, 0.22, 1.26, 0.12, 0.08, 2.28, P.solarisSoft);
  // 3 sculpted golden harmonic accelerator collars along the barrel + flared precision muzzle
  for (const bz of [0.68, 1.48, 2.28]) {
    barrelRaw.addCylinder(0, 0.04, bz, 0.36 - bz * 0.025, 0.36 - bz * 0.025, 0.16, 10, {
      ...P.factionGold,
      axis: 'z',
    });
  }
  barrelRaw.addCylinder(0, 0.04, 2.66, 0.18, 0.2, 0.1, 8, { ...P.solarisGlow, axis: 'z' });

  const barrel = new MeshBuilder();
  barrel.merge(barrelRaw, 0, 0, 0, -0.43, 0, 0);

  return makeNativeModel(
    'artillery',
    {
      body: makePart(body),
      turret: makePart(turret, [0, y0 + 0.96, 0]),
      barrel: makePart(barrel, [0, 1.04, 0.12], 'turret'),
    },
    { w: 2, h: 2, faction: 'aurelia' }
  );
}

function buildAegisDome(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 3, 3, P);

  // Grand stepped pearl-white & gold plaza plinth with recessed cyan Aegis emitter well (08_walls_and_defenses.png #11)
  body.addPrism(0, y0 + 0.36, 0, 8, 2.25, 2.55, 0.72, P.pearlBright);
  body.addPrism(0, y0 + 0.76, 0, 8, 2.18, 2.22, 0.14, P.factionGold);
  body.addCylinder(0, y0 + 0.82, 0, 1.56, 1.62, 0.18, 12, P.navy);
  body.addCylinder(0, y0 + 0.88, 0, 1.32, 1.36, 0.12, 12, P.solarisGlow);
  // 4 cardinal executive stair approaches
  addAureliaSteps(body, 0, y0, 2.38, 1.15, 0.82, 0.7, 3, 'z', 1, P);
  addAureliaSteps(body, 0, y0, -2.38, 1.15, 0.82, 0.7, 3, 'z', -1, P);
  addAureliaSteps(body, 2.38, y0, 0, 1.15, 0.82, 0.7, 3, 'x', 1, P);
  addAureliaSteps(body, -2.38, y0, 0, 1.15, 0.82, 0.7, 3, 'x', -1, P);

  // shieldCore: hovering triple-axis golden executive armillary sphere cradling a radiant cyan Aegis core!
  const shieldCore = new MeshBuilder();
  addAureliaArmillaryRing(shieldCore, 1.32, 14, 0.15, 0.45, 0.25, P);
  addAureliaArmillaryRing(shieldCore, 1.18, 14, 0.14, -0.62, 0.42, P);
  addHoloRingAssembly(shieldCore, 1.42, 14, 0.12, 0.14, P.factionGold, 0);
  addAureliaCoreOrb(shieldCore, 0, 0, 0, 0.62, P, P.solarisGlow);

  // projectorPylon0..3: 4 sculpted white-and-gold corner barrier projector pylons bobbing with shield charge
  const pylonParts: Record<string, ModelPart<CpuMesh>> = {};
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const px = Math.cos(a) * 2.15;
    const pz = Math.sin(a) * 2.15;
    const pMb = new MeshBuilder();
    pMb.addPrism(0, 0.72, 0, 6, 0.24, 0.42, 1.44, P.pearlBright);
    pMb.addPrism(0, 0.92, 0, 6, 0.3, 0.34, 0.32, P.factionGold);
    pMb.addPrism(0, 1.62, 0, 6, 0.08, 0.22, 0.42, P.solarisGlow);
    pylonParts[`projectorPylon${i}`] = makePart(pMb, [px, y0 + 0.56, pz]);
  }

  return makeNativeModel(
    'aegis_dome',
    {
      body: makePart(body),
      shieldCore: makePart(shieldCore, [0, y0 + 2.38, 0]),
      ...pylonParts,
    },
    { w: 3, h: 3, faction: 'aurelia' }
  );
}

function buildSleeper(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  // Ultra-low flush ceramic compliance tile bezel (08_walls_and_defenses.png #12)
  body.addBeveledBox(0, 0.06, 0, 1.82, 0.12, 1.82, 0.04, P.plazaTile);
  body.addBox(0, 0.1, 0, 1.38, 0.08, 1.38, P.navy);
  body.addBox(0, 0.08, 0, 1.08, 0.06, 1.08, P.recess);

  // camouflageLid: flush circular gold-inlaid blast hatch hinged at rear `-z` edge (`rx = -1.18` flips open)
  const camouflageLid = new MeshBuilder();
  camouflageLid.addCylinder(0, 0.04, 0.56, 0.62, 0.64, 0.08, 10, P.pearl);
  addHoloRingAssembly(camouflageLid, 0.56, 10, 0.08, 0.09, P.factionGold, 0.06);
  camouflageLid.addCylinder(0, 0.09, 0.56, 0.32, 0.32, 0.05, 8, P.navySlate);

  // popTurret: compact gold-trimmed octagonal pearl-white rail-ambush turret emerging on trigger
  const popTurret = new MeshBuilder();
  popTurret.addPrism(0, 0.48, 0, 8, 0.38, 0.44, 0.96, P.pearlBright);
  popTurret.addPrism(0, 0.98, 0, 8, 0.44, 0.42, 0.14, P.factionGold);
  popTurret.addBox(0, 0.56, 0.38, 0.18, 0.62, 0.08, P.solarisGlow);
  popTurret.addBox(0, 0.56, -0.38, 0.18, 0.62, 0.08, P.factionPanel);

  // barrelL / barrelR: twin rapid-fire cyan-lit ambush rail barrels (parent: popTurret)
  const buildMiniBarrel = () => {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0.36, 0.1, 0.12, 0.72, P.navy);
    mb.addBox(0, 0.04, 0.38, 0.05, 0.05, 0.64, P.solarisGlow);
    return mb;
  };
  const barrelL = buildMiniBarrel();
  const barrelR = buildMiniBarrel();

  return makeNativeModel(
    'sleeper',
    {
      body: makePart(body),
      camouflageLid: makePart(camouflageLid, [0, 0.12, -0.56]),
      popTurret: makePart(popTurret, [0, 0.14, 0]),
      barrelL: makePart(barrelL, [-0.18, 0.76, 0.28], 'popTurret'),
      barrelR: makePart(barrelR, [0.18, 0.76, 0.28], 'popTurret'),
    },
    { w: 1, h: 1, faction: 'aurelia' }
  );
}

function buildSuperweapon(ctx: BuildingBuilderContext, P: AureliaPalette): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeNativeModel } = ctx;
  const body = new MeshBuilder();
  const y0 = addAureliaPad(body, 5, 4, P);

  // Monumental elevated octagonal pearl-white & gold Directorate Orbital Lance fortress plinth (07_orbital_tech_wonder.png #4)
  body.addPrism(0, y0 + 0.52, 0, 8, 3.15, 3.65, 1.04, P.pearl);
  body.addPrism(0, y0 + 1.12, 0, 8, 2.88, 3.08, 0.22, P.factionGold);
  body.addCylinder(0, y0 + 1.24, 0, 2.38, 2.52, 0.24, 12, P.navy);
  // 4 grand cardinal stair approaches
  addAureliaSteps(body, 0, y0, 3.35, 1.85, 1.15, 1.02, 4, 'z', 1, P);
  addAureliaSteps(body, 0, y0, -3.35, 1.85, 1.15, 1.02, 4, 'z', -1, P);
  addAureliaSteps(body, 3.65, y0, 0, 1.85, 1.45, 1.02, 4, 'x', 1, P);
  addAureliaSteps(body, -3.65, y0, 0, 1.85, 1.45, 1.02, 4, 'x', -1, P);

  // turret: massive rotating octagonal gold-collared gun-carriage turntable
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.34, 0, 8, 1.98, 2.18, 0.68, P.pearlBright);
  turret.addCylinder(0, 0.72, 0, 2.04, 2.04, 0.18, 12, P.factionGold);
  // Heavy twin vertical trunnion cheek supports
  for (const sx of [-1.05, 1.05]) {
    turret.addBeveledBox(sx, 1.45, -0.15, 0.54, 1.65, 1.75, 0.08, P.pearlBright);
    turret.addBox(sx, 1.52, -0.15, 0.58, 0.42, 1.52, P.factionPanel);
    turret.addCylinder(sx * 1.18, 1.85, 0.05, 0.42, 0.42, 0.24, 8, { ...P.factionGold, axis: 'x' });
  }

  // elevationCradle: heavy trunnion breech & rail cradle pitching skyward on charge (parent: turret)
  const elevationCradle = new MeshBuilder();
  elevationCradle.addBeveledBox(0, 0, -0.45, 1.56, 1.24, 2.15, 0.1, P.navy);
  elevationCradle.addBeveledBox(0, 0.12, -1.15, 1.42, 1.05, 1.15, 0.08, P.pearlBright);
  elevationCradle.addBox(0, 0.68, -0.65, 1.24, 0.18, 1.65, P.factionGold);
  // Side golden accelerator housing cuffs
  for (const sx of [-0.84, 0.84]) {
    elevationCradle.addBeveledBox(sx, 0, 0.35, 0.28, 0.92, 1.85, 0.05, P.factionGold);
  }

  // recoilSled: colossal pearl-white & gold Orbital Lance barrel with glowing cyan accelerator rails (parent: elevationCradle)
  const recoilSled = new MeshBuilder();
  recoilSled.addBeveledBox(0, 0, 2.05, 1.12, 1.02, 3.65, 0.1, P.pearlBright);
  // Glowing cyan rail accelerator side & top trenches
  recoilSled.addBox(0, 0.52, 2.15, 0.42, 0.12, 3.35, P.solarisGlow);
  for (const sx of [-0.58, 0.58]) {
    recoilSled.addBox(sx, 0, 2.15, 0.1, 0.34, 3.35, P.solarisGlow);
  }
  // Golden harmonic focusing collars & flared muzzle crown
  for (const bz of [1.25, 2.45, 3.72]) {
    recoilSled.addCylinder(0, 0, bz, 0.68, 0.68, 0.24, 10, { ...P.factionGold, axis: 'z' });
  }
  recoilSled.addCylinder(0, 0, 3.88, 0.42, 0.46, 0.12, 10, { ...P.solarisGlow, axis: 'z' });

  // heatVents: rear articulated armored cooling fins venting post-fire (parent: turret)
  const heatVents = new MeshBuilder();
  for (const sx of [-0.52, 0.52]) {
    heatVents.addBeveledBox(sx, 0.24, 0, 0.44, 0.56, 0.92, 0.04, P.silverPearl);
    heatVents.addBox(sx, 0.42, 0, 0.32, 0.14, 0.76, P.solarisGlow);
  }

  // capBank0..3: 4 towering corner glowing cyan capacitor pylons energizing sequentially at 25/50/75/100% charge
  const capCoords: Array<[number, number]> = [
    [-3.72, 2.72],
    [3.72, 2.72],
    [-3.72, -2.72],
    [3.72, -2.72],
  ];
  const capParts: Record<string, ModelPart<CpuMesh>> = {};
  for (let i = 0; i < capCoords.length; i++) {
    const [cx, cz] = capCoords[i];
    const cMb = new MeshBuilder();
    cMb.addPrism(0, 0.45, 0, 8, 0.72, 0.88, 0.9, P.pearl);
    cMb.addBeveledBox(0, 1.38, 0, 0.92, 1.15, 0.92, 0.06, P.solarisGlow);
    cMb.addBeveledBox(0, 2.02, 0, 1.02, 0.22, 1.02, 0.04, P.factionGold);
    for (let f = 0; f < 4; f++) {
      const fa = (f / 4) * Math.PI * 2 + Math.PI * 0.25;
      addAureliaButtress(cMb, Math.cos(fa) * 0.48, 0.08, Math.sin(fa) * 0.48, fa, 1.85, 0.34, 0.2, P, false);
    }
    capParts[`capBank${i}`] = makePart(cMb, [cx, y0, cz]);
  }

  return makeNativeModel(
    'superweapon',
    {
      body: makePart(body),
      turret: makePart(turret, [0, y0 + 1.32, 0]),
      elevationCradle: makePart(elevationCradle, [0, 1.85, 0.05], 'turret'),
      recoilSled: makePart(recoilSled, [0, 0, 0], 'elevationCradle'),
      heatVents: makePart(heatVents, [0, 1.05, -1.68], 'turret'),
      ...capParts,
    },
    { w: 5, h: 4, faction: 'aurelia' }
  );
}

export function buildAureliaDefenseBuildings(
  ctx: BuildingBuilderContext,
  P: AureliaPalette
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
