/**
 * Authored beat-by-beat staging data for the Number Nine opening film and
 * three shared public broadcasts across all five commands (#343).
 *
 * Source prose:
 * - docs/campaign/README.md ("Opening film")
 * - docs/campaign/interludes.md (all three broadcasts + Aurelia's delayed vote)
 * - docs/campaign/notes.md ("How the pieces fit", "What survives a second viewing")
 * - docs/campaign/operations/field-guide.md (rule 5: skipped-film briefing parity)
 * - docs/campaign/fracture.md ("What happened to the Bell", up to Nim's escape only)
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, ui, or i18n imports.
 */

import {
  CAMPAIGN_BROADCAST_ORDER,
  CAMPAIGN_COMMAND_ORDER,
  type CampaignBroadcastId,
  type CampaignCommandId,
  type SurveyGridCoord,
} from '../types.js';
import {
  FORBIDDEN_BROADCAST_HORIZON_STATES,
  FORBIDDEN_EARLY_CHIME_CUE_ID,
  FORBIDDEN_PRE_FRACTURE_VISUAL_TAGS,
  type BroadcastBeatDef,
  type BroadcastBeatSegment,
  type BroadcastBriefingRecord,
  type BroadcastCameraMotion,
  type BroadcastKnownAddress,
  type BroadcastMandatoryClue,
  type BroadcastOrderSpec,
  type BroadcastPerspectiveSummary,
  type BroadcastReducedMotionPresentation,
  type BroadcastSpeakerTurn,
  type BroadcastStageResolutionOptions,
  type BroadcastTiming,
  type BroadcastValidationIssue,
  type BroadcastValidationReport,
  type BroadcastVisualOverlay,
  type ResolvedBroadcastScript,
} from './types.js';

const F_README = 'docs/campaign/README.md';
const F_INTERLUDES = 'docs/campaign/interludes.md';
const F_FRACTURE = 'docs/campaign/fracture.md';
const F_NOTES = 'docs/campaign/notes.md';

// ---------------------------------------------------------------------------
// Compact deterministic builders (avoid repeated literal boilerplate)
// ---------------------------------------------------------------------------

function turn(
  speakerId: string,
  speakerName: string,
  line: string,
  channelTag: BroadcastSpeakerTurn['channelTag'] = 'public_frequency'
): BroadcastSpeakerTurn {
  return Object.freeze({ speakerId, speakerName, line, channelTag });
}

function addr(
  label: string,
  district: string,
  coord?: SurveyGridCoord,
  visibility: BroadcastKnownAddress['visibility'] = 'briefed_survey'
): BroadcastKnownAddress {
  return Object.freeze({ label, district, ...(coord ? { coord } : {}), visibility });
}

function clue(
  id: string,
  category: BroadcastMandatoryClue['category'],
  text: string,
  sourceAnchor: string
): BroadcastMandatoryClue {
  return Object.freeze({ id, category, text, sourceAnchor });
}

function orderSpec(
  id: string,
  issuer: string,
  summary: string,
  opts?: {
    readonly objectiveId?: string;
    readonly coord?: SurveyGridCoord;
    readonly triggerId?: string;
    readonly rewardId?: string;
    readonly requiredSegment?: BroadcastOrderSpec['requiredSegment'];
  }
): BroadcastOrderSpec {
  return Object.freeze({
    id,
    issuer,
    summary,
    ...(opts?.objectiveId ? { objectiveId: opts.objectiveId } : {}),
    ...(opts?.coord ? { coord: opts.coord } : {}),
    ...(opts?.triggerId ? { triggerId: opts.triggerId } : {}),
    ...(opts?.rewardId ? { rewardId: opts.rewardId } : {}),
    requiredSegment: opts?.requiredSegment ?? 'opening',
  });
}

interface RawBeatInput {
  readonly id: string;
  readonly title: string;
  readonly location: string;
  readonly durationMs: number;
  readonly cameraMotion: BroadcastCameraMotion;
  readonly reducedMotionPresentation: BroadcastReducedMotionPresentation;
  readonly visualTags: readonly string[];
  readonly visualOverlay?: BroadcastVisualOverlay;
  readonly audioCueIds: readonly string[];
  readonly chimeNoteCount?: 0 | 2;
  readonly audioDescription: string;
  readonly turns?: readonly BroadcastSpeakerTurn[];
  readonly narration: string;
  readonly sourceAnchor: string;
  readonly segment?: BroadcastBeatSegment;
  readonly dispatchOrderIds?: readonly string[];
}

function finalizeBeats(raw: readonly RawBeatInput[]): readonly BroadcastBeatDef[] {
  return Object.freeze(
    raw.map((b, index) =>
      Object.freeze({
        id: b.id,
        index,
        title: b.title,
        location: b.location,
        durationMs: b.durationMs,
        horizonState: 'intact' as const,
        cameraMotion: b.cameraMotion,
        reducedMotionPresentation: b.reducedMotionPresentation,
        visualTags: Object.freeze([...b.visualTags]),
        visualOverlay: b.visualOverlay ?? 'none',
        audioCueIds: Object.freeze([...b.audioCueIds]),
        chimeNoteCount: b.chimeNoteCount ?? 0,
        audioDescription: b.audioDescription,
        turns: Object.freeze([...(b.turns ?? [])]),
        narration: b.narration,
        sourceAnchor: b.sourceAnchor,
        segment: b.segment ?? 'main',
        dispatchOrderIds: Object.freeze([...(b.dispatchOrderIds ?? [])]),
      })
    )
  );
}

// ---------------------------------------------------------------------------
// Five Command Perspectives (aligned with notes.md & audioCueSheet.ts)
// ---------------------------------------------------------------------------

export const COMMAND_BROADCAST_PERSPECTIVES: Readonly<Record<CampaignCommandId, BroadcastPerspectiveSummary>> =
  Object.freeze({
    ironbloom: Object.freeze({
      commandId: 'ironbloom',
      commandName: 'Ironbloom Syndicate',
      roleTitle: 'Forge-Marshal',
      chimeCueId: 'chime:2note:ironbloom',
      chimePerception:
        'Heard through foundry iron as the true pitch of a sound casting, stopping before the third tone.',
      advanceVehicleCue: 'A steel wedge idling at the curb beside the flooded Number Nine.',
    }),
    glassbone: Object.freeze({
      commandId: 'glassbone',
      commandName: 'Glassbone Collective',
      roleTitle: 'Prism Tactician',
      chimeCueId: 'chime:2note:glassbone',
      chimePerception: 'Heard through optical glass as two clear tones hanging above a conspicuously missing interval.',
      advanceVehicleCue: 'A courier balanced on a single bright point of glass next to the wedge.',
    }),
    chitin: Object.freeze({
      commandId: 'chitin',
      commandName: 'Chitin Covenant',
      roleTitle: 'Swarm Oracle',
      chimeCueId: 'chime:2note:chitin',
      chimePerception: 'Felt through the teeth and tunnel stone as two low vibrations ending unfinished.',
      advanceVehicleCue: 'Something with too many knees unfolding out of the street drain.',
    }),
    aurelia: Object.freeze({
      commandId: 'aurelia',
      commandName: 'Aurelia Directorate',
      roleTitle: 'Orbital Director',
      chimeCueId: 'chime:2note:aurelia',
      chimePerception: 'Tracked on a dry corner level meter because station recordings carry no outdoor air.',
      advanceVehicleCue: 'A gold coupe floating an inch above the puddles at the curb.',
    }),
    rustborn: Object.freeze({
      commandId: 'rustborn',
      commandName: 'Rustborn Nomads',
      roleTitle: 'Scrapjack',
      chimeCueId: 'chime:2note:rustborn',
      chimePerception: 'Heard only after switching off the idling cab fan belt so two distant bell notes cut through.',
      advanceVehicleCue: 'A truck coughing black smoke with a kitchen chair bolted to the bed.',
    }),
  });

// Canonical Night Service circuit order (docs/campaign/interludes.md lines 51-59)
const B2_CIRCUIT_ORDER: readonly CampaignCommandId[] = Object.freeze([
  'ironbloom',
  'rustborn',
  'aurelia',
  'chitin',
  'glassbone',
]);

const B2_FACTION_TURNS: Readonly<Record<CampaignCommandId, readonly [speakerId: string, name: string, line: string]>> =
  Object.freeze({
    ironbloom: ['forge-marshal', 'Ironbloom (Forge-Marshal)', "We're paying the current on that lamp. Who's driving?"],
    rustborn: ['scrapjack', 'Rustborn (Scrapjack)', 'We can put a vehicle under it if the road company takes a check.'],
    aurelia: ['orbital-director', 'Aurelia (Orbital Director)', 'We took your last one.'],
    chitin: ['swarm-oracle', 'Chitin (Swarm Oracle)', "There's an entrance below. It would have to leave the brush."],
    glassbone: ['prism-tactician', 'Glassbone (Prism Tactician)', 'How long has it been out there?'],
  });

