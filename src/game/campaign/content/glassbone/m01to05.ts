/**
 * Authored Glassbone Collective missions 01–05 (#365–#369):
 *   01. The long way round (55x75, Blackout Megaplex)
 *   02. Night pharmacy (75x90, The hospital steps)
 *   03. A city in arrears (120x120, Quadrant Megaplex)
 *   04. Signed in passing (125x70, Maglev Ringline — opposite bank of Ironbloom 04)
 *   05. Side effects (125x130, Neon Undercity)
 *
 * Pure deterministic data module: zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import type {
  CampaignCrossingKind,
  CampaignCrossingSpec,
  CampaignMovementClass,
  CampaignRoadSpec,
} from '../../../map/campaign/types.js';
import type { CampaignRehearsalDetachmentUnit } from '../../rehearsal/types.js';
import type { SurveyGridCoord } from '../../types.js';
import type {
  AuthoredCampaignMission,
  AuthoredMissionBranchSpec,
  AuthoredMissionDiscovery,
  AuthoredMissionEncounter,
  AuthoredMissionSilentCue,
} from '../missionKit.js';

export const ALL_LANE_CLASSES: readonly CampaignMovementClass[] = Object.freeze([
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
]);

export function gbUnit(
  id: number,
  type: string,
  label: string,
  movementClass: CampaignMovementClass,
  coord: SurveyGridCoord,
  opts?: { readonly hp?: number; readonly borrowed?: boolean; readonly carryingParcelId?: string | null }
): CampaignRehearsalDetachmentUnit {
  return { id, type, label, movementClass, coord, ...(opts ?? {}) };
}

export function gbSquad(
  startId: number,
  count: number,
  type: string,
  prefix: string,
  movementClass: CampaignMovementClass,
  coord: SurveyGridCoord,
  borrowed?: boolean
): CampaignRehearsalDetachmentUnit[] {
  const out: CampaignRehearsalDetachmentUnit[] = [];
  for (let i = 0; i < count; i++) {
    out.push(
      gbUnit(startId + i, type, `${prefix} ${i + 1}`, movementClass, coord, borrowed ? { borrowed } : undefined)
    );
  }
  return out;
}

export function gbDisc(
  id: string,
  coord: SurveyGridCoord,
  label: string,
  summary: string,
  visualCue: string,
  captionFallback: string,
  witnessRequired = true
): AuthoredMissionDiscovery {
  return { id, coord, label, witnessRequired, summary, visualCue, captionFallback };
}

export function gbEnc(
  id: string,
  coord: SurveyGridCoord,
  originCoord: SurveyGridCoord,
  triggerKind: AuthoredMissionEncounter['triggerKind'],
  clearedOutcome: AuthoredMissionEncounter['clearedOutcome'],
  telegraphVisual: string,
  captionFallback: string
): AuthoredMissionEncounter {
  return { id, coord, originCoord, triggerKind, clearedOutcome, telegraphVisual, captionFallback };
}

export function gbCue(
  id: string,
  audioCueId: string,
  visualEquivalent: string,
  captionText: string,
  critical = true
): AuthoredMissionSilentCue {
  return { id, audioCueId, visualEquivalent, captionText, critical };
}

export function gbBranch(
  id: string,
  title: string,
  summary: string,
  emittedCarryoverFlags: Readonly<Record<string, boolean | string | number>>,
  opts?: {
    readonly orderIds?: readonly string[];
    readonly optionalSideJobCompleted?: boolean;
    readonly forcePreset?: AuthoredMissionBranchSpec['forcePreset'];
    readonly customUnits?: readonly CampaignRehearsalDetachmentUnit[];
  }
): AuthoredMissionBranchSpec {
  return { id, title, summary, emittedCarryoverFlags, ...(opts ?? {}) };
}

export function gbRoad(
  id: string,
  name: string,
  cells: readonly SurveyGridCoord[],
  aprons: readonly SurveyGridCoord[],
  cls: CampaignRoadSpec['cls'] = 'arterial'
): CampaignRoadSpec {
  return {
    id,
    name,
    cls,
    cells,
    widthTiles: 3,
    vehicleLane: true,
    convoyApronCells: aprons,
    minConvoyApronTiles: 4,
  };
}

export function gbCross(
  id: string,
  name: string,
  kind: CampaignCrossingKind,
  from: SurveyGridCoord,
  to: SurveyGridCoord,
  allowedClasses: readonly CampaignMovementClass[] = ALL_LANE_CLASSES
): CampaignCrossingSpec {
  return { id, name, kind, from, to, widthTiles: 3, publicWalkway: true, allowedClasses };
}

export const GLASSBONE_01_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-01',
  issueNumber: 365,
  sourceSheet: 'docs/campaign/operations/glassbone/01.md',
  seed: 36501,
  mapOverrides: {
    theme: 'megacity',
    forceNight: true,
    neonRain: true,
    sightLimitRadiusTiles: 9,
    spawnCoord: 'C5',
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'receding_city',
      south: 'offstage_road',
      offstageDestinations: [
        { id: 'saint_orra_wards', name: 'Saint Orra Upper Wards', edge: 'north', anchorCoord: 'C1', widthTiles: 3 },
        {
          id: 'garment_dispatch_south',
          name: 'Blackout Dispatch Lane',
          edge: 'south',
          anchorCoord: 'C5',
          widthTiles: 3,
        },
      ],
    },
    cellSurfaces: {
      C5: 'street',
      B5: 'street',
      D5: 'courtyard',
      E5: 'street',
      A5: 'street',
      A4: 'street',
      A3: 'street',
      A2: 'street',
      A1: 'street',
      B1: 'street',
      C1: 'courtyard',
      D1: 'courtyard',
      B3: 'seep',
      C3: 'seep',
      D3: 'courtyard',
      D4: 'courtyard',
      E4: 'courtyard',
      E3: 'street',
      E2: 'street',
      D2: 'street',
      C2: 'street',
      B2: 'street',
    },
    cellElevations: {
      B3: -0.12,
      C3: -0.12,
      C4: 0.34,
      D4: 0.42,
      D3: 0.38,
      B1: 0.34,
      C1: 0.34,
      D1: 0.34,
      E1: 0.34,
    },
    roads: [
      gbRoad(
        'gb01-west-ambulance',
        'Low Alley & Ambulance Lane',
        ['C5', 'B5', 'A5', 'A4', 'A3', 'A2', 'A1', 'B1', 'C1', 'D1'],
        ['C5', 'B1']
      ),
      gbRoad(
        'gb01-salt-bypass',
        'Salt Alley & Service Ramp',
        ['C5', 'D5', 'E5', 'E4', 'E3', 'E2', 'D2', 'D1'],
        ['C5', 'E4']
      ),
      gbRoad(
        'gb01-deck-approach',
        'Deck Ramp & Old Stop',
        ['C5', 'C4', 'D4', 'D3', 'D2', 'C2', 'B2'],
        ['D4', 'C2'],
        'track'
      ),
    ],
    crossings: [
      gbCross('gb01-hinge-deck', 'Hinge Deck Span', 'bridge', 'D4', 'D3'),
      gbCross('gb01-hinge-north', 'Service Ramp North Span', 'ramp', 'D3', 'D2'),
      gbCross('gb01-down-stairs', 'West Alley Steps', 'ramp', 'A4', 'A3'),
    ],
  },
  startingDetachment: [
    gbUnit(101, 'scout', 'Yellow Refractor Delta-Bike (medicine carrier)', 'wheeled', 'C5', {
      hp: 110,
      borrowed: true,
      carryingParcelId: 'sealed-medicine-packet',
    }),
    gbUnit(102, 'scout', 'Blue Refractor Delta-Bike (Asta’s old frame)', 'wheeled', 'C5', {
      hp: 110,
      borrowed: true,
    }),
  ],
  discoveries: [
    gbDisc(
      'gb01-enamel-eye-b5',
      'B5',
      'White Enamel Street-Eye & Spare Hand Mirror',
      'First white enamel courier eye above the records booth; a spare hand mirror waits on the counter for a solo rider.',
      'Warm enamel pinhole glint bounces north over the booth awning.',
      '[Street Eye] Enamel courier glint points toward the fallen avenue deck; spare hand mirror rests on the booth sill.'
    ),
    gbDisc(
      'gb01-trench-relay-d4',
      'D4',
      'Fallen Avenue Trench & Opposite Eye',
      'Parking deck overlooks the collapsed trench; holding D4 lights the weathered eye at B2 and starts five 30s hospital lamps.',
      'Steady beam locks from D4 parking deck onto B2 ramen-sign mirror; five fender lamp pips ignite.',
      '[Relay Locked] Street-eye beam holds across the trench; five Saint Orra backup lamps begin counting down.'
    ),
    gbDisc(
      'gb01-washhouse-steam-d5',
      'D5',
      'Washhouse Steam Plume & Floppy Demo Disc',
      'Sagging vinyl in the washhouse window warns that steam warps the wax pressing unless carried via Salt Alley or timed with the fan.',
      'Exhaust fan vane turns outward as demo vinyl sags in rising steam plume.',
      '[Washhouse] Steam plume warps vinyl on contact; exhaust fan cycle and Salt Alley offer dry passage.'
    ),
    gbDisc(
      'gb01-hospital-revolving-doors',
      'C1',
      'Saint Orra Plain Glass Revolving Doors',
      'Asta and the Tactician both recall green doors, yet Saint Orra has always turned on plain glass beside the yellow night-intake threshold.',
      'Worn yellow threshold stripe guides past plain revolving glass into D1 night intake.',
      '[Bed Twelve] Asta and the Tactician both name green doors while Saint Orra’s plain revolving glass keeps turning.'
    ),
  ],
  encounters: [
    gbEnc(
      'gb01-marshals-oval',
      'C2',
      'A2',
      'patrol_schedule',
      'quiet_stretch',
      'Two district marshals sweep lantern cones around Old Stop; salt mist turns resting bikes translucent.',
      '[Marshals] Hold still in salt air to let the inspection oval pass, or spend 12 seconds on a seal check.'
    ),
    gbEnc(
      'gb01-hard-ambulance-inspector',
      'B1',
      'A1',
      'authored_public_event',
      'reroute_alternate_road',
      'Amber inspector beacon rolls down Ambulance Bay after the cassette baths bass wakes the stack.',
      '[Hard — Ambulance Lane] A roving inspector sweeps the west lane after the cassette baths play.'
    ),
  ],
  branches: [
    gbBranch(
      'solo-hand-mirror',
      'Solo Hand-Mirror Solution',
      'One Delta-Bike carries the spare hand mirror from B5 to D4 and completes the street-eye relay solo, earning Pell’s whistle.',
      { 'glassbone.m1.solo_mirror_whistle': true, 'glassbone.m1.relay_method': 'hand_mirror' },
      { forcePreset: 'minimum_surviving' }
    ),
    gbBranch(
      'unwarped-wax-shortcut',
      'Intact Pressing — Hinge Deck Held Down',
      'Deliver the wax record dry around Salt Alley so full-volume club drums spur the operator to park the maintenance cart on the hinge deck.',
      { 'glassbone.m1.record_state': 'unwarped', 'glassbone.m1.hinge_deck_shortcut': true }
    ),
    gbBranch(
      'warped-wax-battery',
      'Heat-Warped Pressing — Spare Lamp Battery',
      'Deliver a steam-warped pressing so slow lighting rescues lift occupants and yields a spare battery (+60s backup lamp margin).',
      { 'glassbone.m1.record_state': 'warped', 'glassbone.m1.spare_battery_bonus_sec': 60 }
    ),
    gbBranch(
      'carrier-loss-recovery',
      'Carrier Down — Blue Bike Recovers Packet',
      'Yellow carrier drops the sealed packet onto standable pavement; Blue spare bike recovers it and finishes on the yellow threshold.',
      { 'glassbone.m1.packet_carrier_color': 'blue', 'glassbone.m1.packet_recovered_after_loss': true }
    ),
  ],
  lossConditionLabel: 'Both Delta-Bikes destroyed or last backup lamp fades before packet reaches yellow threshold',
  checkpointLabel: 'Street-eye beam holds across the trench at D4',
  silentCues: [
    gbCue(
      'gb01-silent-vac',
      'music:cobalt-drizzle',
      'Vertical VACANCY sign drops one letter and one floor of lights at a time.',
      '[Blackout] Capsule hotel VACANCY sign dims floor by floor into the 05:40 blackout.'
    ),
    gbCue(
      'gb01-silent-record',
      'comm:score:glassbone-dema-sol-club',
      'Ten capsule hotel windows pulse together on intact beat, or light one by one on warped slow tempo.',
      '[Cassette Baths] Twelve-second Dema Sol record plays; capsule windows pulse in sync and bleed into the hospital doors.'
    ),
    gbCue(
      'gb01-silent-lamps',
      'sfx:amb_oneshot_arc_pop',
      'Five fender-projected light pips slice away thirty seconds each while fan vanes show washhouse steam clearing.',
      '[Backup Lamps] Five thirty-second lamp dots tick down on the courier fender; fan vanes mark safe dry gaps.'
    ),
    gbCue(
      'gb01-silent-pell',
      'comm:voice:glassbone-cast',
      'Yellow rotating-shutter seal flashes open at Bed Twelve beside Asta’s empty chair.',
      '[Pell & Asta] "Be kind to yourself. Tell her you’ve got a good job." Plain glass doors revolve behind the green-door claim.'
    ),
    gbCue(
      'gb01-silent-chime',
      'chime:2note:glassbone',
      'Two-bar light pulse echoes from the turning door hinge with the third interval conspicuously absent.',
      '[Chime] Two familiar notes hang over the turning glass doors; the third interval stays missing.',
      false
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['campaign.broadcast_1_missing_note'],
    emittedFlags: {
      'glassbone.m1.completed': true,
      'glassbone.m1.packet_carrier_color': 'yellow',
      'glassbone.m1.green_doors_contradiction': true,
      'glassbone.m1.archive_dema_sol': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'neonCapsuleHotel',
      'alleyRecordStall',
      'ramenArcade',
      'alleyWashCourt',
      'scout',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:cobalt-drizzle',
      'sfx:amb_rain_metal',
      'sfx:amb_oneshot_arc_pop',
      'chime:2note:glassbone',
      'comm:score:glassbone-dema-sol-club',
      'comm:voice:glassbone-cast',
      'voice:packaged:glassbone:relic_picked_up',
    ],
    commandHeightNotes:
      'Enamel street-eye beam reads cleanly across the dark B3/C3 trench cut; mirrored upper shopfronts stay off the road surface while the yellow D1 threshold stripe anchors the north hospital plinth.',
  },
};

export const GLASSBONE_02_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-02',
  issueNumber: 366,
  sourceSheet: 'docs/campaign/operations/glassbone/02.md',
  seed: 36602,
  mapOverrides: {
    theme: 'megacity',
    forceNight: true,
    neonRain: true,
    sightLimitRadiusTiles: 10,
    spawnCoord: 'C5',
    rivalSpawnCoords: ['E2'],
    starterVitrixCoord: 'B5',
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'slopes',
      south: 'offstage_road',
      offstageDestinations: [
        {
          id: 'hospital_temple_steps',
          name: 'Upper Temple Mirror Steps',
          edge: 'north',
          anchorCoord: 'D1',
          widthTiles: 3,
        },
        { id: 'lower_office_apron', name: 'Lower Sump Apron', edge: 'south', anchorCoord: 'C5', widthTiles: 3 },
      ],
    },
    cellSurfaces: {
      C5: 'courtyard',
      B5: 'courtyard',
      D5: 'courtyard',
      A5: 'courtyard',
      E5: 'street',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'street',
      A3: 'courtyard',
      B3: 'courtyard',
      C3: 'street',
      D3: 'street',
      E3: 'courtyard',
      A2: 'courtyard',
      B2: 'street',
      C2: 'courtyard',
      D2: 'courtyard',
      E2: 'courtyard',
      C1: 'shallow_water',
      D1: 'courtyard',
    },
    cellElevations: {
      C5: 0.24,
      B5: 0.24,
      D5: 0.24,
      C4: 0.26,
      D4: 0.28,
      C3: 0.3,
      B3: 0.32,
      E3: 0.32,
      C2: 0.36,
      D1: 0.42,
    },
    roads: [
      gbRoad('gb02-pink-steps-main', 'Pink Landing Service Road', ['C5', 'C4', 'D4', 'D3', 'C3', 'C2'], ['C5', 'C3']),
      gbRoad('gb02-west-pharmacy-loop', 'Blue Dose & Blind Alley', ['B5', 'B4', 'B3', 'B2', 'C2'], ['B5', 'B3']),
      gbRoad(
        'gb02-east-channel',
        'Traffic Booth & Belladonna Lane',
        ['D5', 'E5', 'E4', 'E3', 'E2', 'D2', 'C2'],
        ['D5', 'E4']
      ),
    ],
    crossings: [
      gbCross('gb02-handcart-bridge', 'Pink Landing Handcart Bridge', 'bridge', 'C3', 'D3'),
      gbCross('gb02-channel-bridge', 'Traffic Booth Channel Bridge', 'bridge', 'E4', 'E3'),
      gbCross('gb02-blind-green-door', 'Blind Alley Green Door Shortcut', 'alley', 'B2', 'C2'),
    ],
  },
  startingDetachment: [
    gbUnit(201, 'scout', 'Loan Refractor Delta-Bike (messenger, non-counter)', 'wheeled', 'D5', {
      hp: 110,
      borrowed: true,
    }),
    gbUnit(202, 'droid', 'Opening Shard Skimmer 1', 'hover', 'C5'),
    gbUnit(203, 'droid', 'Opening Shard Skimmer 2', 'hover', 'C5'),
  ],
  discoveries: [
    gbDisc(
      'gb02-rill-bottle-dents',
      'D5',
      'Rill’s Spring-Cork Bottle Rack',
      'Pressing a bike against the bottles taps raised glass shapes Rill copies in condensation dots; the matching dent mirrors the old temple notch.',
      'Condensation dots beside Rill’s boot match the notched temple-profile bottle base.',
      '[Rill] Silent condensation dots match the notched temple bottle without a word spoken.'
    ),
    gbDisc(
      'gb02-blind-alley-collectors',
      'B2',
      'Falling Green Door & Collector Handcart Ramp',
      'Leading Rill past the blind corner drops a false green door flat, scattering four door-stealing collectors and leaving their handcart as a ramp.',
      'Green timber door falls flat across B2; abandoned handcart bridges the step lip toward Third Eye.',
      '[Blind Alley] Four collectors drop a stolen front door and flee; their handcart forms a new ramp.'
    ),
    gbDisc(
      'gb02-pell-window-repeat',
      'C2',
      'Repeating Optical Reflection of Pell',
      'At three minutes a reversed reflection of Pell replays the same two steps across pharmacy glass whenever a pair arrives, masking a real collector.',
      'Window reflection loops identical two-step stride decoupled from every live unit.',
      '[Optical Replay] Pell watches her own reversed reflection loop across the shop glass while a real collector slips past.'
    ),
    gbDisc(
      'gb02-index-envelope',
      'E4',
      'Index Collector & Channel Bridge Envelope',
      'Chasing the collector calls an armored car from the traffic booth; letting it pass leaves an empty rent envelope signed by Index.',
      'Channel bridge wake clears toward E4; empty rent envelope bears Index’s embossed mark.',
      '[Channel Bridge] Every pharmacy shutter carries the same mark — Index has visited every counter.'
    ),
  ],
  encounters: [
    gbEnc(
      'gb02-chalk-crown-collectors',
      'E3',
      'E2',
      'patrol_schedule',
      'reroute_alternate_road',
      'Two collectors march from Cut-price depot carrying white chalk to crown closed shutters.',
      '[Collectors] Depot collectors chalk closed shutters to block reopening until driven off down the runnel.'
    ),
    gbEnc(
      'gb02-armored-company-car',
      'E4',
      'E4',
      'witnessed_evidence',
      'quiet_stretch',
      'Armored company sedan idles by Traffic Booth; rolls out on chase or visits a staffed shop on Hard.',
      '[Traffic Booth] Armored company car escorts the optical thief out across the channel bridge.'
    ),
  ],
  branches: [
    gbBranch(
      'third-eye-first',
      'Open Third Eye First & Hold Through Flood',
      'Staff Third Eye (C2) first, adapt after the 90-second Pink landing surge floats the handcart bridge, and hold two counters at dawn.',
      { 'glassbone.m2.first_pharmacy': 'third_eye', 'glassbone.m2.flood_skimmer_route': true },
      {
        orderIds: [
          'gb02-blind-alley-collectors',
          'gb02-pell-window-repeat',
          'gb02-rill-bottle-dents',
          'gb02-index-envelope',
        ],
      }
    ),
    gbBranch(
      'rill-release-key',
      'Return Blue Dose Cash — Release Key for Rill',
      'Follow lamps to Blue Dose, return the 10x silence cash to receive the release key so Rill keeps his voice and trusts the Tactician.',
      {
        'glassbone.m2.rill_choice': 'released_key',
        'glassbone.m2.rill_released': true,
        'glassbone.m2.rill_trusts_player': true,
      }
    ),
    gbBranch(
      'rill-bribe-kept',
      'Keep Silence Cash — Rill Breaks Seal Alone',
      'Keep the 10x fare; Rill pries the glass seal open on the traffic booth corner and trusts a young dispatcher later instead.',
      {
        'glassbone.m2.rill_choice': 'kept_bribe',
        'glassbone.m2.rill_released': false,
        'glassbone.m2.rill_trusts_player': false,
      }
    ),
    gbBranch(
      'loan-bike-left-on-rack',
      'Win Without Moving Loan Bike Off Rack',
      'Complete the shift with the loan messenger bike parked at D5, staffing all counters strictly with trained Shard Skimmer pairs.',
      { 'glassbone.m2.loan_bike_unused': true },
      { optionalSideJobCompleted: false }
    ),
  ],
  lossConditionLabel: 'Stealth Arcology destroyed or dawn arrives with fewer than two pharmacies serving',
  checkpointLabel: 'First pharmacy staffed and awnings deployed',
  silentCues: [
    gbCue(
      'gb02-silent-bottles',
      'comm:sfx:glassbone-bottle-tones',
      'Raised bottle notches and condensation dot rings pulse side by side on the D5 rack.',
      '[Bottle Rack] Tactile bottle dents match Rill’s condensation dots with zero audio required.'
    ),
    gbCue(
      'gb02-silent-shutters',
      'sfx:build_complete_v2',
      'Pharmacy shutters unroll above painted bottletops; blinking cross warns 30s before closing.',
      '[Pharmacies] Raised awning shields staffed pair; 30-second blinking cross signals unstaffed counter.'
    ),
    gbCue(
      'gb02-silent-flood',
      'sfx:prism_refract',
      'Rain surge lifts the pink landing handcart bridge free; shimmering runnel arrows highlight hover routes.',
      '[90s Flood] Pink landing fills with runoff; handcart bridge floats away while Skimmers skim the flooded channels.'
    ),
    gbCue(
      'gb02-silent-watch',
      'comm:voice:glassbone-cast',
      'Raised-hand glyphs light both rear doors for the 30-second watch change before the temple mirror catches sun.',
      '[Watch Change & Dawn] Both rear doors flash raised-hand signals; temple mirror catches dawn light.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: [
      'glassbone.m1.packet_carrier_color',
      'glassbone.envelope_uncreased',
      'glassbone.chrome_optics_known',
    ],
    emittedFlags: {
      'glassbone.m2.completed': true,
      'glassbone.m2.rill_released': true,
      'glassbone.m2.pell_reflection_exposed': true,
      'glassbone.m2.index_envelope_found': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'glassbone_mirror_prism',
      'droid',
      'spLotusReedBed',
      'alleyDyeHouse',
      'cyberBazaarPavilion',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-working-shutters-and-windows',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:glass-atrium',
      'sfx:harvest',
      'sfx:build_complete_v2',
      'sfx:prism_refract',
      'comm:sfx:glassbone-bottle-tones',
      'comm:voice:glassbone-cast',
    ],
    commandHeightNotes:
      'Stepped pink staircase risers read cleanly against flooded hover runnels; independent Pell window playback stays visibly unlinked from tactical unit selection rings.',
  },
};

export const GLASSBONE_03_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-03',
  issueNumber: 367,
  sourceSheet: 'docs/campaign/operations/glassbone/03.md',
  seed: 36703,
  mapOverrides: {
    theme: 'megacity',
    forceNight: false,
    neonRain: true,
    sightLimitRadiusTiles: 11,
    spawnCoord: 'A5',
    rivalSpawnCoords: ['E3'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'B5',
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'offstage_road',
      offstageDestinations: [
        {
          id: 'maglev_freight_north',
          name: 'Northern Maglev Freight Loop',
          edge: 'north',
          anchorCoord: 'D1',
          widthTiles: 4,
        },
        { id: 'hospital_siding_track', name: 'Hospital Siding Spur', edge: 'north', anchorCoord: 'B1', widthTiles: 3 },
      ],
    },
    cellSurfaces: {
      A5: 'courtyard',
      B5: 'courtyard',
      C5: 'courtyard',
      D5: 'street',
      E5: 'street',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'courtyard',
      A3: 'courtyard',
      B3: 'street',
      C3: 'courtyard',
      D3: 'street',
      E3: 'courtyard',
      A2: 'street',
      B2: 'street',
      C2: 'street',
      D2: 'street',
      E2: 'street',
      A1: 'street',
      B1: 'courtyard',
      C1: 'street',
      D1: 'street',
      E1: 'courtyard',
    },
    cellElevations: {
      C3: 0.14,
      C4: 0.2,
      C2: 0.28,
      B1: 0.28,
      C1: 0.28,
      D1: 0.28,
    },
    roads: [
      gbRoad(
        'gb03-quadrant-ring',
        'Quadrant Megaplex Perimeter Ring',
        ['A5', 'A4', 'A3', 'A2', 'B2', 'C2', 'D2', 'E2', 'E3', 'E4', 'E5', 'D5', 'C5', 'B5', 'A5'],
        ['A5', 'D5', 'E3']
      ),
      gbRoad(
        'gb03-spiral-floor',
        'Service Spiral & Freight Elevator',
        ['C5', 'C4', 'C3', 'C2', 'C1', 'B1'],
        ['C3', 'B1']
      ),
      gbRoad('gb03-rail-north', 'Sale Station North Spur', ['B1', 'C1', 'D1', 'E1'], ['D1']),
    ],
    crossings: [
      gbCross('gb03-spiral-ramp', 'South Service Spiral', 'ramp', 'C4', 'C3'),
      gbCross('gb03-elevator-lift', 'Auction Freight Elevator', 'ramp', 'C3', 'C1'),
      gbCross('gb03-customs-shutter', 'Customs Hooded Pass Shutter', 'portal', 'C3', 'D3'),
    ],
  },
  startingDetachment: [
    gbUnit(301, 'droid', 'Shard Skimmer Alpha', 'hover', 'A5'),
    gbUnit(302, 'droid', 'Shard Skimmer Beta', 'hover', 'A5'),
    gbUnit(303, 'scout', 'Refractor Delta-Bike Scout', 'wheeled', 'A5'),
  ],
  discoveries: [
    gbDisc(
      'gb03-copyist-chalk',
      'A3',
      'Copyist Stand Underwater Chalk Ledger',
      'Chalked empty-rib rates stay legible beneath puddle glare; on Gentle the copyist sponsors the first rack.',
      'White chalk price table glints clearly under shallow courtyard runoff at A3.',
      '[Copyist] Going rate for retired courier ribs is chalked clearly across the stand.'
    ),
    gbDisc(
      'gb03-bid-board-mouths',
      'C3',
      'Dual Bid-Board Mouths & Brass Gallery Hand',
      '900-credit droid mouth and 220-Alloy vehicle mouth darken when unaffordable; brass timer hand travels beneath the gallery rail.',
      'Twin illuminated archways flank the auction floor while a brass indicator sweeps under the north rail.',
      '[Auction Floor] Two bid arches (900 VTX droid / 220 Alloy vehicle) track each 120-second lot.'
    ),
    gbDisc(
      'gb03-pawn-salon-window',
      'C5',
      'Violet Pawn Salon & Fifty-Year Recruitment Photo',
      'Pawn a bike’s sight to cross Customs hooded; a clean journey reveals your own fifty-year-old recruitment photo in the dealership window.',
      'Violet shutter opens onto hooded Delta-Bike marker; dealership glass displays old Tactician portrait.',
      '[Pawn Salon] Hooded bike holds customs clearance while an escort guides it from the parallel gallery.'
    ),
    gbDisc(
      'gb03-green-door-laundromat',
      'B1',
      'Second Rack Memory — Repeated Green Doors',
      'Second housed rib opens onto a steam-filled laundromat and briefly projects three identical green-door shops between your own buildings.',
      'Three ghostly green double-door facades flicker between Sector Arcology buildings even through a pawned hood.',
      '[Recognition] Every remembered shop bears the same green double door; Asta calls about her brother’s shirt.'
    ),
  ],
  encounters: [
    gbEnc(
      'gb03-blue-plate-couriers',
      'A2',
      'E3',
      'patrol_schedule',
      'reroute_alternate_road',
      'Blue company couriers wearing false plates race out toward Western and Southern Salvage Relays.',
      '[Relays] False-plate company couriers contest Salvage Relays once your first scout rolls out.'
    ),
    gbEnc(
      'gb03-outbound-convoy',
      'D1',
      'E3',
      'authored_public_event',
      'surrender',
      'Unbid lot departs E3 with armored escorts; stripping escorts lets any hospital-bracelet courier turn the driver around.',
      '[Outbound Lot] Clear the escorts and place any friendly courier alongside to trigger a hospital-bracelet U-turn.'
    ),
  ],
  branches: [
    gbBranch(
      'purchase-two-lots',
      'Purchase Two Racks at Bid Board',
      'Fund two racks cleanly via 900-credit / 220-Alloy bid arches and escort Index’s legal delivery to Hospital siding (B1).',
      { 'glassbone.m3.acquisition_mode': 'purchase', 'glassbone.m3.lots_purchased': 2 }
    ),
    gbBranch(
      'intercept-two-convoys',
      'Intercept Two Armored Outbound Convoys',
      'Strip armored escorts along the north bend and redirect two outbound rib carriers to B1 with hospital bracelets.',
      { 'glassbone.m3.acquisition_mode': 'intercept', 'glassbone.m3.lots_intercepted': 2 }
    ),
    gbBranch(
      'mixed-late-lot-delayed-research',
      'Mixed Route, Lot 4 Recovery & Delayed Research',
      'Buy one early rack, intercept late lot 4, lift the deadline on two secured racks, and finish Sector Arcology + Harmonic Crystal Cleaving.',
      {
        'glassbone.m3.acquisition_mode': 'mixed',
        'glassbone.m3.late_lot_recovered': true,
        'glassbone.m3.delayed_housing_verified': true,
      }
    ),
    gbBranch(
      'hooded-bike-customs',
      'Pawn Salon Sightless Bike Through Customs',
      'Pawn the fastest bike’s sight at C5, guide it blindly through D3 customs using a gallery escort’s vision, and reclaim its eyes at E4.',
      { 'glassbone.m3.pawn_loan_taken': true, 'glassbone.m3.hooded_customs_passed': true }
    ),
  ],
  lossConditionLabel: 'Too many auction lots lost to Index or final required outbound convoy escapes',
  checkpointLabel: 'Auction floor opened after free test departure',
  silentCues: [
    gbCue(
      'gb03-silent-brass-hand',
      'sfx:market_trade',
      'Brass gallery hand sweeps along rail to show exact time remaining; dark archways show unaffordable bids.',
      '[Bid Call] Brass hand under the gallery rail tracks each lot countdown; open arches indicate live payment.'
    ),
    gbCue(
      'gb03-silent-relay',
      'sfx:relay_capture_v2',
      'Public index wall counters update remaining lots even when an outbound convoy leaves Fog of War.',
      '[Public Wall] Remaining lot tally stays legible on the exchange board throughout the sale.'
    ),
    gbCue(
      'gb03-silent-index',
      'comm:voice:glassbone-cast',
      'Audio edit splice icon marks the cough in Index’s repeated family recording in your own younger voice.',
      '[Index] Licensed younger voice replays an identical spliced family release with a sharp edit cough.'
    ),
    gbCue(
      'gb03-silent-green-doors',
      'music:velvet-megaplex',
      'Three green double-door silhouettes shimmer across your base yard as Asta’s phone light blinks.',
      '[Second Rack] Green-door laundromat memory projects across the yard; Asta asks after her brother’s shirt.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['glassbone.m2.index_envelope_found', 'glassbone.chrome_optics_known'],
    emittedFlags: {
      'glassbone.m3.completed': true,
      'glassbone.m3.green_door_street_seen': true,
      'glassbone.m3.licensed_voice_exposed': true,
      'glassbone.m3.harmonic_cleaving_earned': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'salvageNode',
      'cryoStorageSpheres',
      'worksMemorySpine',
      'holoBillboard',
      'comm-glassbone-courier-props',
      'comm-platform-crowds-and-seated-actors',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: ['music:velvet-megaplex', 'sfx:market_trade', 'sfx:relay_capture_v2', 'comm:voice:glassbone-cast'],
    commandHeightNotes:
      'Four differently tinted concrete quadrants keep tactical lanes unambiguous despite puddle reflections; brass gallery timer hand and four rack silhouettes read clearly at command height.',
  },
};

export const GLASSBONE_04_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-04',
  issueNumber: 368,
  sourceSheet: 'docs/campaign/operations/glassbone/04.md',
  seed: 36804,
  mapOverrides: {
    theme: 'megacity',
    forceNight: false,
    neonRain: true,
    sightLimitRadiusTiles: 11,
    spawnCoord: 'A1',
    rivalSpawnCoords: ['E2'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'A2',
    outerWorld: {
      defaultStyle: 'receding_city',
      south: 'offstage_road',
      east: 'offstage_road',
      offstageDestinations: [
        {
          id: 'ironbloom_opposite_bank',
          name: 'Ironbloom West Stop Platform',
          edge: 'south',
          anchorCoord: 'C5',
          widthTiles: 4,
        },
        {
          id: 'ringline_north_bend',
          name: 'Maglev Ringline East Loop',
          edge: 'east',
          anchorCoord: 'E3',
          widthTiles: 4,
        },
      ],
    },
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'courtyard',
      C1: 'courtyard',
      D1: 'courtyard',
      E1: 'courtyard',
      A2: 'courtyard',
      B2: 'street',
      C2: 'street',
      D2: 'street',
      E2: 'courtyard',
      A3: 'courtyard',
      B3: 'street',
      C3: 'street',
      D3: 'courtyard',
      E3: 'street',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'courtyard',
      A5: 'street',
      B5: 'street',
      C5: 'street',
      D5: 'street',
      E5: 'street',
    },
    roads: [
      gbRoad(
        'gb04-works-to-records',
        'Wax Press, Queue Yard & Bridge to Records',
        ['A1', 'B1', 'B2', 'C2', 'D2', 'D3'],
        ['A1', 'C2']
      ),
      gbRoad(
        'gb04-brewery-west-gap',
        'Brewery, Broken Gate & West Gap',
        ['A1', 'A2', 'A3', 'B3', 'C3', 'D3'],
        ['A3', 'B4']
      ),
      gbRoad(
        'gb04-ringline-strip',
        'Maglev Ringline & Underpass Strip',
        ['A5', 'B5', 'C5', 'D5', 'E5', 'E4', 'E3', 'D3', 'D4', 'C4', 'B4'],
        ['C5', 'B4']
      ),
    ],
    crossings: [
      gbCross('gb04-west-gap-panel', 'Night Crew Clamped Fence Panel', 'portal', 'B4', 'C4'),
      gbCross('gb04-records-bridge', 'Bridge to Records', 'bridge', 'D2', 'D3'),
      gbCross('gb04-baggage-conveyor', 'Under-West Baggage Conveyor', 'alley', 'B5', 'C5'),
    ],
  },
  startingDetachment: [
    ...gbSquad(401, 4, 'droid', 'Shard Skimmer', 'hover', 'A1'),
    ...gbSquad(405, 2, 'scout', 'Refractor Delta-Bike', 'wheeled', 'A1'),
    gbUnit(407, 'engineer', 'Pell’s Unarmed Delivery Shell', 'infantry', 'A1', { hp: 140 }),
  ],
  discoveries: [
    gbDisc(
      'gb04-archive-broken-circle',
      'D3',
      'Archive Car Broken-Circle Light Projection',
      'Optical Refraction Scan (or a stationary North Bend bike) sorts railcars by light: empty cars glow white while the archive car throws a broken circle.',
      'Broken-circle aperture projects across the rail ties beneath the sighted archive carriage.',
      '[Optical Scan] Archive car confirmed by broken-circle projection; Records door unlocks only while it sits alongside.'
    ),
    gbDisc(
      'gb04-west-gap-solidarity',
      'B4',
      'West Gap Solidarity & Clamped Fence Lift',
      'Blue-overalls courier raises a white cloth as the train nears; night crew lifts the fence panel while moving carriages blind the cart collectors.',
      'White cloth rises at B4; clamped panel lifts clear while train windows turn the cart glass reflective.',
      '[West Gap] Contractors hold the fence panel open; passing carriages blind the collectors in their own glass.'
    ),
    gbDisc(
      'gb04-ghost-railway-screens',
      'B2',
      'Ghost Railway Poster Screens & Ticket Switch',
      'Three sun-faded poster screens project half-block monsters that resolve into a grumpy shopkeeper; reverse order earns a C2 queue ticket.',
      'Three faded poster frames throw linked monster silhouettes across B2 toward C2.',
      '[Wax Press] Ghost Railway screens reward a reverse pass with a queue ticket, or distract the depot guard.'
    ),
    gbDisc(
      'gb04-weigh-slip-31kg',
      'B5',
      'Under-West Conveyor Exchange & 31 kg Scale Slip',
      'Pell trades the hospital receipt with Ironbloom’s welding spider for the scale slip reading "31 kg / well / lowering" beneath August height marks.',
      'Punched weigh slip ticks off the catcher as Pell steps onto the conveyor beside Ironbloom’s welder.',
      '[Scale Slip] 31 kg lowered at the baths well; never offloaded at Saint Orra. Blank business card rolls down the green street.'
    ),
  ],
  encounters: [
    gbEnc(
      'gb04-cart-debt-collectors',
      'B4',
      'B4',
      'witnessed_evidence',
      'quiet_stretch',
      'Fake maintenance cart blinds its own crew in mirrored train reflections during the carriage pass.',
      '[West Gap] Wait in cover until the passing train fills the cart windows, or draw pursuit to Records.'
    ),
    gbEnc(
      'gb04-night-bank-armored',
      'E2',
      'E2',
      'authored_public_event',
      'reroute_alternate_road',
      'Armored company vehicle pushes out from Night Bank once Index’s men recognize your voice on the line.',
      '[Confirming Lap] Clear the yellow rail strip before the train returns or the catcher stamps the slip VOID.'
    ),
  ],
  branches: [
    gbBranch(
      'miss-print-take-next-lap',
      'Miss One Contact Print & Take Next Lap',
      'Miss the first 12-second docking window at Records, survive the second company patrol, take the print on the next lap, and clear the tracks.',
      { 'glassbone.m4.print_taken_on_retry_lap': true, 'glassbone.m4.train_kept_moving': true }
    ),
    gbBranch(
      'fairground-reverse-ticket',
      'Run Ghost Railway Backward for Queue Ticket',
      'Steer a Delta-Bike backward through all three poster screens to earn a ticket bypassing the arcade mounted sentry via C2.',
      { 'glassbone.m4.fairground_outcome': 'reverse_ticket', 'glassbone.m4.queue_lane_bypass': true }
    ),
    gbBranch(
      'fairground-depot-distraction',
      'Misaligned Portable Screen — Depot Roof Distraction',
      'Stop on the wrong side of the third portable screen so the projected monster lands on the credit depot roof, pulling its guard off post.',
      { 'glassbone.m4.fairground_outcome': 'depot_roof_distraction' }
    ),
    gbBranch(
      'deliberate-wait-and-brewery-gate',
      'Deliberate Wait & Broken Gate Coffee Split',
      'Take the Brewery broken gate while guards split for coffee and verify premature conveyor scouting and long waits stay recoverable.',
      { 'glassbone.m4.route_used': 'broken_gate', 'glassbone.m4.premature_conveyor_safe': true }
    ),
  ],
  lossConditionLabel: 'Confirming lap stamps print VOID, train derails, or all means to retrieve the print are lost',
  checkpointLabel: 'Outer filing room secured at D2',
  silentCues: [
    gbCue(
      'gb04-silent-horn-lid',
      'comm:sfx:maglev-tannoy-lid',
      'White cloth rises at B4 and station window rectangles light sequentially to match the incoming train.',
      '[Maglev Horn] Ironbloom’s matching train horn vibrates through the metal platform lid as the white cloth rises.'
    ),
    gbCue(
      'gb04-silent-arc',
      'sfx:prism_refract',
      'White twelve-second loading arc fills over Records service court while the knitting-machine catcher ticks out the strip.',
      '[Records Print] Twelve-second white loading arc completes; perforated weigh slip clears the catcher.'
    ),
    gbCue(
      'gb04-silent-void',
      'sfx:maglev_horn',
      'Yellow rail strip flashes clear/occupied icons alongside the public single-circuit confirmation clock.',
      '[Clear Track] All friendly personnel exit the yellow rail strip before the confirming circuit stamps VOID.'
    ),
    gbCue(
      'gb04-silent-exchange',
      'comm:voice:glassbone-cast',
      'Pell hands over the hospital receipt beneath West platform and receives the 31 kg punched slip.',
      '[Exchange] "31 kg / well / lowering." A blank business card rolls on edge across the green pavement.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['glassbone.m3.completed', 'ironbloom.m4.maglev_horn_matched'],
    emittedFlags: {
      'glassbone.m4.completed': true,
      'glassbone.m4.weigh_slip_31kg': true,
      'glassbone.m4.blank_business_card': true,
      'glassbone.m4.ironbloom_receipt_exchanged': true,
    },
    sharedBattleLink: 'ironbloom-04',
  },
  localProduction: {
    propsAndArt: [
      'radar',
      'maglev_train',
      'stealth_biopark_tree',
      'conveyorRun',
      'worksWaxPress',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-glassbone-courier-props',
      'comm-shared-chime-and-radio-audio',
    ],
    audioCueIds: [
      'music:neon-underpass',
      'sfx:maglev_horn',
      'sfx:relay_capture',
      'sfx:prism_refract',
      'comm:sfx:maglev-tannoy-lid',
      'comm:sfx:glassbone-knit-catcher-coin',
      'comm:voice:glassbone-cast',
    ],
    commandHeightNotes:
      'Broken-circle car projection, white 12-second Records docking arc, and sun-faded Ghost Railway poster screens stay crisply legible above the full Maglev Ringline loop.',
    sharedBattleKey: 'maglev-ringline-day-5',
  },
};

export const GLASSBONE_05_MISSION: AuthoredCampaignMission = {
  missionId: 'glassbone-05',
  issueNumber: 369,
  sourceSheet: 'docs/campaign/operations/glassbone/05.md',
  seed: 36905,
  mapOverrides: {
    theme: 'megacity',
    forceNight: true,
    neonRain: true,
    sightLimitRadiusTiles: 11,
    spawnCoord: 'C3',
    rivalSpawnCoords: ['A1', 'E2', 'E5'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'C4',
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'receding_city',
      south: 'offstage_road',
      offstageDestinations: [
        { id: 'undercity_arcade_north', name: 'Raised North Arcade', edge: 'north', anchorCoord: 'C1', widthTiles: 3 },
        { id: 'capsule_row_south', name: 'South Capsule Row', edge: 'south', anchorCoord: 'B5', widthTiles: 3 },
      ],
    },
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'street',
      C1: 'street',
      D1: 'courtyard',
      E1: 'street',
      A2: 'street',
      B2: 'courtyard',
      C2: 'street',
      D2: 'courtyard',
      E2: 'courtyard',
      A3: 'courtyard',
      B3: 'courtyard',
      C3: 'courtyard',
      D3: 'courtyard',
      E3: 'courtyard',
      A4: 'courtyard',
      B4: 'street',
      C4: 'courtyard',
      D4: 'street',
      E4: 'courtyard',
      A5: 'courtyard',
      B5: 'street',
      C5: 'street',
      D5: 'street',
      E5: 'courtyard',
    },
    cellElevations: {
      C3: 0.14,
      B3: 0.2,
      D3: 0.2,
      C2: 0.22,
      C4: 0.22,
      B2: 0.3,
      D2: 0.3,
      E3: 0.3,
      A1: 0.34,
      E2: 0.34,
      E5: 0.34,
    },
    roads: [
      gbRoad(
        'gb05-violet-ramp',
        'Violet Branch & Freight Arch',
        ['C3', 'B3', 'B2', 'A2', 'A1', 'A3', 'A4', 'A5'],
        ['C3', 'A5']
      ),
      gbRoad('gb05-gold-ramp', 'Gold Branch & Cascade Loop', ['C3', 'C2', 'D2', 'D1', 'E1', 'E2'], ['C3', 'D2']),
      gbRoad(
        'gb05-silver-ramp',
        'Silver Branch, Dye Pits & Capsule Row',
        ['C3', 'D3', 'E3', 'E4', 'D4', 'C4', 'C5', 'B5', 'A5'],
        ['E3', 'B5']
      ),
    ],
    crossings: [
      gbCross('gb05-violet-curtain', 'Cabaret House Curtain Ramp', 'ramp', 'B2', 'A2'),
      gbCross('gb05-gold-transformer', 'Cascade Transformer Crossing', 'bridge', 'C2', 'D2'),
      gbCross('gb05-silver-dye-cut', 'Covered Dye Pits Bypass', 'alley', 'E4', 'D4'),
      gbCross('gb05-capsule-partition', 'Capsule Fire Partition Cut', 'portal', 'B5', 'A5'),
    ],
  },
  startingDetachment: [
    ...gbSquad(501, 2, 'tank', 'Obsidian Wraith', 'tracked', 'C3'),
    gbUnit(503, 'engineer', 'Prism Gyro-Node', 'infantry', 'C3'),
    ...gbSquad(504, 2, 'rocket', 'Vector Tripod', 'infantry', 'C3'),
  ],
  discoveries: [
    gbDisc(
      'gb05-violet-branch',
      'B2',
      'Violet Branch Disconnect & Cabaret Curtain',
      'Courtesy cars wait beneath the dawn cabaret curtain; cutting Violet turns the pair gray on their last order to recover drawer & window memory.',
      'Cabaret curtain lamp drops between songs; disconnected volunteer shells shift to matte gray.',
      '[Violet Branch] Volunteers walk their last heard order toward A5 to return the drawer and window details.'
    ),
    gbDisc(
      'gb05-gold-branch',
      'D2',
      'Gold Branch Transformer & Clinic Claim Patrol',
      'Momentary blackout pauses courtesy cars in the last lit pool until a Gyro-Node hits the bypass; pair brings the street argument and coin taste.',
      'Transformer arc blinks dark then restores along the wet plinth; bypass indicator turns cyan.',
      '[Gold Branch] Bypass restores the lit pool so volunteers deliver the argument and metallic coin taste.'
    ),
    gbDisc(
      'gb05-silver-branch',
      'E3',
      'Silver Branch Green Panels & Forgotten Chapel',
      'Rising smooth green panels mislead connected shells unless a chapel bike flags them through Covered Dye Pits to A5.',
      'Green panels rise over Customs call while chapel guide lamp waves runners into Covered Dye Pits.',
      '[Silver Branch] Both shells carry different versions of the same face through the dye pits toward A5.'
    ),
    gbDisc(
      'gb05-pell-sole-reflection',
      'A5',
      'Third Result — Pell Alone on the Line',
      'Only after the third branch reports do all six parts assemble, leaving Pell’s reflection alone as the coin taste resolves into biting a ticket stamp.',
      'Telephone chair turns to the dark screen; single lamp stays lit in Pell’s chest beside a bitten ticket stamp.',
      '[Pell] "I signed for a bell I never touched. I asked them to wait till breakfast."'
    ),
  ],
  encounters: [
    gbEnc(
      'gb05-violet-impound-squad',
      'A2',
      'A1',
      'patrol_schedule',
      'quiet_stretch',
      'Three security droids with impound orders halt cleanly at your first visible escort.',
      '[Violet Patrol] Impound security stops at your visible escort while courtesy cars clear the freight ramp.'
    ),
    gbEnc(
      'gb05-gold-cascade-patrol',
      'D2',
      'D1',
      'authored_public_event',
      'reroute_alternate_road',
      'Paid vehicle patrol circles Cascade; on Hard each completed branch’s debt patrol rotates visibly into the next active branch.',
      '[Cascade Patrol] Swing the patrol around Rain Gardens or time the transformer blackout.'
    ),
  ],
  branches: [
    gbBranch(
      'order-violet-gold-silver-annex',
      'Cut Violet -> Gold -> Silver (Phantom Raiders + Annex Rooms)',
      'Cut branches in Violet-Gold-Silver order with Phantom Raiders and bring the twin capsule pebbles to the manager at A2 for annex rooms.',
      {
        'glassbone.m5.branch_order': 'violet_gold_silver',
        'glassbone.m5.doctrine': 'glassbone_phantom_raiders',
        'glassbone.m5.capsule_housing_choice': 'annex_rooms',
      },
      { orderIds: ['gb05-violet-branch', 'gb05-gold-branch', 'gb05-silver-branch', 'gb05-pell-sole-reflection'] }
    ),
    gbBranch(
      'order-silver-violet-gold-partition',
      'Cut Silver -> Violet -> Gold (Prism Capacitor Grid + Fire Partition)',
      'Cut branches in reverse order with Prism Capacitor Grid, open the capsule fire partition for one shared rent, and isolate Pell only on result 3.',
      {
        'glassbone.m5.branch_order': 'silver_violet_gold',
        'glassbone.m5.doctrine': 'glassbone_prism_grid',
        'glassbone.m5.capsule_housing_choice': 'fire_partition',
      },
      { orderIds: ['gb05-silver-branch', 'gb05-violet-branch', 'gb05-gold-branch', 'gb05-pell-sole-reflection'] }
    ),
  ],
  lossConditionLabel: 'All dispatch capacity lost or both volunteer courier cars lost in any branch pair',
  checkpointLabel: 'Refraction Synthesis Lab powered before first branch cut',
  silentCues: [
    gbCue(
      'gb05-silent-shutter-taps',
      'sfx:amb_oneshot_arc_pop',
      'Capsule lobby clock lights in groups of five as numbered wall shutters pop open for twin pebble handoffs.',
      '[Capsule Alley] Numbered shutter digits relay taps silently between both doors; twin pebbles drop in the dish.'
    ),
    gbCue(
      'gb05-silent-plinth',
      'sfx:emp_shockwave',
      'Cabaret curtain lamps and wet optical plinth paths highlight lit safe guidance lanes for disconnected shells.',
      '[Lit Guidance] Curtain lamps and glowing wet plinth tiles steer gray volunteer shells junction by junction.'
    ),
    gbCue(
      'gb05-silent-stamp-bite',
      'comm:sfx:glassbone-knit-catcher-coin',
      'Mirrored waiting-room insert fades six paired chair lamps down to one light in Pell’s chest beside a bitten stamp.',
      '[The Witness] Six voices merge into one breath; metallic coin click resolves into Pell biting a ticket stamp.'
    ),
    gbCue(
      'gb05-silent-confession',
      'comm:voice:glassbone-cast',
      'Hand lifts off Pell’s face in the mirror as the final telephone chair lamp settles.',
      '[Pell] "I asked them to wait till breakfast. I was going to get one hour’s sleep."'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['glassbone.m4.weigh_slip_31kg', 'glassbone.capsule_lamp_lit', 'glassbone.collector_rescued'],
    emittedFlags: {
      'glassbone.m5.completed': true,
      'glassbone.m5.pell_confessed_bell': true,
      'glassbone.m5.pell_chair_moved_platform_end': true,
      'glassbone.m5.surviving_volunteers_count': 6,
    },
  },
  localProduction: {
    propsAndArt: [
      'habBlock',
      'neonCapsuleHotel',
      'street_transformer',
      'aegis_dome',
      'glassbone_mirror_prism',
      'comm-platform-crowds-and-seated-actors',
      'comm-glassbone-optical-and-mirror-rig',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:sublevel-haze',
      'sfx:emp_shockwave',
      'sfx:amb_oneshot_arc_pop',
      'comm:sfx:glassbone-knit-catcher-coin',
      'comm:voice:glassbone-cast',
    ],
    commandHeightNotes:
      'Sunken C3 switch floor drains north arcade water beneath three radiating branch ramps; laboratory glass dims cut branches while Split-Prism Spire lattice links brighten in the rain.',
  },
};

export const GLASSBONE_MISSIONS_01_TO_05: readonly AuthoredCampaignMission[] = Object.freeze([
  GLASSBONE_01_MISSION,
  GLASSBONE_02_MISSION,
  GLASSBONE_03_MISSION,
  GLASSBONE_04_MISSION,
  GLASSBONE_05_MISSION,
]);
