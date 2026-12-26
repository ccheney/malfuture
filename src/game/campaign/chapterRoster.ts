/**
 * Deterministic Campaign Chapter Roster Policy & Enforcement for MALFUTURE · The Last District (#333).
 *
 * Reveals only the campaign plans earned upon entering a chapter, enforces normal costs and
 * building prerequisites thereafter, omits unearned tabs/icons/hotkeys/tooltips/counts from HUD,
 * and rejects unauthorized attempts across all simulation command paths — while leaving skirmish
 * 100% unrestricted when no policy is attached.
 *
 * Pure deterministic data & simulation contract layer:
 * zero DOM, storage, fs, net, engine, i18n, or factionLore imports.
 */

import {
  BUILDINGS,
  BUILDING_ORDER,
  POWERS,
  RESEARCH,
  RESEARCH_ORDER,
  UNITS,
  UNIT_ORDER,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveResearchDef,
  resolveUnitDef,
} from '../config.js';
import type { CommandFailure, PlacementFailureReason } from '../types.js';
import {
  CAMPAIGN_FACTION_RESTRICTIONS,
  buildChapterPlansForMission,
  type CampaignChapterPlans,
  type CampaignCommandId,
  type CampaignMissionDef,
  type CampaignMissionIndex,
} from './types.js';

export type CampaignProductionTabId = 'structures' | 'droids' | 'vehicles' | 'research';
export type ChitinMorphSourceType = 'droid' | 'tank';
export type ChitinMorphTargetType = 'purge' | 'siege' | 'railgun';
export type RustbornPackableFacilityType = 'factory' | 'droidbay';
export type CampaignPowerId = 'recon_sweep' | 'emp_shockwave' | 'catalyst_strike';
export type CampaignDirectiveId = 'martial_overdrive' | 'silent_grid' | 'scorched_earth';

export const CAMPAIGN_TAB_ORDER: readonly CampaignProductionTabId[] = Object.freeze([
  'structures',
  'droids',
  'vehicles',
  'research',
]);

export const CAMPAIGN_POWER_ORDER: readonly CampaignPowerId[] = Object.freeze([
  'emp_shockwave',
  'recon_sweep',
  'catalyst_strike',
]);

export const CAMPAIGN_DIRECTIVE_ORDER: readonly CampaignDirectiveId[] = Object.freeze([
  'martial_overdrive',
  'silent_grid',
  'scorched_earth',
]);

export const CAMPAIGN_DOCTRINE_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  ironbloom_fortress_protocol: 'ironbloom_bastion',
  ironbloom_shock_foundry: 'ironbloom_armored_spearhead',
  glassbone_prism_dominance: 'glassbone_prism_grid',
  glassbone_stealth_protocol: 'glassbone_phantom_raiders',
  chitin_symbiotic_carapace: 'chitin_symbiosis',
  chitin_brood_surge: 'chitin_brood_swarm',
  aurelia_aegis_protocols: 'aurelia_orbital_aegis',
  aurelia_orbital_lance: 'aurelia_precision_strike',
  rustborn_scrap_titans: 'rustborn_scrap_fortress',
  rustborn_diesel_stampede: 'rustborn_diesel_convoy',
});

const CHITIN_MANTIS_MORPH_RULE = 'chitin_mantis_to_purge_morph';
const CHITIN_CRUSHER_MORPH_RULE = 'chitin_crusher_morphs_unlocked';
const RUSTBORN_PACK_RULE = 'rustborn_packable_barracks_garage_yard';
const DIRECTIVE_RESEARCH_MAP: Readonly<Record<CampaignDirectiveId, string>> = Object.freeze({
  martial_overdrive: 'upg_edict_overdrive',
  silent_grid: 'upg_edict_silent_grid',
  scorched_earth: 'upg_edict_scorched',
});

export function canonicalizeCampaignDoctrineId(doctrineId: string): string {
  return CAMPAIGN_DOCTRINE_ALIASES[doctrineId] ?? doctrineId;
}

export interface CampaignChapterRosterOptions {
  /** Team governed by this roster policy. Defaults to the simulation's `localTeam` (or 0). */
  readonly team?: number;
  /**
   * Optional mission-level base-free override (e.g., fixed-detachment descent operations).
   * Defaults to `false`; Chapter 1 naturally carries zero production plans without this flag.
   */
  readonly detachmentOnly?: boolean;
}

export interface CampaignChapterRosterPolicy {
  readonly key: string;
  readonly commandId: CampaignCommandId;
  readonly missionIndex: CampaignMissionIndex;
  readonly team?: number;
  readonly detachmentOnly: boolean;
  readonly plans: CampaignChapterPlans;

  readonly maxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly maxFacilityTier: 1 | 2 | 3;
  readonly maxSiloTier: 1 | 2;
  readonly allowedBuildings: ReadonlySet<string>;
  readonly allowedBuildableBuildings: ReadonlySet<string>;
  readonly allowedUnits: ReadonlySet<string>;
  readonly allowedTrainableUnits: ReadonlySet<string>;
  readonly allowedResearch: ReadonlySet<string>;
  readonly allowedDoctrines: ReadonlySet<string>;
  readonly allowedDirectives: ReadonlySet<string>;
  readonly allowedPowers: ReadonlySet<string>;
  readonly allowedChitinMorphs: Readonly<Record<ChitinMorphSourceType, readonly ChitinMorphTargetType[]>>;
  readonly canPackYard: boolean;
  readonly packableFacilities: ReadonlySet<RustbornPackableFacilityType>;
  readonly fieldOnlyCoreObjective: boolean;
  readonly canManufactureCore: false;
  readonly directGroundPlacementOnly: true;
  readonly hasAnyProduction: boolean;
  readonly hasHiddenFuturePlans: boolean;
  readonly visibleTabs: readonly CampaignProductionTabId[];
  readonly visiblePowers: readonly CampaignPowerId[];
}

export interface CampaignHudRosterView {
  readonly restricted: boolean;
  readonly key: string;
  readonly commandId: CampaignCommandId | null;
  readonly missionIndex: CampaignMissionIndex | null;
  readonly hasAnyProduction: boolean;
  readonly hasHiddenFuturePlans: boolean;
  readonly visibleTabs: readonly CampaignProductionTabId[];
  readonly hiddenTabs: readonly CampaignProductionTabId[];
  readonly itemsByTab: Readonly<Record<CampaignProductionTabId, readonly string[]>>;
  readonly countsByTab: Readonly<Record<CampaignProductionTabId, number>>;
  readonly visiblePowers: readonly CampaignPowerId[];
  readonly hiddenPowers: readonly CampaignPowerId[];
  readonly activeHotkeys: ReadonlySet<string>;
  readonly allowedDoctrines: readonly string[];
  readonly allowedDirectives: readonly string[];
  readonly maxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly maxFacilityTier: 1 | 2 | 3;
  readonly maxSiloTier: 1 | 2;
  readonly canPackYard: boolean;
  readonly packableFacilities: readonly RustbornPackableFacilityType[];
  readonly allowedChitinMorphs: Readonly<Record<ChitinMorphSourceType, readonly ChitinMorphTargetType[]>>;
  readonly showTechTreeButton: boolean;
  readonly showHomeButton: boolean;
  readonly showHarvButton: boolean;
  readonly showSalvButton: boolean;
  readonly showMarketBar: boolean;
  readonly showSidebarFooter: boolean;
  readonly fieldOnlyCoreObjective: boolean;
}

