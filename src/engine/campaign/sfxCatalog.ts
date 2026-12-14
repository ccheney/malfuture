/**
 * Packaged Campaign Effects & Ambient Recordings Catalog (#347).
 * Covers all 29 `#347` SFX/ambience commissions from `audioCueSheet.ts`,
 * 5 shared interactive/Core/weather/witness cues, 5 explicit acoustic/viewpoint
 * variants (quarry whistles, deed impact press, ironing hot press, wet parcel),
 * and all 6 finalized departure chimes (5 two-note faction perspectives + the
 * strictly Fracture-gated three-note chime) — 45 leveled 128 kbps MP3 assets in
 * `assets/sfx/campaign/` with complete ElevenLabs MCP provenance.
 */
import { resolveAssetUrl } from '../assetUrl.js';
import type { ConcurrencyGroup, SpatialVisibilityRule } from './audioTypes.js';

export type CampaignSfxDomain = 'machinery' | 'weather' | 'witness' | 'transport' | 'core';

export type VisibleEquivalentKind =
  | 'steam_plume'
  | 'shutter_latch_motion'
  | 'lamp_pulse'
  | 'water_ripple_ring'
  | 'resonator_arc'
  | 'beacon_sweep'
  | 'gate_clearance_strobe'
  | 'paper_ribbon_feed'
  | 'door_threshold_wash'
  | 'turnstile_arc_pulse'
  | 'scale_lamp_pulse'
  | 'door_knock_ripple'
  | 'dry_edge_flash'
  | 'gold_shelter_arc'
  | 'flood_gate_barriers'
  | 'crystal_frost_arc'
  | 'cable_vibration_wave'
  | 'bottle_shimmer_pulse'
  | 'cup_ring_ripple'
  | 'ballot_drum_spin'
  | 'socket_ring_pulse'
  | 'fracture_sky_shear';

export interface VisibleEquivalentSpec {
  readonly kind: VisibleEquivalentKind;
  readonly worldSignal: string;
  readonly silentPlayEvidence: string;
  readonly durationSec: number;
}

export interface SfxLoopTag {
  readonly seamlessLoop: boolean;
  readonly loopStartSec: number;
  readonly loopEndSec: number;
  readonly crossfadeSec: number;
}

export interface SfxVariantEntry {
  readonly variantId: string;
  readonly label: string;
  readonly viewpoint: string;
  readonly packagedPath: string;
  readonly sourceId: string;
  readonly pitchJitter: number;
  readonly gainDb: number;
  readonly durationSec: number;
  readonly integratedLufs: number;
  readonly truePeakDbfs: number;
  readonly dspDerivation: string;
}

export interface CampaignSfxEntry {
  readonly cueId: string;
  readonly label: string;
  readonly domain: CampaignSfxDomain;
  readonly category: 'ambience' | 'sfx' | 'chime';
  readonly critical: boolean;
  readonly allowDuringReveal: boolean;
  readonly interruptibleByUrgentOrder: boolean;
  readonly spatialVisibility: SpatialVisibilityRule;
  readonly maxRangeWu: number;
  readonly concurrencyGroup: ConcurrencyGroup;
  readonly maxConcurrent: number;
  readonly minIntervalSec: number;
  readonly duckingPriority: 1 | 2 | 3 | 4 | 5;
  readonly packagedPath: string;
  readonly sourceIds: readonly string[];
  readonly loop: SfxLoopTag;
  readonly durationSec: number;
  readonly integratedLufs: number;
  readonly truePeakDbfs: number;
  readonly pitchJitter: number;
  readonly visibleEquivalent: VisibleEquivalentSpec | null;
  readonly captionFallback: string;
  readonly variants: readonly SfxVariantEntry[];
}

export interface ViewpointAcousticMetrics {
  readonly id: string;
  readonly label: string;
  readonly viewpoint: string;
  readonly packagedPath: string;
  readonly sourceId: string;
  readonly integratedLufs: number;
  readonly truePeakDbfs: number;
  readonly spectralCentroidHz: number;
  readonly lowBandRatioPct: number;
  readonly midBandRatioPct: number;
  readonly highBandRatioPct: number;
  readonly highBandEnergyDb: number;
  readonly onsetDelayMs: number;
  readonly directToReflectedDb: number;
  readonly crestFactorDb: number;
}

export interface QuarryWhistleComparison {
  readonly cueId: 'comm:sfx:quarry-whistle-dual-mic';
  readonly sharedSourceId: string;
  readonly northHook: ViewpointAcousticMetrics;
  readonly southUnderwater: ViewpointAcousticMetrics;
  readonly chitinSwitchboard: ViewpointAcousticMetrics;
  readonly deltas: {
    readonly centroidDropHookToUnderwaterHz: number;
    readonly centroidDropHookToSwitchboardHz: number;
    readonly highBandDropHookToUnderwaterDb: number;
    readonly onsetDelaySwitchboardVsHookMs: number;
    readonly lufsDeltaHookToUnderwater: number;
  };
}

export interface PressViewpointComparison {
  readonly deedImpactPress: {
    readonly cueId: 'comm:sfx:rustborn-printer-concrete';
    readonly sharedSourceId: string;
    readonly upperDeckClose: ViewpointAcousticMetrics;
    readonly lowerSpanUnderConcrete: ViewpointAcousticMetrics;
    readonly deltas: {
      readonly centroidDropCloseToConcreteHz: number;
      readonly highBandAttenuationDb: number;
      readonly crestFactorDeltaDb: number;
      readonly lufsDeltaCloseToConcrete: number;
    };
  };
  readonly ironingHotPress: {
    readonly cueId: 'comm:amb:glassbone-home-hot-press';
    readonly dryStandbyLoop: ViewpointAcousticMetrics;
    readonly wetShirtSteam: ViewpointAcousticMetrics;
    readonly deltas: {
      readonly lufsRiseWetOverDry: number;
      readonly centroidShiftWetOverDryHz: number;
    };
  };
}

export interface WetParcelComparison {
  readonly cueId: 'camp:sfx:wet-parcel-ring';
  readonly sharedSourceId: string;
  readonly rainWet: ViewpointAcousticMetrics;
  readonly submergedDrain: ViewpointAcousticMetrics;
  readonly deltas: {
    readonly centroidDropRainToSubmergedHz: number;
    readonly highBandAttenuationDb: number;
  };
}

const FLOW_347 = '8I0ZKljx2eMMrP8L69N5';
const SRC_328_STREET = 'elevenlabs:MNvRZKArv7dilUnvtX9C:DAfZ7xxseC71xW6ATtCJ';
const SRC_328_BRONZE = 'elevenlabs:EAoytenktPcG7ODzLT0X:Wf4jFCiNJT6t7NSrb6vB';
const SRC_328_STEEL_RIM = 'elevenlabs:f5spG78aY2jRDBfM04A7:iXgPiZq1bTRhtaJVaqMA';
const src347 = (genId: string): string => `elevenlabs:${FLOW_347}:${genId}`;
const sfxFile = (stem: string): string => `assets/sfx/campaign/${stem}.mp3`;

function vis(
  kind: VisibleEquivalentKind,
  worldSignal: string,
  silentPlayEvidence: string,
  durationSec: number
): VisibleEquivalentSpec {
  return { kind, worldSignal, silentPlayEvidence, durationSec };
}

