import { armed, type Battle, type Cell } from './battle.js';
import type { WarActor } from './sites.js';

type Point = { x: number; z: number };
type Aim = Cell | Point;
interface Payload {
  site: string;
  damage?: number;
  splash?: number;
  radius?: number;
  message?: string;
}
interface Round {
  order: string;
  from: Point;
  to: Point;
  start: number;
  duration: number;
  payload?: Payload;
  targetId?: number;
  beam?: boolean;
}

function rounds(b: Battle): Round[] {
  const raw = b.flag('rounds');
  return typeof raw === 'string' && raw ? JSON.parse(raw) : [];
}

export function inFlight(b: Battle, order: string) {
  return rounds(b).some((shot) => shot.order === order);
}

export function watchFire(b: Battle, from: Point, to: Point, duration: number) {
  b.set('fireView', JSON.stringify({ x: from.x, z: from.z, tx: to.x, tz: to.z, start: b.now, duration }));
}

function muzzle(b: Battle, from: Point, to: Point) {
  const yaw = Math.atan2(to.x - from.x, to.z - from.z);
  const gun = 'kind' in from ? (from as WarActor) : undefined;
  if (gun && gun.team === 0) {
    gun.turretYaw = yaw;
    gun.recoil = 1;
  }
  b.sim.pushEffect({
    type: 'muzzle',
    team: 0,
    x: from.x + Math.sin(yaw),
    z: from.z + Math.cos(yaw),
    y: (gun?.y ?? b.sim.map.getHeightAtWorld(from.x, from.z)) + (gun?.kind === 'unit' ? 1.1 : 2.6),
    yaw,
    projectile: 'shell',
    life: 0.24,
    maxLife: 0.24,
  });
}

export function impact(b: Battle, at: Aim, radius = 7) {
  const { x, z } = b.at(at);
  b.sim.pushEffect({
    type: 'explosion',
    x,
    z,
    y: b.sim.map.getHeightAtWorld(x, z) + 0.65,
    radius,
    big: true,
    shake: 0.55,
    life: 1.15,
    maxLife: 1.15,
  });
  b.cue('hit');
}

// Only player-authorized shots get a spotter. A fixed aim point is saved at
// issue time. No moving enemy, hidden path or replacement site is tracked.
export function launch(
  b: Battle,
  order: string,
  source: Aim,
  target: Aim,
  duration: number,
  payload?: Payload,
  beam = false
) {
  const active = rounds(b);
  if (active.some((r) => r.order === order)) return;
  const gun = b.at(source);
  const { x, z } = gun;
  const { x: tx, z: tz } = b.at(target);
  const shot: Round = {
    order,
    from: { x, z },
    to: { x: tx, z: tz },
    start: b.now,
    duration,
    payload,
    beam,
    targetId: payload ? b.get(payload.site)?.id : undefined,
  };
  b.set('rounds', JSON.stringify([...active, shot]));
  b.scan(shot.to, duration + 3, 7);
  watchFire(b, shot.from, shot.to, duration);
  muzzle(b, gun, shot.to);
  b.cue(beam ? 'rail' : 'volley');
  b.fx(beam ? 'laser' : 'shell', shot.from, shot.to, 7, 0, true);
}

// A short, aimed shot from an actual escort. The target is fixed at issue,
// so an escort can move or die without cancelling a round already in flight.
export function shootSite(
  b: Battle,
  order: string,
  label: string,
  cell: Cell,
  site: string,
  range: number,
  reason: string
) {
  const target = b.get(site);
  if (!target || target.team === 0 || inFlight(b, order)) return;
  const gun = b.troops(cell, range).find(armed);
  if (b.action(order, label, cell, !!gun, reason, cell) && gun) launch(b, order, gun, target, 1, { site });
}

// Environmental targets have their own consequences at the moment of impact.
export function shootGround(
  b: Battle,
  order: string,
  label: string,
  cell: Cell,
  range: number,
  reason: string,
  ready = true
) {
  const issued = 'fired:' + order;
  if (b.flag(issued)) return !inFlight(b, order);
  const gun = ready && b.troops(cell, range).find(armed);
  if (b.action(order, label, cell, !!gun, reason, cell) && gun) {
    b.set(issued, true);
    launch(b, order, gun, cell, 1);
  }
  return false;
}

// Orders with existing timed area damage keep their own rules. Direct shots
// damage the original installation only on arrival, before the objective check.
export function advanceRounds(b: Battle) {
  if (!b.flag('rounds')) return;
  const active = rounds(b);
  const remaining = active.filter(({ from, to, start, duration, payload, targetId, beam }) => {
    const progress = (b.now - start) / duration;
    if (progress < 1 - 1e-6) {
      b.fx(beam ? 'laser' : 'shell', from, to, 7, progress, true);
      return true;
    }
    if (payload) {
      const victim = b.get(payload.site);
      if (payload.splash) b.blast(to, payload.radius ?? 9, payload.splash, 0);
      if (victim && victim.id === targetId && victim.team !== 0) b.strike(victim, payload.damage);
      if (payload.message) b.say(to, payload.message);
    }
    impact(b, to);
    return false;
  });
  if (remaining.length !== active.length) b.set('rounds', remaining.length ? JSON.stringify(remaining) : '');
}
