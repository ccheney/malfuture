// ============================================================================
// MALFUTURE — Live Entity Stats & Modifier Breakdown Calculator
// Mirrors exact simulation math (research, faction, veterancy, wall tier,
// strategy adjacency/directives/doctrines/auras, relics, hazards & debuffs)
// so clicking any unit or building shows real base -> boosted stats.
// ============================================================================

import {
  BUILDINGS,
  CHITIN_ACID_SURGE_HP_MULT,
  FACILITY_TIERS,
  FACTIONS,
  RESEARCH,
  SALVAGE_SMELTER_RATE,
  SILO_TIER2_UPGRADE,
  SMELTER_ALLOY_PER_SEC,
  SMELTER_VTX_PER_ALLOY,
  SMELTER_VTX_RESERVE_FRAC,
  UNITS,
  VETERANCY,
  YARD_TIERS,
  getDefDesc,
  getDefName,
  getDefShort,
  getFacilityPowerDelta,
  getRoleTagLabel,
  getVetRankName,
  getYardTierName,
  resolveBuildingDef,
  resolveUnitDef,
} from './config.js';
import { clamp } from '../engine/math.js';
import { coverFieldMultiplierAfterWall, getCoverDamageMultiplier } from './sim/combat.js';

/** "HIVE-TITAN" -> "Hive-Titan": card shorts read as names in chips such as the leviathan aura. */
function titleCaseShort(short: string): string {
  return short.toLowerCase().replaceAll(/(^|[\s-])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}
import type {
  BuildingDef,
  BuildingState,
  EntityInspectorData,
  EntityStatBadge,
  EntityStatRow,
  FactionDef,
  FactionId,
  MultiSelectionSummary,
  RelicTeamBonuses,
  SimulationLike,
  UnitDef,
  UnitState,
} from './types.js';

export type { EntityInspectorData, EntityStatBadge, EntityStatRow, MultiSelectionSummary };

export const STARSHIP_PHASE_LABELS: Record<string, string> = {
  liftoff: 'LIFTOFF',
  stage_sep: 'STAGE SEP',
  booster_return: 'BOOSTER RETURN',
  sat_deploy: 'DEPLOYING SATS',
  booster_catch: 'BOOSTER CATCH',
  ship_reentry: 'SHIP RE-ENTRY',
  ship_flip: 'FLIP & BURN',
  ship_catch: 'STARSHIP CATCH',
  restacking: 'RESTACKING',
};

type EntityLike = UnitState | BuildingState;

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Unit states a harvester or salvager is in while working its field. */
const HARVEST_STATES = new Set([
  'HARVEST',
  'HARVESTING',
  'SEEK_CRYSTAL',
  'SEEK_SCRAP',
  'RETURN_REFINERY',
  'RETURN_SMELTER',
  'UNLOADING',
  'UNLOAD_SCRAP',
]);

function formatSignedDelta(delta: number, decimals = 0, suffix = ''): string {
  const factor = decimals > 0 ? 10 ** decimals : 1;
  const rounded = Math.round(delta * factor) / factor;
  if (Math.abs(rounded) < (decimals > 0 ? 0.09 : 0.5)) return '';
  const sign = rounded > 0 ? '+' : '';
  const text = decimals > 0 ? rounded.toFixed(decimals).replace(/\.0$/, '') : String(Math.round(rounded));
  return `${sign}${text}${suffix}`;
}

function getCraterSpeedMult(sim: SimulationLike, u: EntityLike): number {
  if (!sim?.map?.craterDepth || !sim?.map?.worldToTile || ('flying' in u && u.flying)) return 1.0;
  const t = sim.map.worldToTile(u.x, u.z);
  const idx = t.tz * (sim.map.size || sim.map.width || 0) + t.tx;
  const depth = sim.map.craterDepth[idx] || 0;
  return depth > 0.12 ? clamp(1.0 - depth * 0.45, 0.52, 1.0) : 1.0;
}

function resolveRelicActiveEffects(relicBonuses: RelicTeamBonuses | null, factionId: FactionId | string): string[] {
  if (!relicBonuses || (relicBonuses.tier || 0) <= 0) return [];
  if (Array.isArray(relicBonuses.activeEffects) && relicBonuses.activeEffects.length > 0) {
    return relicBonuses.activeEffects;
  }
  const effects: string[] = [];
  const tier = relicBonuses.tier || 0;
  if (tier >= 1 || relicBonuses.industrialOverdrive) {
    effects.push('+20% VTX & Alloy Yield', '+15% Build Speed');
  }
  if (tier >= 2 || relicBonuses.apexProtocol) {
    const f = relicBonuses.faction || factionId || 'ironbloom';
    if (f === 'glassbone') effects.push('Prism & Rail Beams Chain +1 Target');
    else if (f === 'chitin') effects.push('2× Vitrix Regen · Death Sporelings');
    else if (f === 'aurelia') effects.push('+15% Armor · +1 Beam Chain');
    else if (f === 'rustborn') effects.push('+30% Salvage Yield · +1.2 Siege Splash');
    else effects.push('+20% Armor · +1.5 Siege Splash · Drop-Bunker');
  }
  if (tier >= 3 || relicBonuses.singularitySupercharge) {
    effects.push('+25% Defense DMG & ROF', '-40% Catalyst CD');
  }
  return effects;
}

/**
 * Computes full live inspector data for a single unit or building:
 * `{ name, role, description, maxHp, baseHp, hpDelta, stats, buffs }`.
 */
export function getEntityInspectorData(
  sim: SimulationLike | null | undefined,
  entity: EntityLike | null | undefined
): EntityInspectorData {
  if (!sim || !entity) {
    return { role: '', description: '', maxHp: 0, baseHp: 0, hpDelta: 0, stats: [], buffs: [] };
  }

  const team = entity.team ?? 0;
  const ts = sim.teams?.[team];
  const research = ts?.research instanceof Set ? ts.research : new Set(Array.isArray(ts?.research) ? ts.research : []);
  const factionId = ts?.faction || 'ironbloom';
  const faction: FactionDef =
    typeof sim.getFaction === 'function' ? sim.getFaction(team) : FACTIONS[factionId] || FACTIONS.ironbloom;

  const isBuilding = entity.kind === 'building' || Boolean(BUILDINGS[entity.type] && !UNITS[entity.type]);
  const buildingEntity = isBuilding ? (entity as BuildingState) : null;
  const unitEntity = !isBuilding ? (entity as UnitState) : null;
  const buildingDef: BuildingDef | undefined = isBuilding
    ? resolveBuildingDef(entity.type, factionId) || BUILDINGS[entity.type]
    : undefined;
  const unitDef: UnitDef | undefined = !isBuilding
    ? resolveUnitDef(entity.type, factionId) || UNITS[entity.type]
    : undefined;
  const def = buildingDef || unitDef;
  if (!def) {
    return {
      role: '',
      description: '',
      maxHp: entity.maxHp || 0,
      baseHp: entity.maxHp || 0,
      hpDelta: 0,
      stats: [],
      buffs: [],
    };
  }

  const relicBonuses = sim.relics?.getTeamBonuses?.(team) || null;
  const stratDir = sim.strategy?.getDirectiveBonuses?.(team) || null;
  const stratDoc = sim.strategy?.getDoctrineBonuses?.(team) || null;
  const stratAdj = buildingEntity ? sim.strategy?.getAdjacencyBonus?.(buildingEntity) || null : null;
  const leviAura = unitEntity ? sim.strategy?.getLeviathanAura?.(unitEntity) || null : null;
  const blueprintBuff = sim.strategy?.getBlueprintBuff?.(team) || null;
  const wonderBonus = sim.strategy?.getWonderBonuses?.(team) || null;
  const lockedDown = Boolean(buildingEntity && sim.strategy?.isBuildingLockedDown?.(buildingEntity));

  const buffs: EntityStatBadge[] = [];
  const stats: EntityStatRow[] = [];

  // Role tag
  let role = '';
  if (buildingEntity && buildingDef) {
    const tierTxt =
      entity.type === 'yard'
        ? `T${clamp(Math.round(buildingEntity.yardTier || 1), 1, 4)}`
        : entity.type === 'silo' || entity.type === 'alloysilo'
          ? `T${clamp(Math.round(buildingEntity.yardTier || 1), 1, 2)}`
          : `T${buildingDef.tier || 1}`;
    if (entity.type === 'yard') {
      const yTier = clamp(Math.round(buildingEntity.yardTier || 1), 1, 4) as 1 | 2 | 3 | 4;
      const tierName = getYardTierName(yTier, factionId);
      role = `${tierTxt} ${tierName}`;
    } else if (buildingDef.isWall) {
      const wTier = buildingEntity.wallTier || sim.getWallTier?.(team) || 1;
      role = `Fortification · T${wTier}`;
    } else if (buildingDef.trains) {
      role = `${tierTxt} Production`;
    } else if (entity.type === 'artillery') {
      role = `${tierTxt} Artillery Defense`;
    } else if (buildingDef.weapon) {
      role = `${tierTxt} Defense`;
    } else if (buildingDef.power > 0) {
      role = `${tierTxt} Power Grid`;
    } else {
      role = `${tierTxt} ${buildingDef.uiCategory ? buildingDef.uiCategory.replace(/^./, (c) => c.toUpperCase()) : getRoleTagLabel('structure', factionId)}`;
    }
  } else if (unitDef) {
    const moveTxt = unitDef.flying
      ? getRoleTagLabel('air', factionId)
      : unitDef.isLeviathan
        ? getRoleTagLabel('hero', factionId)
        : unitDef.maglev
          ? 'Maglev'
          : unitDef.category === 'droid'
            ? getRoleTagLabel('droid', factionId)
            : getRoleTagLabel('vehicle', factionId);
    role = `T${unitDef.tier || 1} ${moveTxt}`;
  }

  const acidSurgeActive = Boolean(
    (sim as { acidSurgeActive?: boolean }).acidSurgeActive ||
    (sim.disasters as { acidSurgeActive?: boolean } | null | undefined)?.acidSurgeActive
  );
  const chitinAcidSurgeBonus = !isBuilding && factionId === 'chitin' && acidSurgeActive;
  const chitinAcidSurgePct = Math.round((CHITIN_ACID_SURGE_HP_MULT - 1) * 100);

  // Max HP comparison vs base def
  const baseHp = Math.round(def.hp || entity.maxHp || 100);
  const maxHp = Math.round(entity.maxHp || baseHp);
  const hpDelta = maxHp - baseHp;
  if (hpDelta !== 0) {
    const sign = hpDelta > 0 ? '+' : '';
    const surgeNote = chitinAcidSurgeBonus ? `, incl. Acid Surge +${chitinAcidSurgePct}% HP` : '';
    stats.push({
      id: 'maxhp',
      label: 'MAX HP',
      value: `${maxHp}`,
      delta: `${sign}${hpDelta}`,
      state: hpDelta > 0 ? 'buff' : 'debuff',
      title: `Base ${baseHp} HP (${sign}${hpDelta} from active modifiers${surgeNote})`,
    });
  }

  // Personal Aegis Shield (units and non-dome Aurelia structures)
  const personalMaxShield =
    entity.type !== 'aegis_dome' ? Math.round(Number((entity as { maxShieldHp?: number }).maxShieldHp ?? 0)) : 0;
  if (personalMaxShield > 0) {
    const personalCurShield = Math.max(0, Math.round(Number((entity as { shieldHp?: number }).shieldHp ?? 0)));
    stats.push({
      id: 'shield',
      label: 'SHIELD',
      value: `${personalCurShield}/${personalMaxShield}`,
      delta: '',
      state: personalCurShield > 0 ? 'buff' : 'debuff',
      title: `Personal Aegis Shield (${personalCurShield} / ${personalMaxShield})`,
    });
  }

  // Faction passive modifiers applicable to this entity
  const facNotes: string[] = [];
  const entityHpMult = isBuilding ? (faction.buildingHpMult ?? faction.hpMult ?? 1) : (faction.hpMult ?? 1);
  if (entityHpMult !== 1)
    facNotes.push(`${Math.round((entityHpMult - 1) * 100) > 0 ? '+' : ''}${Math.round((entityHpMult - 1) * 100)}% HP`);
  if (isBuilding && entity.type === 'aegis_dome' && (faction.buildingShieldMult ?? 1) !== 1) {
    const pct = Math.round(((faction.buildingShieldMult ?? 1) - 1) * 100);
    facNotes.push(`${pct > 0 ? '+' : ''}${pct}% Shield`);
  }
  if ((faction.damageMult ?? 1) !== 1 && (def.weapon || entity.weapon)) {
    const pct = Math.round((faction.damageMult - 1) * 100);
    facNotes.push(`${pct > 0 ? '+' : ''}${pct}% DMG`);
  }
  if (!isBuilding && (faction.speedMult ?? 1) !== 1) {
    const pct = Math.round((faction.speedMult - 1) * 100);
    facNotes.push(`${pct > 0 ? '+' : ''}${pct}% SPD`);
  }
  if (buildingDef && buildingDef.power > 0 && (faction.powerOutputMult ?? 1) !== 1) {
    const pct = Math.round(((faction.powerOutputMult ?? 1) - 1) * 100);
    facNotes.push(`${pct > 0 ? '+' : ''}${pct}% Power`);
  }
  if (buildingDef && (buildingDef.trains || entity.type === 'yard') && (faction.buildSpeedMult ?? 1) !== 1) {
    const pct = Math.round((faction.buildSpeedMult - 1) * 100);
    facNotes.push(`${pct > 0 ? '+' : ''}${pct}% Prod`);
  }
  if (faction.vitrixImmune && !isBuilding) facNotes.push('Vitrix Immune');
  if (facNotes.length > 0) {
    buffs.push({
      label: `${faction.shortName || faction.name}: ${facNotes.join(' · ')}`,
      kind: 'trait',
      title: faction.tagline || faction.name,
    });
  }

  // Research chips applicable to this entity
  if (!isBuilding && entity.type !== 'harvester' && entity.type !== 'salvager' && research.has('upg_armor_hp')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_armor_hp, factionId)} +20% HP`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_armor_hp, factionId),
    });
  }
  if ((def.weapon || entity.weapon) && research.has('upg_voltaic_ammo')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_voltaic_ammo, factionId)} +25% DMG`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_voltaic_ammo, factionId),
    });
  }
  if ((def.weapon || entity.weapon) && research.has('upg_ai_telemetry')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_ai_telemetry, factionId)} +20% ROF`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_ai_telemetry, factionId),
    });
  }
  if (research.has('upg_sensors')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_sensors, factionId)} +3 Sight`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_sensors, factionId),
    });
  }
  if (research.has('upg_sat_optics')) {
    const extra = def.weapon || entity.weapon ? ' / +20% RNG' : '';
    buffs.push({
      label: `${getDefShort(RESEARCH.upg_sat_optics, factionId)} +4 Sight${extra}`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_sat_optics, factionId),
    });
  }
  if (unitEntity && unitEntity.category === 'droid' && !faction.vitrixImmune && research.has('upg_rad_shield')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_rad_shield, factionId)} +75%`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_rad_shield, factionId),
    });
  }
  if (!isBuilding && (entity.type === 'harvester' || entity.type === 'salvager') && research.has('upg_harv_boost')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_harv_boost, factionId)} +35% · +15 Cap`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_harv_boost, factionId),
    });
  }
  if (isBuilding && entity.type === 'refinery' && research.has('upg_crystal_cracking')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_crystal_cracking, factionId)} +25% Cap · +15% Purity`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_crystal_cracking, factionId),
    });
  }
  if (isBuilding && entity.type === 'extractor' && research.has('upg_scrap_smelting')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_scrap_smelting, factionId)} +25% Cap · +15% Yield`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_scrap_smelting, factionId),
    });
  }
  if (
    (entity.type === 'refinery' ||
      entity.type === 'extractor' ||
      entity.type === 'harvester' ||
      entity.type === 'salvager') &&
    research.has('upg_logistics_net')
  ) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_logistics_net, factionId)} -35% Unload · +50% Hopper`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_logistics_net, factionId),
    });
  }
  if (
    buildingDef &&
    buildingDef.power > 0 &&
    (entity.type === 'yard' || entity.type === 'power') &&
    research.has('upg_power_grid')
  ) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_power_grid, factionId)} +30% Power`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_power_grid, factionId),
    });
  }
  if (isBuilding && entity.type === 'obelisk' && research.has('upg_power_grid')) {
    buffs.push({
      label: `${getDefShort(RESEARCH.upg_power_grid, factionId)} +20% ${getDefShort(BUILDINGS.obelisk, factionId)} ROF`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_power_grid, factionId),
    });
  }
  if ((entity.type === 'hive' || entity.type === 'swarmer') && research.has('upg_swarm_ai')) {
    buffs.push({
      label: `${getDefName(RESEARCH.upg_swarm_ai, factionId)} +6 Drones · +30% Spd`,
      kind: 'buff',
      title: getDefDesc(RESEARCH.upg_swarm_ai, factionId),
    });
  }
  if (unitEntity && (unitEntity.selfRepairDronesMax ?? 0) > 0) {
    const curD = unitEntity.selfRepairDrones ?? unitEntity.selfRepairDronesMax ?? 0;
    const maxD = unitEntity.selfRepairDronesMax ?? curD;
    if (curD <= 0) {
      buffs.push({
        label: `Repair Drones 0/${maxD} · Offline`,
        kind: 'debuff',
        title: 'All onboard self-repair micro-drones have been destroyed.',
      });
    } else {
      buffs.push({
        label: `Repair Drones ${curD}/${maxD}${unitEntity.selfRepairActive ? ' · Active' : ''}`,
        kind: unitEntity.selfRepairActive ? 'buff' : 'trait',
        ...(unitEntity.selfRepairActive ? { tone: 'repair' as const } : {}),
        title: 'Destroyable size-scaled micro-drones that slowly repair this unit out of combat.',
      });
    }
  }
  if (buildingEntity && buildingDef?.isWall) {
    const wTier = buildingEntity.wallTier || 1;
    if (wTier >= 3)
      buffs.push({
        label: `${getDefName(RESEARCH.upg_wall_t3, factionId)} T3 (+160% HP · -32% DMG · +14/s)`,
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_wall_t3, factionId),
      });
    else if (wTier === 2)
      buffs.push({
        label: `${getDefName(RESEARCH.upg_wall_t2, factionId)} T2 (+75% HP · -20% DMG)`,
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_wall_t2, factionId),
      });
  }

  // Weapon / Combat stats
  const baseW = def.weapon || entity.weapon;
  const curW = entity.weapon || def.weapon;
  if (baseW && curW) {
    const salvoCount = curW.salvoCount || 1;
    const vetDmgMult = unitEntity ? VETERANCY[unitEntity.vetRank || 0]?.dmgMult || 1.0 : 1.0;
    const ammoMult = research.has('upg_voltaic_ammo') ? 1.25 : 1.0;
    const relicDefDmgMult = isBuilding ? (relicBonuses?.defenseDamageMult ?? 1.0) : 1.0;
    const docDmgMult = stratDoc?.damageMult ?? 1.0;
    const leviDmgMult = leviAura?.damageMult ?? 1.0;
    const bpDmgMult = blueprintBuff?.damageMult ?? 1.0;
    const wonderDmgMult = unitEntity ? (wonderBonus?.damageMult ?? 1.0) : 1.0;
    const scrapDmgMult = unitEntity && (unitEntity.scrapTier ?? 0) >= 2 ? 1.25 : 1.0;
    const hazAccMult = unitEntity
      ? (sim.hazards?.getAccuracyMult?.(unitEntity) ?? (unitEntity.inSteamCloud ? 0.55 : 1.0))
      : 1.0;
    const dmgMult =
      (faction.damageMult ?? 1.0) *
      ammoMult *
      vetDmgMult *
      relicDefDmgMult *
      docDmgMult *
      leviDmgMult *
      bpDmgMult *
      wonderDmgMult *
      scrapDmgMult *
      hazAccMult;

    const effShotDmg = Math.round(curW.damage * dmgMult);
    const baseShotDmg = Math.round(baseW.damage);
    const dmgDelta = effShotDmg - baseShotDmg;
    const shotLabel = salvoCount > 1 ? `${effShotDmg}×${salvoCount}` : `${effShotDmg}`;
    stats.push({
      id: 'dmg',
      label: 'DMG',
      value: shotLabel,
      delta: salvoCount > 1 ? formatSignedDelta(dmgDelta * salvoCount, 0) : formatSignedDelta(dmgDelta, 0),
      state: dmgDelta > 0 ? 'buff' : dmgDelta < 0 ? 'debuff' : 'normal',
      title: `Base ${baseShotDmg}${salvoCount > 1 ? `×${salvoCount}` : ''} per salvo (${Math.round(dmgMult * 100)}% dmg mult)`,
    });
    if (hazAccMult < 0.99) {
      buffs.push({ label: 'Steam Cloud (-45% DMG)', kind: 'debuff' });
    }

    const obeliskRateMult = isBuilding && entity.type === 'obelisk' && research.has('upg_power_grid') ? 1.2 : 1.0;
    const aiRateMult = research.has('upg_ai_telemetry') ? 1.2 : 1.0;
    const relicDefRateMult = isBuilding ? (relicBonuses?.defenseFireRateMult ?? 1.0) : 1.0;
    const scrapRateMult = unitEntity && (unitEntity.scrapTier ?? 0) >= 1 ? 1.15 : 1.0;
    const stratRateMult = (stratDir?.rofMult ?? 1.0) * (stratAdj?.bastionFireRateMult ?? 1.0);
    const totalRateMult = obeliskRateMult * aiRateMult * relicDefRateMult * scrapRateMult * stratRateMult;
    const effCd = Math.max(0.05, (curW.cooldown || 1) / totalRateMult);
    const hasSwarmUpgrade = research.has('upg_swarm_ai');
    const baseSortie =
      (typeof entity.droneSortieSize === 'number' && entity.droneSortieSize > 0 ? entity.droneSortieSize : 0) ||
      (isBuilding ? 18 : 24);
    const swarmSalvoScale = curW.projectile === 'swarm' && hasSwarmUpgrade ? (baseSortie + 6) / baseSortie : 1.0;
    const isEmpOffline = (entity.empTimer || 0) > 1.5;
    const empRateMult = isEmpOffline ? 0 : (entity.empTimer || 0) > 0 ? 0.35 : 1.0;
    const powerRateMult =
      isBuilding && (buildingEntity?.poweredOff || (buildingEntity?.requiresPower && ts?.lowPower))
        ? buildingEntity?.poweredOff
          ? 0
          : 0.5
        : 1.0;
    const effDps =
      empRateMult === 0 || powerRateMult === 0
        ? 0
        : round1(((effShotDmg * salvoCount * swarmSalvoScale) / effCd) * empRateMult * powerRateMult);
    const baseDps = round1((baseShotDmg * (baseW.salvoCount || 1)) / Math.max(0.05, baseW.cooldown || 1));
    const dpsDelta = effDps - baseDps;
    stats.push({
      id: 'dps',
      label: 'DPS',
      value: `${effDps}/s`,
      delta: formatSignedDelta(dpsDelta, 1),
      state: dpsDelta > 0.15 ? 'buff' : dpsDelta < -0.15 ? 'debuff' : 'normal',
      title: `Fire rate ${(1 / effCd).toFixed(2)}/s (base DPS ${baseDps}/s)`,
    });

    const docRangeMult = stratDoc?.rangeMult ?? 1.0;
    const behindWall = unitEntity ? Boolean(sim.isUnitBehindFriendlyWall?.(unitEntity)) : false;
    const anchoredRangeMult = unitEntity?.anchored ? 1.35 : 1.0;
    const disasterRangeMult = curW.projectile === 'swarm' ? (sim.disasters?.getSortieRangeMult?.(entity) ?? 1.0) : 1.0;
    const effRange = round1(
      curW.range *
        (research.has('upg_sat_optics') ? 1.2 : 1.0) *
        docRangeMult *
        (behindWall ? 1.15 : 1.0) *
        anchoredRangeMult *
        disasterRangeMult
    );
    const baseRange = round1(baseW.range);
    const rngDelta = effRange - baseRange;
    const minRange = round1(
      Number((curW as { minRange?: number }).minRange ?? (baseW as { minRange?: number }).minRange ?? 0)
    );
    stats.push({
      id: 'range',
      label: 'RANGE',
      value: minRange > 0 ? `${minRange}–${effRange}u` : `${effRange}u`,
      delta: formatSignedDelta(rngDelta, 1),
      state: rngDelta > 0.15 ? 'buff' : rngDelta < -0.15 ? 'debuff' : 'normal',
      title:
        minRange > 0
          ? `Weapon range ${minRange}u–${effRange}u (min blind spot ${minRange}u; base max ${baseRange}u)`
          : `Weapon range in world units (base ${baseRange}u)`,
    });

    // Concise weapon trait tags
    if (minRange > 0) {
      buffs.push({
        label: `Min Range ${minRange}u`,
        kind: 'trait',
        title: `Cannot engage targets closer than ${minRange}u`,
      });
    }
    if (curW.canHitAir) buffs.push({ label: 'Anti-Air', kind: 'trait', title: 'Can engage airborne Gunships' });
    if ((curW.bonusVsVehicle || 1) > 1) {
      buffs.push({ label: `+${Math.round(((curW.bonusVsVehicle ?? 1) - 1) * 100)}% vs Armor`, kind: 'trait' });
    }
    const bonusVsSiege = Number(
      (curW as { bonusVsSiege?: number }).bonusVsSiege ?? (baseW as { bonusVsSiege?: number }).bonusVsSiege ?? 1
    );
    if (bonusVsSiege > 1) {
      buffs.push({
        label: `×${Number(bonusVsSiege.toFixed(2))} vs Siege`,
        kind: 'trait',
        title: `+${Math.round((bonusVsSiege - 1) * 100)}% vs Siege Striders, Rail-Tanks & Swarmers`,
      });
    }
    if ((curW.bonusVsBuilding || 1) > 1) {
      buffs.push({ label: `+${Math.round(((curW.bonusVsBuilding ?? 1) - 1) * 100)}% vs Bldgs`, kind: 'trait' });
    }
    if ((curW.bonusVsAir || 1) > 1) {
      buffs.push({ label: `+${Math.round(((curW.bonusVsAir ?? 1) - 1) * 100)}% vs Air`, kind: 'trait' });
    }
    if ((curW.bonusVsDroid || 1) > 1) {
      buffs.push({ label: `+${Math.round(((curW.bonusVsDroid ?? 1) - 1) * 100)}% vs Droids`, kind: 'trait' });
    }
    if ((curW.splash || 0) > 0 && entity.type !== 'emptower') {
      const siegeSplash = unitEntity?.type === 'siege' ? (relicBonuses?.siegeSplashBonus ?? 0) : 0;
      const swarmSplashMult = curW.projectile === 'swarm' && hasSwarmUpgrade ? 1.3 : 1.0;
      const effSplash = round1((curW.splash + siegeSplash) * swarmSplashMult);
      buffs.push({ label: `Splash ${effSplash}u`, kind: 'trait' });
    }
    if (curW.empDuration) {
      buffs.push({ label: `EMP Stun ${curW.empDuration}s`, kind: 'trait' });
    }
    if (curW.interceptsSwarms) {
      buffs.push({ label: 'Intercepts Swarms', kind: 'trait' });
    }
    if ((curW.prismSplitCount ?? 0) > 0) {
      buffs.push({ label: `Prism Split ×${curW.prismSplitCount}`, kind: 'trait' });
    }
    if (curW.piercingLine) {
      buffs.push({ label: 'Line-Piercing', kind: 'trait' });
    }
    if ((curW.corrosiveStacks ?? 0) > 0) {
      buffs.push({ label: `Corrosive ×${curW.corrosiveStacks}`, kind: 'trait' });
    }
    if (curW.fireOnMove) {
      buffs.push({ label: 'Fire on Move', kind: 'trait' });
    }
    if ((curW.burnDps ?? 0) > 0) {
      buffs.push({ label: `Incendiary ${curW.burnDps}/s`, kind: 'trait' });
    }
  }

  // Movement Speed (units)
  if (unitEntity && unitDef?.speed) {
    const baseSpeed = unitDef.speed;
    const empMult = (unitEntity.empTimer || 0) > 0 ? 0.35 : 1.0;
    const craterMult = getCraterSpeedMult(sim, unitEntity);
    const disMult = sim.disasters?.getUnitSpeedMult?.(unitEntity) ?? 1.0;
    const terMult = sim.hazards?.getTerrainSpeedMult?.(unitEntity) ?? 1.0;
    const docSpdMult = stratDoc?.speedMult ?? 1.0;
    const dirSpdMult = stratDir?.speedMult ?? 1.0;
    const harpoonMult = (unitEntity.harpoonedTimer ?? 0) > 0 ? 0.4 : 1.0;
    const anchorMult = unitEntity.anchored || (unitEntity.morphProgress ?? 0) > 0 ? 0 : 1.0;
    const curBase = unitEntity.speed ?? baseSpeed * (faction.speedMult ?? 1.0);
    const effSpeed = round1(
      curBase * empMult * craterMult * disMult * terMult * docSpdMult * dirSpdMult * harpoonMult * anchorMult
    );
    const spdDelta = effSpeed - baseSpeed;
    stats.push({
      id: 'speed',
      label: 'SPEED',
      value: `${effSpeed}`,
      delta: formatSignedDelta(spdDelta, 1),
      state: spdDelta > 0.15 ? 'buff' : spdDelta < -0.15 ? 'debuff' : 'normal',
      title: `Move speed u/s (base ${baseSpeed})`,
    });

    if (unitEntity.hasRelicId) {
      buffs.push({
        label: 'Relic Carrier (-35% SPD)',
        kind: 'debuff',
        title: 'Carrying a Singularity Core slows movement & reveals position',
      });
    }
    if (terMult < 0.99) {
      buffs.push({ label: `Terrain Slow (-${Math.round((1 - terMult) * 100)}% SPD)`, kind: 'debuff' });
    }
    if (craterMult < 0.95) {
      buffs.push({ label: `Crater Roughness (-${Math.round((1 - craterMult) * 100)}% SPD)`, kind: 'debuff' });
    }
    if (disMult < 0.99) {
      buffs.push({ label: `Ion Turbulence (-${Math.round((1 - disMult) * 100)}% SPD)`, kind: 'debuff' });
    }
  }

  // Armor / Damage Reduction
  let incomingMult = 1.0;
  if (buildingEntity && buildingDef) {
    if (buildingDef.isWall) {
      const tier = buildingEntity.wallTier || 1;
      incomingMult *= 0.7 * (tier >= 3 ? 0.68 : tier === 2 ? 0.8 : 1.0);
    }
    if (lockedDown) {
      incomingMult *= 0.4;
      buffs.push({ label: 'Compound Lockdown (-60% DMG)', kind: 'buff', tone: 'cover' });
    }
    if ((stratAdj?.bastionArmorMult ?? 1.0) > 1.0) {
      incomingMult /= stratAdj?.bastionArmorMult ?? 1.0;
    }
  } else if (unitEntity) {
    if (sim.isUnitBehindFriendlyWall?.(unitEntity)) {
      incomingMult *= 0.7;
      buffs.push({ label: 'Wall Cover (-30% DMG · +15% RNG)', kind: 'buff', tone: 'cover' });
    }
    const coverMult = sim.getCoverDamageMultiplier
      ? sim.getCoverDamageMultiplier(unitEntity)
      : getCoverDamageMultiplier(sim as Parameters<typeof getCoverDamageMultiplier>[0], unitEntity);
    if (coverMult < 0.999) {
      // Does not stack with wall cover: the stronger of the two applies
      incomingMult *= coverFieldMultiplierAfterWall(coverMult, Boolean(sim.isUnitBehindFriendlyWall?.(unitEntity)));
      const coverDrPct = Math.round((1 - coverMult) * 100);
      buffs.push({ label: `Cover Field (-${coverDrPct}% DMG, all but radiation · not with Wall Cover)`, kind: 'buff' });
    }
    if ((relicBonuses?.armorMult ?? 1.0) > 1.0) incomingMult /= relicBonuses?.armorMult ?? 1.0;
    if ((stratDoc?.armorMult ?? 1.0) > 1.0) incomingMult /= stratDoc?.armorMult ?? 1.0;
    if ((leviAura?.armorMult ?? 1.0) > 1.0) {
      incomingMult /= leviAura?.armorMult ?? 1.0;
      buffs.push({
        label: `${titleCaseShort(getDefShort(UNITS.leviathan, factionId))} Aura (+15% DMG & Armor)`,
        kind: 'buff',
      });
    }
  }
  const drPct = Math.round((1 - incomingMult) * 100);
  if (drPct > 0) {
    stats.push({
      id: 'armor',
      label: 'ARMOR DR',
      value: `${drPct}%`,
      delta: '',
      state: 'buff',
      title: `Incoming damage reduced by ${drPct}%`,
    });
  }

  // Building Power & Production Speed & Storage
  if (buildingEntity && buildingDef) {
    if (buildingDef.power) {
      if (buildingEntity.poweredOff) {
        stats.push({
          id: 'power',
          label: 'POWER',
          value: 'OFF',
          delta: '',
          state: 'debuff',
          title: 'Manually powered down',
        });
        buffs.push({ label: 'Powered Off', kind: 'debuff', tone: 'power' });
      } else if (buildingDef.power > 0) {
        const gridMult =
          research.has('upg_power_grid') && (entity.type === 'yard' || entity.type === 'power') ? 1.3 : 1.0;
        const facPowMult = faction.powerOutputMult ?? 1.0;
        const adjPow = stratAdj?.powerBonus || 0;
        const yardTierBonus =
          entity.type === 'yard'
            ? YARD_TIERS?.[clamp(Math.round(buildingEntity.yardTier || 1), 1, 4)]?.powerBonus || 0
            : 0;
        const effPow = Math.round((buildingDef.power + yardTierBonus) * gridMult * facPowMult) + adjPow;
        const powDelta = effPow - buildingDef.power;
        stats.push({
          id: 'power',
          label: 'POWER',
          value: `+${effPow}⚡`,
          delta: formatSignedDelta(powDelta, 0),
          state: powDelta > 0 ? 'buff' : powDelta < 0 ? 'debuff' : 'normal',
          title: `Base +${buildingDef.power}⚡ output`,
        });
      } else {
        const facPowerDelta =
          entity.type === 'refinery' || entity.type === 'extractor'
            ? getFacilityPowerDelta(entity.type, buildingEntity.yardTier || 1)
            : 0;
        const effDraw = buildingDef.power + facPowerDelta;
        stats.push({
          id: 'power',
          label: 'POWER',
          value: `${effDraw}⚡`,
          delta: facPowerDelta < 0 ? `${facPowerDelta}` : '',
          state: buildingEntity.lowPower || ts?.lowPower ? 'debuff' : 'normal',
          title:
            facPowerDelta < 0
              ? `Base ${buildingDef.power}⚡ (${facPowerDelta}⚡ from tier upgrade)`
              : 'Grid power draw',
        });
      }
    }

    if (buildingDef.trains || entity.type === 'yard') {
      const logBoost = sim.strategy?.getLogisticsBoost?.(team) ?? 1.0;
      const wonderProdMult = wonderBonus?.prodSpeedMult ?? 1.0;
      const prodMult =
        (faction.buildSpeedMult ?? 1.0) *
        (relicBonuses?.buildSpeedMult ?? 1.0) *
        (stratAdj?.prodSpeedMult ?? 1.0) *
        (stratDoc?.buildSpeedMult ?? 1.0) *
        (stratDir?.prodSpeedMult ?? stratDir?.buildSpeedMult ?? 1.0) *
        logBoost *
        wonderProdMult *
        (ts?.lowPower ? 0.5 : 1.0);
      const prodPct = Math.round(prodMult * 100);
      const prodDelta = prodPct - 100;
      stats.push({
        id: 'prod',
        label: 'PROD SPD',
        value: `${prodPct}%`,
        delta: formatSignedDelta(prodDelta, 0, '%'),
        state: prodDelta > 0 ? 'buff' : prodDelta < 0 ? 'debuff' : 'normal',
        title: ts?.lowPower ? 'Halved (-50%) due to Low Power' : 'Effective training/construction speed',
      });
    }

    if (entity.type === 'yard') {
      const yardTier = clamp(Math.round(buildingEntity.yardTier || 1), 1, 4);
      const tierDef = YARD_TIERS?.[yardTier] || YARD_TIERS?.[1];
      const tierTitle = getYardTierName(yardTier, factionId);
      const yardName = getDefName(BUILDINGS.yard, factionId);
      const popCap = tierDef?.popCap ?? (yardTier >= 4 ? 280 : yardTier === 3 ? 200 : yardTier === 2 ? 130 : 75);
      stats.push({
        id: 'yardtier',
        label: 'YARD TIER',
        value: `T${yardTier}/4`,
        delta: '',
        state: yardTier > 1 ? 'buff' : 'normal',
        title: `${tierTitle} (Tier ${yardTier} of 4)`,
      });
      stats.push({
        id: 'popcap',
        label: 'POP CAP',
        value: `+${popCap} POP`,
        delta: '+30/Yard',
        state: yardTier > 1 ? 'buff' : 'normal',
        title: `${yardName} capacity (+30 POP / extra Yard, max 340)`,
      });
    }

    if (entity.type === 'refinery' || entity.type === 'extractor') {
      const isRef = entity.type === 'refinery';
      const tier = clamp(Math.round(buildingEntity.yardTier || 1), 1, 3);
      const tierSpec = FACILITY_TIERS[entity.type][tier] || FACILITY_TIERS[entity.type][1];
      const slot = sim.getFacilitySlotInfo?.(buildingEntity) ?? null;
      const baseRate = tierSpec.processRate;
      const effRate = round1(slot ? slot.effectiveRate : baseRate * (ts?.lowPower ? 0.5 : 1.0));
      const rateDelta = effRate - baseRate;
      const slotWeight = slot ? slot.slotWeight : 1.0;
      const slotPct = Math.round(slotWeight * 100);
      const rank = slot ? slot.rank : 1;
      const hopperCap = Math.round(
        slot ? slot.rawCap : tierSpec.rawCap * (research.has('upg_logistics_net') ? 1.5 : 1.0)
      );
      const hopperDelta = hopperCap - tierSpec.rawCap;
      const purityMult = isRef ? (ts?.vtxPurityMult ?? 1.0) : (ts?.scrapPurityMult ?? 1.0);

      stats.push({
        id: 'factier',
        label: 'TIER',
        value: `T${tier}/3`,
        delta: '',
        state: tier > 1 ? 'buff' : 'normal',
        title: `${tierSpec.name} (Tier ${tier} of 3)`,
      });
      stats.push({
        id: 'process',
        label: 'PROCESS',
        value: `+${isRef ? (Number.isInteger(effRate) ? effRate : effRate.toFixed(1)) : effRate.toFixed(1)}/s`,
        delta: formatSignedDelta(rateDelta, 1),
        state: rateDelta > 0.05 ? 'buff' : rateDelta < -0.05 ? 'debuff' : 'normal',
        title: `Effective ${isRef ? 'Vitrix refining' : 'Scrap smelting'} cap (base +${baseRate}/s at T${tier})`,
      });
      stats.push({
        id: 'sloteff',
        label: 'SLOT EFF',
        value: `${slotPct}%`,
        delta: rank > 1 ? `#${rank}` : '',
        state: slotWeight < 0.99 ? 'debuff' : 'normal',
        title: `Facility rank #${rank} (highest-tier facilities claim top efficiency slots first)`,
      });
      stats.push({
        id: 'hopper',
        label: 'HOPPER',
        value: `+${hopperCap} ${isRef ? 'RAW' : 'SCRAP'}`,
        delta: hopperDelta > 0 ? `+${hopperDelta}` : '',
        state: hopperDelta > 0 ? 'buff' : 'normal',
        title: `Raw ${isRef ? 'Vitrix' : 'Scrap'} logistics buffer capacity provided by this facility`,
      });
      if (purityMult > 1.005) {
        const purityPct = Math.round(purityMult * 100);
        stats.push({
          id: 'purity',
          label: 'PURITY',
          value: `${purityPct}%`,
          delta: `+${purityPct - 100}%`,
          state: 'buff',
          title: isRef
            ? 'Refined Credits yielded per unit of Raw Vitrix'
            : 'Smelted Alloy yielded per unit of Raw Scrap',
        });
      }
      if (!isRef) {
        if (SALVAGE_SMELTER_RATE > 0) {
          const yieldMult = (relicBonuses?.yieldMult ?? 1.0) * (stratDoc?.salvageMult ?? 1.0);
          const effAlloy = round1(SALVAGE_SMELTER_RATE * yieldMult * (ts?.lowPower ? 0.5 : 1.0));
          const aDelta = effAlloy - SALVAGE_SMELTER_RATE;
          stats.push({
            id: 'alloy',
            label: 'ALLOY',
            value: `+${effAlloy}/s`,
            delta: formatSignedDelta(aDelta, 1),
            state: aDelta > 0.05 ? 'buff' : aDelta < -0.05 ? 'debuff' : 'normal',
            title: `Base +${SALVAGE_SMELTER_RATE}/s continuous Alloy income`,
          });
        }
        stats.push({
          id: 'smelt',
          label: 'SMELT',
          value: `+${SMELTER_ALLOY_PER_SEC}/s`,
          delta: '',
          state: 'normal',
          title: `Spare-capacity valve: smelts overflow VTX into Alloy (${SMELTER_VTX_PER_ALLOY} VTX : 1 Alloy) when Raw Scrap is empty and VTX storage is ${Math.round(SMELTER_VTX_RESERVE_FRAC * 100)}% full or more`,
        });
      }
    }

    if (buildingDef.creditsPerSec) {
      const logBoost = sim.strategy?.getLogisticsBoost?.(team) ?? 1.0;
      const doomsdayMult =
        (sim as { doomsday?: { getEconomyYieldMult?: () => number } | null })?.doomsday?.getEconomyYieldMult?.() ?? 1.0;
      const yieldMult = (relicBonuses?.yieldMult ?? 1.0) * logBoost * doomsdayMult * (ts?.lowPower ? 0.5 : 1.0);
      const effVtx = round1(buildingDef.creditsPerSec * yieldMult);
      const vDelta = effVtx - buildingDef.creditsPerSec;
      stats.push({
        id: 'credits_trickle',
        label: 'VTX',
        value: `+$${effVtx}/s`,
        delta: formatSignedDelta(vDelta, 1),
        state: vDelta > 0.05 ? 'buff' : vDelta < -0.05 ? 'debuff' : 'normal',
        title: `Base +$${buildingDef.creditsPerSec}/s geothermal Vitrix income`,
      });
    }
    if (buildingDef.alloyRate && entity.type !== 'extractor') {
      const logBoost = sim.strategy?.getLogisticsBoost?.(team) ?? 1.0;
      const doomsdayMult =
        (sim as { doomsday?: { getEconomyYieldMult?: () => number } | null })?.doomsday?.getEconomyYieldMult?.() ?? 1.0;
      const yieldMult =
        (relicBonuses?.yieldMult ?? 1.0) *
        logBoost *
        doomsdayMult *
        (stratDoc?.salvageMult ?? 1.0) *
        (ts?.lowPower ? 0.5 : 1.0);
      const effAlloy = round1(buildingDef.alloyRate * yieldMult);
      const aDelta = effAlloy - buildingDef.alloyRate;
      stats.push({
        id: 'alloy',
        label: 'ALLOY',
        value: `+${effAlloy}/s`,
        delta: formatSignedDelta(aDelta, 1),
        state: aDelta > 0.05 ? 'buff' : aDelta < -0.05 ? 'debuff' : 'normal',
        title: `Base +${buildingDef.alloyRate}/s geothermal Alloy income`,
      });
    }
    if (buildingDef.storage) {
      const siloT2 = entity.type === 'silo' && (buildingEntity.yardTier || 1) >= 2;
      const cap = siloT2 ? SILO_TIER2_UPGRADE.silo.storage : buildingDef.storage;
      const capDelta = cap - buildingDef.storage;
      stats.push({
        id: 'storage',
        label: 'VTX CAP',
        value: `+$${cap}`,
        delta: capDelta > 0 ? `+$${capDelta}` : '',
        state: capDelta > 0 ? 'buff' : 'normal',
        title: siloT2 ? `Tier 2 storage (+$${cap} VTX cap, base +$${buildingDef.storage})` : undefined,
      });
    }
    if (buildingDef.alloyStorage) {
      const siloT2 = entity.type === 'alloysilo' && (buildingEntity.yardTier || 1) >= 2;
      const cap = siloT2 ? SILO_TIER2_UPGRADE.alloysilo.alloyStorage : buildingDef.alloyStorage;
      const capDelta = cap - buildingDef.alloyStorage;
      stats.push({
        id: 'alloycap',
        label: 'ALLOY CAP',
        value: `+${cap}`,
        delta: capDelta > 0 ? `+${capDelta}` : '',
        state: capDelta > 0 ? 'buff' : 'normal',
        title: siloT2 ? `Tier 2 storage (+${cap} Alloy cap, base +${buildingDef.alloyStorage})` : undefined,
      });
    }
    if (entity.type === 'repairbay') {
      stats.push({
        id: 'heal',
        label: 'HEAL',
        value: `${buildingDef.healRate || 26}/s`,
        delta: '',
        state: 'normal',
        title: `Radius ${buildingDef.healRadius || 28}u`,
      });
    }
    if (entity.type === 'aegis_dome') {
      const domeShieldMult = (faction.buildingShieldMult ?? 1.0) * (stratDoc?.shieldMult ?? 1.0);
      const shMax = Math.round(
        Number(
          buildingEntity.maxShieldHp ??
            buildingEntity.shieldMaxHp ??
            Math.round((buildingDef.shieldHp ?? 1400) * domeShieldMult)
        )
      );
      const shCur = Math.round(buildingEntity.shieldHp ?? shMax);
      stats.push({ id: 'shield', label: 'DOME SHLD', value: `${shCur}/${shMax}`, delta: '', state: 'normal' });
    }
    if (entity.type === 'launchpad') {
      const stageLabels: Record<string, string> = {
        empty: 'EMPTY PAD',
        building_rocket: 'BUILDING STARSHIP',
        rocket_ready: 'STARSHIP READY',
        building_sat: 'LOADING STARSHIELD',
        ready_to_launch: 'ARMED FOR LAUNCH',
        launching: 'FLIGHT ACTIVE',
      };
      const st = String(buildingEntity.rocketStage || 'empty');
      const mPhase = String(buildingEntity.missionPhase || '');
      const phaseTxt =
        st === 'launching' && mPhase && STARSHIP_PHASE_LABELS[mPhase]
          ? STARSHIP_PHASE_LABELS[mPhase]
          : stageLabels[st] || st.toUpperCase();
      stats.push({
        id: 'launchpad_stage',
        label: 'GANTRY',
        value: phaseTxt,
        delta: '',
        state: st === 'ready_to_launch' || st === 'launching' ? 'buff' : 'normal',
      });
      const flights = Number(buildingEntity.flightCount) || 0;
      if (flights > 0) {
        buffs.push({
          label: `FLIGHT-PROVEN ×${flights}`,
          kind: 'buff',
          title: `Completed ${flights} reusable Starship mission${flights === 1 ? '' : 's'} with Mechazilla recovery`,
        });
      }
    }
    if (stratAdj?.tags?.includes('power_district')) {
      buffs.push({
        label: `Power District +${stratAdj.powerBonus}⚡`,
        kind: 'buff',
        title: 'Adjacent production/tech hub boost',
      });
    }
    if (stratAdj?.tags?.includes('powered_hub')) {
      buffs.push({
        label: `Grid Adjacent +${Math.round(((stratAdj.prodSpeedMult ?? 1) - 1) * 100)}% Prod`,
        kind: 'buff',
        title: 'Adjacent Power Plant speed boost',
      });
    }
    if (stratAdj?.wallBastionBonus) {
      const rofPct = Math.round(((stratAdj.bastionFireRateMult ?? 1) - 1) * 100);
      const armPct = Math.round(((stratAdj.bastionArmorMult ?? 1) - 1) * 100);
      buffs.push({
        label: `Wall Bastion (+${rofPct}% ROF · +${armPct}% Armor)`,
        kind: 'buff',
        tone: 'cover',
        title: 'Protected by adjacent fortress wall',
      });
    } else if (stratAdj?.tags?.includes('relay_boost')) {
      const rofPct = Math.round(((stratAdj.bastionFireRateMult ?? 1.15) - 1) * 100);
      buffs.push({
        label: `Relay Boost (+${rofPct}% ROF)`,
        kind: 'buff',
        title: 'Boosted by adjacent Grid Relay Pylon',
      });
    }
  }

  // Harvester economy stats
  if (unitEntity && unitDef && entity.type === 'harvester') {
    const harvestMult = faction.harvestMult ?? faction.harvestRateMult ?? 1.0;
    const effRate = round1((unitEntity.harvestRate ?? unitDef.harvestRate ?? 1.8) * harvestMult);
    const rateDelta = effRate - (unitDef.harvestRate || effRate);
    stats.push({
      id: 'harvest',
      label: 'HARVEST',
      value: `${effRate}/s`,
      delta: formatSignedDelta(rateDelta, 1),
      state: rateDelta > 0.05 ? 'buff' : 'normal',
      title: `Vitrix extraction rate (base ${unitDef.harvestRate}/s)`,
    });
    const effCap = Math.round(unitEntity.cargoCapacity ?? unitDef.cargoCapacity ?? 35);
    const capDelta = effCap - (unitDef.cargoCapacity || effCap);
    stats.push({
      id: 'cargo',
      label: 'CAPACITY',
      value: `${effCap}`,
      delta: formatSignedDelta(capDelta, 0),
      state: capDelta > 0 ? 'buff' : 'normal',
      title: `Max Vitrix load per trip (base ${unitDef.cargoCapacity})`,
    });
  }

  // Salvager economy stats
  if (unitEntity && unitDef && (entity.type === 'salvager' || unitDef.isSalvager)) {
    const baseRate = unitDef.gatherRate ?? 4.0;
    const effRate = round1(unitEntity.gatherRate ?? baseRate);
    const rateDelta = effRate - baseRate;
    stats.push({
      id: 'salvage',
      label: 'SALVAGE',
      value: `${effRate.toFixed(1)}/s`,
      delta: formatSignedDelta(rateDelta, 1),
      state: rateDelta > 0.05 ? 'buff' : 'normal',
      title: `Raw Scrap extraction rate (base ${baseRate.toFixed(1)}/s)`,
    });
    const baseCap = unitDef.cargoCap ?? unitDef.cargoCapacity ?? 32;
    const effCap = Math.round(unitEntity.cargoCap ?? unitEntity.cargoCapacity ?? baseCap);
    const capDelta = effCap - baseCap;
    stats.push({
      id: 'cargocap',
      label: 'CARGO CAP',
      value: `${effCap}`,
      delta: formatSignedDelta(capDelta, 0),
      state: capDelta > 0 ? 'buff' : 'normal',
      title: `Max Raw Scrap load per trip (base ${baseCap})`,
    });
  }

  // Unit Population Cost
  if (unitEntity && unitDef) {
    const popCost = unitEntity.popCost ?? unitDef.popCost ?? 1;
    stats.push({
      id: 'popcost',
      label: 'POP COST',
      value: `${popCost}`,
      delta: '',
      state: 'normal',
      title: `Uses ${popCost} population capacity`,
    });
  }

  // Passive Regeneration (Self-repair, Elite units, Chitin walls, T3 walls)
  let regenPerSec = 0;
  if (unitEntity) {
    const vet = VETERANCY[unitEntity.vetRank || 0];
    const unitRegenMult = (relicBonuses?.vitrixRegenMult ?? 1.0) * (stratDoc?.regenMult ?? 1.0);
    const baseSelfRepair = unitEntity.selfRepair ?? unitDef?.selfRepair ?? 0;
    const baseUnitRegen = baseSelfRepair + (vet?.regen || 0);
    if (baseUnitRegen > 0) {
      regenPerSec = round1(baseUnitRegen * unitRegenMult);
    }
    if ((unitEntity.vetRank || 0) > 0 && vet) {
      const rankPct = Math.round(((vet.dmgMult || 1) - 1) * 100);
      buffs.push({
        label: `${getVetRankName(unitEntity.vetRank || 0, factionId)} (+${rankPct}% HP & DMG${vet.regen ? ` · +${vet.regen}/s` : ''})`,
        kind: 'buff',
        tone: 'veterancy',
      });
    }
    const vetRank = Math.max(0, Math.min(2, Math.round(unitEntity.vetRank || 0)));
    const vetXp = Math.max(0, Math.round(Number((unitEntity as { vetXp?: number }).vetXp ?? 0)));
    if (baseW || vetRank > 0 || vetXp > 0) {
      if (vetRank >= 2) {
        stats.push({
          id: 'vetxp',
          label: 'VETERANCY',
          value: 'MAX RANK',
          delta: '',
          state: 'buff',
          title: `${getVetRankName(2, factionId)} (${vetXp.toLocaleString('en-US')} DMG dealt)`,
        });
      } else {
        const nextRank = vetRank + 1;
        const nextSpec = VETERANCY[nextRank] as ({ xpMult?: number } & (typeof VETERANCY)[number]) | undefined;
        const xpMult =
          typeof nextSpec?.xpMult === 'number' && nextSpec.xpMult > 0 ? nextSpec.xpMult : nextRank === 1 ? 4.0 : 10.0;
        const threshold = Math.round(Math.max(100, baseHp) * xpMult);
        stats.push({
          id: 'vetxp',
          label: 'VETERANCY',
          value: `${vetXp.toLocaleString('en-US')} / ${threshold.toLocaleString('en-US')} DMG`,
          delta: '',
          state: vetRank > 0 ? 'buff' : 'normal',
          title: `Damage dealt toward ${getVetRankName(nextRank, factionId)} (${xpMult}× base HP)`,
        });
      }
    }
  } else if (buildingEntity && buildingDef?.isWall) {
    const wallRegenMult = (relicBonuses?.vitrixRegenMult ?? 1.0) * (stratDoc?.regenMult ?? 1.0);
    const baseWallRegen = (factionId === 'chitin' ? 6.0 : 0) + ((buildingEntity.wallTier || 1) >= 3 ? 14.0 : 0);
    regenPerSec = round1(Math.min(28.0, baseWallRegen * wallRegenMult));
  }
  if (regenPerSec > 0) {
    stats.push({
      id: 'regen',
      label: 'REGEN',
      value: `+${regenPerSec}/s`,
      delta: '',
      state: 'buff',
      title: 'Passive self-repair',
    });
  }

  // Rad Shield (shown for droids or when boosted above base)
  if (
    unitEntity &&
    unitDef &&
    (unitEntity.category === 'droid' || (unitEntity.radResist ?? unitDef.radResist ?? 0) > (unitDef.radResist ?? 0))
  ) {
    const radVal = Math.round((unitEntity.radResist ?? unitDef.radResist ?? 0) * 100);
    const baseRad = Math.round((unitDef.radResist ?? 0) * 100);
    const rDelta = radVal - baseRad;
    stats.push({
      id: 'radshld',
      label: 'RAD SHLD',
      value: `${radVal}%`,
      delta: formatSignedDelta(rDelta, 0, '%'),
      state: rDelta > 0 ? 'buff' : 'normal',
      title: `Vitrix radiation resistance (base ${baseRad}%)`,
    });
  }

  // Sight radius
  const baseSight = def.sight || 0;
  const effSight = Math.round(entity.sight ?? baseSight);
  if (baseSight > 0 || effSight > 0) {
    const sightDelta = effSight - baseSight;
    stats.push({
      id: 'sight',
      label: 'SIGHT',
      value: `${effSight}T`,
      delta: formatSignedDelta(sightDelta, 0),
      state: sightDelta > 0 ? 'buff' : sightDelta < 0 ? 'debuff' : 'normal',
      title: `Fog of War vision radius in tiles (base ${baseSight}T)`,
    });
  }

  // Activity and grid chips, toned by kind (#134)
  if (unitEntity) {
    const st = String(unitEntity.state || '').toUpperCase();
    if (HARVEST_STATES.has(st)) buffs.push({ label: 'Harvesting', kind: 'trait', tone: 'harvest' });
    else if (st === 'IDLE') buffs.push({ label: 'Idle', kind: 'trait', tone: 'idle' });
  } else if (
    buildingEntity &&
    buildingDef &&
    (buildingDef.power || 0) < 0 &&
    ts?.lowPower &&
    !buildingEntity.poweredOff
  ) {
    buffs.push({ label: 'Low Power (-50% Speed)', kind: 'debuff', tone: 'power' });
  }

  // Unit movement/utility traits & active team macro buffs
  if (unitEntity && unitDef) {
    if (unitDef.flying) buffs.push({ label: 'Airborne', kind: 'trait', title: 'Flies over cliffs, rivers & walls' });
    else if (unitDef.maglev)
      buffs.push({ label: 'Maglev Hover', kind: 'trait', title: 'Glides smoothly across deep water & fords' });
    else if (unitDef.movementClass === 'hover' || unitDef.canCrossWater || unitEntity.canCrossWater)
      buffs.push({ label: 'Hover', kind: 'trait', title: 'Glides smoothly across water and acid channels' });
    if (unitDef.isEngineer) buffs.push({ label: 'Capture & Repair', kind: 'trait' });
    const isCloakedActive =
      Boolean(unitEntity.cloaked || unitEntity.stealthed) &&
      !((unitEntity.firingRevealTimer ?? 0) > 0) &&
      !((unitEntity.exposedTimer ?? 0) > 0);
    if (isCloakedActive) buffs.push({ label: 'CLOAKED', kind: 'buff' });
    if (unitEntity.anchored) {
      buffs.push({ label: 'ANCHORED', kind: 'buff', title: '+35% range, +1.4 splash, molten slag shells' });
    }
    if ((unitEntity.scrapTier ?? 0) >= 1) {
      const tier = Math.min(2, Math.floor(unitEntity.scrapTier ?? 1));
      buffs.push({
        label: `SCRAP T${tier}`,
        kind: 'buff',
        title: tier >= 2 ? '+30% HP, +25% DMG, Nitro-Core blast' : '+15% HP, +15% ROF',
      });
    }
    if ((unitEntity.harpoonedTimer ?? 0) > 0) {
      buffs.push({ label: 'HARPOONED', kind: 'debuff', title: 'Tethered by Tow-Rig (-60% speed)' });
    }
    if ((unitEntity.morphProgress ?? 0) > 0) {
      const pct = Math.round(clamp(unitEntity.morphProgress ?? 0, 0, 1) * 100);
      buffs.push({ label: `MORPH ${pct}%`, kind: 'buff' });
    }
    if (unitEntity.packedBuildingType) {
      const bDef = BUILDINGS[unitEntity.packedBuildingType];
      buffs.push({
        label: `PACKED ${bDef ? getDefShort(bDef, factionId).toUpperCase() : unitEntity.packedBuildingType.toUpperCase()}`,
        kind: 'trait',
      });
    }
    if (chitinAcidSurgeBonus) {
      buffs.push({
        label: `Acid Surge +${chitinAcidSurgePct}% HP`,
        kind: 'buff',
        title: `Immune to Acid Seep Surge; +${chitinAcidSurgePct}% max HP while surge is active`,
      });
    }
    if (unitEntity.pathBlocked) {
      buffs.push({
        label: unitEntity.pathBlockedReason || 'PATH BLOCKED — CLEAR OBSTRUCTION',
        kind: 'debuff',
        title:
          'Worker cannot find a clear path to its Refinery, Smelter, or resource node. Clear obstacles or place a Wall Gate.',
      });
    }
  }

  // Faction-asymmetry live building & status badges
  if (buildingEntity) {
    const fStacks = Math.max(
      0,
      Math.min(2, Math.round(Number(buildingEntity.furnaceStacks ?? stratAdj?.furnaceStacks ?? 0)))
    );
    if (fStacks >= 1) {
      buffs.push({
        label: `FURNACE x${fStacks}`,
        kind: 'buff',
        title:
          fStacks >= 2
            ? 'Redline Overpressure (+35% prod / +25% turret ROF)'
            : 'Stoked Overpressure (+20% prod / +15% turret ROF)',
      });
    }
    const hTier = Math.max(0, Math.round(Number(buildingEntity.harmonicTier ?? 0)));
    if (hTier >= 1) {
      buffs.push({
        label: `HARMONIC +${hTier}`,
        kind: 'buff',
        title: `Photonic Lattice Harmonic Tier ${hTier}`,
      });
    }
    const siphonPow = Math.round(Number(buildingEntity.siphonPower ?? 0));
    if (siphonPow > 0) {
      buffs.push({
        label: `SIPHON +${siphonPow}⚡`,
        kind: 'buff',
        title: 'Bootleg Grid Siphon bonus power',
      });
    }
    if ((buildingEntity.freezeTimer ?? 0) > 0) {
      buffs.push({ label: 'FROZEN -25%', kind: 'debuff', title: 'Regulatory Freeze (-25% queue speed)' });
    }
    if ((buildingEntity.armorFractureTimer ?? 0) > 0) {
      buffs.push({ label: 'FRACTURED', kind: 'debuff', title: 'Slag-fractured armor (+40% damage taken)' });
    }
  }

  // Shared tactical marks & Corrosive Bile debuff (units & buildings)
  const bileStacks = Math.max(0, Math.round(Number((entity as { corrosionStacks?: number }).corrosionStacks ?? 0)));
  if (bileStacks > 0) {
    buffs.push({
      label: `BILE -${bileStacks * 12}%`,
      kind: 'debuff',
      title: `Corrosive Bile (${bileStacks} stack${bileStacks > 1 ? 's' : ''}: +${bileStacks * 12}% damage taken, ${bileStacks * 6} DPS)`,
    });
  }
  if (Number((entity as { bountyTimer?: number }).bountyTimer ?? 0) > 0) {
    buffs.push({ label: 'BOUNTY', kind: 'debuff', title: 'Scrap Bounty Mark (+50 VTX / +20 Alloy on kill)' });
  }
  if (Number((entity as { thermalMarkTimer?: number }).thermalMarkTimer ?? 0) > 0) {
    buffs.push({ label: 'THERMAL', kind: 'debuff', title: 'Thermal Vulnerability (+15% damage taken)' });
  }
  if (Number((entity as { preyMarkTimer?: number }).preyMarkTimer ?? 0) > 0) {
    buffs.push({ label: 'PREY', kind: 'debuff', title: 'Prey Scent (+20% Chitin chase speed)' });
  }

  const relicEffects = resolveRelicActiveEffects(relicBonuses, factionId);
  const socketedRelics = buildingEntity
    ? (sim.relics?.relics || sim.relics?.cores || []).filter((r) => r && r.socketBuildingId === buildingEntity.id)
    : [];
  const socketedCount = socketedRelics.length || (buildingEntity ? buildingEntity.socketedCores || 0 : 0);

  if (buildingEntity && socketedCount > 0) {
    buffs.push({
      label: `Vault Housing: ${socketedCount} Singularity Core${socketedCount > 1 ? 's' : ''}`,
      kind: 'buff',
      title:
        relicEffects.length > 0
          ? `Active Core Vault Bonuses:\n${relicEffects.join('\n')}`
          : `${socketedCount} Singularity Core${socketedCount > 1 ? 's' : ''} socketed in this structure`,
    });
    for (let i = 0; i < relicEffects.length; i++) {
      buffs.push({
        label: relicEffects[i],
        kind: 'buff',
        title: `Singularity Vault Tier ${relicBonuses?.tier || 1} Bonus`,
      });
    }
  } else if (relicBonuses && relicBonuses.tier > 0) {
    // One short chip: the team-wide bonuses are in its tooltip and the core vault panel, so the
    // inspector never carries a line wider than the card.
    buffs.push({
      label: `Relic Vault T${relicBonuses.tier} · ${relicBonuses.coreCount} Core${relicBonuses.coreCount > 1 ? 's' : ''}`,
      kind: 'buff',
      title:
        relicEffects.length > 0
          ? `Singularity Vault Tier ${relicBonuses.tier} Active Bonuses:\n${relicEffects.join('\n')}`
          : `Singularity Vault Tier ${relicBonuses.tier} global team bonus active`,
    });
  }
  const dirId = stratDir?.activeId ?? stratDir?.id;
  if (dirId) {
    buffs.push({ label: `Directive: ${stratDir?.label || stratDir?.name || dirId}`, kind: 'buff' });
  }
  const docId = stratDoc?.doctrineId ?? stratDoc?.id;
  if (docId) {
    buffs.push({ label: `Doctrine: ${stratDoc?.label || stratDoc?.name || docId}`, kind: 'buff' });
  }
  if (
    wonderBonus?.active &&
    (unitEntity || entity.type === 'wonder' || buildingDef?.trains || entity.type === 'yard')
  ) {
    buffs.push({ label: 'Sovereignty Aura (+10% DMG & Prod)', kind: 'buff' });
  }
  if (unitEntity && (unitEntity.overshield ?? 0) > 0 && (unitEntity.overshieldTimer ?? 0) > 0) {
    buffs.push({ label: `Nano Overshield (${Math.round(unitEntity.overshield!)} SHLD)`, kind: 'buff' });
  }
  if ((entity.empTimer || 0) > 0.05) {
    buffs.push({ label: 'EMP Disrupted (-65% SPD · Weapons Offline)', kind: 'debuff', tone: 'emp' });
  }

  return {
    role,
    description: getDefDesc(def, factionId) || def.desc || '',
    maxHp,
    baseHp,
    hpDelta,
    stats,
    buffs,
  };
}