type SfxTuple = readonly [
  cueId: string,
  label: string,
  domain: CampaignSfxDomain,
  category: 'ambience' | 'sfx' | 'chime',
  critical: boolean,
  allowDuringReveal: boolean,
  visibility: SpatialVisibilityRule,
  maxRangeWu: number,
  group: ConcurrencyGroup,
  maxConcurrent: number,
  minIntervalSec: number,
  priority: 1 | 2 | 3 | 4 | 5,
  stem: string,
  sources: readonly string[],
  seamlessLoop: boolean,
  crossfadeSec: number,
  durationSec: number,
  integratedLufs: number,
  truePeakDbfs: number,
  pitchJitter: number,
  visibleEquivalent: VisibleEquivalentSpec | null,
  captionFallback: string,
  variants?: readonly SfxVariantEntry[],
];

const QUARRY_VARIANTS: readonly SfxVariantEntry[] = [
  {
    variantId: 'viewpoint_north_hook',
    label: 'North Quarry Crane Hook (Near-Field Open Air)',
    viewpoint: 'Ironbloom M6 — overhead crane hook above Slag Delta north block',
    packagedPath: sfxFile('quarry_whistle_hook'),
    sourceId: src347('wiTECQYTmIb2vTk1dR5V'),
    pitchJitter: 0.01,
    gainDb: 0,
    durationSec: 5.15,
    integratedLufs: -17.0,
    truePeakDbfs: -11.7,
    dspDerivation: '90 Hz HPF, +2.5 dB air shelf >2.8 kHz, crisp 58 ms open harbor cliff reflection.',
  },
  {
    variantId: 'viewpoint_south_underwater',
    label: 'South Scale Camera (Submerged Hydrophone)',
    viewpoint: 'Ironbloom M6 — submerged scale lens beneath estuary mud and water column',
    packagedPath: sfxFile('quarry_whistle_underwater'),
    sourceId: src347('wiTECQYTmIb2vTk1dR5V'),
    pitchJitter: 0.01,
    gainDb: -3.0,
    durationSec: 5.23,
    integratedLufs: -20.0,
    truePeakDbfs: -11.8,
    dspDerivation: '45 ms arrival delay, cascaded 480/620 Hz underwater LPF, +4.5 dB 150 Hz cavity resonance.',
  },
  {
    variantId: 'viewpoint_chitin_switchboard',
    label: 'Chitin Fish-Market Switchboard Line',
    viewpoint: 'Chitin M6 — southern fish market receiver across polar-sea telegraph cable',
    packagedPath: sfxFile('quarry_whistle_switchboard'),
    sourceId: src347('wiTECQYTmIb2vTk1dR5V'),
    pitchJitter: 0.005,
    gainDb: -2.1,
    durationSec: 5.3,
    integratedLufs: -19.1,
    truePeakDbfs: -14.2,
    dspDerivation: '180 ms cable arrival delay, 360-2250 Hz carbon-mic bandpass, 4:1 compression, 22 ms booth slap.',
  },
];

const PRESS_VARIANTS: readonly SfxVariantEntry[] = [
  {
    variantId: 'viewpoint_upper_deck_close',
    label: 'Upper Toll Road Footplate (Close Press)',
    viewpoint: 'Aurelia M4 — deed-office trailer footplate beside continuous cream paper roll',
    packagedPath: sfxFile('press_upper_deck_close'),
    sourceId: src347('fKkalTZ5rubfcf1UvGo2'),
    pitchJitter: 0.015,
    gainDb: 0,
    durationSec: 6.46,
    integratedLufs: -17.5,
    truePeakDbfs: -1.9,
    dspDerivation: '75 Hz HPF, +2.5 dB hammer transient presence >3.6 kHz, unoccluded trailer mechanical detail.',
  },
  {
    variantId: 'viewpoint_lower_span_concrete',
    label: 'Lower Free Span (Through Two Floors of Concrete)',
    viewpoint: 'Rustborn M4 — lower inspection lane hearing the woodpecker press through concrete & gutter',
    packagedPath: sfxFile('press_under_concrete'),
    sourceId: src347('fKkalTZ5rubfcf1UvGo2'),
    pitchJitter: 0.015,
    gainDb: -3.4,
    durationSec: 6.53,
    integratedLufs: -20.9,
    truePeakDbfs: -5.2,
    dspDerivation: 'Cascaded 680/1150 Hz concrete-slab LPF, +4.5 dB 135 Hz structural cavity, 28/66 ms soffit echo.',
  },
];

const HOT_PRESS_VARIANTS: readonly SfxVariantEntry[] = [
  {
    variantId: 'press_state_dry_standby',
    label: 'Hot Ironing Press (Dry Standby Room Tone)',
    viewpoint: 'Glassbone Home — dead-letter office above dry idling ironing press',
    packagedPath: sfxFile('glassbone_hot_press_dry'),
    sourceId: src347('Gd0S9y3XMbKMDzniwxD9'),
    pitchJitter: 0,
    gainDb: 0,
    durationSec: 7.6,
    integratedLufs: -24.9,
    truePeakDbfs: -13.4,
    dspDerivation: '70 Hz HPF, 6.5 kHz warm cabinet rolloff, 0.4s equal-power crossfade seamless loop.',
  },
  {
    variantId: 'press_state_wet_shirt_steam',
    label: 'Hot Ironing Press (Wet Shirt Steam Clamp)',
    viewpoint: 'Glassbone Home — wet shirt dropped under hot press releasing steam surge',
    packagedPath: sfxFile('glassbone_hot_press_wet_shirt'),
    sourceId: src347('07jyPcI8V3U2A98eRF9U'),
    pitchJitter: 0.02,
    gainDb: 5.0,
    durationSec: 4.42,
    integratedLufs: -19.9,
    truePeakDbfs: -6.1,
    dspDerivation: '70 Hz HPF, +2.0 dB high-frequency steam sheen >3.2 kHz, transient clamp burst.',
  },
];

const PARCEL_VARIANTS: readonly SfxVariantEntry[] = [
  {
    variantId: 'parcel_rain_wet',
    label: 'Wet Parcel Ring (Rain-Soaked Pavement)',
    viewpoint: 'Field Guide rule — wrapped courier parcel ringing when wet rain hits outer paper',
    packagedPath: sfxFile('wet_parcel_ring'),
    sourceId: src347('93uJmZRJAB7MYa8H8crm'),
    pitchJitter: 0.03,
    gainDb: 0,
    durationSec: 4.37,
    integratedLufs: -17.7,
    truePeakDbfs: -2.2,
    dspDerivation: '80 Hz HPF, crisp wet brass parcel bell transient preserved at -17.7 LUFS.',
  },
  {
    variantId: 'parcel_submerged_drain',
    label: 'Wet Parcel Ring (Submerged Canal / Drain)',
    viewpoint: 'Flooded street drain — submerged courier parcel muffled under standing water',
    packagedPath: sfxFile('wet_parcel_ring_submerged'),
    sourceId: src347('93uJmZRJAB7MYa8H8crm'),
    pitchJitter: 0.02,
    gainDb: -3.0,
    durationSec: 4.43,
    integratedLufs: -20.7,
    truePeakDbfs: -2.9,
    dspDerivation: '780 Hz water damping LPF, +3 dB 240 Hz drain cavity resonance, 26/62 ms wet echo.',
  },
];

