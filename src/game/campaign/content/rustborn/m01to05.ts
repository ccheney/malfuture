/**
 * Rustborn Nomads authored missions 01 through 05 (#392–#396):
 *   01 · Cash on collection (Rustbasin Gulch, 70x60)
 *   02 · Roadside attractions (Nomad Badlands, 85x85)
 *   03 · Everything goes (Acid Bridgehead, 115x100 · shared with ironbloom-03)
 *   04 · The free span (Harbor Exchange, 145x105 · shared with aurelia-04)
 *   05 · The thing under the floor (Caravan Wastes, 180x100)
 *
 * Composes on `src/game/campaign/content/missionKit.ts`.
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine/render, ui,
 * factionLore, or i18n imports.
 */

import type { SurveyGridCoord } from '../../types.js';
import type { CampaignRehearsalDetachmentUnit, CampaignRehearsalStep } from '../../rehearsal/types.js';
import type {
  CampaignCrossingKind,
  CampaignCrossingSpec,
  CampaignMovementClass,
  CampaignOffstageDestinationSpec,
  CampaignOuterEdgeStyle,
  CampaignOuterWorldSpec,
  CampaignRoadSpec,
} from '../../../map/campaign/types.js';
import type {
  AuthoredCampaignMission,
  AuthoredMissionBranchSpec,
  AuthoredMissionDiscovery,
  AuthoredMissionEncounter,
  AuthoredMissionSilentCue,
} from '../missionKit.js';

const ALL_PASS_CLASSES: readonly CampaignMovementClass[] = Object.freeze([
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
]);

export function rbUnit(
  id: number,
  type: string,
  label: string,
  movementClass: CampaignMovementClass,
  coord: SurveyGridCoord,
  opts?: {
    readonly hp?: number;
    readonly maxHp?: number;
    readonly visionRadiusTiles?: number;
    readonly borrowed?: boolean;
  }
): CampaignRehearsalDetachmentUnit {
  return Object.freeze({
    id,
    type,
    label,
    movementClass,
    coord,
    ...(opts?.hp !== undefined ? { hp: opts.hp } : {}),
    ...(opts?.maxHp !== undefined ? { maxHp: opts.maxHp } : {}),
    ...(opts?.visionRadiusTiles !== undefined ? { visionRadiusTiles: opts.visionRadiusTiles } : {}),
    ...(opts?.borrowed !== undefined ? { borrowed: opts.borrowed } : {}),
  });
}

export function rbRoad(
  id: string,
  name: string,
  cells: readonly SurveyGridCoord[],
  aprons?: readonly SurveyGridCoord[],
  cls: CampaignRoadSpec['cls'] = 'arterial',
  widthTiles = 4
): CampaignRoadSpec {
  return Object.freeze({
    id,
    name,
    cls,
    cells: Object.freeze([...cells]),
    widthTiles,
    vehicleLane: true,
    ...(aprons && aprons.length > 0 ? { convoyApronCells: Object.freeze([...aprons]), minConvoyApronTiles: 4 } : {}),
  });
}

export function rbCrossing(
  id: string,
  name: string,
  kind: CampaignCrossingKind,
  from: SurveyGridCoord,
  to: SurveyGridCoord,
  widthTiles = 4
): CampaignCrossingSpec {
  return Object.freeze({
    id,
    name,
    kind,
    from,
    to,
    widthTiles,
    publicWalkway: true,
    allowedClasses: ALL_PASS_CLASSES,
  });
}

export function rbOuter(
  edges: readonly [CampaignOuterEdgeStyle, CampaignOuterEdgeStyle, CampaignOuterEdgeStyle, CampaignOuterEdgeStyle],
  offstageDestinations: readonly CampaignOffstageDestinationSpec[] = []
): Partial<CampaignOuterWorldSpec> {
  return Object.freeze({
    defaultStyle: edges[0],
    north: edges[0],
    east: edges[1],
    south: edges[2],
    west: edges[3],
    waterElevation: -0.18,
    slopeElevation: 0.72,
    cityElevation: 0.24,
    offstageDestinations: Object.freeze([...offstageDestinations]),
  });
}

export function rbDisc(
  id: string,
  coord: SurveyGridCoord,
  label: string,
  summary: string,
  visualCue: string,
  captionFallback: string
): AuthoredMissionDiscovery {
  return Object.freeze({
    id,
    coord,
    label,
    witnessRequired: true,
    summary,
    visualCue,
    captionFallback,
  });
}

export function rbEnc(
  id: string,
  cell: SurveyGridCoord,
  from: SurveyGridCoord,
  trigger: AuthoredMissionEncounter['triggerKind'],
  outcome: AuthoredMissionEncounter['clearedOutcome'],
  visual: string,
  caption: string
): AuthoredMissionEncounter {
  const encounter: AuthoredMissionEncounter = {
    id,
    coord: cell,
    originCoord: from,
    triggerKind: trigger,
    clearedOutcome: outcome,
    telegraphVisual: visual,
    captionFallback: caption,
  };
  return Object.freeze(encounter);
}

export function rbSilent(
  id: string,
  audioCueId: string,
  visualEquivalent: string,
  captionText: string,
  critical = true
): AuthoredMissionSilentCue {
  return Object.freeze({ id, audioCueId, visualEquivalent, captionText, critical });
}

export interface RbBranchOptions {
  readonly customSteps?: readonly CampaignRehearsalStep[];
  readonly customUnits?: readonly CampaignRehearsalDetachmentUnit[];
  readonly forcePreset?: 'standard' | 'minimum_surviving' | 'custom';
  readonly optionalSideJobCompleted?: boolean;
  readonly orderIds?: readonly string[];
}

export function rbBranch(
  id: string,
  title: string,
  summary: string,
  flags: Readonly<Record<string, boolean | string | number>>,
  opts?: RbBranchOptions
): AuthoredMissionBranchSpec {
  const branch: {
    id: string;
    title: string;
    summary: string;
    emittedCarryoverFlags: Readonly<Record<string, boolean | string | number>>;
    orderIds?: readonly string[];
    optionalSideJobCompleted?: boolean;
    forcePreset?: 'standard' | 'minimum_surviving' | 'custom';
    customUnits?: readonly CampaignRehearsalDetachmentUnit[];
    customSteps?: readonly CampaignRehearsalStep[];
  } = {
    id,
    title,
    summary,
    emittedCarryoverFlags: Object.freeze({ ...flags }),
  };
  if (opts?.orderIds) branch.orderIds = Object.freeze([...opts.orderIds]);
  if (opts?.optionalSideJobCompleted !== undefined) {
    branch.optionalSideJobCompleted = opts.optionalSideJobCompleted;
  }
  if (opts?.forcePreset) branch.forcePreset = opts.forcePreset;
  if (opts?.customUnits) branch.customUnits = Object.freeze([...opts.customUnits]);
  if (opts?.customSteps) branch.customSteps = Object.freeze([...opts.customSteps]);
  return Object.freeze(branch);
}

export function rbMission(spec: AuthoredCampaignMission): AuthoredCampaignMission {
  return Object.freeze(spec);
}

// ============================================================================
// Mission 01 (#392) — Cash on collection · Rustbasin Gulch (70x60)
// ============================================================================

