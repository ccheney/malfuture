import { clamp } from '../engine/math.js';
import { t } from '../i18n/format.js';
import { describeMapObject, getInspectableMapObjects, type MapObjectRef } from '../game/mapObjects.js';
import type { MapObjectDescription, SimulationLike } from '../game/types.js';
import {
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_RAW_SCRAP_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_RELAY_RAW_VTX_RATE,
} from '../game/config.js';

export interface SiteReadout extends MapObjectDescription {
  detail: string;
  progress?: number | null;
}

const hazards: Partial<Record<MapObjectDescription['kind'], string>> = {
  transformer: 'street_transformer',
  geovent: 'geo_vent',
  stealth_park: 'stealth_park',
  cryo_leak: 'cryo_leak',
};

// Derive the short field label and the full inspector from the same fog-aware
// values. A persistent selection is rechecked when a replay changes POV.
export function siteReadout(
  sim: SimulationLike,
  ref: MapObjectRef,
  team: number,
  observer = false
): SiteReadout | null {
  if (
    ref.kind !== 'vitrix_crystal' &&
    team >= 0 &&
    !getInspectableMapObjects(sim, team).some((o) => o.kind === ref.kind && o.id === ref.id)
  )
    return null;
  const info = describeMapObject(sim, ref, team, { observer });
  if (!info) return null;
  const text = (key: string, fallback: string, params?: Record<string, string | number>) =>
    t('uiHud.sites.' + key, params, fallback);
  const { id, kind } = info;
  const hazard = hazards[kind];
  let title = hazard ? t('modes.hazard.' + hazard + '.name', undefined, info.title) : info.title;
  let detail = info.subtitle;
  const capturing = (info.captureProgress ?? 0) > 0;
  const claimable = info.owner != null && info.owner < 0;
  let progress: number | null = capturing ? (info.captureProgress ?? null) : null;
  switch (kind) {
    case 'salvage_relay': {
      title = t('uiHud.ftue.salvageRelay', undefined, info.title);
      const rates = {
        alloy: SALVAGE_RELAY_RATE,
        scrap: SALVAGE_RELAY_RAW_SCRAP_RATE,
        vtx: SALVAGE_RELAY_VTX_RATE,
        raw: SALVAGE_RELAY_RAW_VTX_RATE,
      };
      const income = text('relayYield', '+{alloy} Alloy/s · +{scrap} Scrap/s · +{vtx} VTX/s · +{raw} Raw VTX/s', rates);
      detail = claimable ? text('relay', 'Hold 3.5s · steady income and build area') : income;
      info.benefit = income;
      info.howToUse = text('relay', 'Hold 3.5s · steady income and build area');
      info.badges = info.badges.slice(-1);
      break;
    }
    case 'seep':
      title = text('source', info.title);
      detail = text('mine', 'Harvest the surrounding crystals');
      info.barLabel = text('reserve', 'Reserve');
      info.howToUse = detail;
      if (info.barRatio !== null) {
        detail = info.barLabel + ' ' + info.barText + ' · ' + detail;
        progress = info.barRatio;
      }
      break;
    case 'sacred_site':
      title = text('sacred', info.title);
      detail = text('hold', 'Armed ground units · hold 4s');
      info.howToUse = detail;
      break;
    case 'tech_landmark': {
      const site = sim.worldMechanics?.techLandmarks?.find((s) => s.id === id);
      const effect = t('modes.landmark.' + site?.type + '.desc', undefined, info.benefit);
      title = t('modes.landmark.' + site?.type + '.name', undefined, info.title);
      detail = claimable ? text('tech', 'Hold 6s · instant with a Sapper') : effect;
      info.howToUse = text('tech', 'Hold 6s · instant with a Sapper');
      if (site?.type !== 'nano_gantry') info.benefit = effect;
      break;
    }
    case 'waystation':
      title = t('uiHud.anchors.waystation', undefined, info.title);
      detail = text('freight', 'Hold 3s · +65 Alloy and +180 VTX per train');
      break;
    case 'vault':
      title = text('vault', info.title);
      detail =
        info.barRatio === 0
          ? text('locked', 'Guarded · defeat the remaining sentries')
          : text('collect', 'Move a unit here to collect');
      info.howToUse = detail;
      break;
    case 'neutral_guard':
      detail = text('hostile', 'Hostile · protects a vault') + '   ' + info.barText;
      progress = info.barRatio;
      break;
    case 'cache': {
      const cache = sim.caches?.caches?.find((c) => c.id === id);
      title = t('modes.cache.' + cache?.kind + '.name', undefined, info.title);
      detail = Number.isFinite(cache?.amount)
        ? info.benefit
        : t('modes.cache.' + cache?.kind + '.desc', undefined, info.benefit);
      info.howToUse = text('collect', 'Move a unit here to collect');
      if (cache?.kind === 'voltaic_decoy') info.howToUse = detail;
      info.benefit = detail;
      break;
    }
    case 'garrison': {
      const fort = sim.worldMechanics?.garrisons?.find((g) => g.id === id);
      title = t('modes.garrison.' + fort?.type + '.name', undefined, info.title);
      const occupancy = info.capacity;
      detail = (occupancy ? occupancy + '   ' : '') + text('fortify', 'Enforcer and Rocket Droids can garrison');
      progress = info.barRatio;
      break;
    }
    case 'relic':
      title = text('core', info.title);
      detail = text('carry', 'Escort the carrier to a yard or lab');
      break;
    case 'geovent':
      detail =
        info.condition === 'tapped'
          ? text('tapped', 'Suppressed · +240 power')
          : (info.secondsLeft != null ? info.barText + '   ' : '') + text('vent', 'Eruption · Geo-Tap adds +240 power');
      progress = info.secondsLeft != null ? info.barRatio : null;
      break;
    case 'transformer': {
      const node = sim.hazards?.streetTransformers?.find((v) => v.id === id);
      detail = text('emp', 'EMP on destruction · {time}s stun', { time: node?.empDuration ?? 4.5 });
      progress = info.barRatio;
      break;
    }
    case 'stealth_park':
      detail = text('hide', 'Ground concealment · firing reveals units');
      info.howToUse = detail;
      break;
    case 'cryo_leak':
      detail =
        info.condition === 'steam'
          ? text('steam', 'Steam conceals units') + ' · ' + info.barText
          : info.condition === 'sealed'
            ? text('sealed', 'Sealed · safe passage')
            : text('slow', 'Heavy vehicles −40% speed · light −22%');
      break;
    case 'cryo_pump_station':
      title = text('pump', info.title);
      detail =
        info.condition === 'sealed'
          ? text('sealed', 'Sealed · safe passage')
          : text('seal', 'An Engineer at the pump seals the leak');
      break;
    case 'scrap_field':
      title = text('scrap', info.title);
      detail = (info.capacity ?? '') + '   ' + text('haul', 'Collect with a salvage crawler');
      progress = info.barRatio;
      break;
    case 'vitrix_crystal':
      detail = info.barText;
      progress = info.barRatio;
      break;
    case 'edge_portal':
    case 'tunnel':
      detail = text('route', 'Route marker · no capture');
      break;
    case 'vignette':
    case 'cover_field': {
      const cover = info.cover;
      if (cover) {
        const pct = Math.round((1 - cover.damageMult) * 100);
        detail = text('cover', 'Infantry · −{pct}% damage', { pct });
        if (kind === 'cover_field') title = t('uiHud.ftue.coverField', undefined, 'Cover field');
      } else if (kind === 'vignette') {
        detail = text('scenery', 'Landmark · no capture or pickup');
        info.howToUse = detail;
        info.barLabel = null;
        info.barText = '';
        info.barRatio = null;
      }
      break;
    }
  }
  if (info.owner != null) {
    const n = info.owner + 1;
    const owner =
      info.owner < 0
        ? text('neutral', 'Neutral')
        : observer || team < 0
          ? info.ownerLabel
          : team === info.owner
            ? text('owned', 'Your control')
            : sim.isAllyTeam?.(team, info.owner)
              ? text('ally', 'Ally P{n}', { n })
              : text('enemy', 'Hostile P{n}', { n });
    if (owner) {
      info.subtitle = owner.toUpperCase() + (info.capacity ? ' · ' + info.capacity : '');
      if (info.owner >= 0) title += ' · ' + owner;
    }
  }
  if (info.captureProgress != null) {
    info.barLabel = claimable || capturing ? text('claim', 'Capture') : text('online', 'Controlled');
    if (capturing) {
      info.barRatio = clamp(info.captureProgress, 0, 1);
      info.barText = Math.round(info.barRatio * 100) + '%';
    }
  }
  return { ...info, title: title.toUpperCase(), detail, progress };
}

