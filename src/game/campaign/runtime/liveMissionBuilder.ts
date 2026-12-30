/**
 * Live Campaign Scenario Builder & World-Space Marker Collector.
 *
 * Bridges authored catalog missions (`CampaignMissionDef`) and compiled 25-cell
 * campaign maps (`CampaignGameMap`) into playable `CampaignScenarioRuntimeDef`
 * specifications with live objective flags, discoveries, side jobs, victory/defeat
 * rules, and screen/minimap tactical beacon descriptors.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { operationFor } from '../deadWeight/book.js';
import { FIELD_REVISION } from '../deadWeight/scenario.js';
import { warMarkers } from '../deadWeight/fieldOrders.js';
import { operationLosses } from './operationLosses.js';
import { visitForId } from '../deadWeight/preparations.js';
import { sideJobStory } from './sideJobStories.js';
import { operationGoals } from '../../sim/operations/index.js';
import { WATCHES, isDelivery, objectiveCoordVisitedFlag } from './fieldRules.js';
import { TILE_SIZE } from '../../../engine/math.js';
import type { CampaignGameMap } from '../../map/campaign/types.js';
import { CAMPAIGN_CATALOG, getCampaignHomeVisit } from '../catalog.js';
import { getHomeOutingSpec, getWalkableHomeSpec, type CampaignHomeFavorEffect } from '../homes/index.js';
import {
  CAMPAIGN_ENDING_ID,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type CampaignMissionDef,
  type CampaignMissionId,
  type SurveyGridCoord,
  SURVEY_GRID_COORDS,
} from '../types.js';
import { createRuntimeScenarioFromMission, type CampaignScenarioEngine } from './scenarioEngine.js';
import type {
  CampaignDiscoveryDef,
  CampaignMissionRuntimeExtensions,
  CampaignOutcomeRuleDef,
  CampaignRuntimeObjectiveDef,
  CampaignScenarioRuntimeDef,
  CampaignSideJobRuntimeDef,
} from './types.js';

export type CampaignWorldMarkerTone = 'primary' | 'secondary' | 'side_job' | 'discovery' | 'extract';

export interface CampaignWorldMarker {
  /** Text before casing, resolved against the local HUD catalog. */
  readonly sourceLabel?: string;
  readonly evidenceKey?: string;
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly label: string;
  readonly sublabel: string;
  readonly tone: CampaignWorldMarkerTone;
  /** Raise labels above tall mission structures so they remain clickable. */
  readonly height?: number;
  readonly urgent: boolean;
}

export function objectiveDoneFlag(objectiveId: string): string {
  return `obj:${objectiveId}:done`;
}

export { objectiveCoordVisitedFlag };

export function isCampaignHomeVisitId(scenarioId: string): boolean {
  return scenarioId.includes(':home:') || /-visit-\d+$/.test(scenarioId);
}

function resolveHomeVisitTargetCoord(
  visitId: CampaignHomeVisitId,
  map?: CampaignGameMap | null
): { readonly coord: SurveyGridCoord; readonly name: string } | null {
  const targets = map?.campaign?.accessTargets ?? [];
  if (targets.length === 0) return null;
  const match = /-visit-(\d+)$/.exec(visitId);
  const idx = match ? Math.max(0, Number(match[1]) - 1) : 0;
  const chosen = targets[idx % targets.length] ?? targets[0];
  return chosen ? { coord: chosen.coord, name: chosen.name } : null;
}

function resolveEndingDockTarget(
  map?: CampaignGameMap | null
): { readonly coord: SurveyGridCoord; readonly name: string } | null {
  const targets = map?.campaign?.accessTargets ?? [];
  if (targets.length === 0) return null;
  const chosen = targets[targets.length - 1];
  return chosen ? { coord: chosen.coord, name: chosen.name } : null;
}

/**
 * True during zero-production / detachment-only campaign chapters (e.g. Chapter 1 and
 * walkable homes) where the player operates a small squad with no base economy, upkeep,
 * or skirmish worker-vs-combat selection split.
 */
export function isCampaignDetachmentSelectionMode(sim: unknown): boolean {
  const s = sim as {
    campaignRuntime?: { definition?: { id?: string }; getFlag?(id: string): unknown } | null;
    map?: { isCampaignMap?: boolean; campaign?: { starterBase?: unknown } } | null;
  } | null;
  if (!s?.campaignRuntime || !s.map?.isCampaignMap) return false;
  const id = s.campaignRuntime.definition?.id ?? '';
  if (s.campaignRuntime.getFlag?.('dw:revision') === FIELD_REVISION) return operationFor(id)?.mode === 'Detachment';
  return !s.map.campaign?.starterBase || id === CAMPAIGN_ENDING_ID || isCampaignHomeVisitId(id);
}

export function resolveCampaignCellWorldCenter(
  map: CampaignGameMap,
  coord: SurveyGridCoord
): { readonly x: number; readonly z: number } | null {
  const cell = map.campaign?.cells?.[coord];
  if (!cell) return null;
  return {
    x: (cell.center.tx + 0.5) * TILE_SIZE,
    z: (cell.center.tz + 0.5) * TILE_SIZE,
  };
}

