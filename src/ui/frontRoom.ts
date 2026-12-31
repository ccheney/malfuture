import { uiById } from './deferredDom.js';
import { listenerOptions } from './lifetime.js';
/**
 * Multiplayer Room Setup controller and formatting helpers (`src/ui/frontRoom.ts`).
 *
 * Drives the room variant of `#match-setup` when hosting or joining a multiplayer
 * room:
 * - 48 px Room Bar (`#mp-bar` / `#mp-live-bar`): room code + copy, invite link,
 *   connection status pill, Fast Link badge, Public/Private listing, Host as
 *   Observer switch, Manual SDP disclosure, and Leave Room.
 * - Local callsign placement (`#mp-callsign-live`) inside the local player's own
 *   roster row (host or guest), with a hidden fallback dock (`#mp-callsign-live-dock`)
 *   when spectating or offline so the document never duplicates `#mp-callsign-live`.
 * - Lobby Comms (`#mp-chat-panel`) with safe DOM text rendering and source-language
 *   translation badges.
 * - Room footer (`#mp-ready-count`, `#btn-mp-ready`, `#btn-mp-launch`,
 *   `#mp-guest-wait-label`) and read-only enforcement for guests.
 */

import { reserveButtonLabels, setToggleLabel } from './domUtils.js';
import { getTeamColor } from '../assets/palette.js';
import type { NetSystemChatEvent } from '../game/simTextKeys.js';
import { getContentLocale, t } from '../i18n/format.js';
import { formatNetSystemChat } from '../i18n/simFormat.js';
import { computeLobbyReadyState } from '../net/lobbyReady.js';
import type { LobbySlotConfig, MultiplayerChatEntry } from './dialogs.js';
import { bindRovingGroup, syncRovingTabindex } from './frontKeyboard.js';

/** `parent.replaceChildren(...nodes)`, except that `kept`, one of the nodes, never leaves the page. */
function replaceChildrenAround(parent: HTMLElement, kept: HTMLElement, nodes: Element[]): void {
  for (const child of Array.from(parent.children)) if (child !== kept) child.remove();
  const at = nodes.indexOf(kept);
  kept.before(...nodes.slice(0, at));
  kept.after(...nodes.slice(at + 1));
}

export interface RoomStatusFormatInput {
  isHost: boolean;
  peerCount: number;
  humanCount: number;
  maxSlots: number;
  rttMs: number;
  connectionPhase: string;
  trackerConnectedCount?: number;
  trackerTotalCount?: number;
}

export interface RoomStatusDisplay {
  text: string;
  isPending: boolean;
}

/** Formats `#mp-status-pill` text in uppercase matching `HOSTING · 4/6 · 38MS`. */
export function formatRoomStatusPill(opts: RoomStatusFormatInput): RoomStatusDisplay {
  const peerCount = Math.max(0, Number(opts.peerCount) || 0);
  const humanCount = Math.max(0, Number(opts.humanCount) || 0);
  const maxSlots = Math.max(1, Number(opts.maxSlots) || 2);
  const rttMs = Math.max(0, Math.round(Number(opts.rttMs) || 0));
  const phase = String(opts.connectionPhase || '');
  const trackerTotal = Math.max(0, Number(opts.trackerTotalCount) || 0);
  const trackerConnected = Math.max(0, Number(opts.trackerConnectedCount) || 0);
  const trackerPart =
    trackerTotal > 0
      ? t(
          'uiFront.room.status.trackerPart',
          { connected: trackerConnected, total: trackerTotal },
          ` · LOBBY LINKS ${trackerConnected}/${trackerTotal}`
        )
      : '';
  const pingPart = rttMs > 0 ? t('uiFront.room.status.pingPart', { ms: rttMs }, ` · ${rttMs}MS`) : '';
  const slots = `${humanCount}/${maxSlots}`;

  if (peerCount > 0 || phase === 'connected') {
    return {
      text: t(
        'uiFront.room.status.connected',
        { slots, ping: pingPart, tracker: trackerPart },
        `CONNECTED · ${slots}${pingPart}${trackerPart}`
      ),
      isPending: false,
    };
  }

  if (opts.isHost) {
    if (phase === 'negotiating') {
      return {
        text: t(
          'uiFront.room.status.linkingHost',
          { slots, tracker: trackerPart },
          `LINKING PLAYERS · ${slots}${trackerPart}`
        ),
        isPending: true,
      };
    }
    if (trackerTotal > 0 && trackerConnected === 0) {
      return {
        text: t(
          'uiFront.room.status.findingLobbyHost',
          { slots, tracker: trackerPart },
          `FINDING LOBBY · ${slots}${trackerPart}`
        ),
        isPending: true,
      };
    }
    return {
      text: t(
        'uiFront.room.status.hosting',
        { slots, ping: pingPart, tracker: trackerPart },
        `HOSTING · ${slots}${pingPart}${trackerPart}`
      ),
      isPending: false,
    };
  }
  if (phase === 'reconnecting') {
    return {
      text: t('uiFront.room.status.reconnecting', { tracker: trackerPart }, `RECONNECTING…${trackerPart}`),
      isPending: true,
    };
  }
  if (phase === 'negotiating') {
    return {
      text: t('uiFront.room.status.linkingGuest', { tracker: trackerPart }, `LINKING PLAYERS…${trackerPart}`),
      isPending: true,
    };
  }
  if (trackerTotal > 0 && trackerConnected === 0) {
    return {
      text: t('uiFront.room.status.findingLobbyGuest', { tracker: trackerPart }, `FINDING LOBBY…${trackerPart}`),
      isPending: true,
    };
  }
  return {
    text: t('uiFront.room.status.findingHost', { tracker: trackerPart }, `FINDING HOST…${trackerPart}`),
    isPending: true,
  };
}

