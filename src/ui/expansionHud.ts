import { presentInfoCard } from './hud/infoCard.js';
import { firstBinding, disposeDom, listenerOptions, ownCleanup, ownObserver } from './lifetime.js';
/**
 * Expansion HUD & Lobby Mutators Controller.
 * Manages:
 *  - Lobby Mutators toggle grid (.mutator-panel)
 *  - Core Vault 5-slot strip & Tier/Calldown pills (#relic-vault-strip)
 *  - Cataclysm alert & countdown banner (#cataclysm-banner)
 *  - Relic Ascendance & Sacred Resonator hold timers (#ascendance-banner)
 *  - Contextual Inspector extras (DROP CORE, EJECT GARRISON, HACK BRIDGE, INFILTRATE LAB)
 */
import type { HudCallbacks, SimulationLike } from '../game/types.js';
import { clamp } from '../engine/math.js';
import { BUILDINGS, getDefName } from '../game/config.js';
import { isNewSceneRuleItem } from '../game/expansionConfig.js';
import { forEachActiveTechLandmark } from '../game/worldSystemHelpers.js';
import { collectSelectedAliveEntities, isFriendlyTeamRelation } from '../net/modeTelemetry.js';
import { CachedDomController, formatCeilClockMmSs } from './domUtils.js';
import { CoreDelayActions } from './coreDelayAction.js';
import { bindRovingGroup, syncRovingTabindex } from './frontKeyboard.js';
import {
  attachFallbackTooltip,
  closePopover,
  installSafariHintGuard,
  isPopoverOpen,
  openPopover,
  positionAnchoredFallback,
  supportsAnchorPositioning,
  supportsNativePopover,
  togglePopover,
  wirePopoverAria,
} from './popoverHelpers.js';
import { getBonusIconSvg, type BonusIconKind } from './bonusIcons.js';
import { getLocalizedFactionShort } from '../i18n/catalogFormat.js';
import { t } from '../i18n/format.js';
import { vortex } from '../game/sim/fieldDisasters.js';
import { formatDisasterLabel, formatDisasterSubtitle } from '../i18n/simFormat.js';

export type CacheMutatorMode = 'off' | 'standard' | 'chaos';
export type DisasterMutatorMode = 'off' | 'rare' | 'standard' | 'chaos';

export interface ExpansionMutators {
  legends?: boolean;
  relics: boolean;
  relicVictory: boolean;
  caches: CacheMutatorMode;
  disasters: DisasterMutatorMode;
  bridges: boolean;
  sacredVictory: boolean;
  wonders: boolean;
  sceneRules: boolean;
  diplomacy: boolean;
  exploredMap: boolean;
}

export interface ExpansionHudCallbacks extends HudCallbacks {
  onDispatchCommand?: (cmd: string, payload: Record<string, unknown>) => boolean;
  onMutatorChange?: (next: ExpansionMutators, key: string, value: unknown) => void;
}

export interface VaultTierSpec {
  tier: number;
  name: string;
  active: boolean;
  summary: string;
}

interface VaultPopoverData {
  effectiveOwned: number;
  totalCores: number;
  localFaction: string;
  tiers: VaultTierSpec[];
  socketedEntries: Array<{ name: string; count: number }>;
  ascLine: string;
}

export interface ExpansionMountContainers {
  topHud?: HTMLElement | null;
  hudContainer?: HTMLElement | null;
  app?: HTMLElement | null;
  vaultContainer?: HTMLElement | null;
  cataclysmContainer?: HTMLElement | null;
  ascendanceContainer?: HTMLElement | null;
  anchorsContainer?: HTMLElement | null;
  mutatorsContainer?: HTMLElement | null;
  mutators?: Partial<ExpansionMutators> | Record<string, unknown>;
  onMutatorChange?: (next: ExpansionMutators, key: string, value: unknown) => void;
}

export interface OwnedAnchorEntry {
  kind: string;
  id: number | string;
  label: string;
  ruleTag: string;
  x: number;
  z: number;
}

const OWNED_LANDMARK_TAG_SPECS: Record<string, { labelKey: string; label: string; ruleKey: string; ruleTag: string }> =
  {
    substation: {
      labelKey: 'uiHud.anchors.substation',
      label: 'SUBSTATION',
      ruleKey: 'uiHud.anchors.rule.substation',
      ruleTag: '+60 PWR',
    },
    watch_post: {
      labelKey: 'uiHud.anchors.watchPost',
      label: 'WATCH POST',
      ruleKey: 'uiHud.anchors.rule.watchPost',
      ruleTag: '10T RADAR',
    },
    geo_reactor: {
      labelKey: 'uiHud.anchors.geoReactor',
      label: 'GEO REACTOR',
      ruleKey: 'uiHud.anchors.rule.geoReactor',
      ruleTag: '+90 PWR',
    },
    overwatch_spire: {
      labelKey: 'uiHud.anchors.overwatch',
      label: 'OVERWATCH',
      ruleKey: 'uiHud.anchors.rule.overwatch',
      ruleTag: '24T RADAR',
    },
    nano_gantry: {
      labelKey: 'uiHud.anchors.nanoGantry',
      label: 'NANO GANTRY',
      ruleKey: 'uiHud.anchors.rule.nanoGantry',
      ruleTag: '+2.5 HP/s',
    },
    skydrop_pad: {
      labelKey: 'uiHud.anchors.skydropPad',
      label: 'SKYDROP PAD',
      ruleKey: 'uiHud.anchors.rule.skydropPad',
      ruleTag: '90s POD',
    },
  };

/**
 * Collects the tactical map rule anchors held by `playerTeam` itself. Allied anchors are left out:
 * the panel lists only what this player claimed. A negative team (an observer with no POV) holds none.
 */
export function collectOwnedAnchors(
  sim: (SimulationLike & AnyRecord) | null | undefined,
  playerTeam = 0
): OwnedAnchorEntry[] {
  if (!sim || !(playerTeam >= 0)) return [];
  const anchors: OwnedAnchorEntry[] = [];
  const hideNewSceneRules = sim.mutators?.sceneRules === false;
  const worldSys = sim.world || sim.worldMechanics || null;

  forEachActiveTechLandmark<{ id?: number | string; type: string; owner?: number; x?: number; z?: number }>(
    worldSys?.techLandmarks,
    hideNewSceneRules,
    isNewSceneRuleItem,
    (lm, i) => {
      const owner = lm.owner ?? -1;
      if (owner !== playerTeam) return;
      const spec = OWNED_LANDMARK_TAG_SPECS[lm.type];
      const label = spec
        ? t(spec.labelKey, undefined, spec.label)
        : lm.type
          ? String(lm.type).toUpperCase()
          : t('uiHud.anchors.landmark', undefined, 'LANDMARK');
      const ruleTag = spec ? t(spec.ruleKey, undefined, spec.ruleTag) : t('uiHud.anchors.rule.tech', undefined, 'TECH');
      anchors.push({
        kind: 'tech_landmark',
        id: lm.id ?? i + 1,
        label,
        ruleTag,
        x: lm.x ?? 0,
        z: lm.z ?? 0,
      });
    }
  );

  const garrisons = worldSys?.garrisons || [];
  for (let i = 0; i < garrisons.length; i++) {
    const g = garrisons[i];
    if (!g || g.destroyed || (g.hp ?? 1) <= 0 || (hideNewSceneRules && isNewSceneRuleItem('garrison', g))) continue;
    const occCount = Array.isArray(g.occupants) ? g.occupants.length : (g.garrisonCount ?? 0);
    const owner = g.owner ?? -1;
    if (occCount <= 0 || owner !== playerTeam) continue;
    const isRuin = g.type === 'fortified_ruin';
    const isPrecinct = g.type === 'precinct_bunker';
    const maxOcc = g.maxOccupants || (isRuin ? 3 : 4);
    anchors.push({
      kind: 'garrison',
      id: g.id ?? i + 1,
      label: isRuin
        ? t('uiHud.anchors.fortifiedRuin', undefined, 'FORTIFIED RUIN')
        : isPrecinct
          ? t('uiHud.anchors.precinct', undefined, 'PRECINCT')
          : t('uiHud.anchors.strongpoint', undefined, 'STRONGPOINT'),
      ruleTag: t('uiHud.anchors.rule.gar', { cur: occCount, max: maxOcc }, `${occCount}/${maxOcc} GAR`),
      x: g.x ?? 0,
      z: g.z ?? 0,
    });
  }

  const relays = sim.salvageNodes || [];
  for (let i = 0; i < relays.length; i++) {
    const sn = relays[i];
    if (!sn) continue;
    const owner = sn.owner ?? -1;
    if (owner !== playerTeam) continue;
    anchors.push({
      kind: 'salvage_relay',
      id: sn.id ?? i + 1,
      label: t('uiHud.anchors.relay', undefined, 'RELAY'),
      ruleTag: t('uiHud.anchors.rule.relay', undefined, '+2 ALY/s'),
      x: sn.x ?? 0,
      z: sn.z ?? 0,
    });
  }

  const waystations = worldSys?.maglev?.waystations || worldSys?.waystations || [];
  for (let i = 0; i < waystations.length; i++) {
    const ws = waystations[i];
    if (!ws) continue;
    const owner = ws.owner ?? -1;
    if (owner !== playerTeam) continue;
    anchors.push({
      kind: 'waystation',
      id: ws.id ?? i + 1,
      label: t('uiHud.anchors.waystation', undefined, 'WAYSTATION'),
      ruleTag: t('uiHud.anchors.rule.freight', undefined, 'FREIGHT'),
      x: ws.x ?? 0,
      z: ws.z ?? 0,
    });
  }

  const sacredSites = worldSys?.sacredSites || [];
  for (let i = 0; i < sacredSites.length; i++) {
    const s = sacredSites[i];
    if (!s) continue;
    const owner = s.owner ?? -1;
    if (owner !== playerTeam) continue;
    anchors.push({
      kind: 'sacred_site',
      id: s.id ?? i + 1,
      label: t('uiHud.anchors.resonator', undefined, 'RESONATOR'),
      ruleTag: t('uiHud.anchors.rule.sacred', undefined, 'SACRED'),
      x: s.x ?? 0,
      z: s.z ?? 0,
    });
  }

  return anchors;
}

/**
 * The team whose anchors the panel lists. A player sees their own team. An observer (replay or
 * spectator host) passes `observerPovTeam`: the POV team the observer HUD shows, or -1 for the
 * all-map view, which lists no anchors.
 */
export function resolveAnchorsTeam(
  sim: AnyRecord | null | undefined,
  uiState: { observerPovTeam?: number | null } | null | undefined = {}
): number {
  const pov = uiState?.observerPovTeam;
  if (typeof pov === 'number' && Number.isFinite(pov)) return pov >= 0 ? Math.floor(pov) : -1;
  const own = sim?.localTeam ?? sim?.playerTeam ?? 0;
  return typeof own === 'number' && Number.isFinite(own) ? own : -1;
}

export interface InspectorBadge {
  id: string;
  label: string;
  className: string;
  tone: string;
  title: string;
}

export interface InspectorAction {
  id: string;
  label: string;
  keyHint: string | null;
  className: string;
  tone: string;
  title: string;
  disabled: boolean;
  payload: Record<string, unknown>;
  onClick: () => void;
}