const M1_SOLO_RIG_STEPS: readonly CampaignRehearsalStep[] = Object.freeze([
  { simTick: 5, kind: 'production.request', payload: { category: 'unit', itemId: 'towrig' } },
  { simTick: 10, kind: 'unit.move', payload: { unitId: 1, coord: 'B4', witnessDiscoveryId: 'rb01-falling-tools' } },
  { simTick: 22, kind: 'unit.move', payload: { unitId: 2, coord: 'D4', witnessDiscoveryId: 'rb01-survey-wreck' } },
  { simTick: 34, kind: 'unit.move', payload: { unitId: 2, coord: 'A4', witnessDiscoveryId: 'rb01-garage-wall-note' } },
  { simTick: 42, kind: 'state.flag', payload: { flag: 'obj:rustborn-01:tow-survey-wreck:done', value: true } },
  { simTick: 46, kind: 'checkpoint.request', payload: { checkpointId: 'rustborn-01:cp:technical-repaired' } },
  // After repair, Technical is disabled into a home-repairable wreck; solo Rig still finishes via West ford.
  { simTick: 55, kind: 'unit.destroy', payload: { unitId: 1, reason: 'bridge_gang_ambush_repairable_at_home' } },
  {
    simTick: 65,
    kind: 'unit.move',
    payload: { unitId: 2, coord: 'A3', witnessDiscoveryId: 'rb01-marker-fork-tractor' },
  },
  { simTick: 78, kind: 'unit.move', payload: { unitId: 2, coord: 'A2' } },
  { simTick: 92, kind: 'unit.move', payload: { unitId: 2, coord: 'D1', witnessDiscoveryId: 'rb01-tram-rubbing' } },
  { simTick: 100, kind: 'state.flag', payload: { flag: 'obj:rustborn-01:meet-number-nine:done', value: true } },
]);

export const RUSTBORN_MISSION_01: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-01',
  issueNumber: 392,
  sourceSheet: 'docs/campaign/operations/rustborn/01.md',
  seed: 39201,
  mapOverrides: {
    theme: 'rustbasin',
    outerWorld: rbOuter(
      ['slopes', 'slopes', 'offstage_road', 'slopes'],
      [
        { id: 'rb01-nine-cut', name: 'Number Nine Tram Cut', edge: 'north', anchorCoord: 'E1', widthTiles: 4 },
        { id: 'rb01-diner-road', name: 'South Highway to Diner', edge: 'south', anchorCoord: 'B5', widthTiles: 4 },
      ]
    ),
    spawnCoord: 'A4',
    rivalSpawnCoords: ['C2'],
    sightLimitRadiusTiles: 6,
    cellSurfaces: {
      A1: 'dirt',
      B1: 'street',
      C1: 'street',
      D1: 'street',
      E1: 'street',
      A2: 'shallow_water',
      B2: 'street',
      C2: 'courtyard',
      D2: 'street',
      E2: 'shallow_water',
      A3: 'street',
      B3: 'dirt',
      C3: 'seep',
      D3: 'street',
      E3: 'courtyard',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'dirt',
      A5: 'courtyard',
      B5: 'street',
      C5: 'dirt',
      D5: 'street',
      E5: 'shallow_water',
    },
    cellElevations: {
      A1: 0.62,
      E1: 0.42,
      A2: 0.04,
      E2: 0.04,
      C3: 0.02,
      E5: 0.04,
    },
    roads: [
      rbRoad('rb01-gully-tow', 'Old Highway Survey Gully', ['A4', 'B4', 'C4', 'D4'], ['A4', 'D4']),
      rbRoad(
        'rb01-west-ford-route',
        'West Ford to Tram Stop',
        ['A4', 'A3', 'A2', 'B1', 'C1', 'D1', 'E1'],
        ['A4', 'D1']
      ),
      rbRoad('rb01-east-bridge-route', 'East Bridge Toll Span', ['A3', 'B3', 'D3', 'D2', 'D1'], ['D2', 'D1']),
      rbRoad('rb01-vending-cut', 'Wrong Axle Vending Spur', ['A4', 'B5', 'C5', 'D5'], ['D5'], 'track', 3),
    ],
    crossings: [
      rbCrossing('rb01-west-ford', 'Terracotta West Ford', 'ford', 'A3', 'A2', 4),
      rbCrossing('rb01-east-bridge', 'Toll Gang East Bridge', 'bridge', 'D3', 'D2', 4),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'scout', 'Dune-Ripper Technical (2/3 HP, Garage Bill)', 'wheeled', 'A4', {
      hp: 80,
      maxHp: 120,
      visionRadiusTiles: 7,
    }),
    rbUnit(2, 'towrig', 'Borrowed Heavy Salvage Tow-Rig', 'tracked', 'A4', {
      hp: 260,
      maxHp: 260,
      visionRadiusTiles: 7,
      borrowed: true,
    }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb01-falling-tools',
      'B4',
      'Dropped shovel and brush trail',
      'Tools tumble down Low ramp past the broken expressway shadow toward the survey wreck.',
      'Fallen shovel and bristle brush glinting beside blinking canyon road marker.',
      'Visual: dropped shovel and brush trace the bend toward the survey gully.'
    ),
    rbDisc(
      'rb01-survey-wreck',
      'D4',
      'Survey wreck and taped headlight photo',
      'Hooked survey car yields repair fee; taped headlight photo shows a ruler overtaken by green rock line.',
      'Three flattened fence lengths rattle under tires as the Rig hook engages the tow receipt.',
      'SFX: magnetic tow hook latching onto survey chassis as fence slats clatter flat.'
    ),
    rbDisc(
      'rb01-garage-wall-note',
      'A4',
      'Garage credit notice and double headlights',
      'Rig welds Technical until both headlights shine; wall reads Credit extended to family. Family subject to review.',
      'Arc-weld flare lights both Technical headlamps beneath the galvanized garage awning.',
      'SFX: automatic weld sputter and two recurring gearbox knocks settling into idle.'
    ),
    rbDisc(
      'rb01-coin-maze-vending',
      'D5',
      'Bumped vending machine coin maze',
      'Wide and narrow tires tilt vending shelves at Wrong axle to drop the canyon pickle relish jar.',
      'Tilted vending shelves channel brass coin past return chute toward the glass relish jar.',
      'Visual: cabinet bumper nudge drops coin down shelving maze into the relish chute.'
    ),
    rbDisc(
      'rb01-marker-fork-tractor',
      'A3',
      'Toll tractor and hidden mail cart',
      'Toll tractor reacts to the first-scouted fork while the town mail cart emerges under West ford booth.',
      'Chain of toll tokens sways from tractor hitch while tiny mail cart rolls out for school directions.',
      'Visual: toll tractor pivots toward first-scouted crossing; mail cart asks directions.'
    ),
    rbDisc(
      'rb01-tram-rubbing',
      'D1',
      'Greasy carbon rubbing with bell stamp',
      'Number Nine drips water from its destination board; carbon rubbing bears Sunday’s frying-pan bell mark.',
      'Courier presses greasy carbon paper onto the tram punch showing a crisp little bell silhouette.',
      'Caption: Tram bell mark on carbon rubbing matches the stamp on Sunday’s best pan.'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb01-toll-tractor-shift',
      'A3',
      'C2',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Toll tractor swings its token chain toward whichever crossing is scouted first; Rig line catches its nose.',
      'Visual: toll tractor commits to scouted fork, leaving the opposite crossing open.'
    ),
    rbEnc(
      'rb01-bridge-outriders',
      'D2',
      'C2',
      'patrol_schedule',
      'quiet_stretch',
      'Bridge outriders idle on lunch in Gentle or cross West ford investigating pickle relish in Hard.',
      'Visual: bridge outriders shift patrol pattern across the canyon gorge.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'solo-rig-west-ford',
      'Solo Tow-Rig handoff via West ford',
      'Salvage wreck, weld Technical, then finish tram handoff with only the borrowed Rig after Technical wrecks.',
      {
        'rustborn.m1_route': 'west_ford',
        'rustborn.m1_solo_rig_finish': true,
        'rustborn.m1_technical_wrecked_home_repair': true,
        'rustborn.m1_bell_rubbing_preserved': true,
      },
      { optionalSideJobCompleted: false, customSteps: M1_SOLO_RIG_STEPS }
    ),
    rbBranch(
      'relish-to-diner-east-bridge',
      'Bad change relish to diner via East bridge',
      'Tilt coin maze shelves at Wrong axle, trade relish at diner for bridge gang tip, and run East bridge.',
      {
        'rustborn.m1_route': 'east_bridge',
        'rustborn.m1_relish_outcome': 'diner_tip',
        'rustborn.m1_bell_rubbing_preserved': true,
      },
      {
        optionalSideJobCompleted: true,
        orderIds: [
          'rb01-falling-tools',
          'rb01-survey-wreck',
          'rb01-garage-wall-note',
          'rb01-coin-maze-vending',
          'rb01-marker-fork-tractor',
          'rb01-tram-rubbing',
        ],
      }
    ),
    rbBranch(
      'keep-relish-for-sunday',
      'Keep canyon pickle relish for Sunday',
      'Recover pickle relish jar and keep it in the swivel chair for Sunday’s consolation fee.',
      {
        'rustborn.m1_route': 'west_ford',
        'rustborn.m1_relish_outcome': 'kept_pickles',
        'rustborn.m1_bell_rubbing_preserved': true,
      },
      { optionalSideJobCompleted: true }
    ),
  ]),
  lossConditionLabel: 'Either vehicle lost before repair or both vehicles lost before reaching D1 tram stop',
  checkpointLabel: 'technical-repaired',
  silentCues: Object.freeze([
    rbSilent(
      'rb01-gearbox-knocks',
      'comm:sfx:rustborn-gearbox-belt-sign',
      'Diff housing vibration ticks twice on the Technical chassis indicator until the right axle fits.',
      'SFX: two recurring gearbox knocks rattling beneath the Technical cab.'
    ),
    rbSilent(
      'rb01-tow-latch',
      'sfx:tow_hook',
      'Amber magnetic grapple line snaps taut from Tow-Rig boom to survey wreck bumper.',
      'SFX: heavy magnetic tow hook locking onto the dead survey vehicle.'
    ),
    rbSilent(
      'rb01-weld-headlights',
      'sfx:repair_weld',
      'Bright blue-white welding sparks flash across the hood until both Technical headlights switch on.',
      'SFX: automatic repair weld finishing both headlamps at the garage.'
    ),
    rbSilent(
      'rb01-fan-belt-chime',
      'chime:2note:rustborn',
      'Cab alternator lamp clicks off as two distant bell ripples expand from the Number Nine stop.',
      '[Chime — 2 notes, Rustborn] Fan belt silenced so two distant bell notes carry.'
    ),
    rbSilent(
      'rb01-coil-two-features',
      'voice:coil:rb01-two-features',
      'Radio speaker icon pulses beside Coil’s portrait at the garage and tram turnout.',
      'Aunt Coil: "Good, you’ve got two features. Thirty-one kilos. We’ll put it on the front seat."'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze([]),
    emittedFlags: Object.freeze({
      'rustborn.m1_bell_rubbing_preserved': true,
      'rustborn.m1_gearbox_knocks_active': true,
      'rustborn.m1_wrong_axle_unresolved': true,
    }),
  }),
  localProduction: Object.freeze({
    propsAndArt: Object.freeze([
      'campaign_paint_loading_bay',
      'campaign_sign_civic_stop',
      'campaign_lamp_service_lit',
      'comm-rustborn-roadside-and-garage-props',
      'comm-faction-audio-foley-pack',
    ]),
    audioCueIds: Object.freeze([
      'music:rustbasin-drift',
      'sfx:tow_hook',
      'sfx:repair_weld',
      'sfx:canyon',
      'chime:2note:rustborn',
      'comm:sfx:rustborn-gearbox-belt-sign',
      'voice:coil:rb01-two-features',
      'voice:packaged:rustborn:relic_picked_up',
    ]),
    commandHeightNotes:
      'Terracotta gorge split by dry wash and electric-yellow acid bend; underpass stays ground-level while broken expressway deck remains clearly impassable from command height.',
  }),
});