export interface CampaignRosterSimLike {
  localTeam?: number;
  playerTeam?: number;
  mutators?: { wonders?: boolean };
  teams?: ReadonlyArray<{
    faction?: string;
    isHuman?: boolean;
    research?: Set<string> | string[] | Record<string, boolean>;
  }>;
  buildings?: ReadonlyArray<{
    id?: number;
    type?: string;
    team?: number;
    hp?: number;
    dead?: boolean;
    buildProgress?: number;
    yardTier?: number;
    packing?: boolean;
  }>;
  buildingById?: Map<
    number,
    {
      id?: number;
      type?: string;
      team?: number;
      hp?: number;
      buildProgress?: number;
      yardTier?: number;
      packing?: boolean;
    }
  >;
  units?: ReadonlyArray<{ id?: number; type?: string; team?: number; hp?: number }>;
  unitById?: Map<number, { id?: number; type?: string; team?: number; hp?: number }>;
  upgradeYard?: (team: number, buildingId?: number | null) => boolean;
  upgradeFacility?: (team: number, buildingId: number) => boolean;
  upgradeSilo?: (team: number, buildingId: number) => boolean;
  startPackYard?: (team: number, buildingId: number) => boolean;
  castPower?: (team: number, powerId: string, wx: number, wz: number) => boolean;
  strategy?: {
    chooseDoctrine?: (team: number, doctrineId: string) => unknown;
    activateDirective?: (team: number, edictId: string) => unknown;
    isDirectiveUnlocked?: (team: number, edictId: string) => boolean;
  } | null;
}

function isAllowedByCampaignRestriction(itemId: string, commandId: CampaignCommandId): boolean {
  const restricted = CAMPAIGN_FACTION_RESTRICTIONS[itemId];
  return !restricted || restricted.includes(commandId);
}

function hasAllEarnedPrereqs(
  prereqs: readonly string[] | undefined,
  earnedBuildings: ReadonlySet<string>,
  earnedResearch: ReadonlySet<string>
): boolean {
  if (!prereqs || prereqs.length === 0) return true;
  for (let i = 0; i < prereqs.length; i++) {
    const req = prereqs[i];
    if (!earnedBuildings.has(req) && !earnedResearch.has(req)) return false;
  }
  return true;
}

function hasCompletedBuildingType(sim: CampaignRosterSimLike | null | undefined, team: number, type: string): boolean {
  const buildings = sim?.buildings;
  if (!Array.isArray(buildings)) return false;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && !b.dead && (b.hp ?? 0) > 0 && b.team === team && b.type === type && (b.buildProgress ?? 1) >= 1) {
      return true;
    }
  }
  return false;
}

function computeHasHiddenFuturePlans(
  commandId: CampaignCommandId,
  maxYardTier: number,
  maxFacilityTier: number,
  allowedBuildableBuildings: ReadonlySet<string>,
  allowedTrainableUnits: ReadonlySet<string>,
  allowedResearch: ReadonlySet<string>,
  allowedPowers: ReadonlySet<string>,
  allowedDirectives: ReadonlySet<string>,
  allowedDoctrines: ReadonlySet<string>,
  allowedChitinMorphs: Readonly<Record<ChitinMorphSourceType, readonly ChitinMorphTargetType[]>>,
  canPackYard: boolean,
  packableFacilities: ReadonlySet<RustbornPackableFacilityType>
): boolean {
  if (maxYardTier < 4 || maxFacilityTier < 3 || !canPackYard || allowedDoctrines.size < 2) return true;
  for (const id of BUILDING_ORDER) {
    const def = BUILDINGS[id];
    if (def?.buildable !== false && isAllowedForFaction(def, commandId) && !allowedBuildableBuildings.has(id)) {
      return true;
    }
  }
  for (const id of UNIT_ORDER) {
    if (isAllowedForFaction(UNITS[id], commandId) && !allowedTrainableUnits.has(id)) return true;
  }
  for (const id of RESEARCH_ORDER) {
    if (isAllowedForFaction(RESEARCH[id], commandId) && !allowedResearch.has(id)) return true;
  }
  for (const id of CAMPAIGN_POWER_ORDER) {
    if (!allowedPowers.has(id)) return true;
  }
  for (const id of CAMPAIGN_DIRECTIVE_ORDER) {
    if (!allowedDirectives.has(id)) return true;
  }
  if (commandId === 'chitin') {
    if (
      !allowedChitinMorphs.droid.includes('purge') ||
      !allowedChitinMorphs.tank.includes('siege') ||
      !allowedChitinMorphs.tank.includes('railgun')
    ) {
      return true;
    }
  }
  if (commandId === 'rustborn' && (!packableFacilities.has('factory') || !packableFacilities.has('droidbay'))) {
    return true;
  }
  return false;
}

/**
 * Builds an immutable campaign chapter roster policy from an explicit `CampaignChapterPlans`
 * snapshot, filtering every category through faction restrictions and static prerequisite closure
 * so no unearned item (or future prerequisite name) can ever be exposed or executed.
 */