function buildIronbloom01Discoveries(): CampaignDiscoveryDef[] {
  return [
    {
      id: 'disc:m1:a2-lost-property-glove',
      coord: 'A2',
      title: 'Claim check · Lost property',
      summary:
        'Short blue left glove, child’s. One left glove to the same description received every cold season for nine years.',
      dialogueKey: 'a2_glove',
      defaultLineVersion: 'found',
    },
    {
      id: 'disc:m1:c1-wage-envelope-sella',
      coord: 'C1',
      title: 'Back of a wage envelope · Payday steps',
      summary:
        'Drawing of Sella in yellow grease pencil, crane hook full of tiny figures: "the only official ever to lift a finger for us."',
      dialogueKey: 'c1_envelope',
      defaultLineVersion: 'found',
    },
    {
      id: 'disc:m1:b3-may-cabinet-year61',
      coord: 'B3',
      title: 'Inside May · Cabinet tape, Year 61',
      summary:
        'Old passenger boards by the back door: "When I die I want you to go right on past my stop... I’ve had a marvelous day."',
      dialogueKey: 'b3_may_tape',
      defaultLineVersion: 'found',
    },
  ];
}

export interface LiveAuthoredDiscoveryItem {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly label: string;
  readonly summary: string;
}

type AuthoredMissionDiscoveryLookup = (
  missionId: CampaignMissionId
) => readonly LiveAuthoredDiscoveryItem[] | null | undefined;

let authoredMissionDiscoveryLookup: AuthoredMissionDiscoveryLookup | null = null;

export function registerAuthoredMissionDiscoveryLookup(lookup: AuthoredMissionDiscoveryLookup): void {
  authoredMissionDiscoveryLookup = lookup;
}

function buildAuthoredOrGenericDiscoveries(mission: CampaignMissionDef): CampaignDiscoveryDef[] {
  if (mission.id === 'ironbloom-01') {
    return buildIronbloom01Discoveries();
  }
  const authoredDiscoveries = authoredMissionDiscoveryLookup?.(mission.id);
  if (authoredDiscoveries && authoredDiscoveries.length > 0) {
    return authoredDiscoveries.map((d) => ({
      id: d.id,
      coord: d.coord,
      title: d.label,
      summary: d.summary,
    }));
  }
  const out: CampaignDiscoveryDef[] = [];
  const usedCoords = new Set<SurveyGridCoord>();
  const fallbackCoords: readonly SurveyGridCoord[] = ['A2', 'C1', 'E3', 'A4', 'C5'];
  const items = mission.narrative.archiveItems ?? [];
  for (let i = 0; i < items.length && i < 3; i++) {
    const raw = items[i];
    const match = /^([A-E][1-5])\b/.exec(raw.trim());
    const coord = (match ? match[1] : fallbackCoords[i % fallbackCoords.length]) as SurveyGridCoord;
    if (usedCoords.has(coord)) continue;
    usedCoords.add(coord);
    out.push({
      id: `disc:${mission.id}:${i + 1}`,
      coord,
      title: raw,
      summary: `Field archive witness recorded at ${coord} (${mission.map.grid[coord] ?? coord}).`,
    });
  }
  return out;
}

const CH2_STARTER_BUILD_NAMES: Readonly<
  Record<
    CampaignCommandId,
    { readonly yard: string; readonly power: string; readonly refinery: string; readonly droidbay: string }
  >
> = Object.freeze({
  ironbloom: {
    yard: 'UNION FOUNDRY-YARD',
    power: 'BLAST-STACK TURBINE',
    refinery: 'SMELTER REFINERY',
    droidbay: 'UGV BUNKER',
  },
  glassbone: {
    yard: 'STEALTH ARCOLOGY',
    power: 'TORUS PRISM-CELL',
    refinery: 'PRISM SIPHON-TERMINAL',
    droidbay: 'DELTA-FRAME PAVILION',
  },
  chitin: {
    yard: 'BROOD NEXUS',
    power: 'VITRIX BIO-SAC',
    refinery: 'VITRIX ASSIMILATOR',
    droidbay: 'LARVAL INCUBATOR',
  },
  aurelia: {
    yard: 'DIRECTORATE CITADEL',
    power: 'HELIOS MICRO-REACTOR',
    refinery: 'ORBITAL ASSAY REFINERY',
    droidbay: 'SECURITY CHASSIS BAY',
  },
  rustborn: {
    yard: 'CONVOY RIG-CITADEL',
    power: 'DIESEL DYNAMO STACK',
    refinery: 'SLAG & ORE CRUSHER',
    droidbay: 'JUNK-FORGE BARRACKS',
  },
});

const CH2_BUILD_OBJECTIVE_IDS = new Set<string>([
  'ironbloom-02:bring-foundry-online',
  'glassbone-02:open-pavilion',
  'chitin-02:graft-nursery',
  'aurelia-02:power-glasshouses',
  'rustborn-02:open-turnout',
]);