// ============================================================================
// Mission 02 (#393) — Roadside attractions · Nomad Badlands (85x85)
// ============================================================================

export const RUSTBORN_MISSION_02: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-02',
  issueNumber: 393,
  sourceSheet: 'docs/campaign/operations/rustborn/02.md',
  seed: 39302,
  mapOverrides: {
    theme: 'nomad_badlands',
    outerWorld: rbOuter(
      ['slopes', 'offstage_road', 'slopes', 'offstage_road'],
      [
        { id: 'rb02-west-entrance', name: 'Tourist Highway Entrance', edge: 'west', anchorCoord: 'A2', widthTiles: 4 },
        { id: 'rb02-east-gate', name: 'East Toll Exit', edge: 'east', anchorCoord: 'E4', widthTiles: 4 },
      ]
    ),
    spawnCoord: 'B4',
    rivalSpawnCoords: ['E5'],
    starterVitrixCoord: 'D3',
    sightLimitRadiusTiles: 7,
    cellSurfaces: {
      A1: 'dirt',
      B1: 'courtyard',
      C1: 'dirt',
      D1: 'dirt',
      E1: 'street',
      A2: 'street',
      B2: 'street',
      C2: 'street',
      D2: 'courtyard',
      E2: 'street',
      A3: 'courtyard',
      B3: 'courtyard',
      C3: 'cliff',
      D3: 'dirt',
      E3: 'street',
      A4: 'street',
      B4: 'courtyard',
      C4: 'courtyard',
      D4: 'street',
      E4: 'street',
      A5: 'dirt',
      B5: 'dirt',
      C5: 'street',
      D5: 'street',
      E5: 'courtyard',
    },
    cellElevations: {
      C3: 1.45,
      A1: 0.56,
      B1: 0.52,
      C1: 0.52,
    },
    roads: [
      rbRoad(
        'rb02-upper-tourist-loop',
        'Upper Scenic Turnout Loop',
        ['A2', 'B2', 'C2', 'D2', 'E2', 'E3', 'E4'],
        ['A2', 'E4']
      ),
      rbRoad('rb02-cold-bypass', 'Southbound Cold Bypass', ['A2', 'A3', 'A4', 'B4', 'C4', 'D4', 'E4'], ['B4', 'E4']),
      rbRoad('rb02-tow-pursuit', 'Tow Office Bolt Trail', ['B2', 'B3', 'B4', 'C5', 'D5', 'E5'], ['D5']),
      rbRoad('rb02-lookout-spur', 'Lookout Cutouts Spur', ['B2', 'B1', 'C1'], ['B1'], 'track', 3),
    ],
    crossings: [
      rbCrossing('rb02-souvenir-seam', 'Souvenir Stand Ore Strip', 'path', 'B4', 'C4', 4),
      rbCrossing('rb02-ore-approach', 'Chimney Spill Approach', 'ramp', 'C4', 'D3', 4),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'scout', 'Fairy-Light Jump-Start Technical', 'wheeled', 'B4', { hp: 120, visionRadiusTiles: 7 }),
    rbUnit(2, 'harvester', 'Guzzler Dozer (1,500 Credit Advance)', 'wheeled', 'C4', { hp: 260 }),
    rbUnit(3, 'droid', 'Scrapjack Gunner Sign Crew', 'infantry', 'B3', { hp: 105 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb02-open-board-chimney',
      'B2',
      'OPEN board and Kite chimney newsreel',
      'Turning OPEN board admits three paying vehicles; lead newsreel projects Kite’s swing across the volcanic cone.',
      'Hinged OPEN signboard swings toward A2 traffic as projector light hits the chimney wall.',
      'Visual: OPEN board turned to highway; Kite swing film lights the volcanic chimney.'
    ),
    rbDisc(
      'rb02-lookout-cutouts-first',
      'B1',
      'First cutout exposure (dry dirt)',
      'Two Gunners shuffle heights behind the stilt-walker and basin cutouts while the Technical triggers the flash.',
      'Spring-loaded camera box strobes bright white across the twin painted face cutouts.',
      'SFX: spring camera flash pops on first lookout postcard exposure.'
    ),
    rbDisc(
      'rb02-lookout-cloud-upside-down',
      'B1',
      'Second exposure under cable-car cloud',
      'Passing cable car casts a shadow exposing upside-down street numbers bolted beneath the far cliff.',
      'Cable-car shadow sweeps the valley wall, revealing inverted house numbers in the postcard print.',
      'Visual: second flash under cable-car shadow prints upside-down western street numbers.'
    ),
    rbDisc(
      'rb02-sundry-fake-sign',
      'D5',
      'Fake Sundry sign and bolt trail',
      'Third repo crew leaves a decoy sign reading Sundry; bolt trail leads to Tow office before Collector yard.',
      'Freshly dropped hex bolts glint along C5 toward the stolen enamel sign strapped to a repo dolly.',
      'Visual: decoy sign reads Sundry; bolt trail leads straight to Tow office.'
    ),
    rbDisc(
      'rb02-empty-pie-tin',
      'E4',
      'White ridge tablecloth and rolling pie tin',
      'Pleasure coach screen shows white crystal cresting the ridge; Sunday rolls an empty pie tin down the lane.',
      'Shining white horizon rises behind coach passengers as a lone metal pie tin rolls to rest by the tires.',
      'SFX: single empty pie tin rolling across hot pavement — Sunday’s signal to come home hungry.'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb02-three-paying-trucks',
      'E3',
      'A2',
      'patrol_schedule',
      'quiet_stretch',
      'Newsreel truck, perishable cold-bypass van, and crowded pleasure coach enter at 90-second intervals.',
      'Visual: three paying convoy vehicles cycle through turnout bays toward Gate E4.'
    ),
    rbEnc(
      'rb02-repo-sign-theft',
      'B2',
      'E5',
      'authored_public_event',
      'reroute_alternate_road',
      'Dustbin unbolter, crane + Low bend furniture trailer, and Sundry swapper arrive on three whistles.',
      'Visual: repo recovery crews target the town sign post and traffic queue.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'garage-ticket-residents-lane',
      'Garage souvenir ticket + postcard warning',
      'Use Visit 1 souvenir ticket roll so one truck takes the residents’ lane, recover true sign, and warn the mayor.',
      {
        'rustborn.m2_used_garage_ticket': true,
        'rustborn.m2_postcard_outcome': 'warned_mayor_snack_truck',
        'rustborn.m2_sign_recovered': true,
        'rustborn.m2_empty_pie_tin_received': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'bathhouse-cold-bypass-keep-print',
      'Cold bypass route + keep Sunday fence postcard',
      'Route perishable truck along the cold bypass without ticket, take both exposures, and keep Sunday’s fence note.',
      {
        'rustborn.m2_used_garage_ticket': false,
        'rustborn.m2_cold_bypass_cleared': true,
        'rustborn.m2_postcard_outcome': 'kept_sunday_fence_note',
        'rustborn.m2_sign_recovered': true,
        'rustborn.m2_empty_pie_tin_received': true,
      },
      { optionalSideJobCompleted: true }
    ),
  ]),
  lossConditionLabel:
    'Paying vehicle seized into Collector yard, sign unrecovered after coach grace window, or Yard lost',
  checkpointLabel: 'second-truck-cleared',
  silentCues: Object.freeze([
    rbSilent(
      'rb02-pie-tin-roll',
      'comm:sfx:rustborn-tin-pavement-bell',
      'Tin plate wobbles across hot tarmac in the closing shot and stops cleanly inside the front wheel track.',
      'SFX: empty pie tin rolling alone across hot highway asphalt.'
    ),
    rbSilent(
      'rb02-convoy-whistles',
      'sfx:convoy',
      'Toll cabin semaphore arms swing up as each paying truck enters A2 on ninety-second ticks.',
      'SFX: highway air horn and semaphore clack announcing the next paying vehicle.'
    ),
    rbSilent(
      'rb02-ridge-wind',
      'sfx:amb_wind',
      'Frost beads on lower pay phones while pale crystal plumes crest White ridge.',
      'Ambience: cold badlands wind sweeping around the volcanic chimney.'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze([
      'rustborn.turnout_tickets_held',
      'rustborn.mirror_house_hung',
      'rustborn.m1_bell_rubbing_preserved',
    ]),
    emittedFlags: Object.freeze({
      'rustborn.m2_sign_recovered': true,
      'rustborn.m2_empty_pie_tin_received': true,
      'rustborn.m2_salvage_rights_paid': true,
    }),
  }),
  localProduction: Object.freeze({
    propsAndArt: Object.freeze([
      'campaign_sign_district_pylon',
      'campaign_sign_civic_stop',
      'campaign_paint_lane_arrow',
      'comm-rustborn-roadside-and-garage-props',
      'comm-faction-audio-foley-pack',
    ]),
    audioCueIds: Object.freeze([
      'music:theme-frontier-dust-pulse',
      'sfx:convoy',
      'sfx:amb_wind',
      'comm:sfx:rustborn-tin-pavement-bell',
      'comm:voice:rustborn-cast',
    ]),
    commandHeightNotes:
      'Volcanic chimney cone anchors center C3 with bright upper tourist bend and shadowed blue cold bypass clearly distinct at command height.',
  }),
});