export function createCampaignChapterRosterFromPlans(
  commandId: CampaignCommandId,
  missionIndex: CampaignMissionIndex,
  plans: CampaignChapterPlans,
  options: CampaignChapterRosterOptions = {}
): CampaignChapterRosterPolicy {
  const detachmentOnly = Boolean(options.detachmentOnly);
  const allowedBuildings = new Set<string>();
  const rawResearch = new Set<string>();
  const allowedResearch = new Set<string>();
  const allowedBuildableBuildings = new Set<string>();
  const allowedUnits = new Set<string>();
  const allowedTrainableUnits = new Set<string>();
  const allowedDoctrines = new Set<string>();
  const allowedDirectives = new Set<string>();
  const allowedPowers = new Set<string>();
  const specialRules = new Set<string>(plans.specialRules ?? []);

  if (!detachmentOnly) {
    for (const id of plans.buildings) {
      const def = resolveBuildingDef(id, commandId);
      if (def && isAllowedForFaction(def, commandId) && isAllowedByCampaignRestriction(id, commandId)) {
        allowedBuildings.add(id);
      }
    }

    for (const id of plans.research) {
      const def = resolveResearchDef(id, commandId);
      if (def && isAllowedForFaction(def, commandId) && isAllowedByCampaignRestriction(id, commandId)) {
        rawResearch.add(id);
      }
    }

    // Fixed-point closure so chained research (e.g., upg_wall_t3 -> upg_wall_t2) resolves cleanly.
    let researchChanged = true;
    while (researchChanged) {
      researchChanged = false;
      for (const id of rawResearch) {
        if (allowedResearch.has(id)) continue;
        const def = resolveResearchDef(id, commandId);
        if (def && hasAllEarnedPrereqs(def.prereq, allowedBuildings, allowedResearch)) {
          allowedResearch.add(id);
          researchChanged = true;
        }
      }
    }

    for (const id of allowedBuildings) {
      const def = resolveBuildingDef(id, commandId);
      if (def && def.buildable !== false && hasAllEarnedPrereqs(def.prereq, allowedBuildings, allowedResearch)) {
        allowedBuildableBuildings.add(id);
      }
    }

    for (const id of plans.units) {
      const def = resolveUnitDef(id, commandId);
      if (!def || !isAllowedForFaction(def, commandId) || !isAllowedByCampaignRestriction(id, commandId)) continue;
      allowedUnits.add(id);
      const trainer = def.trainedAt || (def.category === 'droid' ? 'droidbay' : 'factory');
      if (allowedBuildings.has(trainer) && hasAllEarnedPrereqs(def.prereq, allowedBuildings, allowedResearch)) {
        allowedTrainableUnits.add(id);
      }
    }

    for (const docId of plans.doctrines) {
      allowedDoctrines.add(canonicalizeCampaignDoctrineId(docId));
    }

    for (const dirId of plans.directives) {
      const reqResearch = DIRECTIVE_RESEARCH_MAP[dirId as CampaignDirectiveId];
      if (reqResearch && allowedResearch.has(reqResearch)) {
        allowedDirectives.add(dirId);
      }
    }

    for (const powerId of plans.powers) {
      const pDef = POWERS[powerId];
      if (pDef && hasAllEarnedPrereqs(pDef.prereq, allowedBuildings, allowedResearch)) {
        allowedPowers.add(powerId);
      }
    }
  }

  const maxYardTier: 0 | 1 | 2 | 3 | 4 = detachmentOnly ? 0 : plans.maxYardTier;
  const maxFacilityTier: 1 | 2 | 3 = !detachmentOnly && missionIndex >= 6 ? 3 : 1;
  const maxSiloTier: 1 | 2 = !detachmentOnly && missionIndex >= 4 && allowedBuildings.has('silo') ? 2 : 1;

  const droidMorphs: ChitinMorphTargetType[] = [];
  const tankMorphs: ChitinMorphTargetType[] = [];
  if (!detachmentOnly && commandId === 'chitin') {
    if (specialRules.has(CHITIN_MANTIS_MORPH_RULE) && allowedUnits.has('purge')) {
      droidMorphs.push('purge');
    }
    if (specialRules.has(CHITIN_CRUSHER_MORPH_RULE)) {
      if (allowedUnits.has('siege')) tankMorphs.push('siege');
      if (allowedUnits.has('railgun')) tankMorphs.push('railgun');
    }
  }
  const allowedChitinMorphs: Readonly<Record<ChitinMorphSourceType, readonly ChitinMorphTargetType[]>> = Object.freeze({
    droid: Object.freeze(droidMorphs),
    tank: Object.freeze(tankMorphs),
  });

  const packableFacilities = new Set<RustbornPackableFacilityType>();
  if (!detachmentOnly && commandId === 'rustborn' && specialRules.has(RUSTBORN_PACK_RULE)) {
    if (allowedBuildings.has('factory')) packableFacilities.add('factory');
    if (allowedBuildings.has('droidbay')) packableFacilities.add('droidbay');
  }
  const canPackYard =
    !detachmentOnly &&
    allowedBuildings.has('yard') &&
    (allowedTrainableUnits.has('mcv') || (commandId === 'rustborn' && specialRules.has(RUSTBORN_PACK_RULE)));

  const visibleTabs: CampaignProductionTabId[] = [];
  if (allowedBuildableBuildings.size > 0) visibleTabs.push('structures');
  if ([...allowedTrainableUnits].some((id) => UNITS[id]?.category === 'droid')) visibleTabs.push('droids');
  if ([...allowedTrainableUnits].some((id) => UNITS[id]?.category === 'vehicle')) visibleTabs.push('vehicles');
  if (allowedResearch.size > 0) visibleTabs.push('research');

  const visiblePowers: CampaignPowerId[] = CAMPAIGN_POWER_ORDER.filter((id) => allowedPowers.has(id));
  const hasAnyProduction = visibleTabs.length > 0;
  const hasHiddenFuturePlans =
    detachmentOnly ||
    computeHasHiddenFuturePlans(
      commandId,
      maxYardTier,
      maxFacilityTier,
      allowedBuildableBuildings,
      allowedTrainableUnits,
      allowedResearch,
      allowedPowers,
      allowedDirectives,
      allowedDoctrines,
      allowedChitinMorphs,
      canPackYard,
      packableFacilities
    );

  const key = `${commandId}:ch${missionIndex}:t${options.team ?? 'local'}:${detachmentOnly ? 'detach' : 'full'}`;

  return Object.freeze({
    key,
    commandId,
    missionIndex,
    ...(options.team !== undefined ? { team: options.team } : {}),
    detachmentOnly,
    plans,
    maxYardTier,
    maxFacilityTier,
    maxSiloTier,
    allowedBuildings,
    allowedBuildableBuildings,
    allowedUnits,
    allowedTrainableUnits,
    allowedResearch,
    allowedDoctrines,
    allowedDirectives,
    allowedPowers,
    allowedChitinMorphs,
    canPackYard,
    packableFacilities,
    fieldOnlyCoreObjective: Boolean(plans.fieldOnlyCoreObjective || missionIndex === 9),
    canManufactureCore: false as const,
    directGroundPlacementOnly: true as const,
    hasAnyProduction,
    hasHiddenFuturePlans,
    visibleTabs: Object.freeze(visibleTabs),
    visiblePowers: Object.freeze(visiblePowers),
  });
}

/** Resolves the canonical chapter roster policy for any command (1 of 5) and mission index (1..9). */
export function resolveCampaignChapterRoster(
  commandId: CampaignCommandId,
  missionIndex: CampaignMissionIndex,
  options: CampaignChapterRosterOptions = {}
): CampaignChapterRosterPolicy {
  const plans = buildChapterPlansForMission(commandId, missionIndex);
  return createCampaignChapterRosterFromPlans(commandId, missionIndex, plans, options);
}

/** Resolves the chapter roster policy directly from a catalog `CampaignMissionDef`. */
export function createCampaignChapterRosterFromMission(
  mission: CampaignMissionDef,
  options: CampaignChapterRosterOptions = {}
): CampaignChapterRosterPolicy {
  return createCampaignChapterRosterFromPlans(mission.commandId, mission.index, mission.chapterPlans, options);
}

// ============================================================================
// WeakMap Simulation Binding & Direct-Call Enforcement Guards
// ============================================================================

const simChapterRosterMap = new WeakMap<object, CampaignChapterRosterPolicy>();

interface GuardedMethodRestore {
  readonly target: object;
  readonly prop: string;
  readonly hadOwn: boolean;
  readonly descriptor?: PropertyDescriptor;
}

