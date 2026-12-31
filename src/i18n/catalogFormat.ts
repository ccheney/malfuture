/**
 * UI & engine localization helpers for catalog metadata (`src/i18n/catalogFormat.ts`).
 *
 * Resolves localized faction metadata, game modes, maps, map themes, scene kits,
 * music tracks/tags/moods, and audio stingers from the active locale catalog with
 * exact English fallbacks.
 */

import {
  getStingerDisplayLabel,
  getTrackDisplayMood,
  getTrackDisplayTag,
  getTrackDisplayTitle,
} from '../engine/music.js';
import { FACTIONS, MAPS, PROCEDURAL_OPTIONS } from '../game/config.js';
import { RELIC_TIERS, SIEGE_PROTOCOL_CONFIG } from '../game/expansionConfig.js';
import { ARCHETYPE_THEMES, PRESET_MAP_THEMES } from '../game/map/mapThemes.js';
import { getSceneKitById } from '../game/map/sceneKits/index.js';
import type { FactionId } from '../game/types.js';
import { t } from './format.js';

const MODE_NAME_DEFAULTS: Readonly<Record<string, string>> = Object.freeze({
  skirmish: 'Skirmish',
  siege_protocol: 'Siege Protocol',
  monolith_siege: 'Monolith Siege',
  tactical_gauntlet: 'Tactical Gauntlet',
  superweapon_race: 'Doomsday Protocol',
  nomadic_mcv: 'Nomadic Protocol',
});

const MODE_DESC_DEFAULTS: Readonly<Record<string, string>> = Object.freeze({
  skirmish: 'Mine Vitrix and Alloy to build a base and drive your rivals off the map.',
  siege_protocol: 'Defend your base as the AI sends in stronger troops with every wave.',
  monolith_siege: 'Hold the Citadel until help arrives from orbit, or storm it first.',
  tactical_gauntlet: 'Lead a strike squad into a stronghold with no base to fall back on.',
  superweapon_race: 'Build a Wonder under Catalyst fire as income and research speed up.',
  nomadic_mcv: 'Fields never replenish, so move your base when the resources run out.',
});

const PROCEDURAL_THEME_LABELS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(PROCEDURAL_OPTIONS.themes.map((entry) => [entry.id, entry.label]))
);

const RELIC_TIER2_BONUSES = (RELIC_TIERS[1]?.factionBonuses ?? {}) as Readonly<Record<string, string>>;

/** Resolve a localized display name for a playable faction. */
export function getLocalizedFactionName(factionId: string, fallback?: string): string {
  const canonical = fallback ?? FACTIONS[factionId]?.name ?? factionId;
  return t(`lore.faction.${factionId}.name`, undefined, canonical);
}

/** Resolve a localized short tag for a playable faction. */
export function getLocalizedFactionShort(factionId: string, fallback?: string): string {
  const def = FACTIONS[factionId];
  const canonical = fallback ?? def?.shortName ?? def?.name ?? factionId;
  return t(`lore.faction.${factionId}.short`, undefined, canonical);
}

/** Resolve a localized subtitle/trait heading for a playable faction. */
export function getLocalizedFactionSubtitle(factionId: string, fallback?: string): string {
  const siegeSpec = SIEGE_PROTOCOL_CONFIG.factions[factionId as FactionId];
  const canonical = fallback ?? siegeSpec?.traitName ?? '';
  return t(`lore.faction.${factionId}.subtitle`, undefined, canonical);
}

/** Resolve a localized tagline/description for a playable faction. */
export function getLocalizedFactionDesc(factionId: string, fallback?: string): string {
  const canonical = fallback ?? FACTIONS[factionId]?.tagline ?? '';
  return t(`lore.faction.${factionId}.desc`, undefined, canonical);
}