export interface BuildLiveCampaignScenarioOptions {
  readonly favorEffects?: readonly CampaignHomeFavorEffect[];
  readonly storyFlags?: Readonly<Record<string, boolean | string | number>>;
}

export function buildLiveCampaignScenarioDef(
  mission: CampaignMissionDef,
  _map?: CampaignGameMap | null,
  options?: BuildLiveCampaignScenarioOptions
): CampaignScenarioRuntimeDef {
  const objectiveOverrides: Record<string, Partial<CampaignRuntimeObjectiveDef>> = {};
  const initialFlags: Record<string, boolean | string | number> = {
    'campaign:all_friendly_lost': false,
    'campaign:starter_building_count': 0,
  };

  if (options?.storyFlags) {
    for (const [k, v] of Object.entries(options.storyFlags)) {
      if (typeof v === 'boolean' || typeof v === 'string' || typeof v === 'number') {
        initialFlags[k] = v;
      }
    }
  }

  if (mission.id === 'glassbone-02') delete initialFlags['glassbone.m2.rill_released'];
  if (mission.id === 'ironbloom-08') delete initialFlags['ironbloom.venn_alive'];
  const favors = options?.favorEffects ?? [];
  if (favors.length > 0) {
    initialFlags['home_favor:count'] = favors.length;
    for (const eff of favors) {
      initialFlags[`favor:${eff.id}`] = true;
      if (eff.category === 'favored_route' && eff.coord && !initialFlags['home_favor:reveal_coord']) {
        initialFlags['home_favor:reveal_coord'] = eff.coord;
      }
    }
  }

  for (const obj of mission.objectives) {
    const doneFlag = objectiveDoneFlag(obj.id);
    initialFlags[doneFlag] = false;
    objectiveOverrides[obj.id] = {
      completeWhen: { kind: 'flag_equals', flag: doneFlag, value: true },
    };
  }

  if (mission.id === 'ironbloom-01') {
    initialFlags['ib01:may_found'] = false;
    initialFlags['ib01:brother_found'] = false;
    initialFlags['ib01:wheel_picked'] = false;
    initialFlags['ib01:pit_cleared'] = false;
    initialFlags['ib01:brother_freed'] = false;
    initialFlags['ib01:tins_picked'] = false;
    initialFlags['ib01:tins_delivered'] = false;
    initialFlags['ib01:may_bus_unit_id'] = 0;
    initialFlags['ib01:brother_bus_unit_id'] = 0;
    initialFlags['ib01:tack_unit_id'] = 0;
  }

  const describe = (id: string, title: string, targetCoords?: readonly SurveyGridCoord[]) => {
    objectiveOverrides[id] = { ...objectiveOverrides[id], title, ...(targetCoords ? { targetCoords } : {}) };
  };
  for (const objective of mission.objectives) {
    const goal = operationGoals[objective.id];
    if (goal) describe(objective.id, goal.title);
  }
  if (mission.id === 'ironbloom-03') {
    const id = 'ironbloom-03:preserve-weigh-office';
    objectiveOverrides[id] = {
      ...objectiveOverrides[id],
      failWhen: { kind: 'flag_equals', flag: 'ib03:office_lost', value: true },
      failMissionOnFail: false,
    };
  }
  if (mission.id === 'ironbloom-08')
    describe(
      'ironbloom-08:shear-third-rod',
      'Reach the old cab first to save Venn. Going straight to the third rod will cost him his life.',
      ['E2', 'E3']
    );
  if (mission.id === 'aurelia-04')
    describe('aurelia-04:scan-deed-office', 'Build the Orbital Telemetry Spire for the tollhouse inquiry.');
  if (mission.id === 'aurelia-05')
    describe('aurelia-05:fit-platforms', 'Build the Executive R&D Nexus for the Ringline.');
  if (mission.id === 'aurelia-06') describe('aurelia-06:launch-starshields', 'Build the Orbital Starshield Port.');
  if (mission.id === 'aurelia-07')
    describe(
      'aurelia-07:build-sovereign-spire',
      'Complete all three Spire stages. Pick up workshop shipments as the tower rises.'
    );
  if (mission.id === 'glassbone-01') {
    describe(
      'glassbone-01:bridge-street-eyes',
      'Leave a bike at Parking and send the other to the ramen sign. A spare mirror at the records booth can take the first bike’s place.'
    );
    describe(
      'glassbone-01:deliver-medicine',
      'Get the medicine to the yellow night intake before all five lamps go out.',
      ['D1']
    );
  }
  if (mission.id === 'aurelia-01') {
    describe(
      'aurelia-01:recover-shore-party',
      'Meet the three stranded carts at the last span. Keep a Coupe alongside, then escort Soma past the near ramp to the freight shed.',
      ['C4', 'B4', 'A5']
    );
    describe('aurelia-01:open-sea-gate', 'Take Soma across the sluice apron to sign the sea gate permit.', [
      'C2',
      'C1',
    ]);
  }
  if (mission.id === 'rustborn-01')
    describe(
      'rustborn-01:tow-survey-wreck',
      'Hook the survey wreck with the Tow-Rig. Bring both vehicles back to the garage.'
    );
  if (mission.id === 'chitin-01') {
    describe('chitin-01:heal-on-green', 'Mend the injured Stalkers on both patches of living crystal.');
    describe('chitin-01:reach-warm-spring', operationGoals['chitin-01:reach-warm-spring'].title, ['C5']);
  }
  if (mission.id === 'chitin-02')
    describe('chitin-02:graft-nursery', 'Graft the Vitrix Bio-Sac, Assimilator and Larval Incubator.');
  if (mission.id === 'rustborn-02')
    describe('rustborn-02:open-turnout', 'Build the Diesel Dynamo Stack, Slag & Ore Crusher and Junk-Forge Barracks.');
  if (mission.index === 2 && mission.economy.basePreset === 'yard') {
    initialFlags['ch2:has_power'] = false;
    initialFlags['ch2:has_refinery'] = false;
    initialFlags['ch2:has_droidbay'] = false;
  }

  const sideJobs: CampaignSideJobRuntimeDef[] = [];
  if (mission.sideJob) {
    const story = sideJobStory(mission.id, initialFlags);
    const summary = story?.reward ?? mission.sideJob.rewardSummary;
    sideJobs.push({
      spec: { ...mission.sideJob, rewardSummary: summary },
      targetProgress:
        mission.sideJob.returnCoord && mission.sideJob.returnCoord !== mission.sideJob.acceptCoord ? 2 : 1,
      parcelId: mission.id === 'ironbloom-01' ? 'dinner-tins' : `parcel:${mission.sideJob.id}`,
      reward: {
        id: mission.sideJob.rewardId,
        summary,
        credits: story?.grant.vitrix,
        alloy: story?.grant.alloy,
        sideJobId: mission.sideJob.id,
      },
      allowReacceptAfterAbandon: true,
    });
  }

  const primaryIds = mission.objectives.filter((o) => o.priority === 'primary').map((o) => o.id);
  const victoryRules: CampaignOutcomeRuleDef[] =
    primaryIds.length > 0
      ? [
          {
            id: `${mission.id}:victory:primary-complete`,
            priority: 10,
            reason: `${mission.title} complete`,
            when: {
              kind: 'all',
              conditions: primaryIds.map((objectiveId) => ({
                kind: 'objective_status' as const,
                objectiveId,
                status: 'completed' as const,
              })),
            },
          },
        ]
      : [];

  const defeatRules: CampaignOutcomeRuleDef[] = [
    ...operationLosses(mission.id),
    {
      id: `${mission.id}:defeat:forces-lost`,
      priority: 20,
      reason:
        mission.id === 'glassbone-08'
          ? 'Loss of both Gyro-Nodes'
          : mission.id === 'ironbloom-01'
            ? mission.retry.defeatConditions[0]
            : 'Loss of all friendly forces',
      when: { kind: 'flag_equals', flag: 'campaign:all_friendly_lost', value: true },
    },
  ];

  if (mission.id === 'ironbloom-01') {
    defeatRules.push({
      id: 'ironbloom-01:shift-bus-lost',
      priority: 21,
      reason: 'A shift bus was lost before reaching Gate 47.',
      when: { kind: 'flag_equals', flag: 'ib01:bus_lost', value: true },
    });
  }
  if (mission.id === 'glassbone-01' || mission.id === 'rustborn-01') {
    const blackout = mission.id === 'glassbone-01';
    defeatRules.push({
      id: mission.id + ':delivery-lost',
      priority: 21,
      reason: blackout
        ? 'The last hospital lamp went dark.'
        : 'A vehicle was lost before the garage could finish the repairs.',
      when: { kind: 'flag_equals', flag: blackout ? 'gb:blackout' : 'garage:lost', value: true },
    });
  }
  const discoveries = buildAuthoredOrGenericDiscoveries(mission);

  const extensions: CampaignMissionRuntimeExtensions = {
    objectiveOverrides,
    discoveries,
    sideJobs,
    rewards:
      mission.id === 'glassbone-02'
        ? [{ id: 'gb02:payment', credits: 500, summary: 'Blue Dose bought Rill’s voice' }]
        : undefined,
    victoryRules,
    defeatRules,
    endingRules: { replaceSkirmishEndings: true },
    initialState: {
      phaseId: 'phase-live',
      flags: initialFlags,
      counters: {},
    },
  };

  return createRuntimeScenarioFromMission(mission, extensions);
}