/** Formats `#mp-snap-badge` text and active flag. */
export function formatFastLinkBadge(opts: { snapNegotiated?: boolean; dataChannelOpenMs?: number | null }): {
  text: string;
  active: boolean;
} {
  const active = Boolean(opts.snapNegotiated);
  const snapLabel = active
    ? t('uiFront.room.fastLinkOn', undefined, 'FAST LINK: ON')
    : t('uiFront.room.fastLinkOff', undefined, 'FAST LINK: OFF');
  const dcPart =
    typeof opts.dataChannelOpenMs === 'number' && Number.isFinite(opts.dataChannelOpenMs)
      ? t(
          'uiFront.room.fastLinkOpenMs',
          { ms: Math.round(opts.dataChannelOpenMs) },
          ` · OPEN ${Math.round(opts.dataChannelOpenMs)}MS`
        )
      : '';
  return { text: `${snapLabel}${dcPart}`, active };
}

export interface RoomReadySummary {
  readyCount: number;
  totalHumans: number;
  allReady: boolean;
  label: string;
}

/**
 * Computes ready counts across human slots for footer readout and Launch gating.
 * The rule itself lives in `computeLobbyReadyState`, which WebMCP `get_lobby_status` shares.
 */
export function computeRoomReadySummary(
  slots: readonly Pick<LobbySlotConfig, 'type' | 'ready'>[],
  gameMode?: string
): RoomReadySummary {
  const { readyCount, totalHumans, allReady } = computeLobbyReadyState(slots, gameMode);
  const label =
    totalHumans === 0
      ? allReady
        ? t('uiFront.room.readyAiOnly', undefined, 'AI ONLY · READY')
        : t('uiFront.room.readyCount', { ready: 0, total: 0 }, '0 / 0 READY')
      : t('uiFront.room.readyCount', { ready: readyCount, total: totalHumans }, `${readyCount} / ${totalHumans} READY`);
  return { readyCount, totalHumans, allReady, label };
}

/** Updates a button's `.mp-btn-label` child when present, preserving icon children. */
export function setButtonLabel(btn: HTMLElement | null, label: string): void {
  if (!btn) return;
  const span = btn.querySelector?.('.mp-btn-label') as HTMLElement | null;
  if (span) {
    span.textContent = label;
  } else {
    btn.textContent = label;
  }
}

export function getButtonLabel(btn: HTMLElement | null): string {
  if (!btn) return '';
  const span = btn.querySelector?.('.mp-btn-label') as HTMLElement | null;
  return (span ? span.textContent : btn.textContent) || '';
}

/** Renders a chat line's DOM children from untrusted text fields without HTML parsing. */
export function renderRoomChatLineContent(line: HTMLElement | null, showTranslatedGlobal: boolean): void {
  if (!line || line.classList?.contains('is-system')) return;
  const doc = line.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;

  const senderName = line.dataset?.senderName || t('uiFront.common.commander', undefined, 'Commander');
  const orig = line.dataset?.originalText || '';
  const trans = line.dataset?.translatedText || '';
  const lang = line.dataset?.sourceLang || '';
  const hasTrans = Boolean(trans && trans !== orig);
  const override = line.dataset?.perMsgOverride || '';
  const showTrans = hasTrans && (override === 'translated' || (override !== 'original' && showTranslatedGlobal));

  line.replaceChildren();

  const sender = doc.createElement('b');
  sender.className = 'mp-chat-sender';
  sender.textContent = senderName;
  const colorHex = line.dataset?.senderColor || '';
  if (colorHex && sender.style) {
    sender.style.color = colorHex;
  }

  const body = doc.createElement('span');
  body.className = 'mp-chat-text';
  body.textContent = showTrans ? trans : orig;

  line.append(sender, body);

  if (hasTrans) {
    const langLabel = lang ? lang.toUpperCase() : t('uiFront.room.chat.autoLang', undefined, 'AUTO');
    const targetLang = getContentLocale().toUpperCase();
    const badge = doc.createElement('button') as HTMLButtonElement;
    badge.type = 'button';
    badge.className = 'mp-chat-trans-pill nm';
    badge.textContent = showTrans
      ? t('uiFront.room.chat.pillTranslated', { src: langLabel, dst: targetLang }, `${langLabel} → ${targetLang}`)
      : t('uiFront.room.chat.pillOriginal', { src: langLabel }, `${langLabel} · ORIG`);
    badge.title = showTrans
      ? t(
          'uiFront.room.chat.titleTranslated',
          { src: langLabel },
          `Translated from ${langLabel} · Click to show original`
        )
      : t('uiFront.room.chat.titleOriginal', { src: langLabel }, `Original (${langLabel}) · Click to show translation`);
    badge.setAttribute('aria-pressed', String(showTrans));
    badge.addEventListener('click', (ev: Event) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (line.dataset) {
        line.dataset.perMsgOverride = showTrans ? 'original' : 'translated';
      }
      renderRoomChatLineContent(line, showTranslatedGlobal);
    });
    line.appendChild(badge);
  }
}