export interface InspectorExtras {
  badges: InspectorBadge[];
  actions: InspectorAction[];
  hint: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

export const EXPANSION_MUTATOR_DEFAULTS: Readonly<ExpansionMutators> = Object.freeze({
  legends: false,
  relics: true,
  relicVictory: true,
  caches: 'standard',
  disasters: 'standard',
  bridges: true,
  sacredVictory: true,
  wonders: true,
  sceneRules: true,
  diplomacy: true,
  exploredMap: false,
});

const CACHE_MODE_SPECS: ReadonlyArray<{ value: CacheMutatorMode; labelKey: string; label: string }> = [
  { value: 'off', labelKey: 'uiHud.mutators.mode.off', label: 'OFF' },
  { value: 'standard', labelKey: 'uiHud.mutators.mode.std', label: 'STD' },
  { value: 'chaos', labelKey: 'uiHud.mutators.mode.chaos', label: 'CHAOS' },
];

const DISASTER_MODE_SPECS: ReadonlyArray<{ value: DisasterMutatorMode; labelKey: string; label: string }> = [
  { value: 'off', labelKey: 'uiHud.mutators.mode.off', label: 'OFF' },
  { value: 'rare', labelKey: 'uiHud.mutators.mode.rare', label: 'RARE' },
  { value: 'standard', labelKey: 'uiHud.mutators.mode.std', label: 'STD' },
  { value: 'chaos', labelKey: 'uiHud.mutators.mode.chaos', label: 'CHAOS' },
];

function normalizeMutators(raw: Record<string, unknown> = {}): ExpansionMutators {
  const src = raw && typeof raw === 'object' ? raw : {};
  const caches = (
    ['off', 'standard', 'chaos'].includes(String(src.caches)) ? src.caches : EXPANSION_MUTATOR_DEFAULTS.caches
  ) as CacheMutatorMode;
  const disasters = (
    ['off', 'rare', 'standard', 'chaos'].includes(String(src.disasters))
      ? src.disasters
      : EXPANSION_MUTATOR_DEFAULTS.disasters
  ) as DisasterMutatorMode;
  return {
    legends: src.legends === true,
    relics: src.relics !== undefined ? Boolean(src.relics) : EXPANSION_MUTATOR_DEFAULTS.relics,
    relicVictory: src.relicVictory !== undefined ? Boolean(src.relicVictory) : EXPANSION_MUTATOR_DEFAULTS.relicVictory,
    caches,
    disasters,
    bridges: src.bridges !== undefined ? Boolean(src.bridges) : EXPANSION_MUTATOR_DEFAULTS.bridges,
    sacredVictory:
      src.sacredVictory !== undefined ? Boolean(src.sacredVictory) : EXPANSION_MUTATOR_DEFAULTS.sacredVictory,
    wonders: src.wonders !== undefined ? Boolean(src.wonders) : EXPANSION_MUTATOR_DEFAULTS.wonders,
    sceneRules: src.sceneRules !== undefined ? Boolean(src.sceneRules) : EXPANSION_MUTATOR_DEFAULTS.sceneRules,
    diplomacy: src.diplomacy !== undefined ? Boolean(src.diplomacy) : EXPANSION_MUTATOR_DEFAULTS.diplomacy,
    exploredMap: src.exploredMap !== undefined ? Boolean(src.exploredMap) : EXPANSION_MUTATOR_DEFAULTS.exploredMap,
  };
}

export type AscendanceUrgency = 'steady' | 'elevated' | 'urgent' | 'critical';

export function resolveAscendanceUrgency(timeLeftSec: number): AscendanceUrgency {
  const rem = Number(timeLeftSec);
  if (!Number.isFinite(rem) || rem > 120) return 'steady';
  if (rem <= 30) return 'critical';
  if (rem <= 60) return 'urgent';
  return 'elevated';
}

function formatTimerClock(seconds: unknown): string {
  return formatCeilClockMmSs(seconds);
}

function isFriendlyTeam(
  sim: AnyRecord | null | undefined,
  playerTeam: number,
  teamId: number | null | undefined
): boolean {
  return isFriendlyTeamRelation(sim, playerTeam, teamId);
}

function formatHolderLabel(
  sim: AnyRecord | null | undefined,
  playerTeam: number,
  teamId: number | null | undefined,
  allianceTeam: number | null = null,
  isObserver = false
): string {
  const neutral = isObserver || playerTeam < 0;
  const allyTxt = t('uiHud.expansion.ally', undefined, 'ALLY');
  const hostileTxt = t('uiHud.expansion.hostile', undefined, 'HOSTILE');
  if (teamId != null && teamId >= 0 && sim?.teams?.[teamId]) {
    const tm = sim.teams[teamId];
    const faction = tm.faction
      ? getLocalizedFactionShort(String(tm.faction)).toUpperCase()
      : t('uiHud.expansion.command', undefined, 'COMMAND');
    if (neutral) {
      const name = String(tm.name || `P${teamId + 1}`).trim();
      return `${name} · ${faction}`;
    }
    const rel = isFriendlyTeam(sim, playerTeam, teamId) ? allyTxt : hostileTxt;
    return `P${teamId + 1} ${faction} · ${rel}`;
  }
  if (allianceTeam != null) {
    const teamTxt = t('uiHud.expansion.teamNum', { n: allianceTeam }, `TEAM ${allianceTeam}`);
    if (neutral) return teamTxt;
    const pAll = sim?.teams?.[playerTeam]?.allianceTeam;
    const rel = pAll != null && pAll === allianceTeam ? allyTxt : hostileTxt;
    return `${teamTxt} · ${rel}`;
  }
  return t('uiHud.expansion.contested', undefined, 'CONTESTED');
}

export interface InspectorExtrasContext {
  sim: SimulationLike & AnyRecord;
  badges: InspectorBadge[];
  actions: InspectorAction[];
  playerTeam: number;
  idSet: Set<number>;
  selectedUnits: AnyRecord[];
  selectedBuildings: AnyRecord[];
}

export function buildInspectorExtras(
  sim: (SimulationLike & AnyRecord) | null | undefined,
  uiState: AnyRecord | undefined,
  populate: (ctx: InspectorExtrasContext) => string | null | void
): InspectorExtras {
  const badges: InspectorBadge[] = [];
  const actions: InspectorAction[] = [];
  if (!sim) return { badges, actions, hint: null };
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const isObserver =
    playerTeam < 0 || Boolean(uiState?.isObserver || uiState?.readOnly || uiState?.observerPovTeam != null);
  const ids: number[] = Array.isArray(uiState?.selectedIds) ? uiState.selectedIds : [];
  const { idSet, selectedUnits, selectedBuildings } = collectSelectedAliveEntities(sim, ids);
  const hint =
    populate({
      sim,
      badges,
      actions,
      playerTeam: isObserver ? -1 : playerTeam,
      idSet,
      selectedUnits,
      selectedBuildings,
    }) ?? null;
  return { badges, actions, hint };
}

export class ExpansionHud extends CachedDomController {
  private readonly coreDelays: CoreDelayActions;
  root: HTMLElement | null;
  cb: ExpansionHudCallbacks;
  dockEl: HTMLElement | null;
  vaultEl: HTMLElement | null;
  vaultToggleBtn: HTMLButtonElement | null;
  vaultCountEl: HTMLElement | null;
  vaultSlotsContainer: HTMLElement | null;
  vaultSlots: HTMLElement[];
  tierBadges: HTMLElement[];
  vaultActiveSummaryEl: HTMLElement | null;
  _vaultSummaryTooltipCleanups: Array<() => void>;
  vaultPopoverEl: HTMLElement | null;
  private _vaultPopoverOpen: boolean;
  private _lastVaultPopoverData: VaultPopoverData | null;
  calldownsEl: HTMLElement | null;
  btnDropBunker: HTMLButtonElement | null;
  bunkerTimerEl: HTMLElement | null;
  btnSkyDrop: HTMLButtonElement | null;
  skyDropTimerEl: HTMLElement | null;
  cataclysmEl: HTMLElement | null;
  cataclysmTitleEl: HTMLElement | null;
  cataclysmSubEl: HTMLElement | null;
  cataclysmTimerEl: HTMLElement | null;
  cataclysmJumpBtn: HTMLButtonElement | null;
  cataclysmBarFill: HTMLElement | null;
  ascendanceEl: HTMLElement | null;
  relicAscRow: HTMLElement | null;
  relicAscKicker: HTMLElement | null;
  relicAscHolder: HTMLElement | null;
  relicAscClock: HTMLElement | null;
  relicAscFill: HTMLElement | null;
  sacredAscRow: HTMLElement | null;
  sacredAscKicker: HTMLElement | null;
  sacredAscHolder: HTMLElement | null;
  sacredAscClock: HTMLElement | null;
  sacredAscFill: HTMLElement | null;
  wonderAscRow: HTMLElement | null;
  wonderAscKicker: HTMLElement | null;
  wonderAscHolder: HTMLElement | null;
  wonderAscClock: HTMLElement | null;
  wonderAscFill: HTMLElement | null;
  anchorsEl: HTMLElement | null;
  anchorsCountEl: HTMLElement | null;
  anchorsListEl: HTMLElement | null;
  private _lastCataclysmTarget: { x: number; z: number } | null;
  private _boundMutatorHandlers: WeakMap<
    HTMLElement,
    { onChangeEvt: (e: Event) => void; onClickEvt: (e: MouseEvent) => void }
  >;

  constructor({ root = null, callbacks = {} }: { root?: HTMLElement | null; callbacks?: ExpansionHudCallbacks } = {}) {
    super();
    this.root = root || (typeof document !== 'undefined' ? document.getElementById('app') : null);
    this.cb = callbacks || {};
    this.coreDelays = new CoreDelayActions(this.cb);

    this.dockEl = null;
    this.vaultEl = null;
    this.vaultToggleBtn = null;
    this.vaultCountEl = null;
    this.vaultSlotsContainer = null;
    this.vaultSlots = [];
    this.tierBadges = [];
    this.vaultActiveSummaryEl = null;
    this._vaultSummaryTooltipCleanups = [];
    this.vaultPopoverEl = null;
    this._vaultPopoverOpen = false;
    this._lastVaultPopoverData = null;
    this.calldownsEl = null;
    this.btnDropBunker = null;
    this.bunkerTimerEl = null;
    this.btnSkyDrop = null;
    this.skyDropTimerEl = null;

    this.cataclysmEl = null;
    this.cataclysmTitleEl = null;
    this.cataclysmSubEl = null;
    this.cataclysmTimerEl = null;
    this.cataclysmJumpBtn = null;
    this.cataclysmBarFill = null;

    this.ascendanceEl = null;
    this.relicAscRow = null;
    this.relicAscKicker = null;
    this.relicAscHolder = null;
    this.relicAscClock = null;
    this.relicAscFill = null;
    this.sacredAscRow = null;
    this.sacredAscKicker = null;
    this.sacredAscHolder = null;
    this.sacredAscClock = null;
    this.sacredAscFill = null;
    this.wonderAscRow = null;
    this.wonderAscKicker = null;
    this.wonderAscHolder = null;
    this.wonderAscClock = null;
    this.wonderAscFill = null;
    this.anchorsEl = null;
    this.anchorsCountEl = null;
    this.anchorsListEl = null;

    this._lastCataclysmTarget = null;
    this._boundMutatorHandlers = new WeakMap();
  }

  /**
   * Mounts Core Vault strip, Cataclysm banner, and Ascendance timers into HUD containers.
   * Accepts `{ topHud, app, vaultContainer, cataclysmContainer, ascendanceContainer, mutatorsContainer, mutators, onMutatorChange }`
   * or a single HTMLElement.
   */
  mount(containers: ExpansionMountContainers | HTMLElement = {}): this {
    if (typeof document === 'undefined') return this;
    const opts: ExpansionMountContainers =
      typeof HTMLElement !== 'undefined' && containers instanceof HTMLElement
        ? { topHud: containers }
        : (containers as ExpansionMountContainers) || {};

    const hasExplicitHudTarget =
      (typeof HTMLElement !== 'undefined' && containers instanceof HTMLElement) ||
      Boolean(
        opts.topHud ||
        opts.hudContainer ||
        opts.app ||
        opts.vaultContainer ||
        opts.cataclysmContainer ||
        opts.ascendanceContainer ||
        opts.anchorsContainer
      );

    // Lobby mutator-only mounts must not create or bind live-match HUD widgets before HUDController mounts.
    if (!opts.mutatorsContainer || hasExplicitHudTarget) {
      const hudHost =
        opts.topHud ||
        opts.hudContainer ||
        document.getElementById('hud-intel-column') ||
        document.getElementById('top-left-hud') ||
        opts.app ||
        this.root ||
        document.getElementById('app') ||
        document.body;

      if (!this.dockEl) {
        this.dockEl = document.getElementById('expansion-hud-dock') || document.createElement('div');
        this.dockEl.id = 'expansion-hud-dock';
        this.dockEl.className = 'expansion-hud-dock';
      }
      if (
        hudHost &&
        this.dockEl.parentElement !== hudHost &&
        !opts.vaultContainer &&
        !opts.cataclysmContainer &&
        !opts.ascendanceContainer &&
        !opts.anchorsContainer
      ) {
        hudHost.appendChild(this.dockEl);
      }

      const ascendanceHost =
        opts.ascendanceContainer || opts.app || document.getElementById('app') || this.root || this.dockEl;
      this._ensureVaultStrip(opts.vaultContainer || this.dockEl);
      this._ensureCataclysmBanner(opts.cataclysmContainer || this.dockEl);
      this._ensureAscendanceBanner(ascendanceHost);
      this._ensureOwnedAnchorsStrip(opts.anchorsContainer || this.dockEl);
    }

    if (opts.mutatorsContainer) {
      opts.mutatorsContainer.innerHTML = this.buildMutatorsMarkup(opts.mutators);
      if (opts.onMutatorChange || this.cb.onMutatorChange) {
        this.bindMutators(opts.mutatorsContainer, opts.onMutatorChange || this.cb.onMutatorChange);
      }
    }

    return this;
  }

