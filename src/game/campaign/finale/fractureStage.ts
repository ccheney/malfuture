/**
 * Deterministic Day 12 Joint Control, Witnessed Relay Dispatches, Explicit Return Order,
 * and Fracture Staging Controller (#402).
 *
 * Joins all five playable routes into the same final minute on the white line outside the
 * 55x50 Pentad Joint Yard:
 * - Presents the four other relay legs (`04:10`..`04:55`) strictly as witnessed dispatches
 *   without granting live remote FoW sight (`grantsRemoteSight: false`), preserving all five
 *   carriers, timestamps, and handover witnesses verbatim through skips in the briefing book.
 * - Stages the 55x50 Joint Yard approach and `acceptGateCallForJointControl` (preserving
 *   Ironbloom's selection; selecting the joint K-9 Striker for the other four commands).
 * - Holds indefinitely at the white paint (`awaiting_explicit_order`) with zero countdown and
 *   zero auto-dock; inspection, camera movement, reading manifests, and selecting the clerk
 *   can never dock the Striker.
 * - Starts the irreversible Fracture sequence (`lathe_spinup` -> `plate_exchange` ->
 *   `ring_failure_outer` -> `ring_failure_inner` -> `three_note_chime` -> `orbital_reveal`)
 *   ONLY upon an explicit player docking order, unlocking `chime:3note:fracture` (3 notes)
 *   + `fracture-containment-coda`, shifting horizon `'intact'` -> `'rising'` -> `'fractured'`,
 *   and persisting victory with no secret better timer or post-docking retry.
 * - Restores checkpoints cleanly on either side of docking without a second trigger, and
 *   projects a fixed-view reduced-motion alternative with verbatim captions and plain audio
 *   descriptions for silent play.
 *
 * Pure deterministic module:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import {
  CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
  recordCommittedIrreversibleEvent,
  type CampaignCheckpointBundleStore,
} from '../checkpoints.js';
import {
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
} from '../coreRelay/index.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import type { CampaignEventBus } from '../events.js';
import type { CampaignPublicDispatch, CampaignSensoryCue } from '../knowledgeGate.js';
import { FACTION_CALLSIGNS, getCastMember, getDayTwelveRelayWitnesses } from '../narrative/cast.js';
import { canonicalJsonStringify, computeCanonicalHash } from '../runtime/scenarioEngine.js';
import { CAMPAIGN_SIM_DT, CAMPAIGN_SIM_STEP_MS } from '../runtime/types.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  type CampaignCommandId,
  type CampaignMissionId,
  type SurveyGridCoord,
} from '../types.js';
import {
  DAY12_RELAY_SCORE_CUE_ID,
  DAY12_RELAY_SCORE_TRACK_ID,
  FRACTURE_CODA_SCORE_CUE_ID,
  FRACTURE_CODA_SCORE_TRACK_ID,
  FRACTURE_HORIZON_ORDER,
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_STAGE_CHECKPOINT_FORMAT,
  FRACTURE_STAGE_SCHEMA_VERSION,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  JOINT_YARD_LATHE_SFX_CUE_ID,
  JOINT_YARD_SOCKET_HUM_CUE_ID,
  type FractureAcceptGateCallOptions,
  type FractureAcceptGateCallResult,
  type FractureCaptionEntry,
  type FractureCheckpointRestoreResult,
  type FractureCheckpointVerifyResult,
  type FractureDockOrderRequest,
  type FractureDockOrderResult,
  type FractureDockingSide,
  type FractureHorizonState,
  type FracturePresentationProjection,
  type FractureReducedMotionFrame,
  type FractureSequenceProgress,
  type FractureSequenceStageId,
  type FractureSequenceStageSpec,
  type FractureSpeakerTurn,
  type FractureStageCheckpoint,
  type FractureStageConfig,
  type FractureStageEvent,
  type FractureStageEventKind,
  type FractureStageInvariantReport,
  type FractureStageInvariantViolation,
  type FractureStagePhase,
  type FractureStageSnapshot,
  type FractureVictoryRecord,
  type JointHandoffBriefingEntry,
  type JointYardStageLayout,
  type RelayBriefingBook,
  type WhiteLineInteractionInput,
  type WhiteLineInteractionKind,
  type WhiteLineInteractionResult,
  type WhiteLineWaitState,
  type WitnessedRelayDispatch,
} from './types.js';

const CLERK_BROOM_SWEEP_INTERVAL_MS = 60_000;
const WHITE_LINE_INTERACTION_KINDS: readonly WhiteLineInteractionKind[] = Object.freeze([
  'inspect_unit',
  'inspect_building',
  'inspect_passenger',
  'read_passenger_manifest',
  'camera_pan',
  'camera_zoom',
  'camera_rotate',
  'select_clerk',
  'select_unit',
  'look_command',
  'stop_command',
  'move_near_paint',
]);

const F_FRACTURE = 'docs/campaign/fracture.md';
const F_LAST_LIFT = 'docs/campaign/operations/last-lift.md';

interface RelayDispatchTemplate {
  readonly id: string;
  readonly order: 1 | 2 | 3 | 4 | 5;
  readonly localTime: '04:10' | '04:19' | '04:31' | '04:46' | '04:55';
  readonly commandId: CampaignCommandId;
  readonly missionId: CampaignMissionId;
  readonly speakerId: string;
  readonly speakerName: string;
  readonly plateCoord: SurveyGridCoord;
  readonly location: string;
  readonly witnessRecordId: string;
  readonly dispatchText: string;
  readonly plainAudioDescription: string;
  readonly visibleTell: string;
  readonly audioCueIds: readonly string[];
  readonly durationMs: number;
  readonly sourceAnchor: string;
}

const RELAY_DISPATCH_TEMPLATES: readonly RelayDispatchTemplate[] = Object.freeze([
  Object.freeze({
    id: 'dispatch-0410-glassbone',
    order: 1,
    localTime: '04:10',
    commandId: 'glassbone',
    missionId: 'glassbone-09',
    speakerId: 'pell',
    speakerName: 'Pell',
    plateCoord: 'A4',
    location: 'Quarry Changing Rooms — Freight Desk (A4)',
    witnessRecordId: 'relay-day12-0410-glassbone-lift',
    dispatchText:
      'The duplicate receipt falls against wet tile. A Prism Gyro-Node comes out of the dry changing rooms with the Bell, and a hidden street appears on every city map at once.',
    plainAudioDescription:
      'Wet bath-tile ceramic clicks, magnetic clamp seating onto the 31-kilo Singularity Core, crisp optical prism chime, and two unfinished Glassbone departure tones.',
    visibleTell: 'Public dispatch slate: 04:10 Glassbone Prism Gyro-Node clears wet tile; hidden street line lights.',
    audioCueIds: Object.freeze([
      'sfx:relic_pickup',
      'sfx:prism_refract',
      'chime:2note:glassbone',
      'comm:voice:day12-relay-last-lift',
    ]),
    durationMs: 4200,
    sourceAnchor: `${F_LAST_LIFT}#the-minute-that-belongs-to-you`,
  }),
  Object.freeze({
    id: 'dispatch-0419-chitin',
    order: 2,
    localTime: '04:19',
    commandId: 'chitin',
    missionId: 'chitin-09',
    speakerId: 'tik',
    speakerName: 'Tik',
    plateCoord: 'E4',
    location: 'Filter Entrance Exchange Plate (E4)',
    witnessRecordId: 'relay-day12-0419-glassbone-to-chitin',
    dispatchText:
      'Pell waits for the feet to close at the filter entrance. A Mantis Stalker takes the Bell down the old filter run as the voices of the brood cut off in mid-vowel.',
    plainAudioDescription:
      'Tuned filter-run wash-drum pipes, bare Mantis feet clicking on dry concrete as the brood chorus cuts mid-vowel, and two low bone-conducted Chitin departure tones.',
    visibleTell: 'Public dispatch slate: 04:19 Chitin Mantis Stalker enters the filter run; chorus waveform cuts flat.',
    audioCueIds: Object.freeze([
      'sfx:relic_dropped',
      'comm:sfx:chitin-filter-pipes-feet',
      'chime:2note:chitin',
      'comm:voice:day12-relay-last-lift',
    ]),
    durationMs: 4200,
    sourceAnchor: `${F_LAST_LIFT}#the-minute-that-belongs-to-you`,
  }),
  Object.freeze({
    id: 'dispatch-0431-rustborn',
    order: 3,
    localTime: '04:31',
    commandId: 'rustborn',
    missionId: 'rustborn-09',
    speakerId: 'aunt-coil',
    speakerName: 'Aunt Coil',
    plateCoord: 'E3',
    location: 'Mine Ramp Exchange Plate (E3)',
    witnessRecordId: 'relay-day12-0431-chitin-to-rustborn',
    dispatchText:
      'A diesel struggles over compression as the case nudges the seat forward a notch. A Dune-Ripper Technical climbs the ramp out of the mine while the school goes by in the opposite direction.',
    plainAudioDescription:
      'Heavy diesel dropping an octave over compression under 31 kilos, brass toll-scale bell, rolling pie tin, and two distant Rustborn highway tones.',
    visibleTell: 'Public dispatch slate: 04:31 Rustborn Dune-Ripper Technical climbs the mine ramp past the school.',
    audioCueIds: Object.freeze([
      'sfx:relic_pickup',
      'comm:sfx:rustborn-tin-pavement-bell',
      'chime:2note:rustborn',
      'comm:voice:day12-relay-last-lift',
    ]),
    durationMs: 4200,
    sourceAnchor: `${F_LAST_LIFT}#the-minute-that-belongs-to-you`,
  }),
  Object.freeze({
    id: 'dispatch-0446-aurelia',
    order: 4,
    localTime: '04:46',
    commandId: 'aurelia',
    missionId: 'aurelia-09',
    speakerId: 'june',
    speakerName: 'June',
    plateCoord: 'A1',
    location: 'Flooded Inlet & Public Pier Plate (A1)',
    witnessRecordId: 'relay-day12-0446-rustborn-to-aurelia',
    dispatchText:
      'A window opens in the rain and you can see the driver of the little gold boat. A Valkyrie Skimmer takes the Bell across the flood while eleven seconds of golden roof stand over the public pier.',
    plainAudioDescription:
      'Eleven seconds of soaked pier rain hushed under a golden Aegis roof, a distant whistle over the public circuit, and two dry Aurelia telemetry pings.',
    visibleTell:
      'Public dispatch slate: 04:46 Aurelia Valkyrie Skimmer crosses the flood under an eleven-second gold dome.',
    audioCueIds: Object.freeze([
      'sfx:aegis_shield',
      'sfx:relic_alert',
      'comm:sfx:aurelia-pier-shelter-bird',
      'chime:2note:aurelia',
      'comm:voice:day12-relay-last-lift',
    ]),
    durationMs: 4400,
    sourceAnchor: `${F_LAST_LIFT}#the-minute-that-belongs-to-you`,
  }),
  Object.freeze({
    id: 'dispatch-0455-ironbloom',
    order: 5,
    localTime: '04:55',
    commandId: 'ironbloom',
    missionId: 'ironbloom-09',
    speakerId: 'tack',
    speakerName: 'Tack',
    plateCoord: 'A3',
    location: 'Fallen West Gate & Joint Yard Approach (A3 -> C5)',
    witnessRecordId: 'relay-day12-0455-aurelia-to-ironbloom',
    dispatchText:
      'A whole gate comes down and for a moment its shadow covers the sea. A K-9 Striker carries the Bell through the west gate as the great doors come off their hinges.',
    plainAudioDescription:
      'Hot chalk snapping under blast plates, layered pneumatic bus brakes lowering the giant iron west gate flat across the pit, and two unfinished Ironbloom foundry tones.',
    visibleTell: 'Public dispatch slate: 04:55 Ironbloom K-9 Striker crosses the fallen west gate toward Pentad Yard.',
    audioCueIds: Object.freeze([
      'sfx:bridge_collapse_v3',
      'comm:sfx:foundry-gate-brakes-chalk',
      'chime:2note:ironbloom',
      'comm:voice:day12-relay-last-lift',
    ]),
    durationMs: 4400,
    sourceAnchor: `${F_LAST_LIFT}#the-minute-that-belongs-to-you`,
  }),
]);

export const COMMAND_TELEPHONE_FRAMINGS: Readonly<Record<CampaignCommandId, string>> = Object.freeze({
  ironbloom: 'The union telephone hangs by its cord inside the cab.',
  glassbone: 'A small receiver slides out of a Glassbone rib.',
  chitin: 'The Covenant answers through a mouth grown on the underside of a stone.',
  aurelia: 'The director hands the phone across her own face.',
  rustborn: 'In the kitchen, Coil turns down a radio that has not been playing anything for ten minutes.',
});

const DAY_ONE_GREETING_LINES: Readonly<Record<CampaignCommandId, string>> = Object.freeze({
  ironbloom: 'FORGE-MARSHAL — on the paint, standing clear of the socket.',
  glassbone: 'PRISM TACTICIAN — signed and witnessed on the paint.',
  chitin: 'SWARM ORACLE — standing on bare stone at the line.',
  aurelia: 'ORBITAL DIRECTOR — pier clear, standing on the line.',
  rustborn: 'SCRAPJACK — thirty-one kilos delivered dry to the paint.',
});

function makeTurn(
  speakerId: string,
  speakerName: string,
  line: string,
  mediumBadge: string,
  localTime?: string
): FractureSpeakerTurn {
  return Object.freeze({
    speakerId,
    speakerName,
    line,
    mediumBadge,
    ...(localTime ? { localTime } : {}),
  });
}

/**
 * Canonical six-stage irreversible Fracture sequence triggered ONLY by an explicit
 * player docking order at the white paint line (`C3`).
 *
 * Strictly transitions horizon `'intact'` -> `'rising'` -> `'fractured'` and unlocks
 * `chime:3note:fracture` (noteCount: 3) + `fracture-containment-coda` strictly on
 * stage 5 (`three_note_chime`).
 */
