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

import { TILE_SIZE } from '../../../engine/math.js';
import type { CampaignGameMap } from '../../map/campaign/types.js';
import { CAMPAIGN_CATALOG, getCampaignHomeVisit } from '../catalog.js';
import {
  CAMPAIGN_ENDING_ID,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type CampaignMissionDef,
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
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly label: string;
  readonly sublabel: string;
  readonly tone: CampaignWorldMarkerTone;
  readonly urgent: boolean;
}

export function objectiveDoneFlag(objectiveId: string): string {
  return `obj:${objectiveId}:done`;
}

export function objectiveCoordVisitedFlag(objectiveId: string, coord: SurveyGridCoord): string {
  return `obj:${objectiveId}:coord:${coord}`;
}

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
    campaignRuntime?: { definition?: { id?: string } } | null;
    map?: { isCampaignMap?: boolean; campaign?: { starterBase?: unknown } } | null;
  } | null;
  if (!s?.campaignRuntime || !s.map?.isCampaignMap) return false;
  const id = s.campaignRuntime.definition?.id ?? '';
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

function buildGenericDiscoveries(mission: CampaignMissionDef): CampaignDiscoveryDef[] {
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

export function buildLiveCampaignScenarioDef(
  mission: CampaignMissionDef,
  _map?: CampaignGameMap | null
): CampaignScenarioRuntimeDef {
  const objectiveOverrides: Record<string, Partial<CampaignRuntimeObjectiveDef>> = {};
  const initialFlags: Record<string, boolean | string | number> = {
    'campaign:all_friendly_lost': false,
    'campaign:starter_building_count': 0,
  };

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

  if (mission.index === 2 && mission.economy.basePreset === 'yard') {
    initialFlags['ch2:has_power'] = false;
    initialFlags['ch2:has_refinery'] = false;
    initialFlags['ch2:has_droidbay'] = false;
  }

  const sideJobs: CampaignSideJobRuntimeDef[] = [];
  if (mission.sideJob) {
    sideJobs.push({
      spec: mission.sideJob,
      targetProgress:
        mission.sideJob.returnCoord && mission.sideJob.returnCoord !== mission.sideJob.acceptCoord ? 2 : 1,
      parcelId: mission.id === 'ironbloom-01' ? 'dinner-tins' : `parcel:${mission.sideJob.id}`,
      reward: {
        id: mission.sideJob.rewardId,
        summary: mission.sideJob.rewardSummary,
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
    {
      id: `${mission.id}:defeat:forces-lost`,
      priority: 20,
      reason: mission.retry.defeatConditions[0] ?? 'All friendly forces lost',
      when: { kind: 'flag_equals', flag: 'campaign:all_friendly_lost', value: true },
    },
  ];

  const discoveries = mission.id === 'ironbloom-01' ? buildIronbloom01Discoveries() : buildGenericDiscoveries(mission);

  const extensions: CampaignMissionRuntimeExtensions = {
    objectiveOverrides,
    discoveries,
    sideJobs,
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
  const title = visit ? `${home.title} · ${visit.title}` : home.title;
  const target = resolveHomeVisitTargetCoord(visitId, map);
  const objectiveId = `${visitId}:obj:visit`;
  const completedFlag = `${visitId}:completed`;
  return {
    id: visitId,
    title,
    commandId,
    objectives: [
      {
        id: objectiveId,
        title: visit ? `${visit.title} at ${home.title}` : `Walk ${home.title}`,
        priority: 'primary',
        kind: 'deliver',
        ...(target ? { targetCoords: [target.coord] } : {}),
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
  const dock = resolveEndingDockTarget(map);
  const objectiveId = `${CAMPAIGN_ENDING_ID}:obj:dock`;
  const dockedFlag = `${CAMPAIGN_ENDING_ID}:docked`;
  return {
    id: CAMPAIGN_ENDING_ID,
    title: `${CAMPAIGN_CATALOG.ending.title} · ${road.roadName}`,
    commandId,
    objectives: [
      {
        id: objectiveId,
        title: `Bring the Singularity Core across the white line on ${road.roadName}`,
        priority: 'primary',
        kind: 'deliver',
        targetCoords: [dock?.coord ?? 'C1'],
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
      },
      counters: {},
    },
  };
}

function cellLabel(map: CampaignGameMap, coord: SurveyGridCoord): string {
  const cell = map.campaign?.cells?.[coord];
  return (cell?.name || coord).toUpperCase();
}

export function collectCampaignWorldMarkers(
  engine: CampaignScenarioEngine,
  map: CampaignGameMap
): readonly CampaignWorldMarker[] {
  const state = engine.getState();
  if (state.outcome !== 'running') return [];

  const markers: CampaignWorldMarker[] = [];
  const seenCoords = new Set<string>();
  const pushMarker = (
    id: string,
    coord: SurveyGridCoord,
    label: string,
    sublabel: string,
    tone: CampaignWorldMarkerTone,
    urgent: boolean
  ) => {
    const pos = resolveCampaignCellWorldCenter(map, coord);
    if (!pos) return;
    const key = `${coord}:${tone}`;
    if (seenCoords.has(key)) return;
    seenCoords.add(key);
    markers.push({ id, coord, x: pos.x, z: pos.z, label, sublabel, tone, urgent });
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

  // Walkable home visits (single landmark marker)
  if (isCampaignHomeVisitId(engine.definition.id)) {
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
    const objCoord =
      engine.definition.objectives[0]?.targetCoords?.[0] ??
      map.campaign?.accessTargets?.[map.campaign.accessTargets.length - 1]?.coord ??
      'C1';
    pushMarker(
      `ending:white-line:${objCoord}`,
      objCoord,
      `${objCoord} · ${cellLabel(map, objCoord)}`,
      'WHITE LINE · DOCK CORE',
      'extract',
      true
    );
    return markers;
  }

  // Tailored faction-authentic build guidance for all five Chapter 2 bare-yard starts
  const ch2BuildDef = engine.definition.objectives.find((o) => CH2_BUILD_OBJECTIVE_IDS.has(o.id));
  if (ch2BuildDef) {
    const buildObj = state.objectives[ch2BuildDef.id];
    if (buildObj && buildObj.status === 'active') {
      const names = CH2_STARTER_BUILD_NAMES[engine.definition.commandId];
      const hasPower = Boolean(state.flags['ch2:has_power']);
      const hasRef = Boolean(state.flags['ch2:has_refinery']);
      const hasBay = Boolean(state.flags['ch2:has_droidbay']);
      const coords = ch2BuildDef.targetCoords ?? [];
      const yardCoord = map.campaign?.starterBase?.anchorCoord ?? coords[0] ?? 'C4';
      const powerCoord = coords.find((c) => c !== yardCoord) ?? yardCoord;
      if (!hasPower) {
        pushMarker(
          `ch2:${engine.definition.id}:power`,
          powerCoord,
          `${powerCoord} · ${names.power}`,
          'BUILD HERE',
          'primary',
          true
        );
      }
      const yardRemaining: string[] = [];
      if (!hasRef) yardRemaining.push(names.refinery);
      if (!hasBay) yardRemaining.push(names.droidbay);
      if (yardRemaining.length > 0) {
        pushMarker(
          `ch2:${engine.definition.id}:yard`,
          yardCoord,
          `${yardCoord} · ${names.yard}`,
          `BUILD ${yardRemaining.join(' & ')}`,
          'primary',
          true
        );
      }
    }
  }

  // Generic active objectives for all other missions
  for (const def of engine.definition.objectives) {
    if (CH2_BUILD_OBJECTIVE_IDS.has(def.id)) continue;
    const st = state.objectives[def.id];
    if (!st || st.status !== 'active') continue;
    const coords = def.targetCoords && def.targetCoords.length > 0 ? def.targetCoords : [];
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
        `${coord} · ${cellLabel(map, coord)}`,
        def.kind === 'build' ? 'BUILD ZONE' : def.kind.toUpperCase(),
        tone,
        def.priority === 'primary'
      );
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

  return markers;
}
