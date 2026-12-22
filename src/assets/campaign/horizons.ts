import type { HorizonSpec, HorizonStateId } from './types.js';

export const HORIZON_ORDER: readonly HorizonStateId[] = ['intact', 'rising', 'fractured'] as const;

export const HORIZON_SPECS: Readonly<Record<HorizonStateId, HorizonSpec>> = {
  intact: {
    id: 'intact',
    label: 'Intact Vesper (Pre-Fracture)',
    campaignWindow: 'Days 1-12 across all 45 faction missions and 5 home yards before docking at Pentad',
    skyPalette: {
      zenithHex: '#63809a',
      horizonHex: '#b4cec6',
      hazeHex: '#9cc6b4',
      cloudHex: '#dce4e2',
    },
    lighting: {
      sunColorHex: '#fff0d6',
      ambientHex: '#61738a',
      shadowTintHex: '#1c2436',
      fogStartWorld: 145,
      fogEndWorld: 360,
    },
    planetAndOcean: {
      oceanHex: '#4b635b',
      polarCapHex: '#ebf1ef',
      continentHex: '#505964',
      fissureGlowHex: null,
      description:
        'Unbroken polar ring-city sea horizon: warm tea-colored coastal water, distant neighboring ring-cities identified by factory steam plumes, freight rail spans, survey kites, and a continuous white polar ice cap.',
    },
    allowedElements: [
      'continuous_sea_horizon',
      'receding_ring_city_skyline',
      'coastal_steam_plumes',
      'polar_ice_cap_band',
      'daylight_and_rain_cloud_decks',
      'survey_kites',
      'freight_rail_approaches',
      'hinterland_slopes_and_farmland',
    ],
    forbiddenElements: [
      'starfield',
      'deep_space_nebula',
      'orbital_abyss_drop',
      'sheared_world_rim',
      'detached_orbital_islands',
      'fractured_homeworld_mesh',
      'polar_lava_fissures',
    ],
    preservesSkirmishView: false,
    liveRendererComponents: [
      'src/engine/render/lighting.ts',
      'src/engine/render/hinterland.ts',
      'src/engine/render/terrainPass.ts',
    ],
    referencePlate: 'docs/art-references/campaign/horizons/intact-vesper.png',
  },
  rising: {
    id: 'rising',
    label: 'Rising District (The Fracture)',
    campaignWindow: 'Day 12 docking sequence and freight-lift passenger choice in last-lift.md',
    skyPalette: {
      zenithHex: '#18325c',
      horizonHex: '#8eb5c4',
      hazeHex: '#7da5b8',
      cloudHex: '#e6eff2',
    },
    lighting: {
      sunColorHex: '#fff4dc',
      ambientHex: '#4b637f',
      shadowTintHex: '#182235',
      fogStartWorld: 120,
      fogEndWorld: 340,
    },
    planetAndOcean: {
      oceanHex: '#3c5a5c',
      polarCapHex: '#dff0f2',
      continentHex: '#3d4551',
      fissureGlowHex: '#ffe9b8',
      description:
        'Transitional ascent as the polar shelf tears along three ancient quarry cuts: sheared curbs with exposed Vitrix roots, staggered approach roads joined by single-trip freight lifts, parted clouds, rising seawater ropes crystallizing into ice, and the first stars breaking above the end of the line.',
    },
    allowedElements: [
      'sheared_curb_and_exposed_vitrix_roots',
      'staggered_rising_approach_slabs',
      'freight_lift_shafts_and_landings',
      'parted_cloud_decks',
      'ascending_seawater_ropes_and_ice_mist',
      'emerging_polar_quarry_fissure_light',
      'high_altitude_upper_zenith_stars',
    ],
    forbiddenElements: [
      'pre_fracture_unbroken_sea_horizon',
      'settled_deep_space_below_street',
      'full_skirmish_orbit_backdrop',
      'skirmish_relic_victory_hud',
    ],
    preservesSkirmishView: false,
    liveRendererComponents: [
      'src/engine/render/lighting.ts',
      'src/engine/render/worldRim.ts',
      'src/engine/render/terrainPass.ts',
    ],
    referencePlate: 'docs/art-references/campaign/horizons/rising-district.png',
  },
  fractured: {
    id: 'fractured',
    label: 'Fractured Vesper (Orbital Skirmish)',
    campaignWindow: 'Eleven months post-Fracture epilogue and all existing skirmish maps',
    skyPalette: {
      zenithHex: '#050814',
      horizonHex: '#0f2336',
      hazeHex: '#122230',
      cloudHex: '#747d88',
    },
    lighting: {
      sunColorHex: '#fff0d6',
      ambientHex: '#384654',
      shadowTintHex: '#1c2436',
      fogStartWorld: 165,
      fogEndWorld: 480,
    },
    planetAndOcean: {
      oceanHex: '#05151b',
      polarCapHex: null,
      continentHex: '#2f2d34',
      fissureGlowHex: '#ff400c',
      description:
        'Existing orbital skirmish backdrop preserved intact: stratified sheared bedrock rim with dangling service galleries, detached city and garden islets drifting in the void, deep-space starfield and teal-violet nebula, and the broken parent world Vesper hanging below with three glowing polar wounds.',
    },
    allowedElements: [
      'starfield',
      'deep_space_nebula',
      'orbital_abyss_drop',
      'sheared_world_rim',
      'detached_orbital_islands',
      'fractured_homeworld_mesh',
      'polar_lava_fissures',
      'highway_sign_pointing_into_space',
    ],
    forbiddenElements: ['continuous_sea_horizon', 'pre_fracture_polar_ice_cap'],
    preservesSkirmishView: true,
    liveRendererComponents: [
      'src/engine/render/worldRim.ts',
      'src/engine/render/homeworld.ts',
      'src/engine/render/orbitalIslands.ts',
      'src/engine/shaders/spaceSky.glsl',
      'src/engine/shaders/worldRim.glsl',
    ],
    referencePlate: 'docs/art-references/campaign/horizons/fractured-vesper.png',
    baselineComparisonPlate: 'docs/art-references/campaign/horizons/skirmish-baseline.png',
  },
};

export const SKIRMISH_PRESERVATION_CONTRACT = {
  unchangedRendererFiles: [
    'src/engine/renderer.ts',
    'src/engine/render/worldRim.ts',
    'src/engine/render/homeworld.ts',
    'src/engine/render/orbitalIslands.ts',
    'src/engine/shaders/spaceSky.glsl',
    'src/engine/shaders/worldRim.glsl',
  ],
  defaultSkirmishHorizon: 'fractured' as const,
  campaignPreFractureHorizon: 'intact' as const,
  campaignFractureTransitionHorizon: 'rising' as const,
} as const;
