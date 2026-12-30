// The mix can read a player's own losses, fire and orders. It never needs
// the position, target, weapons, power state or even presence of an enemy.
interface LocalActor {
  readonly id: number;
  readonly team: number;
  readonly hp: number;
  readonly firingRevealTimer?: number;
  readonly _lastHitTick?: number;
}
interface AudibleField {
  readonly tick?: number;
  readonly units?: readonly LocalActor[];
  readonly buildings?: readonly LocalActor[];
  readonly campaignRuntime?: { getFlag(key: string): unknown } | null;
}

export interface BattleMix {
  pressure: number;
  interrupted: boolean;
}
export function battleMix(sim: AudibleField, code: string): BattleMix {
  const rt = sim.campaignRuntime;
  const hit = (actor: LocalActor) => actor._lastHitTick !== undefined && (sim.tick ?? 0) - actor._lastHitTick <= 32;
  let firing = 0,
    hitCount = 0;
  for (const u of sim.units ?? []) {
    if (u.team !== 0 || u.hp <= 0) continue;
    if ((u.firingRevealTimer ?? 0) > 0) firing++;
    if (hit(u)) hitCount++;
  }
  const west = rt?.getFlag('dw:site:west'),
    east = rt?.getFlag('dw:site:east');
  let beds = 0;
  for (const s of sim.buildings ?? []) {
    if (s.team !== 0 || s.hp <= 0) continue;
    if (hit(s)) hitCount++;
    if (s.id === west || s.id === east) beds++;
  }
  // Factory percussion falls back with a lost bed, and the top drops
  // out of the rail cue for as long as the player keeps the lights off.
  const interrupted = (code === 'I2' && beds < 2) || (code === 'G4' && !!rt?.getFlag('dw:dark'));
  const committed = !!rt?.getFlag('dw:transfer');
  return {
    pressure: !code ? 0 : committed ? 1 : Math.min(1, 0.12 + Math.min(3, hitCount) * 0.11 + Math.min(5, firing) * 0.18),
    interrupted,
  };
}