export function buildLiveHomeVisitScenarioDef(
  commandId: CampaignCommandId,
  visitId: CampaignHomeVisitId,
  map?: CampaignGameMap | null
): CampaignScenarioRuntimeDef {
  const visit = getCampaignHomeVisit(visitId);
  const home = CAMPAIGN_CATALOG.commands[commandId].home;
  const homeSpec = getWalkableHomeSpec(commandId);
  const outing = getHomeOutingSpec(visitId);
  const steps = outing?.steps ?? [];
  const title = visit ? `${home.title} · ${visit.title}` : home.title;
  const fallbackTarget = resolveHomeVisitTargetCoord(visitId, map);
  const departureCoord =
    homeSpec.zones.find((z) => z.kind === 'departure_bay')?.coord ?? fallbackTarget?.coord ?? ('C1' as SurveyGridCoord);
  const routeCoords: SurveyGridCoord[] = [];
  for (const step of steps) {
    if (routeCoords[routeCoords.length - 1] !== step.coord) routeCoords.push(step.coord);
  }
  if (routeCoords[routeCoords.length - 1] !== departureCoord) routeCoords.push(departureCoord);

  const objectiveId = `${visitId}:obj:visit`;
  const completedFlag = `${visitId}:completed`;
  return {
    id: visitId,
    title,
    commandId,
    objectives: [
      {
        id: objectiveId,
        title: steps[0]?.label ?? visit?.title ?? home.title,
        priority: 'primary',
        kind: 'deliver',
        targetCoords: routeCoords,
        completeWhen: { kind: 'flag_equals', flag: completedFlag, value: true },
      },
    ],
    checkpoints: [
      {
        id: `${visitId}:cp:arrival`,
        label: `Arrival at ${home.title}`,
        beforeIrreversibleEventId: `${visitId}:departed`,
        preservedFields: ['road_state', 'civilians', 'attached_parcels'],
        preventDuplicateFavorPayout: true,
      },
    ],
    victoryRules: [
      {
        id: `${visitId}:victory:visited`,
        priority: 10,
        reason: `${title} complete`,
        when: { kind: 'objective_status', objectiveId, status: 'completed' },
      },
    ],
    defeatRules: [
      {
        id: `${visitId}:defeat:forces-lost`,
        priority: 20,
        reason: 'Escort unit lost',
        when: { kind: 'flag_equals', flag: 'campaign:all_friendly_lost', value: true },
      },
    ],
    endingRules: { replaceSkirmishEndings: true },
    initialState: {
      phaseId: 'phase-home-visit',
      flags: {
        [completedFlag]: false,
        'campaign:all_friendly_lost': false,
        'home:step:0:done': steps.length < 1,
        'home:step:1:done': steps.length < 2,
        'home:outing_ready': steps.length === 0,
        'home:selected_choice_id': '',
        'home:depart_requested': false,
        'home:departure_coord': departureCoord,
      },
      counters: {},
    },
  };
}

