/**
 * Public facade for isolated campaign mission authoring, fixture swapping, and field rehearsal (#350).
 */

export * from './types.js';
export {
  FACTION_AUTHORING_FIXTURES,
  TINY_AUTHORED_STREET_SPEC,
  ALTERNATE_CANAL_SHEET_SPEC,
  TINY_ISOLATED_MISSION_PACKAGE,
  PASSING_ISOLATED_MISSION_TRACE,
  FAILING_MISSING_HANDOFF_EXAMPLE,
  buildIsolatedMissionEncounters,
  buildDefaultLocalArtOverrides,
  createIsolatedMissionPackage,
} from './missionTemplate.js';
export {
  materializeEffectiveMapSpec,
  swapAuthoringFixture,
  validateIsolatedMissionPackage,
  assertValidIsolatedMissionPackage,
  runIsolatedMissionFieldRehearsal,
  formatIsolatedMissionReport,
} from './harness.js';
