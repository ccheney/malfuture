import { TILE_SIZE } from '../../engine/math.js';
import { UNITS } from '../config.js';

/**
 * How far idle units leave their post on campaign maps, in tiles. Missions place escorts, clerks and
 * parked patrols against these distances, so they stay fixed while sight is tuned for skirmish.
 */
const CAMPAIGN_PURSUIT_TILES: Readonly<Record<string, number>> = {
  droid: 8,
  rocket: 9,
  purge: 8.5,
  scout: 12,
  flamer: 9,
  tank: 10,
  siege: 11,
  gunship: 13,
  interceptor: 14,
  swarmer: 11,
  empwalker: 11,
  railgun: 12,
  towrig: 10,
  skimmer: 12,
};

/** Tiles a unit searches for a target to chase. Sight research extends it on every map. */
export function pursuitTiles(map: object | null | undefined, u: { type: string; sight?: number }): number {
  const sight = u.sight || 8;
  if (!(map as { isCampaignMap?: boolean } | null | undefined)?.isCampaignMap) return sight;
  const authored = CAMPAIGN_PURSUIT_TILES[u.type];
  const base = UNITS[u.type]?.sight;
  return authored === undefined || base === undefined ? sight : authored + sight - base;
}

/**
 * Stance of a new unit. A player's army fights what it sees and then goes back to its post, so a raider
 * cannot lead it off the base unnoticed. Computer commanders direct every chase themselves.
 */
export function defaultStance(team: { isHuman?: boolean } | null | undefined): 'guard' | 'aggressive' {
  return team?.isHuman ? 'guard' : 'aggressive';
}

/** Puts a team's units in the stance its new commander starts them in. A unit told to hold keeps holding. */
export function handOverStances(
  units: Iterable<{ team: number; stance?: string; guardAnchor?: object | null }>,
  team: number,
  commander: { isHuman?: boolean }
): void {
  const stance = defaultStance(commander);
  for (const u of units) {
    if (u.team !== team || u.stance === 'hold' || u.stance === stance) continue;
    u.stance = stance;
    u.guardAnchor = null;
  }
}

interface PursuitSim {
  map?: object | null;
  tacticalGauntlet?: { active?: boolean; isHostileTeam?: (team: number) => boolean } | null;
}

/**
 * World distance at which a unit picks a fight on its own. Hold only takes targets it can already hit.
 * Guard and Aggressive take anything in sight; Guard also measures it from its post, so it is as far
 * as a chase can lead. Gauntlet garrisons keep the shorter reach their sectors were laid out for.
 */
export function acquireRange(
  sim: PursuitSim | null | undefined,
  u: { type: string; team: number; stance?: string; sight?: number },
  weaponRange: number
): number {
  if (u.stance === 'hold') return weaponRange;
  const gauntlet = sim?.tacticalGauntlet;
  if (u.stance === 'guard' && gauntlet?.active && gauntlet.isHostileTeam?.(u.team)) return weaponRange * 1.4;
  return Math.max(pursuitTiles(sim?.map, u) * TILE_SIZE, weaponRange + 4.0);
}
