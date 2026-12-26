import { listenerOptions } from './lifetime.js';
/**
 * Main Menu view (`src/ui/frontMenu.ts`).
 *
 * Drives `#front-menu`: Continue slot (autosave resume/discard or Resume Battle when
 * paused mid-match), the tutorial and six game mode rows with live hover/focus Brief preview,
 * Multiplayer entry, and the bottom utility bar. All mode text comes from
 * `lobbyModeBriefs.ts` and map facts from `getMapsForMode` (`config.ts`).
 */

import { resolveAssetUrl } from '../engine/assetUrl.js';
import {
  CAMPAIGN_CATALOG,
  getCampaignCommand,
  getCampaignHomeVisit,
  getCampaignMission,
} from '../game/campaign/catalog.js';
import { isCampaignCommandId } from '../game/campaign/profiles.js';
import { CAMPAIGN_ENABLED } from './campaignAvailability.js';
import { CAMPAIGN_ENDING_ID, type CampaignCommandId } from '../game/campaign/types.js';
import { MAPS, getMapsForMode, type FactionId } from '../game/config.js';
import { getLocalizedFactionName, getLocalizedMapName } from '../i18n/catalogFormat.js';
import { formatDurationClock, formatNumber, t, tPlural } from '../i18n/format.js';
import { createMemoryStorage, resolveLocalStorage } from './domUtils.js';
import {
  FrontCampaignController,
  type CampaignLaunchRequest,
  type CampaignProfileStorageLike,
} from './frontCampaign.js';
import {
  FRONT_MENU_ACCENTS,
  FRONT_MENU_MODES,
  getModeBrief,
  type LobbyBriefContext,
  type LobbyGameMode,
} from './lobbyModeBriefs.js';
import { TutorialFactionPicker } from './tutorialFaction.js';

export { FRONT_MENU_ACCENTS, FRONT_MENU_MODES };

// The tutorial and campaign entries share the menu rail & brief preview without becoming network lobby game modes.
type MenuChoice = LobbyGameMode | 'guided' | 'campaign';
export const TUTORIAL_SPOTLIGHT_KEY = 'malfuture.tutorialSpotlight.v1';
export const CAMPAIGN_MENU_BRIEF_TAGLINE =
  'THE LAST DISTRICT — Five commands across twelve days on intact Vesper before the Fracture. Walk the district streets, keep the shifts running, and carry one Singularity Core to the Last Lift.';
const memory = createMemoryStorage();

function shouldFeatureTutorial(): boolean {
  try {
    return resolveLocalStorage(null, memory.storage).getItem(TUTORIAL_SPOTLIGHT_KEY) !== 'played';
  } catch {
    return memory.storage.getItem(TUTORIAL_SPOTLIGHT_KEY) !== 'played';
  }
}

function isLobbyGameMode(value: unknown): value is LobbyGameMode {
  return typeof value === 'string' && (FRONT_MENU_MODES as readonly string[]).includes(value);
}

// Transparent renders from the same cel-shaded meshes as the production
// cards. A mode change only switches the plate, with no extra WebGL pass.
const MODE_PROJECTIONS: Readonly<Record<LobbyGameMode, string>> = {
  skirmish: 'glassbone-tank',
  siege_protocol: 'ironbloom-siege',
  monolith_siege: 'aurelia-obelisk',
  superweapon_race: 'chitin-superweapon',
  nomadic_mcv: 'rustborn-mcv',
  tactical_gauntlet: 'glassbone-empwalker',
};

const TUTORIAL_PROJECTIONS: Record<FactionId, string> = {
  ironbloom: MODE_PROJECTIONS.siege_protocol,
  glassbone: MODE_PROJECTIONS.skirmish,
  chitin: MODE_PROJECTIONS.superweapon_race,
  aurelia: MODE_PROJECTIONS.monolith_siege,
  rustborn: MODE_PROJECTIONS.nomadic_mcv,
};

export const FRONT_MENU_STRIP_MAP_IDS: Readonly<Record<LobbyGameMode, readonly string[]>> = Object.freeze({
  skirmish: ['six_sector_ring', 'quadrant_megaplex', 'rustbasin'],
  siege_protocol: ['bastion_caldera', 'spire_causeway', 'deadlock_precinct'],
  monolith_siege: ['monolith_citadel', 'iron_bastion', 'quadrant_megaplex'],
  superweapon_race: ['neon_undercity', 'orbital_graveyard', 'maglev_ringline'],
  nomadic_mcv: ['caravan_wastes', 'nomad_badlands', 'vitrix_basin'],
  tactical_gauntlet: ['gauntlet_blackout', 'gauntlet_cryo_pass', 'gauntlet_causeway'],
});

export interface FrontModeMenuMeta {
  mode: LobbyGameMode;
  accent: string;
  playerRange: string;
  mapsLine: string;
  stripMaps: Array<{ id: string; name: string }>;
}

export interface ContinueAutosaveSummaryLike {
  mapName?: string;
  mapId?: string;
  elapsedSec?: number;
  duration?: number;
  buildings?: number;
  units?: number;
}

export interface ContinueCampaignRuntimeLike {
  readonly scenarioId?: string;
  readonly definition?: {
    readonly id?: string;
    readonly title?: string;
    readonly commandId?: string;
  } | null;
}