export const FRACTURE_SEQUENCE_STAGES: readonly FractureSequenceStageSpec[] = Object.freeze([
  Object.freeze({
    id: 'lathe_spinup',
    index: 0,
    title: 'Workshop Lathe Engages',
    durationMs: 4000,
    horizonState: 'intact',
    unlocksFracture: false,
    soundsThirdNote: false,
    chimeNoteCount: 0,
    scoreTrackId: DAY12_RELAY_SCORE_TRACK_ID,
    scoreCueId: DAY12_RELAY_SCORE_CUE_ID,
    audioCueIds: Object.freeze(['sfx:relic_pickup', JOINT_YARD_LATHE_SFX_CUE_ID]),
    standardCameraMotion: 'yard_workshop_hold',
    standardTransitionKind: 'continuous_track',
    standardShakeIntensity: 0.08,
    narration:
      'The K-9 Striker crosses the white paint and the rings settle into the Joint Yard. Street lamps go out; a single workshop light comes on over the lathe. The stalled work order finishes and a half-finished vehicle stands up on its wheels.',
    turns: Object.freeze([]),
    plainAudioDescription:
      'Magnetic socket clamp locks the 31-kilo Singularity Core; street-lamp relays click dark; the paused workshop lathe motor catches and spins smoothly in the quiet bay.',
    visibleTell:
      'Street lamps extinguish along the hill, the single overhead workshop lamp illuminates the spinning lathe chuck, and the half-built frame rises onto its wheels.',
    reducedMotionFrame: Object.freeze({
      frameId: 'rm-yard-lathe-spinup',
      title: 'Fixed View · Joint Yard Workshop & Lathe',
      anchorCoord: 'D3',
      compositionDescription:
        'Static composed frame held on the same Joint Yard bay the player watched before docking; the lathe chuck turns cleanly under a single workshop light while the street lamps dim.',
      mapChangesVisible: Object.freeze([
        'striker_crossed_white_line',
        'street_lamps_extinguished',
        'lathe_work_order_finished',
      ]),
      controlReturnedCoord: null,
    }),
    sourceAnchor: `${F_FRACTURE}#the-white-line--played-in-every-campaign`,
  }),
  Object.freeze({
    id: 'plate_exchange',
    index: 1,
    title: 'Exchange Plate Handover & First Pulse Call',
    durationMs: 5500,
    horizonState: 'intact',
    unlocksFracture: false,
    soundsThirdNote: false,
    chimeNoteCount: 0,
    scoreTrackId: DAY12_RELAY_SCORE_TRACK_ID,
    scoreCueId: DAY12_RELAY_SCORE_CUE_ID,
    audioCueIds: Object.freeze([
      'voice:nine-driver:white-line-fare',
      'voice:yard-clerk:day12-helios-away',
      'comm:voice:opening-nine-driver',
      'comm:voice:day12-relay-last-lift',
    ]),
    standardCameraMotion: 'white_line_exchange_hold',
    standardTransitionKind: 'cut',
    standardShakeIntensity: 0.1,
    narration:
      'The Bell seats on the exchange socket while a circular disk of punched ticket paper rests on the Striker’s extended cargo tray. For several seconds the Bell does exactly what everyone hoped. The clerk strikes Helios off the paper list.',
    turns: Object.freeze([
      makeTurn('nine-driver', 'Driver', 'I’ve got a fare for the inspection shop.', '[UNRELIABLE RADIO]', '05:02'),
      makeTurn('joint-yard', 'Yard', 'Weight?', '[PUBLIC TANNOY]', '05:02'),
      makeTurn('nine-driver', 'Driver', 'Thirty-one kilos, with the case.', '[UNRELIABLE RADIO]', '05:02'),
      makeTurn(
        'joint-yard',
        'Yard',
        'That’s a relief. Somebody’s written six thousand tonnes on here.',
        '[PUBLIC TANNOY]',
        '05:02'
      ),
      makeTurn('yard-clerk', 'Clerk', 'Helios away. Next, Triad.', '[PUBLIC TANNOY]', '05:02'),
      makeTurn('triad-caller', 'Triad', 'We’re up already.', '[UNRELIABLE RADIO]', '05:02'),
      makeTurn('yard-clerk', 'Clerk', 'Can you put somebody on who can see the street?', '[PUBLIC TANNOY]', '05:02'),
      makeTurn('triad-caller', 'Triad', 'I can see underneath it.', '[UNRELIABLE RADIO]', '05:02'),
    ]),
    plainAudioDescription:
      'Dry laughter over the narrowband tram radio on the 31-kilo weight check, pencil striking Helios from the clerk’s manifest, and Triad’s urgent voice answering over the district PA.',
    visibleTell:
      'Circular punched ticket disk rests in the extended Striker tray; the clerk’s clipboard strikes through Helios as the Triad line indicator jumps live.',
    reducedMotionFrame: Object.freeze({
      frameId: 'rm-exchange-plate-manifest',
      title: 'Fixed View · White Line Tray & Manifest Desk',
      anchorCoord: 'C3',
      compositionDescription:
        'Stationary composed frame showing the settled Core socket, the circular paper disk in the Striker’s tray, and the clerk striking Helios off the list with verbatim radio captions.',
      mapChangesVisible: Object.freeze([
        'core_seated_in_yard_socket',
        'circular_ticket_disk_in_tray',
        'helios_struck_off_list',
      ]),
      controlReturnedCoord: null,
    }),
    sourceAnchor: `${F_FRACTURE}#the-white-line--played-in-every-campaign`,
  }),
  Object.freeze({
    id: 'ring_failure_outer',
    index: 2,
    title: 'Outer Containment Ring Fails',
    durationMs: 5000,
    horizonState: 'rising',
    unlocksFracture: false,
    soundsThirdNote: false,
    chimeNoteCount: 0,
    scoreTrackId: 'tectonic-fracture',
    scoreCueId: 'music:tectonic-fracture',
    audioCueIds: Object.freeze(['music:tectonic-fracture']),
    standardCameraMotion: 'street_level_rising_pan',
    standardTransitionKind: 'cut',
    standardShakeIntensity: 0.45,
    narration:
      'A drain cover rises half an inch and water stands up in a clear cylinder with a fish turning inside. Across the canal a laundromat lifts out of the row; in its front glass we see our own street rising faster. Every stop on the Night Service line has called for passage, and the outer bearing goes oval.',
    turns: Object.freeze([]),
    plainAudioDescription:
      'Iron drain cover rattling back onto stone, deep structural groan across forty coupled platforms, and heavy steel outer containment bearing deforming out of true.',
    visibleTell:
      'Standing water cylinder beside the drain, rising laundromat window reflection climbing against the opposite skyline, and outer Yard ring shearing oval.',
    reducedMotionFrame: Object.freeze({
      frameId: 'rm-laundromat-glass-skyline',
      title: 'Fixed View · Through the Laundromat Glass',
      anchorCoord: 'B3',
      compositionDescription:
        'Hold a fixed view through the laundromat glass with zero camera shake or sweep; the far skyline steadily changes height in the window while the outer ring deforms oval.',
      mapChangesVisible: Object.freeze([
        'drain_cover_lifted',
        'canal_laundromat_rising',
        'outer_ring_bearing_oval',
        'horizon_shifted_rising',
      ]),
      controlReturnedCoord: null,
    }),
    sourceAnchor: `${F_FRACTURE}#the-fracture`,
  }),
  Object.freeze({
    id: 'ring_failure_inner',
    index: 3,
    title: 'Spare Inner Ring Tripped & Sheared',
    durationMs: 5000,
    horizonState: 'rising',
    unlocksFracture: false,
    soundsThirdNote: false,
    chimeNoteCount: 0,
    scoreTrackId: 'tectonic-fracture',
    scoreCueId: 'music:tectonic-fracture',
    audioCueIds: Object.freeze(['music:tectonic-fracture', JOINT_YARD_LATHE_SFX_CUE_ID]),
    standardCameraMotion: 'seabed_root_track',
    standardTransitionKind: 'cut',
    standardShakeIntensity: 0.65,
    narration:
      'At the clinic a round hole of daylight opens under the inspector’s coat; the lamp stays on the ground while the clinic goes up. Beneath the cut wires, hardened Vitrix roots form a second railway of light under the sea. Tack trips the spare ring into place — for one true turn it holds, then the teeth of the first ring rise up through the second.',
    turns: Object.freeze([]),
    plainAudioDescription:
      'Sharp latch of Tack tripping the spare ring into alignment, one clean resonant turn, then steel teeth shearing upward through the inner ring as three polar quarry cuts open.',
    visibleTell:
      'Exposed white-lit Vitrix roots beneath the lifted clinic street, spare ring locking true for one turn, then first-ring teeth erupting through the second bearing.',
    reducedMotionFrame: Object.freeze({
      frameId: 'rm-morning-underneath-street',
      title: 'Fixed View · Morning Underneath the Street',
      anchorCoord: 'C2',
      compositionDescription:
        'Crossfade to a stationary view of the morning underneath the street: glowing seabed roots along old rails while Tack’s spare ring runs one true turn before the first ring’s teeth shear through it.',
      mapChangesVisible: Object.freeze([
        'clinic_lifted_above_lamp',
        'seabed_vitrix_roots_exposed',
        'spare_ring_tripped_by_tack',
        'inner_ring_sheared',
        'three_quarry_cuts_opened',
      ]),
      controlReturnedCoord: null,
    }),
    sourceAnchor: `${F_FRACTURE}#the-fracture`,
  }),
  Object.freeze({
    id: 'three_note_chime',
    index: 4,
    title: 'First Complete Three-Note Departure Chime',
    durationMs: 7000,
    horizonState: 'rising',
    unlocksFracture: true,
    soundsThirdNote: true,
    chimeNoteCount: 3,
    scoreTrackId: FRACTURE_CODA_SCORE_TRACK_ID,
    scoreCueId: FRACTURE_CODA_SCORE_CUE_ID,
    audioCueIds: Object.freeze([FRACTURE_THREE_NOTE_CHIME_CUE_ID, FRACTURE_CODA_SCORE_CUE_ID]),
    standardCameraMotion: 'polar_ice_shear_hold',
    standardTransitionKind: 'crossfade',
    standardShakeIntensity: 0.25,
    narration:
      'The polar shelf takes the orbit of a small square of cottages. Along three ancient quarry cuts the crust opens all the way down to light; the sea rises in shining ropes and breaks into a billion pieces of ice. For the first time, the departure chime sounds all three notes.',
    turns: Object.freeze([]),
    plainAudioDescription:
      '[Chime — COMPLETE 3 NOTES, FRACTURE ONLY] Clean bronze C5 -> G5 resolves on the forged-steel rim C6 as polar ice parts and open-orbit coda enters with zero victory card.',
    visibleTell:
      'All three departure beacon segments complete in bright open air as shining ropes of seawater shatter into ice crystals and control returns on the white paint square (C3).',
    reducedMotionFrame: Object.freeze({
      frameId: 'rm-third-note-ice-parting',
      title: 'Fixed View · Polar Ice Parting & Third Note',
      anchorCoord: 'C3',
      compositionDescription:
        'Static crossfade frame showing the same map changes as polar ice parts into bright mist, captioning the complete three-note departure chime in full before returning control on the same square of paint (C3).',
      mapChangesVisible: Object.freeze([
        'polar_ice_parted',
        'three_note_chime_completed',
        'fracture_coda_unlocked',
        'control_returned_white_line',
      ]),
      controlReturnedCoord: 'C3',
    }),
    sourceAnchor: `${F_FRACTURE}#the-fracture`,
  }),
  Object.freeze({
    id: 'orbital_reveal',
    index: 5,
    title: 'Rising District & Broken Vesper Horizon',
    durationMs: 5000,
    horizonState: 'fractured',
    unlocksFracture: false,
    soundsThirdNote: false,
    chimeNoteCount: 0,
    scoreTrackId: FRACTURE_CODA_SCORE_TRACK_ID,
    scoreCueId: FRACTURE_CODA_SCORE_CUE_ID,
    audioCueIds: Object.freeze([FRACTURE_CODA_SCORE_CUE_ID, 'music:low-orbit-calm']),
    standardCameraMotion: 'orbital_pullback',
    standardTransitionKind: 'crossfade',
    standardShakeIntensity: 0,
    narration:
      'The rising streets settle into the outline of a familiar skirmish field. Behind the end of the line, a highway sign points into space and broken Vesper hangs with three bright wounds around its pole. The Striker’s cargo tray still holds the circular piece of paper.',
    turns: Object.freeze([]),
    plainAudioDescription:
      'Luminous open-orbit Fracture coda dissolving into weightless low-orbit calm and low radio breaths across the five rising approach roads.',
    visibleTell:
      'Sheared slab edge reveals stars above the highway sign and fractured Vesper hanging with three glowing polar cuts; five untimed approach freight lifts stand ready.',
    reducedMotionFrame: Object.freeze({
      frameId: 'rm-rising-street-vesper-horizon',
      title: 'Fixed View · Rising District & Fractured Vesper',
      anchorCoord: 'C3',
      compositionDescription:
        'Static wide composed frame with zero sweep or shake showing the rising district outline, highway sign pointing into stars, and broken Vesper behind; control remains on the white paint (C3).',
      mapChangesVisible: Object.freeze([
        'horizon_shifted_fractured',
        'highway_sign_into_space',
        'broken_vesper_three_wounds',
        'five_approach_lifts_ready',
      ]),
      controlReturnedCoord: 'C3',
    }),
    sourceAnchor: `${F_FRACTURE}#the-last-order`,
  }),
]);

