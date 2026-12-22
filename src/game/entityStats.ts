// ============================================================================
// MALFUTURE — Live Entity Stats & Modifier Breakdown Calculator
// Mirrors exact simulation math (research, faction, veterancy, wall tier,
// strategy adjacency/directives/doctrines/auras, relics, hazards & debuffs)
// so clicking any unit or building shows real base -> boosted stats.
// ============================================================================

import { capacityLimit } from './sim/population.js';
import { LOGISTICS } from './sim/logisticsConfig.js';
import type { Simulation } from './simulation.js';
import { LEGENDS } from './legendRoster.js';
import { upkeepFactor } from './sim/upkeep.js';
import {
  BUILDINGS,
  CHITIN_ACID_SURGE_HP_MULT,
  FACILITY_TIERS,
  FACTIONS,
  REPAIR_CONFIG,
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
  getDirectiveText,
  getFacilityPowerDelta,
  getRoleTagLabel,
  getVetRankName,
  getYardTierName,
  resolveBuildingDef,
  resolveUnitDef,
} from './config.js';
import { clamp, TILE_SIZE } from '../engine/math.js';
import { getLocalizedFactionDesc, getLocalizedFactionName, getLocalizedFactionShort } from '../i18n/catalogFormat.js';
import { formatInteger, formatNumber, t } from '../i18n/format.js';
import { formatPathBlockedReason } from '../i18n/simFormat.js';
import type { BonusIconKind } from '../ui/bonusIcons.js';
import { coverFieldMultiplierAfterWall, getCoverDamageMultiplier } from './sim/combat.js';
import {
  createCampaignKnowledgeViewer,
  getCampaignEntityInspectorView,
  type CampaignEntityInspectorView,
  type CampaignInspectableEntity,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
  type CampaignObservationTier,
} from './campaign/knowledgeGate.js';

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

/** Cost and rate copy is shared between the production and selection panels. */
export function sapperRepairDetails(): string {
  return t(
    'uiHud.inspector.engineerDesc',
    {
      rate: REPAIR_CONFIG.sapperRate,
      hp: Math.round(1 / REPAIR_CONFIG.sapperAlloyPerHp),
      wonderRate: REPAIR_CONFIG.wonderSapperRate,
      wonderHp: Math.round(1 / REPAIR_CONFIG.wonderAlloyPerHp),
    },
    'Structures · {rate} HP/s, 1 Alloy per {hp} HP. Wonders · {wonderRate} HP/s, 1 Alloy per {wonderHp} HP. The Sapper’s owner pays.'
  );
}

export function wonderRepairDetails(factionId: string): string {
  return t(
    'uiHud.repair.wonder',
    {
      name: getDefName(UNITS.engineer, factionId),
      rate: REPAIR_CONFIG.wonderSapperRate,
      drone: formatNumber((BUILDINGS.repairbay.healRate ?? 0) * REPAIR_CONFIG.wonderDroneMult),
      hp: Math.round(1 / REPAIR_CONFIG.wonderAlloyPerHp),
    },
    'The wrench sends an idle {name} ({rate} HP/s). Depot drones repair independently at {drone} HP/s each. Both cost 1 Alloy per {hp} HP.'
  );
}

const STARSHIP_PHASE_FALLBACKS: Readonly<Record<string, string>> = Object.freeze({
  liftoff: 'LIFTOFF',
  stage_sep: 'STAGE SEP',
  booster_return: 'BOOSTER RETURN',
  sat_deploy: 'DEPLOYING SATS',
  booster_catch: 'BOOSTER CATCH',
  ship_reentry: 'SHIP RE-ENTRY',
  ship_flip: 'FLIP & BURN',
  ship_catch: 'STARSHIP CATCH',
  restacking: 'RESTACKING',
});

export const STARSHIP_PHASE_LABELS: Record<string, string> = (() => {
  const obj: Record<string, string> = {};
  for (const [key, fallback] of Object.entries(STARSHIP_PHASE_FALLBACKS)) {
    Object.defineProperty(obj, key, {
      enumerable: true,
      get: () => t(`uiHud.starship.phase.${key}`, undefined, fallback),
    });
  }
  return Object.freeze(obj);
})();

const _badgeIcons = new WeakMap<EntityStatBadge, BonusIconKind>();

export function getEntityBadgeIcon(badge: EntityStatBadge): BonusIconKind | undefined {
  return _badgeIcons.get(badge);
}

function pushBadge(buffs: EntityStatBadge[], badge: EntityStatBadge, icon?: BonusIconKind): void {
  if (icon) _badgeIcons.set(badge, icon);
  buffs.push(badge);
}

function pushAlloyRateStat(stats: EntityStatRow[], effAlloy: number, baseRate: number, title: string): void {
  const aDelta = effAlloy - baseRate;
  stats.push({
    id: 'alloy',
    label: t('uiHud.stats.label.alloy', undefined, 'ALLOY'),
    value: `+${effAlloy}/s`,
    delta: formatSignedDelta(aDelta, 1),
    state: aDelta > 0.05 ? 'buff' : aDelta < -0.05 ? 'debuff' : 'normal',
    title,
  });
}

type EntityLike = UnitState | BuildingState;

/** Source IDs let overlapping fields count a recipient exactly once. */
function boostedBy(sim: SimulationLike, source: UnitState): number {
  let count = 0;
  const drones = sim as SimulationLike & Partial<Pick<Simulation, 'repairDrones' | 'unitRepairDrones'>>;
  for (const units of [sim.units, drones.repairDrones, drones.unitRepairDrones]) {
    for (const unit of units ?? []) {
      if (unit.hp > 0 && sim.strategy?.getLeviathanAura?.(unit)?.sourceId === source.id) count++;
    }
  }
  return count;
}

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

interface RelicEffectItem {
  label: string;
  icon: BonusIconKind;
}

