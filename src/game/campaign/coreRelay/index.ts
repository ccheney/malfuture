/**
 * Public entrypoint for the Day 12 Original Singularity Core (the Bell)
 * five-custody relay system (#349).
 */

export * from './types.js';
export {
  CoreRelaySystem,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
  createWorldDynamicsTerrainProbe,
  evaluateCoreCarrierEligibility,
  getCanonicalRelaySchedule,
  getDisabledCampaignSocketBonuses,
  getRelayLegSpec,
  resolveEnvironmentalDropRecovery,
} from './coreRelaySystem.js';