const simGuardRestoresMap = new WeakMap<object, GuardedMethodRestore[]>();

function installNonEnumerableGuard<T extends object, K extends keyof T & string>(
  restores: GuardedMethodRestore[],
  target: T,
  prop: K,
  wrapper: T[K]
): void {
  const hadOwn = Object.prototype.hasOwnProperty.call(target, prop);
  const descriptor = hadOwn ? Object.getOwnPropertyDescriptor(target, prop) : undefined;
  restores.push({ target, prop, hadOwn, descriptor });
  Object.defineProperty(target, prop, {
    value: wrapper,
    configurable: true,
    writable: true,
    enumerable: false,
  });
}

function uninstallSimGuards(sim: object): void {
  const restores = simGuardRestoresMap.get(sim);
  if (!restores) return;
  for (let i = restores.length - 1; i >= 0; i--) {
    const r = restores[i];
    if (r.hadOwn && r.descriptor) {
      Object.defineProperty(r.target, r.prop, r.descriptor);
    } else {
      delete (r.target as Record<string, unknown>)[r.prop];
    }
  }
  simGuardRestoresMap.delete(sim);
}

function findYardForUpgradeCheck(
  sim: CampaignRosterSimLike,
  team: number,
  buildingId: number | null | undefined
): { yardTier?: number; packing?: boolean } | null {
  if (typeof buildingId === 'number') {
    const byId = sim.buildingById?.get(buildingId);
    if (byId && byId.team === team && byId.type === 'yard' && (byId.hp ?? 0) > 0) return byId;
  }
  const list = sim.buildings || [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b && b.team === team && b.type === 'yard' && (b.hp ?? 0) > 0) return b;
  }
  return null;
}

function installSimGuards(sim: CampaignRosterSimLike): void {
  if (simGuardRestoresMap.has(sim)) return;
  const restores: GuardedMethodRestore[] = [];

  const origUpgradeYard = sim.upgradeYard;
  if (typeof origUpgradeYard === 'function') {
    installNonEnumerableGuard(restores, sim, 'upgradeYard', function (this: CampaignRosterSimLike, team, buildingId) {
      const yard = findYardForUpgradeCheck(this, team, buildingId);
      const nextTier = Math.max(1, Math.min(4, Math.round(yard?.yardTier || 1))) + 1;
      if (getCampaignYardUpgradeFailureReason(this, team, nextTier) !== null) return false;
      return origUpgradeYard.call(this, team, buildingId);
    });
  }

  const origUpgradeFacility = sim.upgradeFacility;
  if (typeof origUpgradeFacility === 'function') {
    installNonEnumerableGuard(
      restores,
      sim,
      'upgradeFacility',
      function (this: CampaignRosterSimLike, team, buildingId) {
        const b = this.buildingById?.get(buildingId);
        const curTier = Math.max(1, Math.min(3, Math.round(b?.yardTier || 1)));
        if (b?.type && getCampaignFacilityUpgradeFailureReason(this, team, b.type, curTier + 1) !== null) {
          return false;
        }
        return origUpgradeFacility.call(this, team, buildingId);
      }
    );
  }

  const origUpgradeSilo = sim.upgradeSilo;
  if (typeof origUpgradeSilo === 'function') {
    installNonEnumerableGuard(restores, sim, 'upgradeSilo', function (this: CampaignRosterSimLike, team, buildingId) {
      const b = this.buildingById?.get(buildingId);
      if (b?.type && getCampaignSiloUpgradeFailureReason(this, team, b.type) !== null) return false;
      return origUpgradeSilo.call(this, team, buildingId);
    });
  }

  const origStartPackYard = sim.startPackYard;
  if (typeof origStartPackYard === 'function') {
    installNonEnumerableGuard(restores, sim, 'startPackYard', function (this: CampaignRosterSimLike, team, buildingId) {
      const b = this.buildingById?.get(buildingId);
      // Allow cancelling an in-progress pack; reject starting a pack when unearned.
      if (!b?.packing && getCampaignPackYardFailureReason(this, team) !== null) return false;
      return origStartPackYard.call(this, team, buildingId);
    });
  }

  const origCastPower = sim.castPower;
  if (typeof origCastPower === 'function') {
    installNonEnumerableGuard(
      restores,
      sim,
      'castPower',
      function (this: CampaignRosterSimLike, team, powerId, wx, wz) {
        if (getCampaignPowerFailureReason(this, team, powerId) !== null) return false;
        return origCastPower.call(this, team, powerId, wx, wz);
      }
    );
  }

  const strat = sim.strategy;
  if (strat && typeof strat === 'object') {
    const origChooseDoctrine = strat.chooseDoctrine;
    if (typeof origChooseDoctrine === 'function') {
      installNonEnumerableGuard(restores, strat, 'chooseDoctrine', function (this: typeof strat, team, doctrineId) {
        if (getCampaignDoctrineFailureReason(sim, team, doctrineId) !== null) return false;
        return origChooseDoctrine.call(this, team, doctrineId);
      });
    }
    const origActivateDirective = strat.activateDirective;
    if (typeof origActivateDirective === 'function') {
      installNonEnumerableGuard(restores, strat, 'activateDirective', function (this: typeof strat, team, edictId) {
        if (getCampaignDirectiveFailureReason(sim, team, edictId) !== null) return false;
        return origActivateDirective.call(this, team, edictId);
      });
    }
    const origIsDirectiveUnlocked = strat.isDirectiveUnlocked;
    if (typeof origIsDirectiveUnlocked === 'function') {
      installNonEnumerableGuard(restores, strat, 'isDirectiveUnlocked', function (this: typeof strat, team, edictId) {
        if (getCampaignDirectiveFailureReason(sim, team, edictId) !== null) return false;
        return origIsDirectiveUnlocked.call(this, team, edictId);
      });
    }
  }

  if (restores.length > 0) {
    simGuardRestoresMap.set(sim, restores);
  }
}

/**
 * Attaches a campaign chapter roster policy to a `Simulation` instance without modifying
 * `Simulation.prototype` or serialized skirmish fields. Calling this again swaps the active
 * chapter roster cleanly (e.g., when replaying an older chapter).
 */
export function attachCampaignChapterRoster(
  sim: object,
  policy: CampaignChapterRosterPolicy
): CampaignChapterRosterPolicy {
  simChapterRosterMap.set(sim, policy);
  installSimGuards(sim as CampaignRosterSimLike);
  return policy;
}

/** Returns the active campaign chapter roster policy attached to `sim`, or `null` for unrestricted skirmish. */
export function getCampaignChapterRoster(sim: object | null | undefined): CampaignChapterRosterPolicy | null {
  if (!sim || typeof sim !== 'object') return null;
  return simChapterRosterMap.get(sim) ?? null;
}

/** Removes any campaign chapter roster policy from `sim`, restoring unrestricted skirmish rules. */
export function clearCampaignChapterRoster(sim: object | null | undefined): void {
  if (!sim || typeof sim !== 'object') return;
  simChapterRosterMap.delete(sim);
  uninstallSimGuards(sim);
}

