import type { FreighterPos } from '../../game/disasterSystem.js';
import type { DisasterView } from './cataclysmMeshes.js';

// The orbital crash timeline in DisasterSystem reaches the ground before the
// full impact phase ends. Its wire pose includes the corridor displacement.
const TOUCHDOWN = 3.6;
export const ORBITAL_CRASH_FALL_EASE = 1.35;

/** Reconstruct the visible interval from the published pose alone. Preview
 * and legacy actors may have a position without flight data. */
export function freighterPose<T extends Partial<FreighterPos> | null | undefined>(f: T, delay: number): T {
  if (!f || !delay || !f.progress || f.x == null || f.y == null || f.z == null) return f;
  if (f.dirX == null || f.dirY == null || f.dirZ == null) return f;
  const progress = Math.max(0, f.progress - delay / TOUCHDOWN);
  const delta = progress ** ORBITAL_CRASH_FALL_EASE - f.progress ** ORBITAL_CRASH_FALL_EASE;
  return {
    ...f,
    progress,
    x: f.x + f.dirX * delta,
    y: f.y + (f.dirY + 1.2) * delta,
    z: f.z + f.dirZ * delta,
    roll: 0.14 + Math.sin(progress * TOUCHDOWN * 4.2) * 0.08,
  };
}

/** Mesh, shadow, particles and trails all consume this same sampled view.
 * Interpolate clocks only for events already present in the visible frame. */
export function sampleDisasterView(view: DisasterView, delay: number): DisasterView {
  if (!view || !delay) return view;
  const { activeDisaster, freighterPos, shockwaves, lightningBolts, warningReticle } = view;
  const meteors = activeDisaster?.type === 'meteor_shower';
  if (!meteors && !freighterPos && !shockwaves?.length && !lightningBolts?.length && !warningReticle) return view;
  const sampled = { ...view };
  if (freighterPos) sampled.freighterPos = freighterPose(freighterPos, delay);
  if (meteors) sampled.activeDisaster = earlier(activeDisaster, delay);
  if (warningReticle) sampled.warningReticle = earlier(warningReticle, delay);
  if (shockwaves?.length) {
    sampled.shockwaves = shockwaves.map((wave) => {
      const life = Math.min(wave.life + delay, wave.maxLife);
      const radius = wave.maxRadius - (wave.maxRadius - 2) * (life / wave.maxLife) ** 2.2;
      return { ...wave, life, radius };
    });
  }
  if (lightningBolts?.length) {
    sampled.lightningBolts = lightningBolts.map((bolt) => ({
      ...bolt,
      life: Math.min(bolt.life + delay, bolt.maxLife),
    }));
  }
  return sampled;
}

function earlier<T extends { duration: number; timeLeft: number }>(timer: T, delay: number): T {
  return { ...timer, timeLeft: Math.min(timer.duration, timer.timeLeft + delay) };
}