// Per-command handoff details for Broadcast 1 (before M1), Broadcast 2 (before M5), Broadcast 3 (M7 vote)
interface CommandMissionHandoff {
  readonly orderId: string;
  readonly objectiveId: string;
  readonly issuer: string;
  readonly order: string;
  readonly stakes: string;
  readonly addresses: readonly BroadcastKnownAddress[];
  readonly clueText: string;
}

const B1_HANDOFFS: Readonly<Record<CampaignCommandId, CommandMissionHandoff>> = Object.freeze({
  ironbloom: {
    orderId: 'order-m1-shift-buses',
    objectiveId: 'find-buses',
    issuer: 'Chair Venn',
    order: 'Locate shift buses May and Brother across the sand fan and bring both through Gate 47.',
    stakes: 'Enough lift is promised for every foundry worker on the union roll while your own name stays missing.',
    addresses: [
      addr('Gate 47 & Clock Tower', 'Triad Foundry', 'B1'),
      addr("May's Lay-By", 'Triad Foundry', 'B3'),
      addr("Brother's Pit", 'Triad Foundry', 'D4'),
      addr('Pentad Concourse', 'Pentad Ringline', undefined, 'public_destination'),
    ],
    clueText: 'The foundry hears the two-note chime as a sound casting; the original ticket stays in the Nine.',
  },
  glassbone: {
    orderId: 'order-m1-medicine-run',
    objectiveId: 'deliver-medicine',
    issuer: 'Pell',
    order: 'Link the street-eye chain across the trench and deliver the sealed medicine packet to Saint Orra at 05:40.',
    stakes: 'Five backup hospital lamps are fading along a street your oldest friend insists you invented.',
    addresses: [
      addr('Dispatch & Records Booth', 'Blackout Megaplex', 'C5'),
      addr('Hinge Deck Trench', 'Blackout Megaplex', 'D3'),
      addr("Saint Orra's Night Intake", 'Blackout Megaplex', 'D1'),
      addr('Pentad Concourse', 'Pentad Ringline', undefined, 'public_destination'),
    ],
    clueText: 'Glassbone measures the missing third interval in silence; Pell keeps the Day 1 ticket rubbing.',
  },
  chitin: {
    orderId: 'order-m1-find-tik',
    objectiveId: 'reach-warm-spring',
    issuer: 'Swarm Oracle',
    order:
      'Step onto living green Vitrix across the bare cut and reach the solitary child calling from the warm spring.',
    stakes: 'One young Mantis is speaking in the singular outside the shared brood chorus as survey guards close in.',
    addresses: [
      addr('Six Mouths Entry', 'Twin Seep Caldera', 'C1'),
      addr('Bare Cut & Living Green', 'Twin Seep Caldera', 'C3'),
      addr('Warm Spring Pocket', 'Twin Seep Caldera', 'C5'),
      addr('Pentad Concourse', 'Pentad Ringline', undefined, 'public_destination'),
    ],
    clueText: 'The brood feels the unfinished two-note tremor through teeth and tunnel stone.',
  },
  aurelia: {
    orderId: 'order-m1-sea-gate',
    objectiveId: 'open-sea-gate',
    issuer: 'First Director Orris',
    order: 'Hover across open water to recover Inspector Soma and open the Sunken Harbor sea gate at 05:17.',
    stakes: 'Bringing the orbital fleet home after three generations depends on draining the Number Nine cut.',
    addresses: [
      addr('Gold Launch Berth', 'Sunken Harbor', 'B5'),
      addr('Gate House Control Sluice', 'Sunken Harbor', 'C1'),
      addr('Number Nine Cut', 'Sunken Harbor', 'B1'),
      addr('Pentad Concourse', 'Pentad Ringline', undefined, 'public_destination'),
    ],
    clueText: 'Orbital station recordings show two dry pips on the corner level meter with no outdoor sound.',
  },
  rustborn: {
    orderId: 'order-m1-first-tow',
    objectiveId: 'meet-number-nine',
    issuer: 'Aunt Coil',
    order:
      'Hook the gully survey wreck to pay garage repairs, then reach the Number Nine tram stop past the toll gang.',
    stakes: 'Sunday needs an axle and a home road back before the white front seals the canyon highway.',
    addresses: [
      addr('Rolling Garage', 'Rustbasin Gulch', 'A4'),
      addr('Survey Wreck Gully', 'Rustbasin Gulch', 'D4'),
      addr('Number Nine Tram Stop', 'Rustbasin Gulch', 'D1'),
      addr('Pentad Concourse', 'Pentad Ringline', undefined, 'public_destination'),
    ],
    clueText: 'Shutting off the idling diesel fan belt exposes two bell notes matching Sunday’s frying-pan stamp.',
  },
});

const B2_HANDOFFS: Readonly<Record<CampaignCommandId, CommandMissionHandoff>> = Object.freeze({
  ironbloom: {
    orderId: 'order-m5-rolling-mill',
    objectiveId: 'trip-the-rollers',
    issuer: 'Forge-Marshal Dispatch',
    order: 'Hold Iron Bastion and keep the rolling mill intact so damaged lift rings can still be trued.',
    stakes:
      'Without the mill, the spare bearing ring cast at Number Two Works cannot be finished before the white front arrives.',
    addresses: [
      addr('Iron Bastion Rolling Mill', 'Iron Bastion', 'C3'),
      addr('Unlit Viaduct Closed Section', 'Nine Floors Below Glassbone Routes', undefined, 'public_destination'),
    ],
    clueText: 'Ironbloom is still paying current on the closed viaduct lamp; June requested the stop number.',
  },
  glassbone: {
    orderId: 'order-m5-side-effects',
    objectiveId: 'protect-witness',
    issuer: 'Pell',
    order: 'Escort Pell through Neon Undercity after her open-line admission of the Year 0 hospital signature.',
    stakes: 'Index is moving to silence the witness who knows where the Bell actually went.',
    addresses: [
      addr('Neon Undercity Transit Deck', 'Neon Undercity', 'C3'),
      addr('Unlit Viaduct Closed Section', 'Nine Floors Below Medicine Routes', undefined, 'public_destination'),
    ],
    clueText: 'Glassbone’s medicine routes pass nine floors above the stranded sweeper waiting since the first night.',
  },
  chitin: {
    orderId: 'order-m5-salt-gardens',
    objectiveId: 'guard-molt',
    issuer: 'Long Mother',
    order: 'Defend the Salt Gardens beds while Long Mother begins growing a body large enough for the crossing.',
    stakes: 'The white front is advancing on every radio bulletin while the brood prepares its great molt.',
    addresses: [
      addr('Salt Gardens Calving Terrace', 'The Salt Gardens', 'C3'),
      addr('Sublevel Viaduct Entrance', 'Below Closed Section', undefined, 'public_destination'),
    ],
    clueText: 'Chitin offered a lower tunnel entrance, but the sweeper refused to abandon its worn wire brush.',
  },
  aurelia: {
    orderId: 'order-m5-risk-pool',
    objectiveId: 'unload-five-trains',
    issuer: 'June',
    order:
      'Fit Blue and Amber platforms at Pentad Ringline and unload all five incoming trains ahead of the white front.',
    stakes: 'Unlisted passengers are riding the fifth carriage while June quietly records the viaduct stop number.',
    addresses: [
      addr('Blue & Amber Platforms', 'Pentad Ringline', 'C4'),
      addr('Unlit Viaduct Closed Section', 'Municipal Viaduct', undefined, 'public_destination'),
    ],
    clueText: 'While Orris slept in the other half of their faceplate, June took down the sweeper’s stop number.',
  },
  rustborn: {
    orderId: 'order-m5-pencil-survey',
    objectiveId: 'complete-pencil-survey',
    issuer: 'Mayor Sunday',
    order: 'Clear Caravan Wastes so Sunday’s weighted floor pencil can map clean lift ditches across the flats.',
    stakes: 'Sunday is racing repossession and the white front to prove more than one foundation can still lift.',
    addresses: [
      addr('Caravan Wastes Survey Flats', 'Caravan Wastes', 'C3'),
      addr('Unlit Viaduct Closed Section', 'Closed Road Company Span', undefined, 'public_destination'),
    ],
    clueText: 'Rustborn offered to slide a vehicle under the lamp if the road company accepted a check.',
  },
});

