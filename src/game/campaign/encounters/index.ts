/**
 * Public entrypoint for campaign patrol scheduling and reversible surprise encounters (#340).
 */

export * from './types.js';
export { CampaignPatrolDirector, validateEncounterScenario } from './patrolDirector.js';
export { createGlassbone04EncounterScenario, createRustborn02EncounterScenario } from './fixtures.js';
