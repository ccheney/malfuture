import { getRememberedBridge, getRememberedChoke } from '../game/fogMemory.js';
import { bridgeDisplayName } from '../game/map/wayfindingSigns.js';
import { getLocalizedSceneLabel } from '../i18n/catalogFormat.js';
import { formatPlaceName } from '../i18n/simFormat.js';
import { getCrystalUnitValue, CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC, CRYSTAL_STARFIRE } from '../game/crystalSim.js';
import { clamp, TILE_SIZE } from '../engine/math.js';
import { t, getContentLocale, formatNumber } from '../i18n/format.js';
import { describeMapObject, getInspectableMapObjects, type MapObjectRef } from '../game/mapObjects.js';
import type { MapObjectDescription, SimulationLike, SceneSite } from '../game/types.js';
import {
  UNITS,
  CRYSTAL_CONFIG,
  STARFIRE_CONFIG,
  SALVAGE_INFLUENCE_RADIUS,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_RAW_SCRAP_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_RELAY_RAW_VTX_RATE,
} from '../game/config.js';

export interface SiteReadout extends MapObjectDescription {
  detail: string;
  progress?: number | null;
}

const landmarkRules: Record<string, string> = {
  geo_reactor: 'geoReactor',
  substation: 'substation',
  watch_post: 'watchPost',
  overwatch_spire: 'overwatch',
  nano_gantry: 'nanoGantry',
  skydrop_pad: 'skydropPad',
};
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
  const seconds = (n: number) => text('seconds', '{n}s', { n: formatNumber(n) });
  const radius = (r: number) => text('radius', 'Radius · {n} tiles', { n: formatNumber(r / TILE_SIZE) });
  const { id, kind } = info;
  const hazard = hazards[kind];
  const hp = t('uiHud.info.stat.hp', undefined, 'HP');
  const vitrix = t('uiHud.resource.vtx', undefined, 'VTX');
  const alloy = t('uiHud.resource.alloy', undefined, 'ALLOY');
  const reserve = text('reserve', 'Reserve');
  const unknown = text('shroud', 'Out of sight');
  const active = t('uiHud.diplo.active', undefined, 'ACTIVE');
  const threat = text('hazard', 'Hazard');
  const collect = text('collect', 'Move a unit here to collect');
  const reward = text('bonus', 'Reward');
  const claim = text('claim', 'Capture');
  const claimable = info.owner != null && info.owner < 0;
  const capturing = (info.captureProgress ?? 0) > 0;
  // Start with empty display fields. Only the simulation's numerical values,
  // proper names and fog-filtered status cross into the localized panel.
  let title = hazard ? t('modes.hazard.' + hazard + '.name', undefined, info.title) : info.title;
  let subtitle = '',
    ringBadge = '',
    barText = '',
    howToUse = '',
    benefit = '',
    detail = '';
  let barLabel: string | null = null;
  let progress: number | null = capturing ? (info.captureProgress ?? null) : null;
  let badges: string[] = [];
  const hitPoints = () => {
    barLabel = hp;
    barText = info.barText.split(' · ')[0];
    progress = info.barRatio;
  };
  const map = sim.map as
    | (NonNullable<SimulationLike['map']> & {
        sceneSites?: SceneSite[];
        vignettes?: Array<{ id?: string | number; kind?: string }>;
      })
    | undefined;
  switch (kind) {
    case 'salvage_relay': {
      title = t('uiHud.ftue.salvageRelay', undefined, info.title);
      const rates = {
        alloy: SALVAGE_RELAY_RATE,
        scrap: SALVAGE_RELAY_RAW_SCRAP_RATE,
        vtx: SALVAGE_RELAY_VTX_RATE,
        raw: SALVAGE_RELAY_RAW_VTX_RATE,
      };
      benefit = text('relayYield', '+{alloy} Alloy/s · +{scrap} Scrap/s · +{vtx} VTX/s · +{raw} Raw VTX/s', rates);
      howToUse = text('relay', 'Hold 3.5s · steady income and build area');
      detail = claimable ? howToUse : benefit;
      ringBadge = text('buildZone', 'Build radius · {n} tiles', { n: SALVAGE_INFLUENCE_RADIUS });
      break;
    }
    case 'seep':
      title = text('source', info.title);
      subtitle = text('fuel', 'Resource source');
      benefit =
        info.emblemKey === 'vitrix_viridian'
          ? text('fixed', 'Finite deposit')
          : text('regrows', 'Feeds nearby crystal growth');
      detail = howToUse = text('mine', 'Harvest the surrounding crystals');
      barLabel = reserve;
      barText = info.barText === 'OUT OF SIGHT' ? unknown : info.barText;
      if (info.barRatio !== null) {
        detail = barLabel + ' ' + barText + ' · ' + detail;
        progress = info.barRatio;
      }
      break;
    case 'sacred_site':
      title = text('sacred', info.title);
      detail = howToUse = text('hold', 'Armed ground units · hold 4s');
      benefit =
        sim.mutators?.sacredVictory === false || sim.gameMode === 'siege_protocol' || sim.gameMode === 'monolith_siege'
          ? text('noVictory', 'Sacred victory disabled for this match')
          : t('modes.mutator.sacredVictory.desc', undefined, info.benefit);
      ringBadge = t('uiHud.anchors.rule.sacred', undefined, 'Sacred');
      break;
    case 'tech_landmark': {
      const type = sim.worldMechanics?.techLandmarks?.find((s) => s.id === id)?.type;
      const base = 'modes.landmark.' + type;
      title = t(base + '.name', undefined, t('uiHud.anchors.landmark', undefined, info.title));
      benefit =
        type === 'nano_gantry'
          ? text('gantry', info.benefit)
          : t(base + '.desc', undefined, t('uiHud.anchors.rule.tech', undefined, info.benefit));
      howToUse = text('tech', 'Hold 6s · instant with a Sapper');
      detail = claimable ? howToUse : benefit;
      const rule = landmarkRules[type];
      // Ownership and each effect occupy separate chips. The English
      // description includes the full set of site-specific tags.
      const tech = t('uiHud.anchors.rule.tech', undefined, 'TECH');
      badges =
        getContentLocale() === 'en'
          ? info.badges
          : [
              tech,
              ...(rule ? [t('uiHud.anchors.rule.' + rule, undefined, tech)] : []),
              t(base + '.short', undefined, title),
            ];
      ringBadge = getContentLocale() === 'en' ? info.ringBadge : claim;
      break;
    }
    case 'waystation':
      title = t('uiHud.anchors.waystation', undefined, info.title);
      detail = benefit = text('freight', 'Hold 3s · +65 Alloy and +180 VTX per train');
      ringBadge = t('uiHud.anchors.rule.freight', undefined, 'Freight');
      howToUse = text('freightHold', 'Capture with armed ground units.');
      break;
    case 'vault': {
      title = text('vault', info.title);
      const locked = info.barRatio === 0,
        ready = text('ready', 'Ready to collect');
      const count = Number.parseInt(info.barText, 10);
      const guard = text('guard', 'Vault guardian');
      detail = howToUse = locked ? text('locked', 'Guarded · defeat the remaining sentries') : collect;
      subtitle = locked ? guard : ready;
      barLabel = locked ? guard : reward;
      barText = locked ? (Number.isFinite(count) ? String(count) : unknown) : ready;
      benefit = text('vaultLoot', info.benefit);
      break;
    }
    case 'neutral_guard': {
      const guard = sim.caches?.neutralEntities?.find((g) => g.id === id);
      title = guard?.type === 'sentry_mech' ? text('mech', info.title) : text('turret', info.title);
      subtitle = text('guard', 'Vault guardian');
      hitPoints();
      benefit = text('hostile', 'Hostile · protects a vault');
      detail = benefit + '   ' + barText;
      howToUse = text('disableGuard', info.howToUse);
      break;
    }
    case 'cache': {
      const cache = sim.caches?.caches?.find((c) => c.id === id);
      const base = 'modes.cache.' + cache?.kind;
      title = t(base + '.name', undefined, t('maps.scene.rule_cache', undefined, info.title));
      subtitle = cache?.kind === 'voltaic_decoy' ? threat : text('ready', 'Ready to collect');
      benefit =
        Number.isFinite(cache?.amount) && ['alloy_pallet', 'vitrix_canister'].includes(cache?.kind)
          ? '+' + formatNumber(cache?.amount) + ' ' + (cache?.kind === 'alloy_pallet' ? alloy : vitrix)
          : t(base + '.desc', undefined, t('modes.mutator.caches.desc', undefined, info.benefit));
      detail = benefit;
      howToUse = cache?.kind === 'voltaic_decoy' ? threat : collect;
      break;
    }
    case 'garrison': {
      const fort = sim.worldMechanics?.garrisons?.find((g) => g.id === id);
      const type = fort?.type ?? 'garrison_strongpoint';
      title = t('modes.garrison.' + type + '.name', undefined, t('uiHud.anchors.strongpoint', undefined, info.title));
      hitPoints();
      howToUse = text('fortify', 'Enforcer and Rocket Droids can garrison');
      detail = (info.capacity ? info.capacity + '   ' : '') + howToUse;
      const n = formatNumber(type === 'fortified_ruin' ? 1.5 : 2.5);
      benefit = text('fortRange', 'Garrisoned infantry fire from cover with +{n} range.', { n });
      ringBadge = t('uiHud.stats.label.range', undefined, 'Range') + ' +' + n;
      if (info.canEject) badges = [t('uiHud.expInspector.ejectGarrisonTip', undefined, 'Eject garrisoned droids')];
      break;
    }
    case 'relic':
      title = text('core', info.title);
      subtitle = t('modes.mutator.relics.label', undefined, 'Singularity Relics');
      detail = howToUse = text('carry', 'Escort the carrier to a yard or lab');
      benefit =
        t('modes.relicTier.industrial_overdrive.desc', undefined, info.benefit) +
        ' ' +
        t('modes.relicTier.apex_protocol.desc', undefined, '');
      ringBadge = t('uiHud.stats.badge.relicCarrier', undefined, 'Relic carrier (−35% SPD)');
      break;
    case 'geovent': {
      const tapped = info.condition === 'tapped';
      const vent = sim.hazards?.geoVents?.find((g) => g.id === id);
      const plume = text('plume', 'Erupting now');
      const stable = text('tapped', 'Suppressed · +240 power');
      subtitle = tapped ? stable : threat;
      barLabel = tapped ? t('uiHud.resource.pwr', undefined, 'Power') : text('eruption', 'Eruption');
      barText = tapped
        ? '+240'
        : info.secondsLeft != null
          ? seconds(info.secondsLeft)
          : text('activeVent', 'ACTIVE VENT');
      detail = tapped
        ? stable
        : info.condition === 'venting'
          ? plume
          : (info.secondsLeft != null ? barText + '   ' : '') + text('vent', 'Eruption · Geo-Tap adds +240 power');
      progress = info.secondsLeft != null ? info.barRatio : null;
      benefit = text('ventImpact', 'Up to 110 damage every {time}. A Geo-Tap suppresses eruptions.', {
        time: seconds(vent?.eruptionInterval ?? 45),
      });
      howToUse = stable;
      ringBadge = radius(info.worldRadius);
      break;
    }
    case 'transformer': {
      const node = sim.hazards?.streetTransformers?.find((v) => v.id === id);
      hitPoints();
      const duration = node?.empDuration ?? 4.5;
      detail = text('emp', 'EMP on destruction · {time}s stun', { time: formatNumber(duration) });
      subtitle = threat;
      benefit = text('empHit', 'Destruction stuns nearby units for {time} and deals up to {damage} damage.', {
        time: seconds(duration),
        damage: node?.empDamage ?? 35,
      });
      ringBadge = radius(node?.empRadius ?? 9);
      howToUse = text('empUse', 'Keep friendly units clear before destruction.');
      break;
    }
    case 'stealth_park':
      detail = howToUse = text('hide', 'Ground concealment · firing reveals units');
      subtitle = radius(info.worldRadius);
      benefit = text('sensors', info.benefit);
      ringBadge = text('detection', 'Detection · {n} tiles', { n: formatNumber(4.5 / TILE_SIZE) });
      break;
    case 'cryo_leak':
    case 'cryo_pump_station': {
      const pump = kind === 'cryo_pump_station',
        steam = info.condition === 'steam',
        sealed = info.condition === 'sealed';
      const stopped = text('sealed', 'Sealed · safe passage');
      const seal = text('seal', 'An Engineer at the pump seals the leak');
      const slow = text('slow', 'Heavy vehicles −40% speed · light −22%');
      const cloud = text('steam', 'Steam conceals units');
      if (pump) {
        title = text('pump', info.title);
        barLabel = text('valve', 'Valve');
        barText = sealed ? stopped : active;
      } else if (steam) {
        barLabel = cloud;
        barText = seconds(Math.ceil((info.barRatio ?? 0) * 10));
      }
      subtitle = sealed ? stopped : steam ? cloud : threat;
      detail = sealed ? stopped : steam ? cloud + ' · ' + barText : pump ? seal : slow;
      benefit = sealed ? stopped : pump ? text('pumpUse', info.howToUse) : slow;
      howToUse = sealed
        ? text('pass', 'Open crossing')
        : pump
          ? seal
          : text('boil', info.benefit) + (sim.mutators?.sceneRules === false ? '' : ' ' + seal);
      if (!pump && !sealed) ringBadge = radius(steam ? 8 : info.worldRadius);
      break;
    }
    case 'scrap_field': {
      const field = sim.scrapFields?.find((f) => f.id === id);
      title =
        field?.hulkPieceId != null
          ? t('maps.scene.crashed_ship', undefined, info.title)
          : field?.isStarter
            ? text('salvageSite', info.title)
            : field?.isWreckagePile
              ? text('debris', info.title)
              : text('salvageYard', info.title);
      barLabel = t('uiHud.econ.scrapBadge', undefined, 'SCRAP');
      barText = info.capacity ?? '';
      subtitle = text('fixed', 'Finite deposit');
      howToUse =
        field?.hulkPieceId != null
          ? text('hullSalvage', 'Salvagers strip the hull. Tow rigs carry one load per trip.')
          : text('haul', 'Collect with a salvage crawler');
      detail = barText + '   ' + howToUse;
      progress = info.barRatio;
      benefit = text('deposit', 'A crawler hauls up to {n} Scrap per trip to an extractor or yard for processing.', {
        n: UNITS.salvager.cargoCap ?? 32,
      });
      ringBadge = t('uiHud.stats.salvageTitle', { base: UNITS.salvager.gatherRate ?? 4 }, 'Raw Scrap · 4/s');
      break;
    }
    case 'vitrix_crystal': {
      const star = info.emblemKey === 'vitrix_starfire',
        volatile = info.emblemKey === 'vitrix_voltaic';
      title = star
        ? t('modes.starfire.name', undefined, info.title)
        : volatile
          ? text('voltaic', info.title)
          : text('viridian', info.title);
      const value = getCrystalUnitValue(star ? CRYSTAL_STARFIRE : volatile ? CRYSTAL_VOLTAIC : CRYSTAL_VIRIDIAN);
      subtitle = text('unitValue', '{n} VTX per crystal', { n: formatNumber(value) });
      barLabel = reserve;
      barText = info.barRatio != null ? info.barText.replace('VTX', vitrix) : unknown;
      detail = barText;
      progress = info.barRatio;
      ringBadge = volatile ? text('regrows', 'Feeds nearby crystal growth') : text('fixed', 'Finite deposit');
      const damage = star
        ? STARFIRE_CONFIG.radDps
        : volatile
          ? CRYSTAL_CONFIG.voltaicRadDps
          : CRYSTAL_CONFIG.viridianRadDps;
      benefit = text('radiation', 'Radiation · {n} damage/s', { n: formatNumber(damage) });
      howToUse = text('harvest', 'A Harvester carries crystals to a refinery.');
      break;
    }
    case 'crashed_hulk':
      title = t('maps.scene.crashed_ship', undefined, text('wreck', info.title));
      subtitle = t('uiHud.stats.label.salvage', undefined, 'Salvage');
      detail = howToUse = text('hullSalvage', info.howToUse);
      progress = info.barRatio;
      barText = info.barText;
      benefit = t('uiHud.info.stat.damage', undefined, 'Damage') + ' +10% · ' + seconds(60);
      ringBadge = alloy;
      break;
    case 'bridge': {
      const bridge = sim.worldMechanics?.bridges?.find((b) => b.id === id);
      const label = text('bridge', 'Highway bridge');
      const name = bridgeDisplayName(sim.map?.worldGraph, id);
      title = name || label;
      const state = bridge ? getRememberedBridge(sim, bridge, team, false) : null;
      const open = text('pass', 'Open crossing');
      subtitle = state?.state === 'destroyed' ? text('blocked', 'Route blocked') : open;
      benefit = bridge ? t('modes.mutator.bridges.desc', undefined, info.benefit) : open;
      howToUse = bridge ? text('span', info.howToUse) : text('route', 'Route marker · no capture');
      detail = subtitle;
      if (state?.state === 'holo') {
        barLabel = open;
        barText = seconds(Math.ceil(state.holoTimer ?? 0));
        detail += ' · ' + barText;
      } else if (state && state.state !== 'destroyed') {
        barLabel = hp;
        barText = Math.ceil(state.hp) + ' / ' + (bridge?.maxHp ?? 900);
      }
      if (name) ringBadge = label;
      break;
    }
    case 'choke': {
      const barrier = sim.worldMechanics?.collapsibleChokes?.find((c) => c.id === id);
      const collapsed = barrier && getRememberedChoke(sim, barrier, team, false).state === 'collapsed';
      title =
        barrier?.kind === 'tunnel'
          ? t('maps.scene.tunnel_portal_deck', undefined, info.title)
          : t(
              'modes.collapsible.' + (barrier?.kind === 'holo_arch' ? 'holo_arch' : 'collapsible_gantry') + '.name',
              undefined,
              info.title
            );
      hitPoints();
      subtitle = collapsed ? text('blocked', 'Route blocked') : text('pass', 'Open crossing');
      benefit = text('demolish', 'Destroying this structure blocks the route for {time}.', {
        time: seconds(barrier?.clearTime ?? 45),
      });
      howToUse = text('clear', 'Remove the rubble or wait for the route to reopen.');
      detail = collapsed ? howToUse : benefit;
      break;
    }
    case 'edge_portal':
    case 'tunnel': {
      const key = kind === 'edge_portal' ? 'sector_edge_blast_portal' : 'tunnel_portal_deck';
      subtitle = getLocalizedSceneLabel(key);
      if (info.title === 'SUB-ARTERIAL TUNNEL PORTAL' || info.title === 'Sector Edge Blast Portal') title = subtitle;
      detail = howToUse = text('route', 'Route marker · no capture');
      benefit = text('story', '{site} is a local landmark in this sector.', { site: subtitle });
      break;
    }
    case 'vignette':
    case 'cover_field': {
      const cover = info.cover;
      if (kind === 'vignette') {
        const scene =
          map?.sceneSites?.find((s) => s.id === id) ??
          map?.sceneSites?.find((s) => Math.hypot(s.x - info.x, s.z - info.z) < 2.5);
        const vignette = map?.vignettes?.find((v, i) => (v.id ?? 4000 + i) === id);
        const kit = scene?.kitId ?? vignette?.kind;
        const place = text('zone', 'Landmark');
        subtitle = kit ? getLocalizedSceneLabel(kit, place) : place;
        if (scene) title = formatPlaceName(scene);
        if (scene?.state) ringBadge = text('state' + scene.state[0].toUpperCase() + scene.state.slice(1), active);
        detail = howToUse = text('scenery', 'Landmark · no capture or pickup');
        benefit =
          getContentLocale() === 'en'
            ? info.benefit
            : text('story', '{site} is a local landmark in this sector.', { site: subtitle });
      }
      if (cover) {
        const pct = Math.round((1 - cover.damageMult) * 100);
        detail = text('cover', 'Infantry · −{pct}% damage', { pct });
        if (kind === 'cover_field') {
          title = t('uiHud.ftue.coverField', undefined, 'Cover field');
          subtitle = map?.sceneSites?.find((s) => s.id === cover.siteId)?.name ?? radius(cover.radius);
        }
        ringBadge = radius(cover.radius);
        howToUse = t('uiHud.stats.badge.coverField', { pct }, info.howToUse);
        if (!benefit) benefit = detail;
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
    if (kind === 'tech_landmark') {
      subtitle = t('uiHud.anchors.landmark', undefined, 'LANDMARK');
      if (getContentLocale() !== 'en' && !claimable && owner) ringBadge = active + ' · ' + owner.toUpperCase();
    } else if (owner) {
      subtitle = owner.toUpperCase() + (info.capacity ? ' · ' + info.capacity : '');
      if (info.owner >= 0) title += ' · ' + owner;
    }
  }
  if (info.captureProgress != null) {
    barLabel = claimable || capturing ? claim : text('online', 'Controlled');
    barText = claimable || capturing ? Math.round(clamp(info.captureProgress, 0, 1) * 100) + '%' : active;
  }
  return {
    ...info,
    title: title.toUpperCase(),
    hoverLabel: detail,
    subtitle,
    barLabel,
    barText,
    ringBadge,
    badges,
    benefit,
    howToUse,
    detail,
    progress,
    barRatio: capturing ? clamp(info.captureProgress ?? 0, 0, 1) : barLabel ? info.barRatio : null,
  };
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