  _ensureVaultStrip(host: HTMLElement | null): void {
    if (!this.vaultEl) {
      const existing = document.getElementById('relic-vault-strip');
      if (existing) {
        this.vaultEl = existing;
      } else {
        const el = document.createElement('section');
        el.id = 'relic-vault-strip';
        el.className = 'pl';
        el.setAttribute('aria-label', t('uiHud.vault.ariaVault', undefined, 'Singularity Core Vault'));
        el.hidden = true;
        const emptySlotTip = t('uiHud.vault.emptySlot', undefined, 'Empty Core Slot');
        const readyLabel = t('uiHud.vault.ready', undefined, 'READY');
        el.innerHTML = `
          <button type="button" id="relic-vault-toggle-btn" class="relic-vault-head relic-vault-head-btn" popovertarget="relic-vault-popover" aria-label="${t('uiHud.vault.ariaToggle', undefined, 'Toggle Core Vault Bonus Breakdown')}">
            <span class="relic-vault-label">${t('uiHud.vault.label', undefined, 'CORE VAULT')}</span>
            <span id="relic-vault-count" class="relic-vault-count">0/5</span>
          </button>
          <div class="relic-slots" role="group" aria-label="${t('uiHud.vault.ariaSlots', undefined, 'Singularity Core Slots')}">
            <span class="relic-slot" data-slot="0" title="${emptySlotTip}"></span>
            <span class="relic-slot" data-slot="1" title="${emptySlotTip}"></span>
            <span class="relic-slot" data-slot="2" title="${emptySlotTip}"></span>
            <span class="relic-slot" data-slot="3" title="${emptySlotTip}"></span>
            <span class="relic-slot" data-slot="4" title="${emptySlotTip}"></span>
          </div>
          <div class="relic-divider" aria-hidden="true"></div>
          <div class="relic-tier-badges">
            <span class="relic-tier-badge tier-1" data-tier="1" title="${t('uiHud.vault.tier1Tip', undefined, 'Core 1 — Industrial Overdrive: +20% VTX & Alloy yield, +15% unit build speed')}">${t('uiHud.vault.tier1Badge', undefined, 'OVERDRIVE')}</span>
            <span class="relic-tier-badge tier-2" data-tier="2" title="${t('uiHud.vault.tier2Tip', undefined, 'Core 2 — Apex Protocol: Faction Combat Doctrine & Calldown')}">${t('uiHud.vault.tier2Badge', undefined, 'APEX')}</span>
            <span class="relic-tier-badge tier-3" data-tier="3" title="${t('uiHud.vault.tier3Tip', undefined, 'Core 3+ — Singularity Supercharge: -40% Catalyst CD, +25% Defense Power')}">${t('uiHud.vault.tier3Badge', undefined, 'SUPERCHARGE')}</span>
          </div>
          <div id="expansion-calldowns" class="calldown-pills" hidden>
            <button type="button" id="btn-calldown-bunker" class="comic-btn calldown-pill bunker" hidden title="${t('uiHud.vault.dropBunkerTip', undefined, 'Ironbloom Apex Protocol — Call Orbital Drop-Bunker')}">
              <span>${t('uiHud.vault.dropBunker', undefined, 'DROP-BUNKER')}</span>
              <span id="calldown-bunker-timer" class="calldown-timer">${readyLabel}</span>
            </button>
            <button type="button" id="btn-calldown-skydrop" class="comic-btn calldown-pill skydrop" hidden title="${t('uiHud.vault.skyDropTip', undefined, 'Sky-Drop Pad — Deploy Free Drop-Pod Squad')}">
              <span>${t('uiHud.vault.skyDrop', undefined, 'SKY-DROP')}</span>
              <span id="calldown-skydrop-timer" class="calldown-timer">${readyLabel}</span>
            </button>
          </div>
          <div id="relic-vault-active-summary" class="relic-vault-active-summary" hidden></div>
        `;
        this.vaultEl = el;
      }

      this.vaultToggleBtn = this.vaultEl.querySelector('#relic-vault-toggle-btn');
      this.vaultCountEl = this.vaultEl.querySelector('#relic-vault-count');
      this.vaultSlotsContainer = this.vaultEl.querySelector('.relic-slots');
      this.vaultSlots = Array.from(this.vaultEl.querySelectorAll('.relic-slot'));
      this.tierBadges = Array.from(this.vaultEl.querySelectorAll('.relic-tier-badge'));
      this.vaultActiveSummaryEl = this.vaultEl.querySelector('#relic-vault-active-summary');
      this.calldownsEl = this.vaultEl.querySelector('#expansion-calldowns');
      this.btnDropBunker = this.vaultEl.querySelector('#btn-calldown-bunker');
      this.bunkerTimerEl = this.vaultEl.querySelector('#calldown-bunker-timer');
      this.btnSkyDrop = this.vaultEl.querySelector('#btn-calldown-skydrop');
      this.skyDropTimerEl = this.vaultEl.querySelector('#calldown-skydrop-timer');

      if (this.vaultToggleBtn && !this.vaultToggleBtn.hasAttribute('popovertarget')) {
        this.vaultToggleBtn.setAttribute('popovertarget', 'relic-vault-popover');
      }

      if (firstBinding(this, this.vaultEl, 'popoverBound')) {
        this.vaultEl.addEventListener(
          'click',
          (e: MouseEvent) => {
            const target = e.target as Element | null;
            if (target?.closest?.('#expansion-calldowns')) return;
            const hitNativeBtn =
              target?.closest?.('#relic-vault-toggle-btn') &&
              this.vaultToggleBtn?.hasAttribute('popovertarget') &&
              supportsNativePopover(this.vaultPopoverEl);
            this.cb.onUiClick?.();
            if (hitNativeBtn) return;
            e.stopPropagation();
            this._toggleVaultPopover();
          },
          listenerOptions(this)
        );
      }

      if (this.btnDropBunker && firstBinding(this, this.btnDropBunker, 'bound')) {
        this.btnDropBunker.addEventListener(
          'click',
          () => {
            this.cb.onUiClick?.();
            this.cb.onCallDropBunker?.();
          },
          listenerOptions(this)
        );
      }
      if (this.btnSkyDrop && firstBinding(this, this.btnSkyDrop, 'bound')) {
        this.btnSkyDrop.addEventListener(
          'click',
          () => {
            this.cb.onUiClick?.();
            this.cb.onCallSkyDrop?.();
          },
          listenerOptions(this)
        );
      }
    }

    if (host && this.vaultEl.parentElement !== host) {
      host.appendChild(this.vaultEl);
    }

    if (!this.vaultPopoverEl) {
      const existingPop = document.getElementById('relic-vault-popover');
      if (existingPop) {
        this.vaultPopoverEl = existingPop;
      } else {
        const pop = document.createElement('aside');
        pop.id = 'relic-vault-popover';
        pop.className = 'comic-panel relic-vault-popover';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-label', t('uiHud.vault.ariaPopover', undefined, 'Core Vault Bonus Breakdown'));
        this.vaultPopoverEl = pop;
      }

      this.vaultPopoverEl.setAttribute('popover', 'auto');
      this.vaultPopoverEl.removeAttribute('hidden');
      ownCleanup(this, installSafariHintGuard(document));

      if (firstBinding(this, this.vaultPopoverEl, 'bound')) {
        this.vaultEl.removeAttribute('aria-expanded');
        if (this.vaultToggleBtn) {
          ownCleanup(this, wirePopoverAria(this.vaultToggleBtn, this.vaultPopoverEl, { kind: 'dialog' }));
        }

        this.vaultPopoverEl.addEventListener(
          'beforetoggle',
          (e: Event) => {
            const toggleEvt = e as ToggleEvent;
            if (toggleEvt.newState === 'open') {
              if (this._lastVaultPopoverData) {
                this._renderVaultPopover(this._lastVaultPopoverData);
              }
              if (!supportsAnchorPositioning() && this.vaultEl) {
                positionAnchoredFallback(this.vaultEl, this.vaultPopoverEl, { placement: 'bottom-start', gap: 6 });
              }
            }
          },
          listenerOptions(this, { capture: true })
        );

        this.vaultPopoverEl.addEventListener(
          'toggle',
          (e: Event) => {
            const toggleEvt = e as ToggleEvent;
            const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(this.vaultPopoverEl);
            this._vaultPopoverOpen = open;
            this.vaultEl?.classList.toggle('is-popover-open', open);
            if (open && this._lastVaultPopoverData) {
              this._renderVaultPopover(this._lastVaultPopoverData);
            }
          },
          listenerOptions(this, { capture: true })
        );

        if (!supportsNativePopover(this.vaultPopoverEl)) {
          document.addEventListener(
            'click',
            (e: MouseEvent) => {
              if (!this._vaultPopoverOpen) return;
              if (
                e.target instanceof Node &&
                (this.vaultEl?.contains(e.target) || this.vaultPopoverEl?.contains(e.target))
              ) {
                return;
              }
              this._setVaultPopoverOpen(false);
            },
            listenerOptions(this)
          );
          document.addEventListener(
            'keydown',
            (e: KeyboardEvent) => {
              if (e.key === 'Escape' && this._vaultPopoverOpen) {
                this._setVaultPopoverOpen(false);
              }
            },
            listenerOptions(this)
          );
        }
      }
    }

    if (host && this.vaultPopoverEl.parentElement !== host) {
      host.appendChild(this.vaultPopoverEl);
    }
  }

  _setVaultPopoverOpen(open: boolean): void {
    if (!this.vaultPopoverEl || !this.vaultEl) return;
    const shouldShow = Boolean(open) && !this.vaultEl.hidden;
    this._vaultPopoverOpen = shouldShow;
    if (shouldShow) {
      if (this._lastVaultPopoverData) {
        this._renderVaultPopover(this._lastVaultPopoverData);
      }
      openPopover(this.vaultPopoverEl, this.vaultEl);
      if (!supportsAnchorPositioning()) {
        positionAnchoredFallback(this.vaultEl, this.vaultPopoverEl, { placement: 'bottom-start', gap: 6 });
      }
    } else {
      closePopover(this.vaultPopoverEl);
    }
    this.vaultEl.classList.toggle('is-popover-open', shouldShow);
    this.vaultToggleBtn?.setAttribute('aria-expanded', String(shouldShow));
  }

  _toggleVaultPopover(): void {
    if (!this.vaultPopoverEl || !this.vaultEl) return;
    if (this.vaultEl.hidden) {
      closePopover(this.vaultPopoverEl);
      return;
    }
    if (supportsNativePopover(this.vaultPopoverEl)) {
      const nextOpen = togglePopover(this.vaultPopoverEl, this.vaultEl);
      this._vaultPopoverOpen = nextOpen;
      if (nextOpen) {
        if (this._lastVaultPopoverData) {
          this._renderVaultPopover(this._lastVaultPopoverData);
        }
        if (!supportsAnchorPositioning()) {
          positionAnchoredFallback(this.vaultEl, this.vaultPopoverEl, { placement: 'bottom-start', gap: 6 });
        }
      }
    } else {
      this._setVaultPopoverOpen(!isPopoverOpen(this.vaultPopoverEl));
    }
  }

  _resolveVaultTierSpecs(
    bonuses: AnyRecord | null | undefined,
    localFaction: string,
    effectiveOwned: number
  ): VaultTierSpec[] {
    const apexSummary =
      localFaction === 'glassbone'
        ? t('uiHud.vault.apexSummary.glassbone', undefined, '+1 Extra Prism Split on Prism & Rail beams')
        : localFaction === 'chitin'
          ? t('uiHud.vault.apexSummary.chitin', undefined, '2× Vitrix Regen & Global Death Sporelings')
          : localFaction === 'aurelia'
            ? t('uiHud.vault.apexSummary.aurelia', undefined, '+15% Armor & +25% Shield Recharge')
            : localFaction === 'rustborn'
              ? t('uiHud.vault.apexSummary.rustborn', undefined, '+30% Salvage, +1.2 Siege Splash & Bonus Scrap Crates')
              : t('uiHud.vault.apexSummary.ironbloom', undefined, '+20% Armor, +1.5 Siege Splash & 45s Drop-Bunker');
    const localizedSpecs: VaultTierSpec[] = [
      {
        tier: 1,
        name: t('uiHud.vault.tier1Name', undefined, 'Industrial Overdrive'),
        active: effectiveOwned >= 1 || Boolean(bonuses?.industrialOverdrive),
        summary: t('uiHud.vault.tier1Summary', undefined, '+20% VTX & Alloy yield, +15% unit build speed'),
      },
      {
        tier: 2,
        name: t('uiHud.vault.tier2Name', undefined, 'Apex Protocol'),
        active: effectiveOwned >= 2 || Boolean(bonuses?.apexProtocol),
        summary: apexSummary,
      },
      {
        tier: 3,
        name: t('uiHud.vault.tier3Name', undefined, 'Singularity Supercharge'),
        active: effectiveOwned >= 3 || Boolean(bonuses?.singularitySupercharge),
        summary: t('uiHud.vault.tier3Summary', undefined, '+25% Defense damage & fire rate, -40% Catalyst CD'),
      },
    ];
    if (Array.isArray(bonuses?.tiers) && bonuses.tiers.length > 0) {
      return (bonuses.tiers as VaultTierSpec[]).map((bt) => {
        const match = localizedSpecs.find((ls) => ls.tier === bt.tier);
        return match ? { ...match, active: Boolean(bt.active) } : bt;
      });
    }
    return localizedSpecs;
  }

  _resolveVaultActiveEffectItems(
    bonuses: AnyRecord | null | undefined,
    localFaction: string,
    effectiveOwned: number
  ): Array<{ label: string; icon: BonusIconKind }> {
    const out: Array<{ label: string; icon: BonusIconKind }> = [];
    if (effectiveOwned >= 1 || bonuses?.industrialOverdrive) {
      out.push({
        label: t('uiHud.vault.activeChip.overdrive', undefined, '+20% VTX/ALY · +15% BUILD'),
        icon: 'yield',
      });
    }
    if (effectiveOwned >= 2 || bonuses?.apexProtocol) {
      if (localFaction === 'glassbone') {
        out.push({ label: t('uiHud.vault.activeChip.glassbone', undefined, 'APEX: +1 BEAM CHAIN'), icon: 'chain' });
      } else if (localFaction === 'chitin') {
        out.push({
          label: t('uiHud.vault.activeChip.chitin', undefined, 'APEX: 2× REGEN · SPORELINGS'),
          icon: 'repair',
        });
      } else if (localFaction === 'aurelia') {
        out.push({
          label: t('uiHud.vault.activeChip.aurelia', undefined, 'APEX: +15% ARMOR · +1 CHAIN'),
          icon: 'chain',
        });
      } else if (localFaction === 'rustborn') {
        out.push({
          label: t('uiHud.vault.activeChip.rustborn', undefined, 'APEX: +30% SALVAGE · +1.2 SPLASH'),
          icon: 'yield',
        });
      } else {
        out.push({
          label: t('uiHud.vault.activeChip.ironbloom', undefined, 'APEX: +20% ARMOR · DROP-BUNKER'),
          icon: 'drop',
        });
      }
    }
    if (effectiveOwned >= 3 || bonuses?.singularitySupercharge) {
      out.push({
        label: t('uiHud.vault.activeChip.supercharge', undefined, '+25% DEF · -40% CATALYST'),
        icon: 'aura',
      });
    }
    if (out.length === 0 && Array.isArray(bonuses?.activeEffects) && bonuses.activeEffects.length > 0) {
      return (bonuses.activeEffects as string[]).map((label) => ({ label, icon: 'aura' as BonusIconKind }));
    }
    return out;
  }

  _resolveVaultActiveEffects(
    bonuses: AnyRecord | null | undefined,
    localFaction: string,
    effectiveOwned: number
  ): string[] {
    return this._resolveVaultActiveEffectItems(bonuses, localFaction, effectiveOwned).map((e) => e.label);
  }

