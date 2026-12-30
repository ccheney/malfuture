/**
 * UI-layer localization formatter for simulation & multiplayer payloads (`src/i18n/simFormat.ts`).
 *
 * Translates locale-free `SimTextDescriptor`s, structured Doomsday announcements,
 * disaster labels/subtitles, Tactical Gauntlet IDs, worker path-blocked codes,
 * multiplayer system chat events, kick codes, entity/faction/map names, and seeded
 * place names into the viewer's active locale without ever mutating simulation state.
 */

import { reportText } from './warReports.js';
import {
  BUILDINGS,
  FACTIONS,
  MAP_CATALOG,
  POWERS,
  RESEARCH,
  SUPERWEAPON_RACE_CONFIG,
  UNITS,
  getDefName,
  getDefShort,
} from '../game/config.js';
import { getDisasterDefaultLabel, getDisasterDefaultSubtitle, getDisasterTextKeys } from '../game/disasterSystem.js';
import { PLACE_DISAMBIGUATOR_SUFFIXES } from '../game/map/placeNames.js';
import {
  formatSimTextFallback,
  netSystemChatEventToDescriptor,
  normalizeNetKickCode,
  simText,
  type NetKickCode,
  type NetSystemChatEvent,
  type SimTextDescriptor,
  type SimTextParams,
} from '../game/simTextKeys.js';
import type { DoomsdayAnnouncementKind, PlaceNameParts } from '../game/types.js';
import { getContentLocale, hasKey, t } from './format.js';

/** Substitute faction-specific names in the viewer's language without changing the event. */
function localizeEventParams({ key, params }: SimTextDescriptor): SimTextDescriptor['params'] {
  if (!params || typeof params.faction !== 'string' || getContentLocale() === 'en') return params;
  const faction = params.faction;
  if (key === 'popup.yardOnline') {
    const name = t(`lore.${faction}.yardTier.${params.tier}`, undefined, String(params.name));
    return { ...params, name: name.toUpperCase() };
  }
  if (typeof params.buildingId === 'string') {
    const short = key === 'popup.popCap' || key === 'popup.padLost' || key === 'popup.sprung' || key === 'popup.wonder';
    const name = formatEntityDisplayName('building', params.buildingId, faction, { short });
    return key === 'alert.buildingReady' ? { ...params, building: name } : { ...params, name: name.toUpperCase() };
  }
  if (typeof params.researchId === 'string') {
    const short = key !== 'alert.researchComplete';
    const name = formatEntityDisplayName('research', params.researchId, faction, { short });
    return short ? { ...params, name: name.toUpperCase() } : { ...params, research: name };
  }
  if (typeof params.powerId === 'string') {
    const name = formatEntityDisplayName('power', params.powerId, faction).toUpperCase();
    return key === 'alert.powerDeployed' ? { ...params, power: name } : { ...params, weapon: name };
  }
  return params;
}

/** Format any pure `SimTextDescriptor` in the viewer's active locale. */
export function formatSimText(desc: SimTextDescriptor, fallback?: string): string {
  const canonical = fallback ?? formatSimTextFallback(desc);
  return t(`sim.${desc.key}`, localizeEventParams(desc), canonical);
}

/** Resolve a localized display name for a faction, unit, building, power, or research entry. */
export function formatEntityDisplayName(
  category: 'unit' | 'building' | 'research' | 'power' | 'faction',
  id: string,
  factionId = 'ironbloom',
  opts: { short?: boolean } = {}
): string {
  if (category === 'faction') {
    const def = FACTIONS[id];
    const fallback = opts.short ? (def?.shortName ?? def?.name ?? id) : (def?.name ?? id);
    const key = opts.short ? `lore.faction.${id}.short` : `lore.faction.${id}.name`;
    return hasKey(key) ? t(key, undefined, fallback) : t(`sim.faction.${id}`, undefined, fallback);
  }

  const table =
    category === 'building' ? BUILDINGS : category === 'unit' ? UNITS : category === 'power' ? POWERS : RESEARCH;
  const def = table[id];
  const fallback = def ? (opts.short ? getDefShort(def, factionId) : getDefName(def, factionId)) : id;
  const field = opts.short ? 'short' : 'name';
  const factionKey = `lore.${factionId}.${category}.${id}.${field}`;
  if (hasKey(factionKey)) return t(factionKey, undefined, fallback);
  const genericKey = `sim.${category}.${id}${opts.short ? '.short' : ''}`;
  return hasKey(genericKey) ? t(genericKey, undefined, fallback) : fallback;
}