const B3_HANDOFFS: Readonly<Record<CampaignCommandId, CommandMissionHandoff>> = Object.freeze({
  ironbloom: {
    orderId: 'order-m7-union-recall',
    objectiveId: 'hold-assembly-halls',
    issuer: 'Pentad Assembly',
    order:
      'Hold the three union halls at Triad Foundry through the recall vote after Pentad approves the forty-district line.',
    stakes: 'Chair Venn’s faction is contesting the assembly vote while Orris places his receivers on standby.',
    addresses: [
      addr('Pentad Assembly Hall', 'Pentad', undefined, 'public_destination'),
      addr('Triad Foundry Assembly Halls', 'Triad Foundry', 'C3'),
    ],
    clueText: 'The assembly passed Sunday’s forty-district line; Pentad’s switch couples Helios and Triad together.',
  },
  glassbone: {
    orderId: 'order-m7-damages',
    objectiveId: 'secure-erased-streets',
    issuer: 'Glassbone Dispatch',
    order: 'Intercept Index’s black cars erasing green doors across Blackout Megaplex during the Pentad vote.',
    stakes: 'Index is deleting its Year 0 liabilities before the forty-district queue can protect residents.',
    addresses: [
      addr('Pentad Assembly Hall', 'Pentad', undefined, 'public_destination'),
      addr('Milk Street & Higher Street', 'Blackout Megaplex', 'C3'),
    ],
    clueText:
      'Testimony cleared Pell’s Year 0 receipt up to Nim’s escape, while keeping the final turn for Tik and Pell.',
  },
  chitin: {
    orderId: 'order-m7-filter-silence',
    objectiveId: 'hold-filter-run',
    issuer: 'Swarm Oracle',
    order: 'Follow Tik down the old filter run as Long Mother answers the Pentad vote result.',
    stakes: 'The Covenant hears the forty-district verdict and seals the mine approaches while Tik cuts a silent path.',
    addresses: [
      addr('Pentad Assembly Hall', 'Pentad', undefined, 'public_destination'),
      addr('Old Filter Run', 'The Filter Run', 'C3'),
    ],
    clueText:
      'Baths testimony showed Nim escaping through the quarry freight lift; the last turn stays sealed for Tik and Pell.',
  },
  aurelia: {
    orderId: 'order-m7-build-spire',
    objectiveId: 'build-sovereign-spire',
    issuer: 'June',
    order:
      'Complete all three stages of the Sovereign Spire on C3 Dial terrace and hold the nursery until the surface vote transmits.',
    stakes:
      'Orris offers six hundred lottery seats from a cut Kite hotel menu while Helios signal loss hides the surface vote.',
    addresses: [
      addr('Dial Terrace (Spire Site)', 'Helios Commons', 'C3'),
      addr('Warm & Cold Glasshouses', 'Helios Commons', 'B4'),
      addr('Charge Hall', 'Helios Commons', 'D2'),
      addr('Broadcast Court Transmitter', 'Helios Commons', 'E3'),
    ],
    clueText:
      'In Aurelia, the Pentad public hearing breaks up after the six-hundred-seat offer until Spire Stage 3 completes.',
  },
  rustborn: {
    orderId: 'order-m7-street-number',
    objectiveId: 'hold-the-print',
    issuer: 'Mayor Sunday',
    order:
      'Secure a fixed street number at Fivefold Estuary after Glassbone’s post-vote queue lists Sunday as freight.',
    stakes: 'The forty-district plan won the floor, yet the four permanent commands took the first four queue slots.',
    addresses: [
      addr('Pentad Assembly Hall', 'Pentad', undefined, 'public_destination'),
      addr('Fivefold Estuary Causeways', 'Fivefold Estuary', 'C3'),
    ],
    clueText:
      'Sunday’s porcelain switch proved forty squares can move together; Orris folded his losing ticket into a bird.',
  },
});

// ---------------------------------------------------------------------------
// Script Resolution Builders
// ---------------------------------------------------------------------------

function buildOpeningFilm(commandId: CampaignCommandId): ResolvedBroadcastScript {
  const persp = COMMAND_BROADCAST_PERSPECTIVES[commandId];
  const openingOrder = orderSpec(
    'order-opening-advance-party',
    'Public Transit Dispatch',
    `Deploy ${persp.commandName} advance party to meet the Number Nine and collect a rubbing of its single punched ticket.`,
    { triggerId: 'opening_film_complete' }
  );

  const beats = finalizeBeats([
    {
      id: 'of-01-red-bathing-cap',
      title: 'The Number Nine · First Circuit',
      location: 'Coastal Tramway · Evacuation Morning',
      durationMs: 7500,
      cameraMotion: 'tram_bend_sway',
      reducedMotionPresentation: 'static_card',
      visualTags: ['number_nine_tram', 'red_bathing_cap', 'yellow_coat_boy', 'kitchen_chairs_luggage_rack'],
      audioCueIds: [
        'audition:vesper-street-score',
        'comm:score:vesper-opening-nine',
        'comm:amb:vesper-busy-street-bed',
      ],
      audioDescription:
        'Warm morning score over wet Vesper street rails, rolling tires, and small curls of perished red rubber flaking at each bend.',
      narration:
        'A perished red bathing cap hangs from the rearview mirror of the Number Nine. Outside, a boy in a yellow coat runs alongside slapping the windows until his mother catches him by the hood; kitchen chairs fill the luggage racks.',
      sourceAnchor: `${F_README}#opening-film`,
    },
    {
      id: 'of-02-municipal-pool',
      title: 'The High Board & White Fire',
      location: 'Municipal Swimming Pool',
      durationMs: 7000,
      cameraMotion: 'pool_window_pan',
      reducedMotionPresentation: 'crossfade',
      visualTags: [
        'municipal_pool',
        'woman_blue_suit_high_board',
        'evacuation_ship_white_fire',
        'daylight_and_rain_cloud_decks',
      ],
      audioCueIds: ['comm:score:vesper-opening-nine', 'comm:amb:vesper-busy-street-bed'],
      audioDescription:
        'Distant rocket ignition rises across the harbor glass while chlorinated pool water laps quietly beneath the high board.',
      narration:
        'Through the long pool windows a woman in a blue suit stands at the end of the high board. Beyond her, a ship climbs out of the sea on a column of white fire. She waits for the water to settle.',
      sourceAnchor: `${F_README}#opening-film`,
    },
    {
      id: 'of-03-second-circuit',
      title: 'Around The Bend · Eighty-Three Years Later',
      location: 'Flooded Platform & Drowned Baths',
      durationMs: 7000,
      cameraMotion: 'tram_bend_sway',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['dead_tree_platform_roof', 'flooded_green_pool', 'brass_ticket_punch_cardboard'],
      audioCueIds: ['comm:score:vesper-opening-nine', 'sfx:amb_rain_metal', 'comm:sfx:tram-ticket-punch-doors'],
      audioDescription:
        'Score decays into rain-on-metal hush; a small brass punch clips mechanically down to bare cardboard.',
      narration:
        'The tram comes around the bend again. The boy is gone, a dead tree pierces the platform roof, and fifty feet of green water cover the pool. Inside, the brass punch is still clipping round holes at the cardboard end of its roll.',
      sourceAnchor: `${F_README}#opening-film`,
    },
    {
      id: 'of-04-anyone-for-the-baths',
      title: 'Anyone For The Baths?',
      location: 'Number Nine Cabin · Dry Pavement',
      durationMs: 6000,
      cameraMotion: 'curb_five_vehicles_hold',
      reducedMotionPresentation: 'static_card',
      visualTags: ['porcelain_municipal_driver', 'tram_doors_floodwater', 'dry_pavement'],
      audioCueIds: ['comm:sfx:tram-ticket-punch-doors', 'comm:voice:opening-nine-driver'],
      audioDescription:
        'Porcelain municipal voice speaks clearly to empty seats; pneumatic doors slide open and seawater pours onto dry pavement.',
      turns: [turn('nine-driver', 'Number Nine Driver', 'Anyone for the baths?', 'local')],
      narration:
        'The porcelain-faced municipal driver looks over its shoulder at the empty seats. The doors open and floodwater spills across dry pavement.',
      sourceAnchor: `${F_README}#opening-film`,
    },
    {
      id: 'of-05-five-waiting-vehicles',
      title: 'Five Advance Parties At The Curb',
      location: 'Number Nine Cut · Curbside',
      durationMs: 8000,
      cameraMotion: 'curb_five_vehicles_hold',
      reducedMotionPresentation: 'static_card',
      visualTags: [
        'ironbloom_steel_wedge',
        'glassbone_bright_glass_courier',
        'chitin_drain_unfolding',
        'aurelia_floating_gold_coupe',
        'rustborn_kitchen_chair_truck',
      ],
      audioCueIds: ['comm:amb:vesper-busy-street-bed', 'sfx:amb_rain_metal'],
      audioDescription:
        'Low diesel idle, glass chime shimmer, drain scrape, hover hum, and coughing exhaust gather along the wet curb.',
      narration: `A steel wedge idles at the curb beside a courier balanced on a point of glass, too many knees unfolding from a drain, a floating gold coupe, and a smoky truck with a kitchen chair bolted to its bed. (${persp.commandName}: ${persp.advanceVehicleCue})`,
      sourceAnchor: `${F_README}#opening-film`,
      dispatchOrderIds: [openingOrder.id],
    },
    {
      id: 'of-06-intact-vesper-two-notes',
      title: 'Unbroken Curve Of Vesper',
      location: 'Upper Weather · Polar Ring-City Chain',
      durationMs: 8500,
      cameraMotion: 'pull_up_over_intact_vesper',
      reducedMotionPresentation: 'crossfade',
      visualTags: [
        'continuous_sea_horizon',
        'survey_kites',
        'receding_ring_city_skyline',
        'polar_ice_cap_band',
        'daylight_and_rain_cloud_decks',
      ],
      audioCueIds: ['comm:score:vesper-opening-nine', persp.chimeCueId],
      chimeNoteCount: 2,
      audioDescription: `The Number Nine rings twice (${persp.chimePerception}) and something enormous under the tea-colored ocean answers; the third note never sounds.`,
      narration:
        'Pull up past the roofs, survey kites, and afternoon clouds to an ocean the color of tea, a single bright white polar cap, and ring-cities joined by evening lights along the unbroken curve of Vesper. The tram rings twice; deep under the ocean, something very big rings back.',
      sourceAnchor: `${F_README}#opening-film`,
    },
  ]);

  const briefing: BroadcastBriefingRecord = Object.freeze({
    broadcastId: 'opening-film',
    commandId,
    title: 'Opening film · The Number Nine',
    timing: 'campaign_intro',
    horizonState: 'intact',
    order: openingOrder.summary,
    stakes:
      'The last evacuation ship left Vesper eighty-three years ago; now the Number Nine has surfaced with a route to the missing Singularity Core as white crystal spreads under the ring-cities.',
    knownAddresses: Object.freeze([
      addr('Flooded Municipal Swimming Pool & Baths', 'Old Harbor Basin', undefined, 'public_destination'),
      addr('Number Nine Curbside Cut', 'Ring-City Coast', undefined, 'public_destination'),
      addr('Pentad Concourse', 'Pentad Ringline', undefined, 'public_destination'),
    ]),
    mandatoryClues: Object.freeze([
      clue(
        'of-clue-nine-ticket',
        'continuity',
        'The Number Nine surfaced after eighty-three years with one remaining punched freight ticket; all five advance parties take the same rubbing while the original stays in the punch.',
        `${F_NOTES}#how-the-pieces-fit`
      ),
      clue(
        'of-clue-red-cap',
        'clue',
        'A perished red bathing cap hangs on the Nine’s mirror, and the municipal pool from the early evacuations now lies under fifty feet of green water.',
        `${F_README}#opening-film`
      ),
      clue(
        'of-clue-two-notes',
        'clue',
        'Vesper’s curve and sea horizon remain intact; the tram rings only two notes and something huge beneath the ocean rings back.',
        `${F_README}#opening-film`
      ),
    ]),
    voteDelivered: false,
  });

  return Object.freeze({
    id: 'opening-film',
    commandId,
    title: 'Opening film · The Number Nine',
    subtitle: `${persp.commandName} · Intact Vesper`,
    timing: 'campaign_intro',
    sourceSheet: F_README,
    horizonState: 'intact',
    perspective: persp,
    beats,
    totalDurationMs: beats.reduce((sum, b) => sum + b.durationMs, 0),
    orders: Object.freeze([openingOrder]),
    briefing,
    signalInterrupted: false,
    voteDelivered: false,
    requiredSpireStage: null,
  });
}