export interface ContinueCardInput {
  isPauseMenu: boolean;
  hasActiveMatch: boolean;
  autosaveSummary: ContinueAutosaveSummaryLike | null;
  autosaveNotice: string | null;
  activeMode?: LobbyGameMode;
  activeMapName?: string;
  activePlayers?: number;
  sim?: { readonly campaignRuntime?: ContinueCampaignRuntimeLike | null } | null;
  campaignRuntime?: ContinueCampaignRuntimeLike | null;
}

export interface ContinueCardState {
  visible: boolean;
  kind: 'resume_battle' | 'autosave' | 'notice' | 'none';
  title: string;
  subline: string;
  clock: string;
  canResume: boolean;
  canDiscard: boolean;
}

export interface FrontMenuCallbacks {
  onOpenSetup: (mode: LobbyGameMode) => void;
  onHostOnline: (mode: LobbyGameMode) => void;
  onOpenMultiplayer: () => void;
  onGuidedSkirmish: (faction: FactionId) => void;
  onTutorialFaction?: (faction: FactionId) => void;
  onOpenSettings: () => void;
  onOpenCampaign?: () => void;
  onLaunchCampaign?: (request: CampaignLaunchRequest) => void | Promise<void>;
  campaignStorage?: CampaignProfileStorageLike | null;
  /** Defaults to `CAMPAIGN_ENABLED`; tests turn it on to cover the campaign menu. */
  campaignEnabled?: boolean;
  getBriefContext?: (mode: LobbyGameMode) => LobbyBriefContext;
  renderMapThumbnail?: (mapId: string, canvas: HTMLCanvasElement, mode: LobbyGameMode) => void;
}

function stripOperationPrefix(name: string): string {
  return name.replace(/^Operation\s+/i, '');
}

/** Computes player range, map count chip, accent, and signature thumbnails from `getMapsForMode`. */
export function getModeMenuMeta(mode: LobbyGameMode): FrontModeMenuMeta {
  const maps = getMapsForMode(mode);
  const procMeta = maps.find((m) => m.id === 'procedural');
  const presetMaps = maps.filter((m) => m.id !== 'procedural');

  const counts: number[] = [];
  for (const m of presetMaps) {
    if (Array.isArray(m.supportedPlayers) && m.supportedPlayers.length > 0) {
      counts.push(...m.supportedPlayers);
    } else if (m.players > 0) {
      counts.push(m.players);
    }
  }
  if (procMeta?.configurablePlayers?.length) {
    counts.push(...procMeta.configurablePlayers);
  }
  const minP = counts.length > 0 ? Math.min(...counts) : 2;
  const maxP = counts.length > 0 ? Math.max(...counts) : 6;

  let playerRange =
    minP === maxP
      ? t('uiFront.common.playerCountShort', { count: minP }, `${minP}P`)
      : t('uiFront.menu.playerRange', { min: minP, max: maxP }, `${minP}-${maxP}P`);
  if (mode === 'siege_protocol' || mode === 'tactical_gauntlet') {
    playerRange = t('uiFront.menu.playerRangeCoop', { min: minP, max: maxP }, `${minP}-${maxP}P CO-OP`);
  } else if (mode === 'monolith_siege') {
    playerRange = t('uiFront.menu.playerRangeMonolith', { min: minP, max: maxP }, `${minP}-${maxP}P · DEF vs ATK`);
  }

  let mapsLine = tPlural(
    'uiFront.menu.mapsCount',
    presetMaps.length,
    { count: formatNumber(presetMaps.length) },
    `${presetMaps.length} MAPS`
  );
  if (mode === 'siege_protocol') {
    mapsLine = t(
      'uiFront.menu.mapsSiege',
      { count: formatNumber(presetMaps.length) },
      `${presetMaps.length} SURVIVAL MAPS + SKIRMISH MAPS`
    );
  } else if (mode === 'tactical_gauntlet') {
    mapsLine = tPlural(
      'uiFront.menu.mapsOperations',
      presetMaps.length,
      { count: formatNumber(presetMaps.length) },
      `${presetMaps.length} OPERATIONS`
    );
  } else if (procMeta) {
    mapsLine = t(
      'uiFront.menu.mapsWithCustomSeed',
      { count: formatNumber(presetMaps.length) },
      `${presetMaps.length} MAPS + CUSTOM SEED`
    );
  }

  const preferredIds = FRONT_MENU_STRIP_MAP_IDS[mode] || [];
  const chosenIds: string[] = [];
  for (const id of preferredIds) {
    if (MAPS[id] && !chosenIds.includes(id)) chosenIds.push(id);
  }
  for (const m of presetMaps) {
    if (chosenIds.length >= 3) break;
    if (!chosenIds.includes(m.id)) chosenIds.push(m.id);
  }
  const stripMaps = chosenIds.slice(0, 3).map((id) => ({
    id,
    name: stripOperationPrefix(getLocalizedMapName(id, MAPS[id]?.name || id)),
  }));

  return {
    mode,
    accent: FRONT_MENU_ACCENTS[mode],
    playerRange,
    mapsLine,
    stripMaps,
  };
}

