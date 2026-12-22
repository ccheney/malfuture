/**
 * Public facade for walkable faction homes, optional visits, returning favors,
 * archive replay isolation, checkpoint reward revocation, and battle isolation (#342).
 */

export * from './types.js';
export {
  DEFAULT_HOME_RULES,
  ZERO_HOME_ECONOMY,
  CAMPAIGN_WALKABLE_HOMES,
  getWalkableHomeSpec,
  getHomeOutingSpec,
  getAllHomeOutingSpecs,
  getHomeFavorEffectById,
  getAllHomeFavorEffects,
  encodeHomeFavorFlagKey,
  buildHomeVisitStoryFlags,
  readCommandHomeFavorLedger,
  getHomeFavorsForMission,
  auditHomeToBattleIsolation,
  prepareNextMissionLaunch,
  createCampaignHomeSession,
  openHomeSessionFromStore,
  verifyAllDeclinedCommandRoute,
  verifyAllDeclinedCampaignWinnability,
} from './homeSystem.js';