function buildBroadcast1MissingNote(commandId: CampaignCommandId): ResolvedBroadcastScript {
  const persp = COMMAND_BROADCAST_PERSPECTIVES[commandId];
  const handoff = B1_HANDOFFS[commandId];
  const m1Order = orderSpec(handoff.orderId, handoff.issuer, handoff.order, {
    objectiveId: handoff.objectiveId,
    coord: handoff.addresses[0]?.coord,
    triggerId: `broadcast_1_handoff_${commandId}`,
  });

  const perspectiveOverlay: BroadcastVisualOverlay =
    commandId === 'aurelia' ? 'aurelia_level_meter' : commandId === 'rustborn' ? 'rustborn_fan_shutoff' : 'none';

  const beats = finalizeBeats([
    {
      id: 'b1-01-ticket-booth',
      title: 'Pentad Concourse · Evening Before Dawn',
      location: 'Resonator Spire Ticket Booth',
      durationMs: 7000,
      cameraMotion: 'concourse_queue_static',
      reducedMotionPresentation: 'static_card',
      visualTags: ['pentad_concourse', 'paper_ticket_booth', 'dented_orange_cab', 'continuous_sea_horizon'],
      audioCueIds: [
        'audition:vesper-street-score',
        'comm:amb:vesper-busy-street-bed',
        'comm:voice:broadcast-1-missing-note',
      ],
      audioDescription:
        'Evening concourse traffic, paper tickets tearing off a roll, and dry banter beside a dented orange salvage cab.',
      turns: [
        turn('ticket-seller', 'Ticket seller', 'Do you occupy a seat?'),
        turn('glovebox-passenger', 'Passenger', "I'm occupying his glove compartment."),
        turn('ticket-seller', 'Ticket seller', "Then you'll get an excellent view on the bends."),
      ],
      narration:
        'Cut back one evening to Pentad Concourse: a booth sells paper tickets to the top of Resonator Spire while a salvager bargains for a passenger with no legs.',
      sourceAnchor: `${F_INTERLUDES}#the-missing-note--before-the-first-field-order`,
    },
    {
      id: 'b1-02-first-resonator',
      title: `First Note · ${persp.commandName} Feed`,
      location: 'Pentad Concourse · Roof Of The Orange Cab',
      durationMs: 8000,
      cameraMotion: 'concourse_queue_static',
      reducedMotionPresentation: 'static_card',
      visualTags: ['resonator_spire_queue', 'orange_cab_roof', `perspective_${commandId}`],
      visualOverlay: perspectiveOverlay,
      audioCueIds: [persp.chimeCueId, 'comm:voice:broadcast-1-missing-note'],
      chimeNoteCount: 2,
      audioDescription: `[Chime — 2 notes, ${persp.commandName}] ${persp.chimePerception} The queue stands up as the salvager lifts the passenger onto the cab roof.`,
      turns: [
        turn('glovebox-passenger', 'Passenger', 'What do I do?'),
        turn('salvager-orange-cab', 'Salvager', 'You listen for the Bell.'),
        turn('glovebox-passenger', 'Passenger', 'I thought we lost it.'),
        turn('salvager-orange-cab', 'Salvager', "Well, it wouldn't be much of a job if we knew where it was."),
      ],
      narration: `The first Resonator sounds through ${persp.commandName} receivers. The salvager lifts the passenger out of the glove compartment onto the cab roof to listen for the lost Bell.`,
      sourceAnchor: `${F_INTERLUDES}#the-missing-note--before-the-first-field-order`,
    },
    {
      id: 'b1-03-second-note-hum',
      title: 'The Missing Third Note',
      location: 'Pentad Concourse · Platform Queue',
      durationMs: 7500,
      cameraMotion: 'concourse_queue_static',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['silent_crowd_motors', 'platform_humming_chorus', `perspective_${commandId}`],
      visualOverlay: perspectiveOverlay,
      audioCueIds: ['comm:amb:vesper-busy-street-bed', 'comm:voice:broadcast-1-missing-note'],
      chimeNoteCount: 0,
      audioDescription:
        'After the second note, silence stretches long enough to hear head-stabilizer motors; then the salvager and queue hum competing guesses for the missing third note in different keys.',
      turns: [turn('glovebox-passenger', 'Passenger', "What's it sound like?")],
      narration:
        'The second note ends in expectant stillness. The salvager starts to hum; somebody in the queue picks a different note until the whole platform sings in slightly different keys.',
      sourceAnchor: `${F_INTERLUDES}#the-missing-note--before-the-first-field-order`,
    },
    {
      id: 'b1-04-dawn-ticket-disk',
      title: `Dawn On Day 1 · ${persp.roleTitle} First Order`,
      location: `Number Nine Ramp -> ${handoff.addresses[0]?.district ?? 'Vesper'}`,
      durationMs: 6500,
      cameraMotion: 'curb_five_vehicles_hold',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['number_nine_dawn_ramp', 'punched_ticket_disk_falling', 'receding_ring_city_skyline'],
      audioCueIds: ['comm:sfx:tram-ticket-punch-doors', 'audition:vesper-street-score'],
      audioDescription:
        'Brass ticket punch snaps at dawn as a tiny paper disk drops through the tram floor; field radio opens with the first day-one order.',
      narration: `At dawn the Number Nine climbs the ramp and a punched paper disk drops through the floor. The feed lands on ${persp.commandName}'s first field order.`,
      sourceAnchor: `${F_INTERLUDES}#the-missing-note--before-the-first-field-order`,
      dispatchOrderIds: [m1Order.id],
    },
  ]);

  const briefing: BroadcastBriefingRecord = Object.freeze({
    broadcastId: 'broadcast-1-missing-note',
    commandId,
    title: 'The missing note · Before the first field order',
    timing: 'before_mission_1',
    horizonState: 'intact',
    order: handoff.order,
    stakes: handoff.stakes,
    knownAddresses: Object.freeze([...handoff.addresses]),
    mandatoryClues: Object.freeze([
      clue(
        'b1-clue-two-notes-only',
        'clue',
        'Pentad’s Resonator Spire sounds only two notes; nobody on Vesper agrees on the missing third note of the Bell.',
        `${F_INTERLUDES}#the-missing-note--before-the-first-field-order`
      ),
      clue('b1-clue-perspective', 'continuity', handoff.clueText, `${F_NOTES}#what-survives-a-second-viewing`),
      clue(
        'b1-clue-dawn-disk',
        'continuity',
        'At dawn on Day 1 the Number Nine surfaces up the ramp and drops a circular punched ticket disk through a hole in its floor.',
        `${F_INTERLUDES}#the-missing-note--before-the-first-field-order`
      ),
    ]),
    voteDelivered: false,
  });

  return Object.freeze({
    id: 'broadcast-1-missing-note',
    commandId,
    title: 'The missing note · Before the first field order',
    subtitle: `${persp.commandName} · Pentad Concourse`,
    timing: 'before_mission_1',
    sourceSheet: F_INTERLUDES,
    horizonState: 'intact',
    perspective: persp,
    beats,
    totalDurationMs: beats.reduce((sum, b) => sum + b.durationMs, 0),
    orders: Object.freeze([m1Order]),
    briefing,
    signalInterrupted: false,
    voteDelivered: false,
    requiredSpireStage: null,
  });
}

