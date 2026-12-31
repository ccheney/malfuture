import { uiById } from './deferredDom.js';
import { listenerOptions } from './lifetime.js';
/**
 * Front-end Multiplayer view controller (`src/ui/frontMultiplayer.ts`).
 *
 * Drives `#front-multiplayer`: callsign, Quick Match with size selector, Host Private
 * Room, Join by Code, Manual Link disclosure toggle, and the Open Lobbies table with
 * live mode filtering. Rooms missing `gameMode` are treated as `skirmish`.
 */

import { reserveButtonLabels } from './domUtils.js';
import { MAPS } from '../game/config.js';
import { getLocalizedMapName, getLocalizedModeName } from '../i18n/catalogFormat.js';
import { t } from '../i18n/format.js';
import { bindRovingGroup, syncRovingTabindex } from './frontKeyboard.js';
import { FRONT_MENU_ACCENTS, getModeBrief, type LobbyGameMode } from './lobbyModeBriefs.js';
import type { OpenLobbyEntry } from './dialogs.js';

export type MpModeFilter = 'all' | LobbyGameMode;

export interface MpQuickMatchSizeOption {
  value: number;
  label: string;
}

export const FRONT_MP_QUICKMATCH_SIZES: readonly MpQuickMatchSizeOption[] = Object.freeze([
  { value: 0, label: 'ANY' },
  { value: 2, label: '2P' },
  { value: 3, label: '3P' },
  { value: 4, label: '4P' },
  { value: 6, label: '6P' },
]);

export interface MpModeFilterOption {
  id: MpModeFilter;
  label: string;
  accent: string;
}

export const FRONT_MP_MODE_FILTERS: readonly MpModeFilterOption[] = Object.freeze([
  { id: 'all', label: 'ALL', accent: '#e3ebf5' },
  { id: 'skirmish', label: 'SKIRMISH', accent: FRONT_MENU_ACCENTS.skirmish },
  { id: 'siege_protocol', label: 'SIEGE', accent: FRONT_MENU_ACCENTS.siege_protocol },
  { id: 'monolith_siege', label: 'MONOLITH', accent: FRONT_MENU_ACCENTS.monolith_siege },
  { id: 'superweapon_race', label: 'DOOMSDAY', accent: FRONT_MENU_ACCENTS.superweapon_race },
  { id: 'nomadic_mcv', label: 'NOMADIC', accent: FRONT_MENU_ACCENTS.nomadic_mcv },
  { id: 'tactical_gauntlet', label: 'GAUNTLET', accent: FRONT_MENU_ACCENTS.tactical_gauntlet },
]);

const VALID_LOBBY_MODES: ReadonlySet<string> = new Set([
  'skirmish',
  'siege_protocol',
  'monolith_siege',
  'superweapon_race',
  'nomadic_mcv',
  'tactical_gauntlet',
]);

/** Normalizes a room's `gameMode`, defaulting missing or unknown values to `skirmish`. */
export function normalizeLobbyGameMode(raw: unknown): LobbyGameMode {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (VALID_LOBBY_MODES.has(trimmed)) return trimmed as LobbyGameMode;
  }
  return 'skirmish';
}

/** Filters open lobby entries by mode; rooms without `gameMode` show under `skirmish`. */
export function filterOpenLobbiesByMode<T extends { gameMode?: unknown }>(
  rooms: readonly T[],
  filter: MpModeFilter
): T[] {
  if (filter === 'all') return [...rooms];
  return rooms.filter((r) => normalizeLobbyGameMode(r.gameMode) === filter);
}

/** Counts open lobbies per filter chip (`all` + each of the six modes). */
export function computeModeFilterCounts(rooms: readonly { gameMode?: unknown }[]): Record<MpModeFilter, number> {
  const counts: Record<MpModeFilter, number> = {
    all: rooms.length,
    skirmish: 0,
    siege_protocol: 0,
    monolith_siege: 0,
    superweapon_race: 0,
    nomadic_mcv: 0,
    tactical_gauntlet: 0,
  };
  for (const room of rooms) {
    const mode = normalizeLobbyGameMode(room.gameMode);
    counts[mode]++;
  }
  return counts;
}