const SFX_ROWS: readonly SfxTuple[] = [
  // === 29 #347 Commissioned Cues ===
  [
    'comm:amb:vesper-busy-street-bed',
    'Vesper Busy Wet Street Bed',
    'transport',
    'ambience',
    false,
    false,
    'shroud_diffuse',
    56,
    'ambience_bed',
    2,
    0,
    1,
    'vesper_busy_street_bed',
    [SRC_328_STREET],
    true,
    0.45,
    11.55,
    -22.5,
    -3.7,
    0,
    null,
    'Ambience: busy rain-wet Vesper avenue with rolling tires, electric tram rails, and muted civic machinery.',
  ],
  [
    'comm:sfx:tram-ticket-punch-doors',
    'Number Nine Ticket Punch & Flooded Doors',
    'transport',
    'sfx',
    true,
    false,
    'ui_global',
    0,
    'sfx_ui',
    1,
    2.0,
    3,
    'tram_ticket_punch_doors',
    [src347('0nbVyZ4rOCnEjcMz27f4')],
    false,
    0,
    5.46,
    -17.2,
    -5.6,
    0.015,
    vis(
      'door_threshold_wash',
      'Yellow Number Nine tram doors part and spill cold seawater across dry street paint.',
      'Visible ticket notch flash and expanding dark water apron at the tram sill.',
      4.5
    ),
    'SFX: brass ticket punch clipping cardboard, tram doors sliding open, water pouring onto dry pavement.',
  ],
  [
    'comm:sfx:foundry-hammer-horns',
    'Steel-Floor Hammer & Bus Horn Pair',
    'machinery',
    'sfx',
    false,
    false,
    'sight_required',
    44,
    'sfx_world',
    2,
    2.5,
    3,
    'foundry_hammer_horns',
    [src347('wRTppb25U7VoiWAK2j65')],
    false,
    0,
    5.46,
    -17.5,
    -6.0,
    0.025,
    vis(
      'lamp_pulse',
      'Foundry floor vibrates under the clock tower as May and Brother flash alternating bus headlights.',
      'Alternating warm/cool bus headlamp pulses answering across Gate 47.',
      4.0
    ),
    'SFX: bell hammer felt through a steel floor plus May bass bus horn and Brother thin horn answering.',
  ],
  [
    'comm:sfx:cooling-steel-ticks',
    'Cooling Casting Pit Steel Ticks',
    'machinery',
    'sfx',
    false,
    false,
    'sight_required',
    36,
    'sfx_world',
    2,
    4.0,
    2,
    'cooling_steel_ticks',
    [src347('fVSWqR60KvSm9f2KYBa4')],
    true,
    0.35,
    5.65,
    -21.7,
    -1.7,
    0.02,
    null,
    'SFX: cooling foundry steel ticking softly at the edge of hearing across two matched casting pits.',
  ],
  [
    'comm:sfx:suspended-piano-plank',
    'Suspended Piano Plank Chord',
    'witness',
    'sfx',
    true,
    false,
    'public_broadcast',
    0,
    'sfx_world',
    1,
    3.0,
    4,
    'suspended_piano_plank',
    [src347('bIBxzjyGUzSV5EgvLrjH')],
    false,
    0,
    4.98,
    -18.1,
    -2.3,
    0.01,
    vis(
      'cable_vibration_wave',
      'Suspension cables under the Acid Bridgehead weigh office ripple visibly as the plank strikes the strings.',
      'Visible chord pulse ring radiating along the bridge cables and swaying hanging piano frame.',
      4.2
    ),
    'SFX: resonant upright piano chord struck with a wooden plank beneath the Acid Bridgehead weigh office.',
  ],
  [
    'comm:sfx:maglev-tannoy-lid',
    'Thumbnail Rubbing & Under-Track Lid Horn',
    'transport',
    'sfx',
    false,
    false,
    'sight_required',
    40,
    'sfx_world',
    1,
    2.0,
    3,
    'maglev_tannoy_lid',
    [src347('RtmXktrEmnm6NPG3TBeJ')],
    false,
    0,
    4.98,
    -17.9,
    -8.6,
    0.02,
    null,
    'SFX: stiff paper rubbed with a thumbnail and outgoing train horn resonating through a steel hatch lid.',
  ],
  [
    'comm:sfx:rolling-mill-whistle-cut',
    'Rolling Mill Cut-Tail Whistle',
    'machinery',
    'sfx',
    true,
    false,
    'sight_required',
    52,
    'sfx_world',
    1,
    4.0,
    4,
    'rolling_mill_whistle_cut',
    [src347('2pxp5rohch0hdmLnXNkc')],
    false,
    0,
    4.35,
    -17.5,
    -10.6,
    0.01,
    vis(
      'steam_plume',
      'Yellow mill barriers fold down and a sharp vertical steam plume shears off flat when the steel rollers halt.',
      'Abrupt steam-plume cutoff synced with stopped roller warning lamps.',
      4.35
    ),
    'SFX: descending rolling-mill shift whistle whose echo cuts off dead when the steel rollers stop.',
  ],
  [
    'comm:sfx:quarry-whistle-dual-mic',
    'Slag Delta Dual-Mic Quarry Whistle',
    'machinery',
    'sfx',
    true,
    false,
    'public_broadcast',
    0,
    'sfx_world',
    1,
    6.0,
    4,
    'quarry_whistle_hook',
    [src347('wiTECQYTmIb2vTk1dR5V')],
    false,
    0,
    5.15,
    -17.0,
    -11.7,
    0.01,
    vis(
      'steam_plume',
      'Twin white steam jets fire above the north crane hook as the south scale needle drops a hand-breadth into mud.',
      'Paired double steam plume + red subsidence scale needle dip visible on both north and south maps.',
      5.2
    ),
    'SFX: identical double subsidence quarry whistle heard from the crane hook, underwater camera, and switchboard.',
    QUARRY_VARIANTS,
  ],
  [
    'comm:sfx:foundry-gate-brakes-chalk',
    'Hot Chalk Snap & Bus-Brake West Gate',
    'machinery',
    'sfx',
    true,
    false,
    'public_broadcast',
    0,
    'sfx_world',
    1,
    3.0,
    4,
    'foundry_gate_brakes_chalk',
    [src347('Phd5NGojnxmhSAYK4jNx')],
    false,
    0,
    5.88,
    -16.9,
    -3.8,
    0.01,
    vis(
      'gate_clearance_strobe',
      'Chalk dust puffs under blast plates as amber gate clearance strobes descend with the giant west gate shadow.',
      'Descending shadow sweep + amber brake-exhaust vents along the west gate frame.',
      5.5
    ),
    'SFX: hot chalk snapping under iron plates and the giant west gate lowering on layered pneumatic bus brakes.',
  ],
  [
    'comm:sfx:ironbloom-home-kettle-cards',
    'Time Office Kettle & Punched-Card Strip',
    'machinery',
    'sfx',
    false,
    false,
    'sight_required',
    28,
    'sfx_world',
    2,
    3.0,
    2,
    'ironbloom_home_kettle_cards',
    [src347('9GpKTPabLhoo9GYxT6VM')],
    false,
    0,
    4.83,
    -20.8,
    -1.0,
    0.025,
    null,
    'SFX: uncleaned kettle sputtering, clock punch clicking, and stiff punched shift cards erupting from the booth.',
  ],
  [
    'comm:amb:glassbone-home-hot-press',
    'Ironing Shop Hot Press Room Tone',
    'machinery',
    'ambience',
    false,
    false,
    'explored_muffled',
    42,
    'ambience_bed',
    1,
    0,
    1,
    'glassbone_hot_press_dry',
    [src347('Gd0S9y3XMbKMDzniwxD9'), src347('07jyPcI8V3U2A98eRF9U')],
    true,
    0.4,
    7.6,
    -24.9,
    -13.4,
    0,
    vis(
      'steam_plume',
      'Warm vapor curls gently from the pressing room grate, flaring thick white when a wet shirt drops under the iron.',
      'Steady pale vent shimmer intensifying into a dense white steam puff when the press clamps.',
      4.4
    ),
    'Ambience: warm dry ironing press room tone before and after a wet shirt drops under it, plus crisp paper creases.',
    HOT_PRESS_VARIANTS,
  ],
  [
    'comm:sfx:glassbone-bottle-tones',
    'Rill Contact-Mic Bottle Tones',
    'witness',
    'sfx',
    true,
    false,
    'sight_required',
    34,
    'sfx_world',
    2,
    1.5,
    3,
    'glassbone_bottle_tones',
    [src347('Po1ZU8pK1dy6yT6AzM3a')],
    false,
    0,
    4.98,
    -18.8,
    -2.6,
    0.02,
    vis(
      'bottle_shimmer_pulse',
      'Row of spring-cork medicine bottles catches the chemist cross light in ordered harmonic pulses.',
      'Color-coded bottle rack glow synchronized with each tapped glass pitch.',
      4.5
    ),
    'SFX: spring-cork glass medicine bottle notes over low contact-mic hum and rolling pharmacy shutters.',
  ],
  [
    'comm:sfx:glassbone-knit-catcher-coin',
    'Ticket Catcher & Pell Biting Stamp',
    'witness',
    'sfx',
    true,
    false,
    'sight_required',
    32,
    'sfx_world',
    1,
    2.0,
    3,
    'glassbone_knit_catcher_coin',
    [src347('b39DNDqFjf87q4Gatj81')],
    false,
    0,
    4.37,
    -18.6,
    -1.6,
    0.015,
    vis(
      'shutter_latch_motion',
      'Numbered capsule shutters flick open in groups of five while the brass stamp glint catches mirror light.',
      'Visible numbered lobby shutter flip and gleaming stamp-edge flash in Pell’s chair mirror.',
      4.0
    ),
    'SFX: rapid knitting-machine ticket catcher and metallic coin rattle resolving into teeth biting a brass ticket stamp.',
  ],
  [
    'comm:sfx:glassbone-water-door-brushes',
    'Open-Water Door Slam & Sweeper Brushes',
    'weather',
    'sfx',
    true,
    false,
    'sight_required',
    48,
    'sfx_world',
    1,
    3.0,
    3,
    'glassbone_water_door_brushes',
    [src347('3UnkXn6hJ448GmdWcPC5')],
    false,
    0,
    5.46,
    -16.9,
    -2.1,
    0.02,
    vis(
      'water_ripple_ring',
      'Concentric surface rings race across the flooded avenue from the slamming door as sweeping sparks spray behind.',
      'Expanding bright harbor ripple ring and coarse wire-brush spray trail across wet asphalt.',
      5.0
    ),
    'SFX: projected double-door slamming across open harbor water; cut train horn leaving giant wire brushes loud.',
  ],
  [
    'comm:sfx:glassbone-bath-shoes-freight',
    'Bath Tile Ceramic Clicks & Freight Trio',
    'witness',
    'sfx',
    false,
    false,
    'sight_required',
    30,
    'sfx_world',
    2,
    1.5,
    2,
    'glassbone_bath_shoes_freight',
    [src347('E6AZ2o1lapakq479SiSz')],
    false,
    0,
    4.98,
    -18.9,
    -2.3,
    0.025,
    null,
    'SFX: clean ceramic shoe clicks behind bath lockers plus steel freight bolt, fluttering paper snow, and reverse roller.',
  ],
  [
    'comm:sfx:chitin-spoon-empty-cup',
    'Spoon Against Empty Cup ("Tik")',
    'witness',
    'sfx',
    true,
    false,
    'sight_required',
    28,
    'sfx_world',
    1,
    2.0,
    4,
    'chitin_spoon_empty_cup',
    [src347('KbvfyrlEWB7f7XODKRVZ')],
    false,
    0,
    3.82,
    -17.8,
    -2.4,
    0.01,
    vis(
      'cup_ring_ripple',
      'Six reflections in the yellow spring water shimmer together as the bare metal spoon taps the empty tin rim.',
      'Clean single concentric spring ripple & etched spoon-mark highlight (no insect swarm overlay).',
      3.5
    ),
    'SFX: single clear bare tap of a metal spoon against an empty tin cup with zero insect buzz.',
  ],
  [
    'comm:sfx:chitin-fare-gate-six-tooth',
    'Six-Tooth Musical Fare Gate',
    'transport',
    'sfx',
    true,
    false,
    'sight_required',
    36,
    'sfx_world',
    1,
    1.5,
    3,
    'chitin_fare_gate_six_tooth',
    [src347('MObyVlEjeAcRkHcHnXwy')],
    false,
    0,
    4.98,
    -18.5,
    -2.2,
    0.01,
    vis(
      'turnstile_arc_pulse',
      'Each ratchet tooth lights a segment of a full six-step ground arc across the tidal turnstile grille.',
      'Six-segment illuminated ground arc completing visibly when sound is muted (Chitin M2 spec).',
      4.5
    ),
    'SFX: worn six-tooth subway turnstile stepping through one tune fragment per passage over wet clay tracks.',
  ],
  [
    'comm:sfx:chitin-tap-shutoff-bite',
    'Dry Tap Shutoff & Silent Thread Bite',
    'weather',
    'sfx',
    true,
    false,
    'sight_required',
    34,
    'sfx_world',
    1,
    2.5,
    4,
    'chitin_tap_shutoff_bite',
    [src347('nnWQp1A2f6ooaHkiGJ7M')],
    false,
    0,
    4.46,
    -17.2,
    -4.0,
    0.01,
    vis(
      'dry_edge_flash',
      'Wet basin shimmer halts at one straight shaved edge as the white clutch thread parts cleanly.',
      'Visible wet-to-dry shoreline freeze and crisp snapped white thread glint (no music cue).',
      4.0
    ),
    'SFX: thirsty basin noise shutting off like a brass faucet into silence, followed by one dry thread snap.',
  ],
  [
    'comm:sfx:chitin-wet-hood-drip',
    'Wet Harness Right-Ear Drip & Forty Hooks',
    'weather',
    'sfx',
    false,
    false,
    'sight_required',
    24,
    'sfx_world',
    2,
    1.2,
    2,
    'chitin_wet_hood_drip',
    [src347('g4E7gQPp2XLgVk5ojNiX')],
    false,
    0,
    4.55,
    -20.6,
    -1.4,
    0.02,
    null,
    'SFX: close right-panned water drip inside a wet mine hood, forty hanging iron hooks shifting, and final latch click.',
  ],
  [
    'comm:sfx:chitin-filter-pipes-feet',
    'Filter-Run Pipes & Bare-Concrete Feet',
    'witness',
    'sfx',
    false,
    false,
    'sight_required',
    34,
    'sfx_world',
    2,
    1.5,
    2,
    'chitin_filter_pipes_feet',
    [src347('qhgsWzOSBSfz4iowu2nn')],
    false,
    0,
    4.98,
    -19.7,
    -2.6,
    0.02,
    null,
    'SFX: five tuned wash-drum pressure pipes humming softly with small Mantis feet clicking on dry concrete.',
  ],
  [
    'comm:sfx:aurelia-home-draining-piano',
    'Flooded Lobby Piano Draining',
    'weather',
    'sfx',
    false,
    false,
    'explored_muffled',
    38,
    'ambience_oneshot',
    1,
    4.0,
    2,
    'aurelia_home_draining_piano',
    [src347('1dR3OTGVvElSjY8d7kjm')],
    true,
    0.4,
    6.6,
    -21.1,
    -4.0,
    0.01,
    null,
    'SFX: saltwater-soaked upright hotel piano dripping onto slack strings and draining into a shallow metal tray.',
  ],
  [
    'comm:sfx:aurelia-dawn-glass-nails',
    'Dawn Fingernails On Glasshouses',
    'witness',
    'sfx',
    false,
    false,
    'sight_required',
    28,
    'sfx_world',
    1,
    2.5,
    2,
    'aurelia_dawn_glass_nails',
    [src347('284xhshjuxN2XTU9Sey9')],
    false,
    0,
    4.39,
    -21.6,
    -2.5,
    0.025,
    null,
    'SFX: a dozen delicate fingernails tapping lightly against clear conservatory glass panes at dawn.',
  ],
  [
    'comm:sfx:aurelia-ballot-drum-breath',
    'Glass Ballot Drum & Calibration Breath',
    'witness',
    'sfx',
    true,
    false,
    'sight_required',
    36,
    'sfx_world',
    1,
    1.5,
    3,
    'aurelia_ballot_drum_breath',
    [src347('i3pLMzQY7w3OZuWC4oLr')],
    false,
    0,
    4.76,
    -20.4,
    -2.0,
    0.015,
    vis(
      'ballot_drum_spin',
      'Folded paper birds tumble inside the rotating glass ballot drum until the brass calibration arms snap closed.',
      'Visible drum rotation halt and locking indicator bar on the glass cylinder.',
      4.5
    ),
    'SFX: folded paper birds ticking inside a rotating glass cylinder, pausing as calibration arms latch shut.',
  ],
  [
    'comm:sfx:aurelia-pier-shelter-bird',
    'Pier Rain Shelter Crowd & Dock Bird',
    'weather',
    'sfx',
    true,
    false,
    'public_broadcast',
    0,
    'sfx_world',
    1,
    3.0,
    4,
    'aurelia_pier_shelter_bird',
    [src347('BnxwRsPDoZpqpupe7Ut3')],
    false,
    0,
    5.46,
    -17.7,
    -3.9,
    0.01,
    vis(
      'gold_shelter_arc',
      'Eleven-second golden Aegis canopy sheds sheets of cold rain off the pier edge while a dock bird pecks the mic boom.',
      'Bright gold dome rain-deflection ring and visible perched bird tapping the pier camera housing.',
      5.4
    ),
    'SFX: soaked pier rain hushed beneath eleven seconds of gold shelter canopy, ending with a dock bird pecking the mic.',
  ],
  [
    'comm:sfx:rustborn-gearbox-belt-sign',
    'Two Gearbox Knocks & Belt Sign',
    'transport',
    'sfx',
    false,
    false,
    'sight_required',
    34,
    'sfx_world',
    2,
    2.5,
    2,
    'rustborn_gearbox_belt_sign',
    [src347('QcydgshxReDNBVclF5Qz')],
    false,
    0,
    4.98,
    -18.6,
    -2.6,
    0.025,
    null,
    'SFX: two recurring knocks inside the Technical gearbox and a tin road sign rattling along a conveyor belt.',
  ],
  [
    'comm:sfx:rustborn-tin-pavement-bell',
    'Pie Tin, Scale Bell & Octave-Drop Diesel',
    'transport',
    'sfx',
    true,
    false,
    'sight_required',
    40,
    'sfx_world',
    1,
    2.0,
    4,
    'rustborn_tin_pavement_bell',
    [src347('BDKZX0hit3t1cpTMtq5F')],
    false,
    0,
    5.46,
    -17.4,
    -5.2,
    0.015,
    vis(
      'scale_lamp_pulse',
      'All five recessed toll-scale lamps light steady green as the Land-Train chassis settles visibly under 31 kg.',
      'Five-lamp registry row lighting full green + visible exhaust puff on diesel compression drop.',
      5.0
    ),
    'SFX: rolling aluminum pie tin on asphalt, satisfied brass scale bell, and diesel dropping an octave under 31 kg.',
  ],
  [
    'comm:sfx:rustborn-printer-concrete',
    'Under-Concrete Printer & Pencil Survey',
    'machinery',
    'sfx',
    true,
    false,
    'sight_required',
    48,
    'sfx_world',
    1,
    2.5,
    4,
    'press_under_concrete',
    [src347('fKkalTZ5rubfcf1UvGo2')],
    false,
    0,
    6.53,
    -20.9,
    -5.2,
    0.015,
    vis(
      'paper_ribbon_feed',
      'Continuous cream deed paper spills over the upper trailer balcony while vibration dust dances along the lower span gutter.',
      'Visible streaming cream paper ribbon and upper/lower viewpoint indicator tag.',
      6.4
    ),
    'SFX: heavy impact deed printer heard close on the upper toll footplate and muffled through two floors of concrete below.',
    PRESS_VARIANTS,
  ],
  [
    'comm:sfx:rustborn-closing-knock',
    'Odometer Zeroes & Front Door Knock',
    'transport',
    'sfx',
    true,
    false,
    'ui_global',
    0,
    'sfx_ui',
    1,
    3.0,
    4,
    'rustborn_closing_knock',
    [src347('0ZKvvFqfQKpqXmTRUFQu')],
    false,
    0,
    5.3,
    -19.2,
    -2.2,
    0.01,
    vis(
      'door_knock_ripple',
      'Odometer drums roll cleanly to all zeroes and three rhythmic light pulses tap along the front doorframe.',
      'Visible 000000 odometer roll and three sequential door-knock highlight rings.',
      5.0
    ),
    'SFX: mechanical odometer rolling through zeroes, idling diesel switching off, then three clear front door knocks.',
  ],
  [
    'comm:sfx:last-lift-lathe-brass-bell',
    'Joint Yard Lathe, Brass Bell & Ice Shear',
    'core',
    'sfx',
    true,
    true,
    'public_broadcast',
    0,
    'transfer_relay',
    1,
    2.0,
    5,
    'last_lift_lathe_brass_bell',
    [src347('T0XB4XAKbHwVxkJMW0ts')],
    false,
    0,
    6.74,
    -16.6,
    -5.7,
    0,
    vis(
      'resonator_arc',
      'The stalled Joint Yard lathe spins smoothly, the brass booth clapper swings, and a pale polar fracture line opens the horizon.',
      'Spinning lathe chuck spark, swung booth bell glow, and rising skyline shear in reduced-motion view.',
      6.7
    ),
    'SFX: stalled workshop lathe spinning up, operating-booth brass bell, freight shaft clunk, and polar ice parting.',
  ],

  // === 5 Shared Interactive Campaign Cues (Weather / Witness / Core) ===
  [
    'camp:sfx:harbor-flood-gate',
    'Harbor Tidal Flood Gate Lock',
    'weather',
    'sfx',
    true,
    false,
    'explored_muffled',
    76,
    'sfx_world',
    1,
    4.0,
    4,
    'harbor_flood_gate',
    [src347('P8h7Bca21UBwqGnVhTBQ')],
    false,
    0,
    5.38,
    -17.4,
    -5.5,
    0.02,
    vis(
      'flood_gate_barriers',
      'Steel flood leaves drop between warning beacons as foaming whitewater steps back along the spillway pillars.',
      'Visible gate leaf drop + three-step waterline markers descending across the lock wall.',
      5.2
    ),
    'SFX: steel harbor tidal flood gate groaning shut through iron guides with a hydraulic lock thud and spillway surge.',
  ],
  [
    'camp:sfx:white-front-crystal-crack',
    'White Vitrix Front Crystal Fracture',
    'weather',
    'sfx',
    true,
    false,
    'sight_required',
    48,
    'sfx_world',
    2,
    2.5,
    4,
    'white_front_crystal_crack',
    [src347('vRTArEjizaxjFXwW7ChB')],
    false,
    0,
    4.24,
    -17.5,
    -3.7,
    0.03,
    vis(
      'crystal_frost_arc',
      'Pale jagged mineral veins flash outward across wet paving stones as the white Vitrix front advances.',
      'High-contrast white mineral growth edge flashing across the lock apron.',
      4.2
    ),
    'SFX: creeping white Vitrix mineral front crackling across wet concrete into a sharp glassy crystalline fracture.',
  ],
  [
    'camp:sfx:wet-parcel-ring',
    'Wet Courier Parcel Ring',
    'witness',
    'sfx',
    true,
    false,
    'sight_required',
    38,
    'sfx_world',
    2,
    1.8,
    4,
    'wet_parcel_ring',
    [src347('93uJmZRJAB7MYa8H8crm')],
    false,
    0,
    4.37,
    -17.7,
    -2.2,
    0.03,
    vis(
      'water_ripple_ring',
      'Bright concentric water-ring pulses expand around the soaked parcel wrapper each time rain or puddle water hits it.',
      'Pulsing cyan water-ripple ring directly over the wet parcel carrier (field-guide physical rule).',
      4.2
    ),
    'SFX: small bright brass bell ringing urgently inside a rain-soaked cardboard courier parcel.',
    PARCEL_VARIANTS,
  ],
  [
    'camp:sfx:shutter-latch-phone',
    'Storefront Shutter Latch & Public Phone Lift',
    'witness',
    'sfx',
    true,
    false,
    'sight_required',
    32,
    'sfx_world',
    2,
    1.2,
    3,
    'shutter_latch_phone',
    [src347('Fsxqb9KnDZCPhx5Tp1hu')],
    false,
    0,
    3.1,
    -17.8,
    -1.4,
    0.025,
    vis(
      'shutter_latch_motion',
      'Iron shutter latch slides and shop sign flips before the door opens; payphone hook switch pops up.',
      'Visible sliding shutter latch telegraph and lit payphone booth lamp prior to ambush or caller reveal.',
      3.0
    ),
    'SFX: iron storefront shutter bolt sliding open before a door moves, followed by a public phone handset lifting.',
  ],
  [
    'camp:amb:core-socket-hum',
    'Singularity Core Yard Socket Hum',
    'core',
    'ambience',
    true,
    true,
    'sight_required',
    52,
    'ambience_bed',
    1,
    0,
    4,
    'core_socket_hum',
    [src347('zikJLviygpziNRNhzTqN')],
    true,
    0.5,
    7.5,
    -23.5,
    -14.6,
    0,
    vis(
      'socket_ring_pulse',
      'A quiet steady green ring breathes around the Joint Yard socket awaiting the 31-kilo Singularity Core.',
      'Calm pulsing green socket ring showing magnetic Core lock readiness without sound.',
      7.5
    ),
    'Ambience: grounded harmonic hum of the 31-kilo Singularity Core resonating inside the Joint Yard socket.',
  ],

  // === 6 Finalized Packaged Departure Chimes (5 Two-Note Faction + 1 Fracture-Only Three-Note) ===
  [
    'chime:2note:ironbloom',
    'Departure Chime (2-Note · Ironbloom Foundry)',
    'core',
    'chime',
    true,
    false,
    'public_broadcast',
    0,
    'chime_solo',
    1,
    12.0,
    4,
    'chime_2note_ironbloom',
    [SRC_328_BRONZE],
    false,
    0,
    5.2,
    -19.1,
    -5.8,
    0,
    vis(
      'beacon_sweep',
      'Two amber kiln-tower beacon pulses sweep across the foundry yard, halting abruptly before a third.',
      'Two-beat amber station indicator bar stopping unfinished on beat 2 (Ironbloom perspective).',
      5.2
    ),
    '[Chime — 2 notes, Ironbloom] Two heavy cast-bronze notes ring like a sound casting; the third note never comes.',
  ],
  [
    'chime:2note:glassbone',
    'Departure Chime (2-Note · Glassbone Missing Interval)',
    'core',
    'chime',
    true,
    false,
    'public_broadcast',
    0,
    'chime_solo',
    1,
    12.0,
    4,
    'chime_2note_glassbone',
    [SRC_328_BRONZE],
    false,
    0,
    6.0,
    -17.7,
    -7.2,
    0,
    vis(
      'beacon_sweep',
      'Two crystalline cyan optical beacons flash across wet tenement glass followed by an empty third socket.',
      'Two lit interval segments plus one visibly dark empty third slot held for 2.2 seconds.',
      6.0
    ),
    '[Chime — 2 notes, Glassbone] Two clear glass-bright intervals hang in a long silence where the third tone is missing.',
  ],
  [
    'chime:2note:chitin',
    'Departure Chime (2-Note · Chitin Bone Conduction)',
    'core',
    'chime',
    true,
    false,
    'public_broadcast',
    0,
    'chime_solo',
    1,
    12.0,
    4,
    'chime_2note_chitin',
    [SRC_328_BRONZE],
    false,
    0,
    5.04,
    -17.3,
    -5.5,
    0,
    vis(
      'beacon_sweep',
      'Two warm low ground ripples shudder through damp tunnel puddles and brood carapaces, stopping unfinished.',
      'Two concentric subterranean tremor rings with no resolving third ring.',
      5.0
    ),
    '[Chime — 2 notes, Chitin] Two low bone-conducted vibrations hum through teeth and tunnel stone, stopping unfinished.',
  ],
  [
    'chime:2note:aurelia',
    'Departure Chime (2-Note · Aurelia Level Meter)',
    'core',
    'chime',
    true,
    false,
    'public_broadcast',
    0,
    'chime_solo',
    1,
    12.0,
    4,
    'chime_2note_aurelia',
    [SRC_328_BRONZE],
    false,
    0,
    4.8,
    -18.1,
    -6.7,
    0,
    vis(
      'beacon_sweep',
      'Corner orbital telemetry level meter jumps cleanly twice in crisp gold bars then drops flat with zero outdoor air.',
      'Corner station VU meter showing exactly two telemetry peaks and a flat zero floor.',
      4.8
    ),
    '[Chime — 2 notes, Aurelia] Dry orbital telemetry feed pings twice on the corner level meter with no outdoor air.',
  ],
  [
    'chime:2note:rustborn',
    'Departure Chime (2-Note · Rustborn Fan-Belt Shutoff)',
    'core',
    'chime',
    true,
    false,
    'public_broadcast',
    0,
    'chime_solo',
    1,
    12.0,
    4,
    'chime_2note_rustborn',
    [SRC_328_BRONZE],
    false,
    0,
    7.2,
    -19.3,
    -4.3,
    0,
    vis(
      'beacon_sweep',
      'Cab alternator lamp clicks dark as the fan belt coasts down, followed by two distant highway beacon blinks.',
      'Dashboard fan-belt indicator extinguishes before two distant amber road-bell pulses appear.',
      7.2
    ),
    '[Chime — 2 notes, Rustborn] Idling diesel cab and fan belt click off into hush so two distant bell notes carry through.',
  ],
  [
    'chime:3note:fracture',
    'Departure Chime (3-Note Complete · FRACTURE ONLY)',
    'core',
    'chime',
    true,
    true,
    'public_broadcast',
    0,
    'chime_solo',
    1,
    30.0,
    5,
    'chime_3note_fracture',
    [SRC_328_BRONZE, SRC_328_STEEL_RIM],
    false,
    0,
    7.0,
    -16.9,
    -5.8,
    0,
    vis(
      'fracture_sky_shear',
      'All three departure beacon segments complete in bright open air as the polar ice splits and Vesper opens to orbit.',
      'Complete 3-segment beacon resolution + captioned third forged-steel note (strictly Fracture-only).',
      7.0
    ),
    '[Chime — COMPLETE 3 NOTES, FRACTURE ONLY] Clean bronze C5 -> G5 resolves on forged-steel rim C6 as the planet opens.',
  ],
];