function buildBroadcast2NightService(commandId: CampaignCommandId): ResolvedBroadcastScript {
  const persp = COMMAND_BROADCAST_PERSPECTIVES[commandId];
  const handoff = B2_HANDOFFS[commandId];
  const m5Order = orderSpec(handoff.orderId, handoff.issuer, handoff.order, {
    objectiveId: handoff.objectiveId,
    coord: handoff.addresses[0]?.coord,
    triggerId: `broadcast_2_handoff_${commandId}`,
  });

  const [localSpeakerId, localSpeakerName, localLine] = B2_FACTION_TURNS[commandId];
  const otherTurns: BroadcastSpeakerTurn[] = B2_CIRCUIT_ORDER.filter((id) => id !== commandId).map((id) => {
    const [sid, sname, sline] = B2_FACTION_TURNS[id];
    return turn(sid, sname, sline, 'recording');
  });
  otherTurns.push(turn('dispatch', 'Dispatch', 'Since the first night.', 'public_frequency'));

  const beats = finalizeBeats([
    {
      id: 'b2-01-closed-section',
      title: 'Night Service · Closed Section',
      location: 'Unlit Viaduct Stop Under One White Lamp',
      durationMs: 7000,
      cameraMotion: 'viaduct_lamp_hold',
      reducedMotionPresentation: 'static_card',
      visualTags: ['unlit_viaduct_stop', 'white_street_lamp', 'worn_wire_brush_sweeper'],
      visualOverlay: 'viaduct_stop_thumb',
      audioCueIds: ['music:ghost-frequency', 'sfx:amb_rain_metal', 'comm:voice:broadcast-2-night-service'],
      audioDescription:
        'Hollow static underscore and rain over sheet metal as a small road sweeper rings public dispatch from a closed viaduct.',
      turns: [
        turn('sweeper', 'Sweeper', 'It says every twenty minutes.'),
        turn('dispatch', 'Dispatch', "You're calling from a closed section."),
        turn('sweeper', 'Sweeper', "Where's the open section?"),
      ],
      narration:
        'After mission four, a public call rings into your briefing from an unlit viaduct stop where a small road machine stands with its brush worn to stiff wires.',
      sourceAnchor: `${F_INTERLUDES}#night-service--between-missions-four-and-five`,
    },
    {
      id: 'b2-02-nine-floors-overhead',
      title: 'Nine Floors Overhead',
      location: 'Dispatch Wall Map · Sideways Elevation',
      durationMs: 6500,
      cameraMotion: 'sideways_map_tilt',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['dispatch_wall_map', 'glassbone_medicine_routes_overhead', 'freight_rail_approaches'],
      visualOverlay: 'dispatch_map_sideways',
      audioCueIds: ['music:ghost-frequency', 'comm:voice:broadcast-2-night-service'],
      audioDescription:
        'Map relays click softly as the elevation rotates sideways, showing active medicine routes nine floors above the closed deck.',
      turns: [
        turn('dispatch', 'Dispatch', 'Can you get up stairs?'),
        turn('sweeper', 'Sweeper', "Going down's all right."),
      ],
      narration:
        'On the wall map Glassbone’s medicine routes pass within a few meters of the stop—until the view turns sideways and reveals they run nine floors overhead.',
      sourceAnchor: `${F_INTERLUDES}#night-service--between-missions-four-and-five`,
    },
    {
      id: 'b2-03-circuit-active-command',
      title: `On The Circuit · ${persp.commandName} First`,
      location: `Public Frequency · ${persp.commandName} Channel`,
      durationMs: 5500,
      cameraMotion: 'viaduct_lamp_hold',
      reducedMotionPresentation: 'static_card',
      visualTags: ['night_service_circuit_live', `perspective_${commandId}`],
      visualOverlay: 'viaduct_stop_thumb',
      audioCueIds: ['music:ghost-frequency', 'comm:voice:broadcast-2-night-service'],
      audioDescription: `The five-command Night Service circuit opens; ${persp.commandName}'s live reply transmits first.`,
      turns: [turn(localSpeakerId, localSpeakerName, localLine, 'live')],
      narration: `The call goes round the five-faction circuit. You hear ${persp.commandName}'s own answer first.`,
      sourceAnchor: `${F_INTERLUDES}#night-service--between-missions-four-and-five`,
    },
    {
      id: 'b2-04-circuit-recording',
      title: 'Returning Replies On The Recording',
      location: 'Public Frequency · Five-Command Circuit Playback',
      durationMs: 9500,
      cameraMotion: 'viaduct_lamp_hold',
      reducedMotionPresentation: 'static_card',
      visualTags: ['night_service_circuit_recording', 'five_faction_public_line'],
      visualOverlay: 'viaduct_stop_thumb',
      audioCueIds: ['music:ghost-frequency', 'comm:voice:broadcast-2-night-service'],
      audioDescription:
        'Four recorded command replies come back across the circuit in turn before Dispatch confirms the sweeper has waited since the first night.',
      turns: otherTurns,
      narration:
        'The other four commands’ replies return on the circuit recording, and Dispatch confirms the machine has been waiting since the first night.',
      sourceAnchor: `${F_INTERLUDES}#night-service--between-missions-four-and-five`,
    },
    {
      id: 'b2-05-june-stop-number',
      title: 'Can You Leave Your Face?',
      location: 'Aurelia Office & Viaduct Lamp',
      durationMs: 8500,
      cameraMotion: 'viaduct_lamp_hold',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['white_front_radio_bed', 'june_and_sleeping_orris', 'viaduct_thumbnail_pinned'],
      visualOverlay: 'viaduct_stop_thumb',
      audioCueIds: ['music:ghost-frequency', 'sfx:amb_rain_metal', 'comm:voice:broadcast-2-night-service'],
      audioDescription:
        'A faint radio reads the advancing white front while stiff wires scrape wet concrete; June speaks quietly while Orris sleeps in the other half of their shared faceplate.',
      turns: [
        turn('june', 'June', 'Can you leave the brush?'),
        turn('sweeper', 'Sweeper', 'Can you leave your face?'),
        turn('june', 'June', 'Give me the stop number.'),
      ],
      narration:
        'In the quiet interval the sweeper resumes working its little patch of road. June looks across at sleeping Orris and asks for the stop number, pinning the viaduct stop to the dispatch board.',
      sourceAnchor: `${F_INTERLUDES}#night-service--between-missions-four-and-five`,
      dispatchOrderIds: [m5Order.id],
    },
  ]);

  const dispatchBoardNote =
    'Dispatch board thumbnail pinned: unlit viaduct stop under white lamp (Day 7: tire tracks; Day 8: empty stop; Day 10: faint swept stripe down Pentad carpet).';

  const briefing: BroadcastBriefingRecord = Object.freeze({
    broadcastId: 'broadcast-2-after-four',
    commandId,
    title: 'Night Service · Between missions four and five',
    timing: 'between_4_and_5',
    horizonState: 'intact',
    order: handoff.order,
    stakes: handoff.stakes,
    knownAddresses: Object.freeze([...handoff.addresses]),
    mandatoryClues: Object.freeze([
      clue(
        'b2-clue-closed-stop',
        'clue',
        'A municipal road sweeper has waited at a closed viaduct stop nine floors below Glassbone’s medicine routes since the first night.',
        `${F_INTERLUDES}#night-service--between-missions-four-and-five`
      ),
      clue(
        'b2-clue-june-rescue',
        'continuity',
        'June asks for the viaduct stop number while Orris sleeps in the other half of their faceplate; the white front is advancing on background radio.',
        `${F_INTERLUDES}#night-service--between-missions-four-and-five`
      ),
      clue(
        'b2-clue-command-perspective',
        'route',
        handoff.clueText,
        `${F_INTERLUDES}#night-service--between-missions-four-and-five`
      ),
    ]),
    dispatchBoardNote,
    voteDelivered: false,
  });

  return Object.freeze({
    id: 'broadcast-2-after-four',
    commandId,
    title: 'Night Service · Between missions four and five',
    subtitle: `${persp.commandName} · Public Frequency Circuit`,
    timing: 'between_4_and_5',
    sourceSheet: F_INTERLUDES,
    horizonState: 'intact',
    perspective: persp,
    beats,
    totalDurationMs: beats.reduce((sum, b) => sum + b.durationMs, 0),
    orders: Object.freeze([m5Order]),
    briefing,
    signalInterrupted: false,
    voteDelivered: false,
    requiredSpireStage: null,
  });
}