/** Formats how long a lobby has been open (`<1M`, `3M`, `1H`, or `—`). */
export function formatLobbyAge(entry: { ageSec?: unknown; createdAt?: unknown }, nowMs = Date.now()): string {
  let ageSec: number | null = null;
  if (typeof entry.ageSec === 'number' && Number.isFinite(entry.ageSec)) {
    ageSec = Math.max(0, Math.floor(entry.ageSec));
  } else if (typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) && entry.createdAt > 0) {
    ageSec = Math.max(0, Math.floor((nowMs - entry.createdAt) / 1000));
  }
  if (ageSec === null) return '—';
  if (ageSec < 60) return t('uiFront.mp.ageUnderMin', undefined, '<1M');
  if (ageSec < 3600) {
    const mins = Math.floor(ageSec / 60);
    return t('uiFront.mp.ageMins', { n: mins }, `${mins}M`);
  }
  const hours = Math.floor(ageSec / 3600);
  return t('uiFront.mp.ageHours', { n: hours }, `${hours}H`);
}

export interface FormattedOpenLobbyRow {
  roomCode: string;
  hostName: string;
  mode: LobbyGameMode;
  modeName: string;
  accent: string;
  mapId: string;
  mapName: string;
  players: number;
  maxPlayers: number;
  slotsText: string;
  fillPct: number;
  ageText: string;
  ariaLabel: string;
}

/** Normalizes an `OpenLobbyEntry` into display fields for the Open Lobbies table. */
export function formatOpenLobbyRow(entry: OpenLobbyEntry, nowMs = Date.now()): FormattedOpenLobbyRow {
  const roomCode = String(entry.roomCode || entry.code || '');
  const defaultCallsign = t('uiFront.common.commander', undefined, 'Commander');
  const hostName = String(entry.hostName || defaultCallsign).trim() || defaultCallsign;
  const mode = normalizeLobbyGameMode(entry.gameMode);
  const modeName = getModeBrief(mode).name;
  const accent = FRONT_MENU_ACCENTS[mode];
  const mapId = typeof entry.mapId === 'string' ? entry.mapId : '';
  const mapName =
    (mapId && MAPS[mapId] ? getLocalizedMapName(mapId, MAPS[mapId].name) : '') ||
    (typeof entry.mapName === 'string' && entry.mapName) ||
    getLocalizedModeName('skirmish', 'Skirmish');
  const rawPlayers =
    typeof entry.players === 'number' && Number.isFinite(entry.players)
      ? entry.players
      : typeof entry.playerCount === 'number' && Number.isFinite(entry.playerCount)
        ? entry.playerCount
        : 1;
  const players = Math.max(0, Math.floor(rawPlayers));
  const maxPlayers =
    typeof entry.maxPlayers === 'number' && Number.isFinite(entry.maxPlayers) && entry.maxPlayers > 0
      ? Math.floor(entry.maxPlayers)
      : 2;
  const slotsText = `${players}/${maxPlayers}`;
  const fillPct = Math.max(0, Math.min(100, Math.round((players / Math.max(1, maxPlayers)) * 100)));
  const ageText = formatLobbyAge(entry, nowMs);
  return {
    roomCode,
    hostName,
    mode,
    modeName,
    accent,
    mapId,
    mapName,
    players,
    maxPlayers,
    slotsText,
    fillPct,
    ageText,
    ariaLabel: t('uiFront.mp.joinAria', { host: hostName, map: mapName }, `Join ${hostName} on ${mapName}`),
  };
}

export interface RenderOpenLobbiesOptions {
  loading?: boolean;
  error?: unknown;
  unavailable?: boolean;
  nowMs?: number;
}

export interface FrontMultiplayerCallbacks {
  onBack: () => void;
  onCommandMenu?: () => void;
  onQuickMatch: (callsign: string, desiredPlayers: number) => void | Promise<void>;
  onHostPrivate: (callsign: string) => void;
  onJoinByCode: (code: string, callsign: string) => void;
  onRefreshLobbies: () => void;
  onToggleManualLink: () => void;
  isSdpOpen?: (target?: HTMLElement | null) => boolean;
  onCloseSdp?: () => void;
  onUiClick?: () => void;
  renderMapThumbnail?: (mapId: string, canvas: HTMLCanvasElement) => void;
}

export class FrontMultiplayerController {
  root: HTMLElement | null;
  btnBack: HTMLButtonElement | null;
  callsignInput: HTMLInputElement | null;
  qmSizeGroup: HTMLElement | null;
  btnQuickMatch: HTMLButtonElement | null;
  btnHost: HTMLButtonElement | null;
  roomInput: HTMLInputElement | null;
  btnJoin: HTMLButtonElement | null;
  btnSdpToggle: HTMLButtonElement | null;
  openLobbiesPanel: HTMLElement | null;
  openLobbiesCount: HTMLElement | null;
  modeFiltersGroup: HTMLElement | null;
  btnRefreshLobbies: HTMLButtonElement | null;
  openLobbiesList: HTMLElement | null;

