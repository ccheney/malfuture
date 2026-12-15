/** Shared by the rig's bay display, simulation, and AI positioning. Distances are world units. */
export const LOGISTICS = {
  droneCount: 3,
  droneHp: 180,
  armorReduction: 0.2,
  artillerySplash: 0.25,
  shellSplash: 0.16,
  droneSpeed: 20,
  radius: 12,
  beamRange: 4,
  healRate: 18,
  secondHealRate: 12,
  quietSeconds: 4,
  rebuildSeconds: 15,
} as const;
