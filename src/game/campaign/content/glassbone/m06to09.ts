/**
 * Authored Glassbone Collective missions 06–09 (#370–#373):
 *   06. Where the streets are gone (140x125, Sunken Harbor)
 *   07. Damages (155x145, Blackout Megaplex)
 *   08. The address on the back (85x80, The public baths — base-free descent)
 *   09. Hand to hand (145x95, The quarry changing rooms — Day 12 Bell lift & 04:10 -> 04:19 Chitin handoff)
 *
 * Pure deterministic data module: zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import type { AuthoredCampaignMission } from '../missionKit.js';
import { gbBranch, gbCross, gbCue, gbDisc, gbEnc, gbRoad, gbSquad, gbUnit } from './m01to05.js';

export const GLASSBONE_06_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-06',
  issueNumber: 370,
  sourceSheet: 'docs/campaign/operations/glassbone/06.md',
  seed: 37006,
  mapOverrides: {
    theme: 'acid_marsh',
    forceNight: false,
    neonRain: true,
    sightLimitRadiusTiles: 12,
    spawnCoord: 'A5',
    rivalSpawnCoords: ['E4', 'E5'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'B5',
    outerWorld: {
      defaultStyle: 'water',
      north: 'water',
      east: 'water',
      south: 'offstage_road',
      west: 'receding_city',
      offstageDestinations: [
        { id: 'old_coast_road_sw', name: 'Old Coast Road', edge: 'south', anchorCoord: 'A5', widthTiles: 3 },
        {
          id: 'sunken_harbor_open_sea',
          name: 'Open Northern Sea',
          edge: 'north',
          anchorCoord: 'C1',
          surface: 'water',
          widthTiles: 5,
        },
      ],
    },
    cellSurfaces: {
      A1: 'deep_water',
      B1: 'deep_water',
      C1: 'deep_water',
      D1: 'deep_water',
      E1: 'courtyard',
      A2: 'deep_water',
      B2: 'shallow_water',
      C2: 'shallow_water',
      D2: 'shallow_water',
      E2: 'street',
      A3: 'courtyard',
      B3: 'courtyard',
      C3: 'shallow_water',
      D3: 'shallow_water',
      E3: 'street',
      A4: 'courtyard',
      B4: 'shallow_water',
      C4: 'shallow_water',
      D4: 'shallow_water',
      E4: 'shallow_water',
      A5: 'courtyard',
      B5: 'courtyard',
      C5: 'street',
      D5: 'street',
      E5: 'courtyard',
    },
    cellElevations: {
      A5: 0.24,
      B5: 0.24,
      A4: 0.24,
      A3: 0.24,
      B3: 0.28,
      E2: 0.22,
      E1: 0.24,
    },
    roads: [
      gbRoad(
        'gb06-coast-causeway',
        'Coast Gravel Bank & Car Park Causeway',
        ['A5', 'A4', 'A3', 'B3', 'C3', 'D3', 'E3', 'E2', 'E1'],
        ['A5', 'B3']
      ),
      gbRoad(
        'gb06-submerged-avenue',
        'Boathouse & Drowned Avenue Line',
        ['A5', 'B5', 'B4', 'C4', 'C3', 'C2', 'D2', 'E2'],
        ['B5', 'C4']
      ),
      gbRoad('gb06-collector-quay', 'Old Main & Collector Gate Pier', ['B5', 'C5', 'D5', 'E5', 'E4', 'E3'], ['E5']),
    ],
    crossings: [
      gbCross('gb06-gantry-causeway', 'Sunken Gantry Causeway', 'bridge', 'A3', 'B3'),
      gbCross('gb06-submerged-tram-ford', 'Submerged Tram Roofline Ford', 'ford', 'B3', 'C3'),
      gbCross('gb06-tile-ramp', 'Pumped Baths Tile Ramp', 'ramp', 'E3', 'E2'),
      gbCross('gb06-well-lip', 'Dry Diving Well Lip', 'ramp', 'E2', 'E1'),
      gbCross('gb06-high-sign-ford', 'High Sign Reef Shoal', 'ford', 'C3', 'C2'),
    ],
  },
  startingDetachment: [
    gbUnit(601, 'skimmer', 'Pell’s Cracked-Lens Refraction Dart', 'hover', 'A5', { hp: 160 }),
    ...gbSquad(602, 2, 'droid', 'Shard Skimmer', 'hover', 'A5'),
    ...gbSquad(604, 2, 'rocket', 'Vector Tripod', 'infantry', 'A5'),
  ],
  discoveries: [
    gbDisc(
      'gb06-eye-front-gardens',
      'B4',
      'Submerged Eye 1 — Front Gardens Weed Letters',
      'Genuine drowned road has weeds growing between painted letters, separating real turns from fabricated Index double doors.',
      'Passing skimmer shadow darkens glare over weed-split letters beneath six meters of water.',
      '[Sounding 1] Weeds growing between the painted letters mark the genuine drowned avenue at Front Gardens.'
    ),
    gbDisc(
      'gb06-eye-corner-shop',
      'C4',
      'Submerged Eye 2 — Corner Shop Rear Hatch',
      'Authentic delivery route bends past a hatch facing away from the show window while counterfeit eyes lure Index patrols into blind walls.',
      'Clean outline highlights the rear hatch past C4 while a counterfeit double-door reflection traps an Index Dart.',
      '[Sounding 2] Real path bends behind the show window; counterfeit address locks pursuing Index Dart against solid masonry.'
    ),
    gbDisc(
      'gb06-eye-bathhouse',
      'D2',
      'Submerged Eye 3 — Bathhouse Clothes-Rail Mark',
      'Third real mark sits under the bathhouse clothes rail; all three real soundings unlock the inspection-boat decoy call on a chosen false eye.',
      'Underside rail glint unlocks the inspection-boat lure icon over False Terrace (D4).',
      '[Sounding 3] All three genuine eyes verified; counterfeit evidence can now draw an inspection boat to a false address.'
    ),
    gbDisc(
      'gb06-dry-well-broadcast',
      'E1',
      'Dry Well Curved Score, Green-Door Certificate & Public Broadcast',
      'Rotating Pell’s cracked lens aligns the curved tile score; she puts Nim’s drowning memory on the public line, dissolving every false door white.',
      'Fan of white ripples radiates across Sunken Harbor as every counterfeit double door turns white and dissolves.',
      '[Public Line] Pell shares her first memory of Nim; all fabricated doors turn white and vanish across the harbor.'
    ),
  ],
  encounters: [
    gbEnc(
      'gb06-fabricated-door-traps',
      'D4',
      'E4',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Pursuing Index Darts trust counterfeit maps and nose straight into actual blind-court walls behind False Terrace.',
      '[False Terrace] Counterfeit street eyes trap Index patrols in blind masonry courts; Hard keeps a watcher at the second turn.'
    ),
    gbEnc(
      'gb06-seizure-launch-pursuit',
      'E3',
      'E5',
      'authored_public_event',
      'surrender',
      'Index police launch races up the real sea lane toward Pell’s return; any salvaged lens must be retaken before Collector Gate (E5).',
      '[Home Run] Police launch heads up the real sea lane after the false doors dissolve; block its passage to E5.'
    ),
  ],
  branches: [
    gbBranch(
      'deliver-dry-battery-photo',
      'Pair Darts for Dry Battery — Turning Porcelain Head',
      'Keep two Darts joined wing-tip to wing-tip carrying the B3 accumulator to the diver at C2, developing 100 traffic-cam frames showing the head turn.',
      {
        'glassbone.m6.battery_choice': 'delivered_diver',
        'glassbone.m6.porcelain_head_seen': true,
        'glassbone.m6.photo_recovered': true,
      }
    ),
    gbBranch(
      'keep-battery-searchlight',
      'Keep Dry Battery — Island Searchlight & Stained Mail',
      'Spend the car-park accumulator on a temporary island searchlight revealing the incoming sea lane; stained photographs later arrive by hospital mail.',
      {
        'glassbone.m6.battery_choice': 'kept_searchlight',
        'glassbone.m6.stained_photos_mailed': true,
        'glassbone.m6.photo_recovered': true,
      }
    ),
    gbBranch(
      'rescue-floating-lens-ramp',
      'Recover Pell’s Floating Lens From Tile Ramp Water',
      'Pell’s Dart goes down on the tile ramp; its floating optical case drifts into reachable water for Skimmer pickup before customs departure.',
      { 'glassbone.m6.floating_lens_recovered': true }
    ),
  ],
  lossConditionLabel: 'Pell’s guidance lens carried out through Collector gate (E5) or all recovery craft lost',
  checkpointLabel: 'Tile ramp sightline confirmed before Pell requests the public memory broadcast',
  silentCues: [
    gbCue(
      'gb06-silent-water-door',
      'comm:sfx:glassbone-water-door-brushes',
      'Counterfeit double-door decals slam white over open water ripples then dissolve as Pell broadcasts.',
      '[Open Water] Projected double doors slam across the ripples and dissolve white when Pell broadcasts.'
    ),
    gbCue(
      'gb06-silent-ship-horn',
      'sfx:amb_oneshot_ship_horn',
      'Inspection boat wake and police launch beacon arrow appear along the real sea lane from E5.',
      '[Sea Lane] Harbor horn and beacon wake signal the inspection boat or seizure launch departure.'
    ),
    gbCue(
      'gb06-silent-cache',
      'sfx:sleeper_spring',
      'Cloaked Shard-Cache silhouette snaps upward on the dry Car Park island to screen the return run.',
      '[Island Cache] Cloaked Shard-Cache springs from the dry car park roof to cover Pell’s return.'
    ),
    gbCue(
      'gb06-silent-head-turn',
      'comm:voice:glassbone-cast',
      'Six-frame superimposed photo contact strip visibly shifts the porcelain head toward the back seats of the Nine.',
      '[Photographs] Two frames superimposed in car-park light reveal the porcelain head turning toward the back seats.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['glassbone.m5.pell_confessed_bell'],
    emittedFlags: {
      'glassbone.m6.completed': true,
      'glassbone.m6.public_memory_broadcast': true,
      'glassbone.m6.false_doors_dissolved': true,
      'glassbone.m6.locker_token_28_82': true,
      'glassbone.m6.enamel_left_for_tik': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'sunken_harbor',
      'automatedDockCrane',
      'skyGardenTerrace',
      'WATER',
      'skimmer',
      'comm-tidal-and-waterline-states',
      'comm-glassbone-courier-props',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:theme-sunken-harbor-tide',
      'sfx:amb_harbor',
      'sfx:amb_oneshot_ship_horn',
      'sfx:sleeper_spring',
      'comm:sfx:glassbone-water-door-brushes',
      'comm:voice:glassbone-cast',
    ],
    commandHeightNotes:
      'Submerged residential roof ridges and weed-split address decals read beneath semi-transparent water while Car Park island (B3) and Dry Well (E1) anchor clean visual landmarks.',
  },
};

export const GLASSBONE_07_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-07',
  issueNumber: 371,
  sourceSheet: 'docs/campaign/operations/glassbone/07.md',
  seed: 37107,
  mapOverrides: {
    theme: 'megacity',
    forceNight: false,
    neonRain: true,
    sightLimitRadiusTiles: 12,
    spawnCoord: 'B5',
    rivalSpawnCoords: ['E5'],
    starterVitrixCoord: 'C5',
    starterScrapCoord: 'A5',
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'offstage_road',
      west: 'offstage_road',
      offstageDestinations: [
        {
          id: 'pentad_transmitter_line',
          name: 'Transmitter Through Line',
          edge: 'west',
          anchorCoord: 'A1',
          widthTiles: 4,
        },
        {
          id: 'missing_high_street_north',
          name: 'Empty High Street Extension',
          edge: 'north',
          anchorCoord: 'C1',
          widthTiles: 3,
        },
      ],
    },
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'courtyard',
      C1: 'street',
      D1: 'courtyard',
      E1: 'courtyard',
      A2: 'street',
      B2: 'street',
      C2: 'street',
      D2: 'street',
      E2: 'courtyard',
      A3: 'street',
      B3: 'courtyard',
      C3: 'street',
      D3: 'street',
      E3: 'courtyard',
      A4: 'street',
      B4: 'courtyard',
      C4: 'street',
      D4: 'street',
      E4: 'street',
      A5: 'courtyard',
      B5: 'courtyard',
      C5: 'courtyard',
      D5: 'courtyard',
      E5: 'courtyard',
    },
    roads: [
      gbRoad(
        'gb07-recovery-rail-loop',
        'Recovery Train Ring & Wash Siding',
        ['E5', 'E4', 'E3', 'E2', 'D2', 'C2', 'B2', 'A2', 'A1', 'B1', 'C1', 'D1', 'E1'],
        ['E5', 'C2']
      ),
      gbRoad(
        'gb07-signal-circuit',
        'South, Turntable & High Signal Road',
        ['B5', 'B4', 'C4', 'C3', 'B3', 'B2', 'B1'],
        ['B5', 'C3']
      ),
      gbRoad(
        'gb07-milk-higher-lane',
        'Milk Street, Empty Terrace & Rear Lane',
        ['E4', 'D4', 'C4', 'B4', 'A4', 'A3', 'B3'],
        ['E4', 'A3']
      ),
    ],
    crossings: [
      gbCross('gb07-turntable-lock', 'Central Turntable Span', 'bridge', 'C3', 'C2'),
      gbCross('gb07-rear-film-lane', 'Film Club Rear Lane', 'alley', 'A3', 'B3'),
      gbCross('gb07-north-stair-cut', 'North Stair Signal Footway', 'path', 'D2', 'D1'),
    ],
  },
  startingDetachment: [
    ...gbSquad(701, 2, 'engineer', 'Prism Gyro-Node', 'infantry', 'B5'),
    ...gbSquad(703, 4, 'droid', 'Shard Skimmer', 'hover', 'B5'),
    ...gbSquad(707, 2, 'tank', 'Obsidian Wraith', 'tracked', 'B5'),
    ...gbSquad(709, 3, 'rocket', 'Vector Tripod', 'infantry', 'B5'),
  ],
  discoveries: [
    gbDisc(
      'gb07-south-signal-box',
      'B4',
      'South Signal Box & Companion Handle Timetable',
      'Capturing South on foot (Gyro-Node or pair of Tripods) reveals East and High companion handles plus the three-pass recovery train schedule.',
      'Overhead signal wire lights amber-to-cyan along B4; timetable board lists three 90-second circuits.',
      '[South Signal] Brick signal room opens; East (E2) and High (B1) handles must match before the third lap.'
    ),
    gbDisc(
      'gb07-number-18-curtain',
      'A3',
      'Number 18 Curtain Shadow & Film Club Rear Room',
      'Hanging a curtain between laundry poles casts a child’s alligator shadow, leading behind bricked Film Club windows to two "yesterday’s tenants."',
      'Skimmer pair hangs a white curtain between poles; alligator hand-shadow points straight at Film Club’s rear alley.',
      '[Higher Street] Two tenants recognize the same cutlery behind Film Club; offer shelter or keep their dark room private.'
    ),
    gbDisc(
      'gb07-unfinished-high-sign',
      'C1',
      'Public Corrections & Unfinished HIGH Street Sign',
      'As green-door illusions dissolve across empty asphalt, ground collision stays unchanged and the final street correction ends on a sign reading HIGH.',
      'Reflected apartment facades blink out over flat older paving while the street sign freezes on HIGH.',
      '[Glass Corrections] Reflected terraces vanish without altering pavement collision; the last sign stops at HIGH.'
    ),
    gbDisc(
      'gb07-black-car-nim-seal',
      'C2',
      'Wash Siding Black Car & Nim’s Thank-You Recording',
      'Once wash brushes touch the slowed train, a Node enters the intact rear black car; Rill or surviving M5 volunteers vouch, saving Nim’s recording.',
      'Enormous wash brushes sweep past rear black glass while the clerks’ tally vote flips to keep their years.',
      '[Nim] "I am very grateful to you for those doors." Clerks vote to keep their years; Night Service records survive.'
    ),
  ],
  encounters: [
    gbEnc(
      'gb07-terrace-recapture-platoon',
      'D4',
      'E5',
      'authored_public_event',
      'reroute_alternate_road',
      'Raincoat Skimmers, Halo unit, and Tripods march across Empty Terrace toward your nearest signal box; Gentle pauses them at D4.',
      '[Index Recapture] Platoon advances through Empty Terrace to flip occupied signal boxes back.'
    ),
    gbEnc(
      'gb07-rear-lane-drone-sortie',
      'A4',
      'E5',
      'patrol_schedule',
      'quiet_stretch',
      'Later laps send a rear-lane crew and drone flight; Halo Null-Stalker suppresses drones safely clear of the track.',
      '[Drone Counterplay] Keep Halo Null-Stalker suppression clear of the rail — Phase-Null Pulse on track will derail the train.'
    ),
  ],
  branches: [
    gbBranch(
      'last-lap-diversion-shelter',
      'Divert on Last Valid Lap & Open Film Club Shelter',
      'Hold all three boxes for lap 3, clear the turntable for 20s, open Film Club shelter for the underpass follow spot, and preserve Nim’s recording.',
      {
        'glassbone.m7.number_18_choice': 'shelter',
        'glassbone.m7.diverted_on_last_valid_lap': true,
        'glassbone.m7.nim_message_preserved': true,
      }
    ),
    gbBranch(
      'east-first-privacy-token',
      'Take East Signal First & Keep Dark Room Private',
      'Take East box first to read South’s timetable, leave the Film Club rear room private so residents return a South token if lost, and keep Nim’s message.',
      {
        'glassbone.m7.number_18_choice': 'privacy',
        'glassbone.m7.south_token_fallback_ready': true,
        'glassbone.m7.nim_message_preserved': true,
      },
      {
        orderIds: [
          'gb07-unfinished-high-sign',
          'gb07-south-signal-box',
          'gb07-number-18-curtain',
          'gb07-black-car-nim-seal',
        ],
      }
    ),
  ],
  lossConditionLabel:
    'Recovery train derails (including Phase-Null Pulse), black car destroyed, or train reaches Transmitter',
  checkpointLabel: 'All three signal boxes held before turntable lock',
  silentCues: [
    gbCue(
      'gb07-silent-horn-cut',
      'sfx:maglev_horn',
      'Overhead wire links pulse green across B4, E2, B1; train horn wave abruptly cuts off as giant wash brushes sweep in.',
      '[Wash Siding] Maglev horn cuts off as the train slows; enormous wash brushes dominate the quiet.'
    ),
    gbCue(
      'gb07-silent-brushes',
      'comm:sfx:glassbone-water-door-brushes',
      'Spinning blue wash-brush chevrons lock onto the rear black car, visually committing arrival.',
      '[Committed] Wash brushes brush the glass — black car is safely locked inside the siding.'
    ),
    gbCue(
      'gb07-silent-air',
      'sfx:air_rush',
      'Halo Null-Stalker danger ring outlines the track hazard zone in amber before any Phase-Null Pulse commitment.',
      '[Phase-Null Hazard] Red rail-warning ring shows exact derailment risk zone before pulse activation.'
    ),
    gbCue(
      'gb07-silent-nim',
      'comm:voice:glassbone-cast',
      'Four false-start tape clicks play out as waveform bars before Nim’s steady message appears.',
      '[Nim — Black Car] Four false starts, then: "I am very grateful to you for those doors."'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: [
      'glassbone.m2.rill_released',
      'glassbone.m5.surviving_volunteers_count',
      'glassbone.m6.public_memory_broadcast',
    ],
    emittedFlags: {
      'glassbone.m7.completed': true,
      'glassbone.m7.years_voted_kept': true,
      'glassbone.m7.nim_message_preserved': true,
      'glassbone.m7.black_car_intact': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'maglev_train',
      'stealth_biopark_tree',
      'alleyStarlightCinema',
      'interceptor',
      'logistics_drone',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:ghost-frequency',
      'sfx:maglev_horn',
      'sfx:air_rush',
      'comm:sfx:glassbone-water-door-brushes',
      'comm:voice:glassbone-cast',
    ],
    commandHeightNotes:
      'Overhead signal wire telemetry links South/East/High boxes; Phase-Null Pulse derailment radius displays clearly over rails, and vanishing facade reflections leave underlying asphalt collision untouched.',
  },
};

export const GLASSBONE_08_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-08',
  issueNumber: 372,
  sourceSheet: 'docs/campaign/operations/glassbone/08.md',
  seed: 37208,
  mapOverrides: {
    theme: 'acid_marsh',
    forceNight: true,
    neonRain: true,
    sightLimitRadiusTiles: 9,
    spawnCoord: 'A1',
    rivalSpawnCoords: ['D1', 'E4'],
    outerWorld: {
      defaultStyle: 'receding_city',
      south: 'water',
      east: 'water',
      west: 'slopes',
      offstageDestinations: [
        { id: 'baths_depot_apron', name: 'Baths Depot Staging Apron', edge: 'north', anchorCoord: 'A1', widthTiles: 3 },
        {
          id: 'storm_shore_sea',
          name: 'Storm Shore Breakwater',
          edge: 'east',
          anchorCoord: 'E1',
          surface: 'water',
          widthTiles: 3,
        },
      ],
    },
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'courtyard',
      C1: 'street',
      D1: 'courtyard',
      E1: 'courtyard',
      A2: 'courtyard',
      B2: 'street',
      C2: 'street',
      D2: 'street',
      E2: 'courtyard',
      A3: 'street',
      B3: 'courtyard',
      C3: 'courtyard',
      D3: 'street',
      E3: 'courtyard',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'street',
      A5: 'deep_water',
      B5: 'courtyard',
      C5: 'marsh',
      D5: 'street',
      E5: 'courtyard',
    },
    cellElevations: {
      A1: 0.44,
      B1: 0.42,
      D1: 0.42,
      B2: 0.36,
      D2: 0.32,
      D4: 0.28,
      B4: 0.24,
      C3: 0.2,
      A5: -0.18,
    },
    roads: [
      gbRoad(
        'gb08-ear-spiral',
        'Four-Flight Ear Spiral Descent',
        ['A1', 'B1', 'B2', 'C2', 'D2', 'E2', 'D3', 'D4', 'C4', 'B4', 'B3', 'C3'],
        ['A1', 'B4']
      ),
      gbRoad(
        'gb08-outer-rim-bypass',
        'Private Baths, Back Corridor & Treatment Ward',
        ['A1', 'A2', 'A3', 'A4', 'B4', 'B5', 'C5', 'D5', 'E5', 'E4'],
        ['A2', 'B5']
      ),
    ],
    crossings: [
      gbCross('gb08-flight-1-2', 'First to Second Light Passage', 'ramp', 'B2', 'D2'),
      gbCross('gb08-locker-82-crawl', 'Locker 82 Service Desk Crawl', 'alley', 'E2', 'D3'),
      gbCross('gb08-flight-3-4', 'Low Landing Spiral Ramp', 'ramp', 'D4', 'B4'),
      gbCross('gb08-freight-door', 'Opaque Freight Office Doorway', 'portal', 'B3', 'C3'),
    ],
  },
  startingDetachment: [
    ...gbSquad(801, 2, 'engineer', 'Prism Gyro-Node', 'infantry', 'A1'),
    ...gbSquad(803, 3, 'droid', 'Shard Skimmer', 'hover', 'A1'),
    ...gbSquad(806, 2, 'rocket', 'Vector Tripod', 'infantry', 'A1'),
    gbUnit(808, 'dropship', 'Veil Manta Airlift', 'air', 'A1', { hp: 220 }),
    gbUnit(809, 'engineer', 'Pell’s Municipal Inspection Chassis', 'infantry', 'A1', { hp: 150 }),
  ],
  discoveries: [
    gbDisc(
      'gb08-perforated-locker-mirror',
      'B3',
      'Perforated Mirror & Eight Locker Claim Discs',
      'Walking a machine beside an E2 latch reveals a bright circle in B3’s mirror for the four dry backed lockers (28, 82, blanket, custodian).',
      'Four pinpoints of light shine cleanly through B3’s perforated mirror mask while wet lockers show dark drain ripples.',
      '[Locker Game] Mirror mask separates dry backed lockers (including 28 & 82) from wet drain traps.'
    ),
    gbDisc(
      'gb08-locker-82-program',
      'E2',
      'Locker 28 Key & Locker 82 Recital Program',
      'Locker 28 holds Vera’s kitchen key; Locker 82 opens a crawl-through to Service Desk carrying a folded piano program signed by Tack.',
      'Locker 82 rear plate swings inward toward D3 revealing folded soap-scented recital sheets.',
      '[Locker 82] Crawl-through bypasses the third guard barrier; torn piano program bears Tack’s name.'
    ),
    gbDisc(
      'gb08-fourth-light-silence',
      'B4',
      'Fourth Stair Light — Link Drop & Pool-Drain Choir Cutoff',
      'Bringing up the fourth lantern completes the twelve-foot evacuation arrow, drops collective command chatter, and cuts the pool-drain choir completely.',
      'All four stair lanterns lock on; overhead drain sound wave flattens to total silence over the lit pool.',
      '[Last Light] Collective chatter and pool-drain children’s choir cut dead; army halts at B4 while Pell enters alone.'
    ),
    gbDisc(
      'gb08-private-freight-basket',
      'C3',
      'Opaque Freight Office & Piano-Lesson Card Back',
      'Inner freight office stays opaque as Pell enters alone, sending out one still image of the weight basket above the grease-bound Bell.',
      'Opaque doorway hides the inner room; still frame shows wire weight basket above slow spokes in black grease.',
      '[Pell] "What’s on the back of that business card, really?" — "A price for piano lessons."'
    ),
  ],
  encounters: [
    gbEnc(
      'gb08-catwalk-claim-guards',
      'E4',
      'E4',
      'authored_public_event',
      'reroute_alternate_road',
      'Four receivership guards climb through tall catwalk windows at Third light; fallen clothes trolley offers bottom-ramp cover.',
      '[Bathers’ Catwalk] Claim guards enter with furniture dollies; intercept any dolly carrying Pell’s chassis before A1.'
    ),
    gbEnc(
      'gb08-wet-locker-clerks',
      'E3',
      'A1',
      'witnessed_evidence',
      'quiet_stretch',
      'Opening a wet locker spills items through the E3 drain and alerts two red claim clerks along the outer walkway.',
      '[Drain Spill] Wet locker wakes red claim clerks on the outer rim; race them to the drain or pick dry lockers.'
    ),
  ],
  branches: [
    gbBranch(
      'tripods-one-node-no-reserve',
      'Standard Tripod Loadout — One Node & Reserve Left on Roof',
      'Keep two Vector Tripods, finish all four stair lights with one surviving Node and the roof reserve untouched, and keep the inner room private.',
      {
        'glassbone.m8.loadout': 'standard_tripods',
        'glassbone.m8.single_node_no_reserve': true,
        'glassbone.m8.inner_room_private': true,
      },
      { forcePreset: 'minimum_surviving' }
    ),
    gbBranch(
      'cauterizer-trade-second-flight',
      'Depot Cauterizer Hex Trade & Second Reserve Flight',
      'Trade two Vector Tripods for two Cauterizer Hexes plus a second Manta reserve flight before ion closure; keep the dry locker rubber blanket for M9.',
      {
        'glassbone.m8.loadout': 'cauterizer_trade',
        'glassbone.m8.locker_blanket_kept': true,
        'glassbone.m8.second_reserve_flown': true,
      },
      {
        forcePreset: 'custom',
        customUnits: [
          ...gbSquad(821, 2, 'engineer', 'Prism Gyro-Node', 'infantry', 'A1'),
          ...gbSquad(823, 3, 'droid', 'Shard Skimmer', 'hover', 'A1'),
          ...gbSquad(826, 2, 'purge', 'Cauterizer Hex', 'infantry', 'A1'),
          gbUnit(828, 'dropship', 'Veil Manta Airlift', 'air', 'A1', { hp: 220 }),
          gbUnit(829, 'engineer', 'Pell’s Municipal Inspection Chassis', 'infantry', 'A1', { hp: 150 }),
        ],
      }
    ),
  ],
  lossConditionLabel: 'Both Prism Gyro-Nodes lost or Pell’s disabled chassis wheeled out through Outer apron',
  checkpointLabel: 'First two spiral flights illuminated before ion storm closes roof jumps',
  silentCues: [
    gbCue(
      'gb08-silent-storm-strips',
      'sfx:ion_thunder',
      'Apron weather board rolls dark storm strips downward after both Nodes reach hard cover; porter towel cutaway marks last safe landing.',
      '[Ion Storm] Two-minute storm closure board rolls across the apron; airborne Manta completes safe offload before grounding.'
    ),
    gbCue(
      'gb08-silent-manta',
      'sfx:airlift',
      'Courtyard landing chevrons link Palm Court -> Staff Court and Back Corridor -> Damaged Court under 20-tile jumps.',
      '[Veil Manta] Reserve Skimmers offload safely onto dry courtyards before storm grounding.'
    ),
    gbCue(
      'gb08-silent-choir-cut',
      'comm:sfx:glassbone-bath-shoes-freight',
      'Clean ceramic shoe clicks cross tile landings while pool-drain choir ripples stop abruptly on the fourth lantern.',
      '[Fourth Light] Ceramic steps halt at the lit pool; pool-drain choir disappears completely.'
    ),
    gbCue(
      'gb08-silent-basket',
      'comm:voice:glassbone-cast',
      'Opaque freight door holds closed while Pell’s silhouette nods once and transmits a still photograph of the basket.',
      '[Private Room] Inner room stays opaque; Pell chooses the weight-ticket image over the slowly turning Bell.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['glassbone.m6.locker_token_28_82', 'glassbone.m7.completed', 'glassbone.outdoor_screen_dog'],
    emittedFlags: {
      'glassbone.m8.completed': true,
      'glassbone.m8.bell_located_freight_office': true,
      'glassbone.m8.piano_lesson_card_verified': true,
      'glassbone.m8.locker_blanket_kept': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'gauntlet_blackout',
      'dropship',
      'RAMP',
      'CLIFF',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-glassbone-courier-props',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:sunken-garden',
      'sfx:ion_thunder',
      'sfx:airlift',
      'comm:sfx:glassbone-bath-shoes-freight',
      'comm:voice:glassbone-cast',
    ],
    commandHeightNotes:
      'Open-air ear spiral reads all four descending stair landings cleanly; C3 Freight Office roof remains sealed opaque until Pell crosses solo, with zero live view through walls.',
  },
};

export const GLASSBONE_09_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-09',
  issueNumber: 373,
  sourceSheet: 'docs/campaign/operations/glassbone/09.md',
  seed: 37309,
  mapOverrides: {
    theme: 'megacity',
    forceNight: true,
    neonRain: true,
    sightLimitRadiusTiles: 12,
    spawnCoord: 'A1',
    rivalSpawnCoords: ['C1', 'D1'],
    starterVitrixCoord: 'B1',
    starterScrapCoord: 'E1',
    outerWorld: {
      defaultStyle: 'receding_city',
      south: 'slopes',
      east: 'offstage_road',
      offstageDestinations: [
        {
          id: 'chitin_mine_filter_east',
          name: 'Quarry Filter Passage (Chitin 04:19)',
          edge: 'east',
          anchorCoord: 'E4',
          widthTiles: 3,
        },
        {
          id: 'red_freight_escape_north',
          name: 'Red Freight Receiver Spur',
          edge: 'north',
          anchorCoord: 'D1',
          widthTiles: 3,
        },
      ],
    },
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'courtyard',
      C1: 'courtyard',
      D1: 'courtyard',
      E1: 'courtyard',
      A2: 'street',
      B2: 'courtyard',
      C2: 'street',
      D2: 'courtyard',
      E2: 'street',
      A3: 'street',
      B3: 'courtyard',
      C3: 'courtyard',
      D3: 'courtyard',
      E3: 'street',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'courtyard',
      A5: 'courtyard',
      B5: 'shallow_water',
      C5: 'shallow_water',
      D5: 'shallow_water',
      E5: 'courtyard',
    },
    cellElevations: {
      A1: 0.36,
      B1: 0.36,
      C1: 0.36,
      D1: 0.36,
      E1: 0.36,
      A2: 0.3,
      A3: 0.24,
      A4: 0.2,
      B4: 0.2,
      C4: 0.2,
      D4: 0.2,
      E4: 0.2,
    },
    roads: [
      gbRoad(
        'gb09-north-surface-rim',
        'Surface Yard & Maintenance Rim Road',
        ['A1', 'B1', 'C1', 'D1', 'E1', 'E2', 'E3', 'E4'],
        ['A1', 'E1']
      ),
      gbRoad(
        'gb09-common-bell-floor',
        'Freight Desk Through Three Drying Halls to Filter Plate',
        ['A1', 'A2', 'A3', 'A4', 'B4', 'C4', 'D4', 'E4'],
        ['A4', 'C4', 'E4']
      ),
      gbRoad(
        'gb09-shutter-back-comb',
        'Laundry Court, Rail Court & Dryers Teeth',
        ['A2', 'B2', 'B3', 'C2', 'C3', 'D2', 'D3', 'E2'],
        ['B2', 'C2']
      ),
    ],
    crossings: [
      gbCross('gb09-north-ramp-a2', 'Single Surviving North Vehicle Ramp', 'ramp', 'A1', 'A2'),
      gbCross('gb09-shutter-one', 'Drying Hall Shutter One (Sliding Bolt)', 'portal', 'B4', 'B3'),
      gbCross('gb09-shutter-two', 'Drying Hall Shutter Two (Island Floor)', 'portal', 'C4', 'C3'),
      gbCross('gb09-shutter-three', 'Drying Hall Shutter Three (Reversed Motor)', 'portal', 'D4', 'D3'),
      gbCross('gb09-breach-ford', 'Low Bath & Breach Water Detour', 'ford', 'B5', 'C5'),
    ],
  },
  startingDetachment: [
    gbUnit(901, 'engineer', 'Stair Wing Prism Gyro-Node 1 (Bell Lifter)', 'infantry', 'A3', { hp: 160 }),
    gbUnit(902, 'engineer', 'Stair Wing Prism Gyro-Node 2 (Spare Carrier)', 'infantry', 'A3', { hp: 160 }),
    ...gbSquad(903, 3, 'tank', 'Stair Wing Obsidian Wraith', 'tracked', 'A3'),
    ...gbSquad(906, 4, 'droid', 'Stair Wing Shard Skimmer', 'hover', 'A3'),
    ...gbSquad(910, 2, 'scout', 'Surface Yard Refractor Delta-Bike', 'wheeled', 'A1'),
  ],
  discoveries: [
    gbDisc(
      'gb09-towel-cart-prop',
      'B4',
      'Abandoned Towel Cart & Pre-Lift Shutter Prop',
      'Before lifting the Bell, following the rolling towel cart reveals laundry court connections so a fast unit can prop Shutter 1 in advance.',
      'Empty towel cart rolls along the dark weight-reflective floor through the first drying court.',
      '[Free Look] Investigating the towel cart lets your tactician prop the first shutter before the beacon activates.'
    ),
    gbDisc(
      'gb09-bell-0410-lift',
      'A4',
      '04:10 Gyro-Node Lift & Beacon Activation',
      'Dropping a Prism Gyro-Node into the grease at A4 exposes full gyro rings, strips cloak, slows carrier speed (-35%), and locks security shutters.',
      'Full luminous gyro rings spin around the Bell as hot-water pipes jump in their clips and every receiver turns.',
      '[04:10 — Bell Lifted] Beacon broadcast active; Gyro-Node can no longer hide and moves at heavy carrier pace.'
    ),
    gbDisc(
      'gb09-coat-tag-storm',
      'C2',
      'Cloakroom Glove Scanner, Paper Tag Storm & Droid-Only Platform',
      'Trading a dry blanket for the second rubber glove unlocks a storm of white tags and an overhead platform carrying two ordinary droids only (never the Bell).',
      'Hundred white cloakroom paper tags flutter across Rail Court while overhead sling lights for ordinary droids only.',
      '[Who Owns the Coat?] Paper tag storm fills Rail Court; overhead platform carries ordinary droids only, never the Bell.'
    ),
    gbDisc(
      'gb09-filter-plate-receipt',
      'E4',
      'Filter Plate Weight Transfer & Signed Receipt (04:10 -> 04:19)',
      'Bell sits on the E4 scale until the Mantis Stalker’s feet close firmly around it and the municipal dial clears; only then does Pell sign the receipt.',
      'Mantis Stalker rear legs brace wide around the Bell; municipal scale needle drops to zero and the receipt stamps.',
      '[Pell] "Can you see that it has it?" — "Yes." — "Would you say it again, please, with my name?"'
    ),
  ],
  encounters: [
    gbEnc(
      'gb09-shutter-two-pincer',
      'C5',
      'C1',
      'authored_public_event',
      'reroute_alternate_road',
      'Opening Shutter 2 dispatches two light receiver groups (north yard + Breach pursuit); Gentle routes both to the northern court.',
      '[Second Shutter] Two light receiver teams roll out — one toward Surface Yard, one up through the Breach.'
    ),
    gbEnc(
      'gb09-shutter-three-ambush',
      'D2',
      'D1',
      'patrol_schedule',
      'surrender',
      'Reversed third motor winds up swinging overalls; Hard holds one wing in ambush at D2, with zero infinite spawns after door 3.',
      '[Third Shutter] Withdraw holding guard or cut Dryers power at D2; no infinite reinforcements follow the third door.'
    ),
  ],
  branches: [
    gbBranch(
      'trade-blanket-paper-tag',
      'Trade Dry Blanket — Paper Tag Storm & Bell Ring Tag',
      'Trade a B2 or M8 locker blanket for the sleeve glove, trigger the paper tag storm, run ordinary droids on the overhead platform, and catch a tag on the Bell.',
      {
        'glassbone.m9.coat_choice': 'traded_blanket',
        'glassbone.m9.paper_tag_on_bell': true,
        'glassbone.m9.laundry_platform_unlocked': true,
      }
    ),
    gbBranch(
      'leave-sleeve-rail-warning',
      'Leave Sleeve Tent — Breach Patrol Rail Warning',
      'Leave the girl’s sleeve tent untouched so she shakes the overhead laundry rail whenever a receiver patrol enters Breach (C5).',
      {
        'glassbone.m9.coat_choice': 'left_sleeve',
        'glassbone.m9.breach_rail_warning': true,
        'glassbone.m9.paper_tag_on_bell': false,
      }
    ),
    gbBranch(
      'threshold-drop-recovery',
      'Recover Dropped Bell at Shutter Threshold',
      'Carrier falls on a shutter sill; spare Prism Gyro-Node recovers the Bell cleanly before receivers carry it to Red freight (D1).',
      { 'glassbone.m9.threshold_recovery_verified': true }
    ),
  ],
  lossConditionLabel: 'Original Singularity Core carried out through Red freight shed (D1)',
  checkpointLabel: 'Bell lifted from Freight desk before first shutter opens (and again at Baskets)',
  silentCues: [
    gbCue(
      'gb09-silent-freight-noises',
      'comm:sfx:glassbone-bath-shoes-freight',
      'Three ordinary freight-noise icons (pipe clip jump, sliding bolt clank, roller lift) — zero third chime note anywhere on screen.',
      '[Three Freight Noises] Pipes jump, bolts slide, and overalls wind upward; nobody here knows the sound of the third note.'
    ),
    gbCue(
      'gb09-silent-beacon',
      'sfx:relic_pickup',
      'Global golden beacon ring pulses visibly across the entire map on the Bell carrier and disables stealth overlays.',
      '[Beacon Active] Carrier cloaking disabled; global beacon exposes the Bell across all three drying halls.'
    ),
    gbCue(
      'gb09-silent-split',
      'sfx:prism_refract',
      'Obsidian Wraith splitting beams arc through opened shutter bays onto exposed company sentry lines.',
      '[Prism Split] Opened shutter exposes the sentry row to refracting Wraith beams.'
    ),
    gbCue(
      'gb09-silent-receipt',
      'comm:voice:glassbone-cast',
      'Municipal scale needle swings to zero as Mantis feet brace wide, then Pell stamps and signs the duplicate receipt.',
      '[04:19 Handover] Mantis Stalker bears full weight of the Bell; receipt prints and Pell signs after acceptance.'
    ),
    gbCue(
      'gb09-silent-two-note',
      'chime:2note:glassbone',
      'Two-note departure interval pulses without a third bar as the mine passage appears on the city map.',
      '[Two Notes Only] Two familiar tones mark the handoff; the third note waits for the Fracture.',
      false
    ),
  ],
  carryover: {
    acceptedHistoryFlags: [
      'glassbone.m8.bell_located_freight_office',
      'glassbone.m8.locker_blanket_kept',
      'glassbone.m2.rill_released',
    ],
    emittedFlags: {
      'glassbone.m9.completed': true,
      'glassbone.m9.core_handed_to_chitin_0419': true,
      'glassbone.m9.receipt_signed_after_acceptance': true,
      'glassbone.m9.paper_tag_on_bell': true,
      'glassbone.m9.third_note_unknown': true,
    },
    sharedBattleLink: 'chitin-09',
  },
  localProduction: {
    propsAndArt: [
      'glassbone_mirror_prism',
      'skimmer',
      'singularity_core',
      'alleyWashCourt',
      'comm-paper-receipt-and-stamp-kit',
      'comm-glassbone-courier-props',
      'comm-working-shutters-and-windows',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:singularity-chase',
      'sfx:relic_pickup',
      'sfx:prism_refract',
      'chime:2note:glassbone',
      'comm:sfx:glassbone-bath-shoes-freight',
      'comm:voice:glassbone-cast',
      'voice:packaged:glassbone:relic_picked_up',
    ],
    commandHeightNotes:
      'Comb-tooth maintenance courts stay uncovered north of the common Bell floor; dark floor mirrors weight numbers, paper tag storm reads over C2/C4, and municipal dial clears visibly at E4.',
    sharedBattleKey: 'day-12-core-relay-0410',
  },
};

export const GLASSBONE_MISSIONS_06_TO_09: readonly AuthoredCampaignMission[] = Object.freeze([
  GLASSBONE_06_MISSION,
  GLASSBONE_07_MISSION,
  GLASSBONE_08_MISSION,
  GLASSBONE_09_MISSION,
]);