/**
 * Returns the governing campaign chapter roster policy if `sim` has one attached AND `team` is
 * the governed player team; returns `null` for unrestricted skirmish or non-governed teams.
 */
export function getCampaignChapterRosterForTeam(
  sim: CampaignRosterSimLike | null | undefined,
  team: number
): CampaignChapterRosterPolicy | null {
  const policy = getCampaignChapterRoster(sim);
  if (!policy) return null;
  const governedTeam =
    policy.team !== undefined
      ? policy.team
      : typeof sim?.localTeam === 'number' && sim.localTeam >= 0
        ? sim.localTeam
        : typeof sim?.playerTeam === 'number' && sim.playerTeam >= 0
          ? sim.playerTeam
          : 0;
  return team === governedTeam ? policy : null;
}

// ============================================================================
// Authorization & Failure-Reason Guards (Sim + Net Command Paths)
// ============================================================================

export function canBuildCampaignBuilding(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  buildingType: string
): boolean {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return true;
  return policy.allowedBuildableBuildings.has(buildingType);
}

export function getCampaignBuildingFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  buildingType: string,
  options: { free?: boolean } = {}
): CommandFailure | null {
  if (options.free) return null;
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.hasAnyProduction) return { code: 'ZERO_BASE_MODE' };
  if (!policy.allowedBuildableBuildings.has(buildingType)) return { code: 'UNKNOWN_TYPE' };
  return null;
}

export function getCampaignPlacementFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  buildingType: string,
  options: { free?: boolean } = {}
): PlacementFailureReason | null {
  if (options.free) return null;
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.hasAnyProduction) return 'ZERO_BASE_MODE';
  if (!policy.allowedBuildableBuildings.has(buildingType)) return 'BLOCKED_TERRAIN';
  return null;
}

export function canTrainCampaignUnit(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  unitType: string
): boolean {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return true;
  return policy.allowedTrainableUnits.has(unitType);
}

export function getCampaignProductionFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  category: string,
  type: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.hasAnyProduction) return { code: 'ZERO_BASE_MODE' };
  if (category === 'building') {
    if (!policy.allowedBuildableBuildings.has(type)) return { code: 'UNKNOWN_TYPE' };
    // Campaign human structures place directly on the ground and start building on placement — never a READY queue state.
    const isHuman = sim?.teams?.[team]?.isHuman !== false;
    if (isHuman && policy.directGroundPlacementOnly) return { code: 'REJECTED' };
    return null;
  }
  if (!policy.allowedTrainableUnits.has(type)) return { code: 'UNKNOWN_TYPE' };
  return null;
}

export function canResearchCampaignTech(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  researchId: string
): boolean {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return true;
  return policy.allowedResearch.has(researchId);
}

export function getCampaignResearchFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  researchId: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.hasAnyProduction) return { code: 'ZERO_BASE_MODE' };
  if (!policy.allowedResearch.has(researchId)) return { code: 'UNKNOWN_TYPE' };
  return null;
}

export function getCampaignYardUpgradeFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  nextTier: number
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.hasAnyProduction || policy.maxYardTier <= 0) return { code: 'ZERO_BASE_MODE' };
  if (nextTier > policy.maxYardTier) return { code: 'ALREADY_MAX_TIER' };
  return null;
}

export function getCampaignFacilityUpgradeFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  facilityType: string,
  nextTier: number
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.hasAnyProduction) return { code: 'ZERO_BASE_MODE' };
  if (!policy.allowedBuildings.has(facilityType)) return { code: 'UNKNOWN_TYPE' };
  if (nextTier > policy.maxFacilityTier) return { code: 'ALREADY_MAX_TIER' };
  return null;
}

export function getCampaignSiloUpgradeFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  siloType: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.hasAnyProduction) return { code: 'ZERO_BASE_MODE' };
  if (!policy.allowedBuildings.has(siloType)) return { code: 'UNKNOWN_TYPE' };
  if (policy.maxSiloTier < 2) return { code: 'ALREADY_MAX_TIER' };
  return null;
}

export function canChooseCampaignDoctrine(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  doctrineId: string
): boolean {
  return getCampaignDoctrineFailureReason(sim, team, doctrineId) === null;
}

export function getCampaignDoctrineFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  doctrineId: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (policy.allowedDoctrines.size === 0) return { code: 'REJECTED' };
  const canonical = canonicalizeCampaignDoctrineId(doctrineId);
  if (!policy.allowedDoctrines.has(canonical)) return { code: 'UNKNOWN_TYPE' };
  return null;
}

export function canActivateCampaignDirective(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  directiveId: string
): boolean {
  return getCampaignDirectiveFailureReason(sim, team, directiveId) === null;
}

export function getCampaignDirectiveFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  directiveId: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.allowedDirectives.has(directiveId)) return { code: 'UNKNOWN_TYPE' };
  return null;
}

export function canUseCampaignPower(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  powerId: string
): boolean {
  return getCampaignPowerFailureReason(sim, team, powerId) === null;
}

export function getCampaignPowerFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  powerId: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.allowedPowers.has(powerId)) return { code: 'UNKNOWN_TYPE' };
  return null;
}

export function isChitinMorphEarned(
  policy: CampaignChapterRosterPolicy | null | undefined,
  sourceType: string,
  targetType: string
): boolean {
  if (!policy) return true;
  if (sourceType !== 'droid' && sourceType !== 'tank') return false;
  return (policy.allowedChitinMorphs[sourceType] as readonly string[]).includes(targetType);
}

export function getCampaignMorphFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  sourceType: string,
  targetType: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!isChitinMorphEarned(policy, sourceType, targetType)) return { code: 'UNKNOWN_TYPE' };
  // In campaign, Chitin field morphing unlocks with the Synapse Cathedral (tech) and requires it on the field.
  if (!hasCompletedBuildingType(sim, team, 'tech')) {
    return { code: 'MISSING_PREREQ', missing: ['tech'] };
  }
  return null;
}

export function canExecuteChitinMorph(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  sourceType: string,
  targetType: string
): boolean {
  return getCampaignMorphFailureReason(sim, team, sourceType, targetType) === null;
}

export function canPackCampaignYard(sim: CampaignRosterSimLike | null | undefined, team: number): boolean {
  return getCampaignPackYardFailureReason(sim, team) === null;
}

export function getCampaignPackYardFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (!policy.canPackYard) return { code: 'REJECTED' };
  return null;
}

export function canPackRustbornFacility(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  facilityType: string
): boolean {
  return getCampaignPackFacilityFailureReason(sim, team, facilityType) === null;
}

export function getCampaignPackFacilityFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  facilityType: string
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;
  if (
    (facilityType !== 'factory' && facilityType !== 'droidbay') ||
    !policy.packableFacilities.has(facilityType as RustbornPackableFacilityType)
  ) {
    return { code: 'REJECTED' };
  }
  return null;
}