  private _cb: FrontMultiplayerCallbacks;
  private _quickMatchSize = 0;
  private _modeFilter: MpModeFilter = 'all';
  private _lastRooms: OpenLobbyEntry[] = [];
  private _lastOpts: RenderOpenLobbiesOptions = { loading: true };
  private _bound = false;

  constructor(callbacks: FrontMultiplayerCallbacks) {
    this._cb = callbacks;
    const byId = (id: string): HTMLElement | null => (typeof document !== 'undefined' ? uiById(id) : null);

    this.root = byId('front-multiplayer');
    this.btnBack = byId('btn-mp-back') as HTMLButtonElement | null;
    this.callsignInput = byId('mp-callsign') as HTMLInputElement | null;
    this.qmSizeGroup = byId('mp-qm-size');
    this.btnQuickMatch = byId('btn-mp-quickmatch') as HTMLButtonElement | null;
    reserveButtonLabels(
      this.btnQuickMatch,
      this.btnQuickMatch?.textContent ?? '',
      t('uiFront.mp.searching', undefined, 'SEARCHING…')
    );
    this.btnHost = byId('btn-mp-host') as HTMLButtonElement | null;
    this.roomInput = byId('mp-room-input') as HTMLInputElement | null;
    this.btnJoin = byId('btn-mp-join') as HTMLButtonElement | null;
    this.btnSdpToggle = byId('btn-mp-sdp-toggle') as HTMLButtonElement | null;
    this.openLobbiesPanel = byId('mp-open-lobbies');
    this.openLobbiesCount = byId('mp-open-lobbies-count');
    this.modeFiltersGroup = byId('mp-lobby-mode-filters');
    this.btnRefreshLobbies = byId('btn-mp-refresh-lobbies') as HTMLButtonElement | null;
    this.openLobbiesList = byId('mp-open-lobbies-list');

    this._renderQuickMatchSizes();
    this._renderModeFilterChips();
    this._bindEvents();
  }

  getCallsign(): string {
    const fallback = t('uiFront.common.commander', undefined, 'Commander');
    return (this.callsignInput?.value || fallback).trim() || fallback;
  }

  getQuickMatchSize(): number {
    return this._quickMatchSize;
  }

  setQuickMatchSize(size: number): void {
    const valid = FRONT_MP_QUICKMATCH_SIZES.some((o) => o.value === size) ? size : 0;
    this._quickMatchSize = valid;
    if (this.qmSizeGroup?.dataset) {
      this.qmSizeGroup.dataset.qmSize = String(valid);
    }
    this._syncQuickMatchSizeButtons();
  }

  getModeFilter(): MpModeFilter {
    return this._modeFilter;
  }

  setModeFilter(filter: MpModeFilter): void {
    const valid = FRONT_MP_MODE_FILTERS.some((f) => f.id === filter) ? filter : 'all';
    this._modeFilter = valid;
    this._syncModeFilterChips();
    this._renderLobbyRows();
  }

  setSdpExpanded(expanded: boolean): void {
    if (!this.btnSdpToggle) return;
    this.btnSdpToggle.setAttribute('aria-expanded', String(expanded));
    this.btnSdpToggle.classList.toggle('open', expanded);
  }

  renderOpenLobbies(rooms: OpenLobbyEntry[] = [], opts: RenderOpenLobbiesOptions = {}): void {
    this._lastRooms = Array.isArray(rooms) ? rooms : [];
    this._lastOpts = opts;
    this._syncModeFilterChips();
    this._renderLobbyRows();
  }

  private _renderQuickMatchSizes(): void {
    if (!this.qmSizeGroup || typeof document === 'undefined') return;
    const existing = [...this.qmSizeGroup.querySelectorAll<HTMLButtonElement>('[data-qm-size]')];
    if (existing.length === 0) {
      for (const opt of FRONT_MP_QUICKMATCH_SIZES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bt';
        btn.dataset.qmSize = String(opt.value);
        btn.textContent =
          opt.value === 0
            ? t('uiFront.mp.sizeAny', undefined, 'ANY')
            : t('uiFront.common.playerCountShort', { count: opt.value }, opt.label);
        this.qmSizeGroup.appendChild(btn);
      }
    }
    this._syncQuickMatchSizeButtons();
  }