  _renderVaultPopover(data: VaultPopoverData): void {
    if (!this.vaultPopoverEl || !data) return;
    const socketLines =
      data.socketedEntries.length > 0 ? data.socketedEntries.map((s) => `${s.name}:${s.count}`).join(',') : 'none';
    const key = [
      data.effectiveOwned,
      data.totalCores,
      data.localFaction,
      data.tiers.map((tier) => `${tier.tier}:${tier.active ? 1 : 0}:${tier.summary}`).join('|'),
      socketLines,
      data.ascLine,
    ].join('#');
    if (this._domCache.vaultPopoverKey === key) return;
    this._domCache.vaultPopoverKey = key;

    this.vaultPopoverEl.replaceChildren();

    const head = document.createElement('div');
    head.className = 'rv-pop-head';
    const title = document.createElement('span');
    title.className = 'rv-pop-title';
    title.textContent = t('uiHud.vault.popoverTitle', undefined, 'SINGULARITY CORE VAULT');
    const count = document.createElement('span');
    count.className = 'rv-pop-count';
    count.textContent = t(
      'uiHud.vault.socketedCount',
      { owned: data.effectiveOwned, total: Math.max(data.totalCores, 0) },
      `${data.effectiveOwned}/${Math.max(data.totalCores, 0)} SOCKETED`
    );
    head.append(title, count);

    const tiersWrap = document.createElement('div');
    tiersWrap.className = 'rv-pop-tiers';
    for (const tierSpec of data.tiers) {
      const row = document.createElement('div');
      row.className = `rv-pop-tier-row tier-${tierSpec.tier}${tierSpec.active ? ' is-active' : ' is-locked'}`;
      const top = document.createElement('div');
      top.className = 'rv-pop-tier-top';
      const name = document.createElement('span');
      name.className = 'rv-pop-tier-name';
      const coreReq = `${tierSpec.tier}${tierSpec.tier >= 3 ? '+' : ''}`;
      name.textContent =
        tierSpec.tier === 1
          ? t(
              'uiHud.vault.tierRowOne',
              { tier: tierSpec.tier, name: tierSpec.name, req: coreReq },
              `T${tierSpec.tier} · ${tierSpec.name} (${coreReq} Core)`
            )
          : t(
              'uiHud.vault.tierRowOther',
              { tier: tierSpec.tier, name: tierSpec.name, req: coreReq },
              `T${tierSpec.tier} · ${tierSpec.name} (${coreReq} Cores)`
            );
      const badge = document.createElement('span');
      badge.className = `rv-pop-state ${tierSpec.active ? 'is-active' : 'is-locked'}`;
      badge.textContent = tierSpec.active
        ? t('uiHud.vault.stateActive', undefined, 'ACTIVE')
        : t('uiHud.vault.stateLocked', undefined, 'LOCKED');
      top.append(name, badge);

      const desc = document.createElement('div');
      desc.className = 'rv-pop-tier-desc';
      desc.textContent = tierSpec.summary;
      row.append(top, desc);
      tiersWrap.appendChild(row);
    }

    const socketsWrap = document.createElement('div');
    socketsWrap.className = 'rv-pop-section';
    const socketsHdr = document.createElement('div');
    socketsHdr.className = 'rv-pop-sec-label';
    socketsHdr.textContent = t('uiHud.vault.socketedStructures', undefined, 'SOCKETED STRUCTURES');
    socketsWrap.appendChild(socketsHdr);
    if (data.socketedEntries.length > 0) {
      for (const entry of data.socketedEntries) {
        const item = document.createElement('div');
        item.className = 'rv-pop-socket-item';
        item.textContent =
          entry.count === 1
            ? t(
                'uiHud.vault.socketItemOne',
                { name: entry.name, count: entry.count },
                `◆ ${entry.name} · ${entry.count} Core`
              )
            : t(
                'uiHud.vault.socketItemOther',
                { name: entry.name, count: entry.count },
                `◆ ${entry.name} · ${entry.count} Cores`
              );
        socketsWrap.appendChild(item);
      }
    } else {
      const empty = document.createElement('div');
      empty.className = 'rv-pop-socket-empty';
      const yardName = getDefName(BUILDINGS.yard, data.localFaction || 'ironbloom');
      const techName = getDefName(BUILDINGS.tech, data.localFaction || 'ironbloom');
      empty.textContent = t(
        'uiHud.vault.deliverCores',
        { yard: yardName, tech: techName },
        `Deliver Singularity Cores to ${yardName} or ${techName}`
      );
      socketsWrap.appendChild(empty);
    }

    const ascWrap = document.createElement('div');
    ascWrap.className = 'rv-pop-asc';
    ascWrap.textContent = data.ascLine;

    this.vaultPopoverEl.append(head, tiersWrap, socketsWrap, ascWrap);
  }

  _ensureCataclysmBanner(host: HTMLElement | null): void {
    if (!this.cataclysmEl) {
      const existing = document.getElementById('cataclysm-banner');
      if (existing) {
        this.cataclysmEl = existing;
      } else {
        const el = document.createElement('section');
        el.id = 'cataclysm-banner';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.hidden = true;
        el.innerHTML = `
          <div class="cataclysm-row">
            <div class="cataclysm-left">
              <span class="cataclysm-dot" aria-hidden="true"></span>
              <div>
                <div id="cataclysm-title" class="cataclysm-title">${t('uiHud.cataclysm.defaultTitle', undefined, 'ORBITAL RE-ENTRY')}</div>
                <div id="cataclysm-sub" class="cataclysm-sub">${t('uiHud.cataclysm.defaultSub', undefined, 'TRAJECTORY LOCKED')}</div>
              </div>
            </div>
            <div class="cataclysm-right">
              <span id="cataclysm-timer" class="cataclysm-timer">T-12.0s</span>
              <button type="button" id="cataclysm-jump-btn" class="comic-btn cataclysm-jump-btn" hidden>${t('uiHud.cataclysm.locate', undefined, 'LOCATE')}</button>
            </div>
          </div>
          <div class="cataclysm-bar-track">
            <div id="cataclysm-bar-fill" class="cataclysm-bar-fill"></div>
          </div>
        `;
        this.cataclysmEl = el;
      }

      this.cataclysmTitleEl = this.cataclysmEl.querySelector('#cataclysm-title');
      this.cataclysmSubEl = this.cataclysmEl.querySelector('#cataclysm-sub');
      this.cataclysmTimerEl = this.cataclysmEl.querySelector('#cataclysm-timer');
      this.cataclysmJumpBtn = this.cataclysmEl.querySelector('#cataclysm-jump-btn');
      this.cataclysmBarFill = this.cataclysmEl.querySelector('#cataclysm-bar-fill');

      if (this.cataclysmJumpBtn && firstBinding(this, this.cataclysmJumpBtn, 'bound')) {
        this.cataclysmJumpBtn.addEventListener(
          'click',
          () => {
            this.cb.onUiClick?.();
            if (this._lastCataclysmTarget) {
              this.cb.onJumpToTarget?.(this._lastCataclysmTarget);
            }
          },
          listenerOptions(this)
        );
      }
    }

    if (host && this.cataclysmEl.parentElement !== host) {
      host.appendChild(this.cataclysmEl);
    }
  }

  _ensureAscendanceBanner(host: HTMLElement | null): void {
    if (!this.ascendanceEl) {
      const existing = document.getElementById('ascendance-banner');
      if (existing) {
        this.ascendanceEl = existing;
      } else {
        const el = document.createElement('section');
        el.id = 'ascendance-banner';
        el.setAttribute('role', 'region');
        el.setAttribute('aria-label', t('uiHud.ascendance.ariaRegion', undefined, 'Strategic Victory Countdowns'));
        el.hidden = true;
        const specs = [
          {
            key: 'relic',
            title: t('uiHud.ascendance.relicTitle', undefined, '◆ SINGULARITY ASCENDANCE'),
            holder: 'P1 · ALLY',
            clock: '05:00',
          },
          {
            key: 'sacred',
            title: t('uiHud.ascendance.sacredTitle', undefined, '◈ SACRED RESONATORS'),
            holder: '3/3 · ALLY',
            clock: '06:00',
          },
          {
            key: 'wonder',
            title: t('uiHud.ascendance.wonderTitle', undefined, '★ WONDER ASCENDANCE'),
            holder: 'P1 · ALLY',
            clock: '04:00',
          },
        ] as const;
        for (const spec of specs) {
          const row = document.createElement('div');
          row.id = `ascendance-${spec.key}-row`;
          row.className = `ascendance-row kind-${spec.key}`;
          row.hidden = true;

          const top = document.createElement('div');
          top.className = 'ascendance-head';

          const meta = document.createElement('div');
          meta.className = 'ascendance-meta';

          const kickerRow = document.createElement('div');
          kickerRow.className = 'ascendance-kicker-row';
          const beacon = document.createElement('span');
          beacon.className = 'ascendance-beacon';
          beacon.setAttribute('aria-hidden', 'true');
          const kicker = document.createElement('span');
          kicker.id = `ascendance-${spec.key}-kicker`;
          kicker.className = 'ascendance-kicker';
          kicker.textContent = t('uiHud.ascendance.kicker.victory', undefined, 'VICTORY COUNTDOWN');
          kickerRow.append(beacon, kicker);

          const titleEl = document.createElement('span');
          titleEl.id = `ascendance-${spec.key}-title`;
          titleEl.className = 'ascendance-title';
          titleEl.textContent = spec.title;

          const holderEl = document.createElement('span');
          holderEl.id = `ascendance-${spec.key}-holder`;
          holderEl.className = 'ascendance-holder';
          holderEl.textContent = spec.holder;

          meta.append(kickerRow, titleEl, holderEl);

          const clockBox = document.createElement('div');
          clockBox.className = 'ascendance-clock-box';
          const clockEl = document.createElement('span');
          clockEl.id = `ascendance-${spec.key}-clock`;
          clockEl.className = 'ascendance-clock';
          clockEl.textContent = spec.clock;
          clockBox.appendChild(clockEl);

          top.append(meta, clockBox);

          const track = document.createElement('div');
          track.className = 'ascendance-track';
          const fill = document.createElement('div');
          fill.id = `ascendance-${spec.key}-fill`;
          fill.className = 'ascendance-fill';
          track.appendChild(fill);

          row.append(top, track);
          el.appendChild(row);
        }
        this.ascendanceEl = el;
        // Other alerts stack below the visible clocks. Measure only when
        // rows appear, wrap, or gain a Core action, never in the frame loop.
        if (typeof ResizeObserver !== 'undefined') {
          ownObserver(
            this,
            new ResizeObserver(([entry]) => {
              const height = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect.height;
              if (!el.hidden && height !== undefined)
                el.parentElement?.style.setProperty('--ascendance-height', `${height}px`);
            })
          ).observe(el);
        }
      }

      this.relicAscRow = this.ascendanceEl.querySelector('#ascendance-relic-row');
      this.relicAscKicker = this.ascendanceEl.querySelector('#ascendance-relic-kicker');
      this.relicAscHolder = this.ascendanceEl.querySelector('#ascendance-relic-holder');
      this.relicAscClock = this.ascendanceEl.querySelector('#ascendance-relic-clock');
      this.relicAscFill = this.ascendanceEl.querySelector('#ascendance-relic-fill');

      this.sacredAscRow = this.ascendanceEl.querySelector('#ascendance-sacred-row');
      this.sacredAscKicker = this.ascendanceEl.querySelector('#ascendance-sacred-kicker');
      this.sacredAscHolder = this.ascendanceEl.querySelector('#ascendance-sacred-holder');
      this.sacredAscClock = this.ascendanceEl.querySelector('#ascendance-sacred-clock');
      this.sacredAscFill = this.ascendanceEl.querySelector('#ascendance-sacred-fill');

      this.wonderAscRow = this.ascendanceEl.querySelector('#ascendance-wonder-row');
      this.wonderAscKicker = this.ascendanceEl.querySelector('#ascendance-wonder-kicker');
      this.wonderAscHolder = this.ascendanceEl.querySelector('#ascendance-wonder-holder');
      this.wonderAscClock = this.ascendanceEl.querySelector('#ascendance-wonder-clock');
      this.wonderAscFill = this.ascendanceEl.querySelector('#ascendance-wonder-fill');
      this.coreDelays.mount('sacred', this.sacredAscRow);
      this.coreDelays.mount('wonder', this.wonderAscRow);
      this.coreDelays.mount('siege_clock', document.getElementById('monolith-siege-pill'));
    }

    if (host && this.ascendanceEl.parentElement !== host) {
      host.appendChild(this.ascendanceEl);
    }
  }

  _ensureOwnedAnchorsStrip(host: HTMLElement | null): void {
    if (!this.anchorsEl) {
      const existing = document.getElementById('owned-anchors-strip');
      if (existing) {
        this.anchorsEl = existing;
      } else {
        const el = document.createElement('div');
        el.id = 'owned-anchors-strip';
        el.className = 'pl owned-anchors-strip';
        el.hidden = true;
        el.innerHTML = `
          <div class="owned-anchors-head">
            <span class="owned-anchors-title">${t('uiHud.anchors.stripTitle', undefined, '◈ ANCHORS')}</span>
            <span id="owned-anchors-count" class="owned-anchors-count">0</span>
          </div>
          <div id="owned-anchors-list" class="owned-anchors-list"></div>
        `;
        this.anchorsEl = el;
      }
      this.anchorsCountEl = this.anchorsEl.querySelector('#owned-anchors-count');
      this.anchorsListEl = this.anchorsEl.querySelector('#owned-anchors-list');
      if (this.anchorsListEl && firstBinding(this, this.anchorsListEl, 'boundAnchorClick')) {
        this.anchorsListEl.addEventListener(
          'click',
          (e: MouseEvent) => {
            const btn = (e.target as Element | null)?.closest?.('.owned-anchor-chip') as HTMLButtonElement | null;
            if (!btn) return;
            const x = Number(btn.dataset.x);
            const z = Number(btn.dataset.z);
            if (Number.isFinite(x) && Number.isFinite(z)) {
              this.cb.onUiClick?.();
              this.cb.onJumpToTarget?.({ x, z });
            }
          },
          listenerOptions(this)
        );
      }
    }

    if (host && this.anchorsEl.parentElement !== host) {
      host.appendChild(this.anchorsEl);
    }
  }