/** Resolve a localized display name for a map ID. */
export function formatMapDisplayName(mapId: string, fallback?: string): string {
  const catalogEntry = MAP_CATALOG.find((m) => m.id === mapId);
  const canonical = fallback ?? catalogEntry?.name ?? mapId;
  return t(`maps.${mapId}.name`, undefined, canonical);
}

/** Format a simulation world popup using its structured `textKey`/`textParams` when present. */
export function formatSimPopup(popup: { text?: string; textKey?: string; textParams?: SimTextParams }): string {
  if (popup.textKey) {
    return formatSimText(simText(popup.textKey, popup.textParams), popup.text);
  }
  return popup.text ?? '';
}

/** Format a simulation alert or alert ping using its structured `textKey`/`textParams` when present. */
export function formatSimAlert(alert: {
  type?: string;
  message?: string;
  label?: string;
  textKey?: string;
  textParams?: SimTextParams;
}): string {
  const fallback = alert.message ?? alert.label;
  if (alert.textKey) {
    return formatSimText(simText(alert.textKey, alert.textParams), fallback);
  }
  return alert.type === 'campaign' ? reportText(fallback ?? '') : (fallback ?? '');
}

/** Format an `announce` audio event label in the viewer's locale. */
export function formatAudioAnnounceLabel(ev: { label?: string; textKey?: string; textParams?: SimTextParams }): string {
  if (ev.textKey) {
    return formatSimText(simText(ev.textKey, ev.textParams), ev.label);
  }
  return ev.label ?? '';
}

/** Derive a viewer-localized Doomsday Protocol announcement label from structured telemetry fields. */
export function formatDoomsdayAnnouncement(ann: {
  kind: DoomsdayAnnouncementKind;
  team?: number;
  teamId?: number;
  faction?: string;
  stage?: number;
  windupSec?: number;
  label?: string;
  teamName?: string;
}): string {
  const teamIdx = ann.teamId ?? ann.team ?? 0;
  const faction = ann.faction || 'ironbloom';
  const teamLabel = ann.teamName || formatSimText(simText('teamLabel', { n: teamIdx + 1 }));

  if (ann.kind === 'wonder_stage') {
    const wonder = formatEntityDisplayName('building', 'wonder', faction, { short: true }).toUpperCase();
    return formatSimText(simText('doomsday.wonderStage', { team: teamLabel, wonder, stage: ann.stage ?? 1 }));
  }
  if (ann.kind === 'doomsday_built') {
    const weapon = formatEntityDisplayName('building', 'superweapon', faction).toUpperCase();
    return formatSimText(simText('doomsday.built', { team: teamLabel, weapon }));
  }
  if (ann.kind === 'doomsday_launch') {
    const weapon = formatEntityDisplayName('power', 'catalyst_strike', faction).toUpperCase();
    const windup = (ann.windupSec ?? SUPERWEAPON_RACE_CONFIG.strikeWindupSec).toFixed(1);
    return formatSimText(simText('doomsday.launch', { team: teamLabel, weapon, windup }));
  }
  const weapon = formatEntityDisplayName('power', 'catalyst_strike', faction).toUpperCase();
  return formatSimText(simText('doomsday.ready', { team: teamLabel, weapon }));
}

/** Format a disaster's headline label in the viewer's locale from its structured `type`. */
export function formatDisasterLabel(input: string | { type?: string; label?: string; textKey?: string }): string {
  const type = typeof input === 'string' ? input : (input.type ?? 'orbital_crash');
  const key = (typeof input === 'object' && input.textKey) || getDisasterTextKeys(type).labelKey;
  const fallback = (typeof input === 'object' && input.label) || getDisasterDefaultLabel(type);
  return formatSimText(simText(key), fallback);
}