export interface FrontRoomCallbacks {
  getRoomCode: () => string;
  getInviteUrl: (roomCode?: string) => string;
  getPublicMode: () => boolean;
  onTogglePublicLobby: () => void;
  onToggleSpectatorHost: () => void;
  onToggleAgents?: () => void;
  onToggleSdpDrawer: () => void;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => void;
  onToggleChatTranslation: (showTranslated: boolean) => void;
  onToggleReady: () => void;
  onLaunchMatch: () => void;
  onUiClick?: () => void;
}

export interface SyncRoomChromeOptions {
  isOnline: boolean;
  isHost: boolean;
  isGuest: boolean;
  roomCode: string;
  humanCount: number;
  maxSlots: number;
  peerCount: number;
  rttMs: number;
  connectionPhase: string;
  trackerConnectedCount?: number;
  trackerTotalCount?: number;
  snapNegotiated?: boolean;
  dataChannelOpenMs?: number | null;
  publicMode: boolean;
  publicListed: boolean;
  isSpectatorHost: boolean;
  allowAgents?: boolean;
  slots: readonly LobbySlotConfig[];
  localTeam: number;
  /** Lobby game mode; Tactical Gauntlet cannot launch without a human commander. */
  gameMode?: string;
}

export class FrontRoomController {
  matchSetup: HTMLElement | null;
  mpBar: HTMLElement | null;
  mpLiveBar: HTMLElement | null;
  mpBarDivider: HTMLElement | null;
  mpRoomCodeBadge: HTMLElement | null;
  btnMpCopyCode: HTMLButtonElement | null;
  btnMpCopyLink: HTMLButtonElement | null;
  mpStatusPill: HTMLElement | null;
  mpSnapBadge: HTMLElement | null;
  mpWebMcpBadge: HTMLElement | null;
  mpPublicGroup: HTMLElement | null;
  btnMpPublicToggle: HTMLButtonElement | null;
  btnMpPrivateToggle: HTMLButtonElement | null;
  mpSpectatorHostLabel: HTMLElement | null;
  btnMpSpectatorHost: HTMLButtonElement | null;
  btnMpAgents: HTMLButtonElement | null;
  btnMpSdpToggleLive: HTMLButtonElement | null;
  btnMpLeave: HTMLButtonElement | null;
  mpCallsignLiveDock: HTMLElement | null;
  mpCallsignLiveInput: HTMLInputElement | null;
  rosterCol: HTMLElement | null;
  rosterCommsTabs: HTMLElement | null;
  tabRoster: HTMLButtonElement | null;
  tabComms: HTMLButtonElement | null;
  mpChatPanel: HTMLElement | null;
  mpChatLog: HTMLElement | null;
  mpChatInput: HTMLInputElement | null;
  btnMpChatSend: HTMLButtonElement | null;
  btnMpChatTranslate: HTMLButtonElement | null;
  mpReadyCount: HTMLElement | null;
  mpGuestWaitLabel: HTMLElement | null;
  btnMpReady: HTMLButtonElement | null;
  btnMpLaunch: HTMLButtonElement | null;

  showTranslated = true;

  private _cb: FrontRoomCallbacks;
  private _bound = false;
  private _copyTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();
  private _typingCell: HTMLElement | null = null;