  /**
   * Generates compact HTML markup for the lobby mutator toggle grid.
   */
  buildMutatorsMarkup(
    mutators: Partial<ExpansionMutators> | Record<string, unknown> = EXPANSION_MUTATOR_DEFAULTS
  ): string {
    const m = normalizeMutators(mutators);

    const renderSeg = (
      key: string,
      options: ReadonlyArray<{ value: string; labelKey: string; label: string }>,
      current: string
    ): string =>
      options
        .map((opt) => {
          const active = opt.value === current;
          const lbl = t(opt.labelKey, undefined, opt.label);
          return `<button type="button" class="mutator-seg-btn${active ? ' active' : ''}" data-mutator="${key}" data-value="${opt.value}" aria-pressed="${active}" tabindex="${active ? 0 : -1}">${lbl}</button>`;
        })
        .join('');

    return `
      <div class="mutator-panel" data-mutator-panel>
        <div class="mutator-head">
          <span class="mutator-title">${t('uiHud.mutators.title', undefined, 'Tactical Mutators')}</span>
          <div class="mutator-head-right">
            <span class="mutator-meta">${t('uiHud.mutators.matchRules', undefined, 'Match Rules')}</span>
            <button type="button" class="comic-btn mutator-reset-btn" data-mutator-reset title="${t('uiHud.mutators.resetTip', undefined, 'Reset mutators to standard defaults')}">${t('uiHud.mutators.reset', undefined, 'Reset Defaults')}</button>
          </div>
        </div>
        <div class="mutator-grid">
          <div class="mutator-item" data-mutator-item="legends">
           <div class="mutator-toggle-row">
            <div class="mutator-label-wrap"><label class="mutator-label" for="mut-legends">Campaign Legends</label>
            <span class="mutator-sub">Commanders who finished their faction’s story start with its Legend.</span></div>
            <input type="checkbox" id="mut-legends" class="mutator-switch" data-mutator="legends"${m.legends ? ' checked' : ''}>
           </div>
          </div>
          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-relics">${t('modes.mutator.relics.label', undefined, 'Singularity Relics')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.relicsSub', undefined, 'Ancient orbital cores & vault tiers')}</span>
              </div>
              <input type="checkbox" id="mut-relics" class="mutator-switch" data-mutator="relics"${m.relics ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item${m.relics ? '' : ' is-disabled'}" data-mutator-item="relicVictory">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-relic-victory">${t('uiHud.mutators.relicVictoryLabel', undefined, 'Relic Victory')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.relicVictorySub', undefined, '300s ascendance countdown win condition')}</span>
              </div>
              <input type="checkbox" id="mut-relic-victory" class="mutator-switch" data-mutator="relicVictory"${m.relicVictory ? ' checked' : ''}${m.relics ? '' : ' disabled'}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-bridges">${t('modes.mutator.bridges.label', undefined, 'Destructible Bridges')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.bridgesSub', undefined, 'Bridge collapse & Sapper holo-repairs')}</span>
              </div>
              <input type="checkbox" id="mut-bridges" class="mutator-switch" data-mutator="bridges"${m.bridges ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-sacred">${t('uiHud.mutators.sacredLabel', undefined, 'Sacred Resonators')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.sacredSub', undefined, '3-spire King-of-the-Hill control victory')}</span>
              </div>
              <input type="checkbox" id="mut-sacred" class="mutator-switch" data-mutator="sacredVictory"${m.sacredVictory ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-wonders">${t('modes.mutator.wonders.label', undefined, 'Wonders')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.wondersSub', undefined, '3-stage Wonders & 240s Ascendance victory')}</span>
              </div>
              <input type="checkbox" id="mut-wonders" class="mutator-switch" data-mutator="wonders"${m.wonders ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-scene-rules">${t('modes.mutator.sceneRules.label', undefined, 'Scene Rules & Anchors')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.sceneRulesSub', undefined, 'Substations, watch posts, ruins & sealable leaks')}</span>
              </div>
              <input type="checkbox" id="mut-scene-rules" class="mutator-switch" data-mutator="sceneRules"${m.sceneRules ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-diplomacy">${t('modes.mutator.diplomacy.label', undefined, 'Diplomacy')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.diplomacySub', undefined, 'Stances & bounties between human players')}</span>
              </div>
              <input type="checkbox" id="mut-diplomacy" class="mutator-switch" data-mutator="diplomacy"${m.diplomacy ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-explored-map">${t('uiHud.mutators.exploredMapLabel', undefined, 'Explored Map')}</label>
                <span class="mutator-sub">${t('uiHud.mutators.exploredMapSub', undefined, 'Terrain & resources explored; enemies stay hidden')}</span>
              </div>
              <input type="checkbox" id="mut-explored-map" class="mutator-switch" data-mutator="exploredMap"${m.exploredMap ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-label-wrap">
              <span class="mutator-label">${t('modes.mutator.caches.label', undefined, 'Supply Caches')}</span>
              <span class="mutator-sub">${t('uiHud.mutators.cachesSub', undefined, 'Salvage drop frequency across sectors')}</span>
            </div>
            <div class="mutator-seg-group" role="group" aria-label="${t('modes.mutator.caches.label', undefined, 'Supply Caches')}">
              ${renderSeg('caches', CACHE_MODE_SPECS, m.caches)}
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-label-wrap">
              <span class="mutator-label">${t('modes.mutator.disasters.label', undefined, 'Cataclysm Disasters')}</span>
              <span class="mutator-sub">${t('uiHud.mutators.disastersSub', undefined, 'Orbital crashes & seismic events')}</span>
            </div>
            <div class="mutator-seg-group" role="group" aria-label="${t('modes.mutator.disasters.label', undefined, 'Cataclysm Disasters')}">
              ${renderSeg('disasters', DISASTER_MODE_SPECS, m.disasters)}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Reads the current mutators object from a rendered mutator container.
   */
  readMutators(container: HTMLElement | null): ExpansionMutators {
    if (!container) return { ...EXPANSION_MUTATOR_DEFAULTS };
    const out: Record<string, unknown> = { ...EXPANSION_MUTATOR_DEFAULTS };
    for (const chk of container.querySelectorAll<HTMLInputElement>('.mutator-switch[data-mutator]')) {
      if (chk.dataset.mutator) {
        out[chk.dataset.mutator] = Boolean(chk.checked);
      }
    }
    for (const btn of container.querySelectorAll<HTMLButtonElement>('.mutator-seg-btn.active[data-mutator]')) {
      if (btn.dataset.mutator) {
        out[btn.dataset.mutator] = btn.dataset.value;
      }
    }
    return normalizeMutators(out);
  }

  /**
   * Synchronizes a rendered mutator container's controls to match `mutators`.
   */
  syncMutators(
    container: HTMLElement | null,
    mutators: Partial<ExpansionMutators> | Record<string, unknown> = EXPANSION_MUTATOR_DEFAULTS
  ): void {
    if (!container) return;
    const m = normalizeMutators(mutators) as unknown as Record<string, boolean | string>;
    for (const chk of container.querySelectorAll<HTMLInputElement>('.mutator-switch[data-mutator]')) {
      const key = chk.dataset.mutator || '';
      if (key in m) {
        chk.checked = Boolean(m[key]);
      }
      if (key === 'relicVictory') {
        chk.disabled = !m.relics;
        const item = chk.closest('[data-mutator-item="relicVictory"]');
        item?.classList.toggle('is-disabled', !m.relics);
      }
    }
    for (const btn of container.querySelectorAll<HTMLButtonElement>('.mutator-seg-btn[data-mutator]')) {
      const key = btn.dataset.mutator || '';
      const active = btn.dataset.value === m[key];
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.tabIndex = active ? 0 : -1;
    }
    for (const grp of container.querySelectorAll<HTMLElement>('.mutator-seg-group')) {
      syncRovingTabindex(grp, '.mutator-seg-btn');
    }
  }

  /**
   * Binds interactive listeners on a mutator panel container and fires `onChange(nextMutators, key, value)`.
   */
  bindMutators(
    container: HTMLElement | null,
    onChange?: (next: ExpansionMutators, key: string, value: unknown) => void
  ): void {
    if (!container) return;
    const prev = this._boundMutatorHandlers.get(container);
    if (prev) {
      container.removeEventListener('change', prev.onChangeEvt);
      container.removeEventListener('click', prev.onClickEvt);
    }

    const emit = (key: string, value: unknown) => {
      const next = this.readMutators(container);
      this.syncMutators(container, next);
      onChange?.(next, key, value);
    };

    const onChangeEvt = (e: Event) => {
      const target = e.target as Element | null;
      const chk = target?.closest?.('.mutator-switch[data-mutator]') as HTMLInputElement | null;
      if (!chk) return;
      this.cb.onUiClick?.();
      emit(chk.dataset.mutator || '', Boolean(chk.checked));
    };

    const onClickEvt = (e: MouseEvent) => {
      const target = e.target as Element | null;
      const segBtn = target?.closest?.('.mutator-seg-btn[data-mutator]') as HTMLButtonElement | null;
      if (segBtn) {
        const key = segBtn.dataset.mutator || '';
        const val = segBtn.dataset.value;
        for (const peer of container.querySelectorAll(`.mutator-seg-btn[data-mutator="${key}"]`)) {
          const active = peer === segBtn;
          peer.classList.toggle('active', active);
          peer.setAttribute('aria-pressed', String(active));
        }
        this.cb.onUiClick?.();
        emit(key, val);
        return;
      }

      const resetBtn = target?.closest?.('[data-mutator-reset]');
      if (resetBtn) {
        this.cb.onUiClick?.();
        this.syncMutators(container, EXPANSION_MUTATOR_DEFAULTS);
        onChange?.({ ...EXPANSION_MUTATOR_DEFAULTS }, 'reset', true);
      }
    };

    container.addEventListener('change', onChangeEvt, listenerOptions(this));
    container.addEventListener('click', onClickEvt, listenerOptions(this));
    for (const grp of container.querySelectorAll<HTMLElement>('.mutator-seg-group')) {
      bindRovingGroup(grp, { itemSelector: '.mutator-seg-btn' }, listenerOptions(this));
    }
    this._boundMutatorHandlers.set(container, { onChangeEvt, onClickEvt });
  }

  /**
   * Updates all floating expansion HUD panels from simulation & UI state at 60 FPS with minimal DOM churn.
   */
  update(sim: (SimulationLike & AnyRecord) | null | undefined, uiState: AnyRecord = {}): void {
    if (!sim) return;
    if (!this.vaultEl && typeof document !== 'undefined') {
      this.mount();
    }

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const isObserver =
      playerTeam < 0 || Boolean(uiState.isObserver || uiState.readOnly || uiState.observerPovTeam != null);
    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};

    this._updateVaultStrip(sim, playerTeam, team, uiState, isObserver);
    this._updateCataclysmBanner(sim);
    this._updateAscendanceBanner(sim, playerTeam, isObserver);
    this._updateOwnedAnchorsStrip(sim, resolveAnchorsTeam(sim, uiState));
  }

  _updateVaultStrip(sim: AnyRecord, playerTeam: number, team: AnyRecord, uiState: AnyRecord, isObserver = false): void {
    if (!this.vaultEl) return;

    const relicSys = sim.relics || sim.relicSystem || null;
    const worldSys = sim.world || sim.worldMechanics || null;
    const summary = typeof relicSys?.getHudSummary === 'function' ? relicSys.getHudSummary(playerTeam) : null;
    const relicsList = relicSys?.relics || relicSys?.cores || summary?.relics || [];

    const bonuses =
      typeof relicSys?.getTeamBonuses === 'function' ? relicSys.getTeamBonuses(playerTeam) : summary?.bonuses || null;

    const rawTotal =
      Array.isArray(relicsList) && relicsList.length > 0
        ? relicsList.length
        : Number(summary?.totalCores ?? summary?.total ?? 0);
    const slotCount = Math.max(5, rawTotal);

    let friendlySocketed = 0;
    let friendlyCarried = 0;
    const inactiveSlotTip = t('uiHud.vault.inactiveSlot', undefined, 'Inactive Slot');
    const slotClasses: string[] = Array.from({ length: slotCount }, () => 'is-inactive');
    const slotTitles: string[] = Array.from({ length: slotCount }, () => inactiveSlotTip);

    if (Array.isArray(relicsList) && relicsList.length > 0) {
      for (let i = 0; i < relicsList.length; i++) {
        const r = relicsList[i];
        if (!r) continue;
        if (r.socketTeam != null && r.socketTeam >= 0) {
          if (isObserver) {
            const holderName = String(sim.teams?.[r.socketTeam]?.name || `P${r.socketTeam + 1}`).trim();
            slotClasses[i] = 'is-friendly-socket';
            slotTitles[i] = t('uiHud.vault.slotSocketedBy', { name: holderName }, `Core: Socketed by ${holderName}`);
          } else if (isFriendlyTeam(sim, playerTeam, r.socketTeam)) {
            friendlySocketed++;
            slotClasses[i] = 'is-friendly-socket';
            slotTitles[i] = t('uiHud.vault.slotFriendlySocket', undefined, 'Core: Socketed in Friendly Vault');
          } else {
            slotClasses[i] = 'is-enemy';
            slotTitles[i] = t('uiHud.vault.slotHostileSocket', undefined, 'Core: Socketed by Hostile Force');
          }
        } else if (r.carrierTeam != null && r.carrierTeam >= 0) {
          if (isObserver) {
            const holderName = String(sim.teams?.[r.carrierTeam]?.name || `P${r.carrierTeam + 1}`).trim();
            slotClasses[i] = 'is-friendly-carrier';
            slotTitles[i] = t('uiHud.vault.slotCarriedBy', { name: holderName }, `Core: Carried by ${holderName}`);
          } else if (isFriendlyTeam(sim, playerTeam, r.carrierTeam)) {
            friendlyCarried++;
            slotClasses[i] = 'is-friendly-carrier';
            slotTitles[i] = t('uiHud.vault.slotFriendlyCarrier', undefined, 'Core: Carried by Friendly Unit');
          } else {
            slotClasses[i] = 'is-enemy';
            slotTitles[i] = t('uiHud.vault.slotHostileCarrier', undefined, 'Core: Carried by Hostile Unit');
          }
        } else {
          slotClasses[i] = 'is-ground';
          slotTitles[i] = r.exposed
            ? t('uiHud.vault.slotExposed', undefined, 'Core: Unclaimed (Beacon Exposed)')
            : t('uiHud.vault.slotUnclaimed', undefined, 'Core: Unclaimed in Sector');
        }
      }
    } else if (summary) {
      const total = Math.max(0, Number(summary.totalCores ?? summary.total ?? 0));
      friendlySocketed = clamp(
        Number(summary.socketed ?? summary.teamSocketed ?? summary.teamCoreCount ?? 0),
        0,
        total
      );
      friendlyCarried = clamp(
        Number(summary.carried ?? summary.teamCarried ?? 0),
        0,
        Math.max(0, total - friendlySocketed)
      );
      for (let i = 0; i < total; i++) {
        if (i < friendlySocketed) {
          slotClasses[i] = 'is-friendly-socket';
          slotTitles[i] = t('uiHud.vault.slotSummarySocketed', undefined, 'Socketed Core');
        } else if (i < friendlySocketed + friendlyCarried) {
          slotClasses[i] = 'is-friendly-carrier';
          slotTitles[i] = t('uiHud.vault.slotSummaryCarried', undefined, 'Carried Core');
        } else {
          slotClasses[i] = 'is-ground';
          slotTitles[i] = t('uiHud.vault.slotSummaryOther', undefined, 'Unclaimed / Enemy Core');
        }
      }
    }

    const totalCores = Math.max(0, rawTotal);
    const effectiveOwned =
      Array.isArray(relicsList) && relicsList.length > 0
        ? friendlySocketed
        : (summary?.teamSocketed ?? summary?.teamCoreCount ?? friendlySocketed);

    // Faction Calldowns: Ironbloom Drop-Bunker (Core-2 or Doctrine A Bastion Foundry) & Neutral Tech Sky-Drop Pad
    const localFaction = team.faction || team.factionId || 'ironbloom';
    const bunkerUnlocked = Boolean(
      localFaction === 'ironbloom' &&
      (bonuses?.dropBunkerUnlocked ||
        bonuses?.dropBunkerReady ||
        (bonuses?.dropBunkerCooldown ?? 0) > 0 ||
        bonuses?.apex ||
        effectiveOwned >= 2 ||
        relicSys?.canUseDropBunker?.(playerTeam))
    );
    const bunkerCd = Math.max(
      0,
      Number(
        bonuses?.dropBunkerCooldown ?? relicSys?.getDropBunkerCooldown?.(playerTeam) ?? team.dropBunkerCooldown ?? 0
      )
    );

    const skyDropLandmark = (worldSys?.techLandmarks || []).find(
      (l: AnyRecord) => l && (l.type === 'skydrop_pad' || l.kind === 'skydrop_pad') && l.owner === playerTeam
    );
    const skyDropUnlocked = Boolean(
      skyDropLandmark || worldSys?.hasTechLandmark?.(playerTeam, 'skydrop_pad') || team.hasSkyDropPad
    );
    const skyDropCd = Math.max(
      0,
      Number(
        worldSys?.getSkyDropCooldown?.(playerTeam) ??
          worldSys?.skyDropCooldowns?.[playerTeam] ??
          team.skyDropCooldown ??
          0
      )
    );

    const isCampaignMap = Boolean((sim.map as { isCampaignMap?: boolean } | null)?.isCampaignMap);
    const relicsDisabled = (sim.mutators?.relics === false || isCampaignMap) && totalCores === 0;
    const hideVault = relicsDisabled && !bunkerUnlocked && !skyDropUnlocked;
    this._setHidden('vaultHidden', this.vaultEl, hideVault);
    if (hideVault) {
      if (this.vaultPopoverEl) closePopover(this.vaultPopoverEl);
      return;
    }

    this._setText('vaultCount', this.vaultCountEl, `${effectiveOwned}/${Math.max(totalCores, 0)}`);

    if (this.vaultSlotsContainer && this.vaultSlots.length !== slotCount) {
      while (this.vaultSlots.length < slotCount) {
        const idx = this.vaultSlots.length;
        const el = document.createElement('span');
        el.className = 'relic-slot';
        el.dataset.slot = String(idx);
        el.title = t('uiHud.vault.emptySlot', undefined, 'Empty Core Slot');
        this.vaultSlotsContainer.appendChild(el);
        this.vaultSlots.push(el);
      }
      while (this.vaultSlots.length > slotCount) {
        const removed = this.vaultSlots.pop();
        removed?.remove();
      }
    }

    for (let i = 0; i < this.vaultSlots.length; i++) {
      const slotEl = this.vaultSlots[i];
      this._setClass(`vSlotCls_${i}`, slotEl, `relic-slot ${slotClasses[i] || 'is-inactive'}`);
      const tip = slotTitles[i] || inactiveSlotTip;
      if (this._domCache[`vSlotTip_${i}`] !== tip) {
        this._domCache[`vSlotTip_${i}`] = tip;
        slotEl.title = tip;
      }
    }

    const tierSpecs = this._resolveVaultTierSpecs(bonuses, localFaction, effectiveOwned);
    const tier2Spec = tierSpecs.find((ts) => ts.tier === 2);
    const apexName = tier2Spec?.name || t('uiHud.vault.tier2Name', undefined, 'Apex Protocol');
    const apexSummaryText =
      tier2Spec?.summary ||
      t('uiHud.vault.apexSummary.ironbloom', undefined, '+20% Armor, +1.5 Siege Splash & 45s Drop-Bunker');
    const apexTooltip = t(
      'uiHud.vault.tierBadgeTip',
      { tier: 2, name: apexName, summary: apexSummaryText },
      `Core 2 — ${apexName}: ${apexSummaryText}`
    );

    for (const badge of this.tierBadges) {
      const tier = Number(badge.dataset.tier || 1);
      const spec = tierSpecs.find((ts) => ts.tier === tier);
      const active = spec ? Boolean(spec.active) : effectiveOwned >= tier;
      this._setClass(`tierCls_${tier}`, badge, `relic-tier-badge tier-${tier}${active ? ' is-active' : ''}`);
      if (tier === 2 && this._domCache.apexTip !== apexTooltip) {
        this._domCache.apexTip = apexTooltip;
        badge.title = apexTooltip;
      } else if (spec?.summary && this._domCache[`tierTip_${tier}`] !== spec.summary) {
        this._domCache[`tierTip_${tier}`] = spec.summary;
        badge.title = t(
          'uiHud.vault.tierBadgeTip',
          { tier, name: spec.name, summary: spec.summary },
          `Core ${tier} — ${spec.name}: ${spec.summary}`
        );
      }
    }
    this._renderVaultSummary(bonuses, localFaction, effectiveOwned);

    // Prepare Core Vault Breakdown Popover data
    const bldgCounts = new Map();
    const bldgById = new Map();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0) bldgById.set(b.id, b);
    }
    for (let i = 0; i < relicsList.length; i++) {
      const r = relicsList[i];
      if (!r || r.socketBuildingId == null) continue;
      if (r.socketTeam != null && r.socketTeam >= 0 && !isFriendlyTeam(sim, playerTeam, r.socketTeam)) continue;
      const b = bldgById.get(r.socketBuildingId);
      const bName = b
        ? getDefName(BUILDINGS[b.type], localFaction) || b.type
        : t('uiHud.vault.defaultStructure', undefined, 'Core Vault Structure');
      const entry = bldgCounts.get(r.socketBuildingId) || { name: bName, count: 0 };
      entry.count += 1;
      bldgCounts.set(r.socketBuildingId, entry);
    }
    const socketedEntries = Array.from(bldgCounts.values());
    const asc = summary?.ascendance || relicSys?.ascendance || null;
    const ascLine =
      asc?.active && (asc.timeLeft ?? 0) > 0
        ? t(
            'uiHud.vault.ascActive',
            {
              holder: formatHolderLabel(
                sim,
                playerTeam,
                asc.team ?? -1,
                asc.allianceTeam ?? asc.alliance ?? null,
                isObserver
              ),
              clock: formatTimerClock(asc.timeLeft),
            },
            `ASCENDANCE: ${formatHolderLabel(sim, playerTeam, asc.team ?? -1, asc.allianceTeam ?? asc.alliance ?? null, isObserver)} · ${formatTimerClock(asc.timeLeft)}`
          )
        : t(
            'uiHud.vault.ascGoal',
            { count: Math.max(totalCores, 1) },
            `ASCENDANCE VICTORY: Hold all ${Math.max(totalCores, 1)} cores for 5:00`
          );

    this._lastVaultPopoverData = {
      effectiveOwned,
      totalCores,
      localFaction,
      tiers: tierSpecs,
      socketedEntries,
      ascLine,
    };
    if (this.vaultPopoverEl && isPopoverOpen(this.vaultPopoverEl)) {
      this._renderVaultPopover(this._lastVaultPopoverData);
    }

    const showCalldowns = bunkerUnlocked || skyDropUnlocked;
    this._setHidden('calldownsHidden', this.calldownsEl, !showCalldowns);

    const targetLbl = t('uiHud.vault.target', undefined, 'TARGET');
    const readyLbl = t('uiHud.vault.ready', undefined, 'READY');
    if (this.btnDropBunker) {
      this._setHidden('bunkerHidden', this.btnDropBunker, !bunkerUnlocked);
      if (bunkerUnlocked) {
        const isTargetMode = uiState.mode === 'drop_bunker' || uiState.mode === 'dropBunker';
        const isReady = bunkerCd <= 0.05;
        this.btnDropBunker.disabled = !isReady;
        this._setClass(
          'bunkerCls',
          this.btnDropBunker,
          `comic-btn calldown-pill bunker ${isTargetMode ? 'active' : isReady ? 'ready' : 'cooldown'}`
        );
        this._setText(
          'bunkerTimer',
          this.bunkerTimerEl,
          isTargetMode ? targetLbl : isReady ? readyLbl : `${Math.ceil(bunkerCd)}s`
        );
      }
    }

    if (this.btnSkyDrop) {
      this._setHidden('skyDropHidden', this.btnSkyDrop, !skyDropUnlocked);
      if (skyDropUnlocked) {
        const isTargetMode = uiState.mode === 'sky_drop' || uiState.mode === 'skyDrop' || uiState.mode === 'skydrop';
        const isReady = skyDropCd <= 0.05;
        this.btnSkyDrop.disabled = !isReady;
        this._setClass(
          'skyDropCls',
          this.btnSkyDrop,
          `comic-btn calldown-pill skydrop ${isTargetMode ? 'active' : isReady ? 'ready' : 'cooldown'}`
        );
        this._setText(
          'skyDropTimer',
          this.skyDropTimerEl,
          isTargetMode ? targetLbl : isReady ? readyLbl : `${Math.ceil(skyDropCd)}s`
        );
      }
    }
  }

  private _renderVaultSummary(bonuses: any, localFaction: any, effectiveOwned: any): void {
    // Live active bonus icon chips inside #relic-vault-strip when coreCount >= 1 (full text on hover)
    const activeEffectItems = this._resolveVaultActiveEffectItems(bonuses, localFaction, effectiveOwned);
    if (this.vaultActiveSummaryEl) {
      const showSummary = effectiveOwned >= 1 && activeEffectItems.length > 0;
      this._setHidden('vaultSummaryHidden', this.vaultActiveSummaryEl, !showSummary);
      if (showSummary) {
        const effKey = activeEffectItems.map((e) => e.label).join('|');
        if (this._domCache.vaultSummaryKey !== effKey) {
          this._domCache.vaultSummaryKey = effKey;
          for (const cleanup of this._vaultSummaryTooltipCleanups) cleanup();
          this._vaultSummaryTooltipCleanups = [];
          this.vaultActiveSummaryEl.replaceChildren();
          const tooltipPopover = typeof document !== 'undefined' ? document.getElementById('build-info-card') : null;
          const activeBonusDesc = t('uiHud.vault.activeBonusTooltip', undefined, 'Core Vault active bonus');
          for (let i = 0; i < activeEffectItems.length; i++) {
            const { label, icon } = activeEffectItems[i];
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'relic-active-chip';
            chip.dataset.label = label;
            chip.dataset.tooltip = label;
            chip.setAttribute('aria-label', label);
            if (icon) {
              chip.innerHTML = getBonusIconSvg(label, undefined, 'buff', icon);
            } else {
              chip.innerHTML = getBonusIconSvg(label, undefined, 'buff');
            }
            if (tooltipPopover) {
              const cleanup = attachFallbackTooltip(
                chip,
                tooltipPopover,
                (_trigger, popover) => {
                  presentInfoCard(popover, 'simple');
                  popover.dataset.tone = 'warn';
                  popover.replaceChildren();
                  const hdr = document.createElement('div');
                  hdr.className = 'hud-tip-title';
                  hdr.textContent = label;
                  const body = document.createElement('div');
                  body.className = 'hud-tip-body';
                  body.textContent = activeBonusDesc;
                  popover.append(hdr, body);
                },
                { placement: 'top', gap: 8 }
              );
              this._vaultSummaryTooltipCleanups.push(cleanup);
            } else {
              chip.title = label;
            }
            this.vaultActiveSummaryEl.appendChild(chip);
          }
        }
      }
    }
  }

  _updateCataclysmBanner(sim: AnyRecord): void {
    if (!this.cataclysmEl) return;
    const disasters = sim.disasters || sim.disasterSystem || null;
    if (!disasters) {
      this._setHidden('catHidden', this.cataclysmEl, true);
      return;
    }

    const summary = typeof disasters.getHudState === 'function' ? disasters.getHudState() : disasters;
    const hud = summary.active ?? summary;
    const phase = hud.phase || disasters.phase || 'idle';
    const type = hud.activeType || hud.type || hud.kind || disasters.activeType || '';
    const ionActive = Boolean(hud.ionStormActive ?? disasters.ionStormActive);
    const acidActive = Boolean(hud.acidSurgeActive ?? disasters.acidSurgeActive);

    let mode = null;
    let title = '';
    let sub = '';
    let timerText = '';
    let pct = 100;
    let target = hud.impactTarget || disasters.impactTarget || null;

    if (type === 'meteor_shower' || type === 'gravity_vortex') {
      const rain = type === 'meteor_shower';
      mode = rain ? 'kind-reentry' : 'kind-ion';
      title = formatDisasterLabel(type);
      sub = formatDisasterSubtitle(type);
      timerText = Math.ceil(hud.timeLeft) + 's';
      pct = clamp((100 * hud.timeLeft) / Math.max(1, hud.duration), 0, 100);
      target = rain ? { x: hud.wx, z: hud.wz } : vortex(hud);
    } else if (
      phase === 'warning' ||
      ((type === 'orbital' || type === 'orbital_crash') && phase === 'impact') ||
      hud.reentryWarning
    ) {
      mode = 'kind-reentry';
      const rem = Math.max(0, Number(hud.timeLeft ?? hud.warningTimer ?? disasters.warningTimer ?? 0));
      const total = Math.max(1, Number(hud.duration ?? hud.warningDuration ?? 12));
      title =
        phase === 'impact'
          ? t('uiHud.cataclysm.orbitalImpactTitle', undefined, 'ORBITAL DREADNOUGHT IMPACT')
          : t('uiHud.cataclysm.orbitalWarningTitle', undefined, 'ORBITAL RE-ENTRY WARNING');
      sub =
        phase === 'impact'
          ? t('uiHud.cataclysm.orbitalImpactSub', undefined, 'SEISMIC SHOCKWAVE & STARFIRE BREACH')
          : t('uiHud.cataclysm.orbitalWarningSub', undefined, 'EVACUATE IMPACT CORRIDOR');
      timerText = phase === 'impact' ? t('uiHud.cataclysm.impact', undefined, 'IMPACT!') : `T-${rem.toFixed(1)}s`;
      pct = clamp((rem / total) * 100, 0, 100);
      if (!target && hud.wx != null && hud.wz != null) {
        target = { x: hud.wx, z: hud.wz };
      }
    } else if (ionActive || type === 'ion_storm' || type === 'ion') {
      mode = 'kind-ion';
      const rem = Math.max(0, Number(hud.ionStormTimer ?? hud.timeLeft ?? disasters.ionStormTimer ?? 0));
      const total = Math.max(1, Number(hud.duration ?? 45));
      title = formatDisasterLabel('ion_storm');
      sub = t('uiHud.cataclysm.ionSub', undefined, 'AIRCRAFT -45% · DRONE RANGE -35% · VOLTAIC 2×');
      timerText = `${Math.ceil(rem)}s`;
      pct = clamp((rem / total) * 100, 0, 100);
      target = null;
    } else if (acidActive || type === 'acid_surge' || type === 'acid') {
      mode = 'kind-acid';
      const rem = Math.max(0, Number(hud.acidSurgeTimer ?? hud.timeLeft ?? disasters.acidSurgeTimer ?? 0));
      const total = Math.max(1, Number(hud.duration ?? 60));
      title = formatDisasterLabel('acid_surge');
      sub = t('uiHud.cataclysm.acidSub', undefined, 'LOW GROUND CORROSION · CRYSTAL BLOOM 2×');
      timerText = `${Math.ceil(rem)}s`;
      pct = clamp((rem / total) * 100, 0, 100);
      target = null;
    }

    if (!mode) {
      this._setHidden('catHidden', this.cataclysmEl, true);
      this._lastCataclysmTarget = null;
      return;
    }

    this._lastCataclysmTarget =
      target && (target.wx != null || target.x != null) ? { x: target.wx ?? target.x, z: target.wz ?? target.z } : null;

    this._setHidden('catHidden', this.cataclysmEl, false);
    this._setClass('catCls', this.cataclysmEl, mode);
    this._setText('catTitle', this.cataclysmTitleEl, title);
    this._setText('catSub', this.cataclysmSubEl, sub);
    this._setText('catTimer', this.cataclysmTimerEl, timerText);
    this._setHidden('catJumpHidden', this.cataclysmJumpBtn, !this._lastCataclysmTarget);
    this._setWidth('catBarW', this.cataclysmBarFill, `${pct.toFixed(1)}%`);
  }

  _updateAscendanceBanner(sim: AnyRecord, playerTeam: number, isObserver = false): void {
    if (!this.ascendanceEl) return;

    const relicSys = sim.relics || sim.relicSystem || null;
    const worldSys = sim.world || sim.worldMechanics || null;

    // 1. Relic Ascendance Countdown (300s)
    const relicSummary = typeof relicSys?.getHudSummary === 'function' ? relicSys.getHudSummary(playerTeam) : null;
    const relicAsc = relicSummary?.ascendance || relicSys?.ascendance || null;
    const relicTimeLeft = relicAsc?.active
      ? Math.max(0, Number(relicAsc.timeLeft ?? 0))
      : Number(relicSys?.ascendanceTimer ?? 0) > 0 && relicSys?.ascendanceActive
        ? Number(relicSys.ascendanceTimer)
        : 0;
    const showRelicAsc = Boolean((relicAsc?.active || relicSys?.ascendanceActive) && relicTimeLeft > 0);

    // 2. Sacred Resonator Hold Countdown (360s)
    const sacredHud = worldSys?.getSacredHudState?.() ?? worldSys?.sacredVictory ?? worldSys?.sacred ?? null;
    const sacredTimeLeft = sacredHud?.active
      ? Math.max(0, Number(sacredHud.timeLeft ?? 0))
      : Number(worldSys?.sacredVictoryTimer ?? 0) > 0 && worldSys?.sacredVictoryActive
        ? Number(worldSys.sacredVictoryTimer)
        : 0;
    const showSacredAsc = Boolean((sacredHud?.active || worldSys?.sacredVictoryActive) && sacredTimeLeft > 0);

    // 3. Wonder Ascendance Countdown (240s standard / 150s Doomsday)
    const wonderVictory = sim.strategy?.wonderVictory || null;
    const wonderTimeLeft = wonderVictory?.active ? Math.max(0, Number(wonderVictory.timeLeft ?? 0)) : 0;
    const showWonderAsc = Boolean(wonderVictory?.active && wonderTimeLeft > 0);

    const playable = !isObserver && playerTeam >= 0 && !sim.gameOver;
    this.coreDelays.sync('sacred', sim, playerTeam, playable && showSacredAsc);
    this.coreDelays.sync('wonder', sim, playerTeam, playable && showWonderAsc);
    this.coreDelays.sync('siege_clock', sim, playerTeam, playable && sim.gameMode === 'monolith_siege');
    const anyAsc = showRelicAsc || showSacredAsc || showWonderAsc;
    this._setHidden('ascHidden', this.ascendanceEl, !anyAsc);
    this.ascendanceEl?.parentElement?.classList?.toggle('ascendance-visible', anyAsc);
    if (!anyAsc) return;

    const toneFor = (holderTeam: number, holderAll: number | null): 'is-neutral' | 'is-friendly' | 'is-enemy' => {
      if (isObserver) return 'is-neutral';
      const friendly =
        holderTeam >= 0
          ? isFriendlyTeam(sim, playerTeam, holderTeam)
          : holderAll != null && sim.teams?.[playerTeam]?.allianceTeam === holderAll;
      return friendly ? 'is-friendly' : 'is-enemy';
    };
    const kickerFor = (tone: 'is-neutral' | 'is-friendly' | 'is-enemy', urgent: boolean): string => {
      if (tone === 'is-friendly') {
        return urgent
          ? t('uiHud.ascendance.kicker.imminentVictory', undefined, 'IMMINENT VICTORY')
          : t('uiHud.ascendance.kicker.alliedVictory', undefined, 'ALLIED VICTORY');
      }
      if (tone === 'is-enemy') {
        return urgent
          ? t('uiHud.ascendance.kicker.imminentDefeat', undefined, 'IMMINENT DEFEAT')
          : t('uiHud.ascendance.kicker.hostileVictory', undefined, 'HOSTILE VICTORY');
      }
      return urgent
        ? t('uiHud.ascendance.kicker.final', undefined, 'FINAL COUNTDOWN')
        : t('uiHud.ascendance.kicker.victory', undefined, 'VICTORY COUNTDOWN');
    };
    const urgencyRank: Record<AscendanceUrgency, number> = { steady: 0, elevated: 1, urgent: 2, critical: 3 };
    let maxUrgency: AscendanceUrgency = 'steady';
    let anyEnemyThreat = false;
    let anyFinalTen = false;
    const syncRow = (
      prefix: string,
      kind: 'relic' | 'sacred' | 'wonder',
      show: boolean,
      rowEl: HTMLElement | null,
      kickerEl: HTMLElement | null,
      holderEl: HTMLElement | null,
      clockEl: HTMLElement | null,
      fillEl: HTMLElement | null,
      timeLeft: number,
      duration: number,
      holderTeam: number,
      holderAll: number | null,
      holderPrefix = ''
    ): void => {
      this._setHidden(`${prefix}Hidden`, rowEl, !show);
      if (!show) return;
      const tone = toneFor(holderTeam, holderAll);
      const urgency = resolveAscendanceUrgency(timeLeft);
      const finalTen = timeLeft > 0 && timeLeft <= 10;
      if (urgencyRank[urgency] > urgencyRank[maxUrgency]) maxUrgency = urgency;
      if (tone === 'is-enemy') anyEnemyThreat = true;
      if (finalTen) anyFinalTen = true;
      const pct = clamp(((duration - timeLeft) / duration) * 100, 0, 100);
      this._setClass(
        `${prefix}Cls`,
        rowEl,
        `ascendance-row kind-${kind} ${tone} urgency-${urgency}${finalTen ? ' is-final-ten' : ''}`
      );
      if (rowEl?.dataset) {
        rowEl.dataset.urgency = urgency;
        rowEl.dataset.finalTen = finalTen ? 'true' : 'false';
      }
      this._setText(`${prefix}Kicker`, kickerEl, kickerFor(tone, urgency === 'critical' || urgency === 'urgent'));
      const holderBase = formatHolderLabel(sim, playerTeam, holderTeam, holderAll, isObserver);
      this._setText(`${prefix}Holder`, holderEl, holderPrefix ? `${holderPrefix}${holderBase}` : holderBase);
      this._setText(`${prefix}Clock`, clockEl, formatTimerClock(timeLeft));
      this._setWidth(`${prefix}Fill`, fillEl, `${pct.toFixed(1)}%`);
    };

    syncRow(
      'ascRelic',
      'relic',
      showRelicAsc,
      this.relicAscRow,
      this.relicAscKicker,
      this.relicAscHolder,
      this.relicAscClock,
      this.relicAscFill,
      relicTimeLeft,
      Math.max(1, Number(relicAsc?.duration ?? 300)),
      relicAsc?.team ?? relicSys?.ascendanceTeam ?? -1,
      relicAsc?.allianceTeam ?? relicSys?.ascendanceAlliance ?? null
    );
    const totalSites = sacredHud?.totalSites ?? worldSys?.sacredSites?.length ?? 3;
    const heldSites = sacredHud?.heldCount ?? totalSites;
    syncRow(
      'ascSacred',
      'sacred',
      showSacredAsc,
      this.sacredAscRow,
      this.sacredAscKicker,
      this.sacredAscHolder,
      this.sacredAscClock,
      this.sacredAscFill,
      sacredTimeLeft,
      Math.max(1, Number(sacredHud?.duration ?? 360)),
      sacredHud?.team ?? worldSys?.sacredControlTeam ?? -1,
      sacredHud?.allianceTeam ?? sacredHud?.alliance ?? worldSys?.sacredControlAlliance ?? null,
      `${heldSites}/${totalSites} · `
    );
    syncRow(
      'ascWonder',
      'wonder',
      showWonderAsc,
      this.wonderAscRow,
      this.wonderAscKicker,
      this.wonderAscHolder,
      this.wonderAscClock,
      this.wonderAscFill,
      wonderTimeLeft,
      Math.max(1, Number(wonderVictory?.duration ?? 240)),
      Number(wonderVictory?.team ?? -1),
      wonderVictory?.alliance != null ? Number(wonderVictory.alliance) : null
    );

    if (this.ascendanceEl.dataset) {
      this.ascendanceEl.dataset.urgency = maxUrgency;
      this.ascendanceEl.dataset.tone = anyEnemyThreat ? 'enemy' : isObserver ? 'neutral' : 'friendly';
      this.ascendanceEl.dataset.finalTen = anyFinalTen ? 'true' : 'false';
    }
  }

  _updateOwnedAnchorsStrip(sim: AnyRecord, playerTeam: number): void {
    if (!this.anchorsEl || !this.anchorsListEl) return;
    const anchors = collectOwnedAnchors(sim, playerTeam);
    this._setHidden('anchorsHidden', this.anchorsEl, anchors.length === 0);
    if (anchors.length === 0) {
      if (this._domCache.anchorsKey !== '') {
        this._domCache.anchorsKey = '';
        this.anchorsListEl.replaceChildren();
      }
      return;
    }

    this._setText('anchorsCount', this.anchorsCountEl, String(anchors.length));
    const key = anchors.map((a) => `${a.kind}:${a.id}:${a.label}:${a.ruleTag}`).join('|');
    if (this._domCache.anchorsKey === key) return;
    this._domCache.anchorsKey = key;

    this.anchorsListEl.replaceChildren();
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'owned-anchor-chip';
      chip.dataset.kind = a.kind;
      chip.dataset.x = String(a.x);
      chip.dataset.z = String(a.z);
      chip.title = t(
        'uiHud.anchors.chipTitle',
        { label: a.label, rule: a.ruleTag },
        `${a.label} (${a.ruleTag}) — click to center camera`
      );

      const nameSpan = document.createElement('span');
      nameSpan.className = 'owned-anchor-name';
      nameSpan.textContent = a.label;

      const ruleSpan = document.createElement('span');
      ruleSpan.className = 'owned-anchor-rule';
      ruleSpan.textContent = a.ruleTag;

      chip.appendChild(nameSpan);
      chip.appendChild(ruleSpan);
      this.anchorsListEl.appendChild(chip);
    }
  }

  /**
   * Computes contextual expansion status badges and action buttons for the selected entities
   * so `hud.js` can display them inside `.inspector-card` without tight coupling.
   */
  getInspectorExtras(sim: (SimulationLike & AnyRecord) | null | undefined, uiState: AnyRecord = {}): InspectorExtras {
    return buildInspectorExtras(
      sim,
      uiState,
      ({ sim, badges, actions, playerTeam, idSet, selectedUnits, selectedBuildings }) => {
        let hint: string | null = null;

        const relicSys = sim.relics || sim.relicSystem || null;
        const worldSys = sim.world || sim.worldMechanics || null;

        // 1. Relic Carrier badge + DROP CORE button
        const carriers = selectedUnits.filter((u) => {
          if (u.type === 'leviathan') return false;
          if (u.hasRelicId != null && u.hasRelicId !== false) return true;
          return Boolean(relicSys?.getUnitRelic?.(u.id));
        });
        if (carriers.length > 0) {
          const playerFaction = sim.teams?.[playerTeam]?.faction || 'ironbloom';
          const yardName = getDefName(BUILDINGS.yard, playerFaction);
          const techName = getDefName(BUILDINGS.tech, playerFaction);
          badges.push({
            id: 'relic-carrier',
            label:
              carriers.length > 1
                ? t(
                    'uiHud.expInspector.relicCarrierMulti',
                    { count: carriers.length },
                    `◆ ${carriers.length}× RELIC CARRIER`
                  )
                : t('uiHud.expInspector.relicCarrierSingle', undefined, '◆ SINGULARITY CORE'),
            className: 'badge badge-relic',
            tone: 'amber',
            title: t(
              'uiHud.expInspector.relicCarrierTip',
              { yard: yardName, tech: techName },
              `Carrying Singularity Core (-35% speed, globally exposed; return to ${yardName} or ${techName})`
            ),
          });
          const ownCarriers = carriers.filter((u) => u.team === playerTeam);
          if (ownCarriers.length > 0) {
            const carrierIds = ownCarriers.map((u) => u.id);
            actions.push({
              id: 'drop-core',
              label: t('uiHud.expInspector.dropCore', undefined, 'DROP CORE'),
              keyHint: null,
              className: 'comic-btn cmd-btn exp-action exp-drop-core',
              tone: 'amber',
              title: t(
                'uiHud.expInspector.dropCoreTip',
                undefined,
                'Drop Singularity Core onto ground with defensive shockwave pulse'
              ),
              disabled: false,
              payload: { unitIds: carrierIds },
              onClick: () => this.cb.onDropCore?.(carrierIds),
            });
            hint = t(
              'uiHud.expInspector.relicCarrierHint',
              { yard: yardName, tech: techName },
              `Carries a Singularity Core, which sockets at a ${yardName} or ${techName}.`
            );
          }
        }

        // 2. High-Ground tactical elevation badge
        const onHighGround = selectedUnits.some((u) => {
          if (u.highGround || u.hasHighGround) return true;
          if (typeof worldSys?.isHighGroundUnit === 'function') return Boolean(worldSys.isHighGroundUnit(u));
          return false;
        });
        if (onHighGround) {
          badges.push({
            id: 'high-ground',
            label: t('uiHud.expInspector.highGround', undefined, '▲ HIGH GROUND'),
            className: 'badge badge-highground',
            tone: 'viridian',
            title: t(
              'uiHud.expInspector.highGroundTip',
              undefined,
              'Elevated terrain advantage (+15% range, +12% damage, +3 sight)'
            ),
          });
        }

        // 3. Garrison Strongpoint badge + EJECT GARRISON button
        const garrisons: AnyRecord[] = worldSys?.garrisons || [];
        const selectedGarrison: AnyRecord | null =
          garrisons.find((g) => g && (g.id === uiState.selectedGarrisonId || idSet.has(g.id))) ||
          selectedBuildings.find((b) => Array.isArray(b.garrison) || Array.isArray(b.occupants) || b.isGarrison) ||
          null;

        if (selectedGarrison) {
          const occ = selectedGarrison.occupants || selectedGarrison.garrison || [];
          const cap = selectedGarrison.capacity || selectedGarrison.maxOccupants || 4;
          const occTeam = selectedGarrison.team ?? selectedGarrison.owner ?? -1;
          badges.push({
            id: 'garrison-status',
            label: t('uiHud.expInspector.garrisonStatus', { cur: occ.length, cap }, `GARRISON ${occ.length}/${cap}`),
            className: 'badge badge-garrison',
            tone: 'cyan',
            title: t('uiHud.expInspector.garrisonTip', undefined, 'Urban Strongpoint Garrison capacity'),
          });
          if (occ.length > 0 && (occTeam === playerTeam || occTeam < 0)) {
            const gId = selectedGarrison.id;
            actions.push({
              id: 'eject-garrison',
              label: t('uiHud.expInspector.ejectGarrison', undefined, 'EJECT GARRISON'),
              keyHint: null,
              className: 'comic-btn cmd-btn exp-action exp-eject',
              tone: 'cyan',
              title: t(
                'uiHud.expInspector.ejectGarrisonTip',
                undefined,
                'Eject all garrisoned droids from this strongpoint'
              ),
              disabled: false,
              payload: { garrisonId: gId },
              onClick: () => this.cb.onEjectGarrison?.(gId),
            });
          }
        } else if (selectedUnits.length > 0 && selectedUnits.every((u) => u.team === playerTeam)) {
          // Also offer EJECT GARRISON if any owned strongpoint near selected units or explicitly tracked is occupied
          const nearOwnGarrison = garrisons.find((g) => {
            if (!g || (g.team ?? g.owner) !== playerTeam) return false;
            const occ = g.occupants || g.garrison || [];
            if (occ.length === 0) return false;
            const gx = g.wx ?? g.x ?? 0;
            const gz = g.wz ?? g.z ?? 0;
            return selectedUnits.some((u) => Math.hypot((u.wx ?? u.x ?? 0) - gx, (u.wz ?? u.z ?? 0) - gz) <= 10);
          });
          if (nearOwnGarrison) {
            const occ = nearOwnGarrison.occupants || nearOwnGarrison.garrison || [];
            actions.push({
              id: 'eject-garrison',
              label: t(
                'uiHud.expInspector.ejectGarrisonCount',
                { count: occ.length },
                `EJECT GARRISON (${occ.length})`
              ),
              keyHint: null,
              className: 'comic-btn cmd-btn exp-action exp-eject',
              tone: 'cyan',
              title: t(
                'uiHud.expInspector.ejectNearGarrisonTip',
                undefined,
                'Eject garrisoned droids from nearby occupied strongpoint'
              ),
              disabled: false,
              payload: { garrisonId: nearOwnGarrison.id },
              onClick: () => this.cb.onEjectGarrison?.(nearOwnGarrison.id),
            });
          }
        }

        // 4. Sapper Contextual Actions: HACK BRIDGE & INFILTRATE LAB
        const ownSapper = selectedUnits.find((u) => u.team === playerTeam && (u.type === 'engineer' || u.isEngineer));
        if (ownSapper) {
          const sx = ownSapper.wx ?? ownSapper.x ?? 0;
          const sz = ownSapper.wz ?? ownSapper.z ?? 0;

          // Nearest destroyed bridge kiosk within range (or selectedBridgeId)
          const bridges: AnyRecord[] = worldSys?.bridges || [];
          let targetBridge: AnyRecord | null =
            bridges.find((br) => br && br.id === uiState.selectedBridgeId && br.state === 'destroyed') || null;
          if (!targetBridge && bridges.length > 0) {
            let bestD = 16;
            for (const br of bridges) {
              if (!br || br.state !== 'destroyed') continue;
              const kx = br.kioskWx ?? (br.kioskTx != null ? (br.kioskTx + 0.5) * 2 : (br.wx ?? 0));
              const kz = br.kioskWz ?? (br.kioskTz != null ? (br.kioskTz + 0.5) * 2 : (br.wz ?? 0));
              const d = Math.hypot(kx - sx, kz - sz);
              if (d <= bestD) {
                bestD = d;
                targetBridge = br;
              }
            }
          }
          if (targetBridge) {
            const sapperId = ownSapper.id;
            const bridgeId = targetBridge.id;
            actions.push({
              id: 'hack-bridge',
              label: t('uiHud.expInspector.hackBridge', undefined, 'HACK BRIDGE'),
              keyHint: null,
              className: 'comic-btn cmd-btn exp-action exp-hack-bridge',
              tone: 'cyan',
              title: t(
                'uiHud.expInspector.hackBridgeTip',
                undefined,
                'Deploy hard-light holo bridge span via control kiosk'
              ),
              disabled: false,
              payload: { sapperId, bridgeId },
              onClick: () => this.cb.onHackBridge?.(sapperId, bridgeId),
            });
          }

          // Nearest enemy socketed Resonance Lab / Yard within infiltration range
          let targetLab: AnyRecord | null = null;
          const allRelics: AnyRecord[] = relicSys?.relics || relicSys?.cores || [];
          const socketedBldgIds = new Set(
            allRelics
              .filter(
                (r) =>
                  r &&
                  r.socketBuildingId != null &&
                  r.socketTeam !== playerTeam &&
                  !isFriendlyTeam(sim, playerTeam, r.socketTeam)
              )
              .map((r) => r.socketBuildingId)
          );

          let bestLabD = 18;
          for (const b of (sim.buildings || []) as AnyRecord[]) {
            if (!b || b.dead || b.hp <= 0) continue;
            if (isFriendlyTeam(sim, playerTeam, b.team)) continue;
            if (b.type !== 'tech' && b.type !== 'yard') continue;
            const hasSocket =
              socketedBldgIds.has(b.id) || Number(b.socketedCores ?? 0) > 0 || Number(b.relicCount ?? 0) > 0;
            if (!hasSocket) continue;
            const bx = b.wx ?? b.x ?? 0;
            const bz = b.wz ?? b.z ?? 0;
            const d = Math.hypot(bx - sx, bz - sz);
            if (d <= bestLabD) {
              bestLabD = d;
              targetLab = b;
            }
          }

          if (targetLab) {
            const sapperId = ownSapper.id;
            const buildingId = targetLab.id;
            actions.push({
              id: 'infiltrate-lab',
              label: t('uiHud.expInspector.infiltrateLab', undefined, 'INFILTRATE LAB'),
              keyHint: null,
              className: 'comic-btn cmd-btn exp-action exp-infiltrate',
              tone: 'orchid',
              title: t(
                'uiHud.expInspector.infiltrateLabTip',
                undefined,
                'Infiltrate enemy Core Vault structure to steal/eject socketed Singularity Cores'
              ),
              disabled: false,
              payload: { sapperId, buildingId },
              onClick: () => this.cb.onInfiltrateLab?.(sapperId, buildingId),
            });
          }
        }

        // 5. Socketed Core Badge on selected Yard / Resonance Lab
        if (selectedBuildings.length === 1) {
          const b = selectedBuildings[0];
          const allRelics: AnyRecord[] = relicSys?.relics || relicSys?.cores || [];
          const socketedCount =
            allRelics.filter((r) => r && r.socketBuildingId === b.id).length || Number(b.socketedCores ?? 0) || 0;
          if (socketedCount > 0) {
            badges.push({
              id: 'socketed-cores',
              label:
                socketedCount === 1
                  ? t('uiHud.expInspector.socketedCoresOne', { count: socketedCount }, `◆ ${socketedCount} CORE`)
                  : t('uiHud.expInspector.socketedCoresOther', { count: socketedCount }, `◆ ${socketedCount} CORES`),
              className: 'badge badge-relic',
              tone: 'amber',
              title: t(
                'uiHud.expInspector.socketedCoresTip',
                undefined,
                'Socketed Singularity Cores inside this structure'
              ),
            });
          }
        }

        return hint;
      }
    );
  }

  dispose(): void {
    disposeDom(this);
    for (const detach of this._vaultSummaryTooltipCleanups.splice(0)) detach();
  }
}
