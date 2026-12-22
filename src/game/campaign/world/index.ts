/**
 * Public entrypoint for deterministic campaign world dynamics & scripted rehearsals (#339).
 */

export * from './types.js';
export {
  CampaignWorldDynamicsEngine,
  evaluateCampaignAirliftBoarding,
  validateWorldDynamicsConfig,
} from './dynamics.js';
export {
  collectCrossingBandTiles,
  runAlternateReturnRouteRehearsal,
  runStalledHaulersRehearsal,
  runWeatherClosingAirliftRehearsal,
  type AlternateReturnRouteRehearsalReport,
  type StalledHaulersMode,
  type StalledHaulersRehearsalReport,
  type WeatherClosingAirliftRehearsalReport,
} from './rehearsals.js';