function buildBroadcast3PublicHearing(
  commandId: CampaignCommandId,
  options?: BroadcastStageResolutionOptions
): ResolvedBroadcastScript {
  const persp = COMMAND_BROADCAST_PERSPECTIVES[commandId];
  const handoff = B3_HANDOFFS[commandId];
  const isAurelia = commandId === 'aurelia';
  const aureliaSpireStage = Math.max(0, Math.floor(options?.aureliaSpireStage ?? 0));
  const aureliaDelayed = isAurelia && aureliaSpireStage < 3;
  const limoDriven = isAurelia && Boolean(options?.aureliaVisit2LimoDriven);

  const primaryOrder = orderSpec(handoff.orderId, handoff.issuer, handoff.order, {
    objectiveId: handoff.objectiveId,
    coord: handoff.addresses[0]?.coord,
    triggerId: `broadcast_3_opening_${commandId}`,
    requiredSegment: 'opening',
  });

  const aureliaPostVoteOrder = orderSpec(
    'order-m7-receivership-vote',
    'Pentad Assembly Broadcast',
    'Transmit the forty-district surface vote across Helios Commons as Orris folds his losing ticket and files for receivership.',
    {
      objectiveId: 'hold-nursery-run',
      coord: 'E3',
      triggerId: 'broadcast_3_aurelia_vote_restored',
      requiredSegment: 'vote_complete',
    }
  );

  const openingTurns: BroadcastSpeakerTurn[] = [
    turn('orris', 'Orris', 'Madam Mayor, how many people live in Sunday?'),
    turn('sunday', 'Sunday', 'In winter or in summer?'),
    turn('orris', 'Orris', 'Today.'),
    turn(
      'sunday',
      'Sunday',
      "Well, there's a fellow asleep in the washhouse. He got on at the harbor. I haven't had the heart to ask if he's staying."
    ),
    turn('orris', 'Orris', 'I have places for six hundred. Tell me how many you want.'),
  ];
  if (!aureliaDelayed) {
    openingTurns.push(turn('sunday', 'Sunday', "I'd like you to come down here a minute."));
  }

  const rawBeats: RawBeatInput[] = [
    {
      id: 'b3-01-opening-exchange',
      title: 'Pentad Public Hearing · Opening Exchange',
      location: 'Pentad Assembly Hall · Public Floor',
      durationMs: 9000,
      cameraMotion: 'hearing_floor_push',
      reducedMotionPresentation: 'static_card',
      visualTags: ['pentad_assembly_hall', 'orris_podium', 'sunday_mobile_kitchen', 'receding_ring_city_skyline'],
      audioCueIds: ['music:citadel-vespers', 'comm:voice:broadcast-3-public-hearing', 'sfx:amb_oneshot_chime'],
      audioDescription:
        'Assembly chime clears the hall under solemn twilight strings as First Director Orris questions Mayor Sunday on open floor microphones.',
      turns: openingTurns,
      narration:
        'Opening exchange at Pentad Assembly: Orris puts six hundred lottery seats on the table and asks how many people live in Sunday today.',
      sourceAnchor: `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`,
      segment: 'opening_exchange',
      dispatchOrderIds: [primaryOrder.id],
    },
  ];

  const sealedSecretNote =
    'Testimony covers what happened under the municipal baths up to Nim’s escape through the quarry freight lift; the last turn hidden in the first sunrise stays sealed for Tik and Pell.';

  if (aureliaDelayed) {
    rawBeats.push({
      id: 'b3-02-aurelia-signal-break',
      title: 'Helios Carrier Breakup · Spire Stage 3 Required',
      location: 'Helios Commons · Broadcast Court',
      durationMs: 6500,
      cameraMotion: 'signal_static_dropout',
      reducedMotionPresentation: 'static_card',
      visualTags: ['helios_broadcast_static', 'sovereign_spire_incomplete', 'daylight_and_rain_cloud_decks'],
      visualOverlay: 'signal_carrier_loss',
      audioCueIds: ['music:ghost-frequency', 'comm:voice:broadcast-3-public-hearing'],
      audioDescription:
        'Orris’s feed fractures into hollow carrier static across Helios Commons; the vote will not come through until Sovereign Spire Stage 3 locks upright and powers the transmitter.',
      narration:
        'In Aurelia, the public hearing breaks up before Sunday’s reply. Complete Stage 3 of the Sovereign Spire on C3 Dial terrace and power E3 Broadcast Court to receive the surface vote.',
      sourceAnchor: `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`,
      segment: 'signal_break',
    });

    const beats = finalizeBeats(rawBeats);
    const briefing: BroadcastBriefingRecord = Object.freeze({
      broadcastId: 'broadcast-3-public-hearing',
      commandId,
      title: 'Public hearing · The vote in mission seven (Signal Interrupted)',
      timing: 'mission_7_vote',
      horizonState: 'intact',
      order: handoff.order,
      stakes: handoff.stakes,
      knownAddresses: Object.freeze([...handoff.addresses]),
      mandatoryClues: Object.freeze([
        clue(
          'b3-clue-aurelia-six-hundred',
          'testimony',
          'Before signal breakup, Orris offered Pentad six hundred lottery places cut from an old Kite hotel menu.',
          `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`
        ),
        clue(
          'b3-clue-aurelia-spire-gate',
          'timeline',
          'Aurelia’s surface broadcast remains broken across Helios Commons until Stage 3 of the Sovereign Spire completes and powers E3 Broadcast Court for 45 seconds.',
          'docs/campaign/operations/aurelia/07.md#take-the-floor'
        ),
        clue(
          'b3-clue-aurelia-perspective',
          'route',
          handoff.clueText,
          `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`
        ),
      ]),
      voteDelivered: false,
      delayedUntilSpireStage: 3,
      sealedSecretNote,
    });

    return Object.freeze({
      id: 'broadcast-3-public-hearing',
      commandId,
      title: 'Public hearing · The vote in mission seven',
      subtitle: 'Aurelia Directorate · Signal Interrupted Until Spire Stage 3',
      timing: 'mission_7_vote',
      sourceSheet: F_INTERLUDES,
      horizonState: 'intact',
      perspective: persp,
      beats,
      totalDurationMs: beats.reduce((sum, b) => sum + b.durationMs, 0),
      orders: Object.freeze([primaryOrder]),
      briefing,
      signalInterrupted: true,
      voteDelivered: false,
      requiredSpireStage: 3,
    });
  }

  // Full hearing & delayed vote delivery (non-Aurelia at M7 opening, or Aurelia after Spire Stage 3!)
  if (isAurelia) {
    rawBeats.push({
      id: 'b3-02-aurelia-spire-restored',
      title: 'Sovereign Spire Stage 3 · Signal Restored',
      location: 'Helios Commons · Broadcast Court',
      durationMs: 5500,
      cameraMotion: 'hearing_floor_push',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['sovereign_spire_stage_3', 'broadcast_court_live', 'receding_ring_city_skyline'],
      audioCueIds: ['sfx:wonder_stage', 'music:citadel-vespers'],
      audioDescription:
        'Stage 3 of the Sovereign Spire locks upright across Helios Commons; carrier static clears and Pentad’s assembly floor comes through clean.',
      narration:
        'With Stage 3 of the Sovereign Spire complete and the transmitter held for forty-five seconds, the delayed Pentad hearing clears across Helios Commons.',
      sourceAnchor: 'docs/campaign/operations/aurelia/07.md#take-the-floor',
      segment: 'delayed_vote',
    });
  }

  rawBeats.push(
    {
      id: 'b3-03-baths-testimony',
      title: 'Testimony · Under The Baths (Up To Nim’s Escape)',
      location: 'Archival Evidence · Municipal Pool & Diving Well',
      durationMs: 9500,
      cameraMotion: 'pool_window_pan',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['baths_clean_ditch_viridian', 'diving_well_freight_lift', 'nim_escape_quarry_rooms'],
      audioCueIds: ['music:citadel-vespers', 'comm:voice:broadcast-3-public-hearing'],
      audioDescription:
        'Measured testimony over low pump-room resonance describes why the old lift had to be stopped and how the diving-well floor slid sideways into the quarry changing rooms.',
      narration:
        'During testimony, the floor sees what happened under the baths on the night of the ships: Nim found a Viridian strand crossing the clean ditch beneath six thousand people, lowered the Bell into the diving well while Ila reversed the pumps and Pell signed a false receipt, and escaped through the sliding freight-lift floor into the quarry rooms. The final turn stays sealed for Tik and Pell.',
      sourceAnchor: `${F_FRACTURE}#what-happened-to-the-bell`,
      segment: 'delayed_vote',
    },
    {
      id: 'b3-04-porcelain-switch',
      title: 'Inside Sunday’s Kitchen · The Porcelain Switch',
      location: 'Pentad Assembly · Sunday’s Pencil-Marked Floor',
      durationMs: 9000,
      cameraMotion: 'kitchen_switch_close',
      reducedMotionPresentation: 'static_card',
      visualTags: ['sunday_kitchen_floor_pencils', 'porcelain_switch_helios_triad', 'june_leaning_in'],
      visualOverlay: 'kitchen_porcelain_switch',
      audioCueIds: ['music:citadel-vespers', 'comm:voice:broadcast-3-public-hearing'],
      audioDescription:
        'Screen door swings open; a heel tap makes the Helios pencil hop alone, then a crisp porcelain switch click couples both Helios and Triad pencils on the second tap.',
      turns: [
        turn('sunday', 'Sunday', "Set your heel on Helios. That's right. Now tap."),
        turn('orris', 'Orris', 'How old is that switch?'),
        turn('sunday', 'Sunday', 'Older than you. Younger than me.'),
      ],
      narration:
        'Orris steps into Sunday’s kitchen where pencil marks label the floor in a child’s hand. June leans down from the other side of his face as Sunday turns a porcelain switch and couples Helios to Triad.',
      sourceAnchor: `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`,
      segment: 'delayed_vote',
    },
    {
      id: 'b3-05-ticket-601-vote',
      title: 'Ticket Six Hundred And One · The Vote',
      location: 'Pentad Assembly · Kitchen Doorframe',
      durationMs: 9000,
      cameraMotion: 'kitchen_switch_close',
      reducedMotionPresentation: 'static_card',
      visualTags: ['folded_paper_bird_flattened', 'forty_district_vote_passed', 'kitchen_pulls_chair'],
      visualOverlay: 'kitchen_porcelain_switch',
      audioCueIds: ['music:citadel-vespers', 'comm:voice:broadcast-3-public-hearing', 'sfx:amb_oneshot_chime'],
      audioDescription:
        'Soft paper crease against wood as Orris flattens his folded bird; a kitchen chair slides across linoleum while the assembly chime marks the forty-district vote.',
      turns: [
        turn('orris', 'Orris', 'Can you swear to forty of them?'),
        turn(
          'sunday',
          'Sunday',
          "No. Can you look me in the eye and tell me what you'll do with ticket six hundred and one?"
        ),
        turn(
          'orris',
          'Orris',
          'I was going to sit down with whoever had it. I thought it might help if somebody stayed.'
        ),
      ],
      narration:
        'Orris flattens his folded paper bird against the doorframe. Sunday pulls out a chair and they sit together through the vote to run the line across all forty clean squares.',
      sourceAnchor: `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`,
      segment: 'delayed_vote',
      dispatchOrderIds: isAurelia ? [aureliaPostVoteOrder.id] : [],
    },
    {
      id: 'b3-06-very-big-car',
      title: 'Somebody Sent A Very Big Car',
      location: 'Pentad Assembly Hall · Glass Exit Doors',
      durationMs: 7000,
      cameraMotion: 'limousine_glass_hold',
      reducedMotionPresentation: 'crossfade',
      visualTags: ['pentad_glass_doors', 'viaduct_sweeper_carpet_stripe', 'scuffed_ceremonial_limousine'],
      audioCueIds: ['music:citadel-vespers', 'comm:voice:broadcast-3-public-hearing'],
      audioDescription:
        'Stiff wire bristles brush a faint stripe down the assembly carpet outside the glass doors where the Directorate’s scuffed limousine idles.',
      turns: [
        turn(
          'sweeper',
          'Sweeper',
          limoDriven
            ? 'Somebody sent a very big car. (The sweeper greets you by name and clears a clean path straight to the microphone.)'
            : 'Somebody sent a very big car.',
          'local'
        ),
      ],
      narration:
        'On the way out Orris stops to ask the viaduct sweeper how it reached Pentad. Beyond the glass doors sits the Directorate’s ceremonial limousine with a fan of fine scratches down its rear window.',
      sourceAnchor: `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`,
      segment: 'delayed_vote',
    }
  );

  const beats = finalizeBeats(rawBeats);
  const allOrders: readonly BroadcastOrderSpec[] = isAurelia
    ? Object.freeze([primaryOrder, aureliaPostVoteOrder])
    : Object.freeze([primaryOrder]);

  const briefing: BroadcastBriefingRecord = Object.freeze({
    broadcastId: 'broadcast-3-public-hearing',
    commandId,
    title: 'Public hearing · The vote in mission seven',
    timing: 'mission_7_vote',
    horizonState: 'intact',
    order: isAurelia ? aureliaPostVoteOrder.summary : handoff.order,
    stakes: isAurelia
      ? 'With Stage 3 transmitting the surface vote, Pentad backs Sunday’s forty-district line and Orris files for receivership across Helios.'
      : handoff.stakes,
    knownAddresses: Object.freeze([...handoff.addresses]),
    mandatoryClues: Object.freeze([
      clue(
        'b3-clue-baths-testimony',
        'testimony',
        'Under the municipal baths on Year 0, Nim lowered the Bell into the diving well to stop a fatal dual-site lift and escaped via the sliding freight-lift floor into the quarry changing rooms.',
        `${F_FRACTURE}#what-happened-to-the-bell`
      ),
      clue(
        'b3-clue-forty-switch',
        'clue',
        'Sunday’s porcelain switch couples Helios and Triad on her floor survey; Pentad votes to run temporary lines to forty clean squares instead of Orris’s 600-seat lottery.',
        `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`
      ),
      clue(
        'b3-clue-limo-sweeper',
        'continuity',
        'The viaduct sweeper arrives at Pentad with a faint stripe down the carpet, rescued by the scuffed ceremonial limousine ("Somebody sent a very big car").',
        `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`
      ),
      clue(
        'b3-clue-command-perspective',
        'route',
        handoff.clueText,
        `${F_INTERLUDES}#public-hearing--the-vote-in-mission-seven`
      ),
    ]),
    voteDelivered: true,
    ...(isAurelia ? { delayedUntilSpireStage: 3 as const } : {}),
    sealedSecretNote,
  });

  return Object.freeze({
    id: 'broadcast-3-public-hearing',
    commandId,
    title: 'Public hearing · The vote in mission seven',
    subtitle: isAurelia
      ? 'Aurelia Directorate · Delayed Vote Restored At Spire Stage 3'
      : `${persp.commandName} · Pentad Assembly Vote`,
    timing: 'mission_7_vote',
    sourceSheet: F_INTERLUDES,
    horizonState: 'intact',
    perspective: persp,
    beats,
    totalDurationMs: beats.reduce((sum, b) => sum + b.durationMs, 0),
    orders: allOrders,
    briefing,
    signalInterrupted: false,
    voteDelivered: true,
    requiredSpireStage: isAurelia ? 3 : null,
  });
}