function resolveRelicActiveEffects(
  relicBonuses: RelicTeamBonuses | null,
  factionId: FactionId | string
): RelicEffectItem[] {
  if (!relicBonuses || (relicBonuses.tier || 0) <= 0) return [];
  const effects: RelicEffectItem[] = [];
  const tier = relicBonuses.tier || 0;
  if (tier >= 1 || relicBonuses.industrialOverdrive) {
    effects.push(
      { label: t('uiHud.relic.effect.yield', undefined, '+20% VTX & Alloy Yield'), icon: 'yield' },
      { label: t('uiHud.relic.effect.buildSpeed', undefined, '+15% Build Speed'), icon: 'speed' }
    );
  }
  if (tier >= 2 || relicBonuses.apexProtocol) {
    const f = relicBonuses.faction || factionId || 'ironbloom';
    if (f === 'glassbone') {
      effects.push({
        label: t('uiHud.relic.effect.glassbone', undefined, 'Prism & Rail Beams Chain +1 Target'),
        icon: 'chain',
      });
    } else if (f === 'chitin') {
      effects.push({
        label: t('uiHud.relic.effect.chitin', undefined, '2× Vitrix Regen · Death Sporelings'),
        icon: 'repair',
      });
    } else if (f === 'aurelia') {
      effects.push({
        label: t('uiHud.relic.effect.aurelia', undefined, '+15% Armor · +1 Beam Chain'),
        icon: 'chain',
      });
    } else if (f === 'rustborn') {
      effects.push({
        label: t('uiHud.relic.effect.rustborn', undefined, '+30% Salvage Yield · +1.2 Siege Splash'),
        icon: 'yield',
      });
    } else {
      effects.push({
        label: t('uiHud.relic.effect.ironbloom', undefined, '+20% Armor · +1.5 Siege Splash · Drop-Bunker'),
        icon: 'drop',
      });
    }
  }
  if (tier >= 3 || relicBonuses.singularitySupercharge) {
    effects.push(
      { label: t('uiHud.relic.effect.defenseDmgRof', undefined, '+25% Defense DMG & ROF'), icon: 'damage' },
      { label: t('uiHud.relic.effect.catalystCd', undefined, '-40% Catalyst CD'), icon: 'drop' }
    );
  }
  if (effects.length === 0 && Array.isArray(relicBonuses.activeEffects) && relicBonuses.activeEffects.length > 0) {
    return relicBonuses.activeEffects.map((label) => ({ label, icon: 'aura' as BonusIconKind }));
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

  const hero = sim.legends?.owner(entity.id);
  if (hero && entity.kind === 'unit') {
    const { maxHp, speed, sight } = entity;
    const row = (id: string, label: string, value: string): EntityStatRow => ({
      id,
      label,
      value,
      delta: '',
      state: 'normal',
    });
    return {
      role: hero.core ? 'Awakened Legend' : 'Legend',
      description: LEGENDS[hero.faction].trait,
      maxHp,
      baseHp: maxHp,
      hpDelta: 0,
      buffs: [],
      stats: [
        row('hp', 'Max HP', String(maxHp)),
        row('speed', 'Speed', formatNumber(speed)),
        row('sight', 'Sight', sight + 'T'),
      ],
    };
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
  const maintenance = unitEntity ? upkeepFactor(ts?.upkeepShortfallSec) : 1;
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
  // Do not expose a hidden command source through an enemy's modifiers or recipient count.
  const viewer = sim.localTeam ?? sim.playerTeam ?? 0;
  const ownView = viewer < 0 || team === viewer;
  const leviAura =
    unitEntity && (ownView || sim.isAllyTeam?.(team, viewer))
      ? sim.strategy?.getLeviathanAura?.(unitEntity) || null
      : null;
  const blueprintBuff = sim.strategy?.getBlueprintBuff?.(team) || null;
  const wonderBonus = sim.strategy?.getWonderBonuses?.(team) || null;
  const lockedDown = Boolean(buildingEntity && sim.strategy?.isBuildingLockedDown?.(buildingEntity));

  const buffs: EntityStatBadge[] = [];
  const stats: EntityStatRow[] = [];

  // Role tag
  const isFogGhost = Boolean(buildingEntity && (buildingEntity as { _isFogGhost?: boolean })._isFogGhost);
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
      const wTier = buildingEntity.wallTier || (isFogGhost ? 1 : sim.getWallTier?.(team) || 1);
      role = t('uiHud.stats.role.fortification', { tier: wTier }, `Fortification · T${wTier}`);
    } else if (buildingDef.trains) {
      role = t('uiHud.stats.role.production', { tier: tierTxt }, `${tierTxt} Production`);
    } else if (entity.type === 'artillery') {
      role = t('uiHud.stats.role.artilleryDefense', { tier: tierTxt }, `${tierTxt} Artillery Defense`);
    } else if (buildingDef.weapon) {
      role = t('uiHud.stats.role.defense', { tier: tierTxt }, `${tierTxt} Defense`);
    } else if (buildingDef.power > 0) {
      role = t('uiHud.stats.role.powerGrid', { tier: tierTxt }, `${tierTxt} Power Grid`);
    } else {
      const cat = buildingDef.uiCategory;
      const catLabel = cat
        ? t(
            `uiHud.stats.role.category.${cat}`,
            undefined,
            cat.replace(/^./, (c) => c.toUpperCase())
          )
        : getRoleTagLabel('structure', factionId);
      role = `${tierTxt} ${catLabel}`;
    }
  } else if (unitDef) {
    const moveTxt = unitDef.flying
      ? getRoleTagLabel('air', factionId)
      : unitDef.isLeviathan
        ? getRoleTagLabel('hero', factionId)
        : unitDef.maglev
          ? t('uiHud.stats.role.maglev', undefined, 'Maglev')
          : unitDef.category === 'droid'
            ? getRoleTagLabel('droid', factionId)
            : getRoleTagLabel('vehicle', factionId);
    role = `T${unitDef.tier || 1} ${moveTxt}`;
  }

  // Remembered enemy building ghosts expose only static definition metadata and last-seen structural tier,
  // never live HP, power, research, relic, directive, shield, EMP, or production queue telemetry.
  if (isFogGhost && buildingEntity && buildingDef) {
    const ghostBaseHp = Math.round(buildingDef.hp || 100);
    if (entity.type === 'yard') {
      const yTier = clamp(Math.round(buildingEntity.yardTier || 1), 1, 4);
      const tierTitle = getYardTierName(yTier, factionId);
      stats.push({
        id: 'yardtier',
        label: t('uiHud.stats.label.yardTier', undefined, 'YARD TIER'),
        value: `T${yTier}/4`,
        delta: '',
        state: yTier > 1 ? 'buff' : 'normal',
        title: t('uiHud.stats.yardTierTitle', { name: tierTitle, tier: yTier }, `${tierTitle} (Tier ${yTier} of 4)`),
      });
    } else if (entity.type === 'wonder') {
      const wStage = clamp(Math.round(buildingEntity.wonderStage || 1), 1, 3);
      stats.push({
        id: 'wonderstage',
        label: t('uiHud.stats.label.stage', undefined, 'STAGE'),
        value: `${wStage}/3`,
        delta: '',
        state: wStage > 1 ? 'buff' : 'normal',
      });
    }
    const ghostProg = typeof buildingEntity.buildProgress === 'number' ? clamp(buildingEntity.buildProgress, 0, 1) : 1;
    if (ghostProg < 0.999) {
      stats.push({
        id: 'buildprog',
        label: t('uiHud.inspector.lastSeen', undefined, 'LAST SEEN'),
        value: `${Math.round(ghostProg * 100)}%`,
        delta: '',
        state: 'normal',
      });
    }
    return {
      role,
      description: getDefDesc(buildingDef, factionId) || buildingDef.desc || '',
      maxHp: ghostBaseHp,
      baseHp: ghostBaseHp,
      hpDelta: 0,
      stats,
      buffs: [],
    };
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
    const title = chitinAcidSurgeBonus
      ? t(
          'uiHud.stats.maxHpTitleSurge',
          { base: baseHp, delta: `${sign}${hpDelta}`, pct: chitinAcidSurgePct },
          `Base ${baseHp} HP (${sign}${hpDelta} from active modifiers, incl. Acid Surge +${chitinAcidSurgePct}% HP)`
        )
      : t(
          'uiHud.stats.maxHpTitle',
          { base: baseHp, delta: `${sign}${hpDelta}` },
          `Base ${baseHp} HP (${sign}${hpDelta} from active modifiers)`
        );
    stats.push({
      id: 'maxhp',
      label: t('uiHud.stats.label.maxHp', undefined, 'MAX HP'),
      value: `${maxHp}`,
      delta: `${sign}${hpDelta}`,
      state: hpDelta > 0 ? 'buff' : 'debuff',
      title,
    });
  }

  // Personal Aegis Shield (units and non-dome Aurelia structures)
  const personalMaxShield =
    entity.type !== 'aegis_dome' ? Math.round(Number((entity as { maxShieldHp?: number }).maxShieldHp ?? 0)) : 0;
  if (personalMaxShield > 0) {
    const personalCurShield = Math.max(0, Math.round(Number((entity as { shieldHp?: number }).shieldHp ?? 0)));
    stats.push({
      id: 'shield',
      label: t('uiHud.stats.label.shield', undefined, 'SHIELD'),
      value: `${personalCurShield}/${personalMaxShield}`,
      delta: '',
      state: personalCurShield > 0 ? 'buff' : 'debuff',
      title: t(
        'uiHud.stats.personalShieldTitle',
        { cur: personalCurShield, max: personalMaxShield },
        `Personal Aegis Shield (${personalCurShield} / ${personalMaxShield})`
      ),
    });
  }

  // Faction passive modifiers applicable to this entity
  const facNotes: string[] = [];
  let facPrimaryIcon: BonusIconKind = 'trait';
  const entityHpMult = isBuilding ? (faction.buildingHpMult ?? faction.hpMult ?? 1) : (faction.hpMult ?? 1);
  if (entityHpMult !== 1) {
    const pct = Math.round((entityHpMult - 1) * 100);
    facNotes.push(
      t('uiHud.stats.facNote.hp', { delta: `${pct > 0 ? '+' : ''}${pct}` }, `${pct > 0 ? '+' : ''}${pct}% HP`)
    );
    facPrimaryIcon = 'shield';
  }
  if (isBuilding && entity.type === 'aegis_dome' && (faction.buildingShieldMult ?? 1) !== 1) {
    const pct = Math.round(((faction.buildingShieldMult ?? 1) - 1) * 100);
    facNotes.push(
      t('uiHud.stats.facNote.shield', { delta: `${pct > 0 ? '+' : ''}${pct}` }, `${pct > 0 ? '+' : ''}${pct}% Shield`)
    );
    facPrimaryIcon = 'shield';
  }
  if ((faction.damageMult ?? 1) !== 1 && (def.weapon || entity.weapon)) {
    const pct = Math.round((faction.damageMult - 1) * 100);
    facNotes.push(
      t('uiHud.stats.facNote.dmg', { delta: `${pct > 0 ? '+' : ''}${pct}` }, `${pct > 0 ? '+' : ''}${pct}% DMG`)
    );
    if (facPrimaryIcon === 'trait') facPrimaryIcon = 'damage';
  }
  if (!isBuilding && (faction.speedMult ?? 1) !== 1) {
    const pct = Math.round((faction.speedMult - 1) * 100);
    facNotes.push(
      t('uiHud.stats.facNote.spd', { delta: `${pct > 0 ? '+' : ''}${pct}` }, `${pct > 0 ? '+' : ''}${pct}% SPD`)
    );
    if (facPrimaryIcon === 'trait') facPrimaryIcon = 'speed';
  }
  if (buildingDef && buildingDef.power > 0 && (faction.powerOutputMult ?? 1) !== 1) {
    const pct = Math.round(((faction.powerOutputMult ?? 1) - 1) * 100);
    facNotes.push(
      t('uiHud.stats.facNote.power', { delta: `${pct > 0 ? '+' : ''}${pct}` }, `${pct > 0 ? '+' : ''}${pct}% Power`)
    );
    if (facPrimaryIcon === 'trait') facPrimaryIcon = 'emp';
  }
  if (buildingDef && (buildingDef.trains || entity.type === 'yard') && (faction.buildSpeedMult ?? 1) !== 1) {
    const pct = Math.round((faction.buildSpeedMult - 1) * 100);
    facNotes.push(
      t('uiHud.stats.facNote.prod', { delta: `${pct > 0 ? '+' : ''}${pct}` }, `${pct > 0 ? '+' : ''}${pct}% Prod`)
    );
    if (facPrimaryIcon === 'trait') facPrimaryIcon = 'speed';
  }
  if (faction.vitrixImmune && !isBuilding) {
    facNotes.push(t('uiHud.stats.facNote.vitrixImmune', undefined, 'Vitrix Immune'));
    if (facPrimaryIcon === 'trait') facPrimaryIcon = 'yield';
  }
  if (facNotes.length > 0) {
    const facShort = getLocalizedFactionShort(factionId);
    const facTitle = getLocalizedFactionDesc(factionId) || getLocalizedFactionName(factionId);
    pushBadge(
      buffs,
      {
        label: `${facShort}: ${facNotes.join(' · ')}`,
        kind: 'trait',
        title: getLocalizedFactionDesc(factionId, faction.tagline || facTitle),
      },
      facPrimaryIcon
    );
  }

  // Research chips applicable to this entity
  if (!isBuilding && entity.type !== 'harvester' && entity.type !== 'salvager' && research.has('upg_armor_hp')) {
    const name = getDefName(RESEARCH.upg_armor_hp, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.armorHp', { name }, `${name} +20% HP`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_armor_hp, factionId),
      },
      'shield'
    );
  }
  if ((def.weapon || entity.weapon) && research.has('upg_voltaic_ammo')) {
    const name = getDefName(RESEARCH.upg_voltaic_ammo, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.voltaicAmmo', { name }, `${name} +25% DMG`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_voltaic_ammo, factionId),
      },
      'damage'
    );
  }
  if ((def.weapon || entity.weapon) && research.has('upg_ai_telemetry')) {
    const name = getDefName(RESEARCH.upg_ai_telemetry, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.aiTelemetry', { name }, `${name} +20% ROF`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_ai_telemetry, factionId),
      },
      'speed'
    );
  }
  if (research.has('upg_sensors')) {
    const name = getDefName(RESEARCH.upg_sensors, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.sensors', { name }, `${name} +3 Sight`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_sensors, factionId),
      },
      'optics'
    );
  }
  if (research.has('upg_sat_optics')) {
    const name = getDefShort(RESEARCH.upg_sat_optics, factionId);
    const armed = Boolean(def.weapon || entity.weapon);
    pushBadge(
      buffs,
      {
        label: armed
          ? t('uiHud.stats.res.satOpticsArmed', { name }, `${name} +4 Sight / +20% RNG`)
          : t('uiHud.stats.res.satOptics', { name }, `${name} +4 Sight`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_sat_optics, factionId),
      },
      'optics'
    );
  }
  if (unitEntity && unitEntity.category === 'droid' && !faction.vitrixImmune && research.has('upg_rad_shield')) {
    const name = getDefName(RESEARCH.upg_rad_shield, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.radShield', { name }, `${name} +75%`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_rad_shield, factionId),
      },
      'hazard'
    );
  }
  if (!isBuilding && (entity.type === 'harvester' || entity.type === 'salvager') && research.has('upg_harv_boost')) {
    const name = getDefName(RESEARCH.upg_harv_boost, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.harvBoost', { name }, `${name} +35% · +15 Cap`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_harv_boost, factionId),
      },
      'yield'
    );
  }
  if (isBuilding && entity.type === 'refinery' && research.has('upg_crystal_cracking')) {
    const name = getDefName(RESEARCH.upg_crystal_cracking, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.crystalCracking', { name }, `${name} +25% Cap · +15% Purity`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_crystal_cracking, factionId),
      },
      'yield'
    );
  }
  if (isBuilding && entity.type === 'extractor' && research.has('upg_scrap_smelting')) {
    const name = getDefName(RESEARCH.upg_scrap_smelting, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.scrapSmelting', { name }, `${name} +25% Cap · +15% Yield`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_scrap_smelting, factionId),
      },
      'yield'
    );
  }
  if (
    (entity.type === 'refinery' ||
      entity.type === 'extractor' ||
      entity.type === 'harvester' ||
      entity.type === 'salvager') &&
    research.has('upg_logistics_net')
  ) {
    const name = getDefName(RESEARCH.upg_logistics_net, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.logisticsNet', { name }, `${name} -35% Unload · +50% Hopper`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_logistics_net, factionId),
      },
      'yield'
    );
  }
  if (
    buildingDef &&
    buildingDef.power > 0 &&
    (entity.type === 'yard' || entity.type === 'power') &&
    research.has('upg_power_grid')
  ) {
    const name = getDefName(RESEARCH.upg_power_grid, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.powerGrid', { name }, `${name} +30% Power`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_power_grid, factionId),
      },
      'emp'
    );
  }
  if (isBuilding && entity.type === 'obelisk' && research.has('upg_power_grid')) {
    const name = getDefShort(RESEARCH.upg_power_grid, factionId);
    const obelisk = getDefShort(BUILDINGS.obelisk, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.powerGridObelisk', { name, obelisk }, `${name} +20% ${obelisk} ROF`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_power_grid, factionId),
      },
      'speed'
    );
  }
  if ((entity.type === 'hive' || entity.type === 'swarmer') && research.has('upg_swarm_ai')) {
    const name = getDefName(RESEARCH.upg_swarm_ai, factionId);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.res.swarmAi', { name }, `${name} +6 Drones · +30% Spd`),
        kind: 'buff',
        title: getDefDesc(RESEARCH.upg_swarm_ai, factionId),
      },
      'speed'
    );
  }
  if (unitEntity && (unitEntity.selfRepairDronesMax ?? 0) > 0) {
    const curD = unitEntity.selfRepairDrones ?? unitEntity.selfRepairDronesMax ?? 0;
    const maxD = unitEntity.selfRepairDronesMax ?? curD;
    if (curD <= 0) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.repairDronesOffline', { max: maxD }, `Repair Drones 0/${maxD} · Offline`),
          kind: 'debuff',
          title: t(
            'uiHud.stats.badge.repairDronesOfflineTitle',
            undefined,
            'All onboard self-repair micro-drones have been destroyed.'
          ),
        },
        'repair'
      );
    } else {
      pushBadge(
        buffs,
        {
          label: unitEntity.selfRepairActive
            ? t(
                'uiHud.stats.badge.repairDronesActive',
                { cur: curD, max: maxD },
                `Repair Drones ${curD}/${maxD} · Active`
              )
            : t('uiHud.stats.badge.repairDrones', { cur: curD, max: maxD }, `Repair Drones ${curD}/${maxD}`),
          kind: unitEntity.selfRepairActive ? 'buff' : 'trait',
          ...(unitEntity.selfRepairActive ? { tone: 'repair' as const } : {}),
          title: t(
            'uiHud.stats.badge.repairDronesTitle',
            undefined,
            'Destroyable size-scaled micro-drones that slowly repair this unit out of combat.'
          ),
        },
        'repair'
      );
    }
  }
  if (buildingEntity && buildingDef?.isWall) {
    const wTier = buildingEntity.wallTier || 1;
    if (wTier >= 3) {
      const name = getDefName(RESEARCH.upg_wall_t3, factionId);
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.res.wallT3', { name }, `${name} T3 (+160% HP · -32% DMG · +14/s)`),
          kind: 'buff',
          title: getDefDesc(RESEARCH.upg_wall_t3, factionId),
        },
        'shield'
      );
    } else if (wTier === 2) {
      const name = getDefName(RESEARCH.upg_wall_t2, factionId);
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.res.wallT2', { name }, `${name} T2 (+75% HP · -20% DMG)`),
          kind: 'buff',
          title: getDefDesc(RESEARCH.upg_wall_t2, factionId),
        },
        'shield'
      );
    }
  }

  if (unitEntity && (unitEntity.type === 'logistics' || unitDef?.isLeviathan)) {
    const radius = unitDef?.commandAuraRadius ?? LOGISTICS.radius;
    stats.push({
      id: 'supportRange',
      label: t('uiHud.stats.label.range', undefined, 'RANGE'),
      value: t('uiHud.info.unit.tiles', { value: radius / TILE_SIZE }, '{value} TILES'),
      state: 'normal',
      delta: '',
    });
    if (unitEntity.type === 'logistics') {
      stats.push({
        id: 'repair',
        label: t('uiHud.info.stat.repair', undefined, 'REPAIR'),
        value: `${LOGISTICS.droneCount} × ${LOGISTICS.healRate}/s`,
        state: 'normal',
        delta: '',
      });
    } else if (ownView) {
      const count = boostedBy(sim, unitEntity);
      stats.push({
        id: 'boosted',
        label: t('uiHud.support.boosted', undefined, 'BOOSTED'),
        value: String(count),
        state: count ? 'buff' : 'normal',
        delta: '',
      });
      pushBadge(
        buffs,
        {
          label: unitEntity.hasRelicId
            ? t('uiHud.support.installed', undefined, 'Core installed')
            : t('uiHud.support.sealed', undefined, 'Sealed reactor'),
          kind: 'trait',
        },
        'aura'
      );
    }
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
      label: t('uiHud.stats.label.dmg', undefined, 'DMG'),
      value: shotLabel,
      delta: salvoCount > 1 ? formatSignedDelta(dmgDelta * salvoCount, 0) : formatSignedDelta(dmgDelta, 0),
      state: dmgDelta > 0 ? 'buff' : dmgDelta < 0 ? 'debuff' : 'normal',
      title: t(
        'uiHud.stats.dmgTitle',
        { base: `${baseShotDmg}${salvoCount > 1 ? `×${salvoCount}` : ''}`, pct: Math.round(dmgMult * 100) },
        `Base ${baseShotDmg}${salvoCount > 1 ? `×${salvoCount}` : ''} per salvo (${Math.round(dmgMult * 100)}% dmg mult)`
      ),
    });
    if (hazAccMult < 0.99) {
      pushBadge(
        buffs,
        { label: t('uiHud.stats.badge.steamCloud', undefined, 'Steam Cloud (-45% DMG)'), kind: 'debuff' },
        'hazard'
      );
    }

    const obeliskRateMult = isBuilding && entity.type === 'obelisk' && research.has('upg_power_grid') ? 1.2 : 1.0;
    const aiRateMult = research.has('upg_ai_telemetry') ? 1.2 : 1.0;
    const relicDefRateMult = isBuilding ? (relicBonuses?.defenseFireRateMult ?? 1.0) : 1.0;
    const scrapRateMult = unitEntity && (unitEntity.scrapTier ?? 0) >= 1 ? 1.15 : 1.0;
    const stratRateMult = (stratDir?.rofMult ?? 1.0) * (stratAdj?.bastionFireRateMult ?? 1.0);
    const totalRateMult = maintenance * obeliskRateMult * aiRateMult * relicDefRateMult * scrapRateMult * stratRateMult;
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
      label: t('uiHud.stats.label.dps', undefined, 'DPS'),
      value: `${effDps}/s`,
      delta: formatSignedDelta(dpsDelta, 1),
      state: dpsDelta > 0.15 ? 'buff' : dpsDelta < -0.15 ? 'debuff' : 'normal',
      title: t(
        'uiHud.stats.dpsTitle',
        { rof: (1 / effCd).toFixed(2), baseDps },
        `Fire rate ${(1 / effCd).toFixed(2)}/s (base DPS ${baseDps}/s)`
      ),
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
      label: t('uiHud.stats.label.range', undefined, 'RANGE'),
      value: minRange > 0 ? `${minRange}–${effRange}u` : `${effRange}u`,
      delta: formatSignedDelta(rngDelta, 1),
      state: rngDelta > 0.15 ? 'buff' : rngDelta < -0.15 ? 'debuff' : 'normal',
      title:
        minRange > 0
          ? t(
              'uiHud.stats.rangeMinTitle',
              { min: minRange, max: effRange, base: baseRange },
              `Weapon range ${minRange}u–${effRange}u (min blind spot ${minRange}u; base max ${baseRange}u)`
            )
          : t('uiHud.stats.rangeTitle', { base: baseRange }, `Weapon range in world units (base ${baseRange}u)`),
    });

    // Concise weapon trait tags
    if (minRange > 0) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.minRange', { min: minRange }, `Min Range ${minRange}u`),
          kind: 'trait',
          title: t(
            'uiHud.stats.trait.minRangeTitle',
            { min: minRange },
            `Cannot engage targets closer than ${minRange}u`
          ),
        },
        'optics'
      );
    }
    if (curW.canHitAir) {
      pushBadge(
        buffs,
        {
          label: curW.airOnly
            ? t('uiHud.stats.trait.airOnly', undefined, 'Air only')
            : t('uiHud.stats.trait.antiAir', undefined, 'Anti-Air'),
          kind: 'trait',
          title: curW.airOnly
            ? t('uiHud.stats.trait.airOnlyTitle', undefined, 'Targets aircraft only')
            : t('uiHud.stats.trait.antiAirTitle', undefined, 'Can engage aircraft'),
        },
        'optics'
      );
    }
    if ((curW.bonusVsVehicle || 1) > 1) {
      const pct = Math.round(((curW.bonusVsVehicle ?? 1) - 1) * 100);
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.vsArmor', { pct }, `+${pct}% vs Armor`), kind: 'trait' },
        'damage'
      );
    }
    const bonusVsSiege = Number(
      (curW as { bonusVsSiege?: number }).bonusVsSiege ?? (baseW as { bonusVsSiege?: number }).bonusVsSiege ?? 1
    );
    if (bonusVsSiege > 1) {
      const mult = Number(bonusVsSiege.toFixed(2));
      const pct = Math.round((bonusVsSiege - 1) * 100);
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.vsSiege', { mult }, `×${mult} vs Siege`),
          kind: 'trait',
          title: t('uiHud.stats.trait.vsSiegeTitle', { pct }, `+${pct}% vs Siege Striders, Rail-Tanks & Swarmers`),
        },
        'damage'
      );
    }
    if ((curW.bonusVsBuilding || 1) > 1) {
      const pct = Math.round(((curW.bonusVsBuilding ?? 1) - 1) * 100);
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.vsBuildings', { pct }, `+${pct}% vs Bldgs`), kind: 'trait' },
        'damage'
      );
    }
    if ((curW.bonusVsAir || 1) > 1) {
      const pct = Math.round(((curW.bonusVsAir ?? 1) - 1) * 100);
      pushBadge(buffs, { label: t('uiHud.stats.trait.vsAir', { pct }, `+${pct}% vs Air`), kind: 'trait' }, 'damage');
    }
    if ((curW.bonusVsDroid || 1) > 1) {
      const pct = Math.round(((curW.bonusVsDroid ?? 1) - 1) * 100);
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.vsDroids', { pct }, `+${pct}% vs Droids`), kind: 'trait' },
        'damage'
      );
    }
    if ((curW.splash || 0) > 0 && entity.type !== 'emptower') {
      const siegeSplash = unitEntity?.type === 'siege' ? (relicBonuses?.siegeSplashBonus ?? 0) : 0;
      const swarmSplashMult = curW.projectile === 'swarm' && hasSwarmUpgrade ? 1.3 : 1.0;
      const effSplash = round1((curW.splash + siegeSplash) * swarmSplashMult);
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.splash', { radius: effSplash }, `Splash ${effSplash}u`), kind: 'trait' },
        'damage'
      );
    }
    if (curW.empDuration) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.empStun', { sec: curW.empDuration }, `EMP Stun ${curW.empDuration}s`),
          kind: 'trait',
        },
        'emp'
      );
    }
    if (curW.interceptsSwarms) {
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.interceptsSwarms', undefined, 'Intercepts Swarms'), kind: 'trait' },
        'shield'
      );
    }
    if ((curW.prismSplitCount ?? 0) > 0) {
      const splitCount = curW.prismSplitCount ?? 0;
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.prismSplit', { count: splitCount }, `Prism Split ×${splitCount}`),
          kind: 'trait',
        },
        'chain'
      );
    }
    if (curW.piercingLine) {
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.piercingLine', undefined, 'Line-Piercing'), kind: 'trait' },
        'damage'
      );
    }
    if ((curW.corrosiveStacks ?? 0) > 0) {
      const corrosiveStacks = curW.corrosiveStacks ?? 0;
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.corrosive', { stacks: corrosiveStacks }, `Corrosive ×${corrosiveStacks}`),
          kind: 'trait',
        },
        'hazard'
      );
    }
    if (curW.fireOnMove) {
      pushBadge(buffs, { label: t('uiHud.stats.trait.fireOnMove', undefined, 'Fire on Move'), kind: 'trait' }, 'speed');
    }
    if ((curW.burnDps ?? 0) > 0) {
      const burnDps = curW.burnDps ?? 0;
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.incendiary', { dps: burnDps }, `Incendiary ${burnDps}/s`), kind: 'trait' },
        'hazard'
      );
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
      curBase *
        maintenance *
        empMult *
        craterMult *
        disMult *
        terMult *
        docSpdMult *
        dirSpdMult *
        harpoonMult *
        anchorMult
    );
    const spdDelta = effSpeed - baseSpeed;
    stats.push({
      id: 'speed',
      label: t('uiHud.stats.label.speed', undefined, 'SPEED'),
      value: `${effSpeed}`,
      delta: formatSignedDelta(spdDelta, 1),
      state: spdDelta > 0.15 ? 'buff' : spdDelta < -0.15 ? 'debuff' : 'normal',
      title: t('uiHud.stats.speedTitle', { base: baseSpeed }, `Move speed u/s (base ${baseSpeed})`),
    });

    if (unitEntity.hasRelicId && !unitDef.isLeviathan) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.relicCarrier', undefined, 'Relic Carrier (-35% SPD)'),
          kind: 'debuff',
          title: t(
            'uiHud.stats.badge.relicCarrierTitle',
            undefined,
            'Carrying a Singularity Core slows movement & reveals position'
          ),
        },
        'aura'
      );
    }
    if (terMult < 0.99) {
      const pct = Math.round((1 - terMult) * 100);
      pushBadge(
        buffs,
        { label: t('uiHud.stats.badge.terrainSlow', { pct }, `Terrain Slow (-${pct}% SPD)`), kind: 'debuff' },
        'hazard'
      );
    }
    if (craterMult < 0.95) {
      const pct = Math.round((1 - craterMult) * 100);
      pushBadge(
        buffs,
        { label: t('uiHud.stats.badge.craterRoughness', { pct }, `Crater Roughness (-${pct}% SPD)`), kind: 'debuff' },
        'hazard'
      );
    }
    if (disMult < 0.99) {
      const pct = Math.round((1 - disMult) * 100);
      pushBadge(
        buffs,
        { label: t('uiHud.stats.badge.ionTurbulence', { pct }, `Ion Turbulence (-${pct}% SPD)`), kind: 'debuff' },
        'hazard'
      );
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
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.compoundLockdown', undefined, 'Compound Lockdown (-60% DMG)'),
          kind: 'buff',
          tone: 'cover',
        },
        'shield'
      );
    }
    if ((stratAdj?.bastionArmorMult ?? 1.0) > 1.0) {
      incomingMult /= stratAdj?.bastionArmorMult ?? 1.0;
    }
  } else if (unitEntity) {
    if (sim.isUnitBehindFriendlyWall?.(unitEntity)) {
      incomingMult *= 0.7;
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.wallCover', undefined, 'Wall Cover (-30% DMG · +15% RNG)'),
          kind: 'buff',
          tone: 'cover',
        },
        'shield'
      );
    }
    const coverMult = sim.getCoverDamageMultiplier
      ? sim.getCoverDamageMultiplier(unitEntity)
      : getCoverDamageMultiplier(sim as Parameters<typeof getCoverDamageMultiplier>[0], unitEntity);
    if (coverMult < 0.999) {
      // Does not stack with wall cover: the stronger of the two applies
      incomingMult *= coverFieldMultiplierAfterWall(coverMult, Boolean(sim.isUnitBehindFriendlyWall?.(unitEntity)));
      const coverDrPct = Math.round((1 - coverMult) * 100);
      pushBadge(
        buffs,
        {
          label: t(
            'uiHud.stats.badge.coverField',
            { pct: coverDrPct },
            `Cover Field (-${coverDrPct}% DMG, all but radiation · not with Wall Cover)`
          ),
          kind: 'buff',
        },
        'shield'
      );
    }
    if ((relicBonuses?.armorMult ?? 1.0) > 1.0) incomingMult /= relicBonuses?.armorMult ?? 1.0;
    if ((stratDoc?.armorMult ?? 1.0) > 1.0) incomingMult /= stratDoc?.armorMult ?? 1.0;
    if ((leviAura?.armorMult ?? 1.0) > 1.0) {
      incomingMult /= leviAura?.armorMult ?? 1.0;
      const source = typeof leviAura?.sourceId === 'number' ? sim.unitById?.get(leviAura.sourceId) : undefined;
      const leviName = titleCaseShort(
        getDefShort(UNITS.leviathan, source ? (sim.teams?.[source.team]?.faction ?? factionId) : factionId)
      );
      pushBadge(
        buffs,
        {
          label: t(
            'uiHud.stats.badge.leviathanAura',
            { name: leviName },
            `${leviName} Aura (+30% DMG · −25% incoming)`
          ),
          kind: 'buff',
        },
        'aura'
      );
    }
  }
  const drPct = Math.round((1 - incomingMult) * 100);
  if (drPct > 0) {
    stats.push({
      id: 'armor',
      label: t('uiHud.stats.label.armorDr', undefined, 'ARMOR DR'),
      value: `${drPct}%`,
      delta: '',
      state: 'buff',
      title: t('uiHud.stats.armorDrTitle', { pct: drPct }, `Incoming damage reduced by ${drPct}%`),
    });
  }

  // Building Power & Production Speed & Storage
  if (buildingEntity && buildingDef) {
    if (buildingDef.power) {
      if (buildingEntity.poweredOff) {
        stats.push({
          id: 'power',
          label: t('uiHud.stats.label.power', undefined, 'POWER'),
          value: t('uiHud.stats.value.off', undefined, 'OFF'),
          delta: '',
          state: 'debuff',
          title: t('uiHud.stats.powerOffTitle', undefined, 'Manually powered down'),
        });
        pushBadge(
          buffs,
          { label: t('uiHud.stats.badge.poweredOff', undefined, 'Powered Off'), kind: 'debuff', tone: 'power' },
          'emp'
        );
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
          label: t('uiHud.stats.label.power', undefined, 'POWER'),
          value: `+${effPow}⚡`,
          delta: formatSignedDelta(powDelta, 0),
          state: powDelta > 0 ? 'buff' : powDelta < 0 ? 'debuff' : 'normal',
          title: t('uiHud.stats.powerOutputTitle', { base: buildingDef.power }, `Base +${buildingDef.power}⚡ output`),
        });
      } else {
        const facPowerDelta =
          entity.type === 'refinery' || entity.type === 'extractor'
            ? getFacilityPowerDelta(entity.type, buildingEntity.yardTier || 1)
            : 0;
        const effDraw = buildingDef.power + facPowerDelta;
        stats.push({
          id: 'power',
          label: t('uiHud.stats.label.power', undefined, 'POWER'),
          value: `${effDraw}⚡`,
          delta: facPowerDelta < 0 ? `${facPowerDelta}` : '',
          state: buildingEntity.lowPower || ts?.lowPower ? 'debuff' : 'normal',
          title:
            facPowerDelta < 0
              ? t(
                  'uiHud.stats.powerDrawTierTitle',
                  { base: buildingDef.power, delta: facPowerDelta },
                  `Base ${buildingDef.power}⚡ (${facPowerDelta}⚡ from tier upgrade)`
                )
              : t('uiHud.stats.powerDrawTitle', undefined, 'Grid power draw'),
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
        label: t('uiHud.stats.label.prodSpd', undefined, 'PROD SPD'),
        value: `${prodPct}%`,
        delta: formatSignedDelta(prodDelta, 0, '%'),
        state: prodDelta > 0 ? 'buff' : prodDelta < 0 ? 'debuff' : 'normal',
        title: ts?.lowPower
          ? t('uiHud.stats.prodSpdLowPowerTitle', undefined, 'Halved (-50%) due to Low Power')
          : t('uiHud.stats.prodSpdTitle', undefined, 'Effective training/construction speed'),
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
        label: t('uiHud.stats.label.yardTier', undefined, 'YARD TIER'),
        value: `T${yardTier}/4`,
        delta: '',
        state: yardTier > 1 ? 'buff' : 'normal',
        title: t(
          'uiHud.stats.yardTierTitle',
          { name: tierTitle, tier: yardTier },
          `${tierTitle} (Tier ${yardTier} of 4)`
        ),
      });
      stats.push({
        id: 'popcap',
        label: t('uiHud.stats.label.popCap', undefined, 'POP CAP'),
        value: t('uiHud.stats.value.popCap', { cap: popCap }, `+${popCap} POP`),
        delta: t('uiHud.stats.value.popPerYard', undefined, '+30/Yard'),
        state: yardTier > 1 ? 'buff' : 'normal',
        title: t(
          'uiHud.stats.popCapTitle',
          { yardName, maxCap: capacityLimit(sim.nomadicConfig?.maxYardCount) },
          '{yardName} capacity (+30 POP / extra Yard, max {maxCap})'
        ),
      });
    }

    if (entity.type === 'refinery' || entity.type === 'extractor') {
      const isRef = entity.type === 'refinery';
      const tier = clamp(Math.round(buildingEntity.yardTier || 1), 1, 3);
      const tierSpec = FACILITY_TIERS[entity.type][tier] || FACILITY_TIERS[entity.type][1];
      const tierSpecName = t(`lore.facilityTier.${entity.type}.${tier}`, undefined, tierSpec.name);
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
        label: t('uiHud.stats.label.tier', undefined, 'TIER'),
        value: `T${tier}/3`,
        delta: '',
        state: tier > 1 ? 'buff' : 'normal',
        title: t('uiHud.stats.facilityTierTitle', { name: tierSpecName, tier }, `${tierSpecName} (Tier ${tier} of 3)`),
      });
      stats.push({
        id: 'process',
        label: t('uiHud.stats.label.process', undefined, 'PROCESS'),
        value: `+${isRef ? (Number.isInteger(effRate) ? effRate : effRate.toFixed(1)) : effRate.toFixed(1)}/s`,
        delta: formatSignedDelta(rateDelta, 1),
        state: rateDelta > 0.05 ? 'buff' : rateDelta < -0.05 ? 'debuff' : 'normal',
        title: isRef
          ? t(
              'uiHud.stats.processRefTitle',
              { base: baseRate, tier },
              `Effective Vitrix refining cap (base +${baseRate}/s at T${tier})`
            )
          : t(
              'uiHud.stats.processExtTitle',
              { base: baseRate, tier },
              `Effective Scrap smelting cap (base +${baseRate}/s at T${tier})`
            ),
      });
      stats.push({
        id: 'sloteff',
        label: t('uiHud.stats.label.slotEff', undefined, 'SLOT EFF'),
        value: `${slotPct}%`,
        delta: rank > 1 ? `#${rank}` : '',
        state: slotWeight < 0.99 ? 'debuff' : 'normal',
        title: t(
          'uiHud.stats.slotEffTitle',
          { rank },
          `Facility rank #${rank} (highest-tier facilities claim top efficiency slots first)`
        ),
      });
      stats.push({
        id: 'hopper',
        label: t('uiHud.stats.label.hopper', undefined, 'HOPPER'),
        value: isRef
          ? t('uiHud.stats.value.hopperRaw', { cap: hopperCap }, `+${hopperCap} RAW`)
          : t('uiHud.stats.value.hopperScrap', { cap: hopperCap }, `+${hopperCap} SCRAP`),
        delta: hopperDelta > 0 ? `+${hopperDelta}` : '',
        state: hopperDelta > 0 ? 'buff' : 'normal',
        title: isRef
          ? t('uiHud.stats.hopperRefTitle', undefined, 'Raw Vitrix logistics buffer capacity provided by this facility')
          : t('uiHud.stats.hopperExtTitle', undefined, 'Raw Scrap logistics buffer capacity provided by this facility'),
      });
      if (purityMult > 1.005) {
        const purityPct = Math.round(purityMult * 100);
        stats.push({
          id: 'purity',
          label: t('uiHud.stats.label.purity', undefined, 'PURITY'),
          value: `${purityPct}%`,
          delta: `+${purityPct - 100}%`,
          state: 'buff',
          title: isRef
            ? t('uiHud.stats.purityRefTitle', undefined, 'Refined Credits yielded per unit of Raw Vitrix')
            : t('uiHud.stats.purityExtTitle', undefined, 'Smelted Alloy yielded per unit of Raw Scrap'),
        });
      }
      if (!isRef) {
        if (SALVAGE_SMELTER_RATE > 0) {
          const yieldMult = (relicBonuses?.yieldMult ?? 1.0) * (stratDoc?.salvageMult ?? 1.0);
          const effAlloy = round1(SALVAGE_SMELTER_RATE * yieldMult * (ts?.lowPower ? 0.5 : 1.0));
          pushAlloyRateStat(
            stats,
            effAlloy,
            SALVAGE_SMELTER_RATE,
            t(
              'uiHud.stats.alloyBaseTitle',
              { base: SALVAGE_SMELTER_RATE },
              `Base +${SALVAGE_SMELTER_RATE}/s continuous Alloy income`
            )
          );
        }
        stats.push({
          id: 'smelt',
          label: t('uiHud.stats.label.smelt', undefined, 'SMELT'),
          value: `+${SMELTER_ALLOY_PER_SEC}/s`,
          delta: '',
          state: 'normal',
          title: t(
            'uiHud.stats.smeltTitle',
            { vtxPerAlloy: SMELTER_VTX_PER_ALLOY, pct: Math.round(SMELTER_VTX_RESERVE_FRAC * 100) },
            `Spare-capacity valve: smelts overflow VTX into Alloy (${SMELTER_VTX_PER_ALLOY} VTX : 1 Alloy) when Raw Scrap is empty and VTX storage is ${Math.round(SMELTER_VTX_RESERVE_FRAC * 100)}% full or more`
          ),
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
        label: t('uiHud.stats.label.vtx', undefined, 'VTX'),
        value: `+$${effVtx}/s`,
        delta: formatSignedDelta(vDelta, 1),
        state: vDelta > 0.05 ? 'buff' : vDelta < -0.05 ? 'debuff' : 'normal',
        title: t(
          'uiHud.stats.geothermalVtxTitle',
          { base: buildingDef.creditsPerSec },
          `Base +$${buildingDef.creditsPerSec}/s geothermal Vitrix income`
        ),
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
      pushAlloyRateStat(
        stats,
        effAlloy,
        buildingDef.alloyRate,
        t(
          'uiHud.stats.geothermalAlloyTitle',
          { base: buildingDef.alloyRate },
          `Base +${buildingDef.alloyRate}/s geothermal Alloy income`
        )
      );
    }
    if (buildingDef.storage) {
      const siloT2 = entity.type === 'silo' && (buildingEntity.yardTier || 1) >= 2;
      const cap = siloT2 ? SILO_TIER2_UPGRADE.silo.storage : buildingDef.storage;
      const capDelta = cap - buildingDef.storage;
      stats.push({
        id: 'storage',
        label: t('uiHud.stats.label.vtxCap', undefined, 'VTX CAP'),
        value: `+$${cap}`,
        delta: capDelta > 0 ? `+$${capDelta}` : '',
        state: capDelta > 0 ? 'buff' : 'normal',
        title: siloT2
          ? t(
              'uiHud.stats.vtxCapT2Title',
              { cap, base: buildingDef.storage },
              `Tier 2 storage (+$${cap} VTX cap, base +$${buildingDef.storage})`
            )
          : undefined,
      });
    }
    if (buildingDef.alloyStorage) {
      const siloT2 = entity.type === 'alloysilo' && (buildingEntity.yardTier || 1) >= 2;
      const cap = siloT2 ? SILO_TIER2_UPGRADE.alloysilo.alloyStorage : buildingDef.alloyStorage;
      const capDelta = cap - buildingDef.alloyStorage;
      stats.push({
        id: 'alloycap',
        label: t('uiHud.stats.label.alloyCap', undefined, 'ALLOY CAP'),
        value: `+${cap}`,
        delta: capDelta > 0 ? `+${capDelta}` : '',
        state: capDelta > 0 ? 'buff' : 'normal',
        title: siloT2
          ? t(
              'uiHud.stats.alloyCapT2Title',
              { cap, base: buildingDef.alloyStorage },
              `Tier 2 storage (+${cap} Alloy cap, base +${buildingDef.alloyStorage})`
            )
          : undefined,
      });
    }
    if (entity.type === 'repairbay') {
      stats.push({
        id: 'heal',
        label: t('uiHud.stats.label.heal', undefined, 'HEAL'),
        value: `${buildingDef.healRate || 26}/s`,
        delta: '',
        state: 'normal',
        title: t(
          'uiHud.stats.healRadiusTitle',
          { radius: buildingDef.healRadius || 28 },
          `Radius ${buildingDef.healRadius || 28}u`
        ),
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
      stats.push({
        id: 'shield',
        label: t('uiHud.stats.label.domeShld', undefined, 'DOME SHLD'),
        value: `${shCur}/${shMax}`,
        delta: '',
        state: 'normal',
      });
    }
    if (entity.type === 'launchpad') {
      const stageLabels: Record<string, string> = {
        empty: t('uiHud.starship.stage.empty', undefined, 'EMPTY PAD'),
        building_rocket: t('uiHud.starship.stage.building_rocket', undefined, 'BUILDING STARSHIP'),
        rocket_ready: t('uiHud.starship.stage.rocket_ready', undefined, 'STARSHIP READY'),
        building_sat: t('uiHud.starship.stage.building_sat', undefined, 'LOADING STARSHIELD'),
        ready_to_launch: t('uiHud.starship.stage.ready_to_launch', undefined, 'ARMED FOR LAUNCH'),
        launching: t('uiHud.starship.stage.launching', undefined, 'FLIGHT ACTIVE'),
      };
      const st = String(buildingEntity.rocketStage || 'empty');
      const mPhase = String(buildingEntity.missionPhase || '');
      const phaseTxt =
        st === 'launching' && mPhase && STARSHIP_PHASE_LABELS[mPhase]
          ? STARSHIP_PHASE_LABELS[mPhase]
          : stageLabels[st] || st.toUpperCase();
      stats.push({
        id: 'launchpad_stage',
        label: t('uiHud.stats.label.gantry', undefined, 'GANTRY'),
        value: phaseTxt,
        delta: '',
        state: st === 'ready_to_launch' || st === 'launching' ? 'buff' : 'normal',
      });
      const flights = Number(buildingEntity.flightCount) || 0;
      if (flights > 0) {
        pushBadge(
          buffs,
          {
            label: t('uiHud.stats.badge.flightProven', { count: flights }, `FLIGHT-PROVEN ×${flights}`),
            kind: 'buff',
            title:
              flights === 1
                ? t(
                    'uiHud.stats.badge.flightProvenTitleOne',
                    { count: flights },
                    `Completed ${flights} reusable Starship mission with Mechazilla recovery`
                  )
                : t(
                    'uiHud.stats.badge.flightProvenTitleOther',
                    { count: flights },
                    `Completed ${flights} reusable Starship missions with Mechazilla recovery`
                  ),
          },
          'drop'
        );
      }
    }
    if (stratAdj?.tags?.includes('power_district')) {
      const powerBonus = stratAdj.powerBonus ?? 0;
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.powerDistrict', { bonus: powerBonus }, `Power District +${powerBonus}⚡`),
          kind: 'buff',
          title: t('uiHud.stats.badge.powerDistrictTitle', undefined, 'Adjacent production/tech hub boost'),
        },
        'emp'
      );
    }
    if (stratAdj?.tags?.includes('powered_hub')) {
      const pct = Math.round(((stratAdj.prodSpeedMult ?? 1) - 1) * 100);
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.gridAdjacent', { pct }, `Grid Adjacent +${pct}% Prod`),
          kind: 'buff',
          title: t('uiHud.stats.badge.gridAdjacentTitle', undefined, 'Adjacent Power Plant speed boost'),
        },
        'speed'
      );
    }
    if (stratAdj?.wallBastionBonus) {
      const rofPct = Math.round(((stratAdj.bastionFireRateMult ?? 1) - 1) * 100);
      const armPct = Math.round(((stratAdj.bastionArmorMult ?? 1) - 1) * 100);
      pushBadge(
        buffs,
        {
          label: t(
            'uiHud.stats.badge.wallBastion',
            { rofPct, armPct },
            `Wall Bastion (+${rofPct}% ROF · +${armPct}% Armor)`
          ),
          kind: 'buff',
          tone: 'cover',
          title: t('uiHud.stats.badge.wallBastionTitle', undefined, 'Protected by adjacent fortress wall'),
        },
        'shield'
      );
    } else if (stratAdj?.tags?.includes('relay_boost')) {
      const rofPct = Math.round(((stratAdj.bastionFireRateMult ?? 1.15) - 1) * 100);
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.relayBoost', { pct: rofPct }, `Relay Boost (+${rofPct}% ROF)`),
          kind: 'buff',
          title: t('uiHud.stats.badge.relayBoostTitle', undefined, 'Boosted by adjacent Grid Relay Pylon'),
        },
        'speed'
      );
    }
  }

  // Harvester economy stats
  if (unitEntity && unitDef && entity.type === 'harvester') {
    const harvestMult = faction.harvestMult ?? faction.harvestRateMult ?? 1.0;
    const baseHarvestRate = unitDef.harvestRate ?? 1.8;
    const effRate = round1((unitEntity.harvestRate ?? baseHarvestRate) * harvestMult);
    const rateDelta = effRate - (unitDef.harvestRate || effRate);
    stats.push({
      id: 'harvest',
      label: t('uiHud.stats.label.harvest', undefined, 'HARVEST'),
      value: `${effRate}/s`,
      delta: formatSignedDelta(rateDelta, 1),
      state: rateDelta > 0.05 ? 'buff' : 'normal',
      title: t(
        'uiHud.stats.harvestTitle',
        { base: baseHarvestRate },
        `Vitrix extraction rate (base ${baseHarvestRate}/s)`
      ),
    });
    const baseCargoCap = unitDef.cargoCapacity ?? 35;
    const effCap = Math.round(unitEntity.cargoCapacity ?? baseCargoCap);
    const capDelta = effCap - (unitDef.cargoCapacity || effCap);
    stats.push({
      id: 'cargo',
      label: t('uiHud.stats.label.capacity', undefined, 'CAPACITY'),
      value: `${effCap}`,
      delta: formatSignedDelta(capDelta, 0),
      state: capDelta > 0 ? 'buff' : 'normal',
      title: t('uiHud.stats.cargoTitle', { base: baseCargoCap }, `Max Vitrix load per trip (base ${baseCargoCap})`),
    });
  }

  // Salvager economy stats
  if (unitEntity && unitDef && (entity.type === 'salvager' || unitDef.isSalvager)) {
    const baseRate = unitDef.gatherRate ?? 4.0;
    const effRate = round1(unitEntity.gatherRate ?? baseRate);
    const rateDelta = effRate - baseRate;
    stats.push({
      id: 'salvage',
      label: t('uiHud.stats.label.salvage', undefined, 'SALVAGE'),
      value: `${effRate.toFixed(1)}/s`,
      delta: formatSignedDelta(rateDelta, 1),
      state: rateDelta > 0.05 ? 'buff' : 'normal',
      title: t(
        'uiHud.stats.salvageTitle',
        { base: baseRate.toFixed(1) },
        `Raw Scrap extraction rate (base ${baseRate.toFixed(1)}/s)`
      ),
    });
    const baseCap = unitDef.cargoCap ?? unitDef.cargoCapacity ?? 32;
    const effCap = Math.round(unitEntity.cargoCap ?? unitEntity.cargoCapacity ?? baseCap);
    const capDelta = effCap - baseCap;
    stats.push({
      id: 'cargocap',
      label: t('uiHud.stats.label.cargoCap', undefined, 'CARGO CAP'),
      value: `${effCap}`,
      delta: formatSignedDelta(capDelta, 0),
      state: capDelta > 0 ? 'buff' : 'normal',
      title: t('uiHud.stats.cargoCapTitle', { base: baseCap }, `Max Raw Scrap load per trip (base ${baseCap})`),
    });
  }

  // Unit Population Cost
  if (unitEntity && unitDef) {
    const popCost = formatNumber(unitEntity.popCost ?? unitDef.popCost ?? 1);
    stats.push({
      id: 'popcost',
      label: t('uiHud.stats.label.popCost', undefined, 'POP COST'),
      value: popCost,
      delta: '',
      state: 'normal',
      title: t('uiHud.stats.popCostTitle', { cost: popCost }, `Uses ${popCost} population capacity`),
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
      const rankName = getVetRankName(unitEntity.vetRank || 0, factionId);
      pushBadge(
        buffs,
        {
          label: vet.regen
            ? t(
                'uiHud.stats.badge.veterancyRegen',
                { name: rankName, pct: rankPct, regen: vet.regen },
                `${rankName} (+${rankPct}% HP & DMG · +${vet.regen}/s)`
              )
            : t('uiHud.stats.badge.veterancy', { name: rankName, pct: rankPct }, `${rankName} (+${rankPct}% HP & DMG)`),
          kind: 'buff',
          tone: 'veterancy',
        },
        'veterancy'
      );
    }
    const vetRank = Math.max(0, Math.min(2, Math.round(unitEntity.vetRank || 0)));
    const vetXp = Math.max(0, Math.round(Number((unitEntity as { vetXp?: number }).vetXp ?? 0)));
    if (baseW || vetRank > 0 || vetXp > 0) {
      if (vetRank >= 2) {
        stats.push({
          id: 'vetxp',
          label: t('uiHud.stats.label.veterancy', undefined, 'VETERANCY'),
          value: t('uiHud.stats.value.maxRank', undefined, 'MAX RANK'),
          delta: '',
          state: 'buff',
          title: t(
            'uiHud.stats.vetMaxTitle',
            { rank: getVetRankName(2, factionId), dmg: formatInteger(vetXp) },
            `${getVetRankName(2, factionId)} (${formatInteger(vetXp)} DMG dealt)`
          ),
        });
      } else {
        const nextRank = vetRank + 1;
        const nextSpec = VETERANCY[nextRank] as ({ xpMult?: number } & (typeof VETERANCY)[number]) | undefined;
        const xpMult =
          typeof nextSpec?.xpMult === 'number' && nextSpec.xpMult > 0 ? nextSpec.xpMult : nextRank === 1 ? 4.0 : 10.0;
        const threshold = Math.round(Math.max(100, baseHp) * xpMult);
        stats.push({
          id: 'vetxp',
          label: t('uiHud.stats.label.veterancy', undefined, 'VETERANCY'),
          value: t(
            'uiHud.stats.value.vetProgress',
            { cur: formatInteger(vetXp), total: formatInteger(threshold) },
            `${formatInteger(vetXp)} / ${formatInteger(threshold)} DMG`
          ),
          delta: '',
          state: vetRank > 0 ? 'buff' : 'normal',
          title: t(
            'uiHud.stats.vetNextTitle',
            { rank: getVetRankName(nextRank, factionId), mult: xpMult },
            `Damage dealt toward ${getVetRankName(nextRank, factionId)} (${xpMult}× base HP)`
          ),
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
      label: t('uiHud.stats.label.regen', undefined, 'REGEN'),
      value: `+${regenPerSec}/s`,
      delta: '',
      state: 'buff',
      title: t('uiHud.stats.regenTitle', undefined, 'Passive self-repair'),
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
      label: t('uiHud.stats.label.radShld', undefined, 'RAD SHLD'),
      value: `${radVal}%`,
      delta: formatSignedDelta(rDelta, 0, '%'),
      state: rDelta > 0 ? 'buff' : 'normal',
      title: t('uiHud.stats.radShldTitle', { base: baseRad }, `Vitrix radiation resistance (base ${baseRad}%)`),
    });
  }

  // Sight radius
  const baseSight = def.sight || 0;
  const effSight = Math.round(entity.sight ?? baseSight);
  if (baseSight > 0 || effSight > 0) {
    const sightDelta = effSight - baseSight;
    stats.push({
      id: 'sight',
      label: t('uiHud.stats.label.sight', undefined, 'SIGHT'),
      value: `${effSight}T`,
      delta: formatSignedDelta(sightDelta, 0),
      state: sightDelta > 0 ? 'buff' : sightDelta < 0 ? 'debuff' : 'normal',
      title: t('uiHud.stats.sightTitle', { base: baseSight }, `Fog of War vision radius in tiles (base ${baseSight}T)`),
    });
  }

  // Activity and grid chips, toned by kind (#134)
  if (unitEntity) {
    const st = String(unitEntity.state || '').toUpperCase();
    if (HARVEST_STATES.has(st)) {
      pushBadge(
        buffs,
        { label: t('uiHud.stats.badge.harvesting', undefined, 'Harvesting'), kind: 'trait', tone: 'harvest' },
        'yield'
      );
    } else if (st === 'IDLE') {
      pushBadge(buffs, { label: t('uiHud.stats.badge.idle', undefined, 'Idle'), kind: 'trait', tone: 'idle' }, 'trait');
    }
  } else if (
    buildingEntity &&
    buildingDef &&
    (buildingDef.power || 0) < 0 &&
    ts?.lowPower &&
    !buildingEntity.poweredOff
  ) {
    pushBadge(
      buffs,
      { label: t('uiHud.stats.badge.lowPower', undefined, 'Low Power (-50% Speed)'), kind: 'debuff', tone: 'power' },
      'emp'
    );
  }

  // Unit movement/utility traits & active team macro buffs
  if (unitEntity && unitDef) {
    if (unitDef.flying) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.airborne', undefined, 'Airborne'),
          kind: 'trait',
          title: t('uiHud.stats.trait.airborneTitle', undefined, 'Flies over cliffs, rivers & walls'),
        },
        'speed'
      );
    } else if (unitDef.maglev) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.maglevHover', undefined, 'Maglev Hover'),
          kind: 'trait',
          title: t('uiHud.stats.trait.maglevHoverTitle', undefined, 'Glides over deep water, fords and acid channels'),
        },
        'speed'
      );
    } else if (unitDef.movementClass === 'hover' || unitDef.canCrossWater || unitEntity.canCrossWater) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.trait.hover', undefined, 'Hover'),
          kind: 'trait',
          title: t('uiHud.stats.trait.hoverTitle', undefined, 'Glides smoothly across water and acid channels'),
        },
        'speed'
      );
    }
    if (unitDef.isEngineer) {
      pushBadge(
        buffs,
        { label: t('uiHud.stats.trait.captureRepair', undefined, 'Capture & Repair'), kind: 'trait' },
        'repair'
      );
    }
    const isCloakedActive =
      Boolean(unitEntity.cloaked || unitEntity.stealthed) &&
      !((unitEntity.firingRevealTimer ?? 0) > 0) &&
      !((unitEntity.exposedTimer ?? 0) > 0);
    if (isCloakedActive) {
      pushBadge(buffs, { label: t('uiHud.stats.badge.cloaked', undefined, 'CLOAKED'), kind: 'buff' }, 'optics');
    }
    if (unitEntity.anchored) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.anchored', undefined, 'ANCHORED'),
          kind: 'buff',
          title: t('uiHud.stats.badge.anchoredTitle', undefined, '+35% range, +1.4 splash, molten slag shells'),
        },
        'damage'
      );
    }
    if ((unitEntity.scrapTier ?? 0) >= 1) {
      const tier = Math.min(2, Math.floor(unitEntity.scrapTier ?? 1));
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.scrapTier', { tier }, `SCRAP T${tier}`),
          kind: 'buff',
          title:
            tier >= 2
              ? t('uiHud.stats.badge.scrapT2Title', undefined, '+30% HP, +25% DMG, Nitro-Core blast')
              : t('uiHud.stats.badge.scrapT1Title', undefined, '+15% HP, +15% ROF'),
        },
        'veterancy'
      );
    }
    if ((unitEntity.harpoonedTimer ?? 0) > 0) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.harpooned', undefined, 'HARPOONED'),
          kind: 'debuff',
          title: t('uiHud.stats.badge.harpoonedTitle', undefined, 'Tethered by Tow-Rig (-60% speed)'),
        },
        'hazard'
      );
    }
    if ((unitEntity.morphProgress ?? 0) > 0) {
      const pct = Math.round(clamp(unitEntity.morphProgress ?? 0, 0, 1) * 100);
      pushBadge(buffs, { label: t('uiHud.stats.badge.morph', { pct }, `MORPH ${pct}%`), kind: 'buff' }, 'aura');
    }
    if (unitEntity.packedBuildingType) {
      const bDef = BUILDINGS[unitEntity.packedBuildingType];
      const packedName = bDef
        ? getDefShort(bDef, factionId).toUpperCase()
        : unitEntity.packedBuildingType.toUpperCase();
      pushBadge(
        buffs,
        { label: t('uiHud.stats.badge.packed', { name: packedName }, `PACKED ${packedName}`), kind: 'trait' },
        'trait'
      );
    }
    if (chitinAcidSurgeBonus) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.acidSurge', { pct: chitinAcidSurgePct }, `Acid Surge +${chitinAcidSurgePct}% HP`),
          kind: 'buff',
          title: t(
            'uiHud.stats.badge.acidSurgeTitle',
            { pct: chitinAcidSurgePct },
            `Immune to Acid Seep Surge; +${chitinAcidSurgePct}% max HP while surge is active`
          ),
        },
        'shield'
      );
    }
    if (unitEntity.pathBlocked) {
      const blockedLabel =
        unitEntity.pathBlockedReason === 'no_path' ||
        unitEntity.pathBlockedReason === 'blocked' ||
        !unitEntity.pathBlockedReason
          ? formatPathBlockedReason(unitEntity.pathBlockedReason)
          : unitEntity.pathBlockedReason;
      pushBadge(
        buffs,
        {
          label: blockedLabel,
          kind: 'debuff',
          title: t(
            'uiHud.stats.badge.pathBlockedTitle',
            undefined,
            'Worker cannot find a clear path to its Refinery, Smelter, or resource node. Clear obstacles or place a Wall Gate.'
          ),
        },
        'hazard'
      );
    }
  }

  // Faction-asymmetry live building & status badges
  if (buildingEntity) {
    const fStacks = Math.max(
      0,
      Math.min(2, Math.round(Number(buildingEntity.furnaceStacks ?? stratAdj?.furnaceStacks ?? 0)))
    );
    if (fStacks >= 1) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.furnace', { stacks: fStacks }, `FURNACE x${fStacks}`),
          kind: 'buff',
          title:
            fStacks >= 2
              ? t('uiHud.stats.badge.furnaceT2Title', undefined, 'Redline Overpressure (+35% prod / +25% turret ROF)')
              : t('uiHud.stats.badge.furnaceT1Title', undefined, 'Stoked Overpressure (+20% prod / +15% turret ROF)'),
        },
        'speed'
      );
    }
    const hTier = Math.max(0, Math.round(Number(buildingEntity.harmonicTier ?? 0)));
    if (hTier >= 1) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.harmonic', { tier: hTier }, `HARMONIC +${hTier}`),
          kind: 'buff',
          title: t('uiHud.stats.badge.harmonicTitle', { tier: hTier }, `Photonic Lattice Harmonic Tier ${hTier}`),
        },
        'chain'
      );
    }
    const siphonPow = Math.round(Number(buildingEntity.siphonPower ?? 0));
    if (siphonPow > 0) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.siphon', { power: siphonPow }, `SIPHON +${siphonPow}⚡`),
          kind: 'buff',
          title: t('uiHud.stats.badge.siphonTitle', undefined, 'Bootleg Grid Siphon bonus power'),
        },
        'emp'
      );
    }
    if ((buildingEntity.freezeTimer ?? 0) > 0) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.frozen', undefined, 'FROZEN -25%'),
          kind: 'debuff',
          title: t('uiHud.stats.badge.frozenTitle', undefined, 'Regulatory Freeze (-25% queue speed)'),
        },
        'hazard'
      );
    }
    if ((buildingEntity.armorFractureTimer ?? 0) > 0) {
      pushBadge(
        buffs,
        {
          label: t('uiHud.stats.badge.fractured', undefined, 'FRACTURED'),
          kind: 'debuff',
          title: t('uiHud.stats.badge.fracturedTitle', undefined, 'Slag-fractured armor (+40% damage taken)'),
        },
        'hazard'
      );
    }
  }

  // Shared tactical marks & Corrosive Bile debuff (units & buildings)
  const bileStacks = Math.max(0, Math.round(Number((entity as { corrosionStacks?: number }).corrosionStacks ?? 0)));
  if (bileStacks > 0) {
    const pct = bileStacks * 12;
    const dps = bileStacks * 6;
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.badge.bile', { pct }, `BILE -${pct}%`),
        kind: 'debuff',
        title:
          bileStacks === 1
            ? t(
                'uiHud.stats.badge.bileTitleOne',
                { stacks: bileStacks, pct, dps },
                `Corrosive Bile (${bileStacks} stack: +${pct}% damage taken, ${dps} DPS)`
              )
            : t(
                'uiHud.stats.badge.bileTitleOther',
                { stacks: bileStacks, pct, dps },
                `Corrosive Bile (${bileStacks} stacks: +${pct}% damage taken, ${dps} DPS)`
              ),
      },
      'hazard'
    );
  }
  if (Number((entity as { bountyTimer?: number }).bountyTimer ?? 0) > 0) {
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.badge.bounty', undefined, 'BOUNTY'),
        kind: 'debuff',
        title: t('uiHud.stats.badge.bountyTitle', undefined, 'Scrap Bounty Mark (+50 VTX / +20 Alloy on kill)'),
      },
      'yield'
    );
  }
  if (Number((entity as { thermalMarkTimer?: number }).thermalMarkTimer ?? 0) > 0) {
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.badge.thermal', undefined, 'THERMAL'),
        kind: 'debuff',
        title: t('uiHud.stats.badge.thermalTitle', undefined, 'Thermal Vulnerability (+15% damage taken)'),
      },
      'hazard'
    );
  }
  if (Number((entity as { preyMarkTimer?: number }).preyMarkTimer ?? 0) > 0) {
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.badge.prey', undefined, 'PREY'),
        kind: 'debuff',
        title: t('uiHud.stats.badge.preyTitle', undefined, 'Prey Scent (+20% Chitin chase speed)'),
      },
      'hazard'
    );
  }

  const relicEffects = resolveRelicActiveEffects(relicBonuses, factionId);
  const relicEffectLabels = relicEffects.map((e) => e.label);
  const socketedRelics = buildingEntity
    ? (sim.relics?.relics || sim.relics?.cores || []).filter((r) => r && r.socketBuildingId === buildingEntity.id)
    : [];
  const socketedCount = socketedRelics.length || (buildingEntity ? buildingEntity.socketedCores || 0 : 0);

  if (buildingEntity && socketedCount > 0) {
    const housingLabel =
      socketedCount === 1
        ? t(
            'uiHud.stats.badge.vaultHousingOne',
            { count: socketedCount },
            `Vault Housing: ${socketedCount} Singularity Core`
          )
        : t(
            'uiHud.stats.badge.vaultHousingOther',
            { count: socketedCount },
            `Vault Housing: ${socketedCount} Singularity Cores`
          );
    const housingTitle =
      relicEffectLabels.length > 0
        ? t(
            'uiHud.stats.badge.vaultHousingActiveTitle',
            { effects: relicEffectLabels.join('\n') },
            `Active Core Vault Bonuses:\n${relicEffectLabels.join('\n')}`
          )
        : socketedCount === 1
          ? t(
              'uiHud.stats.badge.vaultHousingEmptyOne',
              { count: socketedCount },
              `${socketedCount} Singularity Core socketed in this structure`
            )
          : t(
              'uiHud.stats.badge.vaultHousingEmptyOther',
              { count: socketedCount },
              `${socketedCount} Singularity Cores socketed in this structure`
            );
    pushBadge(buffs, { label: housingLabel, kind: 'buff', title: housingTitle }, 'aura');
    const tierNum = relicBonuses?.tier || 1;
    for (let i = 0; i < relicEffects.length; i++) {
      pushBadge(
        buffs,
        {
          label: relicEffects[i].label,
          kind: 'buff',
          title: t(
            'uiHud.stats.badge.vaultTierBonusTitle',
            { tier: tierNum },
            `Singularity Vault Tier ${tierNum} Bonus`
          ),
        },
        relicEffects[i].icon
      );
    }
  } else if (relicBonuses && relicBonuses.tier > 0) {
    // One short chip: the team-wide bonuses are in its tooltip and the core vault panel, so the
    // inspector never carries a line wider than the card.
    const cCount = relicBonuses.coreCount;
    const label =
      cCount === 1
        ? t(
            'uiHud.stats.badge.relicVaultOne',
            { tier: relicBonuses.tier, count: cCount },
            `Relic Vault T${relicBonuses.tier} · ${cCount} Core`
          )
        : t(
            'uiHud.stats.badge.relicVaultOther',
            { tier: relicBonuses.tier, count: cCount },
            `Relic Vault T${relicBonuses.tier} · ${cCount} Cores`
          );
    const title =
      relicEffectLabels.length > 0
        ? t(
            'uiHud.stats.badge.relicVaultActiveTitle',
            { tier: relicBonuses.tier, effects: relicEffectLabels.join('\n') },
            `Singularity Vault Tier ${relicBonuses.tier} Active Bonuses:\n${relicEffectLabels.join('\n')}`
          )
        : t(
            'uiHud.stats.badge.relicVaultGlobalTitle',
            { tier: relicBonuses.tier },
            `Singularity Vault Tier ${relicBonuses.tier} global team bonus active`
          );
    pushBadge(buffs, { label, kind: 'buff', title }, 'aura');
  }
  const dirId = stratDir?.activeId ?? stratDir?.id;
  if (dirId) {
    const dirLore = getDirectiveText(String(dirId), factionId);
    const dirName = dirLore.name !== String(dirId) ? dirLore.name : stratDir?.label || stratDir?.name || String(dirId);
    pushBadge(
      buffs,
      { label: t('uiHud.stats.badge.directive', { name: dirName }, `Directive: ${dirName}`), kind: 'buff' },
      'aura'
    );
  }
  const docId = stratDoc?.doctrineId ?? stratDoc?.id;
  if (docId) {
    const docName = t(`lore.doctrine.${docId}.name`, undefined, stratDoc?.label || stratDoc?.name || String(docId));
    pushBadge(
      buffs,
      { label: t('uiHud.stats.badge.doctrine', { name: docName }, `Doctrine: ${docName}`), kind: 'buff' },
      'aura'
    );
  }
  if (
    wonderBonus?.active &&
    (unitEntity || entity.type === 'wonder' || buildingDef?.trains || entity.type === 'yard')
  ) {
    pushBadge(
      buffs,
      { label: t('uiHud.stats.badge.sovereigntyAura', undefined, 'Sovereignty Aura (+10% DMG & Prod)'), kind: 'buff' },
      'aura'
    );
  }
  if (unitEntity && (unitEntity.overshield ?? 0) > 0 && (unitEntity.overshieldTimer ?? 0) > 0) {
    const shld = Math.round(unitEntity.overshield!);
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.badge.nanoOvershield', { shield: shld }, `Nano Overshield (${shld} SHLD)`),
        kind: 'buff',
      },
      'shield'
    );
  }
  if ((entity.empTimer || 0) > 0.05) {
    pushBadge(
      buffs,
      {
        label: t('uiHud.stats.badge.empDisrupted', undefined, 'EMP Disrupted (-65% SPD · Weapons Offline)'),
        kind: 'debuff',
        tone: 'emp',
      },
      'emp'
    );
  }

  const description = getDefDesc(def, factionId) || def.desc || '';
  const repair = unitDef?.isEngineer
    ? sapperRepairDetails()
    : entity.type === 'wonder'
      ? wonderRepairDetails(factionId)
      : '';
  return {
    role,
    description: repair ? `${description} ${repair}` : description,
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
  let population = 0;
  let netPower = 0;
  let hasPower = false;
  const buffMap = new Map<string, EntityStatBadge>();

  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    if (e.kind === 'unit') population += e.popCost ?? UNITS[e.type]?.popCost ?? 1;
    const info = getEntityInspectorData(sim, e);
    for (const s of info.stats) {
      if (s.id === 'dps') {
        totalDps += parseFloat(s.value) || 0;
        armedCount++;
      } else if (s.id === 'speed') {
        speedSum += parseFloat(s.value) || 0;
        unitCount++;
      } else if (s.id === 'power') {
        const parsedPow = parseFloat(s.value);
        if (Number.isFinite(parsedPow)) {
          netPower += parsedPow;
          hasPower = true;
        }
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
    stats.push({
      id: 'totdps',
      label: t('uiHud.stats.label.squadDps', undefined, 'SQUAD DPS'),
      value: `${round1(totalDps)}/s`,
      delta: '',
      state: 'normal',
    });
  }
  if (!isBuilding && unitCount > 0) {
    stats.push({
      id: 'avgspd',
      label: t('uiHud.stats.label.avgSpeed', undefined, 'AVG SPEED'),
      value: `${round1(speedSum / unitCount)}`,
      delta: '',
      state: 'normal',
    });
  }
  if (!isBuilding) {
    stats.push({
      id: 'popcost',
      label: t('uiHud.stats.label.popCost', undefined, 'POP COST'),
      value: formatNumber(population),
      delta: '',
      state: 'normal',
    });
  }
  if (isBuilding && hasPower) {
    const sign = netPower > 0 ? '+' : '';
    stats.push({
      id: 'netpwr',
      label: t('uiHud.stats.label.netPower', undefined, 'NET POWER'),
      value: `${sign}${Math.round(netPower)}⚡`,
      delta: '',
      state: netPower >= 0 ? 'buff' : 'debuff',
    });
  }
  stats.push({
    id: 'count',
    label: t('uiHud.stats.label.selected', undefined, 'SELECTED'),
    value: `${entities.length}`,
    delta: '',
    state: 'normal',
  });

  return {
    description: '',
    stats,
    buffs: Array.from(buffMap.values()).slice(0, 6),
  };
}

export interface CampaignSafeEntityInspectorOptions {
  readonly viewer?: CampaignKnowledgeViewer;
  readonly viewerTeam?: number;
  readonly ignoreFog?: boolean;
  readonly campaignWorld?: CampaignKnowledgeWorld | null;
}

export interface CampaignSafeEntityInspectorResult {
  readonly visible: boolean;
  readonly tier: CampaignObservationTier | 'hidden';
  readonly discoveryMode: CampaignEntityInspectorView['discoveryMode'];
  readonly campaignView: CampaignEntityInspectorView;
  readonly inspector: EntityInspectorData | null;
}

/**
 * Pure, zero-mutation FoW & campaign knowledge-gated entity inspector.
 * - Hidden, stealthed, and unseen moving entities return `visible: false, inspector: null`.
 * - Scan-only contacts (`shape_contact`) and frozen `remembered_scene` structures return `inspector: null`
 *   so live HP, upgrades, faction traits, or unseen ownership flips never escape through inspector stats.
 * - Live `current_sight` entities delegate read-only stat breakdown to `getEntityInspectorData`.
 */
export function getCampaignSafeEntityInspectorData(
  sim: SimulationLike | null | undefined,
  entity: (EntityLike | CampaignInspectableEntity) | null | undefined,
  options: CampaignSafeEntityInspectorOptions = {}
): CampaignSafeEntityInspectorResult {
  const simLike = sim as unknown as CampaignKnowledgeSimLike | null | undefined;
  const world = options.campaignWorld ?? simLike?.campaignKnowledge ?? null;
  const viewer =
    options.viewer ??
    createCampaignKnowledgeViewer({
      viewerTeam: options.viewerTeam ?? simLike?.localTeam ?? 0,
      ignoreFog: Boolean(options.ignoreFog),
    });

  const campaignView = getCampaignEntityInspectorView(
    simLike,
    entity as CampaignInspectableEntity | null | undefined,
    world,
    viewer
  );

  const allowLiveStats =
    campaignView.visible &&
    campaignView.tier === 'current_sight' &&
    (campaignView.discoveryMode === 'live_unit' ||
      campaignView.discoveryMode === 'live_structure' ||
      campaignView.discoveryMode === 'witnessed_discovery') &&
    (campaignView.entityKind === 'unit' || campaignView.entityKind === 'building') &&
    entity != null &&
    typeof (entity as EntityLike).type === 'string';

  return {
    visible: campaignView.visible,
    tier: campaignView.tier,
    discoveryMode: campaignView.discoveryMode,
    campaignView,
    inspector: allowLiveStats ? getEntityInspectorData(sim, entity as EntityLike) : null,
  };
}