function resolveActiveCampaignContinueMeta(
  runtime: ContinueCampaignRuntimeLike | null | undefined
): { readonly commandLabel: string; readonly chapterLabel: string } | null {
  if (!runtime) return null;
  const scenarioId = String(runtime.scenarioId ?? runtime.definition?.id ?? '').trim();
  const mission = scenarioId ? getCampaignMission(scenarioId) : undefined;
  const visit = !mission && scenarioId ? getCampaignHomeVisit(scenarioId) : undefined;
  const rawCmd = mission?.commandId ?? visit?.commandId ?? runtime.definition?.commandId;
  const commandId: CampaignCommandId | null = isCampaignCommandId(rawCmd) ? rawCmd : null;
  const commandLabel = commandId
    ? getLocalizedFactionName(commandId, getCampaignCommand(commandId).name).toUpperCase()
    : t('uiFront.campaign.menuTitle', undefined, 'CAMPAIGN').toUpperCase();

  let chapterLabel: string;
  if (mission) {
    chapterLabel = t(
      'uiFront.campaign.chapterBriefing',
      { chapter: mission.index, title: mission.title },
      `Chapter ${mission.index} · ${mission.title}`
    ).toUpperCase();
  } else if (visit) {
    chapterLabel = `${getCampaignCommand(visit.commandId).home.title.toUpperCase()} · ${visit.title.toUpperCase()}`;
  } else if (scenarioId === CAMPAIGN_ENDING_ID) {
    chapterLabel = CAMPAIGN_CATALOG.ending.title.toUpperCase();
  } else if (runtime.definition?.title && runtime.definition.title.trim()) {
    chapterLabel = runtime.definition.title.trim().toUpperCase();
  } else {
    chapterLabel = t('uiFront.campaign.title', undefined, 'THE LAST DISTRICT').toUpperCase();
  }

  return { commandLabel, chapterLabel };
}

/** Derives the Continue slot presentation from pause/autosave state. */
export function formatContinueState(input: ContinueCardInput): ContinueCardState {
  if (input.isPauseMenu && input.hasActiveMatch) {
    const campaignMeta = resolveActiveCampaignContinueMeta(input.campaignRuntime ?? input.sim?.campaignRuntime);
    if (campaignMeta) {
      return {
        visible: true,
        kind: 'resume_battle',
        title: t('uiFront.menu.resumeBattle', undefined, 'RESUME BATTLE'),
        subline: t(
          'uiFront.menu.pausedCampaignSubline',
          { command: campaignMeta.commandLabel, chapter: campaignMeta.chapterLabel },
          `PAUSED CAMPAIGN · ${campaignMeta.commandLabel}\n${campaignMeta.chapterLabel}`
        ),
        clock: t('uiFront.menu.live', undefined, 'LIVE'),
        canResume: true,
        canDiscard: false,
      };
    }

    const modeName = getModeBrief(input.activeMode || 'skirmish').name.toUpperCase();
    const mapLabel = (input.activeMapName || t('uiFront.menu.activeSector', undefined, 'ACTIVE SECTOR')).toUpperCase();
    const playersLabel = input.activePlayers
      ? `${t('uiFront.common.playerCountShort', { count: input.activePlayers }, `${input.activePlayers}P`)} `
      : '';
    return {
      visible: true,
      kind: 'resume_battle',
      title: t('uiFront.menu.resumeBattle', undefined, 'RESUME BATTLE'),
      subline: t(
        'uiFront.menu.pausedSubline',
        { map: mapLabel, players: playersLabel, mode: modeName },
        `PAUSED MATCH · ${mapLabel}\n${playersLabel}${modeName}`
      ),
      clock: t('uiFront.menu.live', undefined, 'LIVE'),
      canResume: true,
      canDiscard: false,
    };
  }
  if (input.autosaveSummary) {
    const rawMap = input.autosaveSummary.mapId
      ? getLocalizedMapName(input.autosaveSummary.mapId, input.autosaveSummary.mapName)
      : input.autosaveSummary.mapName;
    const mapLabel = String(rawMap || t('uiFront.menu.skirmishDefault', undefined, 'SKIRMISH')).toUpperCase();
    const bldgs = Number.isFinite(Number(input.autosaveSummary.buildings))
      ? Number(input.autosaveSummary.buildings)
      : 0;
    const units = Number.isFinite(Number(input.autosaveSummary.units)) ? Number(input.autosaveSummary.units) : 0;
    return {
      visible: true,
      kind: 'autosave',
      title: t('uiFront.menu.continue', undefined, 'CONTINUE'),
      subline: t(
        'uiFront.menu.autosaveSubline',
        { map: mapLabel, bldgs, units },
        `SAVED MATCH · ${mapLabel}\nBUILDINGS ${bldgs} · UNITS ${units}`
      ),
      clock: formatDurationClock(input.autosaveSummary.elapsedSec ?? input.autosaveSummary.duration ?? 0),
      canResume: true,
      canDiscard: true,
    };
  }
  if (input.autosaveNotice) {
    return {
      visible: true,
      kind: 'notice',
      title: t('uiFront.menu.savedMatch', undefined, 'SAVED MATCH'),
      subline: input.autosaveNotice,
      clock: '',
      canResume: false,
      canDiscard: true,
    };
  }
  return {
    visible: false,
    kind: 'none',
    title: t('uiFront.menu.continue', undefined, 'CONTINUE'),
    subline: '',
    clock: '',
    canResume: false,
    canDiscard: false,
  };
}

