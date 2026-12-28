// These IDs also select the surface treatment in fracture.glsl. Material
// (fuel, Vitrix, etc.) stays independent of the hit that broke the model.
export const FINISH = {
  neutral: 0,
  prism: 1,
  rail: 2,
  thermal: 3,
  emp: 4,
  corrosive: 5,
  swarm: 6,
  explosive: 7,
  crystal: 8,
  tracer: 9,
  gravity: 10,
} as const;
export type Finish = (typeof FINISH)[keyof typeof FINISH];

export function destructionStyle(projectile?: string): Finish {
  switch (projectile) {
    case 'prism':
    case 'laser':
      return FINISH.prism;
    case 'rail':
      return FINISH.rail;
    case 'flame':
    case 'slag':
    case 'slag_breach':
      return FINISH.thermal;
    case 'emp':
    case 'emp_pulse':
      return FINISH.emp;
    case 'corrosion':
    case 'chem':
    case 'radiation':
      return FINISH.corrosive;
    case 'swarm':
    case 'sporeling':
      return FINISH.swarm;
    case 'shell':
    case 'missile':
    case 'mortar':
    case 'artillery':
    case 'mine':
    case 'nitro_core':
    case 'debris':
      return FINISH.explosive;
    case 'catalyst':
    case 'crystal_blast':
      return FINISH.crystal;
    case 'tracer':
      return FINISH.tracer;
    case 'singularity':
      return FINISH.gravity;
    default:
      return FINISH.neutral;
  }
}