/** Resolve a localized faction bonus string by key or index (e.g. `'siegeTrait'`, `'relicTier2'`). */
export function getLocalizedFactionBonus(
  factionId: string,
  bonusIndexOrKey: number | string,
  fallback?: string
): string {
  const key = String(bonusIndexOrKey);
  let canonical = fallback;
  if (canonical === undefined) {
    if (key === 'siegeTrait') {
      canonical = SIEGE_PROTOCOL_CONFIG.factions[factionId as FactionId]?.traitDesc ?? '';
    } else if (key === 'relicTier2') {
      canonical = RELIC_TIER2_BONUSES[factionId] ?? '';
    } else {
      canonical = '';
    }
  }
  return t(`lore.faction.${factionId}.bonus.${key}`, undefined, canonical);
}

/** Resolve a localized game mode display name. */
export function getLocalizedModeName(modeId: string, fallback?: string): string {
  const canonical = fallback ?? MODE_NAME_DEFAULTS[modeId] ?? modeId;
  return t(`modes.${modeId}.name`, undefined, canonical);
}

/** Resolve a localized game mode description/tagline. */
export function getLocalizedModeDesc(modeId: string, fallback?: string): string {
  const canonical = fallback ?? MODE_DESC_DEFAULTS[modeId] ?? '';
  return t(`modes.${modeId}.desc`, undefined, canonical);
}

/** Resolve a localized map display name. */
export function getLocalizedMapName(mapId: string, fallback?: string): string {
  const canonical = fallback ?? MAPS[mapId]?.name ?? mapId;
  return t(`maps.${mapId}.name`, undefined, canonical);
}

/** Resolve a localized map description. */
export function getLocalizedMapDesc(mapId: string, fallback?: string): string {
  const meta = MAPS[mapId];
  const canonical = fallback ?? meta?.desc ?? meta?.subtitle ?? '';
  return t(`maps.${mapId}.desc`, undefined, canonical);
}

/** The opening's local story is separate from the tactical briefing in the map browser. */
export function getLocalizedMapIntro(mapId: string, proceduralTheme?: string): string {
  const theme = mapId === 'procedural' ? proceduralTheme || 'wasteland' : mapId;
  return t(`maps.theme.${theme}.intro`, undefined, '');
}

/** Resolve a localized map theme name (archetype or preset theme). */
export function getLocalizedThemeName(themeId: string, fallback?: string): string {
  const canonical =
    fallback ??
    PROCEDURAL_THEME_LABELS[themeId] ??
    (themeId === 'solarpunk' ? 'Solarpunk' : (MAPS[themeId]?.name ?? themeId));
  return t(`maps.theme.${themeId}.name`, undefined, canonical);
}

/** Resolve a localized map theme brief/description (archetype or preset theme). */
export function getLocalizedThemeDesc(themeId: string, fallback?: string): string {
  const preset = (PRESET_MAP_THEMES as Readonly<Record<string, { brief?: string }>>)[themeId];
  const archetype = (ARCHETYPE_THEMES as Readonly<Record<string, { brief?: string }>>)[themeId];
  const canonical = fallback ?? preset?.brief ?? archetype?.brief ?? '';
  return t(`maps.theme.${themeId}.desc`, undefined, canonical);
}

/** Resolve a localized scene kit display label. */
export function getLocalizedSceneLabel(sceneKey: string, fallback?: string): string {
  const canonical = fallback ?? getSceneKitById(sceneKey)?.name ?? sceneKey;
  return t(`maps.scene.${sceneKey}`, undefined, canonical);
}

/** Resolve a localized music track title. */
export function getLocalizedTrackTitle(trackId: string, fallback?: string): string {
  return getTrackDisplayTitle(trackId, fallback);
}

/** Resolve a localized music track tag label. */
export function getLocalizedTrackTag(tag: string, fallback?: string): string {
  return getTrackDisplayTag(tag, fallback);
}

/** Resolve a localized music mood label (`'ambient'`, `'battle'`, `'cataclysm'`, etc.). */
export function getLocalizedTrackMood(mood: string, fallback?: string): string {
  return getTrackDisplayMood(mood, fallback);
}

/** Resolve a localized discovery or map-intro audio stinger label. */
export function getLocalizedStingerLabel(stingerId: string, fallback?: string): string {
  return getStingerDisplayLabel(stingerId, fallback);
}