function clampIntMs(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms);
}

function msToSec(ms: number): number {
  return Math.round(ms) / 1000;
}

function createZeroInteractionCounts(): Record<WhiteLineInteractionKind, number> {
  return {
    inspect_unit: 0,
    inspect_building: 0,
    inspect_passenger: 0,
    read_passenger_manifest: 0,
    camera_pan: 0,
    camera_zoom: 0,
    camera_rotate: 0,
    select_clerk: 0,
    select_unit: 0,
    look_command: 0,
    stop_command: 0,
    move_near_paint: 0,
  };
}

function createZeroStageFireCounts(): Record<FractureSequenceStageId, number> {
  return {
    lathe_spinup: 0,
    plate_exchange: 0,
    ring_failure_outer: 0,
    ring_failure_inner: 0,
    three_note_chime: 0,
    orbital_reveal: 0,
  };
}

function cloneRecord<T>(value: T): T {
  return structuredClone(value);
}

function buildAllFiveRelayLegs(activeCommandId: CampaignCommandId): readonly WitnessedRelayDispatch[] {
  const witnesses = getDayTwelveRelayWitnesses();
  return Object.freeze(
    RELAY_DISPATCH_TEMPLATES.map((tpl) => {
      const endingLeg = CAMPAIGN_ENDING.relayLegs.find((l) => l.order === tpl.order)!;
      const witnessRec = witnesses.find((w) => w.id === tpl.witnessRecordId);
      const witnessCallsign = FACTION_CALLSIGNS[tpl.commandId].callsign;
      const handoverWitnesses = Object.freeze([...(witnessRec?.witnessIds ?? [tpl.speakerId])]);
      return Object.freeze({
        id: tpl.id,
        order: tpl.order,
        localTime: tpl.localTime,
        commandId: tpl.commandId,
        missionId: tpl.missionId,
        presentation: tpl.commandId === activeCommandId ? ('played_escort' as const) : ('witnessed_dispatch' as const),
        speakerId: tpl.speakerId,
        speakerName: tpl.speakerName,
        witnessCallsign,
        handoverWitnesses,
        carrierUnitType: endingLeg.carrierUnitType,
        carrierDisplayName: endingLeg.carrierDisplayName,
        plateCoord: tpl.plateCoord,
        location: tpl.location,
        dispatchText: tpl.dispatchText,
        routeSummary: endingLeg.routeDescription,
        campaignLocalDetail: endingLeg.campaignDetail,
        plainAudioDescription: tpl.plainAudioDescription,
        visibleTell: tpl.visibleTell,
        audioCueIds: tpl.audioCueIds,
        chimeNoteCount: 2 as const,
        durationMs: tpl.durationMs,
        horizonState: 'intact' as const,
        observationTier: 'public_dispatch' as const,
        grantsRemoteSight: false as const,
        revealsTacticalFog: false as const,
        liveTacticalSightCoords: Object.freeze([] as const),
        neverCutsPlayableEscort: true as const,
        sourceAnchor: tpl.sourceAnchor,
      });
    })
  );
}

/**
 * Builds the four ordered Day 12 witnessed relay dispatches (`04:10`..`04:55` excluding
 * `activeCommandId`) plus the active command's own played escort leg and all five carrier
 * records. Strictly grants zero live remote sight (`grantsRemoteSight: false`).
 */
export function buildWitnessedDispatchesForCommand(activeCommandId: CampaignCommandId): {
  readonly allFiveLegs: readonly WitnessedRelayDispatch[];
  readonly otherLegDispatches: readonly WitnessedRelayDispatch[];
  readonly activeCommandLeg: WitnessedRelayDispatch;
  readonly jointHandoff: JointHandoffBriefingEntry;
} {
  const allFiveLegs = buildAllFiveRelayLegs(activeCommandId);
  const otherLegDispatches = Object.freeze(allFiveLegs.filter((leg) => leg.commandId !== activeCommandId));
  const activeCommandLeg = allFiveLegs.find((leg) => leg.commandId === activeCommandId)!;
  const spec = FACTION_CALLSIGNS[activeCommandId];
  const contact = getCastMember(spec.dayOneContactId);
  const dayOneWitnessName = contact?.name ?? spec.dayOneContactId;
  const jointHandoff: JointHandoffBriefingEntry = Object.freeze({
    order: 6,
    localTime: '05:02',
    commandId: 'joint',
    activeCommandId,
    carrierUnitType: 'droid',
    carrierDisplayName: 'K-9 Striker',
    plateCoord: 'C3',
    dayOneWitnessId: spec.dayOneContactId,
    dayOneWitnessName,
    callsign: spec.callsign,
    greetingLine: DAY_ONE_GREETING_LINES[activeCommandId],
    telephoneFraming: COMMAND_TELEPHONE_FRAMINGS[activeCommandId],
    plainAudioDescription: `All five channels open at 05:02; ${dayOneWitnessName} confirms your callsign (${spec.callsign}) as the K-9 Striker halts on the white line.`,
    grantsRemoteSight: false,
  });
  return Object.freeze({
    allFiveLegs,
    otherLegDispatches,
    activeCommandLeg,
    jointHandoff,
  });
}

/** Builds the 55x50 Pentad Joint Yard stage layout descriptor for a command. */
export function buildJointYardStageLayout(activeCommandId: CampaignCommandId): JointYardStageLayout {
  const road = CAMPAIGN_ENDING.roadChoices[activeCommandId];
  return Object.freeze({
    endingId: CAMPAIGN_ENDING_ID,
    map: CAMPAIGN_ENDING.map,
    footprintWidthTiles: 55,
    footprintHeightTiles: 50,
    whiteLineCoord: 'C3',
    yardSocketCoord: 'C2',
    latheCoord: 'D3',
    strikerApproachCoord: 'C4',
    fallenGateCoord: 'C5',
    clockBoothCoord: 'B2',
    activeCommandRoadName: road.roadName,
    activeCommandRoadCoord: road.gridCoord,
    activeEnemies: 0,
    allFiveCommandsReady: true,
    whiteFrontHaltedAtLastTrench: true,
    streetLampsLitInDaylight: true,
  });
}

/**
 * Projects witnessed Day 12 dispatches into `#332` `knowledgeGate.ts` public dispatch
 * and sensory cue payloads with ZERO live world coordinates, guaranteeing no remote FoW sight.
 */
export function createWitnessedDispatchPublicBroadcasts(
  dispatches: readonly WitnessedRelayDispatch[],
  simTick: number,
  simSec: number
): {
  readonly dispatches: readonly CampaignPublicDispatch[];
  readonly sensoryCues: readonly CampaignSensoryCue[];
} {
  const pubDispatches: CampaignPublicDispatch[] = [];
  const cues: CampaignSensoryCue[] = [];
  for (let i = 0; i < dispatches.length; i++) {
    const d = dispatches[i];
    const dispatchId = `relay-public:${d.id}`;
    pubDispatches.push(
      Object.freeze({
        id: dispatchId,
        channel: 'Day 12 Public Circuit',
        scope: 'district' as const,
        issuedAtTick: simTick,
        issuedAtSimSec: simSec,
        headline: `${d.localTime} · ${d.carrierDisplayName} (${d.witnessCallsign})`,
        verbatimText: d.dispatchText,
        soundDescription: d.plainAudioDescription,
        districtArea: d.location,
      })
    );
    cues.push(
      Object.freeze({
        id: `relay-cue:${d.id}`,
        channel: 'public_broadcast' as const,
        emittedAtTick: simTick,
        emittedAtSimSec: simSec,
        audioCueId: d.audioCueIds[0],
        soundDescription: d.plainAudioDescription,
        verbatimText: d.dispatchText,
        speaker: `${d.speakerName} (${d.witnessCallsign})`,
        dispatchId,
        districtArea: d.location,
      })
    );
  }
  return Object.freeze({
    dispatches: Object.freeze(pubDispatches),
    sensoryCues: Object.freeze(cues),
  });
}

/**
 * Records the irreversible white-line docking event inside a `#334` checkpoint bundle store
 * so `resolveRestartOptions` immediately invalidates any pre-docking retry checkpoint.
 */
