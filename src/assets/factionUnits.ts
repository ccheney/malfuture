/**
 * Procedural 3D Faction-Unique Unit Library for MALFUTURE (Moebius / Ligne-Claire Cyberpunk RTS).
 * Builds 39 bespoke, non-humanoid future-warfare & bio-cybernetic 3D unit models:
 *   13 unit types x 3 distinct factions (ironbloom, glassbone, chitin).
 *
 * Coordinate convention (matches models.js + mesh-preview.html):
 *   - Forward = +Z, Up = +Y, Right = +X
 *   - Grounded units rest at Y = 0; hover units float at Y ~ 0.14..0.22; gunships center at Y ~ 0.44
 *   - Every non-body part is authored in pivot-local space around (0, 0, 0) and positioned via `pivot`
 *   - `barrel` parts are parented to `'turret'` with pivot relative to `turret`'s pivot
 *
 * Exported entry point:
 *   buildFactionUnits({ MeshBuilder, M, makePart, makeModel })
 *   -> { ironbloom: { ...13 }, glassbone: { ...13 }, chitin: { ...13 } }
 */

import type { MeshBuilder as MeshBuilderType } from '../engine/meshBuilder.js';
import { hexToRgb } from './palette.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap, Vec3Tuple } from './models.js';

export function buildFactionUnits({
  MeshBuilder,
  M,
  makePart,
  makeModel,
}: ModelFactoryHelpers): Record<string, ModelMap<CpuMesh>> {
  // Faction-flavored supplementary non-masked materials (keeping M.faction1/M.faction2 prominent for team readability)
  const MAT = {
    ...M,
    obsidian: { color: hexToRgb('#1c2432'), specHatch: 0.86, emissive: 0.0, factionMask: 0.0 },
    chrome: { color: hexToRgb('#cfdbe6'), specHatch: 0.92, emissive: 0.0, factionMask: 0.0 },
    chitinDark: { color: hexToRgb('#241634'), specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    chitinShell: { color: hexToRgb('#3d2556'), specHatch: 0.56, emissive: 0.0, factionMask: 0.0 },
    chitinBone: { color: hexToRgb('#7f7194'), specHatch: 0.35, emissive: 0.0, factionMask: 0.0 },
    violetGlow: { color: hexToRgb('#d966ff'), specHatch: 0.72, emissive: 1.38, factionMask: 0.0 },
    violetSoft: { color: hexToRgb('#8a30c9'), specHatch: 0.65, emissive: 0.92, factionMask: 0.0 },
    acidGlow: { color: hexToRgb('#a6ff3d'), specHatch: 0.75, emissive: 1.35, factionMask: 0.0 },
    acidMid: { color: hexToRgb('#59d43b'), specHatch: 0.68, emissive: 0.85, factionMask: 0.0 },
    furnaceHot: { color: hexToRgb('#ff8833'), specHatch: 0.55, emissive: 1.38, factionMask: 0.0 },
  };

  /* ==========================================================================
   * SHARED LOW-TRI PROCEDURAL PRIMITIVE HELPERS
   * ========================================================================*/

  /**
   * Compact ~76-tri armored caterpillar track pod resting at cy - h*0.5.
   * Gives unmistakable Cyberdyne/industrial silhouettes within tight tri budgets.
   */
  function addTrackPod(
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    len: number,
    h: number,
    w: number,
    fenderMat: MaterialDef | null = MAT.faction1,
    trimMat: MaterialDef = MAT.steel
  ): void {
    const r = h * 0.44;
    const inner = Math.max(0.18, len - r * 1.9);
    // Main track belt hull
    mb.addBox(cx, cy, cz, w * 0.92, h * 0.82, inner + r * 0.9, MAT.recess);
    // Front & rear sprockets (6-sided cylinders = crisp chamfered comic silhouette)
    mb.addCylinder(cx, cy + h * 0.02, cz + inner * 0.5, r, r, w * 0.96, 6, { ...trimMat, axis: 'x' });
    mb.addCylinder(cx, cy + h * 0.02, cz - inner * 0.5, r, r, w * 0.96, 6, { ...trimMat, axis: 'x' });
    // Road wheel center bar & armored side plate
    mb.addBox(cx, cy - h * 0.14, cz, w * 1.02, h * 0.28, inner * 0.78, MAT.gunmetal);
    // Top armored fender skirt
    if (fenderMat) {
      mb.addBox(cx, cy + h * 0.44, cz, w * 1.08, h * 0.18, len * 0.94, fenderMat);
    }
  }

  /**
   * Crisp ~36-tri armored off-road wheel (6-sided chamfered comic tire + 4-sided nut hub).
   */
  function addWheel(
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    r: number,
    w: number,
    rimMat: MaterialDef = MAT.steel
  ): void {
    mb.addCylinder(cx, cy, cz, r, r, w, 6, { ...MAT.recess, axis: 'x' });
    mb.addCylinder(cx, cy, cz, r * 0.54, r * 0.54, w * 1.08, 4, { ...rimMat, axis: 'x' });
  }

  /**
   * Boston-Dynamics / Ghost-Robotics angular dog leg in leg-local space (hip at (x, 0, z), foot at y = -hipY).
   */
  function addQuadLeg(
    mb: MeshBuilderType,
    x: number,
    z: number,
    hipY: number,
    side: number,
    upperMat: MaterialDef,
    lowerMat: MaterialDef,
    pawMat: MaterialDef
  ): void {
    const kneeY = -hipY * 0.48;
    const kneeZ = z - 0.07;
    const footZ = z + 0.03;
    // Hip servo joint
    mb.addCylinder(x, 0, z, 0.055, 0.055, 0.08, 6, { ...MAT.steel, axis: 'x' });
    // Upper femur angled slightly back
    mb.addPipe(
      [
        [x, 0, z],
        [x + side * 0.04, kneeY, kneeZ],
      ],
      0.046,
      5,
      upperMat
    );
    // Knee actuator knuckle
    mb.addBox(x + side * 0.04, kneeY, kneeZ, 0.07, 0.07, 0.08, MAT.faction2);
    // Lower tibia angled forward to paw
    mb.addPipe(
      [
        [x + side * 0.04, kneeY, kneeZ],
        [x + side * 0.02, -hipY + 0.04, footZ],
      ],
      0.036,
      5,
      lowerMat
    );
    // Rubberized contact paw
    mb.addBox(x + side * 0.02, -hipY + 0.025, footZ + 0.02, 0.08, 0.05, 0.11, pawMat);
  }

  /**
   * Splayed cyber-spider / arachnid / hex-crawler leg (hip at (x, 0, z), foot at y = -hipY).
   */
  function addSpiderLeg(
    mb: MeshBuilderType,
    x: number,
    z: number,
    hipY: number,
    outX: number,
    outZ: number,
    kneeUp: number,
    upperMat: MaterialDef,
    lowerMat: MaterialDef,
    tipMat: MaterialDef | null,
    thick = 0.04
  ): void {
    const kx = x + outX * 0.58;
    const ky = kneeUp;
    const kz = z + outZ * 0.52;
    const fx = x + outX;
    const fy = -hipY + 0.02;
    const fz = z + outZ;
    mb.addPipe(
      [
        [x, 0, z],
        [kx, ky, kz],
      ],
      thick * 1.15,
      5,
      upperMat
    );
    mb.addPipe(
      [
        [kx, ky, kz],
        [fx, fy, fz],
      ],
      thick * 0.85,
      5,
      lowerMat
    );
    if (tipMat) {
      mb.addBox(fx, -hipY + 0.025, fz, thick * 1.9, 0.05, thick * 1.9, tipMat);
    }
  }

  /**
   * Sleek faceted stealth hover repulsor pad with underside glow strip.
   */
  function addHoverPad(
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    hullMat: MaterialDef = MAT.obsidian,
    glowMat: MaterialDef = MAT.cyanGlow
  ): void {
    mb.addBox(cx, cy + h * 0.12, cz, w, h * 0.76, d, hullMat);
    mb.addBox(cx, cy - h * 0.36, cz, w * 0.78, h * 0.28, d * 0.82, glowMat);
  }

  /**
   * Compact 5-sided pointed crystal shard (~20 tris) for bio-sacs, cores, and spines.
   */
  function addCrystalSpire(
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    r: number,
    h: number,
    shaftMat: MaterialDef,
    tipMat: MaterialDef,
    rot: Vec3Tuple = [0, 0, 0]
  ): void {
    const sub = new MeshBuilder();
    const bodyH = h * 0.62;
    const tipH = h * 0.38;
    sub.addPrism(0, bodyH * 0.5, 0, 5, r * 0.82, r * 1.05, bodyH, { ...shaftMat, capTop: false });
    sub.addPrism(0, bodyH + tipH * 0.5, 0, 5, 0, r * 0.82, tipH, { ...tipMat, capBottom: false });
    mb.merge(sub, cx, cy, cz, rot[0], rot[1], rot[2]);
  }

  /**
   * Segmented armored chitin carapace spine ridge.
   */
  function addBioSpine(
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    czStart: number,
    czEnd: number,
    count: number,
    w: number,
    h: number,
    shellMat: MaterialDef,
    ridgeMat: MaterialDef | null
  ): void {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const z = czStart + (czEnd - czStart) * t;
      const arch = Math.sin(t * Math.PI) * 0.08;
      const segW = w * (0.76 + 0.28 * Math.sin(t * Math.PI));
      mb.addPrism(cx, cy + arch, z, 6, segW * 0.42, segW * 0.55, h, {
        ...shellMat,
        aspectX: 1.0,
        aspectZ: 0.48,
        rot: [0.16, 0, 0],
      });
      if (ridgeMat) {
        mb.addBox(cx, cy + arch + h * 0.54, z, segW * 0.24, h * 0.28, 0.08, ridgeMat);
      }
    }
  }

  /**
   * Hexagonal glowing launch/brood cell cluster.
   */
  function addHexCells(
    mb: MeshBuilderType,
    cx: number,
    cy: number,
    cz: number,
    cellR: number,
    cellH: number,
    spacing: number,
    frameMat: MaterialDef,
    glowMat: MaterialDef,
    rotX = 0
  ): void {
    const offsets = [
      [0, 0],
      [-spacing, 0],
      [spacing, 0],
      [-spacing * 0.5, spacing * 0.86],
      [spacing * 0.5, spacing * 0.86],
      [-spacing * 0.5, -spacing * 0.86],
      [spacing * 0.5, -spacing * 0.86],
    ];
    const sub = new MeshBuilder();
    for (const [ox, oz] of offsets) {
      sub.addPrism(ox, 0, oz, 6, cellR, cellR * 1.06, cellH, frameMat);
      sub.addPrism(ox, cellH * 0.48, oz, 6, cellR * 0.68, cellR * 0.68, 0.05, glowMat);
    }
    mb.merge(sub, cx, cy, cz, rotX, 0, 0);
  }

  /**
   * Glowing halo ring built from N crisp angled segments around Y axis.
   */
  function addHoloRing(
    mb: MeshBuilderType,
    r: number,
    segs: number,
    segLen: number,
    h: number,
    thick: number,
    mat: MaterialDef,
    tiltX = 0,
    tiltZ = 0
  ): void {
    const sub = new MeshBuilder();
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      sub.addBox(Math.cos(a) * r, 0, Math.sin(a) * r, segLen, h, thick, {
        ...mat,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
    mb.merge(sub, 0, 0, 0, tiltX, 0, tiltZ);
  }

  /* ==========================================================================
   * FACTION 1: IRONBLOOM SYNDICATE (Cyberdyne / Ghost Robotics / Brutalist Industrial)
   * ========================================================================*/

  function buildIronbloomDroid() {
    // Quadruped Cyber-Hound Q-UGV ("K-9 Striker")
    const hipY = 0.4;
    const body = new MeshBuilder();
    // Sleek low-slung armored dog torso & gunmetal spine
    body.addBeveledBox(0, 0.44, -0.02, 0.34, 0.2, 0.78, 0.04, MAT.gunmetal);
    body.addBox(0, 0.55, -0.04, 0.24, 0.07, 0.66, MAT.faction1);
    body.addBox(-0.18, 0.44, 0.02, 0.05, 0.12, 0.52, MAT.faction2);
    body.addBox(0.18, 0.44, 0.02, 0.05, 0.12, 0.52, MAT.faction2);
    // Angular armored hound head & glowing amber visor strip
    body.addBeveledBox(0, 0.48, 0.46, 0.24, 0.16, 0.26, 0.03, { ...MAT.steel, rot: [0.14, 0, 0] });
    body.addBox(0, 0.5, 0.59, 0.2, 0.06, 0.05, MAT.amberGlow);
    body.addBox(0, 0.42, 0.55, 0.14, 0.05, 0.1, MAT.recess);
    // Rear power pack & comms whip antenna
    body.addBox(0, 0.48, -0.44, 0.22, 0.14, 0.14, MAT.steel);
    body.addBox(0, 0.5, -0.52, 0.14, 0.06, 0.04, MAT.redNeon);
    body.addCylinder(-0.1, 0.68, -0.4, 0.014, 0.02, 0.3, 5, MAT.steel);

    // Diagonal alternating quadruped gait: legL = FL + RR, legR = FR + RL
    const legL = new MeshBuilder();
    addQuadLeg(legL, -0.25, 0.27, hipY, -1, MAT.faction1, MAT.steel, MAT.recess);
    addQuadLeg(legL, 0.25, -0.27, hipY, 1, MAT.faction1, MAT.steel, MAT.recess);

    const legR = new MeshBuilder();
    addQuadLeg(legR, 0.25, 0.27, hipY, 1, MAT.faction1, MAT.steel, MAT.recess);
    addQuadLeg(legR, -0.25, -0.27, hipY, -1, MAT.faction1, MAT.steel, MAT.recess);

    // Dorsal gimbaled autocannon turret + recoil barrel
    const turretPivot: Vec3Tuple = [0, 0.58, 0.04];
    const turret = new MeshBuilder();
    turret.addCylinder(0, 0.04, 0, 0.12, 0.14, 0.08, 6, MAT.steel);
    turret.addBox(0, 0.12, -0.02, 0.18, 0.12, 0.26, MAT.gunmetal);
    turret.addBox(-0.12, 0.12, -0.02, 0.08, 0.1, 0.16, MAT.faction1);
    turret.addBox(0.11, 0.14, 0.04, 0.06, 0.06, 0.1, MAT.redNeon);

    const barrelPivot: Vec3Tuple = [0, 0.12, 0.12];
    const barrel = new MeshBuilder();
    barrel.addCylinder(0, 0, 0.2, 0.028, 0.034, 0.4, 6, { ...MAT.steel, axis: 'z' });
    barrel.addBox(0, 0, 0.42, 0.06, 0.06, 0.08, MAT.gunmetal);

    return makeModel(
      'droid',
      {
        body: makePart(body),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.35, faction: 'ironbloom' }
    );
  }

  function buildIronbloomRocket() {
    // Cyberdyne T-1 Tracked Mini-UGV ("Tread-Mule")
    const body = new MeshBuilder();
    addTrackPod(body, -0.34, 0.18, 0, 0.96, 0.36, 0.22, MAT.faction1, MAT.steel);
    addTrackPod(body, 0.34, 0.18, 0, 0.96, 0.36, 0.22, MAT.faction1, MAT.steel);
    // Brutalist wide autonomous hull
    body.addBeveledBox(0, 0.28, 0, 0.52, 0.24, 0.86, 0.04, MAT.gunmetal);
    body.addBox(0, 0.22, 0.46, 0.62, 0.14, 0.12, { ...MAT.steel, rot: [0.35, 0, 0] });
    // Harsh Terminator red/amber optic sensor bar
    body.addBox(0, 0.36, 0.43, 0.36, 0.09, 0.06, MAT.recess);
    body.addBox(0, 0.36, 0.46, 0.28, 0.05, 0.04, MAT.redNeon);
    // Rear exhaust stacks
    body.addCylinder(-0.18, 0.44, -0.38, 0.04, 0.045, 0.26, 6, MAT.rust);
    body.addCylinder(0.18, 0.44, -0.38, 0.04, 0.045, 0.26, 6, MAT.rust);

    const turretPivot: Vec3Tuple = [0, 0.42, -0.02];
    const turret = new MeshBuilder();
    turret.addCylinder(0, 0.08, 0, 0.16, 0.2, 0.16, 6, MAT.steel);
    turret.addBox(0, 0.2, -0.02, 0.46, 0.1, 0.22, MAT.gunmetal);
    // Elevated quad-tube smart-missile cassette tilted slightly up
    turret.addBeveledBox(0, 0.34, -0.02, 0.5, 0.32, 0.46, 0.03, { ...MAT.gunmetal, rot: [-0.14, 0, 0] });
    turret.addBox(-0.26, 0.34, -0.02, 0.05, 0.22, 0.38, { ...MAT.faction1, rot: [-0.14, 0, 0] });
    turret.addBox(0.26, 0.34, -0.02, 0.05, 0.22, 0.38, { ...MAT.faction1, rot: [-0.14, 0, 0] });
    turret.addBox(0, 0.52, 0.02, 0.16, 0.07, 0.12, MAT.amberGlow);

    const barrelPivot: Vec3Tuple = [0, 0.36, 0.22];
    const barrel = new MeshBuilder();
    for (const ox of [-0.11, 0.11]) {
      for (const oy of [-0.07, 0.07]) {
        barrel.addCylinder(ox, oy, 0.02, 0.044, 0.044, 0.08, 6, { ...MAT.recess, axis: 'z' });
        barrel.addCone(ox, oy, 0.11, 0.04, 0.12, 6, { ...MAT.faction2, axis: 'z' });
      }
    }

    return makeModel(
      'rocket',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.38, faction: 'ironbloom' }
    );
  }

  function buildIronbloomEngineer() {
    // 4-Legged Industrial Spider-Welder Rig
    const hipY = 0.38;
    const body = new MeshBuilder();
    // Squat octagonal industrial spider housing
    body.addPrism(0, 0.46, 0, 8, 0.28, 0.34, 0.26, MAT.chalk);
    body.addPrism(0, 0.34, 0, 8, 0.32, 0.26, 0.1, MAT.gunmetal);
    body.addBox(0, 0.44, 0.31, 0.26, 0.1, 0.06, MAT.recess);
    body.addBox(0, 0.44, 0.34, 0.2, 0.055, 0.04, MAT.cyanGlow);
    // Hazard side bumpers
    body.addBox(-0.32, 0.46, 0, 0.06, 0.12, 0.32, MAT.faction2);
    body.addBox(0.32, 0.46, 0, 0.06, 0.12, 0.32, MAT.faction2);
    // Rear pressurized gas tanks
    body.addCylinder(-0.11, 0.5, -0.36, 0.075, 0.075, 0.28, 6, MAT.faction1);
    body.addCylinder(0.11, 0.5, -0.36, 0.075, 0.075, 0.28, 6, MAT.faction2);
    // Twin forward articulated servo arms + glowing plasma arc-torch
    body.addPipe(
      [
        [-0.22, 0.42, 0.22],
        [-0.3, 0.4, 0.46],
        [-0.18, 0.36, 0.58],
      ],
      0.036,
      5,
      MAT.steel
    );
    body.addBox(-0.18, 0.36, 0.64, 0.09, 0.06, 0.1, MAT.faction2);
    body.addPipe(
      [
        [0.22, 0.42, 0.22],
        [0.3, 0.42, 0.46],
        [0.18, 0.38, 0.56],
      ],
      0.036,
      5,
      MAT.steel
    );
    body.addCylinder(0.16, 0.38, 0.64, 0.03, 0.04, 0.14, 6, { ...MAT.amberGlow, axis: 'z' });

    const beaconPivot: Vec3Tuple = [0, 0.6, -0.02];
    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.05, 0, 0.09, 0.11, 0.1, 6, MAT.steel);
    beacon.addCylinder(0, 0.15, 0, 0.085, 0.085, 0.12, 6, MAT.amberGlow);
    beacon.addBox(0, 0.22, 0, 0.14, 0.03, 0.14, MAT.faction2);

    const legL = new MeshBuilder();
    addSpiderLeg(legL, -0.22, 0.18, hipY, -0.24, 0.18, 0.1, MAT.faction1, MAT.steel, MAT.recess, 0.042);
    addSpiderLeg(legL, 0.22, -0.18, hipY, 0.24, -0.18, 0.1, MAT.faction1, MAT.steel, MAT.recess, 0.042);

    const legR = new MeshBuilder();
    addSpiderLeg(legR, 0.22, 0.18, hipY, 0.24, 0.18, 0.1, MAT.faction1, MAT.steel, MAT.recess, 0.042);
    addSpiderLeg(legR, -0.22, -0.18, hipY, -0.24, -0.18, 0.1, MAT.faction1, MAT.steel, MAT.recess, 0.042);

    return makeModel(
      'engineer',
      {
        body: makePart(body),
        beacon: makePart(beacon, beaconPivot),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
      },
      { radius: 0.38, faction: 'ironbloom' }
    );
  }

  function buildIronbloomPurge() {
    // Cyberdyne HK-Incinerator Heavy Tracked UGV
    const body = new MeshBuilder();
    addTrackPod(body, -0.38, 0.2, 0, 1.08, 0.4, 0.24, MAT.faction1, MAT.steel);
    addTrackPod(body, 0.38, 0.2, 0, 1.08, 0.4, 0.24, MAT.faction1, MAT.steel);
    // Heavy brutalist sloped armored deck + front dozer blade
    body.addBeveledBox(0, 0.3, 0.02, 0.56, 0.28, 0.94, 0.04, MAT.gunmetal);
    body.addBox(0, 0.22, 0.54, 0.78, 0.18, 0.1, { ...MAT.faction2, rot: [0.32, 0, 0] });
    // Dual pressurized glowing fuel drums strapped on rear
    for (const sx of [-0.18, 0.18]) {
      body.addCylinder(sx, 0.48, -0.4, 0.11, 0.11, 0.36, 7, { ...MAT.furnaceHot, axis: 'z' });
      body.addCylinder(sx, 0.48, -0.26, 0.12, 0.12, 0.06, 7, { ...MAT.steel, axis: 'z' });
      body.addCylinder(sx, 0.48, -0.54, 0.12, 0.12, 0.06, 7, { ...MAT.steel, axis: 'z' });
    }

    const turretPivot: Vec3Tuple = [0, 0.46, 0.06];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.14, 0, 6, 0.24, 0.3, 0.26, MAT.gunmetal);
    turret.addBox(0, 0.2, 0.24, 0.22, 0.07, 0.05, MAT.redNeon);
    turret.addBox(0, 0.28, -0.06, 0.26, 0.08, 0.24, MAT.faction1);

    const barrelPivot: Vec3Tuple = [0, 0.13, 0.24];
    const barrel = new MeshBuilder();
    for (const bx of [-0.12, 0.12]) {
      barrel.addCylinder(bx, 0, 0.22, 0.046, 0.054, 0.42, 6, { ...MAT.steel, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.42, 0.062, 0.056, 0.1, 6, { ...MAT.faction2, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.5, 0.036, 0.042, 0.08, 6, { ...MAT.amberGlow, axis: 'z' });
    }

    return makeModel(
      'purge',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.4, faction: 'ironbloom' }
    );
  }

  function buildIronbloomHarvester() {
    // Brutalist 6-Wheel Smelter-Crawler with roaring amber furnace drum & jagged front scoop
    const body = new MeshBuilder();
    for (const sx of [-0.66, 0.66]) {
      for (const wz of [-0.64, 0.0, 0.64]) {
        addWheel(body, sx, 0.26, wz, 0.26, 0.24, MAT.gunmetal);
      }
      body.addBox(sx, 0.54, 0, 0.28, 0.09, 1.66, MAT.faction1);
    }
    // Armored lower frame & forward cab
    body.addBox(0, 0.36, 0, 1.04, 0.32, 1.72, MAT.gunmetal);
    body.addBox(0, 0.78, 0.44, 0.88, 0.48, 0.66, MAT.steel);
    body.addBox(0, 0.8, 0.77, 0.68, 0.18, 0.06, MAT.recess);
    body.addBox(0, 0.8, 0.79, 0.58, 0.1, 0.05, MAT.amberGlow);
    body.addBox(0, 0.54, 0.86, 0.96, 0.14, 0.1, MAT.faction2);
    // Roaring mid-deck amber smelter furnace drum & twin smokestacks
    body.addCylinder(0, 0.8, -0.06, 0.32, 0.32, 0.88, 6, { ...MAT.furnaceHot, axis: 'x' });
    body.addCylinder(0, 0.8, -0.06, 0.35, 0.35, 0.16, 6, { ...MAT.steel, axis: 'x' });
    body.addCylinder(-0.46, 1.02, 0.12, 0.06, 0.075, 0.52, 5, MAT.rust);
    body.addCylinder(0.46, 1.02, 0.12, 0.06, 0.075, 0.52, 5, MAT.rust);
    // Open rear armored ore bunker walls
    body.addBox(0, 0.5, -0.58, 1.0, 0.1, 0.72, MAT.steel);
    body.addBox(-0.5, 0.74, -0.58, 0.09, 0.44, 0.74, { ...MAT.faction1, rot: [0, 0, 0.14] });
    body.addBox(0.5, 0.74, -0.58, 0.09, 0.44, 0.74, { ...MAT.faction1, rot: [0, 0, -0.14] });
    body.addBox(0, 0.74, -0.94, 1.04, 0.44, 0.09, { ...MAT.gunmetal, rot: [-0.18, 0, 0] });

    const scoopPivot: Vec3Tuple = [0, 0.28, 0.76];
    const scoop = new MeshBuilder();
    scoop.addBox(-0.46, 0.02, 0.2, 0.1, 0.12, 0.46, MAT.faction2);
    scoop.addBox(0.46, 0.02, 0.2, 0.1, 0.12, 0.46, MAT.faction2);
    scoop.addBox(0, 0.0, 0.4, 1.36, 0.38, 0.12, { ...MAT.gunmetal, rot: [0.42, 0, 0] });
    scoop.addBox(0, -0.17, 0.44, 1.34, 0.06, 0.26, MAT.steel);
    for (let i = -2; i <= 2; i++) {
      scoop.addCone(i * 0.26, -0.17, 0.62, 0.06, 0.2, 4, { ...MAT.faction2, axis: 'z' });
    }

    const cargoPivot: Vec3Tuple = [0, 0.54, -0.58];
    const cargo = new MeshBuilder();
    addCrystalSpire(cargo, 0, 0, 0, 0.2, 0.58, MAT.greenMid, MAT.greenGlow, [0.08, 0.2, -0.05]);
    addCrystalSpire(cargo, -0.22, 0, 0.12, 0.15, 0.44, MAT.greenMid, MAT.greenGlow, [-0.15, 0.9, 0.18]);
    addCrystalSpire(cargo, 0.22, 0, -0.1, 0.16, 0.48, MAT.greenMid, MAT.greenGlow, [0.18, 1.7, -0.16]);
    addCrystalSpire(cargo, 0.0, 0, -0.2, 0.14, 0.42, MAT.greenMid, MAT.greenGlow, [0.16, 3.1, 0.15]);

    return makeModel(
      'harvester',
      {
        body: makePart(body),
        scoop: makePart(scoop, scoopPivot),
        cargo: makePart(cargo, cargoPivot),
      },
      { radius: 0.9, faction: 'ironbloom' }
    );
  }

  function buildIronbloomMcv() {
    // Brutalist Quad-Track Mobile Construction Rig with folded crane gantry & forward cab
    const body = new MeshBuilder();
    for (const sx of [-0.72, 0.72]) {
      addTrackPod(body, sx, 0.24, 0.62, 0.82, 0.44, 0.34, MAT.faction1, MAT.steel);
      addTrackPod(body, sx, 0.24, -0.62, 0.82, 0.44, 0.34, MAT.faction1, MAT.steel);
    }
    body.addBeveledBox(0, 0.48, 0, 1.24, 0.4, 2.08, 0.06, MAT.gunmetal);
    // Forward armored command cab & glowing slit visor
    body.addBeveledBox(0, 0.9, 0.62, 1.04, 0.5, 0.68, 0.05, MAT.steel);
    body.addBox(0, 0.96, 0.96, 0.82, 0.16, 0.06, MAT.amberGlow);
    // Folded Construction Yard core module & twin crane booms
    body.addBeveledBox(0, 0.96, -0.34, 1.12, 0.62, 1.06, 0.06, MAT.faction1);
    body.addBox(0, 1.32, -0.34, 0.72, 0.18, 0.78, MAT.faction2);
    body.addCylinder(0, 1.44, -0.34, 0.22, 0.24, 0.14, 8, MAT.furnaceHot);
    for (const sx of [-0.46, 0.46]) {
      body.addBox(sx, 1.18, -0.1, 0.14, 0.18, 1.38, { ...MAT.steel, rot: [-0.14, 0, 0] });
    }
    return makeModel('mcv', { body: makePart(body) }, { radius: 1.05, faction: 'ironbloom' });
  }

  function buildIronbloomScout() {
    // Ironbloom Cybertruck War-Rig: angular stainless-steel origami wedge exoskeleton + full-width LED bars + bed RWS twin autocannon
    const body = new MeshBuilder();
    const hw = 0.49;

    // 4 chunky off-road aero-hub tires & steel axles
    for (const [wx, wz] of [
      [-0.52, 0.58],
      [0.52, 0.58],
      [-0.52, -0.56],
      [0.52, -0.56],
    ]) {
      addWheel(body, wx, 0.25, wz, 0.25, 0.21, MAT.faction2);
    }
    body.addBox(0, 0.25, 0.58, 1.0, 0.08, 0.1, MAT.gunmetal);
    body.addBox(0, 0.25, -0.56, 1.0, 0.08, 0.1, MAT.gunmetal);

    // Lower dark armored rocker sill & rugged bumpers
    body.addBox(0, 0.24, 0.0, 0.94, 0.1, 1.88, MAT.recess);
    body.addBeveledBox(0, 0.28, 0.96, 1.0, 0.14, 0.12, 0.02, MAT.gunmetal);
    body.addBeveledBox(0, 0.28, -0.96, 1.0, 0.14, 0.12, 0.02, MAT.gunmetal);

    // Angular stainless-steel Cybertruck exoskeleton (true 5-vertex wedge profile in Y/Z)
    const hullMat = MAT.chalk;
    const roofPeakZ = 0.02;
    const roofPeakY = 0.96;
    const frontZ = 0.94;
    const rearZ = -0.94;
    const bellyY = 0.26;
    const noseY = 0.52;
    const tailY = 0.64;

    // Bottom belly, vertical nose, sloped hood/windshield, sloped fastback vault, vertical tailgate
    body.addQuad(
      [-hw, bellyY, rearZ],
      [hw, bellyY, rearZ],
      [hw, bellyY, frontZ],
      [-hw, bellyY, frontZ],
      MAT.recess,
      [0, -1, 0]
    );
    body.addQuad(
      [-hw, bellyY, frontZ],
      [hw, bellyY, frontZ],
      [hw, noseY, frontZ],
      [-hw, noseY, frontZ],
      MAT.steel,
      [0, 0, 1]
    );
    body.addQuad(
      [-hw, noseY, frontZ],
      [hw, noseY, frontZ],
      [hw, roofPeakY, roofPeakZ],
      [-hw, roofPeakY, roofPeakZ],
      hullMat,
      [0, 0.92, 0.44]
    );
    body.addQuad(
      [-hw, roofPeakY, roofPeakZ],
      [hw, roofPeakY, roofPeakZ],
      [hw, tailY, rearZ],
      [-hw, tailY, rearZ],
      hullMat,
      [0, 0.96, -0.32]
    );
    body.addQuad(
      [-hw, bellyY, rearZ],
      [hw, bellyY, rearZ],
      [hw, tailY, rearZ],
      [-hw, tailY, rearZ],
      MAT.steel,
      [0, 0, -1]
    );

    // Flat origami left/right body flanks + smoked angular cabin glass + faction trim plates
    for (const s of [-1, 1]) {
      const x = s * hw;
      const hint: Vec3Tuple = [s, 0, 0];
      const pFrontBot: Vec3Tuple = [x, bellyY, frontZ];
      const pFrontTop: Vec3Tuple = [x, noseY, frontZ];
      const pPeak: Vec3Tuple = [x, roofPeakY, roofPeakZ];
      const pRearTop: Vec3Tuple = [x, tailY, rearZ];
      const pRearBot: Vec3Tuple = [x, bellyY, rearZ];
      body.addTriangle(pFrontBot, pFrontTop, pPeak, null, null, null, hullMat, hint);
      body.addTriangle(pFrontBot, pPeak, pRearTop, null, null, null, hullMat, hint);
      body.addTriangle(pFrontBot, pRearTop, pRearBot, null, null, null, hullMat, hint);

      // Angular smoked-glass cabin side window inlay
      const wx = s * (hw + 0.008);
      body.addTriangle([wx, 0.62, 0.48], [wx, 0.9, 0.02], [wx, 0.66, -0.44], null, null, null, MAT.obsidian, hint);

      // Lower-door Ironbloom faction stripe + trapezoidal off-road wheel arch flares
      body.addBox(s * (hw + 0.01), 0.34, 0.01, 0.03, 0.12, 0.64, MAT.faction1);
      for (const wz of [0.58, -0.56]) {
        body.addBox(s * 0.51, 0.51, wz, 0.14, 0.06, 0.3, MAT.recess);
        body.addBox(s * 0.51, 0.42, wz + 0.21, 0.14, 0.06, 0.22, { ...MAT.recess, rot: [0.82, 0, 0] });
        body.addBox(s * 0.51, 0.42, wz - 0.21, 0.14, 0.06, 0.22, { ...MAT.recess, rot: [-0.82, 0, 0] });
      }
    }

    // Raked front windshield glass panel & armored rear tonneau bed vault
    const wsTopY = noseY + (roofPeakY - noseY) * 0.9;
    const wsTopZ = frontZ + (roofPeakZ - frontZ) * 0.9;
    const wsBotY = noseY + (roofPeakY - noseY) * 0.44;
    const wsBotZ = frontZ + (roofPeakZ - frontZ) * 0.44;
    const wg = hw * 0.84;
    body.addQuad(
      [-wg, wsBotY + 0.012, wsBotZ + 0.008],
      [wg, wsBotY + 0.012, wsBotZ + 0.008],
      [wg, wsTopY + 0.012, wsTopZ + 0.008],
      [-wg, wsTopY + 0.012, wsTopZ + 0.008],
      MAT.obsidian,
      [0, 0.92, 0.44]
    );

    const tvTopY = roofPeakY + (tailY - roofPeakY) * 0.22;
    const tvTopZ = roofPeakZ + (rearZ - roofPeakZ) * 0.22;
    const tvBotY = roofPeakY + (tailY - roofPeakY) * 0.92;
    const tvBotZ = roofPeakZ + (rearZ - roofPeakZ) * 0.92;
    const tg = hw * 0.82;
    body.addQuad(
      [-tg, tvTopY + 0.015, tvTopZ - 0.005],
      [tg, tvTopY + 0.015, tvTopZ - 0.005],
      [tg, tvBotY + 0.015, tvBotZ - 0.005],
      [-tg, tvBotY + 0.015, tvBotZ - 0.005],
      MAT.gunmetal,
      [0, 0.96, -0.32]
    );

    // Signature full-width front white-cyan LED lightbar & rear full-width red LED taillight bar
    body.addBox(0, noseY - 0.015, frontZ + 0.018, hw * 1.96, 0.055, 0.04, MAT.cyanGlow);
    body.addBox(0, tailY - 0.025, rearZ - 0.018, hw * 1.96, 0.055, 0.04, MAT.redNeon);

    // Rugged rear vault-mounted tactical whip antenna
    body.addCylinder(-0.36, 0.98, -0.82, 0.014, 0.02, 0.56, 5, MAT.steel);

    // Vault-mounted Remote Weapon Station (RWS) twin autocannon turret (clears y=0.96 roof peak cleanly)
    const turretPivot: Vec3Tuple = [0, 0.83, -0.36];
    const turret = new MeshBuilder();
    turret.addCylinder(0, 0.04, 0, 0.16, 0.19, 0.09, 6, MAT.gunmetal);
    turret.addBeveledBox(0, 0.13, 0.0, 0.28, 0.14, 0.32, 0.02, MAT.steel);
    turret.addBox(-0.17, 0.14, -0.02, 0.1, 0.12, 0.2, MAT.faction2);
    turret.addBox(0.14, 0.2, 0.06, 0.08, 0.06, 0.08, MAT.amberGlow);

    const barrelPivot: Vec3Tuple = [0, 0.15, 0.16];
    const barrel = new MeshBuilder();
    for (const bx of [-0.07, 0.07]) {
      barrel.addCylinder(bx, 0, 0.26, 0.032, 0.038, 0.52, 6, { ...MAT.steel, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.52, 0.044, 0.044, 0.08, 6, { ...MAT.faction1, axis: 'z' });
    }

    return makeModel(
      'scout',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.65, faction: 'ironbloom' }
    );
  }

  function buildIronbloomFlamer() {
    // Heavy Tracked Furnace-Tank with twin amber-glowing fuel cylinders
    const body = new MeshBuilder();
    addTrackPod(body, -0.58, 0.24, 0, 1.72, 0.48, 0.3, MAT.faction1, MAT.steel);
    addTrackPod(body, 0.58, 0.24, 0, 1.72, 0.48, 0.3, MAT.faction1, MAT.steel);
    // Heavy sloped furnace-tank hull
    body.addBeveledBox(0, 0.38, 0.04, 0.88, 0.36, 1.48, 0.05, MAT.gunmetal);
    body.addBox(0, 0.34, 0.78, 0.86, 0.24, 0.32, { ...MAT.steel, rot: [0.5, 0, 0] });
    body.addBox(0, 0.4, 0.86, 0.52, 0.08, 0.08, MAT.faction2);
    body.addBox(-0.3, 0.38, 0.84, 0.12, 0.08, 0.06, MAT.amberGlow);
    body.addBox(0.3, 0.38, 0.84, 0.12, 0.08, 0.06, MAT.amberGlow);
    // Twin massive amber-glowing pressurized furnace-fuel cylinders on rear
    for (const sx of [-0.26, 0.26]) {
      body.addCylinder(sx, 0.62, -0.54, 0.17, 0.17, 0.62, 6, { ...MAT.furnaceHot, axis: 'z' });
      body.addCylinder(sx, 0.62, -0.32, 0.185, 0.185, 0.08, 6, { ...MAT.steel, axis: 'z' });
      body.addCylinder(sx, 0.62, -0.76, 0.185, 0.185, 0.08, 6, { ...MAT.steel, axis: 'z' });
      body.addPipe(
        [
          [sx, 0.76, -0.32],
          [sx * 0.82, 0.66, 0.08],
        ],
        0.036,
        5,
        MAT.rust
      );
    }

    const turretPivot: Vec3Tuple = [0, 0.56, 0.1];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.18, -0.02, 6, 0.32, 0.42, 0.34, MAT.gunmetal);
    turret.addBox(0, 0.22, -0.26, 0.48, 0.2, 0.24, MAT.faction2);
    turret.addBox(0, 0.36, 0.04, 0.18, 0.08, 0.16, MAT.amberGlow);

    const barrelPivot: Vec3Tuple = [0, 0.16, 0.32];
    const barrel = new MeshBuilder();
    for (const bx of [-0.15, 0.15]) {
      barrel.addCylinder(bx, 0, 0.24, 0.06, 0.072, 0.52, 6, { ...MAT.steel, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.48, 0.082, 0.076, 0.14, 6, { ...MAT.faction1, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.6, 0.046, 0.056, 0.1, 6, { ...MAT.amberGlow, axis: 'z' });
    }

    return makeModel(
      'flamer',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.76, faction: 'ironbloom' }
    );
  }

  function buildIronbloomTank() {
    // Iconic Cyberdyne HK-Tank: brutalist twin-track monster, sloped riveted hull & DUAL-BARREL heavy cannon
    const body = new MeshBuilder();
    addTrackPod(body, -0.6, 0.24, 0, 1.94, 0.48, 0.34, MAT.steel, MAT.gunmetal);
    addTrackPod(body, 0.6, 0.24, 0, 1.94, 0.48, 0.34, MAT.steel, MAT.gunmetal);
    // Sloped brutalist hull + prow ram
    body.addBeveledBox(0, 0.38, -0.02, 0.94, 0.36, 1.66, 0.06, MAT.faction1);
    body.addBox(0, 0.34, 0.84, 0.92, 0.26, 0.36, { ...MAT.faction1, rot: [0.46, 0, 0] });
    // Armored side sponsons & glowing red HK sensor eyes
    body.addBox(-0.62, 0.52, -0.04, 0.24, 0.16, 1.02, MAT.gunmetal);
    body.addBox(0.62, 0.52, -0.04, 0.24, 0.16, 1.02, MAT.gunmetal);
    body.addBox(-0.24, 0.44, 0.96, 0.16, 0.07, 0.06, MAT.redNeon);
    body.addBox(0.24, 0.44, 0.96, 0.16, 0.07, 0.06, MAT.redNeon);
    // Rear twin reactor grilles
    body.addBox(-0.24, 0.5, -0.84, 0.3, 0.16, 0.2, MAT.steel);
    body.addBox(0.24, 0.5, -0.84, 0.3, 0.16, 0.2, MAT.steel);

    const turretPivot: Vec3Tuple = [0, 0.56, -0.06];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.18, -0.02, 4, 0.44, 0.62, 0.36, { ...MAT.faction1, aspectX: 1.05, aspectZ: 1.24 });
    turret.addBeveledBox(0, 0.22, -0.48, 0.64, 0.24, 0.34, 0.04, MAT.gunmetal);
    turret.addBox(-0.46, 0.18, 0.02, 0.1, 0.2, 0.52, MAT.faction2);
    turret.addBox(0.46, 0.18, 0.02, 0.1, 0.2, 0.52, MAT.faction2);
    turret.addBox(0, 0.38, 0.14, 0.3, 0.08, 0.1, MAT.amberGlow);
    turret.addBeveledBox(0, 0.16, 0.42, 0.42, 0.22, 0.18, 0.03, MAT.steel);

    // Dual-barrel heavy HK battle cannons
    const barrelPivot: Vec3Tuple = [0, 0.16, 0.48];
    const barrel = new MeshBuilder();
    for (const bx of [-0.13, 0.13]) {
      barrel.addCylinder(bx, 0, 0.32, 0.056, 0.066, 0.64, 7, { ...MAT.gunmetal, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.48, 0.074, 0.074, 0.16, 7, { ...MAT.steel, axis: 'z' });
      barrel.addCylinder(bx, 0, 0.78, 0.046, 0.052, 0.34, 7, { ...MAT.gunmetal, axis: 'z' });
      barrel.addBox(bx, 0, 0.98, 0.11, 0.1, 0.14, MAT.steel);
    }

    return makeModel(
      'tank',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.8, faction: 'ironbloom' }
    );
  }

  function buildIronbloomSiege() {
    // Massive Dual-Tread Brutalist Railway-Howitzer Crawler with hydraulic recoil spades
    const body = new MeshBuilder();
    addTrackPod(body, -0.66, 0.26, 0.04, 2.04, 0.52, 0.34, MAT.faction1, MAT.steel);
    addTrackPod(body, 0.66, 0.26, 0.04, 2.04, 0.52, 0.34, MAT.faction1, MAT.steel);
    // Heavy tractor chassis & forward low armored engine cab
    body.addBeveledBox(0, 0.4, 0.02, 1.02, 0.38, 1.78, 0.05, MAT.gunmetal);
    body.addBeveledBox(0, 0.66, 0.62, 0.86, 0.3, 0.54, 0.04, MAT.steel);
    body.addBox(0, 0.68, 0.89, 0.62, 0.1, 0.05, MAT.amberGlow);
    // Heavy hydraulic rear recoil spades braced to ground (Y = 0)
    for (const sx of [-0.52, 0.52]) {
      body.addPipe(
        [
          [sx, 0.44, -0.82],
          [sx * 1.12, 0.1, -1.16],
        ],
        0.06,
        5,
        MAT.steel
      );
      body.addBox(sx * 1.12, 0.09, -1.18, 0.32, 0.18, 0.16, MAT.faction2);
    }

    const turretPivot: Vec3Tuple = [0, 0.6, -0.18];
    const turret = new MeshBuilder();
    // Open-backed railway howitzer casemate + massive side trunnions
    turret.addBeveledBox(0, 0.26, -0.06, 0.92, 0.46, 0.88, 0.05, MAT.faction1);
    turret.addBox(-0.48, 0.34, 0.06, 0.14, 0.48, 0.58, MAT.gunmetal);
    turret.addBox(0.48, 0.34, 0.06, 0.14, 0.48, 0.58, MAT.gunmetal);
    turret.addBox(0, 0.5, -0.26, 0.68, 0.12, 0.36, MAT.faction2);
    turret.addCylinder(0, 0.42, 0.16, 0.14, 0.14, 1.02, 7, { ...MAT.steel, axis: 'x' });

    const barrelPivot: Vec3Tuple = [0, 0.42, 0.18];
    const barrel = new MeshBuilder();
    const tilt = -0.44; // Dramatic elevated artillery angle
    const sub = new MeshBuilder();
    // Massive railway-howitzer breech, recoil cradle & barrel
    sub.addBox(0, -0.06, 0.26, 0.32, 0.24, 0.68, MAT.gunmetal);
    sub.addCylinder(0, 0.04, 0.58, 0.11, 0.13, 0.92, 8, { ...MAT.steel, axis: 'z' });
    sub.addCylinder(0, 0.04, 1.12, 0.088, 0.098, 0.46, 8, { ...MAT.gunmetal, axis: 'z' });
    sub.addBeveledBox(0, 0.04, 1.38, 0.24, 0.22, 0.2, 0.03, MAT.faction2);
    sub.addCylinder(-0.14, -0.08, 0.44, 0.045, 0.045, 0.56, 6, { ...MAT.rust, axis: 'z' });
    sub.addCylinder(0.14, -0.08, 0.44, 0.045, 0.045, 0.56, 6, { ...MAT.rust, axis: 'z' });
    barrel.merge(sub, 0, 0, 0, tilt, 0, 0);

    return makeModel(
      'siege',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.92, faction: 'ironbloom' }
    );
  }

  function buildIronbloomGunship() {
    // Heavy Armored Twin-Ducted-Fan Industrial Assault VTOL (Terminator HK-Aerial / brutalist Hind vibe!)
    const cy = 0.44;
    const body = new MeshBuilder();
    // Heavy angular armored gunship fuselage
    body.addBeveledBox(0, cy, -0.06, 0.56, 0.38, 1.48, 0.06, MAT.gunmetal);
    body.addPrism(0, cy - 0.02, 0.8, 4, 0.16, 0.34, 0.42, { ...MAT.faction1, axis: 'z', aspectX: 1.15, aspectZ: 0.88 });
    // Armored tandem cockpit canopy with fierce amber/red visor
    body.addBox(0, cy + 0.12, 0.54, 0.38, 0.16, 0.38, { ...MAT.recess, rot: [0.32, 0, 0] });
    body.addBox(0, cy + 0.12, 0.59, 0.3, 0.08, 0.3, { ...MAT.amberGlow, rot: [0.32, 0, 0] });
    body.addBox(0, cy + 0.22, -0.14, 0.34, 0.14, 0.86, MAT.faction1);
    // Heavy twin stub-wings + twin ducted VTOL fan nacelles + wingtip rocket pods
    for (const sx of [-1, 1]) {
      const nx = sx * 0.72;
      body.addBox(sx * 0.42, cy + 0.02, 0.04, 0.42, 0.12, 0.36, MAT.steel);
      body.addPrism(nx, cy + 0.04, 0.04, 8, 0.34, 0.36, 0.28, MAT.gunmetal);
      body.addPrism(nx, cy + 0.16, 0.04, 8, 0.36, 0.35, 0.07, MAT.faction2);
      body.addCylinder(nx, cy + 0.02, 0.04, 0.22, 0.22, 0.16, 8, MAT.furnaceHot);
      // Stub wing rocket pod outboard of duct
      body.addBox(nx + sx * 0.38, cy - 0.04, 0.08, 0.16, 0.16, 0.46, MAT.faction1);
      body.addBox(nx + sx * 0.38, cy - 0.04, 0.32, 0.12, 0.12, 0.06, MAT.faction2);
      // Twin canted tail boom stabilizers
      body.addBox(sx * 0.26, cy + 0.16, -0.74, 0.07, 0.34, 0.38, { ...MAT.steel, rot: [-0.26, 0, -sx * 0.3] });
    }

    const turretPivot: Vec3Tuple = [0, cy - 0.2, 0.44];
    const turret = new MeshBuilder();
    turret.addCylinder(0, 0, 0, 0.12, 0.14, 0.1, 6, MAT.steel);
    turret.addBox(0, -0.08, 0, 0.22, 0.12, 0.22, MAT.gunmetal);

    const barrelPivot: Vec3Tuple = [0, -0.08, 0.14];
    const barrel = new MeshBuilder();
    for (const bx of [-0.055, 0.055]) {
      barrel.addCylinder(bx, 0, 0.18, 0.024, 0.028, 0.36, 6, { ...MAT.steel, axis: 'z' });
    }

    const beaconPivot: Vec3Tuple = [0, cy + 0.3, -0.22];
    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.04, 0, 0.07, 0.09, 0.08, 6, MAT.steel);
    beacon.addBox(0, 0.11, 0, 0.09, 0.08, 0.09, MAT.redNeon);

    return makeModel(
      'gunship',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
        beacon: makePart(beacon, beaconPivot),
      },
      { radius: 0.78, faction: 'ironbloom' }
    );
  }

  function buildIronbloomSwarmer() {
    // 6-Cell Armored Brutalist Mobile Drone Launch-Truck with open glowing amber launch racks & roof comms mast
    const body = new MeshBuilder();
    for (const sx of [-0.62, 0.62]) {
      for (const wz of [-0.62, 0.02, 0.64]) {
        addWheel(body, sx, 0.23, wz, 0.23, 0.22, MAT.steel);
      }
      body.addBox(sx, 0.48, 0, 0.26, 0.08, 1.62, MAT.faction1);
    }
    body.addBox(0, 0.36, 0, 0.96, 0.32, 1.72, MAT.gunmetal);
    // Forward armored truck cab with glowing amber windshield & bull-bar
    body.addBox(0, 0.68, 0.56, 0.82, 0.36, 0.5, MAT.steel);
    body.addBox(0, 0.7, 0.81, 0.64, 0.14, 0.05, MAT.amberGlow);
    body.addBox(0, 0.44, 0.89, 0.88, 0.16, 0.08, MAT.faction2);

    // 6-Cell Angled Hexagonal Mobile Drone Launch Rack
    const turretPivot: Vec3Tuple = [0, 0.54, -0.22];
    const turret = new MeshBuilder();
    turret.addBox(0, 0.12, 0, 0.84, 0.2, 0.88, MAT.steel);
    turret.addBox(0, 0.34, -0.04, 0.88, 0.32, 0.78, { ...MAT.gunmetal, rot: [0.34, 0, 0] });
    turret.addBox(-0.46, 0.34, -0.04, 0.06, 0.22, 0.66, { ...MAT.faction2, rot: [0.34, 0, 0] });
    turret.addBox(0.46, 0.34, -0.04, 0.06, 0.22, 0.66, { ...MAT.faction2, rot: [0.34, 0, 0] });
    // 6 open glowing amber hexagonal launch cells (3x2)
    for (const col of [-0.26, 0, 0.26]) {
      for (const row of [-0.12, 0.14]) {
        turret.addPrism(col, 0.44 + row * 0.35, 0.08 + row * 0.68, 6, 0.095, 0.1, 0.26, {
          ...MAT.steel,
          rot: [0.34, 0, 0],
          capBottom: false,
        });
        turret.addBox(col, 0.54 + row * 0.35, 0.14 + row * 0.68, 0.13, 0.06, 0.13, {
          ...MAT.amberGlow,
          rot: [0.34, 0, 0],
        });
      }
    }

    // Spinning roof comms mast & uplink dish over cab
    const radarPivot: Vec3Tuple = [0, 0.88, 0.52];
    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.14, 0, 0.04, 0.06, 0.28, 6, MAT.steel);
    radar.addPrism(0, 0.32, 0.08, 6, 0.24, 0.08, 0.1, { ...MAT.chalk, rot: [0.95, 0, 0] });
    radar.addBox(0, 0.38, 0.12, 0.08, 0.08, 0.08, MAT.amberGlow);

    return makeModel(
      'swarmer',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        radar: makePart(radar, radarPivot),
      },
      { radius: 0.84, faction: 'ironbloom' }
    );
  }

  function buildIronbloomEmpWalker() {
    // Towering Brutalist Bipedal Steel Tesla-Goliath Mech with twin shoulder capacitor coils & cage cockpit
    const hipY = 0.88;
    const makeWalkerLeg = (side: number) => {
      const leg = new MeshBuilder();
      leg.addCylinder(0, 0, 0, 0.13, 0.13, 0.18, 6, { ...MAT.steel, axis: 'x' });
      leg.addBox(0, -0.22, 0.08, 0.18, 0.44, 0.2, { ...MAT.gunmetal, rot: [0.42, 0, 0] });
      leg.addCylinder(0, -0.44, 0.18, 0.11, 0.11, 0.2, 6, { ...MAT.faction2, axis: 'x' });
      leg.addBox(0, -0.64, 0.02, 0.16, 0.44, 0.18, { ...MAT.steel, rot: [-0.4, 0, 0] });
      leg.addBox(0, -0.6, 0.12, 0.18, 0.34, 0.08, { ...MAT.faction1, rot: [-0.4, 0, 0] });
      leg.addBox(0, -0.82, -0.02, 0.26, 0.12, 0.38, MAT.gunmetal);
      leg.addBox(0, -0.83, 0.18, 0.22, 0.09, 0.14, MAT.steel);
      return makePart(leg, [side * 0.42, hipY, 0]);
    };

    const body = new MeshBuilder();
    body.addBeveledBox(0, hipY, 0, 0.68, 0.22, 0.46, 0.04, MAT.steel);
    body.addBox(0, hipY - 0.08, 0.22, 0.32, 0.14, 0.1, MAT.faction2);

    const turretPivot: Vec3Tuple = [0, 0.98, 0];
    const turret = new MeshBuilder();
    // Heavy steel torso + armored roll-cage cockpit with amber visor
    turret.addBeveledBox(0, 0.28, -0.04, 0.72, 0.5, 0.6, 0.05, MAT.gunmetal);
    turret.addBox(0, 0.3, 0.28, 0.4, 0.24, 0.12, MAT.recess);
    turret.addBox(0, 0.32, 0.32, 0.32, 0.12, 0.06, MAT.amberGlow);
    // Cage bars across cockpit
    turret.addBox(-0.2, 0.3, 0.36, 0.04, 0.28, 0.04, MAT.faction2);
    turret.addBox(0.2, 0.3, 0.36, 0.04, 0.28, 0.04, MAT.faction2);
    turret.addBox(0, 0.44, 0.34, 0.44, 0.05, 0.08, MAT.faction1);
    // Twin shoulder copper Tesla capacitor coils
    for (const sx of [-1, 1]) {
      const px = sx * 0.56;
      turret.addBox(sx * 0.4, 0.36, -0.04, 0.24, 0.16, 0.22, MAT.steel);
      turret.addCylinder(px, 0.42, -0.04, 0.14, 0.17, 0.48, 6, MAT.copper);
      turret.addCylinder(px, 0.42, -0.04, 0.18, 0.18, 0.08, 6, MAT.faction1);
      turret.addCylinder(px, 0.68, -0.04, 0.11, 0.14, 0.14, 6, MAT.cyanGlow);
    }

    const ringPivot: Vec3Tuple = [0, 1.62, -0.04];
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.44, 8, 0.24, 0.08, 0.07, MAT.cyanGlow);

    return makeModel(
      'empwalker',
      {
        body: makePart(body),
        legL: makeWalkerLeg(-1),
        legR: makeWalkerLeg(1),
        turret: makePart(turret, turretPivot),
        ring: makePart(ring, ringPivot),
      },
      { radius: 0.8, faction: 'ironbloom' }
    );
  }

  function buildIronbloomRailgun() {
    // Colossal Twin-Tread Land-Battleship Megacannon with industrial rail-truss barrel & furnace reactors
    const body = new MeshBuilder();
    addTrackPod(body, -0.68, 0.28, 0, 2.18, 0.56, 0.38, MAT.faction1, MAT.steel);
    addTrackPod(body, 0.68, 0.28, 0, 2.18, 0.56, 0.38, MAT.faction1, MAT.steel);
    // Colossal stepped battleship chassis + prow ram
    body.addBeveledBox(0, 0.44, 0.02, 1.08, 0.42, 1.92, 0.06, MAT.gunmetal);
    body.addBox(0, 0.38, 1.02, 1.06, 0.26, 0.32, { ...MAT.steel, rot: [0.44, 0, 0] });
    body.addBox(0, 0.48, 1.12, 0.72, 0.09, 0.08, MAT.faction2);
    // Twin rear glowing furnace reactor drums
    for (const sx of [-0.36, 0.36]) {
      body.addCylinder(sx, 0.62, -0.78, 0.18, 0.2, 0.44, 8, MAT.furnaceHot);
      body.addCylinder(sx, 0.82, -0.78, 0.2, 0.2, 0.08, 8, MAT.steel);
    }

    const turretPivot: Vec3Tuple = [0, 0.66, -0.14];
    const turret = new MeshBuilder();
    turret.addBeveledBox(0, 0.24, -0.06, 0.96, 0.42, 1.04, 0.06, MAT.faction1);
    turret.addBox(-0.52, 0.24, -0.08, 0.12, 0.28, 0.78, MAT.gunmetal);
    turret.addBox(0.52, 0.24, -0.08, 0.12, 0.28, 0.78, MAT.gunmetal);
    turret.addBox(0, 0.48, 0.12, 0.42, 0.1, 0.22, MAT.amberGlow);

    const barrelPivot: Vec3Tuple = [0, 0.24, 0.46];
    const barrel = new MeshBuilder();
    // Massive industrial rail-truss megacannon barrel (1.56m long!)
    for (const bx of [-0.14, 0.14]) {
      barrel.addBox(bx, 0, 0.76, 0.09, 0.18, 1.52, MAT.steel);
      barrel.addBox(bx, 0.1, 0.8, 0.06, 0.05, 1.38, MAT.copper);
    }
    barrel.addBox(0, 0, 0.72, 0.08, 0.08, 1.44, MAT.furnaceHot);
    // Heavy truss collars bracing the rail barrel
    for (const cz of [0.24, 0.68, 1.12, 1.46]) {
      barrel.addBox(0, 0, cz, 0.38, 0.24, 0.12, MAT.gunmetal);
      barrel.addBox(0, 0.13, cz, 0.3, 0.05, 0.08, MAT.faction2);
    }

    const crystalPivot: Vec3Tuple = [0, 1.08, -0.52];
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.12, 0, 6, 0.18, 0.22, 0.24, MAT.furnaceHot);
    crystal.addPrism(0, 0.28, 0, 6, 0.08, 0.18, 0.12, MAT.amberGlow);

    return makeModel(
      'railgun',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
        crystal: makePart(crystal, crystalPivot),
      },
      { radius: 0.88, faction: 'ironbloom' }
    );
  }

  /* ==========================================================================
   * FACTION 2: GLASSBONE COLLECTIVE (Anduril / F-117 Stealth Faceted Chrome & Obsidian)
   * ========================================================================*/

  function buildGlassboneDroid() {
    // Stealth Hover-Blade Recon Skimmer (Anduril Ghost vibe)
    const body = new MeshBuilder();
    // Razor-angled triangular chrome-white & obsidian stealth delta blade hovering at y ~ 0.22
    body.addPrism(0, 0.34, 0.06, 3, 0.42, 0.56, 0.18, {
      ...MAT.obsidian,
      aspectX: 0.96,
      aspectZ: 1.38,
      angleOffset: Math.PI * 0.5,
    });
    body.addPrism(0, 0.44, -0.02, 3, 0.24, 0.42, 0.1, {
      ...MAT.chalk,
      aspectX: 0.9,
      aspectZ: 1.25,
      angleOffset: Math.PI * 0.5,
    });
    // Swept forward stealth blade-chines & side electro-optic pods
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.26, 0.38, 0.08, 0.09, 0.07, 0.62, { ...MAT.faction1, rot: [0, -sx * 0.42, 0] });
      body.addBox(sx * 0.38, 0.34, -0.1, 0.16, 0.09, 0.34, MAT.chalk);
      body.addBox(sx * 0.38, 0.36, 0.08, 0.09, 0.05, 0.08, MAT.faction2);
      // Glowing cyan underside repulsor arcs & rear vector thrusters
      addHoverPad(body, sx * 0.24, 0.22, -0.08, 0.18, 0.08, 0.44, MAT.obsidian, MAT.cyanGlow);
      body.addBox(sx * 0.22, 0.34, -0.44, 0.14, 0.08, 0.08, MAT.cyanGlow);
      // Twin canted stealth tail fins
      body.addBox(sx * 0.3, 0.49, -0.34, 0.04, 0.24, 0.26, { ...MAT.obsidian, rot: [-0.25, 0, -sx * 0.36] });
    }
    body.addBox(0, 0.24, 0.32, 0.18, 0.05, 0.32, MAT.cyanSoft);

    const turretPivot: Vec3Tuple = [0, 0.48, 0.06];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.06, 0, 4, 0.14, 0.22, 0.12, { ...MAT.chalk, aspectX: 0.9, aspectZ: 1.3 });
    turret.addBox(0, 0.08, 0.16, 0.16, 0.045, 0.05, MAT.cyanGlow);
    turret.addBox(0, 0.14, -0.04, 0.12, 0.04, 0.14, MAT.faction1);

    const barrelPivot: Vec3Tuple = [0, 0.05, 0.18];
    const barrel = new MeshBuilder();
    // Sleek split needle rail-lance
    barrel.addBox(-0.035, 0, 0.28, 0.032, 0.048, 0.56, MAT.obsidian);
    barrel.addBox(0.035, 0, 0.28, 0.032, 0.048, 0.56, MAT.obsidian);
    barrel.addBox(0, 0.03, 0.3, 0.035, 0.03, 0.5, MAT.cyanGlow);

    return makeModel(
      'droid',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.35, faction: 'glassbone' }
    );
  }

  function buildGlassboneRocket() {
    // DARPA Tri-Pedal Precision Strider Pod
    const hipY = 0.52;
    const body = new MeshBuilder();
    // Crisp triangular stealth tripod hub + trailing third rear stabilizer leg
    body.addPrism(0, hipY + 0.04, 0, 3, 0.22, 0.28, 0.14, { ...MAT.obsidian, angleOffset: Math.PI * 0.5 });
    body.addPipe(
      [
        [0, hipY, -0.14],
        [0, 0.28, -0.32],
        [0, 0.03, -0.36],
      ],
      0.042,
      5,
      MAT.chalk
    );
    body.addBox(0, 0.03, -0.36, 0.12, 0.06, 0.14, MAT.obsidian);

    const makeTripodLeg = (side: number) => {
      const leg = new MeshBuilder();
      leg.addPipe(
        [
          [0, 0, 0],
          [side * 0.14, -0.22, 0.06],
        ],
        0.045,
        5,
        MAT.chalk
      );
      leg.addBox(side * 0.14, -0.22, 0.06, 0.07, 0.07, 0.08, MAT.faction1);
      leg.addPipe(
        [
          [side * 0.14, -0.22, 0.06],
          [side * 0.1, -hipY + 0.03, 0.14],
        ],
        0.036,
        5,
        MAT.obsidian
      );
      leg.addBox(side * 0.1, -hipY + 0.03, 0.16, 0.11, 0.06, 0.14, MAT.steel);
      return makePart(leg, [side * 0.18, hipY, 0.12]);
    };

    const turretPivot: Vec3Tuple = [0, hipY + 0.12, 0];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.14, -0.02, 4, 0.22, 0.3, 0.26, { ...MAT.chalk, aspectX: 1.05, aspectZ: 1.18 });
    // Center cyan prism targeting lens
    turret.addPrism(0, 0.16, 0.22, 4, 0.08, 0.1, 0.1, { ...MAT.cyanGlow, axis: 'z' });
    // Flanking stealth micro-missile pods
    for (const sx of [-0.26, 0.26]) {
      turret.addBeveledBox(sx, 0.18, -0.02, 0.18, 0.24, 0.42, 0.03, { ...MAT.obsidian, rot: [-0.1, 0, 0] });
      turret.addBox(sx + Math.sign(sx) * 0.09, 0.18, -0.02, 0.04, 0.16, 0.34, { ...MAT.faction1, rot: [-0.1, 0, 0] });
    }

    const barrelPivot: Vec3Tuple = [0, 0.2, 0.2];
    const barrel = new MeshBuilder();
    for (const sx of [-0.26, 0.26]) {
      barrel.addBox(sx, 0.04, 0.04, 0.12, 0.06, 0.08, MAT.cyanGlow);
      barrel.addBox(sx, -0.05, 0.04, 0.12, 0.06, 0.08, MAT.faction2);
    }

    return makeModel(
      'rocket',
      {
        body: makePart(body),
        legL: makeTripodLeg(-1),
        legR: makeTripodLeg(1),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.38, faction: 'glassbone' }
    );
  }

  function buildGlassboneEngineer() {
    // Levitating Gyro-Sphere Nano-Assembler
    const cy = 0.56;
    const body = new MeshBuilder();
    // Faceted chrome-obsidian geodesic orb floating cleanly above ground
    body.addPrism(0, cy + 0.11, 0, 8, 0.12, 0.28, 0.22, { ...MAT.chalk, capBottom: false });
    body.addPrism(0, cy - 0.11, 0, 8, 0.28, 0.12, 0.22, { ...MAT.obsidian, capTop: false });
    body.addCylinder(0, cy, 0, 0.29, 0.29, 0.06, 8, MAT.faction1);
    // Tri-emitter nano-beam lenses on forward hemisphere
    body.addBox(0, cy + 0.04, 0.28, 0.14, 0.09, 0.06, MAT.cyanGlow);
    body.addBox(-0.18, cy - 0.06, 0.22, 0.07, 0.07, 0.08, MAT.cyanSoft);
    body.addBox(0.18, cy - 0.06, 0.22, 0.07, 0.07, 0.08, MAT.cyanSoft);
    // Underside repulsor emitter glow
    body.addCylinder(0, cy - 0.24, 0, 0.12, 0.06, 0.06, 6, MAT.cyanGlow);

    // Tilted glowing cyan holographic gimbal ring
    const ringPivot: Vec3Tuple = [0, cy, 0];
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.42, 8, 0.22, 0.055, 0.05, MAT.cyanGlow, 0.38, 0.18);

    const beaconPivot: Vec3Tuple = [0, cy + 0.3, 0];
    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.08, 0, 4, 0, 0.1, 0.14, MAT.cyanGlow);
    beacon.addPrism(0, -0.02, 0, 4, 0.1, 0, 0.08, MAT.faction2);

    return makeModel(
      'engineer',
      {
        body: makePart(body),
        ring: makePart(ring, ringPivot),
        beacon: makePart(beacon, beaconPivot),
      },
      { radius: 0.38, faction: 'glassbone' }
    );
  }

  function buildGlassbonePurge() {
    // 6-Legged Stealth Thermal Hex-Crawler with twin cyan purge-laser array & cooling fins
    const hipY = 0.34;
    const body = new MeshBuilder();
    // Wide low-slung faceted hexagonal stealth hull
    body.addPrism(0, 0.42, 0, 6, 0.34, 0.44, 0.24, MAT.obsidian);
    body.addPrism(0, 0.54, -0.02, 6, 0.26, 0.34, 0.08, MAT.chalk);
    // Rear fanned thermal cooling fins
    for (const fx of [-0.18, -0.06, 0.06, 0.18]) {
      body.addBox(fx, 0.48, -0.4, 0.04, 0.22, 0.24, MAT.faction1);
    }
    body.addBox(0, 0.42, 0.4, 0.26, 0.06, 0.06, MAT.cyanGlow);

    // Alternating hexapod tripod gait (3 legs in legL, 3 in legR)
    const legL = new MeshBuilder();
    addSpiderLeg(legL, -0.32, 0.22, hipY, -0.26, 0.18, 0.08, MAT.chalk, MAT.obsidian, MAT.cyanSoft, 0.034);
    addSpiderLeg(legL, 0.36, 0.0, hipY, 0.28, 0.0, 0.08, MAT.chalk, MAT.obsidian, MAT.cyanSoft, 0.034);
    addSpiderLeg(legL, -0.32, -0.22, hipY, -0.26, -0.18, 0.08, MAT.chalk, MAT.obsidian, MAT.cyanSoft, 0.034);

    const legR = new MeshBuilder();
    addSpiderLeg(legR, 0.32, 0.22, hipY, 0.26, 0.18, 0.08, MAT.chalk, MAT.obsidian, MAT.cyanSoft, 0.034);
    addSpiderLeg(legR, -0.36, 0.0, hipY, -0.28, 0.0, 0.08, MAT.chalk, MAT.obsidian, MAT.cyanSoft, 0.034);
    addSpiderLeg(legR, 0.32, -0.22, hipY, 0.26, -0.18, 0.08, MAT.chalk, MAT.obsidian, MAT.cyanSoft, 0.034);

    const turretPivot: Vec3Tuple = [0, 0.56, 0.02];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.11, -0.02, 4, 0.22, 0.32, 0.2, { ...MAT.obsidian, aspectX: 1.1, aspectZ: 1.2 });
    turret.addBox(0, 0.21, -0.04, 0.24, 0.06, 0.28, MAT.faction1);

    const barrelPivot: Vec3Tuple = [0, 0.1, 0.24];
    const barrel = new MeshBuilder();
    for (const bx of [-0.12, 0.12]) {
      barrel.addBox(bx, 0, 0.24, 0.07, 0.09, 0.48, MAT.chalk);
      barrel.addBox(bx, 0.02, 0.28, 0.04, 0.04, 0.44, MAT.cyanGlow);
    }

    return makeModel(
      'purge',
      {
        body: makePart(body),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.4, faction: 'glassbone' }
    );
  }

  function buildGlassboneHarvester() {
    // Hovering Twin-Pontoon Magnetic Prism-Siphon Barge with cyan collector beams
    const body = new MeshBuilder();
    // Twin sleek hovering catamaran pontoons
    for (const sx of [-0.62, 0.62]) {
      body.addBeveledBox(sx, 0.34, 0.0, 0.36, 0.3, 1.88, 0.05, MAT.chalk);
      body.addBox(sx, 0.5, 0.04, 0.24, 0.08, 1.56, MAT.faction1);
      addHoverPad(body, sx, 0.16, 0.52, 0.32, 0.1, 0.54, MAT.obsidian, MAT.cyanGlow);
      addHoverPad(body, sx, 0.16, -0.52, 0.32, 0.1, 0.54, MAT.obsidian, MAT.cyanGlow);
    }
    // Cantilevered glass-deck control bridge spanning pontoons
    body.addBeveledBox(0, 0.66, 0.32, 1.38, 0.34, 0.64, 0.05, MAT.obsidian);
    body.addBox(0, 0.72, 0.64, 0.92, 0.14, 0.08, MAT.cyanGlow);
    body.addBox(0, 0.86, 0.28, 0.74, 0.1, 0.44, MAT.chalk);
    // Open rear magnetic containment deck
    body.addBox(0, 0.34, -0.46, 0.94, 0.1, 0.84, MAT.obsidian);
    body.addBox(0, 0.4, -0.46, 0.72, 0.04, 0.66, MAT.cyanSoft);
    body.addBox(-0.42, 0.56, -0.46, 0.06, 0.26, 0.74, MAT.faction2);
    body.addBox(0.42, 0.56, -0.46, 0.06, 0.26, 0.74, MAT.faction2);

    const scoopPivot: Vec3Tuple = [0, 0.32, 0.74];
    const scoop = new MeshBuilder();
    // Twin forward magnetic prism-siphon collector tongs & cyan beam bar
    for (const sx of [-0.46, 0.46]) {
      scoop.addBox(sx, 0, 0.26, 0.12, 0.14, 0.56, MAT.obsidian);
      scoop.addBox(sx * 0.82, -0.02, 0.54, 0.1, 0.18, 0.16, MAT.faction1);
      scoop.addBox(sx * 0.68, -0.02, 0.56, 0.07, 0.12, 0.1, MAT.cyanGlow);
    }
    scoop.addBox(0, -0.02, 0.52, 0.66, 0.06, 0.08, MAT.cyanGlow);

    const cargoPivot: Vec3Tuple = [0, 0.44, -0.46];
    const cargo = new MeshBuilder();
    addCrystalSpire(cargo, 0, 0, 0, 0.2, 0.62, MAT.greenMid, MAT.greenGlow, [0, 0.1, 0]);
    addCrystalSpire(cargo, -0.22, 0, 0.12, 0.14, 0.46, MAT.greenMid, MAT.greenGlow, [0.12, 1.1, 0.12]);
    addCrystalSpire(cargo, 0.22, 0, -0.1, 0.15, 0.48, MAT.greenMid, MAT.greenGlow, [-0.14, 2.2, -0.12]);
    addCrystalSpire(cargo, 0.14, 0, 0.18, 0.12, 0.38, MAT.greenMid, MAT.greenGlow, [0.1, 3.3, -0.14]);

    return makeModel(
      'harvester',
      {
        body: makePart(body),
        scoop: makePart(scoop, scoopPivot),
        cargo: makePart(cargo, cargoPivot),
      },
      { radius: 0.9, faction: 'glassbone' }
    );
  }

  function buildGlassboneMcv() {
    // Sleek Stealth Hover-Arcology Command Carrier with folded composite deploy wings
    const body = new MeshBuilder();
    for (const sx of [-0.68, 0.68]) {
      addHoverPad(body, sx, 0.18, 0.64, 0.42, 0.12, 0.74, MAT.obsidian, MAT.cyanGlow);
      addHoverPad(body, sx, 0.18, -0.64, 0.42, 0.12, 0.74, MAT.obsidian, MAT.cyanGlow);
      body.addBeveledBox(sx, 0.46, 0, 0.34, 0.36, 2.02, 0.06, MAT.chalk);
    }
    body.addBeveledBox(0, 0.64, 0.06, 1.18, 0.42, 1.88, 0.06, MAT.obsidian);
    body.addPrism(0, 1.02, 0.42, 4, 0.56, 0.68, 0.38, MAT.chalk);
    body.addBox(0, 1.0, 0.92, 0.78, 0.12, 0.08, MAT.cyanGlow);
    // Folded stealth deployment wings & holographic spine relay
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.42, 1.06, -0.34, 0.24, 0.54, 1.12, { ...MAT.faction1, rot: [0, 0, -sx * 0.22] });
    }
    body.addBox(0, 1.18, -0.38, 0.34, 0.22, 0.92, MAT.cyanGlow);
    return makeModel('mcv', { body: makePart(body) }, { radius: 1.05, faction: 'glassbone' });
  }

  function buildGlassboneScout() {
    // Razor-Thin Stealth Delta Hover-Bike with cyan vectored thrusters
    const body = new MeshBuilder();
    // Sleek dart-like stealth delta hover-bike hull
    body.addPrism(0, 0.34, 0.1, 3, 0.36, 0.56, 0.2, {
      ...MAT.chalk,
      aspectX: 1.02,
      aspectZ: 1.52,
      angleOffset: Math.PI * 0.5,
    });
    body.addBox(0, 0.44, -0.06, 0.32, 0.16, 0.92, MAT.obsidian);
    body.addBox(0, 0.48, 0.34, 0.22, 0.09, 0.28, { ...MAT.cyanGlow, rot: [0.32, 0, 0] });
    // Swept faction wing blades, forward split stealth forks & cyan vectored thruster pods
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.44, 0.32, -0.22, 0.34, 0.07, 0.58, { ...MAT.faction1, rot: [0, sx * 0.32, -sx * 0.12] });
      body.addBox(sx * 0.2, 0.32, 0.62, 0.11, 0.08, 0.44, MAT.obsidian);
      body.addBox(sx * 0.2, 0.37, 0.66, 0.06, 0.04, 0.32, MAT.faction2);
      addHoverPad(body, sx * 0.38, 0.24, -0.44, 0.22, 0.14, 0.42, MAT.obsidian, MAT.cyanGlow);
      body.addBox(sx * 0.38, 0.28, -0.68, 0.16, 0.1, 0.08, MAT.cyanGlow);
      body.addBox(sx * 0.36, 0.46, -0.52, 0.04, 0.22, 0.28, { ...MAT.chalk, rot: [-0.24, 0, -sx * 0.28] });
    }
    body.addBox(0, 0.2, 0.34, 0.22, 0.05, 0.42, MAT.cyanGlow);

    const turretPivot: Vec3Tuple = [0, 0.54, 0.02];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.06, 0, 4, 0.12, 0.18, 0.12, MAT.obsidian);
    turret.addBox(0, 0.08, 0.12, 0.12, 0.05, 0.06, MAT.faction2);

    const barrelPivot: Vec3Tuple = [0, 0.06, 0.16];
    const barrel = new MeshBuilder();
    for (const bx of [-0.05, 0.05]) {
      barrel.addBox(bx, 0, 0.24, 0.036, 0.04, 0.48, MAT.chrome);
    }
    barrel.addBox(0, 0.03, 0.26, 0.04, 0.025, 0.4, MAT.cyanGlow);

    return makeModel(
      'scout',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.62, faction: 'glassbone' }
    );
  }

  function buildGlassboneFlamer() {
    // Sleek Faceted Thermal-Lance Hover-Striker with prism mirrors
    const body = new MeshBuilder();
    body.addPrism(0, 0.34, 0.02, 4, 0.56, 0.72, 0.3, { ...MAT.obsidian, aspectX: 0.96, aspectZ: 1.44 });
    body.addBeveledBox(0, 0.46, 0.12, 0.68, 0.18, 1.12, 0.04, MAT.chalk);
    // Flanking hover skirts with bright cyan repulsors
    for (const sx of [-0.58, 0.58]) {
      addHoverPad(body, sx, 0.22, 0.0, 0.26, 0.18, 1.38, MAT.faction1, MAT.cyanGlow);
    }
    // Twin angled rear prism-mirror heat sinks
    for (const sx of [-0.36, 0.36]) {
      body.addBox(sx, 0.6, -0.56, 0.22, 0.32, 0.12, { ...MAT.chrome, rot: [-0.32, sx * 0.45, 0] });
      body.addBox(sx, 0.6, -0.5, 0.14, 0.22, 0.06, { ...MAT.cyanGlow, rot: [-0.32, sx * 0.45, 0] });
    }

    const turretPivot: Vec3Tuple = [0, 0.56, 0.06];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.14, -0.02, 3, 0.26, 0.42, 0.26, {
      ...MAT.obsidian,
      aspectX: 1.1,
      aspectZ: 1.35,
      angleOffset: Math.PI * 0.5,
    });
    turret.addBox(0, 0.24, -0.06, 0.24, 0.07, 0.32, MAT.faction2);

    const barrelPivot: Vec3Tuple = [0, 0.12, 0.28];
    const barrel = new MeshBuilder();
    // Focused thermal-lance projector with cyan/amber prism focusing collars
    for (const bx of [-0.1, 0.1]) {
      barrel.addBox(bx, 0, 0.3, 0.06, 0.09, 0.6, MAT.chalk);
    }
    barrel.addBox(0, 0, 0.34, 0.08, 0.06, 0.52, MAT.amberGlow);
    barrel.addBox(0, 0, 0.48, 0.28, 0.14, 0.08, MAT.cyanGlow);

    return makeModel(
      'flamer',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.76, faction: 'glassbone' }
    );
  }

  function buildGlassboneTank() {
    // Stealth Faceted Hover-Rail Tank (F-117 angular composite hull, floating hover pads, split rail cannon)
    const body = new MeshBuilder();
    // F-117 sharp angular composite stealth hull floating above ground
    body.addPrism(0, 0.36, 0.02, 4, 0.62, 0.82, 0.34, { ...MAT.obsidian, aspectX: 0.96, aspectZ: 1.48 });
    body.addBox(0, 0.42, 0.78, 0.76, 0.18, 0.44, { ...MAT.chalk, rot: [0.34, 0, 0] });
    body.addBox(0, 0.5, 0.02, 0.78, 0.1, 1.24, MAT.chalk);
    body.addBox(0, 0.52, 0.52, 0.46, 0.06, 0.12, MAT.faction1);
    // 4 floating side hover-pad outriggers with glowing blue-cyan undersides
    for (const sx of [-0.66, 0.66]) {
      addHoverPad(body, sx, 0.2, 0.46, 0.28, 0.18, 0.62, MAT.faction1, MAT.cyanGlow);
      addHoverPad(body, sx, 0.2, -0.46, 0.28, 0.18, 0.62, MAT.faction1, MAT.cyanGlow);
      body.addBox(sx * 0.76, 0.34, 0, 0.22, 0.1, 1.18, MAT.obsidian);
    }

    const turretPivot: Vec3Tuple = [0, 0.56, -0.06];
    const turret = new MeshBuilder();
    // Razor-sharp low-profile F-117 faceted stealth turret
    turret.addPrism(0, 0.16, -0.04, 4, 0.36, 0.58, 0.28, { ...MAT.obsidian, aspectX: 1.08, aspectZ: 1.38 });
    turret.addBox(0, 0.26, -0.18, 0.52, 0.1, 0.54, MAT.chalk);
    turret.addBox(0, 0.22, 0.34, 0.34, 0.06, 0.06, MAT.cyanGlow);
    turret.addBox(-0.36, 0.16, -0.06, 0.08, 0.12, 0.48, MAT.faction2);
    turret.addBox(0.36, 0.16, -0.06, 0.08, 0.12, 0.48, MAT.faction2);

    // Split electromagnetic rail cannon
    const barrelPivot: Vec3Tuple = [0, 0.14, 0.44];
    const barrel = new MeshBuilder();
    for (const bx of [-0.1, 0.1]) {
      barrel.addBox(bx, 0, 0.54, 0.065, 0.11, 1.08, MAT.chalk);
      barrel.addBox(bx, 0.06, 0.58, 0.04, 0.035, 0.96, MAT.cyanGlow);
    }
    barrel.addBox(0, 0, 0.24, 0.26, 0.13, 0.18, MAT.obsidian);
    barrel.addBox(0, 0, 0.72, 0.24, 0.12, 0.1, MAT.faction1);

    return makeModel(
      'tank',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.8, faction: 'glassbone' }
    );
  }

  function buildGlassboneSiege() {
    // Elevated Sleek Twin-Rail Orbital-Arc Artillery Platform on faceted quad-stabilizers
    const body = new MeshBuilder();
    // Elevated faceted stealth platform hub
    body.addPrism(0, 0.58, 0, 6, 0.6, 0.72, 0.28, MAT.obsidian);
    body.addPrism(0, 0.72, 0, 6, 0.48, 0.58, 0.08, MAT.chalk);
    // 4 splayed angular stealth stabilizer pylons gripping Y = 0
    for (const [sx, sz] of [
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      body.addPipe(
        [
          [sx * 0.44, 0.56, sz * 0.44],
          [sx * 0.78, 0.1, sz * 0.78],
        ],
        0.085,
        5,
        MAT.chalk
      );
      body.addBox(sx * 0.78, 0.06, sz * 0.78, 0.26, 0.12, 0.26, MAT.obsidian);
      body.addBox(sx * 0.78, 0.13, sz * 0.78, 0.16, 0.04, 0.16, MAT.cyanGlow);
    }
    body.addCylinder(0, 0.4, 0, 0.26, 0.2, 0.14, 6, MAT.cyanSoft);

    const turretPivot: Vec3Tuple = [0, 0.76, -0.06];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.22, -0.04, 4, 0.34, 0.48, 0.36, { ...MAT.obsidian, aspectX: 1.05, aspectZ: 1.25 });
    turret.addBox(-0.34, 0.3, 0, 0.12, 0.34, 0.52, MAT.faction1);
    turret.addBox(0.34, 0.3, 0, 0.12, 0.34, 0.52, MAT.faction1);
    // Prism rangefinder mast
    turret.addBox(0.28, 0.56, -0.18, 0.1, 0.24, 0.12, MAT.chalk);
    turret.addBox(0.28, 0.68, -0.14, 0.12, 0.08, 0.08, MAT.cyanGlow);

    const barrelPivot: Vec3Tuple = [0, 0.3, 0.16];
    const barrel = new MeshBuilder();
    const sub = new MeshBuilder();
    for (const bx of [-0.14, 0.14]) {
      sub.addBox(bx, 0, 0.68, 0.075, 0.12, 1.38, MAT.chalk);
      sub.addBox(bx, 0.07, 0.72, 0.045, 0.04, 1.24, MAT.cyanGlow);
    }
    for (const cz of [0.24, 0.66, 1.08]) {
      sub.addBox(0, 0, cz, 0.36, 0.18, 0.09, MAT.obsidian);
      sub.addBox(0, 0, cz, 0.24, 0.12, 0.12, MAT.cyanGlow);
    }
    barrel.merge(sub, 0, 0, 0, -0.48, 0, 0);

    return makeModel(
      'siege',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.92, faction: 'glassbone' }
    );
  }

  function buildGlassboneGunship() {
    // Anduril Fury / Stealth Forward-Swept Wing VTOL with glowing cyan vector thrusters
    const cy = 0.44;
    const body = new MeshBuilder();
    // Razor-sharp stealth fighter fuselage
    body.addPrism(0, cy, 0.06, 4, 0.24, 0.36, 1.56, {
      ...MAT.obsidian,
      axis: 'z',
      aspectX: 1.25,
      aspectZ: 0.62,
    });
    body.addBox(0, cy + 0.12, 0.1, 0.34, 0.12, 1.1, MAT.chalk);
    body.addBox(0, cy + 0.12, 0.64, 0.24, 0.09, 0.36, { ...MAT.cyanGlow, rot: [0.24, 0, 0] });
    // Iconic FORWARD-SWEPT stealth wings + glowing cyan vector thrusters
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.68, cy, 0.14, 0.92, 0.06, 0.34, { ...MAT.obsidian, rot: [0, -sx * 0.44, 0] });
      body.addBox(sx * 0.66, cy + 0.04, 0.24, 0.86, 0.04, 0.1, { ...MAT.faction1, rot: [0, -sx * 0.44, 0] });
      // Wing-root cyan vector lift thruster nacelles
      addHoverPad(body, sx * 0.46, cy - 0.04, -0.22, 0.22, 0.16, 0.56, MAT.chalk, MAT.cyanGlow);
      body.addBox(sx * 0.46, cy - 0.02, -0.52, 0.16, 0.1, 0.08, MAT.cyanGlow);
      // Canted stealth V-tail fins
      body.addBox(sx * 0.24, cy + 0.18, -0.68, 0.04, 0.32, 0.38, { ...MAT.chalk, rot: [-0.22, 0, -sx * 0.48] });
    }

    const turretPivot: Vec3Tuple = [0, cy - 0.16, 0.38];
    const turret = new MeshBuilder();
    turret.addPrism(0, -0.04, 0, 6, 0.11, 0.14, 0.12, MAT.obsidian);

    const barrelPivot: Vec3Tuple = [0, -0.06, 0.12];
    const barrel = new MeshBuilder();
    barrel.addBox(0, 0, 0.2, 0.055, 0.055, 0.4, MAT.chrome);
    barrel.addBox(0, -0.03, 0.22, 0.03, 0.03, 0.34, MAT.cyanGlow);

    const beaconPivot: Vec3Tuple = [0, cy + 0.22, -0.26];
    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.08, 0, 4, 0, 0.08, 0.14, MAT.cyanGlow);

    return makeModel(
      'gunship',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
        beacon: makePart(beacon, beaconPivot),
      },
      { radius: 0.78, faction: 'glassbone' }
    );
  }

  function buildGlassboneSwarmer() {
    // Sleek Levitating Stealth Flat-Deck Drone Mothership with glowing cyan VLS micro-drone honeycomb
    const body = new MeshBuilder();
    // Wide floating flat-deck carrier hull
    body.addPrism(0, 0.36, 0, 4, 0.86, 0.96, 0.26, { ...MAT.obsidian, aspectX: 0.95, aspectZ: 1.24 });
    body.addBeveledBox(0, 0.5, 0, 1.34, 0.12, 1.66, 0.04, MAT.chalk);
    // Side stealth flight-deck chevrons & glowing cyan maglev pads
    for (const sx of [-0.66, 0.66]) {
      body.addBox(sx, 0.48, 0, 0.12, 0.14, 1.48, MAT.faction1);
      addHoverPad(body, sx * 0.86, 0.18, 0.46, 0.32, 0.1, 0.52, MAT.obsidian, MAT.cyanGlow);
      addHoverPad(body, sx * 0.86, 0.18, -0.46, 0.32, 0.1, 0.52, MAT.obsidian, MAT.cyanGlow);
    }
    // Forward sleek sloped sensor bridge
    body.addBeveledBox(0, 0.64, 0.58, 0.78, 0.22, 0.38, 0.04, MAT.obsidian);
    body.addBox(0, 0.66, 0.77, 0.58, 0.08, 0.05, MAT.cyanGlow);

    // Flush glowing cyan vertical VLS micro-drone launch honeycomb deck
    const turretPivot: Vec3Tuple = [0, 0.56, -0.14];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.06, 0, 6, 0.52, 0.58, 0.12, MAT.obsidian);
    addHexCells(turret, 0, 0.16, 0, 0.105, 0.14, 0.24, MAT.chalk, MAT.cyanGlow, 0);

    // Forward holographic drone-control pylon beacon
    const beaconPivot: Vec3Tuple = [0, 0.76, 0.54];
    const beacon = new MeshBuilder();
    beacon.addBox(0, 0.1, 0, 0.08, 0.2, 0.08, MAT.chalk);
    beacon.addPrism(0, 0.26, 0, 4, 0, 0.12, 0.16, MAT.cyanGlow);

    return makeModel(
      'swarmer',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        beacon: makePart(beacon, beaconPivot),
      },
      { radius: 0.84, faction: 'glassbone' }
    );
  }

  function buildGlassboneEmpWalker() {
    // Sleek Inverted-Joint Prism-Stalker Strider with levitating glowing cyan halo-ring emitter
    const hipY = 0.94;
    const makeStealthLeg = (side: number) => {
      const leg = new MeshBuilder();
      // Digitigrade inverted-joint stealth leg
      leg.addCylinder(0, 0, 0, 0.09, 0.09, 0.16, 6, { ...MAT.obsidian, axis: 'x' });
      leg.addPipe(
        [
          [0, 0, 0],
          [side * 0.06, -0.32, -0.14],
        ],
        0.062,
        5,
        MAT.chalk
      );
      leg.addBox(side * 0.06, -0.32, -0.14, 0.11, 0.12, 0.14, MAT.faction1);
      leg.addPipe(
        [
          [side * 0.06, -0.32, -0.14],
          [side * 0.04, -0.68, 0.1],
        ],
        0.052,
        5,
        MAT.obsidian
      );
      leg.addPipe(
        [
          [side * 0.04, -0.68, 0.1],
          [side * 0.04, -hipY + 0.04, 0.02],
        ],
        0.044,
        5,
        MAT.chalk
      );
      leg.addBox(side * 0.04, -hipY + 0.04, 0.06, 0.16, 0.08, 0.28, MAT.obsidian);
      leg.addBox(side * 0.04, -hipY + 0.08, 0.14, 0.1, 0.03, 0.12, MAT.cyanGlow);
      return makePart(leg, [side * 0.36, hipY, 0]);
    };

    const body = new MeshBuilder();
    body.addPrism(0, hipY, 0, 4, 0.24, 0.3, 0.2, { ...MAT.obsidian, aspectX: 1.3, aspectZ: 0.85 });

    const turretPivot: Vec3Tuple = [0, 1.02, 0];
    const turret = new MeshBuilder();
    // Tall sleek blade-like stealth prism-stalker monolith torso
    turret.addPrism(0, 0.34, 0, 4, 0.22, 0.34, 0.64, { ...MAT.chalk, aspectX: 0.82, aspectZ: 1.22 });
    turret.addBox(0, 0.38, 0.26, 0.1, 0.44, 0.08, MAT.cyanGlow);
    // Swept stealth shoulder fins
    for (const sx of [-1, 1]) {
      turret.addBox(sx * 0.34, 0.4, -0.08, 0.22, 0.42, 0.14, { ...MAT.obsidian, rot: [0.18, 0, -sx * 0.28] });
      turret.addBox(sx * 0.42, 0.44, -0.08, 0.06, 0.36, 0.1, { ...MAT.faction1, rot: [0.18, 0, -sx * 0.28] });
    }
    turret.addPrism(0, 0.74, 0, 4, 0.04, 0.18, 0.22, MAT.obsidian);

    // Levitating glowing cyan halo-ring emitter floating around spire
    const ringPivot: Vec3Tuple = [0, 1.56, 0];
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.48, 10, 0.24, 0.075, 0.06, MAT.cyanGlow);

    return makeModel(
      'empwalker',
      {
        body: makePart(body),
        legL: makeStealthLeg(-1),
        legR: makeStealthLeg(1),
        turret: makePart(turret, turretPivot),
        ring: makePart(ring, ringPivot),
      },
      { radius: 0.8, faction: 'glassbone' }
    );
  }

  function buildGlassboneRailgun() {
    // Sleek Levitating Stealth Prism-Rail Dreadnought with split twin-prong magnetic rails & floating energy rings
    const body = new MeshBuilder();
    // Colossal sleek levitating diamond stealth dreadnought hull
    body.addPrism(0, 0.38, 0.02, 4, 0.84, 1.06, 0.36, { ...MAT.obsidian, aspectX: 0.92, aspectZ: 1.54 });
    body.addBeveledBox(0, 0.54, 0.08, 0.98, 0.16, 1.72, 0.05, MAT.chalk);
    body.addBox(0, 0.56, 0.94, 0.58, 0.07, 0.1, MAT.cyanGlow);
    // 4 wide cantilevered floating hover-wings with bright cyan maglev pods
    for (const sx of [-0.78, 0.78]) {
      body.addBox(sx * 0.88, 0.36, 0, 0.34, 0.16, 1.66, MAT.faction1);
      addHoverPad(body, sx, 0.18, 0.56, 0.32, 0.14, 0.64, MAT.obsidian, MAT.cyanGlow);
      addHoverPad(body, sx, 0.18, -0.56, 0.32, 0.14, 0.64, MAT.obsidian, MAT.cyanGlow);
    }

    const turretPivot: Vec3Tuple = [0, 0.62, -0.16];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.2, -0.06, 4, 0.42, 0.62, 0.36, { ...MAT.obsidian, aspectX: 1.06, aspectZ: 1.52 });
    turret.addBox(0, 0.34, -0.22, 0.52, 0.1, 0.72, MAT.chalk);
    turret.addBox(0, 0.36, 0.18, 0.36, 0.07, 0.14, MAT.cyanGlow);

    const barrelPivot: Vec3Tuple = [0, 0.18, 0.42];
    const barrel = new MeshBuilder();
    // Massive split twin-prong magnetic accelerator rails (1.60m long!)
    for (const bx of [-0.14, 0.14]) {
      barrel.addBox(bx, 0, 0.78, 0.08, 0.14, 1.56, MAT.chalk);
      barrel.addBox(bx, 0.08, 0.82, 0.05, 0.04, 1.44, MAT.cyanGlow);
      barrel.addBox(bx, -0.08, 0.82, 0.05, 0.04, 1.44, MAT.cyanSoft);
    }
    barrel.addBox(0, 0, 0.26, 0.38, 0.18, 0.2, MAT.obsidian);
    barrel.addBox(0, 0, 0.94, 0.34, 0.16, 0.1, MAT.faction1);

    // Floating energy ring encircling the rail breech (turret-local pivot)
    const ringPivot: Vec3Tuple = [0, 0.28, 0.38];
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.44, 8, 0.22, 0.06, 0.05, MAT.cyanGlow, 0.22, 0);

    const crystalPivot: Vec3Tuple = [0, 0.98, -0.54];
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.14, 0, 6, 0, 0.18, 0.28, MAT.cyanGlow);
    crystal.addPrism(0, -0.04, 0, 6, 0.18, 0, 0.12, MAT.cyanSoft);

    return makeModel(
      'railgun',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
        ring: makePart(ring, ringPivot, 'turret'),
        crystal: makePart(crystal, crystalPivot),
      },
      { radius: 0.88, faction: 'glassbone' }
    );
  }

  /* ==========================================================================
   * FACTION 3: CHITIN COVENANT (Bio-Cybernetic Exoskeleton / Insectoid & Vitrix Hive-Tech)
   * ========================================================================*/

  function buildChitinDroid() {
    // 6-Legged Bio-Cybernetic Mantis Stalker
    const hipY = 0.34;
    const body = new MeshBuilder();
    // Crouched thorax + segmented violet-armored mantis abdomen
    body.addBeveledBox(0, 0.38, 0.04, 0.3, 0.2, 0.46, 0.04, MAT.chitinDark);
    body.addPrism(0, 0.44, -0.34, 6, 0.12, 0.2, 0.46, { ...MAT.faction1, axis: 'z', rot: [0.2, 0, 0] });
    body.addBox(0, 0.5, -0.32, 0.08, 0.07, 0.34, { ...MAT.acidGlow, rot: [0.2, 0, 0] });
    // Iconic splayed scythe forelimbs poised forward!
    for (const sx of [-1, 1]) {
      body.addPipe(
        [
          [sx * 0.14, 0.38, 0.2],
          [sx * 0.32, 0.48, 0.4],
          [sx * 0.22, 0.28, 0.56],
        ],
        0.032,
        5,
        MAT.faction1
      );
      body.addBox(sx * 0.2, 0.24, 0.58, 0.04, 0.18, 0.07, { ...MAT.acidGlow, rot: [0.35, 0, 0] });
    }

    // 6 curved scuttling arachnid legs in alternating tripod gait
    const legL = new MeshBuilder();
    addSpiderLeg(legL, -0.15, 0.16, hipY, -0.26, 0.14, 0.1, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.032);
    addSpiderLeg(legL, 0.16, -0.02, hipY, 0.28, -0.02, 0.1, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.032);
    addSpiderLeg(legL, -0.15, -0.2, hipY, -0.26, -0.18, 0.1, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.032);

    const legR = new MeshBuilder();
    addSpiderLeg(legR, 0.15, 0.16, hipY, 0.26, 0.14, 0.1, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.032);
    addSpiderLeg(legR, -0.16, -0.02, hipY, -0.28, -0.02, 0.1, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.032);
    addSpiderLeg(legR, 0.15, -0.2, hipY, 0.26, -0.18, 0.1, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.032);

    const turretPivot: Vec3Tuple = [0, 0.46, 0.22];
    const turret = new MeshBuilder();
    // Triangular mantis head with glowing acid-chartreuse compound eyes
    turret.addPrism(0, 0.08, 0.04, 3, 0.14, 0.18, 0.18, { ...MAT.chitinShell, angleOffset: Math.PI * 0.5 });
    turret.addBox(-0.1, 0.1, 0.12, 0.07, 0.06, 0.07, MAT.acidGlow);
    turret.addBox(0.1, 0.1, 0.12, 0.07, 0.06, 0.07, MAT.acidGlow);

    const barrelPivot: Vec3Tuple = [0, 0.04, 0.16];
    const barrel = new MeshBuilder();
    // Glowing acid-chartreuse plasma spinneret
    barrel.addCone(0, 0, 0.14, 0.055, 0.24, 5, { ...MAT.acidGlow, axis: 'z' });

    return makeModel(
      'droid',
      {
        body: makePart(body),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.35, faction: 'chitin' }
    );
  }

  function buildChitinRocket() {
    // Armored Scorpion-Tail Bio-Mortar Crawler
    const hipY = 0.3;
    const body = new MeshBuilder();
    // Wide armored segmented scorpion carapace
    body.addPrism(0, 0.36, 0.02, 6, 0.28, 0.36, 0.24, { ...MAT.chitinDark, aspectX: 1.05, aspectZ: 1.24 });
    addBioSpine(body, 0, 0.48, -0.24, 0.24, 3, 0.38, 0.1, MAT.faction1, MAT.faction2);
    // Twin forward scorpion pincer claws
    for (const sx of [-1, 1]) {
      body.addPipe(
        [
          [sx * 0.22, 0.34, 0.28],
          [sx * 0.34, 0.34, 0.48],
          [sx * 0.2, 0.34, 0.6],
        ],
        0.042,
        5,
        MAT.chitinShell
      );
      body.addBox(sx * 0.16, 0.34, 0.62, 0.06, 0.08, 0.12, MAT.acidGlow);
    }

    const legL = new MeshBuilder();
    addSpiderLeg(legL, -0.28, 0.2, hipY, -0.24, 0.14, 0.09, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.034);
    addSpiderLeg(legL, 0.3, 0.0, hipY, 0.26, 0.0, 0.09, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.034);
    addSpiderLeg(legL, -0.28, -0.2, hipY, -0.24, -0.14, 0.09, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.034);

    const legR = new MeshBuilder();
    addSpiderLeg(legR, 0.28, 0.2, hipY, 0.24, 0.14, 0.09, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.034);
    addSpiderLeg(legR, -0.3, 0.0, hipY, -0.26, 0.0, 0.09, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.034);
    addSpiderLeg(legR, 0.28, -0.2, hipY, 0.24, -0.14, 0.09, MAT.chitinShell, MAT.chitinDark, MAT.faction2, 0.034);

    // Arched overhead segmented scorpion tail!
    const turretPivot: Vec3Tuple = [0, 0.46, -0.18];
    const turret = new MeshBuilder();
    turret.addPipe(
      [
        [0, 0, 0],
        [0, 0.28, -0.16],
        [0, 0.54, 0.04],
        [0, 0.52, 0.3],
      ],
      0.085,
      6,
      MAT.chitinShell
    );
    turret.addBox(0, 0.28, -0.16, 0.18, 0.14, 0.16, MAT.faction1);
    turret.addBox(0, 0.54, 0.04, 0.2, 0.14, 0.18, MAT.faction1);

    // Glowing acid-violet spore-salvo stinger bulb pointing forward over head
    const barrelPivot: Vec3Tuple = [0, 0.5, 0.32];
    const barrel = new MeshBuilder();
    barrel.addPrism(0, 0, 0.06, 6, 0.09, 0.13, 0.2, { ...MAT.violetGlow, axis: 'z' });
    barrel.addCone(0, 0, 0.22, 0.08, 0.18, 6, { ...MAT.acidGlow, axis: 'z' });

    return makeModel(
      'rocket',
      {
        body: makePart(body),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.38, faction: 'chitin' }
    );
  }

  function buildChitinEngineer() {
    // Hovering Bio-Symbiont Weaver Mite with glowing chartreuse bio-mend tendrils & dorsal crystal sac
    const cy = 0.54;
    const body = new MeshBuilder();
    // Ribbed chitinous tear-drop floating carapace
    body.addPrism(0, cy, 0.02, 6, 0.22, 0.3, 0.26, { ...MAT.chitinShell, aspectX: 0.96, aspectZ: 1.32 });
    body.addPrism(0, cy - 0.14, 0.02, 6, 0.26, 0.12, 0.14, { ...MAT.chitinDark, aspectX: 0.92, aspectZ: 1.24 });
    body.addBox(0, cy + 0.04, 0.36, 0.18, 0.08, 0.08, MAT.acidGlow);
    // 4 dangling glowing chartreuse bio-mend tendrils underneath
    for (const [tx, tz] of [
      [-0.14, 0.16],
      [0.14, 0.16],
      [-0.14, -0.14],
      [0.14, -0.14],
    ]) {
      body.addPipe(
        [
          [tx, cy - 0.14, tz],
          [tx * 1.35, cy - 0.3, tz * 1.25],
          [tx * 0.9, cy - 0.4, tz + 0.08],
        ],
        0.024,
        5,
        MAT.acidGlow
      );
    }

    const ringPivot: Vec3Tuple = [0, cy, 0];
    const ring = new MeshBuilder();
    // Orbiting bio-luminous weaver filaments
    addHoloRing(ring, 0.42, 6, 0.16, 0.05, 0.05, MAT.violetGlow, 0.24, -0.18);

    const crystalPivot: Vec3Tuple = [0, cy + 0.14, -0.06];
    const crystal = new MeshBuilder();
    addCrystalSpire(crystal, 0, 0, 0, 0.13, 0.32, MAT.violetSoft, MAT.acidGlow, [-0.18, 0.2, 0]);
    addCrystalSpire(crystal, -0.1, 0, -0.04, 0.08, 0.2, MAT.violetSoft, MAT.violetGlow, [-0.25, 0.6, 0.24]);
    addCrystalSpire(crystal, 0.1, 0, -0.04, 0.08, 0.2, MAT.violetSoft, MAT.violetGlow, [-0.25, -0.6, -0.24]);

    return makeModel(
      'engineer',
      {
        body: makePart(body),
        ring: makePart(ring, ringPivot),
        crystal: makePart(crystal, crystalPivot),
      },
      { radius: 0.38, faction: 'chitin' }
    );
  }

  function buildChitinPurge() {
    // Horned Vitrix-Siphon Ravager Beetle with twin curved mandibles & glowing chartreuse-violet bio-acid sac
    const body = new MeshBuilder();
    // Massive low-slung heavy-armored biomechanical beetle carapace
    body.addPrism(0, 0.36, 0.0, 6, 0.42, 0.52, 0.38, { ...MAT.chitinDark, aspectX: 1.02, aspectZ: 1.26 });
    body.addBox(-0.26, 0.48, -0.08, 0.24, 0.16, 0.72, { ...MAT.faction1, rot: [0, 0, 0.22] });
    body.addBox(0.26, 0.48, -0.08, 0.24, 0.16, 0.72, { ...MAT.faction1, rot: [0, 0, -0.22] });
    // 6 stout armored beetle legs firmly planted on Y = 0
    for (const sx of [-1, 1]) {
      for (const lz of [-0.3, 0.0, 0.3]) {
        body.addPipe(
          [
            [sx * 0.4, 0.26, lz],
            [sx * 0.56, 0.14, lz * 1.08],
            [sx * 0.52, 0.02, lz * 1.12],
          ],
          0.045,
          5,
          MAT.chitinShell
        );
      }
      // Twin massive curved forward beetle mandibles
      body.addPipe(
        [
          [sx * 0.22, 0.32, 0.48],
          [sx * 0.32, 0.36, 0.72],
          [sx * 0.12, 0.42, 0.86],
        ],
        0.052,
        5,
        MAT.chitinBone
      );
    }

    const turretPivot: Vec3Tuple = [0, 0.52, 0.14];
    const turret = new MeshBuilder();
    // Horned beetle crest head
    turret.addPrism(0, 0.12, 0, 5, 0.2, 0.28, 0.22, MAT.chitinShell);
    turret.addCone(0, 0.26, 0.18, 0.07, 0.32, 5, { ...MAT.faction2, rot: [0.68, 0, 0] });
    turret.addBox(0, 0.12, 0.24, 0.22, 0.06, 0.06, MAT.acidGlow);

    const barrelPivot: Vec3Tuple = [0, 0.08, 0.22];
    const barrel = new MeshBuilder();
    for (const bx of [-0.1, 0.1]) {
      barrel.addCone(bx, 0, 0.18, 0.048, 0.32, 5, { ...MAT.acidGlow, axis: 'z' });
    }

    // Glowing chartreuse-violet pressurized bio-acid sac on rear carapace
    const crystalPivot: Vec3Tuple = [0, 0.54, -0.32];
    const crystal = new MeshBuilder();
    addCrystalSpire(crystal, 0, 0, 0, 0.2, 0.42, MAT.violetGlow, MAT.acidGlow, [-0.32, 0, 0]);
    addCrystalSpire(crystal, -0.14, 0, -0.06, 0.12, 0.28, MAT.acidMid, MAT.acidGlow, [-0.36, 0.5, 0.25]);
    addCrystalSpire(crystal, 0.14, 0, -0.06, 0.12, 0.28, MAT.acidMid, MAT.acidGlow, [-0.36, -0.5, -0.25]);

    return makeModel(
      'purge',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
        crystal: makePart(crystal, crystalPivot),
      },
      { radius: 0.4, faction: 'chitin' }
    );
  }

  function buildChitinHarvester() {
    // Armored Biomechanical Millipede-Beetle with curved Vitrix mandibles & glowing dorsal crystal sacs
    const body = new MeshBuilder();
    // 4 heavy overlapping armored millipede carapace segments along Z
    const segZ = [0.6, 0.2, -0.22, -0.64];
    for (let i = 0; i < segZ.length; i++) {
      const z = segZ[i];
      const w = i === 0 ? 0.54 : i === 3 ? 0.48 : 0.62;
      body.addPrism(0, 0.4, z, 6, w * 0.82, w, 0.42, { ...MAT.chitinDark, aspectX: 1.08, aspectZ: 0.72 });
      body.addBox(0, 0.62, z, w * 1.12, 0.1, 0.28, MAT.faction1);
      // Paired stubby millipede legs touching Y = 0
      for (const sx of [-1, 1]) {
        body.addPipe(
          [
            [sx * (w * 0.82), 0.28, z],
            [sx * (w * 1.18), 0.16, z],
            [sx * (w * 1.12), 0.02, z],
          ],
          0.05,
          5,
          MAT.chitinShell
        );
      }
    }
    // Glowing compound eyes on front head segment
    body.addBox(-0.24, 0.46, 0.9, 0.14, 0.09, 0.08, MAT.acidGlow);
    body.addBox(0.24, 0.46, 0.9, 0.14, 0.09, 0.08, MAT.acidGlow);
    // Ribbed dorsal crystal-cradle arches on rear half
    for (const rz of [-0.14, -0.44, -0.74]) {
      body.addBox(-0.46, 0.72, rz, 0.08, 0.3, 0.12, { ...MAT.chitinBone, rot: [0, 0, -0.26] });
      body.addBox(0.46, 0.72, rz, 0.08, 0.3, 0.12, { ...MAT.chitinBone, rot: [0, 0, 0.26] });
    }

    // Twin huge curved Vitrix-harvesting beetle mandibles (animated scoop!)
    const scoopPivot: Vec3Tuple = [0, 0.32, 0.78];
    const scoop = new MeshBuilder();
    for (const sx of [-1, 1]) {
      scoop.addPipe(
        [
          [sx * 0.36, 0.02, 0.02],
          [sx * 0.56, -0.02, 0.32],
          [sx * 0.28, -0.04, 0.62],
        ],
        0.075,
        5,
        MAT.chitinBone
      );
      scoop.addCone(sx * 0.2, -0.04, 0.68, 0.065, 0.18, 4, { ...MAT.acidGlow, rot: [Math.PI * 0.5, -sx * 0.5, 0] });
    }

    // Glowing dorsal Vitrix crystal sacs growing out of carapace back
    const cargoPivot: Vec3Tuple = [0, 0.56, -0.44];
    const cargo = new MeshBuilder();
    addCrystalSpire(cargo, 0, 0, 0, 0.22, 0.62, MAT.greenMid, MAT.greenGlow, [-0.1, 0, 0]);
    addCrystalSpire(cargo, -0.22, 0, 0.16, 0.15, 0.46, MAT.violetSoft, MAT.greenGlow, [0.12, 0.8, 0.16]);
    addCrystalSpire(cargo, 0.22, 0, 0.14, 0.15, 0.46, MAT.violetSoft, MAT.greenGlow, [0.12, -0.8, -0.16]);
    addCrystalSpire(cargo, 0, 0, -0.22, 0.16, 0.5, MAT.greenMid, MAT.greenGlow, [-0.22, 1.5, 0]);

    return makeModel(
      'harvester',
      {
        body: makePart(body),
        scoop: makePart(scoop, scoopPivot),
        cargo: makePart(cargo, cargoPivot),
      },
      { radius: 0.9, faction: 'chitin' }
    );
  }

  function buildChitinMcv() {
    // Colossal Biomechanical Queen-Walker Carrier with folded brood spire & glowing core
    const body = new MeshBuilder();
    const legZs = [0.68, 0.0, -0.68];
    for (let i = 0; i < legZs.length; i++) {
      for (const sx of [-1, 1]) {
        body.addPipe(
          [
            [sx * 0.56, 0.52, legZs[i]],
            [sx * 0.98, 0.36, legZs[i]],
            [sx * 0.94, 0.02, legZs[i]],
          ],
          0.085,
          5,
          MAT.chitinBone
        );
      }
    }
    body.addPrism(0, 0.64, 0, 6, 0.78, 1.12, 0.62, { ...MAT.chitinDark, aspectX: 1.02, aspectZ: 1.48 });
    body.addPrism(0, 1.02, -0.22, 6, 0.54, 0.74, 0.44, MAT.chitinShell);
    addCrystalSpire(body, 0, 1.24, -0.26, 0.26, 0.56, MAT.violetSoft, MAT.acidGlow, [-0.12, 0.3, 0]);
    body.addBox(0, 0.74, 0.98, 0.68, 0.14, 0.1, MAT.acidGlow);
    body.addBox(0, 1.04, 0.44, 0.72, 0.16, 0.48, MAT.faction1);
    return makeModel('mcv', { body: makePart(body) }, { radius: 1.05, faction: 'chitin' });
  }

  function buildChitinScout() {
    // Sleek Leaping Cyber-Locust Skimmer with swept carapace wings
    const body = new MeshBuilder();
    // Sleek aerodynamic locust thorax & tapered segmented tail
    body.addPrism(0, 0.42, 0.06, 6, 0.22, 0.28, 1.08, { ...MAT.chitinDark, axis: 'z', aspectX: 1.15, aspectZ: 0.82 });
    body.addPrism(0, 0.36, -0.68, 5, 0.08, 0.22, 0.46, { ...MAT.chitinShell, axis: 'z', rot: [-0.14, 0, 0] });
    addBioSpine(body, 0, 0.56, -0.32, 0.26, 3, 0.28, 0.09, MAT.chitinShell, MAT.violetGlow);
    // Swept-back armored carapace wings with glowing acid wing-veins!
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.44, 0.5, -0.14, 0.46, 0.06, 0.92, { ...MAT.faction1, rot: [0.1, sx * 0.34, -sx * 0.22] });
      body.addBox(sx * 0.46, 0.53, -0.12, 0.1, 0.04, 0.78, { ...MAT.acidGlow, rot: [0.1, sx * 0.34, -sx * 0.22] });
      // Folded spring-loaded locust hind-leap legs tucked along flanks
      body.addPipe(
        [
          [sx * 0.24, 0.36, -0.1],
          [sx * 0.48, 0.54, -0.44],
          [sx * 0.38, 0.14, -0.02],
        ],
        0.042,
        5,
        MAT.chitinBone
      );
      body.addBox(sx * 0.38, 0.14, 0.06, 0.07, 0.07, 0.18, MAT.chitinDark);
    }

    const turretPivot: Vec3Tuple = [0, 0.48, 0.48];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.06, 0.04, 5, 0.16, 0.2, 0.22, { ...MAT.chitinShell, axis: 'z' });
    turret.addBox(-0.12, 0.08, 0.12, 0.07, 0.07, 0.08, MAT.acidGlow);
    turret.addBox(0.12, 0.08, 0.12, 0.07, 0.07, 0.08, MAT.acidGlow);

    const barrelPivot: Vec3Tuple = [0, 0.02, 0.16];
    const barrel = new MeshBuilder();
    barrel.addCone(0, 0, 0.2, 0.055, 0.38, 5, { ...MAT.acidGlow, axis: 'z' });

    return makeModel(
      'scout',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.62, faction: 'chitin' }
    );
  }

  function buildChitinFlamer() {
    // Bloated Armored Acid-Spitter Crawler with twin dorsal spore vents
    const body = new MeshBuilder();
    // Broad armored low-slung crawler carapace
    body.addPrism(0, 0.38, 0.12, 6, 0.52, 0.64, 0.4, { ...MAT.chitinDark, aspectX: 1.06, aspectZ: 1.14 });
    // Bloated glowing chartreuse/violet rear acid sac abdomen
    body.addPrism(0, 0.48, -0.56, 7, 0.34, 0.46, 0.64, { ...MAT.acidMid, axis: 'z', rot: [-0.14, 0, 0] });
    body.addPrism(0, 0.52, -0.56, 7, 0.24, 0.32, 0.48, { ...MAT.acidGlow, axis: 'z', rot: [-0.14, 0, 0] });
    // Armored carapace straps wrapping the bloated sac
    body.addBox(0, 0.66, -0.5, 0.52, 0.1, 0.16, MAT.faction1);
    body.addBox(0, 0.58, -0.74, 0.44, 0.1, 0.14, MAT.faction1);
    // Twin dorsal glowing spore vents puffing upward on shoulders
    for (const sx of [-0.36, 0.36]) {
      body.addCylinder(sx, 0.68, -0.1, 0.12, 0.15, 0.24, 6, MAT.chitinShell);
      body.addCylinder(sx, 0.8, -0.1, 0.09, 0.09, 0.06, 6, MAT.violetGlow);
      // 3 stout crawler legs per side
      for (const lz of [-0.34, 0.04, 0.42]) {
        body.addPipe(
          [
            [sx * 1.32, 0.26, lz],
            [sx * 1.92, 0.14, lz * 1.04],
            [sx * 1.84, 0.02, lz * 1.08],
          ],
          0.055,
          5,
          MAT.chitinShell
        );
      }
    }

    const turretPivot: Vec3Tuple = [0, 0.54, 0.24];
    const turret = new MeshBuilder();
    // Hooded bio-cobra cowl
    turret.addPrism(0, 0.14, 0, 5, 0.24, 0.36, 0.28, { ...MAT.faction1, aspectX: 1.15, aspectZ: 1.1 });
    turret.addBox(0, 0.16, 0.28, 0.28, 0.08, 0.08, MAT.violetGlow);

    const barrelPivot: Vec3Tuple = [0, 0.08, 0.28];
    const barrel = new MeshBuilder();
    // Wide twin-jaw acid-projector maw
    barrel.addBox(-0.14, 0.02, 0.2, 0.08, 0.12, 0.4, MAT.chitinBone);
    barrel.addBox(0.14, 0.02, 0.2, 0.08, 0.12, 0.4, MAT.chitinBone);
    barrel.addCylinder(0, 0.02, 0.24, 0.09, 0.11, 0.32, 6, { ...MAT.acidGlow, axis: 'z' });

    return makeModel(
      'flamer',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.76, faction: 'chitin' }
    );
  }

  function buildChitinTank() {
    // Armored Bio-Crab Assault Strider (4 heavy mechanical-chitin legs, ribbed carapace dome, pulsing plasma cannon)
    const hipY = 0.44;
    const body = new MeshBuilder();
    // Heavy broad ribbed chitin crab carapace
    body.addPrism(0, 0.52, -0.02, 6, 0.54, 0.68, 0.36, { ...MAT.chitinDark, aspectX: 1.14, aspectZ: 1.16 });
    body.addBox(0, 0.5, 0.64, 0.68, 0.18, 0.14, { ...MAT.faction1, rot: [0.32, 0, 0] });
    body.addBox(-0.22, 0.52, 0.72, 0.12, 0.07, 0.06, MAT.acidGlow);
    body.addBox(0.22, 0.52, 0.72, 0.12, 0.07, 0.06, MAT.acidGlow);
    // Flanking heavy crab-shield plates
    body.addBox(-0.62, 0.54, 0.04, 0.14, 0.24, 0.76, MAT.chitinShell);
    body.addBox(0.62, 0.54, 0.04, 0.14, 0.24, 0.76, MAT.chitinShell);

    // 4 massive heavy mechanical-chitin crab legs in diagonal alternating gait
    const legL = new MeshBuilder();
    addSpiderLeg(legL, -0.46, 0.34, hipY, -0.34, 0.24, 0.18, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.072);
    addSpiderLeg(legL, 0.46, -0.34, hipY, 0.34, -0.24, 0.18, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.072);

    const legR = new MeshBuilder();
    addSpiderLeg(legR, 0.46, 0.34, hipY, 0.34, 0.24, 0.18, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.072);
    addSpiderLeg(legR, -0.46, -0.34, hipY, -0.34, -0.24, 0.18, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.072);

    const turretPivot: Vec3Tuple = [0, 0.7, -0.02];
    const turret = new MeshBuilder();
    // Ribbed armored carapace dome with glowing violet ridge spines
    turret.addPrism(0, 0.16, -0.04, 6, 0.36, 0.52, 0.3, { ...MAT.faction1, aspectX: 1.08, aspectZ: 1.24 });
    addBioSpine(turret, 0, 0.3, -0.36, 0.18, 3, 0.42, 0.1, MAT.chitinShell, MAT.violetGlow);

    // Pulsing bio-plasma cannon framed by curved chitin pincer rails
    const barrelPivot: Vec3Tuple = [0, 0.14, 0.38];
    const barrel = new MeshBuilder();
    barrel.addCylinder(0, 0, 0.36, 0.085, 0.11, 0.72, 7, { ...MAT.chitinDark, axis: 'z' });
    barrel.addCylinder(0, 0, 0.76, 0.075, 0.09, 0.22, 7, { ...MAT.violetGlow, axis: 'z' });
    for (const bx of [-0.14, 0.14]) {
      barrel.addPipe(
        [
          [bx, 0, 0.06],
          [bx * 1.25, 0, 0.48],
          [bx * 0.85, 0, 0.88],
        ],
        0.04,
        5,
        MAT.chitinBone
      );
    }

    return makeModel(
      'tank',
      {
        body: makePart(body),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.8, faction: 'chitin' }
    );
  }

  function buildChitinSiege() {
    // Towering Bio-Plasma Mortar-Arachnid with vertical glowing spore-cannon spire
    const hipY = 0.72;
    const body = new MeshBuilder();
    // Elevated armored spider-fortress abdomen
    body.addPrism(0, hipY + 0.04, 0, 6, 0.48, 0.58, 0.36, { ...MAT.chitinDark, aspectX: 1.06, aspectZ: 1.18 });
    body.addBox(0, hipY + 0.06, 0.52, 0.42, 0.14, 0.12, MAT.acidGlow);

    // 4 towering splayed heavy arachnid siege legs touching Y = 0
    const legL = new MeshBuilder();
    addSpiderLeg(legL, -0.4, 0.32, hipY, -0.44, 0.36, 0.26, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.078);
    addSpiderLeg(legL, 0.4, -0.32, hipY, 0.44, -0.36, 0.26, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.078);

    const legR = new MeshBuilder();
    addSpiderLeg(legR, 0.4, 0.32, hipY, 0.44, 0.36, 0.26, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.078);
    addSpiderLeg(legR, -0.4, -0.32, hipY, -0.44, -0.36, 0.26, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.078);

    const turretPivot: Vec3Tuple = [0, hipY + 0.22, -0.04];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.16, 0, 6, 0.42, 0.52, 0.3, MAT.chitinShell);
    // Flanking glowing pressure sacs
    for (const sx of [-0.4, 0.4]) {
      turret.addPrism(sx, 0.22, -0.06, 6, 0.14, 0.18, 0.28, MAT.violetGlow);
    }

    // Vertical-angled glowing spore-cannon spire
    const barrelPivot: Vec3Tuple = [0, 0.26, 0.06];
    const barrel = new MeshBuilder();
    const sub = new MeshBuilder();
    sub.addCylinder(0, 0, 0.44, 0.16, 0.24, 0.88, 7, { ...MAT.faction1, axis: 'z' });
    sub.addCylinder(0, 0, 0.36, 0.24, 0.24, 0.1, 7, { ...MAT.chitinBone, axis: 'z' });
    sub.addCylinder(0, 0, 0.66, 0.2, 0.2, 0.1, 7, { ...MAT.chitinBone, axis: 'z' });
    sub.addCylinder(0, 0, 0.92, 0.15, 0.16, 0.16, 7, { ...MAT.acidGlow, axis: 'z' });
    barrel.merge(sub, 0, 0, 0, -0.62, 0, 0);

    return makeModel(
      'siege',
      {
        body: makePart(body),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
      },
      { radius: 0.92, faction: 'chitin' }
    );
  }

  function buildChitinGunship() {
    // Winged Biomechanical Cyber-Wasp Gunship with twin translucent energy-vein wings & underslung acid stinger
    const cy = 0.44;
    const body = new MeshBuilder();
    // Segmented armored wasp thorax & curved stinger tail
    body.addPrism(0, cy + 0.04, 0.18, 6, 0.24, 0.3, 0.82, {
      ...MAT.chitinDark,
      axis: 'z',
      aspectX: 1.05,
      aspectZ: 0.92,
    });
    body.addPrism(0, cy - 0.02, -0.52, 6, 0.14, 0.28, 0.72, { ...MAT.faction1, axis: 'z', rot: [-0.22, 0, 0] });
    body.addBox(0, cy + 0.04, -0.54, 0.18, 0.08, 0.44, { ...MAT.acidGlow, rot: [-0.22, 0, 0] });
    // Glowing compound wasp eyes
    body.addBox(-0.16, cy + 0.06, 0.62, 0.12, 0.11, 0.12, MAT.acidGlow);
    body.addBox(0.16, cy + 0.06, 0.62, 0.12, 0.11, 0.12, MAT.acidGlow);
    // Twin sweeping energy-vein insect wings (forewings + hindwings + ventral bio-thrusters!)
    for (const sx of [-1, 1]) {
      // Forewing chitin leading spar + glowing violet/acid energy membrane + cross vein
      body.addBox(sx * 0.66, cy + 0.14, 0.14, 0.96, 0.05, 0.12, { ...MAT.chitinBone, rot: [0, sx * 0.28, sx * 0.16] });
      body.addBox(sx * 0.68, cy + 0.12, 0.0, 0.88, 0.03, 0.3, { ...MAT.violetGlow, rot: [0, sx * 0.28, sx * 0.16] });
      body.addBox(sx * 0.6, cy + 0.15, -0.02, 0.74, 0.03, 0.06, { ...MAT.faction1, rot: [0, sx * 0.28, sx * 0.16] });
      // Secondary rear wasp winglet
      body.addBox(sx * 0.52, cy + 0.08, -0.26, 0.66, 0.03, 0.2, { ...MAT.acidGlow, rot: [0, sx * 0.46, sx * 0.08] });
      // Ventral bio-thruster sac pods
      body.addPrism(sx * 0.26, cy - 0.06, -0.1, 6, 0.1, 0.12, 0.36, { ...MAT.chitinShell, axis: 'z' });
      body.addBox(sx * 0.26, cy - 0.08, -0.3, 0.12, 0.1, 0.08, MAT.violetGlow);
    }

    const turretPivot: Vec3Tuple = [0, cy - 0.18, 0.34];
    const turret = new MeshBuilder();
    turret.addPrism(0, -0.04, 0, 5, 0.12, 0.15, 0.14, MAT.chitinShell);

    const barrelPivot: Vec3Tuple = [0, -0.06, 0.12];
    const barrel = new MeshBuilder();
    barrel.addCone(0, 0, 0.2, 0.065, 0.38, 6, { ...MAT.acidGlow, axis: 'z' });

    const beaconPivot: Vec3Tuple = [0, cy + 0.24, -0.14];
    const beacon = new MeshBuilder();
    addCrystalSpire(beacon, 0, 0, 0, 0.09, 0.22, MAT.violetGlow, MAT.acidGlow);

    return makeModel(
      'gunship',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
        beacon: makePart(beacon, beaconPivot),
      },
      { radius: 0.78, faction: 'chitin' }
    );
  }

  function buildChitinSwarmer() {
    // Pulsing Bio-Carapace Brood Carrier with glowing violet/chartreuse hexagonal brood-chambers on its back
    const body = new MeshBuilder();
    // Wide armored hovering/skimming bio-beetle brood hull
    body.addPrism(0, 0.38, 0, 6, 0.72, 0.84, 0.4, { ...MAT.chitinDark, aspectX: 1.02, aspectZ: 1.24 });
    body.addPrism(0, 0.16, 0, 6, 0.62, 0.44, 0.16, { ...MAT.violetSoft, aspectX: 0.96, aspectZ: 1.18 });
    // Ribbed armored flanking exoskeleton mandibles & front ram-horns
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.72, 0.42, 0.04, 0.16, 0.26, 1.14, MAT.faction1);
      body.addPipe(
        [
          [sx * 0.46, 0.38, 0.68],
          [sx * 0.56, 0.44, 0.96],
          [sx * 0.28, 0.52, 1.08],
        ],
        0.06,
        5,
        MAT.chitinBone
      );
    }
    body.addBox(0, 0.42, 0.9, 0.44, 0.1, 0.08, MAT.acidGlow);

    // Pulsing hexagonal brood-chamber honeycomb on back (7 glowing violet/acid brood cells!)
    const turretPivot: Vec3Tuple = [0, 0.58, -0.06];
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.06, 0, 6, 0.56, 0.64, 0.14, MAT.chitinShell);
    addHexCells(turret, 0, 0.18, 0, 0.115, 0.18, 0.26, MAT.faction1, MAT.acidGlow, 0);

    // Forward pheromone-relay crest horn
    const beaconPivot: Vec3Tuple = [0, 0.66, 0.56];
    const beacon = new MeshBuilder();
    addCrystalSpire(beacon, 0, 0, 0, 0.09, 0.28, MAT.violetGlow, MAT.acidGlow, [0.24, 0, 0]);

    // Pulsing rear hive-queen Vitrix crystal spire
    const crystalPivot: Vec3Tuple = [0, 0.72, -0.58];
    const crystal = new MeshBuilder();
    addCrystalSpire(crystal, 0, 0, 0, 0.14, 0.44, MAT.violetSoft, MAT.violetGlow, [-0.26, 0, 0]);

    return makeModel(
      'swarmer',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        beacon: makePart(beacon, beaconPivot),
        crystal: makePart(crystal, crystalPivot),
      },
      { radius: 0.84, faction: 'chitin' }
    );
  }

  function buildChitinEmpWalker() {
    // Towering 4-Legged Bio-Spire Conductor with pulsing violet crystal arc-crown
    const hipY = 0.86;
    const body = new MeshBuilder();
    // Armored bio-pelvis & tall ribbed thorax
    body.addPrism(0, hipY + 0.12, 0, 6, 0.3, 0.38, 0.38, MAT.chitinDark);
    body.addBox(0, hipY + 0.14, 0.3, 0.14, 0.26, 0.08, MAT.acidGlow);

    // 4 tall slender chitinous stalker legs touching Y = 0
    const legL = new MeshBuilder();
    addSpiderLeg(legL, -0.26, 0.22, hipY, -0.36, 0.28, 0.24, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.056);
    addSpiderLeg(legL, 0.26, -0.22, hipY, 0.36, -0.28, 0.24, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.056);

    const legR = new MeshBuilder();
    addSpiderLeg(legR, 0.26, 0.22, hipY, 0.36, 0.28, 0.24, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.056);
    addSpiderLeg(legR, -0.26, -0.22, hipY, -0.36, -0.28, 0.24, MAT.faction1, MAT.chitinDark, MAT.chitinBone, 0.056);

    const turretPivot: Vec3Tuple = [0, hipY + 0.28, 0];
    const turret = new MeshBuilder();
    // Towering Bio-Spire Conductor crown with 4 arched ribbed conductor prongs
    turret.addPrism(0, 0.28, 0, 6, 0.16, 0.28, 0.56, MAT.chitinShell);
    addCrystalSpire(turret, 0, 0.52, 0, 0.16, 0.42, MAT.violetGlow, MAT.acidGlow);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      turret.addPipe(
        [
          [ca * 0.22, 0.14, sa * 0.22],
          [ca * 0.42, 0.48, sa * 0.42],
          [ca * 0.26, 0.78, sa * 0.26],
        ],
        0.042,
        5,
        MAT.faction1
      );
    }

    const ringPivot: Vec3Tuple = [0, hipY + 0.84, 0];
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.46, 8, 0.2, 0.08, 0.06, MAT.violetGlow);

    return makeModel(
      'empwalker',
      {
        body: makePart(body),
        legL: makePart(legL, [0, hipY, 0]),
        legR: makePart(legR, [0, hipY, 0]),
        turret: makePart(turret, turretPivot),
        ring: makePart(ring, ringPivot),
      },
      { radius: 0.8, faction: 'chitin' }
    );
  }

  function buildChitinRailgun() {
    // Colossal Apex Leviathan Bio-Titan with armored multi-ribbed carapace, glowing crystal spine & massive bio-rail maw
    const body = new MeshBuilder();
    // Colossal multi-ribbed Leviathan hull gripping Y = 0 on 6 heavy titan legs
    body.addPrism(0, 0.46, 0.0, 6, 0.78, 0.94, 0.54, { ...MAT.chitinDark, aspectX: 0.96, aspectZ: 1.38 });
    addBioSpine(body, 0, 0.72, -0.78, 0.52, 4, 0.92, 0.16, MAT.faction1, MAT.acidGlow);
    for (const sx of [-1, 1]) {
      // 3 massive titan legs per side anchored cleanly to Y = 0
      for (const lz of [-0.62, 0.02, 0.64]) {
        body.addPipe(
          [
            [sx * 0.66, 0.36, lz],
            [sx * 0.96, 0.2, lz * 1.04],
            [sx * 0.92, 0.03, lz * 1.08],
          ],
          0.08,
          5,
          MAT.chitinShell
        );
      }
      // Glowing flank bio-furnace vents
      body.addBox(sx * 0.76, 0.5, 0.02, 0.08, 0.14, 1.18, MAT.acidGlow);
      // Huge forward armor mandibles
      body.addPipe(
        [
          [sx * 0.48, 0.4, 0.84],
          [sx * 0.6, 0.42, 1.16],
          [sx * 0.36, 0.48, 1.28],
        ],
        0.075,
        5,
        MAT.chitinBone
      );
    }

    const turretPivot: Vec3Tuple = [0, 0.76, -0.1];
    const turret = new MeshBuilder();
    // Horned Leviathan carapace head/crest
    turret.addPrism(0, 0.2, -0.06, 6, 0.44, 0.64, 0.38, { ...MAT.faction1, aspectX: 1.08, aspectZ: 1.36 });
    turret.addBox(-0.26, 0.22, 0.48, 0.16, 0.1, 0.1, MAT.acidGlow);
    turret.addBox(0.26, 0.22, 0.48, 0.16, 0.1, 0.1, MAT.acidGlow);

    // Massive split chitinous bio-rail maw (1.58m long!)
    const barrelPivot: Vec3Tuple = [0, 0.16, 0.44];
    const barrel = new MeshBuilder();
    for (const bx of [-0.16, 0.16]) {
      barrel.addBox(bx, 0, 0.74, 0.095, 0.18, 1.48, MAT.chitinBone);
      barrel.addBox(bx * 1.16, 0, 0.78, 0.055, 0.1, 1.34, MAT.faction1);
    }
    // Blinding channeled bio-rail core beam inside the maw
    barrel.addBox(0, 0, 0.74, 0.1, 0.09, 1.42, MAT.acidGlow);
    for (const cz of [0.28, 0.82, 1.28]) {
      barrel.addBox(0, 0, cz, 0.4, 0.22, 0.1, MAT.chitinDark);
    }

    // Towering glowing dorsal Vitrix crystal spine crown
    const crystalPivot: Vec3Tuple = [0, 1.04, -0.56];
    const crystal = new MeshBuilder();
    addCrystalSpire(crystal, 0, 0, 0, 0.2, 0.56, MAT.violetGlow, MAT.acidGlow, [-0.22, 0, 0]);
    addCrystalSpire(crystal, -0.18, 0, 0.08, 0.12, 0.36, MAT.violetSoft, MAT.violetGlow, [-0.16, 0.5, 0.24]);
    addCrystalSpire(crystal, 0.18, 0, 0.08, 0.12, 0.36, MAT.violetSoft, MAT.violetGlow, [-0.16, -0.5, -0.24]);

    return makeModel(
      'railgun',
      {
        body: makePart(body),
        turret: makePart(turret, turretPivot),
        barrel: makePart(barrel, barrelPivot, 'turret'),
        crystal: makePart(crystal, crystalPivot),
      },
      { radius: 0.88, faction: 'chitin' }
    );
  }

  return {
    ironbloom: {
      droid: buildIronbloomDroid(),
      rocket: buildIronbloomRocket(),
      engineer: buildIronbloomEngineer(),
      purge: buildIronbloomPurge(),
      harvester: buildIronbloomHarvester(),
      mcv: buildIronbloomMcv(),
      scout: buildIronbloomScout(),
      flamer: buildIronbloomFlamer(),
      tank: buildIronbloomTank(),
      siege: buildIronbloomSiege(),
      gunship: buildIronbloomGunship(),
      swarmer: buildIronbloomSwarmer(),
      empwalker: buildIronbloomEmpWalker(),
      railgun: buildIronbloomRailgun(),
    },
    glassbone: {
      droid: buildGlassboneDroid(),
      rocket: buildGlassboneRocket(),
      engineer: buildGlassboneEngineer(),
      purge: buildGlassbonePurge(),
      harvester: buildGlassboneHarvester(),
      mcv: buildGlassboneMcv(),
      scout: buildGlassboneScout(),
      flamer: buildGlassboneFlamer(),
      tank: buildGlassboneTank(),
      siege: buildGlassboneSiege(),
      gunship: buildGlassboneGunship(),
      swarmer: buildGlassboneSwarmer(),
      empwalker: buildGlassboneEmpWalker(),
      railgun: buildGlassboneRailgun(),
    },
    chitin: {
      droid: buildChitinDroid(),
      rocket: buildChitinRocket(),
      engineer: buildChitinEngineer(),
      purge: buildChitinPurge(),
      harvester: buildChitinHarvester(),
      mcv: buildChitinMcv(),
      scout: buildChitinScout(),
      flamer: buildChitinFlamer(),
      tank: buildChitinTank(),
      siege: buildChitinSiege(),
      gunship: buildChitinGunship(),
      swarmer: buildChitinSwarmer(),
      empwalker: buildChitinEmpWalker(),
      railgun: buildChitinRailgun(),
    },
  };
}
