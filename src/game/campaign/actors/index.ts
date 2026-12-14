/**
 * Public facade for MALFUTURE campaign witnesses, couriers, carried objects,
 * escorts, protected civilians, shift spares, reversible errands, separated parties,
 * and non-blocking conversations (#338).
 */

export * from './types.js';
export {
  CampaignActorsController,
  canTransportLoadUnit,
  evaluateCarrierEligibility,
  evaluateCivilianShieldAssignment,
  isEligibleBellCarrier,
  isWorldPointStandable,
  resolveSafeDropLocation,
  type CampaignRewardHost,
  type CarrierTransferResult,
} from './couriersAndRescues.js';
export {
  runLostBikeDemonstration,
  runOrderDuringConversationDemonstration,
  runStrandedBusDemonstration,
  type LostBikeDemonstrationResult,
  type OrderDuringConversationDemoResult,
  type StrandedBusDemonstrationResult,
} from './demonstrations.js';