  private _syncQuickMatchSizeButtons(): void {
    if (!this.qmSizeGroup) return;
    for (const btn of this.qmSizeGroup.querySelectorAll<HTMLElement>('[data-qm-size]')) {
      const active = Number(btn.dataset.qmSize) === this._quickMatchSize;
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.tabIndex = active ? 0 : -1;
    }
    syncRovingTabindex(this.qmSizeGroup, '[data-qm-size]');
  }

  private _renderModeFilterChips(): void {
    if (!this.modeFiltersGroup || typeof document === 'undefined') return;
    const existing = [...this.modeFiltersGroup.querySelectorAll<HTMLButtonElement>('[data-mode-filter]')];
    if (existing.length === 0) {
      for (const opt of FRONT_MP_MODE_FILTERS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mp-fc';
        btn.dataset.modeFilter = opt.id;
        btn.style.setProperty('--a', opt.accent);

        const dot = document.createElement('i');
        dot.setAttribute('aria-hidden', 'true');

        const label = document.createElement('span');
        label.className = 'mp-fc-label';
        label.textContent = t(`uiFront.mp.filter.${opt.id}`, undefined, opt.label);

        const countEl = document.createElement('span');
        countEl.className = 'nm mp-fc-count';
        countEl.textContent = '0';

        btn.append(dot, label, countEl);
        this.modeFiltersGroup.appendChild(btn);
      }
    }
    this._syncModeFilterChips();
  }

  private _syncModeFilterChips(): void {
    const counts = computeModeFilterCounts(this._lastRooms);
    if (this.openLobbiesCount) {
      this.openLobbiesCount.textContent = String(this._lastRooms.length);
    }
    if (!this.modeFiltersGroup) return;
    for (const btn of this.modeFiltersGroup.querySelectorAll<HTMLElement>('[data-mode-filter]')) {
      const id = (btn.dataset.modeFilter || 'all') as MpModeFilter;
      const active = id === this._modeFilter;
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.tabIndex = active ? 0 : -1;
      const countEl = btn.querySelector('.mp-fc-count');
      if (countEl) {
        countEl.textContent = String(counts[id] ?? 0);
      }
    }
    syncRovingTabindex(this.modeFiltersGroup, '[data-mode-filter]');
  }

  private _renderLobbyRows(): void {
    if (!this.openLobbiesList || typeof document === 'undefined') return;
    const { loading = false, error = null, unavailable = false, nowMs } = this._lastOpts;
    this.openLobbiesList.replaceChildren();

    const makeEmpty = (text: string): void => {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.textContent = text;
      this.openLobbiesList?.appendChild(empty);
    };

    if (loading) {
      makeEmpty(t('uiFront.mp.emptyLoading', undefined, 'CHECKING OPEN LOBBIES…'));
      return;
    }

    if (unavailable || error) {
      makeEmpty(t('uiFront.mp.emptyOffline', undefined, 'MATCHMAKING OFFLINE · HOST A PRIVATE ROOM OR JOIN BY CODE'));
      return;
    }

    if (this._lastRooms.length === 0) {
      makeEmpty(t('uiFront.mp.emptyNone', undefined, 'NO OPEN LOBBIES YET · SELECT QUICK MATCH TO HOST ONE'));
      return;
    }

    const filtered = filterOpenLobbiesByMode(this._lastRooms, this._modeFilter);
    if (filtered.length === 0) {
      makeEmpty(t('uiFront.mp.emptyMode', undefined, 'NO OPEN LOBBIES FOR THIS MODE'));
      return;
    }

    for (const entry of filtered) {
      const rowData = formatOpenLobbyRow(entry, nowMs);
      const row = document.createElement('div');
      row.className = 'mp-lt mp-ltr';
      row.dataset.roomCode = rowData.roomCode;
      row.dataset.gameMode = rowData.mode;

      const thumb = document.createElement('div');
      thumb.className = 'mp-lobby-thumb';
      if (rowData.mapId && MAPS[rowData.mapId]) {
        const canvas = document.createElement('canvas');
        canvas.width = 52;
        canvas.height = 52;
        canvas.setAttribute('aria-hidden', 'true');
        thumb.appendChild(canvas);
        this._cb.renderMapThumbnail?.(rowData.mapId, canvas);
      }

      const hostEl = document.createElement('span');
      hostEl.className = 'mp-hn';
      hostEl.textContent = rowData.hostName;
      hostEl.title = rowData.hostName;

      const modeEl = document.createElement('span');
      modeEl.className = 'mp-md';
      modeEl.style.setProperty('--a', rowData.accent);
      const modeDot = document.createElement('i');
      modeDot.setAttribute('aria-hidden', 'true');
      const modeText = document.createElement('span');
      modeText.className = 'mp-md-name';
      modeText.textContent = rowData.modeName;
      modeEl.append(modeDot, modeText);

      const mapEl = document.createElement('span');
      mapEl.className = 'mp-mn2';
      mapEl.textContent = rowData.mapName;
      mapEl.title = rowData.mapName;

      const slotsWrap = document.createElement('span');
      slotsWrap.className = 'mp-slots';
      const slotsText = document.createElement('span');
      slotsText.className = 'nm mp-slots-num';
      slotsText.textContent = rowData.slotsText;
      const bar = document.createElement('span');
      bar.className = 'bar';
      const fill = document.createElement('i');
      fill.style.width = `${rowData.fillPct}%`;
      bar.appendChild(fill);
      slotsWrap.append(slotsText, bar);

      const ageEl = document.createElement('span');
      ageEl.className = 'nm mp-age';
      ageEl.textContent = rowData.ageText;

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'bt mp-row-join';
      joinBtn.textContent = t('uiFront.mp.joinBtn', undefined, 'JOIN');
      joinBtn.setAttribute('aria-label', rowData.ariaLabel);
      joinBtn.addEventListener(
        'click',
        () => {
          this._cb.onUiClick?.();
          this._cb.onJoinByCode(rowData.roomCode, this.getCallsign());
        },
        listenerOptions(this)
      );

      row.append(thumb, hostEl, modeEl, mapEl, slotsWrap, ageEl, joinBtn);
      this.openLobbiesList.appendChild(row);
    }
  }

