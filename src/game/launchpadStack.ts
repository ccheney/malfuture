/**
 * Shared frame of reference for the Orbital Launchpad Starship stack.
 *
 * The sim flies both stages in world units measured from the pad origin (`pad.y`). The renderer
 * draws the parked stack, the flying stages and the Mechazilla arms from these same numbers, so
 * the parked pose equals the flight pose at T+0 and at the end of the restack, and the arms close
 * on each stage's catch pins.
 *
 * Pure data and pure functions only: no imports, safe for the sim, the renderer and the models.
 */

export const LAUNCHPAD_STACK = {
  /** Vertical scale the renderer applies to a finished building model. */
  padScaleY: 1.32,
  /** Buildings are never rotated, so the tower, the arms and the parked stack share yaw 0. */
  padYaw: 0,
  /** Model-space height of the Mechazilla carriage pivot, before `padScaleY`. Same for all 5 factions. */
  carriagePivotY: 1.42,
  /** Largest carriage offset the renderer accepts (model units). */
  carriageMaxY: 6.2,
  /** World height of the booster base above the pad origin while it sits on the launch mount. */
  mountY: 0.56,
  /** One scale for parked and flying stages, so model units equal world units. */
  stageScale: 1.0,
  /** Super Heavy height (engine bells to the top of the interstage ring). */
  boosterHeight: 3.1,
  /** Height of the booster catch pins above its base. */
  boosterPinY: 2.74,
  /** Starship height (engine skirt to nose tip). */
  shipHeight: 2.71,
  /** Height of the Starship catch pins above its base (under the forward flaps). */
  shipPinY: 2.0,
  /** Booster base height while it hovers between the arms. */
  boosterHoverY: 4.0,
  /** Starship base height while it hovers between the arms. */
  shipHoverY: 6.4,
} as const;

/** World height above the pad origin of the arms for a carriage offset. */
export function armHeightForCarriage(carriageY: number): number {
  return (LAUNCHPAD_STACK.carriagePivotY + carriageY) * LAUNCHPAD_STACK.padScaleY;
}

/** Carriage offset that puts the arms at a world height above the pad origin. */
export function carriageForArmHeight(armHeight: number): number {
  return armHeight / LAUNCHPAD_STACK.padScaleY - LAUNCHPAD_STACK.carriagePivotY;
}

/** Carriage offset that holds the booster's pins when its base is at `boosterBaseY` above the pad. */
export function carriageForBooster(boosterBaseY: number): number {
  return carriageForArmHeight(boosterBaseY + LAUNCHPAD_STACK.boosterPinY);
}

/** Carriage offset that holds the ship's pins when its base is at `shipBaseY` above the pad. */
export function carriageForShip(shipBaseY: number): number {
  return carriageForArmHeight(shipBaseY + LAUNCHPAD_STACK.shipPinY);
}

/** Ship base above the pad origin when stacked on the booster on the mount. */
export const STACKED_SHIP_Y = LAUNCHPAD_STACK.mountY + LAUNCHPAD_STACK.boosterHeight;

/** Carriage offsets the sim uses at the fixed points of the mission. */
export const CARRIAGE = {
  /** Arms resting on the stacked ship's pins (parked, and the end of the restack). */
  parked: carriageForShip(STACKED_SHIP_Y),
  /** Arms at the booster's pins while it hovers for the catch. */
  boosterCatch: carriageForBooster(LAUNCHPAD_STACK.boosterHoverY),
  /** Arms at the booster's pins once it is set down on the mount. */
  boosterOnMount: carriageForBooster(LAUNCHPAD_STACK.mountY),
  /** Arms at the ship's pins while it hovers for the catch. */
  shipCatch: carriageForShip(LAUNCHPAD_STACK.shipHoverY),
  /** Empty pad. */
  empty: 2.2,
} as const;

export interface ParkedStagePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
}

/** Pose of the parked booster and ship on a pad at (padX, padY, padZ). */
export function parkedStackPose(
  padX: number,
  padY: number,
  padZ: number,
  scale = 1
): { booster: ParkedStagePose; ship: ParkedStagePose } {
  const s = LAUNCHPAD_STACK;
  return {
    booster: {
      x: padX,
      y: padY + s.mountY * scale,
      z: padZ,
      yaw: s.padYaw,
      pitch: 0,
      roll: 0,
      scale: s.stageScale * scale,
    },
    ship: {
      x: padX,
      y: padY + STACKED_SHIP_Y * scale,
      z: padZ,
      yaw: s.padYaw,
      pitch: 0,
      roll: 0,
      scale: s.stageScale * scale,
    },
  };
}

/** Downrange direction for a pad: toward the map centre, so the whole flight stays over the battlefield. */
export function launchDownrange(padX: number, padZ: number, worldSize: number): { dirX: number; dirZ: number } {
  const toCx = worldSize * 0.5 - padX;
  const toCz = worldSize * 0.5 - padZ;
  const len = Math.hypot(toCx, toCz);
  return len > 0.1 ? { dirX: toCx / len, dirZ: toCz / len } : { dirX: Math.SQRT1_2, dirZ: Math.SQRT1_2 };
}