export class FrontMenuController {
  root: HTMLElement | null;
  continueBox: HTMLElement | null;
  continueTitle: HTMLElement | null;
  continueSub: HTMLElement | null;
  continueTime: HTMLElement | null;
  btnContinueGo: HTMLButtonElement | null;
  btnContinueDiscard: HTMLButtonElement | null;
  modeList: HTMLElement | null;
  btnCampaign: HTMLButtonElement | null;
  btnMultiplayer: HTMLButtonElement | null;
  campaignDesk: FrontCampaignController | null;
  briefPanel: HTMLElement | null;
  briefKind: HTMLElement | null;
  briefName: HTMLElement | null;
  briefTag: HTMLElement | null;
  briefPlayers: HTMLElement | null;
  briefMaps: HTMLElement | null;
  briefStrip: HTMLElement | null;
  briefWin: HTMLElement | null;
  briefLose: HTMLElement | null;
  btnMatchSetup: HTMLButtonElement | null;
  btnHostOnline: HTMLButtonElement | null;
  btnOpenCampaignBrief: HTMLButtonElement | null;
  btnGuidedSkirmish: HTMLButtonElement | null;
  btnSettings: HTMLButtonElement | null;

  private readonly _picker: TutorialFactionPicker | null;
  private _choosingFaction = false;
  private readonly _tutorialRow: HTMLButtonElement | null;
  private _selectedMode: MenuChoice = 'skirmish';
  private _lastCampaignLaunch: CampaignLaunchRequest | null = null;
  private _cb: FrontMenuCallbacks;
  private _bound = false;

  constructor(callbacks: FrontMenuCallbacks) {
    this._cb = callbacks;
    const byId = (id: string): HTMLElement | null =>
      typeof document !== 'undefined' ? document.getElementById(id) : null;

    this.root = byId('front-menu');
    this.continueBox = byId('front-continue');
    this.continueTitle = byId('front-continue-title');
    this.continueSub = byId('front-continue-sub');
    this.continueTime = byId('front-continue-time');
    this.btnContinueGo = byId('btn-resume-autosave') as HTMLButtonElement | null;
    this.btnContinueDiscard = byId('btn-discard-autosave') as HTMLButtonElement | null;
    this.modeList = byId('front-mode-list');
    this.btnMultiplayer = byId('btn-front-multiplayer') as HTMLButtonElement | null;
    const campaignEnabled = !globalThis.__MALFUTURE_NO_CAMPAIGN__ && (callbacks.campaignEnabled ?? CAMPAIGN_ENABLED);
    this.btnCampaign = campaignEnabled ? this._ensureCampaignRow() : null;
    this.campaignDesk =
      campaignEnabled && this.root && typeof document !== 'undefined'
        ? new FrontCampaignController(this.root, {
            storage: callbacks.campaignStorage,
            onLaunch: (request) => {
              this._lastCampaignLaunch = request;
              return callbacks.onLaunchCampaign?.(request);
            },
            onBack: () => {
              if (this.root?.dataset) delete this.root.dataset.campaignOpen;
            },
            onStoreChange: () => {
              this._syncCampaignEntryBadge();
            },
          })
        : null;
    this.briefPanel = byId('front-brief');
    this.briefKind = byId('front-brief-kind');
    this.briefName = byId('front-brief-name');
    this.briefTag = byId('front-brief-tag');
    this.briefPlayers = byId('front-brief-players');
    this.briefMaps = byId('front-brief-maps');
    this.briefStrip = byId('front-brief-strip');
    this.briefWin = byId('front-brief-win');
    this.briefLose = byId('front-brief-lose');
    this.btnMatchSetup = byId('btn-front-match-setup') as HTMLButtonElement | null;
    this.btnHostOnline = byId('btn-front-host-online') as HTMLButtonElement | null;
    this.btnOpenCampaignBrief = campaignEnabled ? this._ensureCampaignBriefButton() : null;
    this.btnGuidedSkirmish = byId('btn-front-guided-skirmish') as HTMLButtonElement | null;
    this.btnSettings = byId('btn-front-settings') as HTMLButtonElement | null;

    const picker = byId('front-tutorial-picker');
    this._picker = picker ? new TutorialFactionPicker(picker) : null;
    picker?.addEventListener(
      'change',
      () => {
        this.renderBrief();
        if (this._picker) this._cb.onTutorialFaction?.(this._picker.faction);
      },
      listenerOptions(this)
    );
    this._tutorialRow = byId('btn-front-tutorial') as HTMLButtonElement | null;
    if (this._tutorialRow) {
      const featured = shouldFeatureTutorial();
      this._tutorialRow.hidden = !featured;
      if (this.btnGuidedSkirmish) this.btnGuidedSkirmish.hidden = featured;
      if (featured) this._selectedMode = 'guided';
    }
    this._renderModeRows();
    this._bindEvents();
    this.renderBrief();
  }

  get selectedMode(): MenuChoice {
    return this._selectedMode;
  }

  selectOpeningMode(mode: LobbyGameMode, faction?: string): void {
    this.closeCampaign({ restoreFocus: false });
    this._picker?.select(faction);
    this._choosingFaction = false;
    this.setSelectedMode(this._tutorialRow && !this._tutorialRow.hidden ? 'guided' : mode);
  }

  isCampaignOpen(): boolean {
    return Boolean(this.campaignDesk?.isOpen);
  }

  async openCampaign(returnFocusTo?: HTMLElement | null, selectedCommandId?: CampaignCommandId): Promise<void> {
    if (!this.campaignDesk) return;
    this._choosingFaction = false;
    if (this.root?.dataset) this.root.dataset.campaignOpen = 'true';
    this._cb.onOpenCampaign?.();
    await this.campaignDesk.open({ returnFocusTo: returnFocusTo ?? this.btnCampaign, selectedCommandId });
    this._syncCampaignEntryBadge();
  }