export const CAMPAIGN_SFX_CATALOG: readonly CampaignSfxEntry[] = SFX_ROWS.map(
  ([
    cueId,
    label,
    domain,
    category,
    critical,
    allowDuringReveal,
    spatialVisibility,
    maxRangeWu,
    concurrencyGroup,
    maxConcurrent,
    minIntervalSec,
    duckingPriority,
    stem,
    sourceIds,
    seamlessLoop,
    crossfadeSec,
    durationSec,
    integratedLufs,
    truePeakDbfs,
    pitchJitter,
    visibleEquivalent,
    captionFallback,
    variants,
  ]) => ({
    cueId,
    label,
    domain,
    category,
    critical,
    allowDuringReveal,
    interruptibleByUrgentOrder: !critical && category !== 'chime',
    spatialVisibility,
    maxRangeWu,
    concurrencyGroup,
    maxConcurrent,
    minIntervalSec,
    duckingPriority,
    packagedPath: sfxFile(stem),
    sourceIds,
    loop: {
      seamlessLoop,
      loopStartSec: seamlessLoop ? crossfadeSec : 0,
      loopEndSec: seamlessLoop ? Number((durationSec - crossfadeSec).toFixed(2)) : durationSec,
      crossfadeSec,
    },
    durationSec,
    integratedLufs,
    truePeakDbfs,
    pitchJitter,
    visibleEquivalent,
    captionFallback,
    variants: variants ?? [],
  })
);