  private _bindEvents(): void {
    if (this._bound) return;
    this._bound = true;

    this.btnBack?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onBack();
      },
      listenerOptions(this)
    );

    this.root?.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this._cb.onUiClick?.();
          if (this._cb.isSdpOpen?.(e.target as HTMLElement | null)) {
            this._cb.onCloseSdp?.();
            this.btnSdpToggle?.focus?.();
            return;
          }
          if (this._cb.onCommandMenu) this._cb.onCommandMenu();
          else this._cb.onBack();
        }
      },
      listenerOptions(this)
    );

    this.qmSizeGroup?.addEventListener(
      'click',
      (e: Event) => {
        const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-qm-size]');
        if (!btn || btn.dataset.qmSize === undefined) return;
        this._cb.onUiClick?.();
        this.setQuickMatchSize(Number(btn.dataset.qmSize));
      },
      listenerOptions(this)
    );
    bindRovingGroup(this.qmSizeGroup, { itemSelector: '[data-qm-size]' }, listenerOptions(this));

    this.btnQuickMatch?.addEventListener(
      'click',
      async () => {
        const btn = this.btnQuickMatch;
        if (!btn || btn.disabled) return;
        this._cb.onUiClick?.();
        const prevLabel = btn.textContent;
        btn.disabled = true;
        btn.textContent = t('uiFront.mp.searching', undefined, 'SEARCHING…');
        try {
          await this._cb.onQuickMatch(this.getCallsign(), this._quickMatchSize);
        } finally {
          btn.disabled = false;
          btn.textContent = prevLabel;
        }
      },
      listenerOptions(this)
    );

    this.btnHost?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onHostPrivate(this.getCallsign());
      },
      listenerOptions(this)
    );

    this.btnJoin?.addEventListener(
      'click',
      () => {
        const rawCode = (this.roomInput?.value || '').trim().toUpperCase();
        if (!rawCode) {
          this.roomInput?.focus();
          return;
        }
        this._cb.onUiClick?.();
        this._cb.onJoinByCode(rawCode, this.getCallsign());
      },
      listenerOptions(this)
    );

    this.roomInput?.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.btnJoin?.click();
        }
      },
      listenerOptions(this)
    );

    this.btnSdpToggle?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onToggleManualLink();
      },
      listenerOptions(this)
    );

    this.modeFiltersGroup?.addEventListener(
      'click',
      (e: Event) => {
        const btn = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-mode-filter]');
        const mode = btn?.dataset?.modeFilter as MpModeFilter | undefined;
        if (!mode) return;
        this._cb.onUiClick?.();
        this.setModeFilter(mode);
      },
      listenerOptions(this)
    );
    bindRovingGroup(this.modeFiltersGroup, { itemSelector: '[data-mode-filter]' }, listenerOptions(this));

    this.btnRefreshLobbies?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onRefreshLobbies();
      },
      listenerOptions(this)
    );
  }
}
