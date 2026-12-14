/**
 * Public facade for MALFUTURE · The Last District Day 12 Joint Control,
 * Explicit Return Order, and Fracture Staging (#402).
 */

export * from './types.js';
export {
  COMMAND_TELEPHONE_FRAMINGS,
  FRACTURE_SEQUENCE_STAGES,
  FractureStageController,
  buildJointYardStageLayout,
  buildWitnessedDispatchesForCommand,
  createWitnessedDispatchPublicBroadcasts,
  recordFractureDockingInCheckpointStore,
  serializeFractureStageCheckpoint,
  validateFractureStageContracts,
  verifyFractureStageCheckpoint,
} from './fractureStage.js';