  constructor(callbacks: FrontRoomCallbacks) {
    this._cb = callbacks;
    const byId = (id: string): HTMLElement | null => (typeof document !== 'undefined' ? uiById(id) : null);

    this.matchSetup = byId('match-setup');
    this.mpBar = byId('mp-bar');
    this.mpLiveBar = byId('mp-live-bar');
    this.mpBarDivider = byId('mp-bar-divider');
    this.mpRoomCodeBadge = byId('mp-room-code-badge');
    this.btnMpCopyCode = byId('btn-mp-copy-code') as HTMLButtonElement | null;
    this.btnMpCopyLink = byId('btn-mp-copy-link') as HTMLButtonElement | null;
    this.mpStatusPill = byId('mp-status-pill');
    this.mpSnapBadge = byId('mp-snap-badge');
    this.mpWebMcpBadge = byId('mp-webmcp-badge');
    this.mpPublicGroup = byId('mp-public-group');
    this.btnMpPublicToggle = byId('btn-mp-public-toggle') as HTMLButtonElement | null;
    this.btnMpPrivateToggle = byId('btn-mp-private-toggle') as HTMLButtonElement | null;
    this.mpSpectatorHostLabel = byId('mp-spectator-host-label');
    this.btnMpAgents = byId('btn-mp-agents') as HTMLButtonElement | null;
    this.btnMpSpectatorHost = byId('btn-mp-spectator-host') as HTMLButtonElement | null;
    this.btnMpSdpToggleLive = byId('btn-mp-sdp-toggle-live') as HTMLButtonElement | null;
    this.btnMpLeave = byId('btn-mp-leave') as HTMLButtonElement | null;
    this.mpCallsignLiveDock = byId('mp-callsign-live-dock');
    this.mpCallsignLiveInput = byId('mp-callsign-live') as HTMLInputElement | null;
    this.rosterCol = byId('lobby-col-roster');
    this.rosterCommsTabs = byId('lobby-roster-comms-tabs');
    this.tabRoster = byId('tab-lobby-roster') as HTMLButtonElement | null;
    this.tabComms = byId('tab-lobby-comms') as HTMLButtonElement | null;
    this.mpChatPanel = byId('mp-chat-panel');
    this.mpChatLog = byId('mp-chat-log');
    this.mpChatInput = byId('mp-chat-input') as HTMLInputElement | null;
    this.btnMpChatSend = byId('btn-mp-chat-send') as HTMLButtonElement | null;
    this.btnMpChatTranslate = byId('btn-mp-chat-translate') as HTMLButtonElement | null;
    this.mpReadyCount = byId('mp-ready-count');
    this.mpGuestWaitLabel = byId('mp-guest-wait-label');
    this.btnMpReady = byId('btn-mp-ready') as HTMLButtonElement | null;
    this.btnMpLaunch = byId('btn-mp-launch') as HTMLButtonElement | null;

    const copied = t('uiFront.common.copiedCheck', undefined, 'COPIED ✓');
    for (const btn of [this.btnMpCopyCode, this.btnMpCopyLink]) {
      if (btn) reserveButtonLabels(btn.querySelector('.mp-btn-label') ?? btn, getButtonLabel(btn), copied);
    }
    if (!this.btnMpPrivateToggle) {
      reserveButtonLabels(
        this.btnMpPublicToggle,
        t('uiFront.room.publicListed', undefined, 'PUBLIC · LISTED'),
        t('uiFront.room.publicFull', undefined, 'PUBLIC · FULL'),
        t('uiFront.room.private', undefined, 'PRIVATE')
      );
    }

    this._bindEvents();
  }

  private _flashCopied(btn: HTMLButtonElement | null, fallbackOrig?: string): void {
    if (!btn) return;
    const prev = fallbackOrig || getButtonLabel(btn);
    setButtonLabel(btn, t('uiFront.common.copiedCheck', undefined, 'COPIED ✓'));
    const existing = this._copyTimers.get(btn);
    if (existing !== undefined) clearTimeout(existing);
    this._copyTimers.set(
      btn,
      setTimeout(() => {
        setButtonLabel(btn, prev);
      }, 1200)
    );
  }

  private _copyText(text: string, btn: HTMLButtonElement | null, fallbackOrig?: string): void {
    if (!text) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    this._flashCopied(btn, fallbackOrig);
  }