/**
 * Unified net-command gate evaluated before executing any command in `netCommands.ts`.
 * Returns `null` for skirmish or authorized commands, or a `CommandFailure` when rejected.
 */
export function getCampaignNetCommandFailureReason(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  cmd: string,
  payload: Record<string, unknown> = {}
): CommandFailure | null {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  if (!policy) return null;

  switch (cmd) {
    case 'placeBuilding': {
      const type = payload.type ?? payload.buildingType;
      if (typeof type !== 'string' || !type) return { code: 'UNKNOWN_TYPE' };
      return getCampaignBuildingFailureReason(sim, team, type);
    }
    case 'queueBuilding': {
      const type = payload.type ?? payload.buildingType;
      if (typeof type !== 'string' || !type) return { code: 'UNKNOWN_TYPE' };
      return getCampaignProductionFailureReason(sim, team, 'building', type);
    }
    case 'trainUnit': {
      const type = payload.type ?? payload.unitType;
      if (typeof type !== 'string' || !type) return { code: 'UNKNOWN_TYPE' };
      const category = (typeof payload.category === 'string' && payload.category) || UNITS[type]?.category || 'vehicle';
      return getCampaignProductionFailureReason(sim, team, category, type);
    }
    case 'research': {
      if (payload.cancel) return null;
      const researchId = payload.researchId ?? payload.id ?? payload.type;
      if (typeof researchId !== 'string' || !researchId) return { code: 'UNKNOWN_TYPE' };
      return getCampaignResearchFailureReason(sim, team, researchId);
    }
    case 'usePower': {
      const powerId = payload.powerId ?? payload.id ?? payload.type;
      if (typeof powerId !== 'string' || !powerId) return { code: 'UNKNOWN_TYPE' };
      return getCampaignPowerFailureReason(sim, team, powerId);
    }
    case 'chooseDoctrine': {
      const doctrineId = payload.doctrineId ?? payload.id;
      if (typeof doctrineId !== 'string' || !doctrineId) return { code: 'UNKNOWN_TYPE' };
      return getCampaignDoctrineFailureReason(sim, team, doctrineId);
    }
    case 'setDirective': {
      const edictId = payload.edictId ?? payload.directiveId ?? payload.id;
      if (typeof edictId !== 'string' || !edictId) return { code: 'UNKNOWN_TYPE' };
      return getCampaignDirectiveFailureReason(sim, team, edictId);
    }
    case 'packYard': {
      const bId = payload.buildingId ?? payload.id;
      const b = typeof bId === 'number' ? sim?.buildingById?.get(bId) : undefined;
      if (b?.packing) return null;
      return getCampaignPackYardFailureReason(sim, team);
    }
    case 'upgradeYard': {
      const bId = payload.buildingId ?? payload.id;
      const yard = findYardForUpgradeCheck(sim ?? {}, team, typeof bId === 'number' ? bId : null);
      const nextTier = Math.max(1, Math.min(4, Math.round(yard?.yardTier || 1))) + 1;
      return getCampaignYardUpgradeFailureReason(sim, team, nextTier);
    }
    case 'upgradeFacility': {
      const bId = payload.buildingId ?? payload.id;
      const b = typeof bId === 'number' ? sim?.buildingById?.get(bId) : undefined;
      if (!b || (b.type !== 'refinery' && b.type !== 'extractor')) return null;
      const nextTier = Math.max(1, Math.min(3, Math.round(b.yardTier || 1))) + 1;
      return getCampaignFacilityUpgradeFailureReason(sim, team, b.type, nextTier);
    }
    case 'upgradeSilo': {
      const bId = payload.buildingId ?? payload.id;
      const b = typeof bId === 'number' ? sim?.buildingById?.get(bId) : undefined;
      if (!b || (b.type !== 'silo' && b.type !== 'alloysilo')) return null;
      return getCampaignSiloUpgradeFailureReason(sim, team, b.type);
    }
    case 'morphUnit': {
      const morphType = payload.morphType ?? payload.targetType ?? payload.type;
      if (typeof morphType !== 'string' || !morphType) return { code: 'UNKNOWN_TYPE' };
      const rawIds = payload.unitIds ?? payload.ids ?? payload.unitId ?? payload.id;
      const arr = Array.isArray(rawIds) ? rawIds : rawIds != null ? [rawIds] : [];
      let anyMatchedSource = false;
      let lastFailure: CommandFailure | null = null;
      for (let i = 0; i < arr.length; i++) {
        const id = arr[i];
        const u = typeof id === 'number' ? sim?.unitById?.get(id) : undefined;
        if (!u || (u.hp ?? 0) <= 0 || u.team !== team || !u.type) continue;
        anyMatchedSource = true;
        const fail = getCampaignMorphFailureReason(sim, team, u.type, morphType);
        if (fail === null) return null;
        lastFailure = fail;
      }
      if (anyMatchedSource) return lastFailure;
      const inferredSource = morphType === 'purge' ? 'droid' : 'tank';
      return getCampaignMorphFailureReason(sim, team, inferredSource, morphType);
    }
    case 'packFacility': {
      const bId = payload.buildingId ?? payload.id;
      const b = typeof bId === 'number' ? sim?.buildingById?.get(bId) : undefined;
      if (!b || !b.type) return getCampaignPackFacilityFailureReason(sim, team, 'factory');
      return getCampaignPackFacilityFailureReason(sim, team, b.type);
    }
    case 'launchpadAction': {
      return policy.allowedBuildings.has('launchpad') ? null : { code: 'UNKNOWN_TYPE' };
    }
    case 'advanceWonder': {
      return policy.allowedBuildings.has('wonder') ? null : { code: 'UNKNOWN_TYPE' };
    }
    default:
      return null;
  }
}

// ============================================================================
// Pure HUD View-Model & Tooltip-Safe Description Helpers
// ============================================================================