export function recordFractureDockingInCheckpointStore(
  store: CampaignCheckpointBundleStore,
  missionId: string = CAMPAIGN_ENDING_ID
): CampaignCheckpointBundleStore {
  return recordCommittedIrreversibleEvent(store, missionId, CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
}

/** Canonical JSON serialization of a `FractureStageCheckpoint`. */
export function serializeFractureStageCheckpoint(checkpoint: FractureStageCheckpoint): string {
  return canonicalJsonStringify(checkpoint);
}

/**
 * Pure, non-throwing verification of a raw or JSON-serialized `FractureStageCheckpoint`.
 * Never mutates caller state if corrupt or tampered.
 */
export function verifyFractureStageCheckpoint(raw: unknown): FractureCheckpointVerifyResult {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) {
      return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Fracture checkpoint JSON is empty.' };
    }
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Fracture checkpoint JSON is malformed.' };
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Fracture checkpoint root must be an object.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== FRACTURE_STAGE_CHECKPOINT_FORMAT) {
    return {
      ok: false,
      code: 'INVALID_CHECKPOINT',
      message: `Unexpected fracture checkpoint format "${String(obj.format)}".`,
    };
  }
  if (obj.schemaVersion !== FRACTURE_STAGE_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Unsupported fracture checkpoint schemaVersion "${String(obj.schemaVersion)}".`,
    };
  }
  if (
    typeof obj.checkpointId !== 'string' ||
    !obj.checkpointId.trim() ||
    typeof obj.checksum !== 'string' ||
    !obj.state ||
    typeof obj.state !== 'object' ||
    Array.isArray(obj.state)
  ) {
    return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Fracture checkpoint is missing required fields.' };
  }
  const state = obj.state as FractureStageSnapshot;
  if (state.schemaVersion !== FRACTURE_STAGE_SCHEMA_VERSION || state.coreRelay?.core?.coreId !== ORIGINAL_CORE_ID) {
    return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Fracture checkpoint state snapshot is invalid.' };
  }
  const expectedChecksum = computeCanonicalHash(state);
  if (obj.checksum !== expectedChecksum) {
    return {
      ok: false,
      code: 'CHECKSUM_MISMATCH',
      message: 'Fracture checkpoint failed deterministic checksum verification.',
    };
  }
  return { ok: true, checkpoint: cloneRecord(obj as unknown as FractureStageCheckpoint) };
}

function createDefaultJointApproachRelay(
  playerCommandId: CampaignCommandId,
  playerTeam: number,
  eventBus?: CampaignEventBus
): CoreRelaySystem {
  const dockingLine = createDefaultDockingLine();
  const plates = createDefaultRelayPlates();
  return new CoreRelaySystem({
    scenarioId: CAMPAIGN_ENDING_ID,
    playerCommandId,
    playerTeam,
    initialLegOrder: 5,
    initialCoreX: dockingLine.whiteLineX,
    initialCoreZ: dockingLine.whiteLineZ,
    initialCoreCoord: dockingLine.whiteLineCoord,
    initialCarrierUnitId: 501,
    plates,
    enemyExits: createDefaultEnemyExits(),
    dockingLine,
    eventBus,
    units: [
      {
        id: 501,
        callsign: 'K-9 Striker (Joint Relay)',
        type: 'droid',
        displayName: 'K-9 Striker',
        team: playerTeam,
        factionId: 'ironbloom',
        x: dockingLine.whiteLineX,
        z: dockingLine.whiteLineZ,
        coord: dockingLine.whiteLineCoord,
        hp: 200,
        maxHp: 200,
        baseSpeed: 6.0,
      },
      {
        id: 502,
        callsign: 'Anvil Tank (Escort)',
        type: 'tank',
        displayName: 'Anvil Tank',
        team: playerTeam,
        factionId: 'ironbloom',
        x: dockingLine.whiteLineX - 4,
        z: dockingLine.whiteLineZ,
        coord: 'C4',
        hp: 360,
        maxHp: 360,
        baseSpeed: 4.5,
      },
    ],
  });
}

function isMonotonicHorizonHistory(history: readonly FractureHorizonState[]): boolean {
  let maxIdx = -1;
  for (let i = 0; i < history.length; i++) {
    const idx = FRACTURE_HORIZON_ORDER.indexOf(history[i]);
    if (idx < 0 || idx < maxIdx) return false;
    maxIdx = idx;
  }
  return history.length > 0 && history[0] === 'intact';
}

/**
 * Deterministic controller staging the Day 12 joint white-line minute, witnessed dispatches,
 * explicit return/docking order, ordered Fracture sequence, victory persistence, checkpoint
 * save/restore on both sides of docking, and fixed-view reduced-motion + captions projection.
 */
export class FractureStageController {
  readonly endingId = CAMPAIGN_ENDING_ID;
  readonly playerCommandId: CampaignCommandId;
  readonly playerTeam: number;

  private readonly _coreRelay: CoreRelaySystem;
  private readonly _eventBus: CampaignEventBus | undefined;
  private readonly _onSequenceStage: ((stage: FractureSequenceStageSpec) => void) | undefined;
  private readonly _onAudioCue:
    | ((cueIds: readonly string[], context: { readonly fractureUnlocked: boolean }) => void)
    | undefined;

  private readonly _allFiveLegs: readonly WitnessedRelayDispatch[];
  private readonly _otherLegDispatches: readonly WitnessedRelayDispatch[];
  private readonly _activeCommandLeg: WitnessedRelayDispatch;
  private readonly _jointHandoff: JointHandoffBriefingEntry;
  private readonly _jointYard: JointYardStageLayout;

  private _simTick: number;
  private _simMs: number;
  private _phase: FractureStagePhase;
  private _reducedMotion: boolean;
  private _subtitlesEnabled: boolean;
  private _audioDescriptionsEnabled: boolean;

  private _dispatchPlaying: boolean;
  private _activeDispatchIndex: number;
  private _activeDispatchElapsedMs: number;
  private _watchedDispatchOrders: Set<1 | 2 | 3 | 4 | 5>;
  private _skippedDispatchOrders: Set<1 | 2 | 3 | 4 | 5>;
  private _preservedThroughSkip: boolean;

  private _waitElapsedMs: number;
  private _waitElapsedTicks: number;
  private _clerkBroomSweepCount: number;
  private _nonDockingInteractionsByKind: Record<WhiteLineInteractionKind, number>;

  private _docked: boolean;
  private _dockedAtTick: number | null;
  private _dockedAtSimSec: number | null;
  private _fractureTriggerCount: number;
  private _chimeThreeNoteFireCount: number;
  private _activeStageIndex: number | null;
  private _activeStageElapsedMs: number;
  private _totalSequenceElapsedMs: number;
  private _firedStageOrder: FractureSequenceStageId[];
  private _stageFireCounts: Record<FractureSequenceStageId, number>;
  private _horizonState: FractureHorizonState;
  private _horizonHistory: FractureHorizonState[];
  private _fractureUnlocked: boolean;
  private _threeNoteChimeSounded: boolean;
  private _controlReturnedCoord: SurveyGridCoord | null;
  private _victoryRecord: FractureVictoryRecord | null;
  private _committedIrreversibleEventIds: Set<string>;

  private _eventSeq: number;
  private _events: FractureStageEvent[];

  constructor(config: FractureStageConfig) {
    this.playerCommandId = config.playerCommandId;
    this.playerTeam = config.playerTeam ?? 0;
    this._eventBus = config.eventBus;
    this._onSequenceStage = config.onSequenceStage;
    this._onAudioCue = config.onAudioCue;

    const relayData = buildWitnessedDispatchesForCommand(this.playerCommandId);
    this._allFiveLegs = relayData.allFiveLegs;
    this._otherLegDispatches = relayData.otherLegDispatches;
    this._activeCommandLeg = relayData.activeCommandLeg;
    this._jointHandoff = relayData.jointHandoff;
    this._jointYard = buildJointYardStageLayout(this.playerCommandId);

    this._coreRelay =
      config.coreRelay ?? createDefaultJointApproachRelay(this.playerCommandId, this.playerTeam, this._eventBus);

    this._simTick = this._coreRelay.simTick;
    this._simMs = this._coreRelay.simMs;
    this._reducedMotion = Boolean(config.reducedMotion);
    this._subtitlesEnabled = config.subtitlesEnabled !== false;
    this._audioDescriptionsEnabled = config.audioDescriptionsEnabled !== false;

    this._dispatchPlaying = false;
    this._activeDispatchIndex = 0;
    this._activeDispatchElapsedMs = 0;
    this._watchedDispatchOrders = new Set();
    this._skippedDispatchOrders = new Set();
    this._preservedThroughSkip = false;

    this._waitElapsedMs = 0;
    this._waitElapsedTicks = 0;
    this._clerkBroomSweepCount = 0;
    this._nonDockingInteractionsByKind = createZeroInteractionCounts();

    this._docked = false;
    this._dockedAtTick = null;
    this._dockedAtSimSec = null;
    this._fractureTriggerCount = 0;
    this._chimeThreeNoteFireCount = 0;
    this._activeStageIndex = null;
    this._activeStageElapsedMs = 0;
    this._totalSequenceElapsedMs = 0;
    this._firedStageOrder = [];
    this._stageFireCounts = createZeroStageFireCounts();
    this._horizonState = 'intact';
    this._horizonHistory = ['intact'];
    this._fractureUnlocked = false;
    this._threeNoteChimeSounded = false;
    this._controlReturnedCoord = null;
    this._victoryRecord = null;
    this._committedIrreversibleEventIds = new Set();

    this._eventSeq = 0;
    this._events = [];

    const relayDocking = this._coreRelay.getDockingState();
    const relayJoint = this._coreRelay.getJointControlState();
    if (relayDocking.docked) {
      this._phase = 'fractured_complete';
      this._docked = true;
      this._dockedAtTick = relayDocking.dockedAtTick ?? this._simTick;
      this._dockedAtSimSec = msToSec(this._simMs);
      this._fractureTriggerCount = 1;
      this._chimeThreeNoteFireCount = 1;
      this._fractureUnlocked = true;
      this._threeNoteChimeSounded = true;
      this._horizonState = 'fractured';
      this._horizonHistory = ['intact', 'rising', 'fractured'];
      this._controlReturnedCoord = 'C3';
      this._committedIrreversibleEventIds.add(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
      for (const stage of FRACTURE_SEQUENCE_STAGES) {
        this._firedStageOrder.push(stage.id);
        this._stageFireCounts[stage.id] = 1;
      }
      this._victoryRecord = this._buildVictoryRecord(
        relayDocking.dockingUnitId ?? relayJoint.strikerUnitId ?? 501,
        true
      );
    } else if (relayJoint.granted) {
      this._phase = 'awaiting_explicit_order';
    } else {
      this._phase = 'dispatches';
    }
  }

  // ---------------------------------------------------------------------------
  // Read-Only Queries & Accessibility Settings
  // ---------------------------------------------------------------------------

  get simTick(): number {
    return this._simTick;
  }

  get simMs(): number {
    return this._simMs;
  }

  get phase(): FractureStagePhase {
    return this._phase;
  }

  get horizonState(): FractureHorizonState {
    return this._horizonState;
  }

  get reducedMotion(): boolean {
    return this._reducedMotion;
  }

  get coreRelay(): CoreRelaySystem {
    return this._coreRelay;
  }

  configureAccessibility(options: {
    readonly reducedMotion?: boolean;
    readonly subtitlesEnabled?: boolean;
    readonly audioDescriptionsEnabled?: boolean;
  }): void {
    if (options.reducedMotion !== undefined) this._reducedMotion = Boolean(options.reducedMotion);
    if (options.subtitlesEnabled !== undefined) this._subtitlesEnabled = Boolean(options.subtitlesEnabled);
    if (options.audioDescriptionsEnabled !== undefined) {
      this._audioDescriptionsEnabled = Boolean(options.audioDescriptionsEnabled);
    }
  }

  getJointYardLayout(): JointYardStageLayout {
    return this._jointYard;
  }

  getOtherLegDispatches(): readonly WitnessedRelayDispatch[] {
    return this._otherLegDispatches;
  }

  getActiveCommandLeg(): WitnessedRelayDispatch {
    return this._activeCommandLeg;
  }

  getJointHandoffEntry(): JointHandoffBriefingEntry {
    return this._jointHandoff;
  }

  getBriefingBook(): RelayBriefingBook {
    return Object.freeze({
      endingId: this.endingId,
      activeCommandId: this.playerCommandId,
      allFiveLegs: this._allFiveLegs,
      witnessedOtherLegs: this._otherLegDispatches,
      activeCommandLeg: this._activeCommandLeg,
      jointHandoff: this._jointHandoff,
      preservedThroughSkip: this._preservedThroughSkip,
      skippedDispatchOrders: Object.freeze([...this._skippedDispatchOrders].sort((a, b) => a - b)),
      watchedDispatchOrders: Object.freeze([...this._watchedDispatchOrders].sort((a, b) => a - b)),
      grantsRemoteSight: false,
      clockStampsAreRecordingMarkers: true,
    });
  }

  getSideOfDocking(): FractureDockingSide {
    if (!this._docked) return 'pre_docking';
    return this._phase === 'fractured_complete' ? 'post_fracture' : 'mid_fracture';
  }

  getWhiteLineWaitState(): WhiteLineWaitState {
    const relayDocking = this._coreRelay.getDockingState();
    const totalInteractions = WHITE_LINE_INTERACTION_KINDS.reduce(
      (sum, kind) => sum + this._nonDockingInteractionsByKind[kind],
      0
    );
    return Object.freeze({
      atWhiteLine: relayDocking.atWhiteLine || this._phase === 'awaiting_explicit_order' || this._docked,
      awaitingExplicitOrder: this._phase === 'awaiting_explicit_order' && !this._docked,
      docked: this._docked,
      hasCountdownTimer: false,
      autoDockAllowed: false,
      waitElapsedMs: this._waitElapsedMs,
      waitElapsedTicks: this._waitElapsedTicks,
      clerkBroomSweepCount: this._clerkBroomSweepCount,
      lathePaused: this._stageFireCounts.lathe_spinup === 0,
      greenSocketRingActive: this._phase === 'awaiting_explicit_order' && !this._docked,
      nonDockingInteractionCount: totalInteractions,
      nonDockingInteractionsByKind: Object.freeze({ ...this._nonDockingInteractionsByKind }),
    });
  }

  getSequenceProgress(): FractureSequenceProgress {
    const totalDuration = FRACTURE_SEQUENCE_STAGES.reduce((sum, s) => sum + s.durationMs, 0);
    const activeStage = this._activeStageIndex !== null ? FRACTURE_SEQUENCE_STAGES[this._activeStageIndex] : null;
    return Object.freeze({
      activeStageId: activeStage?.id ?? null,
      activeStageIndex: this._activeStageIndex,
      activeStageElapsedMs: this._activeStageElapsedMs,
      totalSequenceElapsedMs: this._totalSequenceElapsedMs,
      totalSequenceDurationMs: totalDuration,
      latheEngaged: this._stageFireCounts.lathe_spinup > 0,
      plateExchangeCompleted: this._stageFireCounts.plate_exchange > 0,
      circularTicketDiskInTray: this._stageFireCounts.plate_exchange > 0,
      heliosStruckOffList: this._stageFireCounts.plate_exchange > 0,
      outerRingFailed: this._stageFireCounts.ring_failure_outer > 0,
      spareRingTrippedByTack: this._stageFireCounts.ring_failure_inner > 0,
      innerRingFailed: this._stageFireCounts.ring_failure_inner > 0,
      threeNoteChimeSounded: this._threeNoteChimeSounded,
      fractureUnlocked: this._fractureUnlocked,
      orbitalRevealCompleted: this._stageFireCounts.orbital_reveal > 0,
      threeNoteChimeCueId: this._threeNoteChimeSounded ? FRACTURE_THREE_NOTE_CHIME_CUE_ID : null,
      codaScoreTrackId: this._fractureUnlocked ? FRACTURE_CODA_SCORE_TRACK_ID : null,
      codaScoreCueId: this._fractureUnlocked ? FRACTURE_CODA_SCORE_CUE_ID : null,
      firedStageOrder: Object.freeze([...this._firedStageOrder]),
      stageFireCounts: Object.freeze({ ...this._stageFireCounts }),
      fractureTriggerCount: this._fractureTriggerCount,
      chimeThreeNoteFireCount: this._chimeThreeNoteFireCount,
      horizonState: this._horizonState,
      horizonHistory: Object.freeze([...this._horizonHistory]),
      controlReturnedCoord: this._controlReturnedCoord,
    });
  }

  getVictoryRecord(): FractureVictoryRecord | null {
    return this._victoryRecord ? Object.freeze({ ...this._victoryRecord }) : null;
  }

  canRetryBeforeDocking(): boolean {
    return !this._docked && !this._committedIrreversibleEventIds.has(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
  }

  getCommittedIrreversibleEventIds(): readonly string[] {
    return Object.freeze([...this._committedIrreversibleEventIds].sort());
  }

  getEvents(): readonly FractureStageEvent[] {
    return Object.freeze([...this._events]);
  }

  // ---------------------------------------------------------------------------
  // 1. Witnessed Dispatches Playback & Skip-Safe Briefing Retention
  // ---------------------------------------------------------------------------

  playDispatches(): WitnessedRelayDispatch | null {
    if (this._phase !== 'dispatches') return null;
    if (this._activeDispatchIndex >= this._otherLegDispatches.length) {
      this._activeDispatchIndex = 0;
    }
    this._dispatchPlaying = true;
    this._activeDispatchElapsedMs = 0;
    const current = this._otherLegDispatches[this._activeDispatchIndex] ?? null;
    if (current) {
      this._emitDispatchStart(current);
    }
    return current;
  }

  skipCurrentDispatch(): RelayBriefingBook {
    if (this._phase !== 'dispatches') return this.getBriefingBook();
    const current = this._otherLegDispatches[this._activeDispatchIndex];
    if (current) {
      if (!this._watchedDispatchOrders.has(current.order)) {
        this._skippedDispatchOrders.add(current.order);
      }
      this._preservedThroughSkip = true;
      this._emit(
        'dispatch.skipped',
        `Skipped witnessed dispatch ${current.localTime} (${current.carrierDisplayName}); carrier record preserved verbatim.`,
        {
          dispatchId: current.id,
          order: current.order,
          carrierDisplayName: current.carrierDisplayName,
          grantsRemoteSight: false,
        }
      );
      this._activeDispatchIndex += 1;
      this._activeDispatchElapsedMs = 0;
      const next = this._otherLegDispatches[this._activeDispatchIndex];
      if (next && this._dispatchPlaying) {
        this._emitDispatchStart(next);
      } else if (!next) {
        this._dispatchPlaying = false;
      }
    }
    return this.getBriefingBook();
  }

  skipDispatches(): RelayBriefingBook {
    if (this._phase === 'dispatches') {
      for (let i = 0; i < this._otherLegDispatches.length; i++) {
        const d = this._otherLegDispatches[i];
        if (!this._watchedDispatchOrders.has(d.order)) {
          this._skippedDispatchOrders.add(d.order);
        }
      }
      this._activeDispatchIndex = this._otherLegDispatches.length;
      this._activeDispatchElapsedMs = 0;
      this._dispatchPlaying = false;
      this._preservedThroughSkip = true;
      this._emit(
        'dispatch.skipped',
        'Skipped witnessed relay dispatches; all five carrier records and witnesses retained in briefing book.',
        {
          skippedOrders: [...this._skippedDispatchOrders].sort((a, b) => a - b),
          preservedCarrierCount: this._allFiveLegs.length,
          grantsRemoteSight: false,
        }
      );
    }
    return this.getBriefingBook();
  }

  // ---------------------------------------------------------------------------
  // 2. Joint Control Gate Call & Indefinite White-Line Hold
  // ---------------------------------------------------------------------------

  acceptGateCall(options: FractureAcceptGateCallOptions = {}): FractureAcceptGateCallResult {
    if (this._phase === 'dispatches') {
      // Preserve any un-watched dispatches cleanly in the briefing book without dropping carrier facts.
      let skippedAny = false;
      for (const d of this._otherLegDispatches) {
        if (!this._watchedDispatchOrders.has(d.order)) {
          this._skippedDispatchOrders.add(d.order);
          skippedAny = true;
        }
      }
      if (skippedAny) {
        this._preservedThroughSkip = true;
      }
      this._activeDispatchIndex = this._otherLegDispatches.length;
      this._dispatchPlaying = false;
    }

    const res = this._coreRelay.acceptGateCallForJointControl({
      playerCommandId: this.playerCommandId,
      currentSelectionIds: options.currentSelectionIds,
      carrierUnitId: options.carrierUnitId,
      actingTeam: options.actingTeam,
    });

    if (!res.ok) {
      return this._buildGateCallResult(
        false,
        res.alreadyGranted ? 'RELAY_REJECTED' : 'JOINT_CONTROL_NOT_GRANTED',
        res.reason,
        res
      );
    }

    this._phase = 'awaiting_explicit_order';
    this._emit(
      'joint_control.accepted',
      `Joint K-9 Striker handed to ${this._jointHandoff.callsign} at the white line.`,
      {
        strikerUnitId: res.strikerUnit?.id ?? null,
        selectedUnitIds: [...res.jointControl.selectedUnitIds],
        selectionPreserved: res.jointControl.selectionPreserved,
        callsign: this._jointHandoff.callsign,
        dayOneWitnessId: this._jointHandoff.dayOneWitnessId,
        footprint: `${this._jointYard.footprintWidthTiles}x${this._jointYard.footprintHeightTiles}`,
      }
    );
    this._emit(
      'white_line.waiting',
      'Joint K-9 Striker halted at the white paint awaiting an explicit player docking order (untimed).',
      {
        whiteLineCoord: this._jointYard.whiteLineCoord,
        hasCountdownTimer: false,
        autoDockAllowed: false,
      }
    );
    this._onAudioCue?.([JOINT_YARD_SOCKET_HUM_CUE_ID], { fractureUnlocked: false });

    return this._buildGateCallResult(true, null, null, res);
  }

  private _buildGateCallResult(
    ok: boolean,
    code: FractureAcceptGateCallResult['code'],
    reason: string | null,
    res: ReturnType<CoreRelaySystem['acceptGateCallForJointControl']>
  ): FractureAcceptGateCallResult {
    return Object.freeze({
      ok,
      code,
      reason,
      alreadyGranted: res.alreadyGranted,
      phase: this._phase,
      strikerUnit: res.strikerUnit,
      jointControl: res.jointControl,
      docking: res.docking,
      selectedUnitIds: res.jointControl.selectedUnitIds,
      selectionPreserved: res.jointControl.selectionPreserved,
      jointYard: this._jointYard,
      dayOneGreeting: this._jointHandoff,
      briefingBook: this.getBriefingBook(),
    });
  }

  /**
   * Records non-docking white-line actions (unit/building inspection, camera pan/zoom/rotate,
   * selecting the clerk, reading passenger manifests, look/stop commands, or moving near paint).
   * Strictly keeps the Striker on the near side and NEVER docks or triggers the Fracture.
   */
  performNonDockingInteraction(input: WhiteLineInteractionInput): WhiteLineInteractionResult {
    this._nonDockingInteractionsByKind[input.kind] += 1;

    if (input.kind === 'inspect_passenger' || input.kind === 'read_passenger_manifest') {
      this._coreRelay.recordNonDockingInteraction('inspect_passenger');
    } else if (input.kind === 'camera_pan' || input.kind === 'camera_zoom' || input.kind === 'camera_rotate') {
      this._coreRelay.recordNonDockingInteraction('pan_gate');
    } else if (input.kind === 'select_clerk') {
      this._coreRelay.recordNonDockingInteraction('select_clerk');
    }

    const road = CAMPAIGN_ENDING.roadChoices[this.playerCommandId];
    let summary: string;
    switch (input.kind) {
      case 'select_clerk':
        summary = `Selected Joint Yard clerk holding two freight cards for ${road.roadName} (${road.gridCoord}); Striker remains on the near side of the white paint.`;
        break;
      case 'read_passenger_manifest':
      case 'inspect_passenger':
        summary = `Inspected waiting groups on ${road.roadName}: "${road.options[0].label}" and "${road.options[1].label}". Other four roads remain unassumed.`;
        break;
      case 'inspect_building':
        summary =
          'Inspected Joint Yard bay: first ordinary work order paused in the lathe (D3), price board down under clock (B2).';
        break;
      case 'inspect_unit':
      case 'select_unit':
        summary = 'Inspected K-9 Striker holding the 31-kilo Singularity Core on the near side of the white line (C3).';
        break;
      case 'camera_pan':
      case 'camera_zoom':
      case 'camera_rotate':
        summary = 'Adjusted camera over the 55x50 Joint Yard approach; Striker stays halted on the paint.';
        break;
      case 'look_command':
      case 'stop_command':
      case 'move_near_paint':
        summary = 'Issued non-docking command near the white line; no scripted pull across the last meter.';
        break;
    }

    const total = WHITE_LINE_INTERACTION_KINDS.reduce((sum, k) => sum + this._nonDockingInteractionsByKind[k], 0);
    this._emit('white_line.non_docking_interaction', summary, {
      kind: input.kind,
      targetId: input.targetId ?? null,
      coord: input.coord ?? null,
      docked: this._docked,
    });

    return Object.freeze({
      ok: true,
      kind: input.kind,
      docked: this._docked,
      phase: this._phase,
      strikerOnNearSide: !this._docked,
      interactionCount: total,
      summary,
      neverAssumesOtherCommandComplete: true,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Irreversible Explicit Docking Order & Ordered Fracture Sequence
  // ---------------------------------------------------------------------------

  issueExplicitDockOrder(request: FractureDockOrderRequest): FractureDockOrderResult {
    if (this._docked || this._coreRelay.getDockingState().docked) {
      this._emit('docking.rejected', 'Original Singularity Core is already docked; duplicate trigger blocked.', {
        code: 'ALREADY_DOCKED',
        fractureTriggerCount: this._fractureTriggerCount,
      });
      return this._makeDockResult(false, 'ALREADY_DOCKED', 'Original Singularity Core is already docked.');
    }

    if (!request.explicitReturnOrder) {
      this._emit('docking.rejected', 'Docking at the white line requires an explicit player return order.', {
        code: 'EXPLICIT_RETURN_ORDER_REQUIRED',
      });
      return this._makeDockResult(
        false,
        'EXPLICIT_RETURN_ORDER_REQUIRED',
        'Docking at the white line requires an explicit player return/docking order.'
      );
    }

    const joint = this._coreRelay.getJointControlState();
    if (!joint.granted || this._phase !== 'awaiting_explicit_order') {
      this._emit('docking.rejected', 'Joint control must be accepted at the white line before docking.', {
        code: 'JOINT_CONTROL_NOT_GRANTED',
      });
      return this._makeDockResult(
        false,
        'JOINT_CONTROL_NOT_GRANTED',
        'Explicit docking requires joint control of the K-9 Striker at the white line.'
      );
    }

    const unitId = request.unitId ?? joint.strikerUnitId ?? -1;
    const team = request.team ?? this.playerTeam;
    const relayRes = this._coreRelay.issueExplicitDockOrder({
      unitId,
      team,
      explicitReturnOrder: true,
    });

    if (!relayRes.ok) {
      const mappedCode =
        relayRes.code === 'ALREADY_DOCKED'
          ? 'ALREADY_DOCKED'
          : relayRes.code === 'DOCKING_NOT_READY'
            ? 'DOCKING_NOT_READY'
            : 'UNAUTHORIZED_DOCK_ORDER';
      this._emit('docking.rejected', relayRes.reason ?? 'Docking order rejected by relay guard.', {
        code: mappedCode,
        relayCode: relayRes.code,
      });
      return this._makeDockResult(false, mappedCode, relayRes.reason ?? 'Docking order rejected.');
    }

    this._docked = true;
    this._dockedAtTick = this._simTick;
    this._dockedAtSimSec = msToSec(this._simMs);
    this._fractureTriggerCount += 1;
    this._committedIrreversibleEventIds.add(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
    this._victoryRecord = this._buildVictoryRecord(unitId, false);
    this._phase = 'fracture_sequence';
    this._activeStageIndex = 0;
    this._activeStageElapsedMs = 0;
    this._totalSequenceElapsedMs = 0;

    this._emit('docking.committed', 'Explicit return order committed; irreversible Fracture sequence begun.', {
      unitId,
      dockedAtTick: this._dockedAtTick,
      fractureTriggerCount: this._fractureTriggerCount,
      noRetryAfterDocking: true,
      hasSpeedTierBonus: false,
    });

    this._enterSequenceStageOnce(0);

    return this._makeDockResult(true, null, null);
  }

  // ---------------------------------------------------------------------------
  // Deterministic 20 Hz Step & Millisecond Advance
  // ---------------------------------------------------------------------------

  step(dt = CAMPAIGN_SIM_DT): void {
    const prevMs = this._coreRelay.simMs;
    this._coreRelay.step(dt);
    const stepMs = Math.max(1, this._coreRelay.simMs - prevMs);
    this._simTick += 1;
    this._simMs += stepMs;
    this._tickActivePhase(stepMs, 1);
  }

  advance(dtMs: number): void {
    const delta = clampIntMs(dtMs);
    if (delta === 0) return;
    const ticks = Math.max(1, Math.round(delta / CAMPAIGN_SIM_STEP_MS));
    this._simTick += ticks;
    this._simMs += delta;
    this._tickActivePhase(delta, ticks);
  }

  // ---------------------------------------------------------------------------
  // 4. Fixed-View Reduced-Motion & Captions Projection (Pure Read-Only)
  // ---------------------------------------------------------------------------

  projectPresentation(overrides?: {
    readonly reducedMotion?: boolean;
    readonly subtitlesEnabled?: boolean;
    readonly audioDescriptionsEnabled?: boolean;
  }): FracturePresentationProjection {
    const reduced = overrides?.reducedMotion ?? this._reducedMotion;
    const subtitles = overrides?.subtitlesEnabled ?? this._subtitlesEnabled;
    const audioDesc = overrides?.audioDescriptionsEnabled ?? this._audioDescriptionsEnabled;

    if (this._phase === 'dispatches') {
      const idx = Math.min(this._activeDispatchIndex, Math.max(0, this._otherLegDispatches.length - 1));
      const d = this._otherLegDispatches[idx];
      const frame: FractureReducedMotionFrame = Object.freeze({
        frameId: `rm-${d.id}`,
        title: `Fixed Dispatch Frame · ${d.localTime} ${d.carrierDisplayName}`,
        anchorCoord: d.plateCoord,
        compositionDescription: `Static public-circuit dispatch slate for ${d.location}; zero remote tactical map sight granted.`,
        mapChangesVisible: Object.freeze(['public_circuit_dispatch_slate']),
        controlReturnedCoord: null,
      });
      return Object.freeze({
        phase: 'dispatches',
        activeCommandId: this.playerCommandId,
        reducedMotion: reduced,
        subtitlesEnabled: subtitles,
        audioDescriptionsEnabled: audioDesc,
        silentPlayParity: true,
        horizonState: 'intact',
        cameraMode: reduced ? 'static_fixed_view' : 'public_circuit_cutaway',
        transitionKind: reduced ? 'crossfade' : 'cut',
        cameraShakeEnabled: false,
        cameraSweepEnabled: false,
        cameraShakeIntensity: 0,
        staticComposedFrame: frame,
        activeStageId: null,
        activeDispatchId: d.id,
        captions: Object.freeze([
          Object.freeze({
            id: `cap-${d.id}`,
            speaker: `${d.speakerName} (${d.witnessCallsign})`,
            mediumBadge: '[PUBLIC CIRCUIT DISPATCH]',
            text: d.dispatchText,
            plainAudioDescription: d.plainAudioDescription,
            chimeNoteCount: d.chimeNoteCount,
            localTime: d.localTime,
          }),
        ]),
        plainAudioDescriptions: Object.freeze([d.plainAudioDescription]),
        visibleTells: Object.freeze([d.visibleTell]),
        activeAudioCueIds: d.audioCueIds,
        chimeNoteCount: d.chimeNoteCount,
        fractureUnlocked: false,
        activeScoreTrackId: DAY12_RELAY_SCORE_TRACK_ID,
        activeScoreCueId: DAY12_RELAY_SCORE_CUE_ID,
        noVictoryCardOverlay: true,
        controlReturnedCoord: null,
        grantsRemoteSight: false,
      });
    }

    if (this._phase === 'awaiting_explicit_order') {
      const frame: FractureReducedMotionFrame = Object.freeze({
        frameId: 'rm-white-line-hold',
        title: 'Fixed View · Pentad Joint Yard White Line (C3)',
        anchorCoord: 'C3',
        compositionDescription:
          'Static composed frame over the 55x50 Joint Yard showing the K-9 Striker halted at the white paint, quiet green socket ring, paused workshop lathe, and daylight street lamps.',
        mapChangesVisible: Object.freeze([
          'striker_halted_at_white_line',
          'green_socket_ring_breathing',
          'daylight_street_lamps_lit',
        ]),
        controlReturnedCoord: 'C3',
      });
      const waitDesc =
        'Grounded low harmonic hum around the Joint Yard socket, muted workshop sounds, and distant daylight street-lamp relays awaiting an explicit docking order.';
      return Object.freeze({
        phase: 'awaiting_explicit_order',
        activeCommandId: this.playerCommandId,
        reducedMotion: reduced,
        subtitlesEnabled: subtitles,
        audioDescriptionsEnabled: audioDesc,
        silentPlayParity: true,
        horizonState: 'intact',
        cameraMode: reduced ? 'static_fixed_view' : 'joint_yard_tactical',
        transitionKind: reduced ? 'crossfade' : 'continuous_track',
        cameraShakeEnabled: false,
        cameraSweepEnabled: false,
        cameraShakeIntensity: 0,
        staticComposedFrame: frame,
        activeStageId: null,
        activeDispatchId: null,
        captions: Object.freeze([
          Object.freeze({
            id: 'cap-0502-callsign',
            speaker: this._jointHandoff.dayOneWitnessName,
            mediumBadge: '[JOINT CHANNEL · 05:02]',
            text: this._jointHandoff.greetingLine,
            plainAudioDescription: this._jointHandoff.plainAudioDescription,
            chimeNoteCount: 0,
            localTime: '05:02',
          }),
        ]),
        plainAudioDescriptions: Object.freeze([this._jointHandoff.plainAudioDescription, waitDesc]),
        visibleTells: Object.freeze([
          'Quiet pulsing green ring around the Joint Yard socket (C2); Striker awaits an explicit return order on C3.',
        ]),
        activeAudioCueIds: Object.freeze([JOINT_YARD_SOCKET_HUM_CUE_ID]),
        chimeNoteCount: 0,
        fractureUnlocked: false,
        activeScoreTrackId: DAY12_RELAY_SCORE_TRACK_ID,
        activeScoreCueId: DAY12_RELAY_SCORE_CUE_ID,
        noVictoryCardOverlay: true,
        controlReturnedCoord: 'C3',
        grantsRemoteSight: false,
      });
    }

    const stage =
      this._phase === 'fracture_sequence' && this._activeStageIndex !== null
        ? FRACTURE_SEQUENCE_STAGES[this._activeStageIndex]
        : FRACTURE_SEQUENCE_STAGES[FRACTURE_SEQUENCE_STAGES.length - 1];

    const captions: FractureCaptionEntry[] = [];
    for (let i = 0; i < stage.turns.length; i++) {
      const t = stage.turns[i];
      captions.push(
        Object.freeze({
          id: `cap-${stage.id}-turn-${i}`,
          speaker: t.speakerName,
          mediumBadge: t.mediumBadge,
          text: t.line,
          plainAudioDescription: stage.plainAudioDescription,
          chimeNoteCount: stage.chimeNoteCount,
          localTime: t.localTime ?? null,
        })
      );
    }
    captions.push(
      Object.freeze({
        id: `cap-${stage.id}-narration`,
        speaker: null,
        mediumBadge: stage.soundsThirdNote ? '[CHIME · 3 NOTES COMPLETE]' : '[SCENE CAPTION]',
        text: stage.narration,
        plainAudioDescription: stage.plainAudioDescription,
        chimeNoteCount: stage.chimeNoteCount,
        localTime: null,
      })
    );

    const isOrbital = stage.id === 'orbital_reveal';
    const cameraMode = reduced ? 'static_fixed_view' : isOrbital ? 'orbital_pullback' : 'street_level_sequence';
    const transitionKind = reduced ? 'crossfade' : stage.standardTransitionKind;
    const cameraShakeEnabled = !reduced && stage.standardShakeIntensity > 0;
    const cameraSweepEnabled = !reduced && stage.standardCameraMotion !== 'yard_workshop_hold';
    const cameraShakeIntensity = reduced ? 0 : stage.standardShakeIntensity;

    return Object.freeze({
      phase: this._phase,
      activeCommandId: this.playerCommandId,
      reducedMotion: reduced,
      subtitlesEnabled: subtitles,
      audioDescriptionsEnabled: audioDesc,
      silentPlayParity: true,
      horizonState: this._horizonState,
      cameraMode,
      transitionKind,
      cameraShakeEnabled,
      cameraSweepEnabled,
      cameraShakeIntensity,
      staticComposedFrame: stage.reducedMotionFrame,
      activeStageId: stage.id,
      activeDispatchId: null,
      captions: Object.freeze(captions),
      plainAudioDescriptions: Object.freeze([stage.plainAudioDescription]),
      visibleTells: Object.freeze([stage.visibleTell]),
      activeAudioCueIds: stage.audioCueIds,
      chimeNoteCount: stage.chimeNoteCount,
      fractureUnlocked: this._fractureUnlocked,
      activeScoreTrackId: stage.scoreTrackId,
      activeScoreCueId: stage.scoreCueId,
      noVictoryCardOverlay: true,
      controlReturnedCoord: this._controlReturnedCoord ?? stage.reducedMotionFrame.controlReturnedCoord,
      grantsRemoteSight: false,
    });
  }

  // ---------------------------------------------------------------------------
  // 5. Deterministic Save / Checkpoint Restoration on Either Side of Docking
  // ---------------------------------------------------------------------------

  serializeState(): FractureStageSnapshot {
    return Object.freeze({
      schemaVersion: FRACTURE_STAGE_SCHEMA_VERSION,
      endingId: this.endingId,
      playerCommandId: this.playerCommandId,
      playerTeam: this.playerTeam,
      simTick: this._simTick,
      simMs: this._simMs,
      phase: this._phase,
      sideOfDocking: this.getSideOfDocking(),
      reducedMotion: this._reducedMotion,
      subtitlesEnabled: this._subtitlesEnabled,
      audioDescriptionsEnabled: this._audioDescriptionsEnabled,
      dispatchPlaying: this._dispatchPlaying,
      activeDispatchIndex: this._activeDispatchIndex,
      activeDispatchElapsedMs: this._activeDispatchElapsedMs,
      watchedDispatchOrders: Object.freeze([...this._watchedDispatchOrders].sort((a, b) => a - b)),
      skippedDispatchOrders: Object.freeze([...this._skippedDispatchOrders].sort((a, b) => a - b)),
      preservedThroughSkip: this._preservedThroughSkip,
      waitElapsedMs: this._waitElapsedMs,
      waitElapsedTicks: this._waitElapsedTicks,
      clerkBroomSweepCount: this._clerkBroomSweepCount,
      nonDockingInteractionsByKind: Object.freeze({ ...this._nonDockingInteractionsByKind }),
      docked: this._docked,
      dockedAtTick: this._dockedAtTick,
      dockedAtSimSec: this._dockedAtSimSec,
      fractureTriggerCount: this._fractureTriggerCount,
      chimeThreeNoteFireCount: this._chimeThreeNoteFireCount,
      activeStageIndex: this._activeStageIndex,
      activeStageElapsedMs: this._activeStageElapsedMs,
      totalSequenceElapsedMs: this._totalSequenceElapsedMs,
      firedStageOrder: Object.freeze([...this._firedStageOrder]),
      stageFireCounts: Object.freeze({ ...this._stageFireCounts }),
      horizonState: this._horizonState,
      horizonHistory: Object.freeze([...this._horizonHistory]),
      fractureUnlocked: this._fractureUnlocked,
      threeNoteChimeSounded: this._threeNoteChimeSounded,
      controlReturnedCoord: this._controlReturnedCoord,
      victoryRecord: this._victoryRecord ? Object.freeze({ ...this._victoryRecord }) : null,
      committedIrreversibleEventIds: Object.freeze([...this._committedIrreversibleEventIds].sort()),
      coreRelay: this._coreRelay.serializeState(),
    });
  }

  computeStateHash(): string {
    return computeCanonicalHash(this.serializeState());
  }

  captureCheckpoint(checkpointId: string): FractureStageCheckpoint {
    const cleanId = checkpointId.trim() || `fracture-cp-${this._simTick}`;
    const state = this.serializeState();
    return Object.freeze({
      format: FRACTURE_STAGE_CHECKPOINT_FORMAT,
      schemaVersion: FRACTURE_STAGE_SCHEMA_VERSION,
      checkpointId: cleanId,
      commandId: this.playerCommandId,
      sideOfDocking: state.sideOfDocking,
      savedAtTick: state.simTick,
      checksum: computeCanonicalHash(state),
      state,
    });
  }

  /**
   * Exact deterministic save restore: restores all internal and relay state verbatim WITHOUT
   * firing any already-triggered lathe, exchange, ring-failure, or third-note callbacks/events.
   */
  restoreState(snapshot: FractureStageSnapshot): boolean {
    if (!snapshot || snapshot.schemaVersion !== FRACTURE_STAGE_SCHEMA_VERSION) return false;
    if (snapshot.playerCommandId !== this.playerCommandId) return false;
    if (!this._coreRelay.restoreState(snapshot.coreRelay)) return false;

    this._simTick = snapshot.simTick;
    this._simMs = snapshot.simMs;
    this._phase = snapshot.phase;
    this._reducedMotion = Boolean(snapshot.reducedMotion);
    this._subtitlesEnabled = Boolean(snapshot.subtitlesEnabled);
    this._audioDescriptionsEnabled = Boolean(snapshot.audioDescriptionsEnabled);
    this._dispatchPlaying = Boolean(snapshot.dispatchPlaying);
    this._activeDispatchIndex = snapshot.activeDispatchIndex;
    this._activeDispatchElapsedMs = snapshot.activeDispatchElapsedMs;
    this._watchedDispatchOrders = new Set(snapshot.watchedDispatchOrders);
    this._skippedDispatchOrders = new Set(snapshot.skippedDispatchOrders);
    this._preservedThroughSkip = Boolean(snapshot.preservedThroughSkip);
    this._waitElapsedMs = snapshot.waitElapsedMs;
    this._waitElapsedTicks = snapshot.waitElapsedTicks;
    this._clerkBroomSweepCount = snapshot.clerkBroomSweepCount;
    this._nonDockingInteractionsByKind = {
      ...createZeroInteractionCounts(),
      ...snapshot.nonDockingInteractionsByKind,
    };
    this._docked = Boolean(snapshot.docked);
    this._dockedAtTick = snapshot.dockedAtTick;
    this._dockedAtSimSec = snapshot.dockedAtSimSec;
    this._fractureTriggerCount = snapshot.fractureTriggerCount;
    this._chimeThreeNoteFireCount = snapshot.chimeThreeNoteFireCount;
    this._activeStageIndex = snapshot.activeStageIndex;
    this._activeStageElapsedMs = snapshot.activeStageElapsedMs;
    this._totalSequenceElapsedMs = snapshot.totalSequenceElapsedMs;
    this._firedStageOrder = [...snapshot.firedStageOrder];
    this._stageFireCounts = {
      ...createZeroStageFireCounts(),
      ...snapshot.stageFireCounts,
    };
    this._horizonState = snapshot.horizonState;
    this._horizonHistory = [...snapshot.horizonHistory];
    this._fractureUnlocked = Boolean(snapshot.fractureUnlocked);
    this._threeNoteChimeSounded = Boolean(snapshot.threeNoteChimeSounded);
    this._controlReturnedCoord = snapshot.controlReturnedCoord;
    this._victoryRecord = snapshot.victoryRecord ? Object.freeze({ ...snapshot.victoryRecord }) : null;
    this._committedIrreversibleEventIds = new Set(snapshot.committedIrreversibleEventIds);
    return true;
  }

  restoreCheckpoint(
    checkpointOrRaw: FractureStageCheckpoint | string | unknown,
    options?: { readonly isRetry?: boolean }
  ): FractureCheckpointRestoreResult {
    const verified = verifyFractureStageCheckpoint(checkpointOrRaw);
    if (!verified.ok) {
      return Object.freeze({
        ok: false,
        code: verified.code,
        reason: verified.message,
        sideOfDocking: null,
        phase: this._phase,
        fractureTriggerCount: this._fractureTriggerCount,
        duplicateTriggersPrevented: false,
      });
    }

    const cp = verified.checkpoint;
    if (options?.isRetry && !this.canRetryBeforeDocking()) {
      return Object.freeze({
        ok: false,
        code: 'NO_RETRY_AFTER_DOCKING',
        reason: 'Docking at the white line is irreversible; pre-docking retry is permanently disabled.',
        sideOfDocking: cp.sideOfDocking,
        phase: this._phase,
        fractureTriggerCount: this._fractureTriggerCount,
        duplicateTriggersPrevented: true,
      });
    }

    if (!this.restoreState(cp.state)) {
      return Object.freeze({
        ok: false,
        code: 'INVALID_CHECKPOINT',
        reason: `Checkpoint "${cp.checkpointId}" belongs to command "${cp.commandId}", not "${this.playerCommandId}".`,
        sideOfDocking: cp.sideOfDocking,
        phase: this._phase,
        fractureTriggerCount: this._fractureTriggerCount,
        duplicateTriggersPrevented: false,
      });
    }

    const duplicateTriggersPrevented = cp.sideOfDocking !== 'pre_docking';
    this._emit(
      'checkpoint.restored',
      `Restored checkpoint "${cp.checkpointId}" (${cp.sideOfDocking}) cleanly without duplicate triggers.`,
      {
        checkpointId: cp.checkpointId,
        sideOfDocking: cp.sideOfDocking,
        phase: this._phase,
        fractureTriggerCount: this._fractureTriggerCount,
        duplicateTriggersPrevented,
      }
    );

    return Object.freeze({
      ok: true,
      code: null,
      reason: null,
      sideOfDocking: cp.sideOfDocking,
      phase: this._phase,
      fractureTriggerCount: this._fractureTriggerCount,
      duplicateTriggersPrevented,
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Runtime Invariant Auditor
  // ---------------------------------------------------------------------------

  auditInvariants(): FractureStageInvariantReport {
    const violations: FractureStageInvariantViolation[] = [];

    const relayAudit = this._coreRelay.auditInvariants();
    if (!relayAudit.ok) {
      violations.push({
        code: 'CORE_RELAY_INVARIANT',
        message: `Underlying CoreRelaySystem failed audit: ${relayAudit.violations.map((v) => v.code).join(', ')}`,
      });
    }

    const book = this.getBriefingBook();
    if (book.allFiveLegs.length !== 5 || book.witnessedOtherLegs.length !== 4) {
      violations.push({
        code: 'BRIEFING_BOOK_INCOMPLETE',
        message: `Expected 5 total relay legs & 4 witnessed dispatches, got ${book.allFiveLegs.length} / ${book.witnessedOtherLegs.length}.`,
      });
    }
    for (const d of book.allFiveLegs) {
      if (d.grantsRemoteSight || d.revealsTacticalFog || d.liveTacticalSightCoords.length > 0) {
        violations.push({
          code: 'REMOTE_SIGHT_LEAK',
          message: `Relay dispatch ${d.id} granted live remote tactical sight.`,
        });
      }
      if (
        d.chimeNoteCount > 2 ||
        d.audioCueIds.includes(FRACTURE_THREE_NOTE_CHIME_CUE_ID) ||
        d.audioCueIds.includes(FRACTURE_CODA_SCORE_CUE_ID)
      ) {
        violations.push({
          code: 'EARLY_THIRD_NOTE_LEAK',
          message: `Relay dispatch ${d.id} leaked Fracture-only three-note chime or coda.`,
        });
      }
    }

    if (!this._docked && (this._fractureUnlocked || this._threeNoteChimeSounded || this._horizonState !== 'intact')) {
      violations.push({
        code: 'EARLY_THIRD_NOTE_LEAK',
        message: 'Fracture chime or horizon shift activated before explicit docking.',
      });
    }

    if (this._fractureTriggerCount > 1 || this._chimeThreeNoteFireCount > 1) {
      violations.push({
        code: 'DOUBLE_FRACTURE_TRIGGER',
        message: `Fracture triggered ${this._fractureTriggerCount}x / 3-note chime fired ${this._chimeThreeNoteFireCount}x (must be <= 1).`,
      });
    }

    for (const id of FRACTURE_SEQUENCE_STAGE_ORDER) {
      if (this._stageFireCounts[id] > 1) {
        violations.push({
          code: 'DOUBLE_STAGE_FIRE',
          message: `Fracture stage "${id}" fired ${this._stageFireCounts[id]} times (must be <= 1).`,
        });
      }
    }

    if (!isMonotonicHorizonHistory(this._horizonHistory)) {
      violations.push({
        code: 'HORIZON_ORDER_VIOLATION',
        message: `Horizon history is non-monotonic: ${this._horizonHistory.join(' -> ')}.`,
      });
    }

    if (this._victoryRecord) {
      if (
        !this._victoryRecord.noRetryAfterDocking ||
        this._victoryRecord.hasSpeedTierBonus ||
        this._victoryRecord.hasSecretBetterTimer ||
        this._victoryRecord.scorePoints !== null ||
        this._victoryRecord.speedGrade !== null
      ) {
        violations.push({
          code: 'SECRET_TIMER_OR_RETRY_LEAK',
          message: 'Victory record violated no-secret-timer / no-retry-after-docking contract.',
        });
      }
    }

    const rmProj = this.projectPresentation({ reducedMotion: true });
    if (
      rmProj.cameraMode !== 'static_fixed_view' ||
      rmProj.transitionKind !== 'crossfade' ||
      rmProj.cameraShakeEnabled ||
      rmProj.cameraSweepEnabled ||
      rmProj.cameraShakeIntensity !== 0 ||
      rmProj.captions.length === 0 ||
      rmProj.plainAudioDescriptions.length === 0
    ) {
      violations.push({
        code: 'REDUCED_MOTION_VIOLATION',
        message: 'Reduced-motion projection failed static-view, zero-shake, or caption parity requirements.',
      });
    }

    return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
  }

  // ---------------------------------------------------------------------------
  // Internal State Machine Helpers
  // ---------------------------------------------------------------------------

  private _tickActivePhase(deltaMs: number, ticks: number): void {
    if (this._phase === 'dispatches' && this._dispatchPlaying) {
      this._advanceDispatches(deltaMs);
      return;
    }
    if (this._phase === 'awaiting_explicit_order') {
      const prevSweeps = Math.floor(this._waitElapsedMs / CLERK_BROOM_SWEEP_INTERVAL_MS);
      this._waitElapsedMs += deltaMs;
      this._waitElapsedTicks += ticks;
      const nextSweeps = Math.floor(this._waitElapsedMs / CLERK_BROOM_SWEEP_INTERVAL_MS);
      for (let s = prevSweeps + 1; s <= nextSweeps; s++) {
        this._clerkBroomSweepCount = s;
        this._emit(
          'white_line.clerk_broom_sweep',
          'The Joint Yard clerk steps outside with a broom and sweeps around the feet of the K-9 Striker.',
          { sweepCount: s, waitElapsedMs: this._waitElapsedMs, docked: false }
        );
      }
      return;
    }
    if (this._phase === 'fracture_sequence') {
      this._advanceFractureSequence(deltaMs);
    }
  }

  private _advanceDispatches(deltaMs: number): void {
    let remainingBudget = deltaMs;
    while (
      remainingBudget > 0 &&
      this._dispatchPlaying &&
      this._activeDispatchIndex < this._otherLegDispatches.length
    ) {
      const current = this._otherLegDispatches[this._activeDispatchIndex];
      const left = Math.max(0, current.durationMs - this._activeDispatchElapsedMs);
      if (remainingBudget < left) {
        this._activeDispatchElapsedMs += remainingBudget;
        remainingBudget = 0;
      } else {
        remainingBudget -= left;
        this._watchedDispatchOrders.add(current.order);
        this._emit(
          'dispatch.completed',
          `Completed witnessed dispatch ${current.localTime} (${current.carrierDisplayName}).`,
          {
            dispatchId: current.id,
            order: current.order,
            grantsRemoteSight: false,
          }
        );
        this._activeDispatchIndex += 1;
        this._activeDispatchElapsedMs = 0;
        const next = this._otherLegDispatches[this._activeDispatchIndex];
        if (next) {
          this._emitDispatchStart(next);
        } else {
          this._dispatchPlaying = false;
        }
      }
    }
  }

  private _advanceFractureSequence(deltaMs: number): void {
    let remainingBudget = deltaMs;
    while (remainingBudget > 0 && this._phase === 'fracture_sequence' && this._activeStageIndex !== null) {
      const stage = FRACTURE_SEQUENCE_STAGES[this._activeStageIndex];
      const left = Math.max(0, stage.durationMs - this._activeStageElapsedMs);
      if (remainingBudget < left) {
        this._activeStageElapsedMs += remainingBudget;
        this._totalSequenceElapsedMs += remainingBudget;
        remainingBudget = 0;
      } else {
        remainingBudget -= left;
        this._totalSequenceElapsedMs += left;
        const nextIndex = this._activeStageIndex + 1;
        if (nextIndex < FRACTURE_SEQUENCE_STAGES.length) {
          this._activeStageIndex = nextIndex;
          this._activeStageElapsedMs = 0;
          this._enterSequenceStageOnce(nextIndex);
        } else {
          this._activeStageIndex = null;
          this._activeStageElapsedMs = 0;
          this._phase = 'fractured_complete';
          this._emit(
            'fracture.completed',
            'Fracture sequence complete; rising district settled with control returned on C3.',
            {
              horizonState: this._horizonState,
              fractureTriggerCount: this._fractureTriggerCount,
              chimeThreeNoteFireCount: this._chimeThreeNoteFireCount,
              controlReturnedCoord: this._controlReturnedCoord,
            }
          );
        }
      }
    }
  }

  private _enterSequenceStageOnce(stageIndex: number): void {
    const stage = FRACTURE_SEQUENCE_STAGES[stageIndex];
    if (!stage || this._stageFireCounts[stage.id] > 0) return;

    this._stageFireCounts[stage.id] = 1;
    this._firedStageOrder.push(stage.id);

    if (stage.horizonState !== this._horizonState) {
      const prev = this._horizonState;
      this._horizonState = stage.horizonState;
      if (this._horizonHistory[this._horizonHistory.length - 1] !== stage.horizonState) {
        this._horizonHistory.push(stage.horizonState);
      }
      this._emit('fracture.horizon_changed', `Horizon transitioned from '${prev}' to '${stage.horizonState}'.`, {
        previousHorizon: prev,
        horizonState: stage.horizonState,
        stageId: stage.id,
      });
    }

    if (stage.unlocksFracture) {
      this._fractureUnlocked = true;
      this._threeNoteChimeSounded = true;
      this._chimeThreeNoteFireCount += 1;
      if (this._victoryRecord) {
        this._victoryRecord = Object.freeze({ ...this._victoryRecord, fractureUnlocked: true });
      }
      this._emit(
        'fracture.chime_unlocked',
        'First complete three-note departure chime sounded; fracture-containment-coda unlocked.',
        {
          cueId: FRACTURE_THREE_NOTE_CHIME_CUE_ID,
          noteCount: 3,
          codaScoreTrackId: FRACTURE_CODA_SCORE_TRACK_ID,
          codaScoreCueId: FRACTURE_CODA_SCORE_CUE_ID,
          chimeThreeNoteFireCount: this._chimeThreeNoteFireCount,
        }
      );
    }

    if (stage.reducedMotionFrame.controlReturnedCoord) {
      this._controlReturnedCoord = stage.reducedMotionFrame.controlReturnedCoord;
    }

    this._emit('fracture.stage_entered', `Entered Fracture stage "${stage.id}": ${stage.title}.`, {
      stageId: stage.id,
      stageIndex,
      horizonState: this._horizonState,
      chimeNoteCount: stage.chimeNoteCount,
      fractureUnlocked: this._fractureUnlocked,
      audioCueIds: [...stage.audioCueIds],
    });

    this._eventBus?.publish(
      'scripted.phase_changed',
      {
        phaseId: `fracture:${stage.id}`,
        previousPhaseId: stageIndex > 0 ? `fracture:${FRACTURE_SEQUENCE_STAGES[stageIndex - 1].id}` : 'white_line_wait',
        reason: stage.title,
      },
      { simTick: this._simTick, simSec: msToSec(this._simMs) }
    );

    this._onSequenceStage?.(stage);
    this._onAudioCue?.(stage.audioCueIds, { fractureUnlocked: this._fractureUnlocked });
  }

  private _emitDispatchStart(d: WitnessedRelayDispatch): void {
    this._emit(
      'dispatch.started',
      `Witnessed dispatch ${d.localTime} (${d.carrierDisplayName}) opened on public circuit.`,
      {
        dispatchId: d.id,
        order: d.order,
        commandId: d.commandId,
        carrierDisplayName: d.carrierDisplayName,
        grantsRemoteSight: false,
      }
    );
    this._onAudioCue?.(d.audioCueIds, { fractureUnlocked: false });
  }

  private _buildVictoryRecord(strikerUnitId: number, fractureUnlocked: boolean): FractureVictoryRecord {
    return Object.freeze({
      endingId: this.endingId,
      commandId: this.playerCommandId,
      callsign: this._jointHandoff.callsign,
      dayOneWitnessId: this._jointHandoff.dayOneWitnessId,
      dayOneWitnessName: this._jointHandoff.dayOneWitnessName,
      coreId: ORIGINAL_CORE_ID,
      dockedAtTick: this._dockedAtTick ?? this._simTick,
      dockedAtSimSec: this._dockedAtSimSec ?? msToSec(this._simMs),
      strikerUnitId,
      yardCoord: this._jointYard.yardSocketCoord,
      whiteLineCoord: this._jointYard.whiteLineCoord,
      winEarnedOnDocking: true,
      fractureUnlocked,
      threeNoteChimeCueId: FRACTURE_THREE_NOTE_CHIME_CUE_ID,
      codaScoreTrackId: FRACTURE_CODA_SCORE_TRACK_ID,
      codaScoreCueId: FRACTURE_CODA_SCORE_CUE_ID,
      noVictoryCardOverFracture: true,
      noRetryAfterDocking: true,
      hasSpeedTierBonus: false,
      hasSecretBetterTimer: false,
      scorePoints: null,
      speedGrade: null,
      waitDurationPenalized: false,
      neverAssumesOtherCommandComplete: true,
      committedIrreversibleEventId: CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
    });
  }

  private _makeDockResult(
    ok: boolean,
    code: FractureDockOrderResult['code'],
    reason: string | null
  ): FractureDockOrderResult {
    return Object.freeze({
      ok,
      code,
      reason,
      docked: this._docked,
      phase: this._phase,
      fractureTriggerCount: this._fractureTriggerCount,
      victoryRecord: this.getVictoryRecord(),
      sequence: this.getSequenceProgress(),
      docking: this._coreRelay.getDockingState(),
    });
  }

  private _emit(kind: FractureStageEventKind, summary: string, details: Readonly<Record<string, unknown>>): void {
    this._eventSeq += 1;
    this._events.push(
      Object.freeze({
        seq: this._eventSeq,
        simTick: this._simTick,
        kind,
        summary,
        details: Object.freeze({ ...details }),
      })
    );
  }
}

/**
 * Static contract audit across all 5 playable commands and all 6 Fracture sequence stages.
 */
export function validateFractureStageContracts(): FractureStageInvariantReport {
  const violations: FractureStageInvariantViolation[] = [];
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const controller = new FractureStageController({ playerCommandId: commandId });
    const preAudit = controller.auditInvariants();
    violations.push(...preAudit.violations);
  }
  const stageIds = FRACTURE_SEQUENCE_STAGES.map((s) => s.id);
  if (stageIds.join(',') !== FRACTURE_SEQUENCE_STAGE_ORDER.join(',')) {
    violations.push({
      code: 'HORIZON_ORDER_VIOLATION',
      message: 'FRACTURE_SEQUENCE_STAGES order does not match FRACTURE_SEQUENCE_STAGE_ORDER.',
    });
  }
  return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
}