  closeCampaign(options: { restoreFocus?: boolean } = {}): void {
    if (!this.campaignDesk?.isOpen) return;
    this.campaignDesk.close(options);
    if (this.root?.dataset) delete this.root.dataset.campaignOpen;
  }

  // The paused battlefield behind the menu, replay playback and spectators aren't games played.
  recordMatchStart({
    startPaused,
    isReplay,
    localTeam,
  }: {
    startPaused?: boolean;
    isReplay?: boolean;
    localTeam: number;
  }): void {
    if (startPaused || isReplay || localTeam < 0 || !this._tutorialRow || this._tutorialRow.hidden) return;
    try {
      resolveLocalStorage(null, memory.storage).setItem(TUTORIAL_SPOTLIGHT_KEY, 'played');
    } catch {
      memory.storage.setItem(TUTORIAL_SPOTLIGHT_KEY, 'played');
    }
    this._tutorialRow.hidden = true;
    if (this.btnGuidedSkirmish) this.btnGuidedSkirmish.hidden = false;
    if (this._selectedMode === 'guided') this.setSelectedMode('skirmish');
  }

  setSelectedMode(next: MenuChoice): void {
    if (next !== 'guided') this._choosingFaction = false;
    this.btnGuidedSkirmish?.setAttribute('aria-pressed', String(next === 'guided' && !this.btnGuidedSkirmish.hidden));
    if (next === this._selectedMode && this.briefName?.textContent && next !== 'guided') {
      this._syncRowStates();
      return;
    }
    this._selectedMode = next;
    this._syncRowStates();
    this.renderBrief();
  }

  private _detectLiveDomCampaignRuntime(): ContinueCampaignRuntimeLike | null {
    if (typeof document === 'undefined') return null;
    const hudEl = document.getElementById('campaign-hud-root');
    if (!hudEl) return null;
    const domCommand = hudEl.getAttribute('data-command') || undefined;
    const domTitle = hudEl.querySelector?.('.chud-rail-title')?.textContent?.trim() || undefined;
    if (this._lastCampaignLaunch && (!domCommand || this._lastCampaignLaunch.commandId === domCommand)) {
      return {
        scenarioId: this._lastCampaignLaunch.scenarioId,
        definition: {
          id: this._lastCampaignLaunch.scenarioId,
          commandId: this._lastCampaignLaunch.commandId,
          title: domTitle,
        },
      };
    }
    return {
      scenarioId: '',
      definition: {
        commandId: domCommand,
        title: domTitle,
      },
    };
  }

  syncContinue(input: ContinueCardInput): ContinueCardState {
    let effectiveInput = input;
    if (input.isPauseMenu && input.hasActiveMatch && !input.campaignRuntime && !input.sim?.campaignRuntime) {
      const domCampaign = this._detectLiveDomCampaignRuntime();
      if (domCampaign) {
        effectiveInput = { ...input, campaignRuntime: domCampaign };
      }
    }
    const state = formatContinueState(effectiveInput);
    if (this.continueBox) {
      this.continueBox.hidden = !state.visible;
      this.continueBox.classList.toggle('is-resume-battle', state.kind === 'resume_battle');
    }
    if (this.continueTitle) this.continueTitle.textContent = state.title;
    if (this.continueSub) this.continueSub.textContent = state.subline;
    if (this.continueTime) {
      this.continueTime.textContent = state.clock;
      this.continueTime.hidden = !state.clock;
    }
    if (this.btnContinueGo) {
      this.btnContinueGo.disabled = !state.canResume;
    }
    if (this.btnContinueDiscard) {
      this.btnContinueDiscard.hidden = !state.canDiscard;
      const discardLabel =
        state.kind === 'notice'
          ? t('uiFront.menu.dismissNotice', undefined, 'Dismiss notice')
          : t('uiFront.menu.discardSavedMatch', undefined, 'Discard saved match');
      this.btnContinueDiscard.setAttribute('aria-label', discardLabel);
      this.btnContinueDiscard.title = discardLabel;
    }
    return state;
  }

  syncGuidedHighlight(firstTime: boolean): void {
    this.btnGuidedSkirmish?.classList.toggle('is-first-time', firstTime);
  }