// ============================================================================
// Mission 03 (#394) — Everything goes · Acid Bridgehead (115x100, shared w/ ironbloom-03)
// ============================================================================

export const RUSTBORN_MISSION_03: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-03',
  issueNumber: 394,
  sourceSheet: 'docs/campaign/operations/rustborn/03.md',
  seed: 39403,
  mapOverrides: {
    theme: 'bridgehead',
    outerWorld: rbOuter(
      ['water', 'slopes', 'offstage_road', 'water'],
      [
        {
          id: 'rb03-foundry-north',
          name: 'Foundry Bridgehead Approach',
          edge: 'north',
          anchorCoord: 'D1',
          widthTiles: 4,
        },
        { id: 'rb03-private-exit', name: 'Buyer South Gate', edge: 'south', anchorCoord: 'C5', widthTiles: 4 },
      ]
    ),
    spawnCoord: 'B5',
    rivalSpawnCoords: ['D1', 'E1'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'D4',
    sightLimitRadiusTiles: 8,
    cellSurfaces: {
      A1: 'street',
      B1: 'street',
      C1: 'courtyard',
      D1: 'street',
      E1: 'shallow_water',
      A2: 'shallow_water',
      B2: 'street',
      C2: 'courtyard',
      D2: 'courtyard',
      E2: 'dirt',
      A3: 'street',
      B3: 'courtyard',
      C3: 'street',
      D3: 'courtyard',
      E3: 'dirt',
      A4: 'dirt',
      B4: 'courtyard',
      C4: 'street',
      D4: 'dirt',
      E4: 'street',
      A5: 'courtyard',
      B5: 'courtyard',
      C5: 'street',
      D5: 'street',
      E5: 'street',
    },
    cellElevations: {
      A2: 0.04,
      E1: 0.04,
    },
    roads: [
      rbRoad('rb03-gate-scales', 'Gate Scales Clearance Loop', ['B5', 'B4', 'C4', 'D4', 'D5', 'C5'], ['B5', 'C4']),
      rbRoad(
        'rb03-river-shears',
        'River Drop Ramp and Shears',
        ['A5', 'A4', 'A3', 'A2', 'B2', 'B3', 'C4'],
        ['A3', 'B3']
      ),
      rbRoad(
        'rb03-bridgehead-cart',
        'Weigh Office and Union Cart Road',
        ['B1', 'C1', 'D1', 'D2', 'C2', 'C3', 'C4'],
        ['C1', 'D2']
      ),
    ],
    crossings: [
      rbCrossing('rb03-river-drop-ramp', 'Low-Water Wreck Shelf Ramp', 'ford', 'A3', 'A2', 4),
      rbCrossing('rb03-cart-bridge', 'Ironbloom Cart Bridge', 'bridge', 'B2', 'B1', 4),
      rbCrossing('rb03-footbridge', 'Union Escort Footbridge', 'bridge', 'D2', 'D1', 3),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'scout', 'Empty Scale-Test Technical', 'wheeled', 'B5', { hp: 120, visionRadiusTiles: 8 }),
    rbUnit(2, 'scout', 'River Ramp Technical', 'wheeled', 'A5', { hp: 120 }),
    rbUnit(3, 'salvager', 'Buyer-Loaned Junk-Picker', 'wheeled', 'B4', { hp: 210 }),
    rbUnit(4, 'droid', 'Scrapjack Gunner Squad', 'infantry', 'B5', { hp: 105 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb03-rigged-weigh-pad',
      'C4',
      'Phantom-weight bridge duty dial',
      'Empty Technical reads a heavy surplus; cable beneath the scale vibrates a low F leading to the bridge piano.',
      'Scale needle spikes with an empty truck while clerk glances down at the under-pad mirror.',
      'SFX: low F cable hum under rigged weigh pad exposing phantom toll weight.'
    ),
    rbDisc(
      'rb03-suspended-piano',
      'C1',
      'Underside piano chord and honest ledger',
      'Hooking the river piano truck while holding the foot pedal rings the plank chord matching ironbloom-03.',
      'Keyboard pops to street level; welding spider chord forces the real ledger open and refunds drivers.',
      'SFX: suspended piano plank chord heard from underneath — matches Ironbloom’s union crossing.'
    ),
    rbDisc(
      'rb03-rotating-magnet',
      'C2',
      'Forty-second sorting magnet circuit',
      'Telegraphed cone of light sweeps loose hoppers every 40s; lending a free turn saves Ironbloom a wait at the mold.',
      'Overhead sweeping light cone traces the looping ground rail before the sorting magnet passes.',
      'Visual: moving light cone telegraphs the 40-second sorting magnet sweep.'
    ),
    rbDisc(
      'rb03-mold-bell-mud-pies',
      'D2',
      'Excluded half-mold and bell mud pies',
      'Union half-mold excluded from sale; child’s mud pies beneath it bear the same bell rim as Sunday’s reject pans.',
      'Wet mud pies stamped with tiny bell impressions sit underneath the cleared Ironbloom cart lane.',
      'Visual: rejected mold rim matches the bell mark on Sunday’s kitchen pans.'
    ),
    rbDisc(
      'rb03-paint-oven-color',
      'D3',
      'Paint oven door color register',
      'Intimate color list on the oven door names Sunday’s old kitchen paint She’ll Be Home Soon.',
      'Stenciled shade chart inside the open paint oven bay shows Sunday’s original coat.',
      'Visual: paint oven door lists Sunday’s old kitchen color as She’ll Be Home Soon.'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb03-creditor-wagons-scale',
      'C1',
      'B1',
      'authored_public_event',
      'surrender',
      'Two creditor wagons strain Weigh office pilings; clearing within 30s/90s saves Bast’s office.',
      'Visual: creditor wagons wedge beneath Weigh office pilings; clear or salvage bank machinery.'
    ),
    rbEnc(
      'rb03-union-cart-clearance',
      'D2',
      'D1',
      'patrol_schedule',
      'reroute_alternate_road',
      'Ironbloom union escort hauls the bell mold across the figure-eight; keep the cart route clear.',
      'Visual: Ironbloom cart crew rolls the bell mold clear without obstructing contract scrap lots.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'honest-scale-intact-office',
      'Prove scale fraud, lend magnet, spare weigh office',
      'Expose rigged pad with piano chord, secure refund, lend Ironbloom a magnet turn, keep office intact, weigh 12t excluding mold.',
      {
        'rustborn.m3_weigh_office_intact': true,
        'rustborn.m3_scale_fraud_proved': true,
        'rustborn.m3_lent_magnet_to_ironbloom': true,
        'rustborn.m3_mold_excluded': true,
        'shared.acid_bridgehead_piano_chord': 'underside',
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'office-lost-in-river-bank-tonnage',
      'Complete 12 tonnes after weigh office falls in river',
      'Office falls into acid river; reclaim 3t derelict bank machinery + river wrecks + fence bundles without touching the mold.',
      {
        'rustborn.m3_weigh_office_intact': false,
        'rustborn.m3_recovered_derelict_tonnage': true,
        'rustborn.m3_mold_excluded': true,
      },
      { optionalSideJobCompleted: false }
    ),
  ]),
  lossConditionLabel: 'Seven-minute concession expires short of twelve tonnes or last means to weigh scrap lost',
  checkpointLabel: 'six-tonnes-weighed',
  silentCues: Object.freeze([
    rbSilent(
      'rb03-piano-underside',
      'comm:sfx:suspended-piano-plank',
      'Under-bridge piano keys snap flush with street tarmac while a resonant chord marker links to Ironbloom.',
      'SFX: underside resonance of the suspended piano plank chord shared with Time and a half.'
    ),
    rbSilent(
      'rb03-smelter-torches',
      'sfx:smelter_arc_pour',
      'Afterburner Kiln-Torches flare orange along the Scrapyard Smelt-Kiln stacks.',
      'SFX: high-heat smelter arc roar as Afterburner Kiln-Torches come online.'
    ),
    rbSilent(
      'rb03-tow-river-wreck',
      'sfx:tow_hook',
      'Visible numbered lot tags clamp onto recovered river wrecks above the low-water acid line.',
      'SFX: Tow-Rig grapple latching onto tagged river-shelf tonnage.'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze(['rustborn.m2_salvage_rights_paid', 'rustborn.m2_empty_pie_tin_received']),
    emittedFlags: Object.freeze({
      'rustborn.m3_contract_12t_delivered': true,
      'rustborn.m3_mold_excluded': true,
      'rustborn.m3_sunday_bell_origin_known': true,
    }),
    sharedBattleLink: 'ironbloom-03',
  }),
  localProduction: Object.freeze({
    sharedBattleKey: 'acid_bridgehead',
    propsAndArt: Object.freeze([
      'campaign_plate_armed',
      'campaign_paint_broken_yellow',
      'comm-weighbridge-scale-and-display',
      'comm-rustborn-roadside-and-garage-props',
      'comm-shared-chime-and-radio-audio',
    ]),
    audioCueIds: Object.freeze([
      'music:scrapyard-siege',
      'sfx:tow_hook',
      'sfx:smelter_arc_pour',
      'comm:sfx:suspended-piano-plank',
      'comm:voice:rustborn-cast',
    ]),
    commandHeightNotes:
      'South half of Acid Bridgehead figure-eight: Weigh office at C1, rotating magnet rail at C2, low-water wreck shelf at A2 with lot numbers legible above acid.',
  }),
});

// ============================================================================
// Mission 04 (#395) — The free span · Harbor Exchange (145x105, shared w/ aurelia-04)
// ============================================================================

export const RUSTBORN_MISSION_04: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-04',
  issueNumber: 395,
  sourceSheet: 'docs/campaign/operations/rustborn/04.md',
  seed: 39504,
  mapOverrides: {
    theme: 'grand_causeway',
    outerWorld: rbOuter(
      ['water', 'offstage_road', 'receding_city', 'water'],
      [
        { id: 'rb04-free-exit', name: 'East Free-Span Highway', edge: 'east', anchorCoord: 'E1', widthTiles: 4 },
        {
          id: 'rb04-upper-pier',
          name: 'Aurelia Upper Inspection Pier',
          edge: 'north',
          anchorCoord: 'A1',
          widthTiles: 4,
        },
      ]
    ),
    spawnCoord: 'A4',
    rivalSpawnCoords: ['A1', 'E2'],
    starterVitrixCoord: 'A5',
    starterScrapCoord: 'B5',
    sightLimitRadiusTiles: 8,
    cellSurfaces: {
      A1: 'street',
      B1: 'street',
      C1: 'street',
      D1: 'street',
      E1: 'street',
      A2: 'street',
      B2: 'street',
      C2: 'shallow_water',
      D2: 'street',
      E2: 'street',
      A3: 'courtyard',
      B3: 'street',
      C3: 'street',
      D3: 'street',
      E3: 'street',
      A4: 'courtyard',
      B4: 'courtyard',
      C4: 'shallow_water',
      D4: 'street',
      E4: 'courtyard',
      A5: 'dirt',
      B5: 'dirt',
      C5: 'shallow_water',
      D5: 'street',
      E5: 'courtyard',
    },
    cellElevations: {
      C2: 0.04,
      C4: 0.04,
      C5: 0.05,
      B4: 0.42,
      A1: 0.48,
      B1: 0.48,
      E1: 0.44,
    },
    roads: [
      rbRoad(
        'rb04-free-span-deck',
        'Lower Free-Span Convoy Deck',
        ['A3', 'B3', 'C3', 'D3', 'E3', 'E2', 'E1'],
        ['A3', 'E1']
      ),
      rbRoad(
        'rb04-lower-detour',
        'Works to Tidal Ford Detour',
        ['A4', 'B4', 'B5', 'C5', 'D5', 'D4', 'D3'],
        ['A4', 'D4']
      ),
      rbRoad(
        'rb04-upper-printer-lane',
        'Upper Inspection Printer Loop',
        ['A2', 'B1', 'C1', 'D1', 'E1'],
        ['B1'],
        'track',
        3
      ),
    ],
    crossings: [
      rbCrossing('rb04-free-span-west', 'Free Span West Apron', 'span', 'B3', 'C3', 4),
      rbCrossing('rb04-free-span-east', 'Free Span East Apron', 'span', 'C3', 'D3', 4),
      rbCrossing('rb04-tidal-detour', 'South Tidal Ford Detour', 'ford', 'B5', 'C5', 4),
      rbCrossing('rb04-bridge-wheel-spur', 'Pedestrian Bridge-Wheel Spur', 'path', 'D4', 'D3', 3),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'scout', 'Queue-Pacing Technical', 'wheeled', 'A4', { hp: 120, visionRadiusTiles: 8 }),
    rbUnit(2, 'towrig', 'West Drum Wedge Tow-Rig', 'tracked', 'A3', { hp: 260 }),
    rbUnit(3, 'towrig', 'East Drum Wedge Tow-Rig', 'tracked', 'B4', { hp: 260 }),
    rbUnit(4, 'engineer', 'Wrench-Rat Drum Crew', 'infantry', 'A4', { hp: 90 }),
    rbUnit(5, 'droid', 'Toll Housing Escort Gunner', 'infantry', 'A4', { hp: 105 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb04-bluff-dish-ping',
      'B4',
      'Scrap-Dish Ping on empty toll booth',
      'Rig-Mast Dish Tower spots the unguarded booth as the clerk steps outside to wave a company car round.',
      'Radar sweep ring highlights empty drum booth on the far bank.',
      'Visual: Scrap-Dish Ping reveals empty lift-drum booth across the tidal channel.'
    ),
    rbDisc(
      'rb04-impact-printer-concrete',
      'A2',
      'Impact printer heard through concrete',
      'Lower inspection lane distinguishes the real deed trailer from piano and decoy vans by its woodpecker printer.',
      'Acoustic ripple ring tracks overhead impact printer rattling through two concrete decks.',
      'SFX: muffled overhead woodpecker impact printer — same press Aurelia boards upstairs.'
    ),
    rbDisc(
      'rb04-cold-room-saucer',
      'E4',
      'Cold room saucer and cheese-rolling wheel',
      'Turning the bridge wheel rolls cheeses out to distract the dog, freeing a canteen saucer for the marigold clerk.',
      'Rolling cheese wheel draws guard dog aside while Technical picks up the canteen saucer.',
      'Visual: cheese wheels distract canteen dog; saucer retrieved for the printer balcony.'
    ),
    rbDisc(
      'rb04-one-coin-deed-tail',
      'B1',
      'One-coin original road purchase price',
      'Unspooled waste tail proves the road company bought the route for one coin; Sunday puts a coin under your tongue.',
      'Endless receipt roll trails down the balcony bearing the printed price: ONE COIN.',
      'Caption: Last printed page proves original purchase price — one coin.'
    ),
    rbDisc(
      'rb04-sunday-door-unchained',
      'E1',
      'Sunday opens her low kitchen door',
      'On the far bank Sunday unchains the door, backs the stairs to your feet, and explains why she rolls fast.',
      'Row of warm kitchen windows lights up at E1 as Sunday steps down the ramp.',
      'Caption: Sunday — "That’s why I roll fast."'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb04-drums-and-company-cars',
      'B3',
      'B2',
      'authored_public_event',
      'reroute_alternate_road',
      'Company interception cars race for West drum and Brick climb; toll barriers or Rig drum wedges hold the span.',
      'Visual: company cars challenge both lifting drums during the ninety-second crossing.'
    ),
    rbEnc(
      'rb04-brawlers-pause-printer',
      'A2',
      'A1',
      'witnessed_evidence',
      'quiet_stretch',
      'Escort clash pauses the upper impact printer for repairs without draining remaining print seconds.',
      'Visual: overhead printer pauses mid-roll while escort brawls; usable time stays preserved.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'save-one-coin-for-registry',
      'Deliver saucer and carry one coin to Mission 7',
      'Shadow woodpecker printer, deliver marigold saucer, recover one-coin tail, and keep Sunday’s coin for the estuary.',
      {
        'rustborn.m4_one_coin_discovered_early': true,
        'rustborn.m4_one_coin_carried': true,
        'rustborn.m4_spent_coin_at_fish_booth': false,
        'shared.harbor_exchange_printer_heard': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'spend-coin-emergency-brake-paused-print',
      'Paused print, emergency brake, spend coin for damaged bathhouse',
      'Handle mid-page print pause and deck emergency brake, spend coin at fish booth for one extra lowering, and land damaged bathhouse last at high tide.',
      {
        'rustborn.m4_one_coin_discovered_early': true,
        'rustborn.m4_one_coin_carried': false,
        'rustborn.m4_spent_coin_at_fish_booth': true,
        'rustborn.m4_paused_print_handled': true,
        'rustborn.m4_emergency_brake_wedged': true,
        'rustborn.m4_damaged_bathhouse_last': true,
        'shared.harbor_exchange_printer_heard': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'no-dog-learn-coin-later',
      'Cross without dog errand; discover one-coin price in Mission 7',
      'Wedge lifting drums manually with both Tow-Rigs to clear school and kitchen before high tide; defer one-coin discovery to causeways.',
      {
        'rustborn.m4_one_coin_discovered_early': false,
        'rustborn.m4_one_coin_carried': false,
        'rustborn.m4_emergency_brake_wedged': true,
      },
      { optionalSideJobCompleted: false }
    ),
  ]),
  lossConditionLabel:
    'Moving house enters the tidal channel, last house stranded at high water, or no way to hold drums',
  checkpointLabel: 'drums-held',
  silentCues: Object.freeze([
    rbSilent(
      'rb04-printer-through-concrete',
      'comm:sfx:rustborn-printer-concrete',
      'Rhythmic woodpecker pulse waves radiate down from the upper concrete deck onto the real deed trailer.',
      'SFX: Aurelia’s overhead impact printer muffled through two floors of concrete.'
    ),
    rbSilent(
      'rb04-span-drums',
      'sfx:bridge_holo',
      'West and East drum gauges lock level across the freight-scale deck as each house silhouette crosses.',
      'SFX: lifting-drum gears locking the free span level against rising tide.'
    ),
    rbSilent(
      'rb04-coil-original-kite',
      'voice:coil:rb04-original-kite',
      'Narrowband CB wave blinks beside Coil’s portrait along the causeway.',
      'Aunt Coil: "They can have the office. We have the original original. It used to be a very good kite."'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze(['rustborn.m3_sunday_bell_origin_known', 'rustborn.m3_contract_12t_delivered']),
    emittedFlags: Object.freeze({
      'rustborn.m4_town_crossed_free_span': true,
      'rustborn.m4_sunday_spoke_again': true,
    }),
    sharedBattleLink: 'aurelia-04',
  }),
  localProduction: Object.freeze({
    sharedBattleKey: 'harbor_exchange',
    propsAndArt: Object.freeze([
      'campaign_plate_armed',
      'campaign_door_shutter_latch',
      'comm-weighbridge-scale-and-display',
      'comm-sunday-mobile-convoy-structures',
      'comm-paper-receipt-and-stamp-kit',
      'comm-shared-chime-and-radio-audio',
    ]),
    audioCueIds: Object.freeze([
      'music:causeway-neon',
      'sfx:amb_highway',
      'sfx:bridge_holo',
      'comm:sfx:rustborn-printer-concrete',
      'voice:coil:rb04-original-kite',
    ]),
    commandHeightNotes:
      'Lateral separation keeps upper inspection hairpin and lower free-span deck legible simultaneously; rusted arrow clearly mispoints north of the real C5 tidal ford.',
  }),
});

// ============================================================================
// Mission 05 (#396) — The thing under the floor · Caravan Wastes (180x100)
// ============================================================================

const M5_SINGLE_LAND_TRAIN_UNITS: readonly CampaignRehearsalDetachmentUnit[] = Object.freeze([
  rbUnit(1, 'mcv', 'Original Convoy Rig-Citadel (Only Survivor)', 'tracked', 'A3', { hp: 650, visionRadiusTiles: 8 }),
  rbUnit(2, 'scout', 'Porch-Crate Runner Technical', 'wheeled', 'A3', { hp: 120 }),
]);

export const RUSTBORN_MISSION_05: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-05',
  issueNumber: 396,
  sourceSheet: 'docs/campaign/operations/rustborn/05.md',
  seed: 39605,
  mapOverrides: {
    theme: 'caravan_wastes',
    outerWorld: rbOuter(
      ['slopes', 'offstage_road', 'slopes', 'offstage_road'],
      [
        {
          id: 'rb05-toll-riders-exit',
          name: 'Toll Riders Impound Road',
          edge: 'north',
          anchorCoord: 'A1',
          widthTiles: 4,
        },
        { id: 'rb05-far-oasis', name: 'East Oasis Highway', edge: 'east', anchorCoord: 'E2', widthTiles: 4 },
      ]
    ),
    spawnCoord: 'A3',
    rivalSpawnCoords: ['B5', 'A1'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'A5',
    sightLimitRadiusTiles: 8,
    cellSurfaces: {
      A1: 'street',
      B1: 'street',
      C1: 'courtyard',
      D1: 'dirt',
      E1: 'dirt',
      A2: 'street',
      B2: 'dirt',
      C2: 'street',
      D2: 'dirt',
      E2: 'courtyard',
      A3: 'courtyard',
      B3: 'street',
      C3: 'street',
      D3: 'street',
      E3: 'courtyard',
      A4: 'dirt',
      B4: 'marsh',
      C4: 'shallow_water',
      D4: 'dirt',
      E4: 'dirt',
      A5: 'dirt',
      B5: 'courtyard',
      C5: 'street',
      D5: 'dirt',
      E5: 'courtyard',
    },
    cellElevations: {
      B4: 0.14,
      C4: 0.05,
      B1: 0.44,
      C1: 0.44,
      E1: 0.48,
    },
    roads: [
      rbRoad('rb05-paper-grove', 'Paper Grove Shade Shortcut', ['A3', 'A2', 'B2', 'C2'], ['A3', 'C2']),
      rbRoad(
        'rb05-main-canyon',
        'Main Canyon Highway to Oasis',
        ['A3', 'B3', 'C3', 'C2', 'D2', 'E2', 'E3'],
        ['A3', 'C2', 'E2']
      ),
      rbRoad(
        'rb05-bus-row-detour',
        'Southern Bus-Row Dune Detour',
        ['C2', 'C3', 'D3', 'D4', 'E4', 'E3', 'E2'],
        ['D3', 'E2']
      ),
      rbRoad('rb05-cliff-market', 'Wind Notch to Cliff Market', ['B1', 'C1', 'D1', 'E1', 'E2'], ['C1'], 'track', 3),
    ],
    crossings: [
      rbCrossing('rb05-wind-notch-claims', 'Wind Notch Claims Cut', 'path', 'A2', 'B1', 3),
      rbCrossing('rb05-cliff-underpass', 'Seven-Bus Market Underpass', 'path', 'C1', 'C2', 3),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'mcv', 'Original Convoy Rig-Citadel (Sunday Safe Bolted)', 'tracked', 'A3', {
      hp: 650,
      visionRadiusTiles: 8,
    }),
    rbUnit(2, 'towrig', 'Escort Heavy Salvage Tow-Rig', 'tracked', 'A3', { hp: 260 }),
    rbUnit(3, 'scout', 'Underpass Scout Technical', 'wheeled', 'A3', { hp: 120 }),
    rbUnit(4, 'tank', 'Brawler Diesel-Tank', 'tracked', 'A3', { hp: 340 }),
    rbUnit(5, 'engineer', 'Clamp-Cutting Wrench-Rat', 'infantry', 'A3', { hp: 90 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb05-floor-pencil-chart',
      'A3',
      'Weighted floor pencil survey',
      'Under Sunday’s cracked linoleum, an eighty-three-year pencil map reveals one clean coastal square.',
      'Rolled-back linoleum exposes brass pencil collar vibrating over the coastal chart.',
      'Visual: weighted pencil under kitchen floor marks every drifting strip except one clean square.'
    ),
    rbDisc(
      'rb05-wind-notch-claims',
      'B1',
      'Wind notch claims tent or stationary pass',
      'Stationary property portrait from Visit 2 waives claims-tent clearance straight onto the shorter Paper grove.',
      'Tax portrait stamped on door clears the claims tent gate toward the dry paper grove.',
      'Visual: claims tent waived via Legal tender portrait — Paper grove shortcut open.'
    ),
    rbDisc(
      'rb05-saddle-first-unpack',
      'C2',
      'First Yard unpack and foldable shops',
      'Original Land-Train unpacks at Saddle to turn the map spindle; Barracks and Garage learn to fold alongside.',
      'Convoy legs fold into trailer rigs as warm plates flatten the chart across Saddle.',
      'Visual: Barracks and Garage fold onto axles while original Yard unpacks at Saddle.'
    ),
    rbDisc(
      'rb05-seven-bus-driver-hat',
      'C1',
      'One driver’s hat across seven buses',
      'Delivering lunch unlocks either the southern dunes road or seven scatter tire tracks; seventh sign reads HOME both ways.',
      'Single duty hat bobs through seven bus windows as taillights fan across Mirror yard E5.',
      'Visual: seven buses fan out; seventh destination plate reads HOME backward in mirror.'
    ),
    rbDisc(
      'rb05-kite-front-garden',
      'E2',
      'First glimpse of the missing Kite garden',
      'Twenty-second Skunkworks exposure traces Kite’s original ditch: the first lift took Sunday’s front garden.',
      'Pencil line stops along the old fence line; Kite docket notes six feet of topsoil and three unripe tomatoes.',
      'Caption: Sunday — "That fence is where I stood. You could smell the grass for about a minute."'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb05-bidder-van-clamp',
      'A2',
      'B5',
      'patrol_schedule',
      'reroute_alternate_road',
      'Bidder van roof adds zeroes approaching Water still and clamps late trailers until Wrench-Rat cuts loose.',
      'Visual: bidder van roof counter climbs toward A3; pack early or cut pavement clamp.'
    ),
    rbEnc(
      'rb05-south-gate-pursuit',
      'C5',
      'B5',
      'authored_public_event',
      'quiet_stretch',
      'Three pairs of pursuing Technicals launch every 90s; scatter tracks from the seven buses misdirect them.',
      'Visual: pursuing bidders peel off onto decoy bus tire tracks in the canyon.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'scrap-fortress-portrait-scatter-detour',
      'Scrap Fortress + Visit 2 portrait + scatter-tracks detour',
      'Choose Scrap Fortress, skip claims tent with stationary portrait, pack Yard twice, use bus scatter tracks, and expose Kite garden.',
      {
        'rustborn.m5_doctrine': 'rustborn_scrap_fortress',
        'rustborn.m5_skipped_claims_tent': true,
        'rustborn.m5_bus_detour': 'scatter_tracks',
        'rustborn.m5_yard_packed_twice': true,
        'rustborn.m5_missing_garden_revealed': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'diesel-convoy-south-dunes-detour',
      'Diesel War Convoy + southern dunes bus detour',
      'Choose Diesel War Convoy, let the seven buses open the clear southern dunes road, pack twice, and open Oasis Skunkworks.',
      {
        'rustborn.m5_doctrine': 'rustborn_diesel_convoy',
        'rustborn.m5_bus_detour': 'southern_dunes_road',
        'rustborn.m5_yard_packed_twice': true,
        'rustborn.m5_missing_garden_revealed': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'left-all-movable-shops-behind',
      'Leave all movable shops behind; rebuild from E3 porch crate',
      'Abandon Barracks and Garages at A3, drive only the original Land-Train twice to E2, and rebuild Oasis lab using E3 sealed porch crate.',
      {
        'rustborn.m5_left_all_shops_behind': true,
        'rustborn.m5_used_porch_emergency_crate': true,
        'rustborn.m5_yard_packed_twice': true,
        'rustborn.m5_oasis_skunkworks_online': true,
        'rustborn.m5_missing_garden_revealed': true,
      },
      { optionalSideJobCompleted: false, forcePreset: 'custom', customUnits: M5_SINGLE_LAND_TRAIN_UNITS }
    ),
  ]),
  lossConditionLabel:
    'Original Nomad Land-Train destroyed, Sunday impounded via Toll riders exit, or no viable Oasis build',
  checkpointLabel: 'second-pack-saddle',
  silentCues: Object.freeze([
    rbSilent(
      'rb05-pencil-chart-chime',
      'comm:sfx:rustborn-printer-concrete',
      'Floor chart needle taps rhythmically as the three-minute head-start bar opens after doctrine choice.',
      'SFX: weighted floor pencil scratching and chime opening the three-minute head start.'
    ),
    rbSilent(
      'rb05-convoy-folding',
      'sfx:convoy',
      'Barracks and Garage struts fold onto twin road axles while seven buses roll east across Cliff market.',
      'SFX: heavy convoy jacks folding trailers for the canyon highway run.'
    ),
    rbSilent(
      'rb05-hot-wash-steam',
      'sfx:air_rush',
      'Steam vents hiss across B4 Hot wash, warning unattended vehicles to keep a Tow-Rig nearby.',
      'SFX: hot-wash steam rush whistling off the kitchen roof.'
    ),
    rbSilent(
      'rb05-missed-visit-bark',
      'voice:coil:optional-missed-visit-bark',
      'Interruptible radio tag appears if Visit 2 property portrait was skipped before entering Caravan Wastes.',
      'Aunt Coil: "If we skipped the photo strip on the frontage road, we’re paying full toll at the claims tent."'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze([
      'rustborn.stationary_tax_rate',
      'rustborn.spin_salon_blur',
      'rustborn.m4_sunday_spoke_again',
    ]),
    emittedFlags: Object.freeze({
      'rustborn.m5_yard_packed_twice': true,
      'rustborn.m5_oasis_skunkworks_online': true,
      'rustborn.m5_missing_garden_revealed': true,
    }),
  }),
  localProduction: Object.freeze({
    propsAndArt: Object.freeze([
      'campaign_paint_loading_bay',
      'campaign_paint_lane_arrow',
      'comm-sunday-mobile-convoy-structures',
      'comm-shared-hat-and-hook-props',
    ]),
    audioCueIds: Object.freeze([
      'music:theme-frontier-canyon-convoy',
      'sfx:air_rush',
      'sfx:convoy',
      'comm:sfx:rustborn-printer-concrete',
      'voice:coil:optional-missed-visit-bark',
    ]),
    commandHeightNotes:
      'Three distinct desert camp basins (A3 District, C2 Saddle, E2 Oasis) separated by red-stone notch, shaded Paper grove, and creeping seven-bus row.',
  }),
});

export const RUSTBORN_MISSIONS_01_TO_05: readonly AuthoredCampaignMission[] = Object.freeze([
  RUSTBORN_MISSION_01,
  RUSTBORN_MISSION_02,
  RUSTBORN_MISSION_03,
  RUSTBORN_MISSION_04,
  RUSTBORN_MISSION_05,
]);