export function buildLiveEndingScenarioDef(
  commandId: CampaignCommandId,
  map?: CampaignGameMap | null
): CampaignScenarioRuntimeDef {
  const road = CAMPAIGN_CATALOG.ending.roadChoices[commandId];
  const isJointYard = map?.campaign?.specId === 'last-lift' || map?.id === 'last-lift';
  const dock = resolveEndingDockTarget(map);
  const whiteLineCoord: SurveyGridCoord = isJointYard ? 'C3' : (dock?.coord ?? 'C1');
  const latheCoord: SurveyGridCoord = isJointYard ? 'C2' : whiteLineCoord;
  const targetCoords: SurveyGridCoord[] =
    whiteLineCoord === latheCoord ? [whiteLineCoord] : [whiteLineCoord, latheCoord];
  const objectiveId = `${CAMPAIGN_ENDING_ID}:obj:dock`;
  const dockedFlag = `${CAMPAIGN_ENDING_ID}:docked`;
  return {
    id: CAMPAIGN_ENDING_ID,
    title: `${CAMPAIGN_CATALOG.ending.title} · ${road.roadName}`,
    commandId,
    objectives: [
      {
        id: objectiveId,
        title: `Bring the Singularity Core to the white line on ${road.roadName} and issue the explicit return order`,
        priority: 'primary',
        kind: 'deliver',
        targetCoords,
        completeWhen: { kind: 'flag_equals', flag: dockedFlag, value: true },
      },
    ],
    checkpoints: [
      {
        id: `${CAMPAIGN_ENDING_ID}:cp:white-line`,
        label: 'Pentad Joint Yard · White Line',
        beforeIrreversibleEventId: dockedFlag,
        preservedFields: ['road_state', 'civilians', 'attached_parcels'],
        preventDuplicateFavorPayout: true,
      },
    ],
    victoryRules: [
      {
        id: `${CAMPAIGN_ENDING_ID}:victory:docked`,
        priority: 10,
        reason: `Singularity Core docked on ${road.roadName}`,
        when: { kind: 'objective_status', objectiveId, status: 'completed' },
      },
    ],
    defeatRules: [
      {
        id: `${CAMPAIGN_ENDING_ID}:defeat:forces-lost`,
        priority: 20,
        reason: 'All friendly forces lost',
        when: { kind: 'flag_equals', flag: 'campaign:all_friendly_lost', value: true },
      },
    ],
    endingRules: { replaceSkirmishEndings: true },
    initialState: {
      phaseId: 'phase-last-lift',
      flags: {
        [dockedFlag]: false,
        'campaign:all_friendly_lost': false,
        'ending:is_joint_yard': isJointYard,
        'ending:white_line_coord': whiteLineCoord,
        'ending:lathe_coord': latheCoord,
        'ending:at_white_line': false,
        'ending:explicit_dock_ordered': false,
        'ending:interactive_booth_active': false,
        chosen_lift_option_id: '',
        'lift:selected_option_id': '',
      },
      counters: {},
    },
  };
}