/** Builds the pure HUD visibility view-model for a given chapter roster policy (or unrestricted skirmish when `null`). */
export function buildChapterRosterHudView(
  policy: CampaignChapterRosterPolicy | null,
  options: { factionId?: string | null; wondersDisabled?: boolean } = {}
): CampaignHudRosterView {
  const factionId = policy?.commandId ?? options.factionId ?? 'ironbloom';
  const wondersDisabled = Boolean(options.wondersDisabled);

  if (!policy) {
    const structures = BUILDING_ORDER.filter((id) => {
      if (id === 'wonder' && wondersDisabled) return false;
      const def = resolveBuildingDef(id, factionId);
      return Boolean(def && def.buildable !== false && isAllowedForFaction(def, factionId));
    });
    const droids = UNIT_ORDER.filter((id) => {
      const def = resolveUnitDef(id, factionId);
      return Boolean(def && def.category === 'droid' && isAllowedForFaction(def, factionId));
    });
    const vehicles = UNIT_ORDER.filter((id) => {
      const def = resolveUnitDef(id, factionId);
      return Boolean(def && def.category === 'vehicle' && isAllowedForFaction(def, factionId));
    });
    const research = RESEARCH_ORDER.filter((id) => isAllowedForFaction(resolveResearchDef(id, factionId), factionId));
    const hotkeys = new Set<string>([
      'home',
      'harv',
      'techTree',
      'packYard',
      'power:emp_shockwave',
      'power:recon_sweep',
      'power:catalyst_strike',
    ]);
    if (factionId === 'chitin') {
      hotkeys.add('morphDroid');
      hotkeys.add('morphTank');
    }
    if (factionId === 'rustborn') {
      hotkeys.add('packFacility');
    }
    return {
      restricted: false,
      key: `unrestricted:${factionId}:${wondersDisabled ? 'nowonder' : 'wonder'}`,
      commandId: null,
      missionIndex: null,
      hasAnyProduction: true,
      hasHiddenFuturePlans: false,
      visibleTabs: CAMPAIGN_TAB_ORDER,
      hiddenTabs: [],
      itemsByTab: { structures, droids, vehicles, research },
      countsByTab: {
        structures: structures.length,
        droids: droids.length,
        vehicles: vehicles.length,
        research: research.length,
      },
      visiblePowers: CAMPAIGN_POWER_ORDER,
      hiddenPowers: [],
      activeHotkeys: hotkeys,
      allowedDoctrines: [],
      allowedDirectives: [...CAMPAIGN_DIRECTIVE_ORDER],
      maxYardTier: 4,
      maxFacilityTier: 3,
      maxSiloTier: 2,
      canPackYard: true,
      packableFacilities: factionId === 'rustborn' ? ['factory', 'droidbay'] : [],
      allowedChitinMorphs:
        factionId === 'chitin' ? { droid: ['purge'], tank: ['siege', 'railgun'] } : { droid: [], tank: [] },
      showTechTreeButton: true,
      showHomeButton: true,
      showHarvButton: true,
      showSalvButton: true,
      showMarketBar: true,
      showSidebarFooter: true,
      fieldOnlyCoreObjective: false,
    };
  }

  const structures = BUILDING_ORDER.filter((id) => {
    if (id === 'wonder' && wondersDisabled) return false;
    return policy.allowedBuildableBuildings.has(id);
  });
  const droids = UNIT_ORDER.filter((id) => policy.allowedTrainableUnits.has(id) && UNITS[id]?.category === 'droid');
  const vehicles = UNIT_ORDER.filter((id) => policy.allowedTrainableUnits.has(id) && UNITS[id]?.category === 'vehicle');
  const research = RESEARCH_ORDER.filter((id) => policy.allowedResearch.has(id));

  const itemsByTab: Record<CampaignProductionTabId, readonly string[]> = {
    structures,
    droids,
    vehicles,
    research,
  };
  const visibleTabs = CAMPAIGN_TAB_ORDER.filter((tab) => itemsByTab[tab].length > 0);
  const hiddenTabs = CAMPAIGN_TAB_ORDER.filter((tab) => itemsByTab[tab].length === 0);
  const visiblePowers = CAMPAIGN_POWER_ORDER.filter((id) => policy.allowedPowers.has(id));
  const hiddenPowers = CAMPAIGN_POWER_ORDER.filter((id) => !policy.allowedPowers.has(id));

  const showHomeButton = policy.allowedBuildings.has('yard');
  const showHarvButton = policy.allowedBuildings.has('refinery') || policy.allowedTrainableUnits.has('harvester');
  const showSalvButton = policy.allowedTrainableUnits.has('salvager');
  const showTechTreeButton = policy.hasAnyProduction && !policy.hasHiddenFuturePlans;

  const activeHotkeys = new Set<string>();
  if (showHomeButton) activeHotkeys.add('home');
  if (showHarvButton) activeHotkeys.add('harv');
  if (showSalvButton) activeHotkeys.add('salv');
  if (showTechTreeButton) activeHotkeys.add('techTree');
  if (policy.canPackYard) activeHotkeys.add('packYard');
  if (policy.packableFacilities.size > 0) activeHotkeys.add('packFacility');
  if (policy.allowedChitinMorphs.droid.length > 0) activeHotkeys.add('morphDroid');
  if (policy.allowedChitinMorphs.tank.length > 0) activeHotkeys.add('morphTank');
  for (const p of visiblePowers) activeHotkeys.add(`power:${p}`);

  return {
    restricted: true,
    key: `${policy.key}:${wondersDisabled ? 'nowonder' : 'wonder'}`,
    commandId: policy.commandId,
    missionIndex: policy.missionIndex,
    hasAnyProduction: visibleTabs.length > 0,
    hasHiddenFuturePlans: policy.hasHiddenFuturePlans,
    visibleTabs,
    hiddenTabs,
    itemsByTab,
    countsByTab: {
      structures: structures.length,
      droids: droids.length,
      vehicles: vehicles.length,
      research: research.length,
    },
    visiblePowers,
    hiddenPowers,
    activeHotkeys,
    allowedDoctrines: [...policy.allowedDoctrines],
    allowedDirectives: CAMPAIGN_DIRECTIVE_ORDER.filter((id) => policy.allowedDirectives.has(id)),
    maxYardTier: policy.maxYardTier,
    maxFacilityTier: policy.maxFacilityTier,
    maxSiloTier: policy.maxSiloTier,
    canPackYard: policy.canPackYard,
    packableFacilities: [...policy.packableFacilities],
    allowedChitinMorphs: policy.allowedChitinMorphs,
    showTechTreeButton,
    showHomeButton,
    showHarvButton,
    showSalvButton,
    showMarketBar: visibleTabs.length > 0,
    showSidebarFooter: structures.length > 0,
    fieldOnlyCoreObjective: policy.fieldOnlyCoreObjective,
  };
}

/** Returns the HUD visibility view-model for `(sim, team)` (unrestricted when no chapter roster is attached). */
export function getCampaignHudRosterView(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  factionId?: string | null
): CampaignHudRosterView {
  const policy = getCampaignChapterRosterForTeam(sim, team);
  const resolvedFaction = factionId || sim?.teams?.[team]?.faction || policy?.commandId || 'ironbloom';
  return buildChapterRosterHudView(policy, {
    factionId: resolvedFaction,
    wondersDisabled: sim?.mutators?.wonders === false && !policy?.allowedBuildableBuildings.has('wonder'),
  });
}

export interface CampaignTooltipNameResolver {
  readonly getBuildingName: (id: string) => string;
  readonly getUnitName: (id: string) => string;
  readonly getResearchName: (id: string) => string;
  readonly getPowerName: (id: string) => string;
  readonly getYardTierName: (tier: number) => string;
  readonly getAllUnearnedTerms?: () => readonly string[];
}

function joinNaturalList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function stripUnearnedSentences(text: string, forbiddenTerms: readonly string[]): string {
  if (!text || forbiddenTerms.length === 0) return text;
  const needles = forbiddenTerms
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 3)
    .sort((a, b) => b.length - a.length);
  if (needles.length === 0) return text;

  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept: string[] = [];
  for (let i = 0; i < sentences.length; i++) {
    const seg = sentences[i];
    const lower = seg.toLowerCase();
    let leaks = false;
    for (let j = 0; j < needles.length; j++) {
      if (lower.includes(needles[j])) {
        leaks = true;
        break;
      }
    }
    if (!leaks) kept.push(seg);
  }
  return kept.join(' ').trim();
}