/**
 * Resolves the canonical staged script for any of the four pieces and five commands.
 */
export function resolveBroadcastScript(
  broadcastId: CampaignBroadcastId,
  commandId: CampaignCommandId,
  options?: BroadcastStageResolutionOptions
): ResolvedBroadcastScript {
  switch (broadcastId) {
    case 'opening-film':
      return buildOpeningFilm(commandId);
    case 'broadcast-1-missing-note':
      return buildBroadcast1MissingNote(commandId);
    case 'broadcast-2-after-four':
      return buildBroadcast2NightService(commandId);
    case 'broadcast-3-public-hearing':
      return buildBroadcast3PublicHearing(commandId, options);
  }
}

/**
 * Canonical timing metadata for all four staged pieces.
 */
export const STAGED_BROADCAST_META: Readonly<
  Record<
    CampaignBroadcastId,
    { readonly id: CampaignBroadcastId; readonly timing: BroadcastTiming; readonly sourceSheet: string }
  >
> = Object.freeze({
  'opening-film': Object.freeze({ id: 'opening-film', timing: 'campaign_intro', sourceSheet: F_README }),
  'broadcast-1-missing-note': Object.freeze({
    id: 'broadcast-1-missing-note',
    timing: 'before_mission_1',
    sourceSheet: F_INTERLUDES,
  }),
  'broadcast-2-after-four': Object.freeze({
    id: 'broadcast-2-after-four',
    timing: 'between_4_and_5',
    sourceSheet: F_INTERLUDES,
  }),
  'broadcast-3-public-hearing': Object.freeze({
    id: 'broadcast-3-public-hearing',
    timing: 'mission_7_vote',
    sourceSheet: F_INTERLUDES,
  }),
});

