/**
 * Unified Campaign Content Registry for MALFUTURE: The Last District (#412).
 *
 * Resolves any of the 45 authored missions across all five commands
 * (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`) plus the
 * Day-12 Pentad Joint Yard (`last-lift`) into validated 25-cell `CampaignMapSpec`
 * and `CampaignGameMap` instances with zero circular imports.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { loadCampaignMap } from '../../map/campaign/loader.js';
import type { CampaignGameMap, CampaignMapLoadOptions, CampaignMapSpec } from '../../map/campaign/types.js';
import { CAMPAIGN_CATALOG } from '../catalog.js';
import { registerAuthoredMissionDiscoveryLookup } from '../runtime/liveMissionBuilder.js';
import type { CampaignCommandId, CampaignMissionId } from '../types.js';
import { getAureliaMission } from './aurelia/missions.js';
import { getChitinAuthoredMission } from './chitin/missions.js';
import { getAuthoredGlassboneMission } from './glassbone/missions.js';
import {
  IRONBLOOM_01_AUTHORING_PACKAGE,
  IRONBLOOM_01_DISCOVERIES,
  IRONBLOOM_01_MAP_SPEC,
  IRONBLOOM_01_PRODUCTION_REFS,
  IRONBLOOM_02_AUTHORING_PACKAGE,
  IRONBLOOM_02_DISCOVERIES,
  IRONBLOOM_02_MAP_SPEC,
  IRONBLOOM_02_PRODUCTION_REFS,
  getIronbloomChapterMapSpec,
  getIronbloomMission03To09,
} from './ironbloom/index.js';
import {
  LAST_LIFT_COMMAND_APPROACH_SPECS,
  LAST_LIFT_JOINT_YARD_MAP_SPEC,
  LAST_LIFT_MAP_ID,
  LAST_LIFT_MAP_SEED,
  buildLastLiftJointYardMapSpec,
  loadLastLiftCampaignMap,
  type LastLiftCommandApproachSpec,
} from './lastLiftMap.js';
import { buildAuthoredMissionMap, type AuthoredCampaignMission } from './missionKit.js';
import { RUSTBORN_MISSION_BY_ID } from './rustborn/missions.js';

export {
  LAST_LIFT_COMMAND_APPROACH_SPECS,
  LAST_LIFT_JOINT_YARD_MAP_SPEC,
  LAST_LIFT_MAP_ID,
  LAST_LIFT_MAP_SEED,
  buildLastLiftJointYardMapSpec,
  loadLastLiftCampaignMap,
  type LastLiftCommandApproachSpec,
};

export const ALL_AUTHORED_CAMPAIGN_MISSION_IDS: readonly CampaignMissionId[] = Object.freeze(
  CAMPAIGN_CATALOG.commandOrder.flatMap((cmdId) => CAMPAIGN_CATALOG.commands[cmdId].missions.map((m) => m.id))
);

function mapIronbloomDetachment(
  detachment: typeof IRONBLOOM_01_AUTHORING_PACKAGE.detachment
): AuthoredCampaignMission['startingDetachment'] {
  return Object.freeze(
    detachment.map((u) =>
      Object.freeze({
        id: u.id,
        type: u.unitType,
        label: u.callsign,
        movementClass: u.movementClass,
        coord: u.startCoord,
        hp: u.hp,
        maxHp: u.hp,
        visionRadiusTiles: u.visionRadiusTiles,
        borrowed: u.borrowed,
      })
    )
  );
}

function mapIronbloomDiscoveries(discoveries: typeof IRONBLOOM_01_DISCOVERIES): AuthoredCampaignMission['discoveries'] {
  return Object.freeze(
    discoveries.map((d) =>
      Object.freeze({
        id: d.id,
        coord: d.coord,
        label: d.title,
        witnessRequired: d.requiresFriendlyWitness,
        summary: d.verbatimText,
        visualCue: d.title,
        captionFallback: d.soundDescription,
      })
    )
  );
}

let cachedIronbloom01Mission: AuthoredCampaignMission | null = null;
function getIronbloom01AuthoredMission(): AuthoredCampaignMission {
  if (cachedIronbloom01Mission) return cachedIronbloom01Mission;
  cachedIronbloom01Mission = Object.freeze({
    missionId: 'ironbloom-01',
    issueNumber: 356,
    sourceSheet: 'docs/campaign/operations/ironbloom/01.md',
    seed: IRONBLOOM_01_MAP_SPEC.seed,
    mapOverrides: Object.freeze({
      theme: IRONBLOOM_01_MAP_SPEC.theme,
      outerWorld: IRONBLOOM_01_MAP_SPEC.outerWorld,
      spawnCoord: 'B2',
      rivalSpawnCoords: Object.freeze(['D4'] as const),
      roads: IRONBLOOM_01_MAP_SPEC.roads,
      crossings: IRONBLOOM_01_MAP_SPEC.crossings,
    }),
    startingDetachment: mapIronbloomDetachment(IRONBLOOM_01_AUTHORING_PACKAGE.detachment),
    discoveries: mapIronbloomDiscoveries(IRONBLOOM_01_DISCOVERIES),
    encounters: Object.freeze([
      Object.freeze({
        id: 'grp:m1:pit-cutters',
        coord: 'D4' as const,
        originCoord: 'D4' as const,
        triggerKind: 'witnessed_evidence' as const,
        clearedOutcome: 'surrender' as const,
        telegraphVisual: 'Scrap cutters step off Brother’s jack as welding sparks sputter.',
        captionFallback: '[Hydraulic jack click] Two scrap cutters wake beside Brother’s axle at D4.',
      }),
    ]),
    branches: Object.freeze([
      Object.freeze({
        id: 'wheel_trade',
        title: 'Trade loose bus wheel on pit scales',
        summary: 'Roll the loose bus wheel from E2 onto D4 scales so the cutters withdraw through E4.',
        emittedCarryoverFlags: Object.freeze({
          'ironbloom.m1_power_house_keys': true,
          'ironbloom.m1_wheel_traded': true,
        }),
      }),
      Object.freeze({
        id: 'deliver_two_tins',
        title: 'Deliver warm dinner tins under soup kitchen awning',
        summary: 'Carry steel dinner tins through B5 awning to open the B4–C4 clothesline shortcut.',
        optionalSideJobCompleted: true,
        emittedCarryoverFlags: Object.freeze({
          'ironbloom.m1_power_house_keys': true,
          'ironbloom.m1_laundry_gate_preopened': true,
        }),
      }),
    ]),
    lossConditionLabel: 'All search-party units lost or shift buses destroyed before reaching Gate 47.',
    checkpointLabel: IRONBLOOM_01_AUTHORING_PACKAGE.checkpoints[0].label,
    silentCues: Object.freeze(
      Object.entries(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents).map(([key, captionText], idx) =>
        Object.freeze({
          id: `ib01:silent:${key}`,
          audioCueId:
            IRONBLOOM_01_PRODUCTION_REFS.packagedSfxCueIds[idx % IRONBLOOM_01_PRODUCTION_REFS.packagedSfxCueIds.length],
          visualEquivalent: captionText,
          captionText,
          critical: true,
        })
      )
    ),
    carryover: Object.freeze({
      acceptedHistoryFlags: Object.freeze([]),
      emittedFlags: IRONBLOOM_01_AUTHORING_PACKAGE.exitContract!.exportedFlags,
    }),
    localProduction: Object.freeze({
      propsAndArt: IRONBLOOM_01_PRODUCTION_REFS.onHandDistrictSkins,
      audioCueIds: Object.freeze([
        IRONBLOOM_01_PRODUCTION_REFS.scoreTrackId,
        ...IRONBLOOM_01_PRODUCTION_REFS.packagedSfxCueIds,
      ]),
      commandHeightNotes: '60x55 Triad Foundry sand fan with low-pipe walkway and Gate 47 ten-ton scale.',
    }),
  });
  return cachedIronbloom01Mission;
}

let cachedIronbloom02Mission: AuthoredCampaignMission | null = null;
function getIronbloom02AuthoredMission(): AuthoredCampaignMission {
  if (cachedIronbloom02Mission) return cachedIronbloom02Mission;
  cachedIronbloom02Mission = Object.freeze({
    missionId: 'ironbloom-02',
    issueNumber: 357,
    sourceSheet: 'docs/campaign/operations/ironbloom/02.md',
    seed: IRONBLOOM_02_MAP_SPEC.seed,
    mapOverrides: Object.freeze({
      theme: IRONBLOOM_02_MAP_SPEC.theme,
      outerWorld: IRONBLOOM_02_MAP_SPEC.outerWorld,
      spawnCoord: 'C4',
      rivalSpawnCoords: Object.freeze(['B1', 'D1'] as const),
      roads: IRONBLOOM_02_MAP_SPEC.roads,
      crossings: IRONBLOOM_02_MAP_SPEC.crossings,
      starterVitrixCoord: 'B4',
      starterScrapCoord: 'D4',
    }),
    startingDetachment: mapIronbloomDetachment(IRONBLOOM_02_AUTHORING_PACKAGE.detachment),
    discoveries: mapIronbloomDiscoveries(IRONBLOOM_02_DISCOVERIES),
    encounters: Object.freeze([
      Object.freeze({
        id: 'grp:m2:raid2-repo-cart',
        coord: 'D3' as const,
        originCoord: 'D1' as const,
        triggerKind: 'authored_public_event' as const,
        clearedOutcome: 'surrender' as const,
        telegraphVisual: 'East rack lamp pulses as repossession cart rolls onto D2 Cart span.',
        captionFallback: '[Second-shift whistle] Repossession cart and three light escorts cross D2.',
      }),
    ]),
    branches: Object.freeze([
      Object.freeze({
        id: 'settle_with_sample',
        title: 'Settle repossession claim with stamped bell sample',
        summary: 'Present the stamped bell sample at E2 so the repossession cart withdraws peacefully.',
        optionalSideJobCompleted: true,
        emittedCarryoverFlags: Object.freeze({
          'ironbloom.m2_spare_ring_cast': true,
          'ironbloom.m2_twelve_names_revealed': true,
          'ironbloom.m2_tack_bell_sample': true,
        }),
      }),
      Object.freeze({
        id: 'clear_escorts',
        title: 'Hold dual casting beds through final crane-jam raid',
        summary: 'Defend B3 and D3 casting beds with K-9 Strikers until the spare ring cools.',
        emittedCarryoverFlags: Object.freeze({
          'ironbloom.m2_spare_ring_cast': true,
          'ironbloom.m2_twelve_names_revealed': true,
        }),
      }),
    ]),
    lossConditionLabel: 'Union Foundry-Yard or both casting beds lost before the spare ring cools.',
    checkpointLabel: IRONBLOOM_02_AUTHORING_PACKAGE.checkpoints[0].label,
    silentCues: Object.freeze(
      Object.entries(IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents).map(([key, captionText], idx) =>
        Object.freeze({
          id: `ib02:silent:${key}`,
          audioCueId:
            IRONBLOOM_02_PRODUCTION_REFS.packagedSfxCueIds[idx % IRONBLOOM_02_PRODUCTION_REFS.packagedSfxCueIds.length],
          visualEquivalent: captionText,
          captionText,
          critical: true,
        })
      )
    ),
    carryover: Object.freeze({
      acceptedHistoryFlags: Object.freeze(['ironbloom.m1_power_house_keys', 'ironbloom.m1_laundry_gate_preopened']),
      emittedFlags: IRONBLOOM_02_AUTHORING_PACKAGE.exitContract!.exportedFlags,
    }),
    localProduction: Object.freeze({
      propsAndArt: IRONBLOOM_02_PRODUCTION_REFS.onHandDistrictSkins,
      audioCueIds: Object.freeze([
        IRONBLOOM_02_PRODUCTION_REFS.scoreTrackId,
        ...IRONBLOOM_02_PRODUCTION_REFS.packagedSfxCueIds,
      ]),
      commandHeightNotes: '80x65 Number Two Works spoon layout with starter base at C4 and dual casting beds.',
    }),
  });
  return cachedIronbloom02Mission;
}

export function getAuthoredCampaignMission(missionId: CampaignMissionId): AuthoredCampaignMission | null {
  if (missionId === 'ironbloom-01') return getIronbloom01AuthoredMission();
  if (missionId === 'ironbloom-02') return getIronbloom02AuthoredMission();
  if (missionId.startsWith('ironbloom-')) {
    return getIronbloomMission03To09(missionId) ?? null;
  }
  if (missionId.startsWith('glassbone-')) {
    return getAuthoredGlassboneMission(missionId) ?? null;
  }
  if (missionId.startsWith('chitin-')) {
    return getChitinAuthoredMission(missionId) ?? null;
  }
  if (missionId.startsWith('aurelia-')) {
    return getAureliaMission(missionId);
  }
  if (missionId.startsWith('rustborn-')) {
    return RUSTBORN_MISSION_BY_ID[missionId] ?? null;
  }
  return null;
}

export function resolveAuthoredCampaignMapSpec(missionId: CampaignMissionId): CampaignMapSpec | null {
  if (missionId.startsWith('ironbloom-')) {
    return getIronbloomChapterMapSpec(missionId);
  }
  const authored = getAuthoredCampaignMission(missionId);
  return authored ? buildAuthoredMissionMap(authored).mapSpec : null;
}

export function loadAuthoredCampaignMissionMap(
  missionId: CampaignMissionId,
  options?: CampaignMapLoadOptions
): CampaignGameMap {
  const spec = resolveAuthoredCampaignMapSpec(missionId);
  if (!spec) {
    throw new Error(`No authored campaign map spec found for mission "${missionId}".`);
  }
  return loadCampaignMap(spec, options);
}

export function listAuthoredCampaignMissionsByCommand(commandId: CampaignCommandId): readonly CampaignMissionId[] {
  return Object.freeze(CAMPAIGN_CATALOG.commands[commandId].missions.map((m) => m.id));
}

registerAuthoredMissionDiscoveryLookup((missionId) => getAuthoredCampaignMission(missionId)?.discoveries ?? null);