/**
 * Formats a tooltip/inspector description for an earned campaign item so it NEVER reveals
 * unearned future unit, building, research, power, or Yard-tier names while keeping ordinary
 * capabilities clear and accurate for the current chapter.
 */
export function formatCampaignSafeDescription(
  policy: CampaignChapterRosterPolicy | null,
  kind: 'building' | 'unit' | 'research' | 'power' | string,
  defId: string,
  rawDesc: string,
  names: CampaignTooltipNameResolver
): string {
  if (!policy || !policy.hasHiddenFuturePlans) return rawDesc;

  if (kind === 'building') {
    if (defId === 'droidbay') {
      const earned = UNIT_ORDER.filter(
        (id) => policy.allowedTrainableUnits.has(id) && UNITS[id]?.category === 'droid'
      ).map((id) => names.getUnitName(id));
      return earned.length > 0 ? `Assembles ${joinNaturalList(earned)}.` : 'Infantry assembly facility.';
    }
    if (defId === 'factory') {
      const earned = UNIT_ORDER.filter(
        (id) =>
          policy.allowedTrainableUnits.has(id) &&
          UNITS[id]?.category === 'vehicle' &&
          (UNITS[id]?.trainedAt || 'factory') === 'factory'
      ).map((id) => names.getUnitName(id));
      return earned.length > 0 ? `Assembles ${joinNaturalList(earned)}.` : 'Vehicle production facility.';
    }
    if (defId === 'helipad') {
      const earned = UNIT_ORDER.filter(
        (id) => policy.allowedTrainableUnits.has(id) && UNITS[id]?.trainedAt === 'helipad'
      ).map((id) => names.getUnitName(id));
      return earned.length > 0 ? `Flight deck for ${joinNaturalList(earned)}.` : 'Aircraft flight deck.';
    }
    if (defId === 'yard') {
      const parts = [
        'Core command hub. Supplies +40 Power, +500 VTX cap, +600 Alloy cap, and projects a 22-tile base zone.',
      ];
      if (policy.maxYardTier > 1) {
        parts.push(`Upgradeable to ${names.getYardTierName(policy.maxYardTier)}.`);
      }
      if (policy.canPackYard) {
        parts.push(`Pack into ${names.getUnitName('mcv')} [U] to relocate.`);
      }
      return parts.join(' ');
    }
    if (defId === 'refinery') {
      const harvName = names.getUnitName('harvester');
      const upgradeClause = policy.maxFacilityTier >= 3 ? ', upgradable to T3' : '';
      return `Refines raw Vitrix into Credits (20/s base${upgradeClause}, +1500 VTX cap). Includes 1 free ${harvName}.`;
    }
    if (defId === 'extractor') {
      const salvName = names.getUnitName('salvager');
      const upgradeClause = policy.maxFacilityTier >= 3 ? ', upgradable to T3' : '';
      return `Smelts raw Scrap into Alloy (5/s base${upgradeClause}, +300 Alloy cap) and converts overflow VTX above 90% storage. Includes 1 free ${salvName}.`;
    }
    if (defId === 'wall') {
      const upgrades: string[] = [];
      if (policy.allowedResearch.has('upg_wall_t2')) upgrades.push(names.getResearchName('upg_wall_t2'));
      if (policy.allowedResearch.has('upg_wall_t3')) upgrades.push(names.getResearchName('upg_wall_t3'));
      const suffix = upgrades.length > 0 ? ` Upgrades to ${joinNaturalList(upgrades)}.` : '';
      return `Heavy perimeter barrier that shelters nearby defenders (-30% damage, +15% range).${suffix}`;
    }
    if (defId === 'radar') {
      const unlocks: string[] = [];
      if (policy.allowedPowers.has('recon_sweep')) unlocks.push(names.getPowerName('recon_sweep'));
      for (const id of BUILDING_ORDER) {
        if (policy.allowedBuildableBuildings.has(id) && BUILDINGS[id]?.prereq?.includes('radar')) {
          unlocks.push(names.getBuildingName(id));
        }
      }
      for (const id of UNIT_ORDER) {
        if (policy.allowedTrainableUnits.has(id) && UNITS[id]?.prereq?.includes('radar')) {
          unlocks.push(names.getUnitName(id));
        }
      }
      return unlocks.length > 0
        ? `Long-range sensor uplink unlocking ${joinNaturalList(unlocks)}.`
        : 'Long-range sensor and tactical uplink.';
    }
    if (defId === 'tech') {
      const unlocks: string[] = [];
      for (const id of BUILDING_ORDER) {
        if (policy.allowedBuildableBuildings.has(id) && BUILDINGS[id]?.prereq?.includes('tech')) {
          unlocks.push(names.getBuildingName(id));
        }
      }
      for (const id of UNIT_ORDER) {
        if (policy.allowedTrainableUnits.has(id) && UNITS[id]?.prereq?.includes('tech')) {
          unlocks.push(names.getUnitName(id));
        }
      }
      if (policy.allowedDoctrines.size > 0) unlocks.push('command doctrines');
      return unlocks.length > 0
        ? `Advanced research hub unlocking ${joinNaturalList(unlocks)}.`
        : 'Advanced research hub.';
    }
  }

  if (kind === 'research') {
    if (defId === 'upg_wall_t2' && !policy.allowedBuildings.has('wallturret')) {
      return `Upgrades all ${names.getBuildingName('wall')}s to Tier 2: +75% max HP and reactive armor (-20% incoming damage).`;
    }
    if (defId === 'upg_power_grid' && !policy.allowedBuildings.has('obelisk')) {
      return `+30% Power output on ${names.getBuildingName('yard')}s and ${names.getBuildingName('power')}s.`;
    }
  }

  // Belt-and-suspenders guard for every remaining building, unit, research, or power description.
  const forbidden: string[] = names.getAllUnearnedTerms ? [...names.getAllUnearnedTerms()] : [];
  if (forbidden.length === 0) {
    for (const id of BUILDING_ORDER) {
      if (!policy.allowedBuildings.has(id)) forbidden.push(names.getBuildingName(id));
    }
    for (const id of UNIT_ORDER) {
      if (!policy.allowedUnits.has(id)) forbidden.push(names.getUnitName(id));
    }
    for (const id of RESEARCH_ORDER) {
      if (!policy.allowedResearch.has(id)) forbidden.push(names.getResearchName(id));
    }
    for (const id of CAMPAIGN_POWER_ORDER) {
      if (!policy.allowedPowers.has(id)) forbidden.push(names.getPowerName(id));
    }
    for (let t = policy.maxYardTier + 1; t <= 4; t++) {
      forbidden.push(names.getYardTierName(t));
    }
  }
  return stripUnearnedSentences(rawDesc, forbidden);
}
