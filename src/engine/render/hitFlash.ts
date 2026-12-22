/** How long a fresh hit pops before steady damage settles to a light tint. */
const POP_SECONDS = 0.14;
/** Share of the flash left while damage keeps landing, so burning or besieged models keep their paint. */
const SUSTAINED = 0.24;

const flashStart = new WeakMap<object, number>();

/**
 * Hit flash to draw for an entity. The simulation resets `hitFlash` to 1 on every damage tick, so
 * continuous fire would otherwise hold the whole model at full white. Render-only: never writes to the entity.
 */
export function visibleHitFlash(entity: object, raw: number, time: number, reducedMotion: boolean): number {
  if (!(raw > 0.005)) {
    flashStart.delete(entity);
    return 0;
  }
  let start = flashStart.get(entity);
  if (start === undefined || time < start) {
    start = time;
    flashStart.set(entity, start);
  }
  const pop = reducedMotion ? 0 : Math.max(0, 1 - (time - start) / POP_SECONDS);
  return raw * (SUSTAINED + (1 - SUSTAINED) * pop);
}
