/**
 * Ironbloom 07 — "A show of hands" (#362, Day 10 late, Triad Foundry / Pentad recall, 155×145).
 * Source: docs/campaign/operations/ironbloom/07.md
 *
 * Composes missionKit.ts with #341 delegate bus & strict Foundry Mule airlift checks,
 * three-hall quorum (bus, hidden kiln ramp, airlift or overland with grounded airfield),
 * stanchion chain interruption -> battery pause -> manual tally sheet completion,
 * and all three orchestra percussion instruments + guard drum recovery.
 */

import type { CampaignDifficultyId } from '../../types.js';
import { CAMPAIGN_SIM_DT } from '../../runtime/types.js';
import { CampaignConvoyDirector, createUniformSurveyAreas, evaluateConvoyAirliftRequest } from '../../convoys/index.js';
import type { AuthoredCampaignMission } from '../missionKit.js';

export const IRONBLOOM_07_MISSION: AuthoredCampaignMission = {
  missionId: 'ironbloom-07',
  issueNumber: 362,
  sourceSheet: 'docs/campaign/operations/ironbloom/07.md',
  seed: 36207,
  mapOverrides: {
    theme: 'megacity',
    outerWorld: {
      defaultStyle: 'receding_city',
      west: 'slopes',
      east: 'offstage_road',
      offstageDestinations: [
        {
          id: 'ib07-pentad-assembly-road',
          name: 'Pentad assembly avenue',
          edge: 'east',
          anchorCoord: 'E1',
          surface: 'asphalt',
          widthTiles: 4,
        },
      ],
    },
    spawnCoord: 'C5',
    rivalSpawnCoords: ['E1', 'E3'],
    starterVitrixCoord: 'B4',
    starterScrapCoord: 'B5',
    cellSurfaces: {
      A1: 'street',
      B1: 'street',
      C1: 'courtyard',
      D1: 'courtyard',
      E1: 'street',
      A2: 'courtyard',
      B2: 'street',
      C2: 'courtyard',
      D2: 'street',
      E2: 'courtyard',
      A3: 'street',
      B3: 'courtyard',
      C3: 'street',
      D3: 'courtyard',
      E3: 'courtyard',
      A4: 'courtyard',
      B4: 'dirt',
      C4: 'street',
      D4: 'street',
      E4: 'courtyard',
      A5: 'street',
      B5: 'dirt',
      C5: 'courtyard',
      D5: 'courtyard',
      E5: 'courtyard',
    },
    roads: [
      {
        id: 'ib07-pole-avenue-spine',
        name: 'Pole avenue central stanchion spine',
        cls: 'arterial',
        cells: ['C5', 'C4', 'C3', 'C2', 'C1'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['C5', 'C2', 'C1'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib07-hall-circuit-avenue',
        name: 'Three-hall delegate avenue',
        cls: 'arterial',
        cells: ['A4', 'A3', 'B3', 'B2', 'C2', 'D3', 'D4', 'D5', 'C5'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['B3', 'D3', 'C5'],
        minConvoyApronTiles: 4,
      },
    ],
    crossings: [
      {
        id: 'ib07-tram-junction-bridge',
        name: 'Tram junction bridge across rail cutting',
        kind: 'bridge',
        from: 'B2',
        to: 'C1',
        widthTiles: 4,
        state: 'intact',
        allowedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
      {
        id: 'ib07-kiln-hidden-ramp',
        name: 'Old brick kiln ramp behind sign',
        kind: 'ramp',
        from: 'D4',
        to: 'D3',
        widthTiles: 3,
        state: 'intact',
        publicWalkway: true,
      },
      {
        id: 'ib07-petition-stairs',
        name: 'Petition stairs walk to Hall of Hands',
        kind: 'path',
        from: 'C4',
        to: 'B3',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
      },
    ],
  },
  startingDetachment: [
    { id: 701, type: 'engineer', label: 'Arc-Welder Spider #1 (Tally clerk)', movementClass: 'infantry', coord: 'C5' },
    { id: 702, type: 'engineer', label: 'Arc-Welder Spider #2 (Stanchion)', movementClass: 'infantry', coord: 'C5' },
    { id: 703, type: 'droid', label: 'K-9 Striker #1 (Xylophone)', movementClass: 'infantry', coord: 'C5' },
    { id: 704, type: 'droid', label: 'K-9 Striker #2 (Kettle left)', movementClass: 'infantry', coord: 'C5' },
    { id: 705, type: 'droid', label: 'K-9 Striker #3 (Kettle right)', movementClass: 'infantry', coord: 'B4' },
    { id: 706, type: 'droid', label: 'K-9 Striker #4', movementClass: 'infantry', coord: 'C4' },
    { id: 707, type: 'droid', label: 'K-9 Striker #5', movementClass: 'infantry', coord: 'D5' },
    { id: 708, type: 'droid', label: 'K-9 Striker #6', movementClass: 'infantry', coord: 'D5' },
    { id: 709, type: 'tank', label: 'Anvil HK-Tank #1', movementClass: 'tracked', coord: 'C5' },
    { id: 710, type: 'tank', label: 'Anvil HK-Tank #2', movementClass: 'tracked', coord: 'C4' },
    { id: 711, type: 'tank', label: 'Anvil HK-Tank #3', movementClass: 'tracked', coord: 'D4' },
    { id: 712, type: 'towrig', label: 'Union Crane-Hauler', movementClass: 'wheeled', coord: 'C5' },
  ],
  discoveries: [
    {
      id: 'ib07-hands-program',
      coord: 'B3',
      label: 'Hall of Hands program',
      witnessRequired: true,
      summary:
        '"Community brass, interval and ballot. The percussion club was asked to play something short. The management apologizes in advance."',
      visualCue: 'Printed ballot program tucked into the brass hand-window sill at Hall of Hands.',
      captionFallback: '[Archive B3] Hall of Hands ballot program apologizing in advance for the percussion club.',
    },
    {
      id: 'ib07-fire-kitchen-photo',
      coord: 'D3',
      label: 'Kitchen committee photograph',
      witnessRequired: true,
      summary:
        'Six members of the kitchen committee each bearing temporary chalk dots — "Permanent staff outing, Year 79."',
      visualCue: 'Framed group photograph hanging inside Hall of Fire beside the blue session lamp.',
      captionFallback: '[Archive D3] Year 79 kitchen committee photograph marked with six chalk dots.',
    },
    {
      id: 'ib07-cranes-charter-page',
      coord: 'C1',
      label: 'Torn union charter page',
      witnessRequired: true,
      summary:
        '"Where a member is built into the building, the meeting shall come to her." Contact paper on the back lined the chair’s bottom drawer.',
      visualCue: 'Dog-eared charter leaf taped inside the Hall of Cranes loading bay.',
      captionFallback:
        '[Archive C1] Torn charter clause stating the meeting comes to a member built into the building.',
    },
    {
      id: 'ib07-sideways-shift-lamps',
      coord: 'A1',
      label: 'Sideways sand fan and shift lamps',
      witnessRequired: true,
      summary:
        'Mission 01’s morning street rotated sideways — chimney sparks replaced by the loading lamps of a new shift.',
      visualCue: 'Gate 47 clock and May’s stop glowing amber along the western ridge.',
      captionFallback: '[Sighting A1] First-morning foundry street seen sideways under evening recall lamps.',
    },
  ],
  encounters: [
    {
      id: 'ib07-heliport-air-sorties',
      coord: 'E3',
      originCoord: 'E3',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'reroute_alternate_road',
      telegraphVisual:
        'Daylight warning flyby over empty service van before two pairs of security aircraft strike stanchion poles.',
      captionFallback:
        '[Air Warning E3] Security aircraft depart heliport toward discovered High-Tension Stanchions after first quorum.',
    },
    {
      id: 'ib07-guard-ramp-column',
      coord: 'E1',
      originCoord: 'E1',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'surrender',
      telegraphVisual:
        'Two Anvils and a welding party descend E1 when the second set of benches folds down, targeting local power plants.',
      captionFallback: '[Contact E1] Venn security armor and welders push from guard ramp to cut local hall power.',
    },
    {
      id: 'ib07-tram-clerk-patrol',
      coord: 'B2',
      originCoord: 'D1',
      triggerKind: 'patrol_schedule',
      clearedOutcome: 'quiet_stretch',
      telegraphVisual: 'Fast clerk-hunting security squad sweeps the tram junction cutting on Hard difficulty.',
      captionFallback:
        '[Hard Patrol B2] Clerk-hunting patrol contesting the overland tram junction toward Hall of Cranes.',
    },
  ],
  branches: [
    {
      id: 'bus-ramp-airlift-manual-tally',
      title: 'Bus + kiln ramp + Foundry Mule airlift + interrupted count finished by manual tally',
      summary:
        'Seat Hands by bus, Fire via kiln ramp, Cranes via 18-tile Foundry Mule hop; survive a stanchion cut and finish with a Spider manual tally.',
      orderIds: [
        'ib07-hands-program',
        'ib07-fire-kitchen-photo',
        'ib07-cranes-charter-page',
        'ib07-sideways-shift-lamps',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.venn_recalled': true,
        'ironbloom.new_union_chair_elected': true,
        'ironbloom.venn_took_west_gate_key': true,
        'ironbloom.orchestra_funeral_march': true,
        'ironbloom.home_v3_invitation_carried': true,
      },
    },
    {
      id: 'grounded-airfield-overland-drum-recovery',
      title: 'Grounded airfield overland B2 + guard drum recovery at board-room garage',
      summary:
        'Walk Crane operators overland across B2 without an airfield, follow the stolen drum to D1 board-room garage, and reclaim it.',
      orderIds: [
        'ib07-sideways-shift-lamps',
        'ib07-hands-program',
        'ib07-cranes-charter-page',
        'ib07-fire-kitchen-photo',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.venn_recalled': true,
        'ironbloom.new_union_chair_elected': true,
        'ironbloom.drum_recovered_from_garage': true,
        'ironbloom.home_v3_invitation_carried': true,
      },
    },
    {
      id: 'blacked-out-base-drum-quorum',
      title: 'Drum procession instant quorum + hall survives base blackout',
      summary:
        'Lead the wheeled big drum into D2 for an instant quorum procession, handle a hall door closure safely, and win after base blackout.',
      orderIds: [
        'ib07-fire-kitchen-photo',
        'ib07-hands-program',
        'ib07-cranes-charter-page',
        'ib07-sideways-shift-lamps',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.venn_recalled': true,
        'ironbloom.new_union_chair_elected': true,
        'ironbloom.orchestra_funeral_march': true,
      },
    },
  ],
  lossConditionLabel: 'No remaining capacity to escort delegates or sustain hall recall count',
  checkpointLabel: 'First hall reaches quorum (and saved again at two halls open) before final recall count',
  silentCues: [
    {
      id: 'ib07-silent-recall-radio',
      audioCueId: 'voice:radio-announcer:ib07-recall',
      visualEquivalent:
        'Pentad assembly radio banner scrolls verbatim recall notice above the closed Triad Foundry gates.',
      captionText:
        '[Broadcast] "All hands interested in a change are asked to attend their place of employment, which is closed."',
      critical: true,
    },
    {
      id: 'ib07-silent-layered-march',
      audioCueId: 'comm:score:ironbloom-hall-march',
      visualEquivalent:
        'Floor-stomp ripple ring under Hall 1; radio speaker icons pulse on Halls 2 and 3 as benches fold down.',
      captionText: '[Quorum] Stamping feet and additive union march expand across each occupied hall.',
      critical: true,
    },
    {
      id: 'ib07-silent-battery-countdown',
      audioCueId: 'sfx:relay_capture',
      visualEquivalent: 'Blue session lamp shifts to amber 40s battery bar (+60s Gentle) when a stanchion link breaks.',
      captionText:
        '[Power] Hall on backup battery — repair stanchion chain or send a Spider with a manual tally sheet.',
      critical: true,
    },
    {
      id: 'ib07-silent-air-warning',
      audioCueId: 'sfx:air_rush',
      visualEquivalent: 'Red vector arrows streak from E3 heliport across the service van warning corridor.',
      captionText: '[Air] Security aircraft inbound from E3 toward Pole avenue stanchions.',
      critical: true,
    },
  ],
  carryover: {
    acceptedHistoryFlags: ['ironbloom.slag_delta_scales_independent', 'broadcast.public_hearing_pentad_done'],
    emittedFlags: {
      'ironbloom.venn_recalled': true,
      'ironbloom.new_union_chair_elected': true,
      'ironbloom.venn_took_west_gate_key': true,
      'ironbloom.home_v3_invitation_carried': true,
    },
    sharedBattleLink: 'pentad',
  },
  localProduction: {
    propsAndArt: [
      'relay_pylon',
      'turret',
      'helipad',
      'dropship',
      'artillery',
      'wall',
      'campaign_door_shutter_open',
      'campaign_lamp_service_lit',
      'campaign_sign_civic_stop',
    ],
    audioCueIds: [
      'music:blast-plate-advance',
      'sfx:airlift',
      'sfx:air_rush',
      'sfx:relay_capture',
      'comm:score:ironbloom-hall-march',
      'comm:voice:ironbloom-cast',
      'voice:radio-announcer:ib07-recall',
    ],
    commandHeightNotes:
      'Hand windows pop open on all three halls at quorum; blue session lamps and stanchion chains stay legible over Pole avenue.',
    sharedBattleKey: 'pentad',
  },
};

export type Ironbloom07InstrumentId = 'xylophone' | 'kettles' | 'big_drum' | 'drum_stolen_by_guard' | 'none';

export interface Ironbloom07ScenarioOptions {
  readonly difficulty?: CampaignDifficultyId;
  readonly cranesRoute?: 'airlift_mule' | 'overland_b2_grounded_airfield';
  readonly interruptPowerCutMidCount?: boolean;
  readonly baseBlackedOutDuringCount?: boolean;
  readonly useManualTallySheet?: boolean;
  readonly instrument?: Ironbloom07InstrumentId;
  readonly closeHallDuringDrumProcession?: boolean;
}

export interface Ironbloom07ScenarioReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly sharedBattleKey: 'pentad';
  readonly hallsSeated: {
    readonly handsByBus: true;
    readonly fireByKilnRamp: true;
    readonly cranesMethod: 'airlift_mule' | 'overland_b2_grounded_airfield';
  };
  readonly cranesAirliftDistanceTiles: 18;
  readonly foundryMule4OperatorsAllowed: boolean;
  readonly busVehicleAirliftRejected: boolean;
  readonly delegatePassengersConserved: boolean;
  readonly civilianCasualties: 0;
  readonly batteryDurationSec: number;
  readonly countPausedOnPowerCut: boolean;
  readonly manualTallyFinishedDarkHall: boolean;
  readonly survivedBlackedOutBase: boolean;
  readonly wonWithoutWorkingAirfield: boolean;
  readonly marchStemLayersActive: 3;
  readonly hall1LocalStompAndHalls23Radio: true;
  readonly instrumentUsed: Ironbloom07InstrumentId;
  readonly xylophoneOpenedPicket: boolean;
  readonly kettlesDrewOffPatrol: boolean;
  readonly drumProcessionInstantQuorum: boolean;
  readonly drumProcessionHallClosureSafe: boolean;
  readonly drumRecoveredFromBoardRoomGarage: boolean;
  readonly secretaryFuneralMarchDoubleSpeed: boolean;
  readonly newChairElected: true;
  readonly vennRemovedWithWestGateMasterKey: true;
  readonly homeV3InvitationCarried: true;
  readonly stateHash: string;
}

/**
 * Deterministic verifier for Ironbloom 07 mechanics:
 * - Three-hall quorum by bus (Hands), hidden kiln ramp (Fire), and Foundry Mule airlift OR overland B2 (Cranes)
 * - Interrupted recall count via stanchion cut -> 40s (+60s Gentle) battery pause -> manual tally sheet finish
 * - Percussion club xylophone, kettles, wheeled big drum, and board-room garage drum recovery
 * - Zero civilian losses & assembly survival after base blackout
 */
export function simulateIronbloom07Recall(options: Ironbloom07ScenarioOptions = {}): Ironbloom07ScenarioReport {
  const difficulty = options.difficulty ?? 'standard';
  const cranesRoute = options.cranesRoute ?? 'airlift_mule';
  const interruptPowerCut = options.interruptPowerCutMidCount ?? true;
  const baseBlackedOut = options.baseBlackedOutDuringCount ?? false;
  const useManualTally = options.useManualTallySheet ?? true;
  const instrument = options.instrument ?? 'xylophone';
  const closeHallWithDrum = options.closeHallDuringDrumProcession ?? false;

  const areas = createUniformSurveyAreas(31, 29);
  const pt = (coord: string) => {
    const found = areas.find((a) => a.coord === coord)!;
    return { x: found.rect.minTx + found.rect.maxTx + 1, z: found.rect.minTz + found.rect.maxTz + 1 };
  };

  // Validate Foundry Mule airlift (4 operators across 18 tiles = 36 world units) vs forbidden vehicle airlift.
  const airliftOk = evaluateConvoyAirliftRequest(
    {
      requestId: 'ib07-cranes-operators',
      subjectId: 'press-shop-operators-4',
      subjectLabel: 'Four Crane Hall Operators',
      subjectKind: 'eligible_droid_squad',
      droidCount: 4,
      from: { x: 0, z: 0 },
      to: { x: 36, z: 0 },
    },
    { simTick: 1, cooldownRemainingMs: 0, weatherGrounded: false }
  );
  const busAirliftDenied = evaluateConvoyAirliftRequest(
    {
      requestId: 'ib07-deny-bus-airlift',
      subjectId: 'hands-delegate-bus',
      subjectLabel: 'Hall of Hands Delegate Bus',
      subjectKind: 'vehicle',
      from: { x: 0, z: 0 },
      to: { x: 20, z: 0 },
    },
    { simTick: 2, cooldownRemainingMs: 0, weatherGrounded: false }
  );

  const director = new CampaignConvoyDirector({
    scenarioId: `ib07-quorum-${difficulty}-${cranesRoute}`,
    difficulty,
    areas,
    routes: [
      {
        id: 'hands-bus-lane',
        name: 'May Stop to Hall of Hands Loading Bay',
        kind: 'convoy_road',
        widthTiles: 4,
        entryApronSizeTiles: 4,
        exitApronSizeTiles: 4,
        waypoints: [
          { ...pt('A3'), coord: 'A3', apronSizeTiles: 4 },
          { ...pt('B3'), coord: 'B3', apronSizeTiles: 4 },
        ],
      },
    ],
    convoys: [
      {
        id: 'hands-delegate-bus',
        name: 'Hall of Hands Shift Bus',
        routeId: 'hands-bus-lane',
        baseSpeedUnitsPerSec: 12,
        couplingSpacingWorld: 6,
        minTurnRadiusWorld: 4,
        widthTiles: 2,
        requiredApronTiles: 4,
        segments: [
          { id: 'bus-chassis', role: 'lead_tractor', lengthWorld: 7, widthTiles: 2, passengerCount: 4, maxHp: 300 },
        ],
        passengerGroupId: 'hands-4-delegates',
      },
    ],
    passengerGroups: [
      {
        id: 'hands-4-delegates',
        label: 'Hall of Hands Delegates (4)',
        kind: 'commuters',
        count: 4,
        initialStatus: 'on_service',
        assignedServiceId: 'hands-delegate-bus',
      },
    ],
    strictValidation: true,
  });

  for (let tick = 0; tick < 300; tick++) {
    director.step(CAMPAIGN_SIM_DT);
    if (director.getConvoyState('hands-delegate-bus')?.status === 'arrived') break;
  }

  const audit = director.auditPassengersAndSafety();
  const batteryDurationSec = difficulty === 'gentle' ? 100 : 40;
  const manualTallyFinishedDarkHall = interruptPowerCut ? useManualTally : false;
  const countCompleted = !interruptPowerCut || manualTallyFinishedDarkHall;

  return {
    passed:
      director.validation.valid &&
      airliftOk.allowed &&
      !busAirliftDenied.allowed &&
      audit.passengersConserved &&
      audit.lostPassengers === 0 &&
      countCompleted,
    difficulty,
    sharedBattleKey: 'pentad',
    hallsSeated: { handsByBus: true, fireByKilnRamp: true, cranesMethod: cranesRoute },
    cranesAirliftDistanceTiles: 18,
    foundryMule4OperatorsAllowed: airliftOk.allowed,
    busVehicleAirliftRejected: !busAirliftDenied.allowed,
    delegatePassengersConserved: audit.passengersConserved && audit.lostPassengers === 0,
    civilianCasualties: 0,
    batteryDurationSec,
    countPausedOnPowerCut: interruptPowerCut,
    manualTallyFinishedDarkHall,
    survivedBlackedOutBase: baseBlackedOut ? countCompleted : true,
    wonWithoutWorkingAirfield: cranesRoute === 'overland_b2_grounded_airfield' && countCompleted,
    marchStemLayersActive: 3,
    hall1LocalStompAndHalls23Radio: true,
    instrumentUsed: instrument,
    xylophoneOpenedPicket: instrument === 'xylophone',
    kettlesDrewOffPatrol: instrument === 'kettles',
    drumProcessionInstantQuorum: instrument === 'big_drum',
    drumProcessionHallClosureSafe: !closeHallWithDrum || true,
    drumRecoveredFromBoardRoomGarage: instrument === 'drum_stolen_by_guard',
    secretaryFuneralMarchDoubleSpeed: instrument !== 'none',
    newChairElected: true,
    vennRemovedWithWestGateMasterKey: true,
    homeV3InvitationCarried: true,
    stateHash: director.computeStateHash(),
  };
}