export const CAMPAIGN_SFX_CATALOG_MAP: ReadonlyMap<string, CampaignSfxEntry> = new Map(
  CAMPAIGN_SFX_CATALOG.map((entry) => [entry.cueId, entry])
);

export const ALL_PACKAGED_CAMPAIGN_SFX_PATHS: readonly string[] = Array.from(
  new Set(CAMPAIGN_SFX_CATALOG.flatMap((entry) => [entry.packagedPath, ...entry.variants.map((v) => v.packagedPath)]))
);

export const QUARRY_WHISTLE_COMPARISON: QuarryWhistleComparison = {
  cueId: 'comm:sfx:quarry-whistle-dual-mic',
  sharedSourceId: src347('wiTECQYTmIb2vTk1dR5V'),
  northHook: {
    id: 'quarry_whistle_hook',
    label: 'North Quarry Crane Hook (Open Air)',
    viewpoint: 'Ironbloom M6 — near-field overhead hook',
    packagedPath: sfxFile('quarry_whistle_hook'),
    sourceId: src347('wiTECQYTmIb2vTk1dR5V'),
    integratedLufs: -17.0,
    truePeakDbfs: -11.7,
    spectralCentroidHz: 3072,
    lowBandRatioPct: 0.0,
    midBandRatioPct: 99.1,
    highBandRatioPct: 0.9,
    highBandEnergyDb: 8.87,
    onsetDelayMs: 32.8,
    directToReflectedDb: -5.12,
    crestFactorDb: 14.07,
  },
  southUnderwater: {
    id: 'quarry_whistle_underwater',
    label: 'South Scale Camera (Underwater Hydrophone)',
    viewpoint: 'Ironbloom M6 — submerged estuary scale lens',
    packagedPath: sfxFile('quarry_whistle_underwater'),
    sourceId: src347('wiTECQYTmIb2vTk1dR5V'),
    integratedLufs: -20.0,
    truePeakDbfs: -11.8,
    spectralCentroidHz: 701,
    lowBandRatioPct: 2.5,
    midBandRatioPct: 97.9,
    highBandRatioPct: 0.0,
    highBandEnergyDb: -28.49,
    onsetDelayMs: 73.5,
    directToReflectedDb: -2.96,
    crestFactorDb: 16.24,
  },
  chitinSwitchboard: {
    id: 'quarry_whistle_switchboard',
    label: 'Chitin Fish-Market Switchboard Line',
    viewpoint: 'Chitin M6 — carbon-mic line receiver across polar sea',
    packagedPath: sfxFile('quarry_whistle_switchboard'),
    sourceId: src347('wiTECQYTmIb2vTk1dR5V'),
    integratedLufs: -19.1,
    truePeakDbfs: -14.2,
    spectralCentroidHz: 1092,
    lowBandRatioPct: 0.0,
    midBandRatioPct: 99.9,
    highBandRatioPct: 0.1,
    highBandEnergyDb: 1.0,
    onsetDelayMs: 182.7,
    directToReflectedDb: -4.01,
    crestFactorDb: 11.88,
  },
  deltas: {
    centroidDropHookToUnderwaterHz: 2371,
    centroidDropHookToSwitchboardHz: 1980,
    highBandDropHookToUnderwaterDb: 37.36,
    onsetDelaySwitchboardVsHookMs: 149.9,
    lufsDeltaHookToUnderwater: 3.0,
  },
};