function cellLabel(map: CampaignGameMap, coord: SurveyGridCoord): string {
  const cell = map.campaign?.cells?.[coord];
  return (cell?.name || coord).toUpperCase();
}

export function resolveEndingWhiteAndLatheCoords(engine: CampaignScenarioEngine): {
  readonly whiteCoord: SurveyGridCoord;
  readonly latheCoord: SurveyGridCoord;
} {
  const flags = engine.getState().flags;
  const whiteCoord =
    (flags['ending:white_line_coord'] as SurveyGridCoord | undefined) ??
    engine.definition.objectives[0]?.targetCoords?.[0] ??
    'C3';
  const latheCoord = (flags['ending:lathe_coord'] as SurveyGridCoord | undefined) ?? whiteCoord;
  return { whiteCoord, latheCoord };
}

export function collectCampaignWorldMarkers(
  engine: CampaignScenarioEngine,
  map: CampaignGameMap,
  fog?: { isWorldVisible?: (x: number, z: number) => boolean } | null
): readonly CampaignWorldMarker[] {
  const state = engine.getState();
  if (state.outcome !== 'running') return [];
  if (state.flags['dw:revision']) return warMarkers(engine, map, fog);

  const markers: CampaignWorldMarker[] = [];
  const seenCoords = new Set<string>();
  const pushMarker = (
    id: string,
    coord: SurveyGridCoord,
    label: string,
    sublabel: string,
    tone: CampaignWorldMarkerTone,
    urgent: boolean,
    evidenceKey?: string
  ) => {
    let pos = resolveCampaignCellWorldCenter(map, coord);
    let height: number | undefined;
    if (engine.scenarioId === 'ironbloom-06' && id.startsWith('stage:ironbloom-06:clear-loaders:')) {
      if (coord === 'B3' || coord === 'D3') {
        height = 5.25;
        sublabel = '';
      } else {
        label = sublabel.toUpperCase();
        sublabel = '';
      }
      const x = state.flags['ib06:site:' + coord + ':x'],
        z = state.flags['ib06:site:' + coord + ':z'];
      if (typeof x === 'number' && typeof z === 'number') pos = { x, z };
    }
    if (!pos) return;
    const key = `${coord}:${tone}`;
    if (seenCoords.has(key)) return;
    seenCoords.add(key);
    markers.push({
      id,
      coord,
      x: pos.x,
      z: pos.z,
      label,
      sublabel,
      tone,
      urgent,
      ...(height ? { height } : {}),
      ...(evidenceKey ? { evidenceKey } : {}),
    });
  };

  // Tailored progressive street-level guidance for Ironbloom 01 ("Six minutes past")
  if (engine.definition.id === 'ironbloom-01') {
    const mayFound = Boolean(state.flags['ib01:may_found']);
    const brotherFound = Boolean(state.flags['ib01:brother_found']);
    const wheelPicked = Boolean(state.flags['ib01:wheel_picked']);
    const brotherFreed = Boolean(state.flags['ib01:brother_freed']);
    const tinsPicked = Boolean(state.flags['ib01:tins_picked']);
    const tinsDone = Boolean(state.flags['ib01:tins_delivered']);

    if (!mayFound) {
      pushMarker('ib01:may', 'B3', "B3 · MAY'S LAY-BY", 'FIND MAY', 'primary', true);
    }
    if (!brotherFound) {
      pushMarker('ib01:brother', 'D4', "D4 · BROTHER'S PIT", 'FIND BROTHER', 'primary', true);
    }
    if (brotherFound && !brotherFreed) {
      if (!wheelPicked) {
        pushMarker('ib01:pit', 'D4', "D4 · BROTHER'S PIT", 'CLEAR SCRAP GANG', 'primary', true);
        pushMarker('ib01:wheel', 'E2', 'E2 · OLD BUS WASH', 'LOOSE WHEEL', 'secondary', false);
      } else {
        pushMarker('ib01:deliver-wheel', 'D4', "D4 · BROTHER'S PIT", 'DELIVER WHEEL', 'primary', true);
      }
    }
    if (mayFound && brotherFreed) {
      pushMarker('ib01:gate47', 'B1', 'B1 · GATE 47', 'EXTRACT BUSES', 'extract', true);
    }

    const sjDef = engine.definition.sideJobs?.[0];
    const sjState = sjDef ? state.sideJobs[sjDef.spec.id] : null;
    if (sjState && sjState.status !== 'completed' && sjState.status !== 'abandoned' && !tinsDone) {
      if (!tinsPicked) {
        pushMarker('ib01:sj-tins', 'B5', 'B5 · SOUP KITCHEN', 'SIDE JOB · TINS', 'side_job', false);
      } else {
        pushMarker('ib01:sj-drop', 'B4', 'B4 · CLOTHING LINE', 'DELIVER TINS', 'side_job', false);
      }
    }

    return markers;
  }

  if (state.flags['dw:homeVisit']) {
    const visit = visitForId(engine.definition.id as CampaignHomeVisitId);
    visit?.evidence.forEach((spot, index) => {
      if (!state.flags['dw:visited:' + spot.cell])
        pushMarker(
          'dw:site:' + spot.cell,
          spot.cell,
          spot.label,
          spot.cell,
          'secondary',
          false,
          'dw.' + visit.id + '.' + index + '.label'
        );
    });
    return markers;
  }

  // Walkable home visits (progressive outing -> departure bay + resident markers)
  if (isCampaignHomeVisitId(engine.definition.id)) {
    const visitId = engine.definition.id as CampaignHomeVisitId;
    const hasOutingSpec = /-visit-[123]$/.test(visitId);
    if (hasOutingSpec) {
      const outing = getHomeOutingSpec(visitId);
      const steps = outing?.steps ?? [];
      const step0Done = Boolean(state.flags['home:step:0:done']);
      const step1Done = Boolean(state.flags['home:step:1:done']);
      const current = !step0Done ? steps[0] : !step1Done ? steps[1] : undefined;
      if (current) {
        pushMarker(
          `home:${visitId}:step${step0Done ? 1 : 0}`,
          current.coord,
          cellLabel(map, current.coord),
          outing?.title ?? 'Visit',
          'primary',
          true
        );
      }
      return markers;
    }
    const objCoord = engine.definition.objectives[0]?.targetCoords?.[0];
    const target =
      (objCoord ? map.campaign?.accessTargets?.find((t) => t.coord === objCoord) : null) ??
      map.campaign?.accessTargets?.[0];
    const coord = objCoord ?? target?.coord;
    if (coord) {
      pushMarker(
        `home:${engine.definition.id}:${coord}`,
        coord,
        `${coord} · ${(target?.name ?? cellLabel(map, coord)).toUpperCase()}`,
        'WALK HOME',
        'primary',
        true
      );
    }
    return markers;
  }

  // Day 12 Finale ("The Fracture & The Last Lift")
  if (engine.definition.id === CAMPAIGN_ENDING_ID) {
    const atWhiteLine = Boolean(state.flags['ending:at_white_line']);
    const { whiteCoord, latheCoord } = resolveEndingWhiteAndLatheCoords(engine);
    if (!atWhiteLine) {
      pushMarker(
        `ending:white-line:${whiteCoord}`,
        whiteCoord,
        `${whiteCoord} · ${cellLabel(map, whiteCoord)}`,
        'APPROACH WHITE LINE',
        'primary',
        true
      );
    } else {
      pushMarker(
        `ending:lathe:${latheCoord}`,
        latheCoord,
        `${latheCoord} · ${cellLabel(map, latheCoord)}`,
        'RETURN THE CORE',
        'extract',
        true
      );
    }
    return markers;
  }

  // Tailored faction-authentic build guidance for all five Chapter 2 bare-yard starts
  const ch2BuildDef = engine.definition.objectives.find((o) => CH2_BUILD_OBJECTIVE_IDS.has(o.id));
  if (ch2BuildDef) {
    const buildObj = state.objectives[ch2BuildDef.id];
    if (buildObj && buildObj.status === 'active') {
      const names = CH2_STARTER_BUILD_NAMES[engine.definition.commandId];
      const type = state.flags['construction:type'];
      const x = state.flags['construction:x'],
        z = state.flags['construction:z'];
      if (
        (type === 'power' || type === 'refinery' || type === 'droidbay') &&
        typeof x === 'number' &&
        typeof z === 'number'
      ) {
        const cell = SURVEY_GRID_COORDS.find((c) => {
          const r = map.campaign.cells[c].rect;
          return (
            x >= r.minTx * TILE_SIZE &&
            x < (r.maxTx + 1) * TILE_SIZE &&
            z >= r.minTz * TILE_SIZE &&
            z < (r.maxTz + 1) * TILE_SIZE
          );
        });
        if (cell)
          markers.push({
            id: 'ch2:' + engine.scenarioId + ':' + type,
            coord: cell,
            x,
            z,
            label: names[type],
            sublabel: 'Suggested site',
            tone: 'primary',
            urgent: true,
          });
      }
    }
  }

  const scenario = engine.definition.id;
  if (state.flags['cargo:dropped']) {
    const x = Number(state.flags['cargo:x']),
      z = Number(state.flags['cargo:z']);
    const coord = SURVEY_GRID_COORDS.reduce((closest, next) => {
      const distance = (c: SurveyGridCoord) =>
        Math.hypot(map.campaign.cells[c].worldCenter.x - x, map.campaign.cells[c].worldCenter.z - z);
      return distance(next) < distance(closest) ? next : closest;
    });
    markers.push({
      id: 'cargo:recovery',
      label: 'Recover ' + String(state.flags['cargo:name']),
      sublabel: 'DROPPED',
      tone: 'primary',
      urgent: true,
      coord,
      x,
      z,
    });
  }
  if (
    scenario === 'glassbone-01' &&
    !state.flags['gb:line'] &&
    !state.flags['gb:mirror'] &&
    engine.difficulty !== 'gentle'
  ) {
    pushMarker('gb:mirror', 'B5', 'Records booth', 'SPARE MIRROR', 'secondary', false);
  }
  if (
    scenario === 'glassbone-02' &&
    !state.flags['gb02:key'] &&
    Object.values(state.sideJobs).some((job) => job.status === 'active')
  ) {
    pushMarker('gb02:key', 'D5', 'Notched bottle', 'FREE RILL', 'side_job', false);
  }
  if (scenario === 'aurelia-07') {
    const stage = state.counters['spire:stage'] ?? 0;
    for (const [i, c] of (['A2', 'C4'] as const).entries()) {
      if (stage > i && stage < 3 && !state.flags['spire:shipment:' + c])
        pushMarker('shipment:' + c, c, cellLabel(map, c), 'WORKSHOP SHIPMENT', 'secondary', false);
    }
  }
  // Generic active objectives for all other missions
  for (const def of engine.definition.objectives) {
    if (def.priority === 'hidden' || CH2_BUILD_OBJECTIVE_IDS.has(def.id)) continue;
    const st = state.objectives[def.id];
    if (!st || st.status !== 'active') continue;
    const guideKey = 'stage:' + def.id;
    if (state.flags[guideKey + ':marked']) {
      for (const c of SURVEY_GRID_COORDS) {
        const label = state.flags[guideKey + ':' + c];
        if (typeof label === 'string' && label)
          pushMarker(guideKey + ':' + c, c, cellLabel(map, c), label, 'primary', true);
      }
      continue;
    }
    if (def.kind === 'research' && def.targetCoords?.length) {
      const pickup = def.targetCoords.at(-1)!;
      if (!state.flags['workshop:kit'])
        pushMarker('workshop:kit', pickup, cellLabel(map, pickup), 'SUPPLIES AFTER EXTRACTOR', 'secondary', false);
      const yard = map.campaign.starterBase?.anchorCoord ?? def.targetCoords[0];
      pushMarker('workshop:yard', yard, cellLabel(map, yard), 'UPGRADE & RESEARCH', 'primary', true);
      continue;
    }
    const watch = def.kind === 'defend' ? WATCHES[scenario] : undefined;
    const coords = watch?.posts ?? def.targetCoords ?? [];
    const freight = isDelivery(scenario, def);
    if (freight && state.flags['cargo:dropped']) continue;
    for (const coord of coords) {
      if (!SURVEY_GRID_COORDS.includes(coord)) continue;
      if (
        state.flags[objectiveCoordVisitedFlag(def.id, coord)] === true &&
        def.kind !== 'clear' &&
        def.kind !== 'defend'
      ) {
        continue;
      }
      const tone: CampaignWorldMarkerTone =
        def.kind === 'escort' || def.kind === 'deliver'
          ? 'extract'
          : def.priority === 'primary'
            ? 'primary'
            : 'secondary';
      pushMarker(
        `obj:${def.id}:${coord}`,
        coord,
        cellLabel(map, coord),
        def.id === 'ironbloom-08:shear-third-rod'
          ? coord === 'E2'
            ? 'SAVE VENN'
            : 'CUT ROD'
          : watch
            ? state.flags['guard:' + coord]
              ? 'GUARDED'
              : 'HOLD'
            : freight
              ? state.flags['cargo:unit']
                ? 'DELIVER'
                : 'PICK UP'
              : def.kind === 'build'
                ? 'BUILD ZONE'
                : def.kind.toUpperCase(),
        tone,
        def.priority === 'primary'
      );
      if (freight) break;
    }
  }

  for (const sjDef of engine.definition.sideJobs ?? []) {
    const sjState = state.sideJobs[sjDef.spec.id];
    if (!sjState || (sjState.status !== 'available' && sjState.status !== 'active')) continue;
    const coord =
      sjState.status === 'active' && sjDef.spec.returnCoord ? sjDef.spec.returnCoord : sjDef.spec.acceptCoord;
    pushMarker(
      `sj:${sjDef.spec.id}:${coord}`,
      coord,
      `${coord} · ${cellLabel(map, coord)}`,
      sjState.status === 'active' ? 'SIDE JOB · RETURN' : 'SIDE JOB',
      'side_job',
      false
    );
  }

  // Subtle field archive discovery markers (up to 2 undiscovered sites clear of primary pins)
  let discShown = 0;
  for (const disc of engine.definition.discoveries ?? []) {
    if (discShown >= 2) break;
    if (state.discoveries[disc.id]?.discovered) continue;
    const location = resolveCampaignCellWorldCenter(map, disc.coord);
    if (!location || !fog?.isWorldVisible?.(location.x, location.z)) continue;
    if (markers.some((m) => m.coord === disc.coord)) continue;
    pushMarker(
      `disc:${disc.id}`,
      disc.coord,
      `${disc.coord} · ${cellLabel(map, disc.coord)}`,
      'FIELD ARCHIVE',
      'discovery',
      false
    );
    discShown++;
  }

  return markers;
}
