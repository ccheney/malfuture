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
import { type CampaignMissionDef, type SurveyGridCoord, SURVEY_GRID_COORDS } from '../types.js';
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

/**
 * True during zero-production / detachment-only campaign chapters (e.g. Chapter 1 and
 * walkable homes) where the player operates a small squad with no base economy, upkeep,
 * or skirmish worker-vs-combat selection split.
 */
export function isCampaignDetachmentSelectionMode(sim: unknown): boolean {
  const s = sim as {
    campaignRuntime?: unknown;
    map?: { isCampaignMap?: boolean; campaign?: { starterBase?: unknown } } | null;
  } | null;
  return Boolean(s?.campaignRuntime && s.map?.isCampaignMap && !s.map.campaign?.starterBase);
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

export function buildLiveCampaignScenarioDef(
  mission: CampaignMissionDef,
  _map?: CampaignGameMap | null
): CampaignScenarioRuntimeDef {
  const objectiveOverrides: Record<string, Partial<CampaignRuntimeObjectiveDef>> = {};
  const initialFlags: Record<string, boolean | string | number> = {
    'campaign:all_friendly_lost': false,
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

  if (mission.id === 'ironbloom-02') {
    initialFlags['ib02:has_power'] = false;
    initialFlags['ib02:has_refinery'] = false;
    initialFlags['ib02:has_droidbay'] = false;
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

  // Tailored faction-authentic build guidance for Ironbloom 02 ("Keeping heat")
  if (engine.definition.id === 'ironbloom-02') {
    const buildObj = state.objectives['ironbloom-02:bring-foundry-online'];
    if (buildObj && buildObj.status === 'active') {
      const hasPower = Boolean(state.flags['ib02:has_power']);
      const hasRef = Boolean(state.flags['ib02:has_refinery']);
      const hasBay = Boolean(state.flags['ib02:has_droidbay']);
      if (!hasPower) {
        pushMarker('ib02:power', 'D4', 'D4 · BLAST-STACK TURBINE', 'BUILD HERE', 'primary', true);
      }
      const yardRemaining: string[] = [];
      if (!hasRef) yardRemaining.push('SMELTER REFINERY');
      if (!hasBay) yardRemaining.push('UGV BUNKER');
      if (yardRemaining.length > 0) {
        pushMarker('ib02:yard', 'C4', 'C4 · UNION FOUNDRY-YARD', `BUILD ${yardRemaining.join(' & ')}`, 'primary', true);
      }
    }
  }

  // Generic active objectives for all other 44 missions, 5 homes, and Day 12 finale
  for (const def of engine.definition.objectives) {
    if (engine.definition.id === 'ironbloom-02' && def.id === 'ironbloom-02:bring-foundry-online') continue;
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

  // Walkable home visits (single landmark marker)
  if (markers.length === 0 && engine.definition.id.includes(':home:')) {
    const firstTarget = map.campaign?.accessTargets?.[0];
    if (firstTarget) {
      pushMarker(
        `home:${firstTarget.id}`,
        firstTarget.coord,
        `${firstTarget.coord} · ${firstTarget.name.toUpperCase()}`,
        'WALK HOME',
        'primary',
        true
      );
    }
  }

  return markers;
}