  private _bindEvents(): void {
    if (this._bound) return;
    this._bound = true;

    const copyRoomCode = () => {
      const code = this._cb.getRoomCode();
      if (!code) return;
      this._cb.onUiClick?.();
      this._copyText(code, this.btnMpCopyCode, t('uiFront.room.copyCode', undefined, 'COPY CODE'));
    };
    this.mpRoomCodeBadge?.addEventListener('click', copyRoomCode, listenerOptions(this));
    this.btnMpCopyCode?.addEventListener('click', copyRoomCode, listenerOptions(this));

    this.btnMpCopyLink?.addEventListener(
      'click',
      () => {
        const code = this._cb.getRoomCode();
        if (!code) return;
        const url = this._cb.getInviteUrl(code);
        this._cb.onUiClick?.();
        this._copyText(url, this.btnMpCopyLink, t('uiFront.room.copyInviteLink', undefined, 'COPY INVITE LINK'));
      },
      listenerOptions(this)
    );

    this.btnMpPublicToggle?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        if (this.btnMpPrivateToggle && this._cb.getPublicMode()) return;
        this._cb.onTogglePublicLobby();
      },
      listenerOptions(this)
    );

    this.btnMpPrivateToggle?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        if (!this._cb.getPublicMode()) return;
        this._cb.onTogglePublicLobby();
      },
      listenerOptions(this)
    );
    bindRovingGroup(this.mpPublicGroup, { itemSelector: 'button' }, listenerOptions(this));

    this.rosterCommsTabs?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const tab = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-roster-tab]');
        const panel =
          tab?.dataset?.rosterTab === 'comms' ? 'comms' : tab?.dataset?.rosterTab === 'roster' ? 'roster' : null;
        if (!panel) return;
        this.setCompactPanel(panel);
        this._cb.onUiClick?.();
      },
      listenerOptions(this)
    );
    bindRovingGroup(
      this.rosterCommsTabs,
      {
        itemSelector: '[data-roster-tab]',
        onActivate: (el) => {
          const panel = el.dataset?.rosterTab === 'comms' ? 'comms' : 'roster';
          this.setCompactPanel(panel);
          this._cb.onUiClick?.();
        },
      },
      listenerOptions(this)
    );

    this.btnMpAgents?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onToggleAgents?.();
      },
      listenerOptions(this)
    );
    this.btnMpSpectatorHost?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onToggleSpectatorHost();
      },
      listenerOptions(this)
    );

    this.btnMpSdpToggleLive?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onToggleSdpDrawer();
      },
      listenerOptions(this)
    );

    this.btnMpLeave?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onLeaveRoom();
      },
      listenerOptions(this)
    );

    const submitChat = (): void => {
      const text = (this.mpChatInput?.value || '').trim();
      if (!text || !this.mpChatInput) return;
      this.mpChatInput.value = '';
      this._cb.onSendChat(text);
    };

    this.btnMpChatSend?.addEventListener('click', submitChat, listenerOptions(this));
    this.mpChatInput?.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitChat();
        }
      },
      listenerOptions(this)
    );

    this.btnMpChatTranslate?.addEventListener(
      'click',
      () => {
        this.showTranslated = !this.showTranslated;
        this._syncTranslateSwitch();
        this.refreshChatLines();
        this._cb.onToggleChatTranslation(this.showTranslated);
        this._cb.onUiClick?.();
      },
      listenerOptions(this)
    );

    this.btnMpReady?.addEventListener(
      'click',
      () => {
        this._cb.onUiClick?.();
        this._cb.onToggleReady();
      },
      listenerOptions(this)
    );

    this.btnMpLaunch?.addEventListener(
      'click',
      () => {
        if (this.btnMpLaunch?.disabled) return;
        this._cb.onUiClick?.();
        this._cb.onLaunchMatch();
      },
      listenerOptions(this)
    );
  }

  private _syncTranslateSwitch(): void {
    const btn = this.btnMpChatTranslate;
    if (!btn) return;
    btn.classList.toggle('on', this.showTranslated);
    btn.setAttribute('aria-checked', String(this.showTranslated));
    btn.setAttribute('aria-pressed', String(this.showTranslated));
    if (!btn.classList.contains('mp-sw')) {
      setToggleLabel(
        btn,
        this.showTranslated,
        t('uiFront.room.chat.translated', undefined, 'Translated'),
        t('uiFront.room.chat.original', undefined, 'Original')
      );
    }
  }

  setCompactPanel(panel: 'roster' | 'comms'): 'roster' | 'comms' {
    const next: 'roster' | 'comms' = panel === 'comms' ? 'comms' : 'roster';
    if (this.rosterCol?.dataset) {
      this.rosterCol.dataset.compactPanel = next;
    }
    if (this.rosterCommsTabs) {
      for (const tab of this.rosterCommsTabs.querySelectorAll<HTMLElement>('[data-roster-tab]')) {
        const sel = tab.dataset?.rosterTab === next;
        tab.classList.toggle('on', sel);
        tab.setAttribute('aria-selected', String(sel));
        tab.tabIndex = sel ? 0 : -1;
      }
    }
    return next;
  }

  setSdpExpanded(expanded: boolean): void {
    if (!this.btnMpSdpToggleLive) return;
    this.btnMpSdpToggleLive.setAttribute('aria-expanded', String(expanded));
    this.btnMpSdpToggleLive.classList.toggle('open', expanded);
  }

  /** Moves `#mp-callsign-live` into the hidden dock so the single element is never lost or duplicated. */
  parkCallsignInput(): void {
    const input = this.mpCallsignLiveInput;
    if (input && this.mpCallsignLiveDock && input.parentNode !== this.mpCallsignLiveDock) {
      this.mpCallsignLiveDock.appendChild(input);
    }
  }

  /**
   * Call before building new roster rows, and `finishRoster` after. A browser drops the focus and any
   * half-composed text of a field that is moved, so the callsign stays where it is while the player types.
   */
  startRoster(list: HTMLElement, hasLocalRow: boolean): void {
    const input = this.mpCallsignLiveInput;
    const cell = input?.parentElement;
    const typing = hasLocalRow && document.activeElement === input && cell?.parentElement?.parentElement === list;
    this._typingCell = typing ? cell : null;
    if (!typing) this.parkCallsignInput();
  }

  /** Shows the new rows. The cell being typed in keeps its place and the rest is swapped around it. */
  finishRoster(list: HTMLElement, rows: HTMLElement[], localRow: HTMLElement | undefined): void {
    const cell = this._typingCell;
    const row = cell?.parentElement;
    this._typingCell = null;
    if (!cell || !row || !localRow) {
      list.replaceChildren(...rows);
      return;
    }
    const newCell = localRow.querySelector('.lobby-slot-identity');
    const sub = cell.querySelector('.lobby-slot-sub');
    if (sub) sub.textContent = newCell?.textContent ?? '';
    row.className = localRow.className;
    row.dataset.slotIndex = localRow.dataset.slotIndex;
    row.style.setProperty('--pc', localRow.style.getPropertyValue('--pc'));
    replaceChildrenAround(
      row,
      cell,
      Array.from(localRow.children, (child) => (child === newCell ? cell : child))
    );
    replaceChildrenAround(
      list,
      row,
      rows.map((each) => (each === localRow ? row : each))
    );
  }

  /**
   * Places the shared `#mp-callsign-live` element inside the local player's roster row.
   * Returns `false` if no `#mp-callsign-live` element exists in the document.
   */
  placeLocalCallsignInput(idCell: HTMLElement, subText: string, slotName: string): boolean {
    const input = this.mpCallsignLiveInput;
    if (!input) return false;
    const doc = idCell.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return false;

    const sub = doc.createElement('small');
    sub.className = 'lobby-slot-sub';
    sub.textContent = subText;
    if (this._typingCell) {
      idCell.append(sub);
      return true;
    }
    input.classList.add('fc-cin');
    input.value = slotName || t('uiFront.common.commander', undefined, 'Commander');
    idCell.append(input, sub);
    return true;
  }

  setWebMcpStatus(opts: { enabled: boolean; available: boolean; source: string }): void {
    if (!this.mpWebMcpBadge) return;
    if (!opts.enabled) {
      this.mpWebMcpBadge.hidden = true;
      return;
    }
    this.mpWebMcpBadge.hidden = false;
    if (opts.available) {
      this.mpWebMcpBadge.textContent = t('uiFront.room.webmcpBadge', undefined, 'WEBMCP');
      this.mpWebMcpBadge.classList.add('is-fast');
      this.mpWebMcpBadge.title = t(
        'uiFront.room.webmcpActiveTitle',
        { source: opts.source },
        `WebMCP active (${opts.source}.modelContext) + window.__MALFUTURE__.agent`
      );
    } else {
      this.mpWebMcpBadge.textContent = t('uiFront.room.agentApiBadge', undefined, 'AGENT API');
      this.mpWebMcpBadge.classList.remove('is-fast');
      this.mpWebMcpBadge.title = t(
        'uiFront.room.webmcpFallbackTitle',
        undefined,
        'WebMCP unavailable (navigator.modelContext missing in this browser — enable Chrome WebMCP flag/origin trial). Fallback API active: window.__MALFUTURE__.agent'
      );
    }
  }

  syncRoomChrome(opts: SyncRoomChromeOptions): void {
    const { isOnline, isHost, isGuest } = opts;

    if (this.matchSetup?.dataset) {
      if (isOnline) {
        this.matchSetup.dataset.room = 'true';
      } else {
        delete this.matchSetup.dataset.room;
      }
    }

    if (this.mpBar) this.mpBar.hidden = !isOnline;
    if (this.mpLiveBar) this.mpLiveBar.hidden = !isOnline;
    if (this.mpBarDivider) this.mpBarDivider.hidden = !isOnline || !isHost;
    if (!isOnline && this.mpSnapBadge) this.mpSnapBadge.hidden = true;

    if (!isOnline) {
      this.parkCallsignInput();
      this.setCompactPanel('roster');
    }
    if (this.rosterCommsTabs) {
      this.rosterCommsTabs.hidden = !isOnline;
    }

    if (this.mpPublicGroup) this.mpPublicGroup.hidden = !isHost;
    if (this.btnMpPublicToggle) {
      this.btnMpPublicToggle.hidden = !isHost;
      if (isHost) {
        const isPub = Boolean(opts.publicMode);
        this.btnMpPublicToggle.classList.toggle('on', isPub);
        this.btnMpPublicToggle.classList.toggle('is-public', isPub);
        this.btnMpPublicToggle.setAttribute('aria-pressed', String(isPub));
        if (this.btnMpPrivateToggle) {
          setButtonLabel(this.btnMpPublicToggle, t('uiFront.room.publicBtn', undefined, 'PUBLIC'));
          this.btnMpPublicToggle.title = isPub
            ? opts.publicListed
              ? t('uiFront.room.publicListedTitle', undefined, 'Listed in Open Lobbies')
              : t(
                  'uiFront.room.publicFullTitle',
                  undefined,
                  'This room is full, so it no longer appears in the public list'
                )
            : t('uiFront.room.publicUnlistedTitle', undefined, 'List room in Open Lobbies');
          this.btnMpPrivateToggle.classList.toggle('on', !isPub);
          this.btnMpPrivateToggle.setAttribute('aria-pressed', String(!isPub));
        } else {
          this.btnMpPublicToggle.textContent = isPub
            ? opts.publicListed
              ? t('uiFront.room.publicListed', undefined, 'PUBLIC · LISTED')
              : t('uiFront.room.publicFull', undefined, 'PUBLIC · FULL')
            : t('uiFront.room.private', undefined, 'PRIVATE');
        }
        syncRovingTabindex(this.mpPublicGroup, 'button');
      }
    }

    if (this.btnMpAgents) {
      this.btnMpAgents.disabled = !isHost;
      this.btnMpAgents.classList.toggle('on', opts.allowAgents === true);
      this.btnMpAgents.classList.toggle('is-public', opts.allowAgents === true);
      this.btnMpAgents.setAttribute('aria-checked', String(opts.allowAgents === true));
    }
    if (this.mpSpectatorHostLabel) this.mpSpectatorHostLabel.hidden = !isHost;
    if (this.btnMpSpectatorHost) {
      this.btnMpSpectatorHost.hidden = !isHost;
      if (isHost) {
        const isSpec = Boolean(opts.isSpectatorHost);
        this.btnMpSpectatorHost.classList.toggle('on', isSpec);
        this.btnMpSpectatorHost.classList.toggle('is-public', isSpec);
        this.btnMpSpectatorHost.setAttribute('aria-checked', String(isSpec));
        this.btnMpSpectatorHost.setAttribute('aria-pressed', String(isSpec));
      }
    }

    if (isOnline) {
      const code = opts.roomCode || 'MALF-XXXX';
      setButtonLabel(this.mpRoomCodeBadge, code);

      if (this.mpStatusPill) {
        const statusDisp = formatRoomStatusPill({
          isHost,
          peerCount: opts.peerCount,
          humanCount: opts.humanCount,
          maxSlots: opts.maxSlots,
          rttMs: opts.rttMs,
          connectionPhase: opts.connectionPhase,
          trackerConnectedCount: opts.trackerConnectedCount,
          trackerTotalCount: opts.trackerTotalCount,
        });
        this.mpStatusPill.textContent = statusDisp.text;
        if (this.mpStatusPill.dataset) {
          this.mpStatusPill.dataset.phase = statusDisp.isPending ? 'pending' : 'live';
        }
      }

      if (this.mpSnapBadge) {
        const snap = formatFastLinkBadge({
          snapNegotiated: opts.snapNegotiated,
          dataChannelOpenMs: opts.dataChannelOpenMs,
        });
        this.mpSnapBadge.textContent = snap.text;
        this.mpSnapBadge.classList.toggle('is-fast', snap.active);
        this.mpSnapBadge.hidden = false;
      }
    }

    if (this.mpChatPanel) this.mpChatPanel.hidden = !isOnline;
    this._syncTranslateSwitch();

    const readySummary = computeRoomReadySummary(opts.slots, opts.gameMode);
    const mySlot = opts.localTeam >= 0 ? opts.slots[opts.localTeam] : null;
    const hasLocalSlot = Boolean(isOnline && mySlot && mySlot.type === 'human');

    if (this.mpReadyCount) {
      this.mpReadyCount.hidden = !isOnline;
      if (isOnline) {
        this.mpReadyCount.textContent = readySummary.label;
      }
    }

    if (this.btnMpReady) {
      this.btnMpReady.hidden = !hasLocalSlot;
      if (hasLocalSlot && mySlot) {
        const ready = Boolean(mySlot.ready);
        setToggleLabel(
          this.btnMpReady.querySelector('.mp-btn-label') ?? this.btnMpReady,
          ready,
          t('uiFront.room.ready', undefined, 'READY'),
          t('uiFront.room.readyUp', undefined, 'READY UP')
        );
        this.btnMpReady.classList.toggle('ok', ready);
        this.btnMpReady.classList.toggle('active', ready);
        this.btnMpReady.setAttribute('aria-pressed', String(ready));
      }
    }

    if (this.btnMpLaunch) {
      this.btnMpLaunch.hidden = !isHost;
      if (isHost) {
        this.btnMpLaunch.disabled = !readySummary.allReady;
        this.btnMpLaunch.title = readySummary.allReady
          ? readySummary.totalHumans === 0
            ? t('uiFront.room.launchAiOnlyTitle', undefined, 'Launch an AI-only match to observe')
            : t('uiFront.room.launchMatchTitle', undefined, 'Launch multiplayer match')
          : readySummary.totalHumans === 0
            ? opts.gameMode === 'tactical_gauntlet'
              ? t('uiFront.room.launchGauntletNeedHuman', undefined, 'Tactical Gauntlet needs a human commander')
              : t('uiFront.room.launchNeedTwo', undefined, 'Seat at least two commanders to launch')
            : t('uiFront.room.launchWaitReady', undefined, 'Waiting for the remaining players to ready up');
      }
    }

    if (this.mpGuestWaitLabel) {
      this.mpGuestWaitLabel.hidden = !isGuest;
    }
  }

  /**
   * Enforces read-only state on Rules, Starting Credits, and Mutators controls when a guest.
   */
  syncGuestReadonlyControls(
    isGuest: boolean,
    {
      rulePanels = [],
      creditsGroup = null,
      mutatorsHost = null,
    }: {
      rulePanels?: Array<HTMLElement | null>;
      creditsGroup?: HTMLElement | null;
      mutatorsHost?: HTMLElement | null;
    } = {}
  ): void {
    for (const panel of rulePanels) {
      if (!panel) continue;
      panel.classList.toggle('is-readonly', isGuest);
      for (const btn of panel.querySelectorAll<HTMLButtonElement>('.lobby-seg-btn')) {
        if (btn.dataset?.monolithRole) {
          btn.disabled = false;
          continue;
        }
        if (btn.dataset?.gauntletPlayers) {
          // Gauntlet 2P Co-op preserves its own solo/MP lock while locking for guests.
          if (isGuest) btn.disabled = true;
          continue;
        }
        btn.disabled = isGuest;
      }
    }

    if (creditsGroup) {
      for (const btn of creditsGroup.querySelectorAll<HTMLButtonElement>('[data-credits]')) {
        btn.disabled = isGuest;
      }
    }

    if (mutatorsHost) {
      const mutPanel = mutatorsHost.querySelector<HTMLElement>('.mutator-panel');
      mutPanel?.classList.toggle('is-readonly', isGuest);
      const relicsOn = mutatorsHost.querySelector<HTMLInputElement>('[data-mutator="relics"]')?.checked ?? true;
      for (const chk of mutatorsHost.querySelectorAll<HTMLInputElement>('.mutator-switch')) {
        chk.disabled = isGuest || (chk.dataset?.mutator === 'relicVictory' && !relicsOn);
      }
      for (const btn of mutatorsHost.querySelectorAll<HTMLButtonElement>('.mutator-seg-btn, [data-mutator-reset]')) {
        btn.disabled = isGuest;
      }
    }
  }

  clearChat(): void {
    this.mpChatLog?.replaceChildren?.();
    if (this.mpChatInput) this.mpChatInput.value = '';
  }

  appendChatMessage(msg: MultiplayerChatEntry | null | undefined, colorIndex?: number): HTMLDivElement | undefined {
    if (!this.mpChatLog || !msg) return undefined;
    const doc = this.mpChatLog.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return undefined;

    const line = doc.createElement('div') as HTMLDivElement;
    const isSystem = msg.scope === 'system' || !msg.senderName;
    line.className = `mp-chat-line${isSystem ? ' is-system' : ''}`;
    if (isSystem) {
      const sysText = formatNetSystemChat({
        text: msg.text || '',
        systemEvent: (msg as MultiplayerChatEntry & { systemEvent?: NetSystemChatEvent }).systemEvent,
      });
      line.textContent = t('uiFront.room.chat.systemLine', { text: sysText }, `[SYS] ${sysText}`);
    } else {
      if (line.dataset) {
        line.dataset.senderName = String(msg.senderName || t('uiFront.common.commander', undefined, 'Commander'));
        line.dataset.originalText = String(msg.originalText ?? msg.text ?? '');
        line.dataset.translatedText = String(msg.translatedText ?? '');
        line.dataset.sourceLang = String(msg.sourceLang ?? '');
        if (typeof colorIndex === 'number' && Number.isFinite(colorIndex) && colorIndex >= 0) {
          line.dataset.senderColor = getTeamColor(colorIndex).primaryHex;
        }
      }
      renderRoomChatLineContent(line, this.showTranslated);
    }
    this.mpChatLog.appendChild(line);
    while (this.mpChatLog.children.length > 80) {
      this.mpChatLog.firstElementChild?.remove();
    }
    this.mpChatLog.scrollTop = this.mpChatLog.scrollHeight;
    return line;
  }

  updateChatTranslation(
    line: HTMLElement | null | undefined,
    { translated, sourceLang }: { translated?: string; sourceLang?: string } = {}
  ): void {
    if (!line || !translated) return;
    if (line.dataset) {
      line.dataset.translatedText = String(translated);
      if (sourceLang) line.dataset.sourceLang = String(sourceLang);
    }
    renderRoomChatLineContent(line, this.showTranslated);
  }

  refreshChatLines(): void {
    if (!this.mpChatLog) return;
    for (const child of this.mpChatLog.children) {
      const el = child as HTMLElement;
      if (el.dataset) delete el.dataset.perMsgOverride;
      renderRoomChatLineContent(el, this.showTranslated);
    }
  }
}