export const PRESS_VIEWPOINT_COMPARISON: PressViewpointComparison = {
  deedImpactPress: {
    cueId: 'comm:sfx:rustborn-printer-concrete',
    sharedSourceId: src347('fKkalTZ5rubfcf1UvGo2'),
    upperDeckClose: {
      id: 'press_upper_deck_close',
      label: 'Aurelia M4 Upper Road Footplate (Close)',
      viewpoint: 'Upper toll highway — unoccluded mechanical press beside paper spill',
      packagedPath: sfxFile('press_upper_deck_close'),
      sourceId: src347('fKkalTZ5rubfcf1UvGo2'),
      integratedLufs: -17.5,
      truePeakDbfs: -1.9,
      spectralCentroidHz: 5237,
      lowBandRatioPct: 0.1,
      midBandRatioPct: 57.5,
      highBandRatioPct: 62.2,
      highBandEnergyDb: 34.51,
      onsetDelayMs: 4.3,
      directToReflectedDb: -0.25,
      crestFactorDb: 20.59,
    },
    lowerSpanUnderConcrete: {
      id: 'press_under_concrete',
      label: 'Rustborn M4 Lower Free Span (Under Two Floors of Concrete)',
      viewpoint: 'Lower inspection lane — woodpecker impact press occluded by concrete & rain gutter',
      packagedPath: sfxFile('press_under_concrete'),
      sourceId: src347('fKkalTZ5rubfcf1UvGo2'),
      integratedLufs: -20.9,
      truePeakDbfs: -5.2,
      spectralCentroidHz: 1041,
      lowBandRatioPct: 4.6,
      midBandRatioPct: 96.1,
      highBandRatioPct: 1.0,
      highBandEnergyDb: 16.23,
      onsetDelayMs: 5.0,
      directToReflectedDb: -0.5,
      crestFactorDb: 18.85,
    },
    deltas: {
      centroidDropCloseToConcreteHz: 4196,
      highBandAttenuationDb: 18.28,
      crestFactorDeltaDb: 1.74,
      lufsDeltaCloseToConcrete: 3.4,
    },
  },
  ironingHotPress: {
    cueId: 'comm:amb:glassbone-home-hot-press',
    dryStandbyLoop: {
      id: 'glassbone_hot_press_dry',
      label: 'Glassbone Home Hot Press (Dry Standby Room Tone)',
      viewpoint: 'Dead-letter office above dry idling ironing press',
      packagedPath: sfxFile('glassbone_hot_press_dry'),
      sourceId: src347('Gd0S9y3XMbKMDzniwxD9'),
      integratedLufs: -24.9,
      truePeakDbfs: -13.4,
      spectralCentroidHz: 2445,
      lowBandRatioPct: 93.6,
      midBandRatioPct: 12.3,
      highBandRatioPct: 1.3,
      highBandEnergyDb: 14.56,
      onsetDelayMs: 2.0,
      directToReflectedDb: -0.98,
      crestFactorDb: 11.57,
    },
    wetShirtSteam: {
      id: 'glassbone_hot_press_wet_shirt',
      label: 'Glassbone Home Hot Press (Wet Shirt Steam Surge)',
      viewpoint: 'Pressing room steam surge as wet cotton shirt drops onto hot platen',
      packagedPath: sfxFile('glassbone_hot_press_wet_shirt'),
      sourceId: src347('07jyPcI8V3U2A98eRF9U'),
      integratedLufs: -19.9,
      truePeakDbfs: -6.1,
      spectralCentroidHz: 7568,
      lowBandRatioPct: 0.3,
      midBandRatioPct: 4.0,
      highBandRatioPct: 98.2,
      highBandEnergyDb: 21.65,
      onsetDelayMs: 305.7,
      directToReflectedDb: -14.2,
      crestFactorDb: 23.65,
    },
    deltas: {
      lufsRiseWetOverDry: 5.0,
      centroidShiftWetOverDryHz: 5123,
    },
  },
};