/** Format a disaster cinematic subtitle in the viewer's locale from its structured `type`. */
export function formatDisasterSubtitle(
  input: string | { type?: string; subtitle?: string; subtitleKey?: string }
): string {
  const type = typeof input === 'string' ? input : (input.type ?? 'orbital_crash');
  const key = (typeof input === 'object' && input.subtitleKey) || getDisasterTextKeys(type).subtitleKey;
  const fallback = (typeof input === 'object' && input.subtitle) || getDisasterDefaultSubtitle(type);
  return formatSimText(simText(key), fallback);
}

function lookupGauntletIdLabel(kind: 'sector' | 'objective' | 'checkpoint', id: string, fallback?: string): string {
  const modeKey = `modes.gauntlet.${kind}.${id}`;
  if (hasKey(modeKey)) return t(modeKey, undefined, fallback ?? id);
  const simKey = `sim.gauntlet.${kind}.${id}`;
  if (hasKey(simKey)) return t(simKey, undefined, fallback ?? id);
  return fallback || id;
}

/** Localize a Tactical Gauntlet sector label by its structured `sectorId`. */
export function formatGauntletSectorLabel(sector: { id?: string; sectorId?: string; label?: string }): string {
  const id = sector.sectorId || sector.id || '';
  return lookupGauntletIdLabel('sector', id, sector.label);
}

/** Localize a Tactical Gauntlet objective label by its structured `objectiveId`. */
export function formatGauntletObjectiveLabel(objective: { id?: string; objectiveId?: string; label?: string }): string {
  const id = objective.objectiveId || objective.id || '';
  return lookupGauntletIdLabel('objective', id, objective.label);
}

/** Localize a Tactical Gauntlet checkpoint label by its structured `checkpointId`. */
export function formatGauntletCheckpointLabel(checkpoint: {
  id?: string;
  checkpointId?: string;
  label?: string;
}): string {
  const id = checkpoint.checkpointId || checkpoint.id || '';
  return lookupGauntletIdLabel('checkpoint', id, checkpoint.label);
}

/** Localize a multiplayer system chat message using its structured `systemEvent` when present. */
export function formatNetSystemChat(msg: { text: string; systemEvent?: NetSystemChatEvent }): string {
  if (!msg.systemEvent) return msg.text;
  const desc = netSystemChatEventToDescriptor(msg.systemEvent);
  return formatSimText(desc);
}

/** Localize a multiplayer `{ t: 'kicked' }` packet using its structured `NetKickCode`. */
export function formatNetKickReason(code?: NetKickCode | string | null, fallbackReason?: string): string {
  const normalized = normalizeNetKickCode(code);
  const desc = simText(`net.kick.${normalized}`);
  return formatSimText(desc, fallbackReason ?? formatSimTextFallback(desc));
}

/** Localize a unit's structured `pathBlockedReason` (`'no_path'` | `'blocked'`). */
export function formatPathBlockedReason(reason?: string | null): string {
  if (reason === 'no_path') return formatSimText(simText('worker.noPath'));
  return formatSimText(simText('worker.blocked'));
}

/** Localize a generated world-graph place name using `place.nameParts` when available. */
export function formatPlaceName(place: { name: string; nameParts?: PlaceNameParts }): string {
  const parts = place.nameParts;
  if (!parts) return place.name;
  let result = place.name;
  if (parts.cardinal) {
    const cardinalKey = `sim.place.cardinal.${parts.cardinal.toLowerCase().replace(/-/g, '_')}`;
    if (hasKey(cardinalKey)) {
      const locCardinal = t(cardinalKey, undefined, parts.cardinal);
      if (locCardinal !== parts.cardinal && result.startsWith(`${parts.cardinal} `)) {
        result = `${locCardinal} ${result.slice(parts.cardinal.length + 1)}`;
      }
    }
  }
  if (typeof parts.disambigIdx === 'number' && PLACE_DISAMBIGUATOR_SUFFIXES[parts.disambigIdx]) {
    const rawSuffix = PLACE_DISAMBIGUATOR_SUFFIXES[parts.disambigIdx];
    const suffixKey = `sim.place.disambig.${rawSuffix.toLowerCase()}`;
    if (hasKey(suffixKey)) {
      const locSuffix = t(suffixKey, undefined, rawSuffix);
      if (locSuffix !== rawSuffix && result.endsWith(` ${rawSuffix}`)) {
        result = `${result.slice(0, -(rawSuffix.length + 1))} ${locSuffix}`;
      }
    }
  }
  return result;
}