/**
 * Runtime & static invariant audit across all 4 staged pieces × 5 commands
 * (including Aurelia's pre-Stage-3 signal break and post-Stage-3 delayed vote).
 */
export function validateStagedBroadcasts(
  scriptsToAudit?: readonly ResolvedBroadcastScript[]
): BroadcastValidationReport {
  const scripts: ResolvedBroadcastScript[] = scriptsToAudit ? [...scriptsToAudit] : [];
  if (!scriptsToAudit) {
    for (const broadcastId of CAMPAIGN_BROADCAST_ORDER) {
      for (const commandId of CAMPAIGN_COMMAND_ORDER) {
        if (broadcastId === 'broadcast-3-public-hearing' && commandId === 'aurelia') {
          scripts.push(resolveBroadcastScript(broadcastId, commandId, { aureliaSpireStage: 0 }));
          scripts.push(resolveBroadcastScript(broadcastId, commandId, { aureliaSpireStage: 3 }));
          scripts.push(
            resolveBroadcastScript(broadcastId, commandId, { aureliaSpireStage: 3, aureliaVisit2LimoDriven: true })
          );
        } else {
          scripts.push(resolveBroadcastScript(broadcastId, commandId));
        }
      }
    }
  }

  const issues: BroadcastValidationIssue[] = [];
  const forbiddenHorizons = new Set<string>(FORBIDDEN_BROADCAST_HORIZON_STATES);
  const forbiddenTags = new Set<string>(FORBIDDEN_PRE_FRACTURE_VISUAL_TAGS);
  const seenBroadcastIds = new Set<string>();
  let checkedBeats = 0;

  for (const script of scripts) {
    seenBroadcastIds.add(script.id);
    const subj = `${script.id}:${script.commandId}`;

    if (script.horizonState !== 'intact' || forbiddenHorizons.has(script.horizonState)) {
      issues.push({
        code: 'FORBIDDEN_HORIZON',
        subject: subj,
        message: `Staged piece ${subj} must use intact horizon only (got "${String(script.horizonState)}").`,
      });
    }

    if (
      !script.briefing.order.trim() ||
      !script.briefing.stakes.trim() ||
      script.briefing.knownAddresses.length === 0 ||
      script.briefing.mandatoryClues.length < 2
    ) {
      issues.push({
        code: 'MISSING_BRIEFING_CONTENT',
        subject: subj,
        message: `Staged piece ${subj} is missing mandatory briefing order, stakes, addresses, or clues.`,
      });
    }

    if (script.id === 'broadcast-2-after-four') {
      const localBeat = script.beats.find((b) => b.id === 'b2-03-circuit-active-command');
      const expectedSpeaker = B2_FACTION_TURNS[script.commandId][0];
      if (!localBeat || localBeat.turns[0]?.speakerId !== expectedSpeaker) {
        issues.push({
          code: 'B2_FIRST_PERSPECTIVE_MISMATCH',
          subject: subj,
          message: `Broadcast 2 for ${script.commandId} must play ${expectedSpeaker}'s reply first.`,
        });
      }
    }

    if (script.id === 'broadcast-3-public-hearing' && script.commandId === 'aurelia') {
      if (script.signalInterrupted && script.voteDelivered) {
        issues.push({
          code: 'AURELIA_DELAYED_VOTE_VIOLATION',
          subject: subj,
          message: 'Aurelia Broadcast 3 cannot simultaneously be signal-interrupted and deliver the vote.',
        });
      }
      if (script.requiredSpireStage !== 3) {
        issues.push({
          code: 'AURELIA_DELAYED_VOTE_VIOLATION',
          subject: subj,
          message: 'Aurelia Broadcast 3 must require Sovereign Spire Stage 3.',
        });
      }
    }

    for (const beat of script.beats) {
      checkedBeats += 1;
      const beatSubj = `${subj}/${beat.id}`;
      if (beat.horizonState !== 'intact' || forbiddenHorizons.has(beat.horizonState)) {
        issues.push({
          code: 'FORBIDDEN_HORIZON',
          subject: beatSubj,
          message: `Beat ${beatSubj} must keep horizonState="intact" (got "${String(beat.horizonState)}").`,
        });
      }
      for (const tag of beat.visualTags) {
        if (forbiddenTags.has(tag)) {
          issues.push({
            code: 'FORBIDDEN_VISUAL_TAG',
            subject: beatSubj,
            message: `Beat ${beatSubj} uses forbidden shattered/orbital visual tag "${tag}".`,
          });
        }
      }
      const rawNoteCount = beat.chimeNoteCount as number;
      if (
        rawNoteCount === 3 ||
        beat.audioCueIds.some(
          (cueId) => cueId === FORBIDDEN_EARLY_CHIME_CUE_ID || cueId.includes('3note') || cueId.includes('fracture')
        )
      ) {
        issues.push({
          code: 'EARLY_THIRD_NOTE',
          subject: beatSubj,
          message: `Beat ${beatSubj} references the Fracture-only three-note chime early.`,
        });
      }
      if (!Number.isFinite(beat.durationMs) || beat.durationMs <= 0) {
        issues.push({
          code: 'INVALID_BEAT_DURATION',
          subject: beatSubj,
          message: `Beat ${beatSubj} must have a positive durationMs.`,
        });
      }
      if (!beat.audioDescription.trim()) {
        issues.push({
          code: 'MISSING_AUDIO_DESCRIPTION',
          subject: beatSubj,
          message: `Beat ${beatSubj} must include a plain audio description for silent-play parity.`,
        });
      }
    }
  }

  if (!scriptsToAudit) {
    for (const id of CAMPAIGN_BROADCAST_ORDER) {
      if (!seenBroadcastIds.has(id)) {
        issues.push({
          code: 'MISSING_BROADCAST',
          subject: id,
          message: `Missing canonical staged broadcast "${id}".`,
        });
      }
    }
  }

  return Object.freeze({
    ok: issues.length === 0,
    issues: Object.freeze(issues),
    checkedScripts: scripts.length,
    checkedBeats,
  });
}