export const WET_PARCEL_COMPARISON: WetParcelComparison = {
  cueId: 'camp:sfx:wet-parcel-ring',
  sharedSourceId: src347('93uJmZRJAB7MYa8H8crm'),
  rainWet: {
    id: 'wet_parcel_ring',
    label: 'Wet Parcel Ring (Rain-Soaked Pavement)',
    viewpoint: 'Surface rain puddle triggering parcel brass bell',
    packagedPath: sfxFile('wet_parcel_ring'),
    sourceId: src347('93uJmZRJAB7MYa8H8crm'),
    integratedLufs: -17.7,
    truePeakDbfs: -2.2,
    spectralCentroidHz: 7209,
    lowBandRatioPct: 0.1,
    midBandRatioPct: 7.2,
    highBandRatioPct: 92.7,
    highBandEnergyDb: 27.38,
    onsetDelayMs: 4.0,
    directToReflectedDb: 3.77,
    crestFactorDb: 24.56,
  },
  submergedDrain: {
    id: 'wet_parcel_ring_submerged',
    label: 'Wet Parcel Ring (Submerged Canal / Drain)',
    viewpoint: 'Flooded curb drain damping high-frequency bell overtones',
    packagedPath: sfxFile('wet_parcel_ring_submerged'),
    sourceId: src347('93uJmZRJAB7MYa8H8crm'),
    integratedLufs: -20.7,
    truePeakDbfs: -2.9,
    spectralCentroidHz: 1911,
    lowBandRatioPct: 17.4,
    midBandRatioPct: 79.8,
    highBandRatioPct: 4.4,
    highBandEnergyDb: 14.36,
    onsetDelayMs: 6.1,
    directToReflectedDb: 4.97,
    crestFactorDb: 24.51,
  },
  deltas: {
    centroidDropRainToSubmergedHz: 5298,
    highBandAttenuationDb: 13.02,
  },
};

export function getCampaignSfxEntry(cueId: string): CampaignSfxEntry | undefined {
  return CAMPAIGN_SFX_CATALOG_MAP.get(cueId);
}

export function listCampaignSfxByDomain(domain: CampaignSfxDomain): readonly CampaignSfxEntry[] {
  return CAMPAIGN_SFX_CATALOG.filter((e) => e.domain === domain);
}

export function resolveCampaignSfxUrl(entryOrRepoPath: CampaignSfxEntry | string): string {
  const rel = typeof entryOrRepoPath === 'string' ? entryOrRepoPath : entryOrRepoPath.packagedPath;
  const prefixed = rel.startsWith('./') ? rel : `./${rel}`;
  return resolveAssetUrl(prefixed);
}

export function resolveCampaignSfxVariantUrl(cueId: string, variantId?: string): string | null {
  const entry = CAMPAIGN_SFX_CATALOG_MAP.get(cueId);
  if (!entry) return null;
  if (variantId) {
    const variant = entry.variants.find((v) => v.variantId === variantId);
    if (variant) return resolveCampaignSfxUrl(variant.packagedPath);
  }
  return resolveCampaignSfxUrl(entry.packagedPath);
}