function fit(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  let lo = 0,
    hi = chars.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width > width) hi = mid;
    else lo = mid;
  }
  return chars.slice(0, lo).join('') + '…';
}

// A small leader leaves the model unobstructed. Measure in HUD coordinates
// and flip below near the top edge, rather than truncating at the viewport.
export function paintSiteReadout(
  ctx: CanvasRenderingContext2D,
  info: SiteReadout,
  x: number,
  y: number,
  w: number,
  h: number,
  crownY = y - 35
) {
  if (x < 0 || y < 0 || x > w || y > h || w < 80 || h < 90) return;
  const head = '700 13px "Chakra Petch", system-ui, sans-serif';
  const body = '500 11.5px "Chakra Petch", system-ui, sans-serif';
  const accent = info.accentColor || '#6ce9ef';
  ctx.save();
  ctx.font = head;
  const nameW = ctx.measureText(info.title).width;
  ctx.font = body;
  const lineW = ctx.measureText(info.detail).width;
  const width = Math.min(w - 16, 344, Math.ceil(Math.max(nameW, lineW, 110)) + 28);
  let first = info.detail;
  let second = '';
  if (lineW > width - 24) {
    const prefix = fit(ctx, first, width - 24).slice(0, -1);
    const space = prefix.lastIndexOf(' ');
    const cut = space > prefix.length * 0.52 ? space : prefix.length;
    second = fit(ctx, first.slice(cut).trimStart(), width - 24);
    first = first.slice(0, cut);
  }
  const height = (info.progress == null ? 45 : 50) + (second ? 15 : 0);
  const below = crownY < height + 85;
  const left = clamp(Math.round(x - width * 0.5), 8, w - width - 8);
  const top = clamp(Math.round(below ? y + 58 : crownY - height - 21), 58, Math.max(58, h - height - 8));
  const marker = clamp(Math.round(x), left + 10, left + width - 13);
  const edge = below ? top : top + height;
  ctx.beginPath();
  ctx.moveTo(marker, edge);
  ctx.lineTo(x, below ? y + 9 : crownY - 4);
  ctx.lineWidth = 1;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(left + width - 7, top);
  ctx.lineTo(left + width, top + 7);
  ctx.lineTo(left + width, top + height);
  ctx.lineTo(left, top + height);
  ctx.closePath();
  ctx.fillStyle = 'rgba(5,15,24,.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(165,209,225,.37)';
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillRect(left, top, 3, height);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = head;
  ctx.fillStyle = '#f1f7fa';
  ctx.fillText(fit(ctx, info.title, width - 24), left + 12, top + 14);
  ctx.font = body;
  ctx.fillStyle = '#c5dae3';
  ctx.fillText(first, left + 12, top + 31);
  if (second) ctx.fillText(second, left + 12, top + 46);
  if (info.progress != null) {
    ctx.fillStyle = '#25394b';
    ctx.fillRect(left + 12, top + height - 8, width - 24, 2);
    ctx.fillStyle = accent;
    ctx.fillRect(left + 12, top + height - 8, (width - 24) * clamp(info.progress, 0, 1), 2);
  }
  ctx.restore();
}