  renderBrief(): void {
    const choice = this._selectedMode;
    const isGuided = choice === 'guided';
    const isCampaign = choice === 'campaign';
    const mode: LobbyGameMode = isGuided || isCampaign ? 'skirmish' : choice;
    const accent = isGuided ? 'var(--acid-lime)' : isCampaign ? 'var(--amber)' : FRONT_MENU_ACCENTS[mode];

    const projection = this.root?.querySelector<HTMLElement>('#front-projection');
    const model = projection?.querySelector<HTMLImageElement>('img');
    const artwork =
      isGuided && this._picker
        ? TUTORIAL_PROJECTIONS[this._picker.faction]
        : isCampaign
          ? MODE_PROJECTIONS.monolith_siege
          : MODE_PROJECTIONS[mode];
    if (projection && model) {
      projection.dataset.mode = choice;
      projection.style.setProperty('--a', accent);
      if (projection.dataset.artwork !== artwork) {
        projection.dataset.artwork = artwork;
        model.src = resolveAssetUrl('./assets/lobby-bg/briefs/' + artwork + '.webp');
      }
      projection.hidden = false;
    }
    this.briefPanel?.style.setProperty('--a', accent);
    this.briefPanel?.classList.toggle('is-tutorial', isGuided);
    this.briefPanel?.classList.toggle('is-campaign', isCampaign);
    if (this.btnOpenCampaignBrief) {
      this.btnOpenCampaignBrief.hidden = !isCampaign;
    }
    if (isGuided) {
      if (this.briefKind) this.briefKind.textContent = t('html.front.tutorialKind', undefined, 'INTERACTIVE TUTORIAL');
      if (this.briefName) this.briefName.textContent = t('html.front.guidedSkirmish', undefined, 'GUIDED SKIRMISH');
      if (this.briefTag)
        this.briefTag.textContent = t(
          'html.front.tutorialIntro',
          undefined,
          'New to MALFUTURE? A tactical coach guides you through a live match, from powering your base to fielding your first tank.'
        );
      return;
    }
    if (isCampaign) {
      if (this.briefKind) {
        this.briefKind.textContent = t('uiFront.campaign.briefKind', undefined, 'STORY CAMPAIGN · 5 COMMANDS');
      }
      if (this.briefName) {
        this.briefName.textContent = t('uiFront.campaign.title', undefined, 'THE LAST DISTRICT');
      }
      if (this.briefTag) {
        this.briefTag.textContent = t('uiFront.campaign.briefOverview', undefined, CAMPAIGN_MENU_BRIEF_TAGLINE);
      }
      if (this.briefPlayers) {
        this.briefPlayers.textContent = t('uiFront.campaign.briefPlayers', undefined, '1P SOLO');
      }
      if (this.briefMaps) {
        this.briefMaps.textContent = t('uiFront.campaign.briefChapters', undefined, '45 MISSIONS · 15 HOME VISITS');
      }
      this.briefStrip?.replaceChildren();
      this.briefWin?.replaceChildren();
      this.briefLose?.replaceChildren();
      return;
    }
    const meta = getModeMenuMeta(mode);
    const ctx = this._cb.getBriefContext ? this._cb.getBriefContext(mode) : {};
    const brief = getModeBrief(mode, ctx);
    if (this.briefKind) this.briefKind.textContent = brief.kind.toUpperCase();
    if (this.briefName) this.briefName.textContent = brief.name.toUpperCase();
    if (this.briefTag) this.briefTag.textContent = brief.tagline;
    if (this.briefPlayers) this.briefPlayers.textContent = meta.playerRange;
    if (this.briefMaps) this.briefMaps.textContent = meta.mapsLine;

    if (this.briefStrip && typeof document !== 'undefined') {
      this.briefStrip.replaceChildren();
      for (const map of meta.stripMaps) {
        const fig = document.createElement('figure');
        const thumb = document.createElement('div');
        thumb.className = 'fm-thumb';
        const canvas = document.createElement('canvas');
        canvas.width = 136;
        canvas.height = 136;
        canvas.setAttribute('aria-hidden', 'true');
        thumb.appendChild(canvas);
        const cap = document.createElement('figcaption');
        cap.textContent = map.name;
        cap.title = map.name;
        fig.append(thumb, cap);
        this.briefStrip.appendChild(fig);
        this._cb.renderMapThumbnail?.(map.id, canvas, mode);
      }
    }

    if (this.briefWin && typeof document !== 'undefined') {
      this.briefWin.replaceChildren(
        ...brief.win.map((r) => {
          const li = document.createElement('li');
          li.textContent = r.text;
          li.title = r.detail;
          return li;
        })
      );
    }
    if (this.briefLose && typeof document !== 'undefined') {
      this.briefLose.replaceChildren(
        ...brief.lose.map((r) => {
          const li = document.createElement('li');
          li.textContent = r.text;
          li.title = r.detail;
          return li;
        })
      );
    }
  }

  private _renderModeRows(): void {
    if (!this.modeList || typeof document === 'undefined') return;
    const rows = [...this.modeList.querySelectorAll<HTMLButtonElement>('[data-front-mode]')];
    if (!rows.some((row) => row.dataset.frontMode !== 'guided')) {
      for (const mode of FRONT_MENU_MODES) {
        const meta = getModeMenuMeta(mode);
        const brief = getModeBrief(mode);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fm-mr';
        btn.dataset.frontMode = mode;
        btn.style.setProperty('--a', meta.accent);

        const labelWrap = document.createElement('span');
        const mn = document.createElement('span');
        mn.className = 'fm-mn';
        mn.textContent = brief.name;
        const kd = document.createElement('span');
        kd.className = 'fm-kd';
        kd.textContent = brief.kind;
        labelWrap.append(mn, kd);

        const pc = document.createElement('span');
        pc.className = 'nm fm-pc';
        pc.textContent = meta.playerRange;

        const go = document.createElement('span');
        go.className = 'fm-go';
        go.setAttribute('aria-hidden', 'true');
        go.textContent = '›';

        btn.append(labelWrap, pc, go);
        this.modeList.appendChild(btn);
      }
    } else {
      for (const btn of rows) {
        const mode = btn.dataset.frontMode as LobbyGameMode | undefined;
        if (!mode || !FRONT_MENU_MODES.includes(mode)) continue;
        const meta = getModeMenuMeta(mode);
        const brief = getModeBrief(mode);
        btn.style.setProperty('--a', meta.accent);
        const mn = btn.querySelector('.fm-mn');
        const kd = btn.querySelector('.fm-kd');
        const pc = btn.querySelector('.fm-pc');
        if (mn) mn.textContent = brief.name;
        if (kd) kd.textContent = brief.kind;
        if (pc) pc.textContent = meta.playerRange;
      }
    }
    this._syncRowStates();
  }

