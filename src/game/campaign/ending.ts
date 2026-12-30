/**
 * Shared campaign ending: "The Fracture & The Last Lift" (`the-fracture-last-lift`).
 * Source sheets: docs/campaign/operations/last-lift.md, docs/campaign/fracture.md
 */

import { LEGACY_FREIGHT_CARDS } from './legacyFreightCards.js';
import { CAMPAIGN_ENDING_ID, createSurveyGrid, type CampaignEndingDef } from './types.js';

export const CAMPAIGN_ENDING: CampaignEndingDef = {
  id: CAMPAIGN_ENDING_ID,
  title: 'The last lift',
  sourceSheets: ['docs/campaign/operations/last-lift.md', 'docs/campaign/fracture.md'],
  durationMinutes: [7, 12],
  map: {
    location: 'Pentad Joint Yard',
    districtTitle: 'The white line',
    footprint: { widthTiles: 55, heightTiles: 50 },
    grid: createSurveyGrid([
      ['Milky windows', 'School road', 'Upper line', 'Roof gardens', 'Ward light'],
      ['Bath road', 'Clock', 'Joint Yard', 'Cutting shop', 'Fleet road'],
      ['Wash room', 'Inspector', 'White line', 'Lathe', 'Signal road'],
      ['Mine road', 'Blue arch', 'Striker', 'Newspaper stall', 'Cold trays'],
      ['Outbound tracks', 'Back of gate', 'Fallen gate', 'Scale lamp', 'Foundry road'],
    ]),
    allowGeneratedSkirmishOverlay: false,
    minWalkwayWidthUnits: 2,
  },
  relayLegs: [
    {
      order: 1,
      localTime: '04:10',
      commandId: 'glassbone',
      missionId: 'glassbone-09',
      carrierUnitType: 'engineer',
      carrierDisplayName: 'Prism Gyro-Node',
      routeDescription:
        'Emerges from the dry quarry changing rooms; a hidden passage appears on every city map at once.',
      campaignDetail:
        'In Glassbone, an optional cloakroom paper tag catches in a ring before coming loose on the next cut.',
    },
    {
      order: 2,
      localTime: '04:19',
      commandId: 'chitin',
      missionId: 'chitin-09',
      carrierUnitType: 'droid',
      carrierDisplayName: 'Mantis Stalker',
      routeDescription: 'Carries the Bell down the old filter run as the brood chorus cuts off mid-vowel.',
      campaignDetail:
        'In Chitin, the player hears the word the brass radio cannot pick up and recognizes the carrier feet.',
    },
    {
      order: 3,
      localTime: '04:31',
      commandId: 'rustborn',
      missionId: 'rustborn-09',
      carrierUnitType: 'scout',
      carrierDisplayName: 'Dune-Ripper Technical',
      routeDescription: 'Climbs the ramp out of the mine while the returning school passes in the opposite direction.',
      campaignDetail: 'In Rustborn, every surviving tractor axle on the school answers the driver one by one.',
    },
    {
      order: 4,
      localTime: '04:46',
      commandId: 'aurelia',
      missionId: 'aurelia-09',
      carrierUnitType: 'skimmer',
      carrierDisplayName: 'Valkyrie Skimmer',
      routeDescription: 'Crosses the flooded inlet while eleven seconds of golden dome light shelter the public pier.',
      campaignDetail:
        'In Aurelia, the dock bird answers if the lectern plaque came home; elsewhere it is a distant whistle.',
    },
    {
      order: 5,
      localTime: '04:55',
      commandId: 'ironbloom',
      missionId: 'ironbloom-09',
      carrierUnitType: 'droid',
      carrierDisplayName: 'K-9 Striker',
      routeDescription: 'Crosses the fallen west gate as its shadow briefly covers the sea.',
      campaignDetail:
        'In Ironbloom, the weight of every vehicle on the door registers in camera until the last weighs next to nothing.',
    },
    {
      order: 6,
      localTime: '05:02',
      commandId: 'joint',
      carrierUnitType: 'droid',
      carrierDisplayName: 'K-9 Striker',
      routeDescription: 'Stops with its front feet on the white line outside the Joint Yard; all five circuits open.',
      campaignDetail:
        'Handed to the player on watch regardless of command; original day-one callsign answers the name request.',
    },
  ],
  roadChoices: LEGACY_FREIGHT_CARDS,
  rules: {
    singlePhysicalCore: true,
    explicitDockingOrderRequired: true,
    untimedFinalLiftChoice: true,
    noScoreOnFinalChoice: true,
    noRetryAfterDocking: true,
    neverAssumesOtherCommandComplete: true,
    reducedMotionStaticFraming: true,
    disallowedCarrierTypes: ['gunship', 'interceptor', 'dropship', 'harvester', 'salvager', 'mcv'],
  },
  assets: {
    onHandAssets: [
      'Field Core carrier',
      'Yard socket',
      'workshops',
      'traffic',
      'orbital slab rim',
      'fractured homeworld',
    ],
    onHandAudio: ['relic_pickup', 'tectonic-fracture', 'low-orbit-calm'],
    commissionItems: [
      'Lift car with paired street landings',
      'ten loading passenger groups',
      'working paused lathe',
      'circular punched paper disk',
      'complete three-note departure chime',
      'low radio breaths between calls',
    ],
  },
};