/**
 * Computes summary stats and active shared upgrades for multi-entity selections.
 */
export function getMultiSelectionSummary(
  sim: SimulationLike | null | undefined,
  entities: EntityLike[] | null | undefined,
  isBuilding: boolean
): MultiSelectionSummary {
  if (!sim || !Array.isArray(entities) || entities.length <= 1) {
    return { description: '', stats: [], buffs: [] };
  }

  let totalDps = 0;
  let armedCount = 0;
  let speedSum = 0;
  let unitCount = 0;
  let netPower = 0;
  let hasPower = false;
  const buffMap = new Map<string, EntityStatBadge>();

  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    const info = getEntityInspectorData(sim, e);
    for (const s of info.stats) {
      if (s.id === 'dps') {
        totalDps += parseFloat(s.value) || 0;
        armedCount++;
      } else if (s.id === 'speed') {
        speedSum += parseFloat(s.value) || 0;
        unitCount++;
      } else if (s.id === 'power' && s.value !== 'OFF') {
        netPower += parseFloat(s.value) || 0;
        hasPower = true;
      }
    }
    for (const b of info.buffs) {
      if (b.kind === 'buff' && !buffMap.has(b.label)) {
        buffMap.set(b.label, b);
      }
    }
  }

  const stats: EntityStatRow[] = [];
  if (armedCount > 0) {
    stats.push({ id: 'totdps', label: 'SQUAD DPS', value: `${round1(totalDps)}/s`, delta: '', state: 'normal' });
  }
  if (!isBuilding && unitCount > 0) {
    stats.push({
      id: 'avgspd',
      label: 'AVG SPEED',
      value: `${round1(speedSum / unitCount)}`,
      delta: '',
      state: 'normal',
    });
  }
  if (isBuilding && hasPower) {
    const sign = netPower > 0 ? '+' : '';
    stats.push({
      id: 'netpwr',
      label: 'NET POWER',
      value: `${sign}${Math.round(netPower)}⚡`,
      delta: '',
      state: netPower >= 0 ? 'buff' : 'debuff',
    });
  }
  stats.push({ id: 'count', label: 'SELECTED', value: `${entities.length}`, delta: '', state: 'normal' });

  return {
    description: '',
    stats,
    buffs: Array.from(buffMap.values()).slice(0, 6),
  };
}