  private _syncRowStates(): void {
    if (this.modeList) {
      for (const btn of this.modeList.querySelectorAll<HTMLElement>('[data-front-mode]')) {
        const selected = btn.dataset.frontMode === this._selectedMode;
        btn.classList.toggle('on', selected);
        btn.setAttribute('aria-current', selected ? 'true' : 'false');
      }
    }
    if (this.btnCampaign) {
      const campSelected = this._selectedMode === 'campaign';
      this.btnCampaign.classList.toggle('on', campSelected);
      this.btnCampaign.setAttribute('aria-current', campSelected ? 'true' : 'false');
    }
  }

  /** Moves focus to the currently selected mode row (`.fm-mr.on`) or the first enabled mode row. */
  focusSelectedModeRow(): HTMLElement | null {
    if (this.campaignDesk?.isOpen) {
      return this.campaignDesk.focusPrimaryControl();
    }
    if (!this.modeList) return null;
    const rows = [...this.modeList.querySelectorAll<HTMLButtonElement>('[data-front-mode]')].filter(
      (b) => !b.hidden && !b.disabled
    );
    const target = rows.find((b) => b.dataset.frontMode === this._selectedMode) ?? rows[0] ?? null;
    target?.focus?.();
    return target;
  }

  private _ensureCampaignRow(): HTMLButtonElement | null {
    if (typeof document === 'undefined') return null;
    const existing =
      (document.getElementById('btn-front-campaign') as HTMLButtonElement | null) ??
      this.root?.querySelector<HTMLButtonElement>('#btn-front-campaign') ??
      null;
    if (existing) return existing;
    if (!this.root) return null;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-front-campaign';
    btn.className = 'fm-mr fm-camp';
    btn.style.setProperty('--a', 'var(--amber)');

    const ico = document.createElement('span');
    ico.className = 'fm-ico';
    if (typeof document.createElementNS === 'function') {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M2.5 3.5h4.2L8 4.8l1.3-1.3h4.2v9H9.3L8 13.5l-1.3-1H2.5zM8 4.8v8.7');
      svg.appendChild(path);
      ico.appendChild(svg);
    }

    const labelWrap = document.createElement('span');
    const mn = document.createElement('span');
    mn.className = 'fm-mn';
    mn.textContent = t('uiFront.campaign.menuTitle', undefined, 'CAMPAIGN');
    const kd = document.createElement('span');
    kd.className = 'fm-kd';
    kd.textContent = t('uiFront.campaign.menuSubtitle', undefined, 'THE LAST DISTRICT · 5 COMMANDS');
    labelWrap.append(mn, kd);
    ico.appendChild(labelWrap);

    const badge = document.createElement('span');
    badge.className = 'nm fm-pc fm-camp-badge';
    badge.textContent = t('uiFront.campaign.commandsBadge', undefined, '5 COMMANDS');

    const go = document.createElement('span');
    go.className = 'fm-go';
    go.setAttribute('aria-hidden', 'true');
    go.textContent = '›';

    btn.append(ico, badge, go);

    const mpParent = this.btnMultiplayer?.parentNode as HTMLElement | null;
    if (mpParent && this.btnMultiplayer) {
      if (typeof mpParent.insertBefore === 'function') {
        mpParent.insertBefore(btn, this.btnMultiplayer);
      } else {
        const siblings = [...(mpParent.children as unknown as HTMLElement[])];
        const mpIdx = siblings.indexOf(this.btnMultiplayer);
        if (mpIdx >= 0 && typeof mpParent.replaceChildren === 'function') {
          siblings.splice(mpIdx, 0, btn);
          mpParent.replaceChildren(...siblings);
        } else {
          mpParent.appendChild(btn);
        }
      }
      return btn;
    }

    const navRoot = this.root.querySelector<HTMLElement>('.fm-ml');
    (navRoot ?? this.root).appendChild(btn);
    return btn;
  }

  private _ensureCampaignBriefButton(): HTMLButtonElement | null {
    if (typeof document === 'undefined' || !this.briefPanel) return null;
    const existing =
      (document.getElementById('btn-front-open-campaign') as HTMLButtonElement | null) ??
      this.briefPanel.querySelector<HTMLButtonElement>('#btn-front-open-campaign') ??
      null;
    if (existing) return existing;
    const host = (this.btnMatchSetup?.parentNode as HTMLElement | null) ?? this.briefPanel;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-front-open-campaign';
    btn.className = 'bt pr dep';
    btn.hidden = true;
    btn.textContent = t('uiFront.campaign.openDeskBtn', undefined, 'COMMAND DESK');
    host.appendChild(btn);
    return btn;
  }

  private _syncCampaignEntryBadge(): void {
    if (!this.btnCampaign || !this.campaignDesk) return;
    const badge = this.btnCampaign.querySelector<HTMLElement>('.fm-camp-badge');
    if (!badge) return;
    const vm = this.campaignDesk.viewModel;
    if (vm.commands.some((c) => c.hasInterruptedRun)) {
      badge.textContent = t('uiFront.campaign.interruptedBadge', undefined, 'RESUME OBJECTIVE');
    } else if (vm.hasAnyProgress) {
      badge.textContent = vm.selectedCommand.statusBadge;
    } else {
      badge.textContent = t('uiFront.campaign.commandsBadge', undefined, '5 COMMANDS');
    }
  }

