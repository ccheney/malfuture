/** Independently targetable repair aircraft. Each child mesh is local to
 * its articulated joint, and shares the normal cel, outline and shadow passes. */
import type { MaterialDef, ModelFactoryHelpers, ModelMap, ModelPart } from './models.js';

export const DRONE_HULL = {
  ironbloom: 'hammerhead',
  glassbone: 'splinter',
  chitin: 'marrowTick',
  aurelia: 'lictor',
  rustborn: 'chainDog',
} as const;

const TAU = Math.PI * 2;

export function buildHeavyDrones({ MeshBuilder, M, makePart, makeModel }: ModelFactoryHelpers): ModelMap {
  const models: ModelMap = {};
  const enamel = { ...M.faction1, emissive: 0.16 },
    brass = { ...M.faction2, emissive: 0.23 };
  const bone: MaterialDef = { ...M.chalk, color: [1, 0.85, 0.61] };
  const acid: MaterialDef = { ...M.greenGlow, color: [0.56, 1, 0.18], emissive: 1.3 };

  // Slagjaw: a transverse hydraulic press. The dies open around a dark slot.
  const press = new MeshBuilder();
  press.addBeveledBox(0, 0.02, -0.08, 0.87, 0.19, 0.49, 0.044, M.steel);
  for (const z of [-0.22, 0.11]) press.addCylinder(0, 0.005, z, 0.047, 0.047, 1, 7, { ...M.gunmetal, axis: 'x' });
  press.addBox(0, 0.123, -0.14, 0.18, 0.047, 0.28, brass);
  const h: Record<string, ModelPart> = { body: makePart(press) };
  for (const s of [-1, 1]) {
    const jaw = new MeshBuilder();
    jaw.addBeveledBox(0, 0, 0, 0.41, 0.38, 0.78, 0.081, enamel);
    jaw.addBox(0, -0.055, 0.38, 0.33, 0.12, 0.028, M.recess);
    for (const a of [-1, 1]) {
      jaw.addBox(0.08 * a, -0.055, 0.4, 0.058, 0.122, 0.022, { ...M.chalk, rot: [0, 0, s * 0.49] });
      jaw.addBox(0.07 * a, 0.194, -0.15, 0.046, 0.018, 0.19, M.steel);
    }
    jaw.addBox(0, 0.194, 0.12, 0.38, 0.016, 0.066, brass);
    jaw.addBox(-s * 0.09, -0.15, 0.315, 0.15, 0.089, 0.078, M.amberGlow);
    h[s < 0 ? 'dieL' : 'dieR'] = makePart(jaw, [s * 0.227, 0, 0]);
  }
  models.hammerhead = makeModel('hammerhead', h);

  // Shardspine: opposed detached mirrors flank an octahedral lens.
  const obsidian = new MeshBuilder();
  obsidian.addPrism(0, 0.165, 0, 4, 0, 0.37, 0.33, { ...M.steel, angleOffset: 0, aspectZ: 1.2, capBottom: false });
  obsidian.addPrism(0, -0.14, 0, 4, 0.37, 0, 0.28, { ...M.recess, angleOffset: 0, aspectZ: 1.2, capTop: false });
  obsidian.addCylinder(0, 0, 0, 0.38, 0.38, 0.03, 4, M.cyanGlow);
  obsidian.addPrism(0, -0.255, 0, 4, 0.081, 0, 0.14, M.cyanGlow);
  const mirrors = new MeshBuilder();
  for (const s of [-1, 1]) {
    const face = { ...enamel, aspectX: 0.52, aspectZ: 1.5, angleOffset: s > 0 ? 0 : Math.PI };
    mirrors.addPrism(s * 0.464, 0.07, 0, 3, 0.15, 0.295, 0.16, { ...face, topOffsetX: -s * 0.12 });
    mirrors.addPrism(s * 0.464, -0.105, 0, 3, 0.295, 0.065, 0.19, { ...face, topOffsetX: s * 0.034 });
    mirrors.addBox(s * 0.478, 0.085, 0, 0.036, 0.036, 0.59, M.cyanSoft);
  }
  models.splinter = makeModel('splinter', { body: makePart(obsidian), mirrors: makePart(mirrors) });

  // Goreweaver: overlapping ridges on a luminous abdomen. Six hooked feet.
  const tick = new MeshBuilder();
  tick.addCylinder(0, -0.05, -0.055, 0.295, 0.22, 0.2, 8, { ...acid, aspectZ: 1.43 });
  for (let i = -1; i <= 1; i++) {
    const r = i === 0 ? 0.38 : 0.322;
    tick.addPrism(0, 0.096, 0.223 * i - 0.07, 8, r * 0.59, r, 0.23, { ...enamel, aspectZ: 0.5, topOffsetZ: -0.05 });
    tick.addPrism(0, 0.231, 0.223 * i - 0.12, 8, 0.046, r * 0.59, 0.064, { ...M.faction1Matte, aspectZ: 0.52 });
  }
  tick.addBeveledBox(0, -0.033, 0.315, 0.415, 0.236, 0.265, 0.065, M.steel);
  const claws = new MeshBuilder();
  for (const s of [-1, 1]) {
    tick.addBox(0.117 * s, 0.032, 0.454, 0.106, 0.058, 0.06, acid);
    claws.addPipe(
      [
        [0.12 * s, 0, 0.31],
        [0.223 * s, -0.11, 0.45],
        [0.088 * s, -0.21, 0.52],
      ],
      0.051,
      5,
      bone
    );
    for (let k = -1; k <= 1; k++) {
      const knee: [number, number, number] = [s * (0.49 - 0.05 * Math.abs(k)), -0.08, 0.3 * k];
      claws.addPipe([[s * 0.19, -0.032, 0.18 * k], knee, [s * 0.37, -0.278, 0.36 * k]], 0.049, 5, M.faction1Matte);
      claws.addCone(s * 0.37, -0.3, 0.36 * k, 0.048, 0.12, 5, { ...bone, rot: [Math.PI, 0, 0] });
    }
  }
  models.marrowTick = makeModel('marrowTick', { body: makePart(tick), talons: makePart(claws) });

  // Praetor: three wedge-shaped ceramic arcs slide around a gold bearing.
  const bearing = new MeshBuilder(),
    halo = new MeshBuilder();
  bearing.addCylinder(0, 0, 0, 0.22, 0.19, 0.22, 12, brass);
  bearing.addCylinder(0, 0.12, 0, 0.16, 0.16, 0.04, 12, M.recess);
  bearing.addCylinder(0, 0.15, 0, 0.074, 0.092, 0.043, 8, M.cyanGlow);
  bearing.addCone(0, -0.162, 0, 0.107, 0.139, 6, { ...M.yellowScreen, rot: [Math.PI, 0, 0] });
  for (let j = 0; j < 3; j++) {
    const angle = (TAU * j) / 3;
    halo.addBox(0.22 * Math.sin(angle), 0, 0.22 * Math.cos(angle), 0.091, 0.083, 0.36, {
      ...M.steel,
      rot: [0, angle, 0],
    });
    for (let i = -3; i <= 3; i++) {
      const a = angle + i * 0.255,
        x = 0.425 * Math.sin(a),
        z = 0.425 * Math.cos(a);
      halo.addBox(x, -0.023, z, 0.134, 0.122, 0.234, { ...brass, rot: [0, a, 0] });
      halo.addBox(x, 0.056, z, 0.124, 0.08, 0.204, { ...enamel, rot: [0, a, 0] });
    }
  }
  models.lictor = makeModel('lictor', { body: makePart(bearing), gyroL: makePart(halo) });

  // Pit Boss: two unequal lift fans and a scarred, underslung winch.
  const winch = new MeshBuilder();
  winch.addBeveledBox(0, -0.018, 0, 0.62, 0.43, 0.66, 0.074, enamel);
  winch.addBox(0.312, -0.026, 0, 0.04, 0.28, 0.47, M.chalk);
  winch.addCylinder(0, -0.11, 0.327, 0.165, 0.165, 0.09, 10, { ...M.steel, axis: 'z' });
  winch.addCylinder(0, -0.11, 0.38, 0.095, 0.1, 0.038, 10, { ...brass, axis: 'z' });
  winch.addPipe(
    [
      [-0.19, -0.18, 0.34],
      [-0.09, -0.343, 0.22],
      [0.18, -0.33, 0.19],
      [0.2, -0.177, -0.08],
    ],
    0.026,
    4,
    M.recess
  );
  const dog: Record<string, ModelPart> = { body: makePart(winch) };
  for (const s of [-1, 1]) {
    const x = 0.265 * s,
      r = s < 0 ? 0.26 : 0.215;
    winch.addBox(0.186 * s, 0.089, 0.33, 0.106, 0.082, 0.039, M.amberGlow);
    winch.addCylinder(x, 0.236, 0, r, r - 0.037, 0.13, 10, M.gunmetal);
    winch.addCylinder(x, 0.302, 0, r - 0.024, r - 0.024, 0.02, 10, M.recess);
    const rotor = new MeshBuilder();
    rotor.addCylinder(0, 0, 0, 0.053, 0.064, 0.053, 6, brass);
    for (let j = 0; j < 3; j++)
      rotor.addBox(0, 0, 0, 0.055, 0.015, r * 1.62, { ...M.steel, rot: [0.28, (j * Math.PI) / 3, 0] });
    dog[s < 0 ? 'rotorL' : 'rotorR'] = makePart(rotor, [x, 0.322, 0]);
  }
  models.chainDog = makeModel('chainDog', dog);
  return models;
}