  private _chooseFaction(): void {
    this.setSelectedMode('guided');
    // Avoid changing the brief as the pointer crosses other rows on its way to the picker.
    this._choosingFaction = true;
    this._picker?.focus();
  }

  private _bindEvents(): void {
    if (this._bound) return;
    this._bound = true;

    if (this.modeList) {
      const pickFromEvent = (e: Event): LobbyGameMode | 'guided' | null => {
        const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-front-mode]');
        if (!btn || btn.hidden) return null;
        const mode = btn.dataset.frontMode;
        if (mode === 'guided' || isLobbyGameMode(mode)) return mode;
        return null;
      };
      const preview = (e: Event) => {
        const mode = pickFromEvent(e);
        if (mode) this.setSelectedMode(mode);
      };
      this.modeList.addEventListener(
        'pointerover',
        (e) => {
          if (!this._choosingFaction) preview(e);
        },
        listenerOptions(this)
      );
      this.briefPanel?.addEventListener(
        'pointerenter',
        () => {
          this._choosingFaction = false;
        },
        listenerOptions(this)
      );
      this.modeList.addEventListener('focusin', preview, listenerOptions(this));
      this.modeList.addEventListener(
        'click',
        (e: Event) => {
          const mode = pickFromEvent(e);
          if (!mode) return;
          if (mode === 'guided') this._chooseFaction();
          else {
            this.setSelectedMode(mode);
            this._cb.onOpenSetup(mode);
          }
        },
        listenerOptions(this)
      );
    }

    const navRoot = this.root?.querySelector<HTMLElement>('.fm-ml');
    navRoot?.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        const items = [...navRoot.querySelectorAll<HTMLButtonElement>('.fm-mr')].filter(
          (b) => !b.hidden && !b.disabled
        );
        const active = typeof document !== 'undefined' ? (document.activeElement as HTMLButtonElement | null) : null;
        const idx = items.indexOf(active as HTMLButtonElement);
        if (e.key === 'Enter' && active && items.includes(active)) {
          e.preventDefault();
          active.click();
          return;
        }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
        if (items.length === 0) return;
        e.preventDefault();
        let nextIdx = 0;
        if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = items.length - 1;
        else {
          const base = idx >= 0 ? idx : 0;
          const delta = e.key === 'ArrowDown' ? 1 : -1;
          nextIdx = (base + delta + items.length) % items.length;
        }
        const next = items[nextIdx];
        if (!next) return;
        next.focus?.();
        if (next === this.btnCampaign || next.id === 'btn-front-campaign') {
          this.setSelectedMode('campaign');
        } else {
          const nextMode = next.dataset?.frontMode;
          if (nextMode === 'guided' || isLobbyGameMode(nextMode)) {
            this.setSelectedMode(nextMode);
          }
        }
      },
      listenerOptions(this)
    );

    this.btnMatchSetup?.addEventListener(
      'click',
      () => {
        if (this._selectedMode === 'campaign') {
          void this.openCampaign(this.btnCampaign);
        } else if (this._selectedMode !== 'guided') {
          this._cb.onOpenSetup(this._selectedMode);
        }
      },
      listenerOptions(this)
    );
    this.root?.querySelector('#btn-front-start-tutorial')?.addEventListener(
      'click',
      () => {
        if (this._picker && this._selectedMode === 'guided') this._cb.onGuidedSkirmish(this._picker.faction);
      },
      listenerOptions(this)
    );

    this.btnHostOnline?.addEventListener(
      'click',
      () => {
        if (this._selectedMode !== 'guided' && this._selectedMode !== 'campaign') {
          this._cb.onHostOnline(this._selectedMode);
        }
      },
      listenerOptions(this)
    );

    this.btnOpenCampaignBrief?.addEventListener(
      'click',
      () => {
        void this.openCampaign(this.btnCampaign);
      },
      listenerOptions(this)
    );

    const previewCampaign = () => {
      if (!this._choosingFaction) this.setSelectedMode('campaign');
    };
    this.btnCampaign?.addEventListener('pointerover', previewCampaign, listenerOptions(this));
    this.btnCampaign?.addEventListener('pointerenter', previewCampaign, listenerOptions(this));
    this.btnCampaign?.addEventListener(
      'focus',
      () => {
        this.setSelectedMode('campaign');
      },
      listenerOptions(this)
    );
    this.btnCampaign?.addEventListener(
      'focusin',
      () => {
        this.setSelectedMode('campaign');
      },
      listenerOptions(this)
    );

    this.btnCampaign?.addEventListener(
      'click',
      () => {
        void this.openCampaign(this.btnCampaign);
      },
      listenerOptions(this)
    );

    this.btnMultiplayer?.addEventListener(
      'click',
      () => {
        this._cb.onOpenMultiplayer();
      },
      listenerOptions(this)
    );

    this.btnGuidedSkirmish?.addEventListener('click', () => this._chooseFaction(), listenerOptions(this));

    this.btnSettings?.addEventListener(
      'click',
      () => {
        this._cb.onOpenSettings();
      },
      listenerOptions(this)
    );
  }
}
