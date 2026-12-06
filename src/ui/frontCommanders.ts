/**
 * Commanders column controller and roster helpers (`src/ui/frontCommanders.ts`).
 *
 * Drives `.fs-col-commanders` inside `#match-setup`: the 44 px header with accent
 * roster line, team/split/player-count/Gauntlet-coop selectors, 6-row non-scrolling
 * stepper roster (`#lobby-roster-list`), and solo faction brief (`#lobby-faction-brief`).
 */

import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_ORDER,
  FACTIONS,
  NOMAD_MAP_BY_ID,
  SIEGE_MAP_BY_ID,
  getSiegeCoopMultiplier,
} from '../game/config.js';
import type { FactionId, SiegeRole } from '../game/types.js';
import { bindRovingGroup, syncRovingTabindex } from './frontKeyboard.js';
import type { LobbyGameMode } from './lobbyModeBriefs.js';

export const COMMANDER_FACTION_ORDER = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn', 'random'] as const;

export const COMMANDER_FACTION_SHORT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  ironbloom: 'IRONBLOOM',
  glassbone: 'GLASSBONE',
  chitin: 'CHITIN',
  aurelia: 'AURELIA',
  rustborn: 'RUSTBORN',
  random: 'RANDOM',
});

export const COMMANDER_DIFFICULTY_SHORT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  easy: 'EASY',
  normal: 'NORMAL',
  hard: 'HARD',
  brutal: 'BRUTAL',
  unfair: 'INSANE',
});

export const MP_SLOT_STEPPER_VALUES = [
  'open',
  'ai:easy',
  'ai:normal',
  'ai:hard',
  'ai:brutal',
  'ai:unfair',
  'closed',
] as const;

export const MP_SLOT_STEPPER_LABELS: Readonly<Record<string, string>> = Object.freeze({
  open: 'OPEN',
  'ai:easy': 'EASY',
  'ai:normal': 'NORMAL',
  'ai:hard': 'HARD',
  'ai:brutal': 'BRUTAL',
  'ai:unfair': 'INSANE',
  closed: 'CLOSED',
});

export interface FactionBriefChip {
  label: string;
  accent: string;
}

export interface FactionBriefMeta {
  color: string;
  secondary: string;
  role: string;
  chips: readonly FactionBriefChip[];
}

export const FACTION_BRIEF_META: Readonly<Record<string, FactionBriefMeta>> = Object.freeze({
  ironbloom: {
    color: '#e25236',
    secondary: '#e8b339',
    role: 'HEAVY ARMOR & SIEGE',
    chips: [
      { label: '+15% HP', accent: 'ironbloom' },
      { label: '+5% FIREPOWER', accent: 'ironbloom' },
      { label: 'BLAST-PLATE DOCTRINE', accent: 'neutral' },
    ],
  },
  glassbone: {
    color: '#2b9bf0',
    secondary: '#f5c438',
    role: 'PRISM TECH & MOBILITY',
    chips: [
      { label: '+15% SPEED', accent: 'glassbone' },
      { label: '+20% HARVEST', accent: 'glassbone' },
      { label: 'EMP / PRISM RUNNERS', accent: 'neutral' },
    ],
  },
  chitin: {
    color: '#c842ff',
    secondary: '#9eff38',
    role: 'VITRIX BIO-SWARM',
    chips: [
      { label: '-15% COST · +28% BUILD', accent: 'chitin' },
      { label: '+25% HARVEST', accent: 'chitin' },
      { label: 'VITRIX IMMUNE · +6 HP/S', accent: 'viridian' },
    ],
  },
  aurelia: {
    color: '#dce8f5',
    secondary: '#f2c144',
    role: 'ORBITAL HOVER & AEGIS',
    chips: [
      { label: '+10% SPEED', accent: 'glassbone' },
      { label: '+15% SHIELDS & POWER', accent: 'neutral' },
      { label: 'VALKYRIE HOVER-LANCES', accent: 'viridian' },
    ],
  },
  rustborn: {
    color: '#d96326',
    secondary: '#f2a92c',
    role: 'SALVAGE CONVOY & SIEGE',
    chips: [
      { label: '-10% UNIT COST', accent: 'ironbloom' },
      { label: '+25% WRECK SALVAGE', accent: 'ironbloom' },
      { label: 'TOW-RIGS & BEHEMOTHS', accent: 'neutral' },
    ],
  },
  random: {
    color: '#2cf6ff',
    secondary: '#f5b93b',
    role: 'ADAPTIVE COMMAND',
    chips: [
      { label: '5 DOCTRINES', accent: 'neutral' },
      { label: 'BALANCED POOL', accent: 'glassbone' },
      { label: 'ASSIGNED AT DROP', accent: 'viridian' },
    ],
  },
});

export interface FactionBriefData {
  faction: string;
  color: string;
  name: string;
  role: string;
  chips: readonly FactionBriefChip[];
  desc: string;
  tooltip: string;
}

export function getFactionBriefData(rawFaction: string | undefined): FactionBriefData {
  const key = rawFaction && FACTION_BRIEF_META[rawFaction] ? rawFaction : 'ironbloom';
  const meta = FACTION_BRIEF_META[key];
  const fDef = FACTIONS[key as FactionId];
  const name = fDef ? fDef.name : 'Random Doctrine';
  const desc = fDef
    ? fDef.tagline
    : 'Assigns Ironbloom, Glassbone, Chitin, Aurelia, or Rustborn doctrine at orbital drop.';
  return {
    faction: key,
    color: meta.color,
    name,
    role: meta.role,
    chips: meta.chips,
    desc,
    tooltip: `${name}: ${desc}`,
  };
}

export function formatCommanderRosterLine(opts: {
  mode: LobbyGameMode;
  playerCount: number;
  defenderCount?: number;
  attackerCount?: number;
}): string {
  const n = Math.max(1, Math.floor(opts.playerCount) || 2);
  if (opts.mode === 'siege_protocol') {
    const mult = getSiegeCoopMultiplier(n);
    return `${n} ${n === 1 ? 'DEFENDER' : 'DEFENDERS'} · WAVES ×${mult.toFixed(2)}`;
  }
  if (opts.mode === 'monolith_siege') {
    const def = Math.max(1, opts.defenderCount ?? 1);
    const atk = Math.max(1, opts.attackerCount ?? Math.max(1, n - def));
    return `${def} ${def === 1 ? 'DEFENDER' : 'DEFENDERS'} vs ${atk} ${atk === 1 ? 'ATTACKER' : 'ATTACKERS'}`;
  }
  if (opts.mode === 'tactical_gauntlet') {
    return `${n >= 2 ? '2P CO-OP' : 'SOLO'} · STRIKE SQUAD`;
  }
  return `${n} COMMANDERS`;
}

export function getMapSupportedPlayerCounts(
  mapId: string,
  mode: LobbyGameMode,
  isProcedural: boolean
): readonly number[] | null {
  if (isProcedural) return null;
  if (mode === 'monolith_siege') {
    const meta = SIEGE_MAP_BY_ID[mapId];
    return meta?.supportedPlayers?.length ? meta.supportedPlayers : null;
  }
  if (mode === 'nomadic_mcv') {
    const meta = NOMAD_MAP_BY_ID[mapId];
    return meta?.supportedPlayers?.length ? meta.supportedPlayers : null;
  }
  return null;
}

export function stepCycle<T>(list: readonly T[], current: T, dir: -1 | 1): T {
  if (list.length === 0) return current;
  const idx = list.indexOf(current);
  const start = idx >= 0 ? idx : 0;
  return list[(start + dir + list.length) % list.length];
}

function setDataAttr(el: HTMLElement, camelKey: string, value: string): void {
  if (el.dataset) {
    el.dataset[camelKey] = value;
  }
}

function appendChevronIcon(doc: Document, btn: HTMLButtonElement, dir: -1 | 1): void {
  if (typeof doc.createElementNS === 'function') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', dir < 0 ? 'M10 3L5 8l5 5' : 'M6 3l5 5-5 5');
    svg.appendChild(path);
    btn.appendChild(svg);
    return;
  }
  btn.textContent = dir < 0 ? '‹' : '›';
}

export interface StepperOptions {
  control: 'faction' | 'team' | 'diff';
  valueText: string;
  prevLabel: string;
  nextLabel: string;
  title?: string;
  extraClass?: string;
  onStep: (dir: -1 | 1) => void;
}

export function buildStepper(doc: Document, opts: StepperOptions): HTMLElement {
  const wrap = doc.createElement('div');
  wrap.className = `fc-stp${opts.extraClass ? ` ${opts.extraClass}` : ''}`;
  setDataAttr(wrap, 'slotControl', opts.control);
  if (opts.title) wrap.title = opts.title;

  const prevBtn = doc.createElement('button') as HTMLButtonElement;
  prevBtn.type = 'button';
  prevBtn.className = 'fc-stp-btn';
  setDataAttr(prevBtn, 'step', '-1');
  prevBtn.setAttribute('aria-label', opts.prevLabel);
  appendChevronIcon(doc, prevBtn, -1);
  prevBtn.addEventListener('click', () => opts.onStep(-1));

  const valEl = doc.createElement('span');
  valEl.className = 'fc-stp-val';
  valEl.textContent = opts.valueText;

  const nextBtn = doc.createElement('button') as HTMLButtonElement;
  nextBtn.type = 'button';
  nextBtn.className = 'fc-stp-btn';
  setDataAttr(nextBtn, 'step', '1');
  nextBtn.setAttribute('aria-label', opts.nextLabel);
  appendChevronIcon(doc, nextBtn, 1);
  nextBtn.addEventListener('click', () => opts.onStep(1));

  wrap.append(prevBtn, valEl, nextBtn);
  return wrap;
}

export function buildFixedTeamLabel(
  doc: Document,
  text: string,
  opts: { title?: string; extraClass?: string } = {}
): HTMLElement {
  const el = doc.createElement('span');
  el.className = `fc-tx2${opts.extraClass ? ` ${opts.extraClass}` : ''}`;
  el.textContent = text;
  if (opts.title) el.title = opts.title;
  return el;
}

export function renderFactionBriefCard(container: HTMLElement | null, faction: string | undefined): void {
  if (!container) return;
  const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const data = getFactionBriefData(faction);
  container.style?.setProperty('--brief-accent', data.color);

  const head = doc.createElement('div');
  head.className = 'fc-fbh';
  const swatch = doc.createElement('i');
  swatch.className = `faction-swatch ${data.faction}`;
  swatch.setAttribute('aria-hidden', 'true');
  swatch.style.background = data.color;

  const nameEl = doc.createElement('b');
  nameEl.className = 'faction-brief-name';
  nameEl.textContent = data.name;

  const roleEl = doc.createElement('span');
  roleEl.className = 'lb faction-brief-role';
  roleEl.textContent = data.role;

  head.append(swatch, nameEl, roleEl);

  const chipsEl = doc.createElement('div');
  chipsEl.className = 'fc-fbc faction-brief-chips';
  for (const c of data.chips) {
    const chip = doc.createElement('span');
    chip.className = `fc-ch faction-brief-chip accent-${c.accent}`;
    chip.textContent = c.label;
    chipsEl.appendChild(chip);
  }

  const descEl = doc.createElement('p');
  descEl.className = 'faction-brief-desc';
  descEl.textContent = data.desc;

  container.replaceChildren(head, chipsEl, descEl);
}

export function formatShortFaction(faction: string | undefined): string {
  return COMMANDER_FACTION_SHORT_NAMES[faction || ''] || 'RANDOM';
}

export function formatShortDifficulty(diff: string | undefined): { label: string; title: string } {
  const key = (
    diff && AI_DIFFICULTIES[diff as keyof typeof AI_DIFFICULTIES] ? diff : 'normal'
  ) as keyof typeof AI_DIFFICULTIES;
  return {
    label: COMMANDER_DIFFICULTY_SHORT_NAMES[key] || 'NORMAL',
    title: AI_DIFFICULTIES[key]?.label || 'Normal',
  };
}

export function stepFaction(current: string | undefined, dir: -1 | 1): string {
  const cur = COMMANDER_FACTION_ORDER.includes(current as (typeof COMMANDER_FACTION_ORDER)[number])
    ? (current as (typeof COMMANDER_FACTION_ORDER)[number])
    : 'ironbloom';
  return stepCycle(COMMANDER_FACTION_ORDER, cur, dir);
}

export function stepAiDifficulty(current: string | undefined, dir: -1 | 1): string {
  const cur = AI_DIFFICULTY_ORDER.includes(current || '') ? (current as string) : 'normal';
  return stepCycle(AI_DIFFICULTY_ORDER, cur, dir);
}

export function stepMpSlotMode(
  slotType: string | undefined,
  aiDifficulty: string | undefined,
  dir: -1 | 1
): { type: 'open' | 'ai' | 'closed'; aiDifficulty?: string } {
  const curVal =
    slotType === 'ai'
      ? (`ai:${AI_DIFFICULTY_ORDER.includes(aiDifficulty || '') ? aiDifficulty : 'normal'}` as (typeof MP_SLOT_STEPPER_VALUES)[number])
      : slotType === 'closed'
        ? 'closed'
        : 'open';
  const nextVal = stepCycle(MP_SLOT_STEPPER_VALUES, curVal, dir);
  if (nextVal.startsWith('ai:')) {
    return { type: 'ai', aiDifficulty: nextVal.slice(3) };
  }
  return { type: nextVal === 'closed' ? 'closed' : 'open' };
}

export function getMpSlotModeDisplay(
  slotType: string | undefined,
  aiDifficulty: string | undefined
): { label: string; title: string } {
  if (slotType === 'ai') {
    const key = AI_DIFFICULTY_ORDER.includes(aiDifficulty || '') ? (aiDifficulty as string) : 'normal';
    const d = AI_DIFFICULTIES[key as keyof typeof AI_DIFFICULTIES];
    return {
      label: MP_SLOT_STEPPER_LABELS[`ai:${key}`] || 'NORMAL',
      title: `AI · ${d?.label || 'Normal'}`,
    };
  }
  if (slotType === 'closed') {
    return { label: 'CLOSED', title: 'Closed Slot' };
  }
  return { label: 'OPEN', title: 'Open Slot' };
}

export function getSoloRoleSubline(opts: {
  slotIndex: number;
  isHuman: boolean;
  isGauntlet: boolean;
  isAlly: boolean;
}): string {
  if (opts.slotIndex === 0) return 'YOU';
  if (opts.isGauntlet && opts.isHuman) return 'ALLY';
  return `${opts.isAlly ? 'ALLY' : 'RIVAL'}${opts.isHuman ? '' : ' · AI'}`;
}

export function getMpRoleSubline(opts: {
  isMe: boolean;
  isHostSlot: boolean;
  isSpectatorHost: boolean;
  isHumanPeer: boolean;
  slotType: string;
  isAlly: boolean;
}): string {
  if (opts.isMe) {
    return opts.isHostSlot ? (opts.isSpectatorHost ? 'YOU · HOST · OBSERVER' : 'YOU · HOST') : 'YOU';
  }
  if (opts.isHumanPeer) {
    return opts.isHostSlot ? `${opts.isAlly ? 'ALLY' : 'RIVAL'} · HOST` : opts.isAlly ? 'ALLY' : 'RIVAL';
  }
  if (opts.slotType === 'open') return 'OPEN SLOT';
  if (opts.slotType === 'closed') return 'CLOSED';
  return `${opts.isAlly ? 'ALLY' : 'RIVAL'} · AI`;
}

export function getMonolithRoleAtSlot(role: unknown): SiegeRole {
  return role === 'defender' ? 'defender' : 'attacker';
}

export interface FrontCommandersCallbacks {
  onSelectMapPlayerCount: (count: number) => void;
  onUiClick?: () => void;
}

export class FrontCommandersController {
  mapPlayerCountsEl: HTMLElement | null;
  rosterCountEl: HTMLElement | null;
  teamPresetsEl: HTMLElement | null;
  btnSwapSides: HTMLButtonElement | null;
  gauntletCoopEl: HTMLElement | null;
  rosterListEl: HTMLElement | null;
  factionBriefEl: HTMLElement | null;

  private _cb: FrontCommandersCallbacks;
  private _bound = false;

  constructor(callbacks: FrontCommandersCallbacks) {
    this._cb = callbacks;
    const byId = (id: string): HTMLElement | null =>
      typeof document !== 'undefined' ? document.getElementById(id) : null;

    this.mapPlayerCountsEl = byId('lobby-map-player-counts');
    this.rosterCountEl = byId('lobby-roster-count');
    this.teamPresetsEl = byId('lobby-team-presets');
    this.btnSwapSides = byId('btn-monolith-swap-sides') as HTMLButtonElement | null;
    this.gauntletCoopEl = byId('gauntlet-coop-group');
    this.rosterListEl = byId('lobby-roster-list');
    this.factionBriefEl = byId('lobby-faction-brief');

    this._bindEvents();
  }

  private _bindEvents(): void {
    if (this._bound || !this.mapPlayerCountsEl) return;
    this._bound = true;
    this.mapPlayerCountsEl.addEventListener('click', (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-map-players]');
      if (!btn || btn.disabled) return;
      const count = Number(btn.dataset.mapPlayers);
      if (!Number.isFinite(count) || count < 2) return;
      this._cb.onSelectMapPlayerCount(count);
      this._cb.onUiClick?.();
    });
    bindRovingGroup(this.mapPlayerCountsEl, { itemSelector: '[data-map-players]' });
  }

  syncHeaderControls(opts: {
    mode: LobbyGameMode;
    mapId: string;
    isProcedural: boolean;
    playerCount: number;
    defenderCount?: number;
    attackerCount?: number;
    isGuest: boolean;
    hasTeamPresets: boolean;
  }): void {
    if (this.rosterCountEl) {
      this.rosterCountEl.textContent = formatCommanderRosterLine({
        mode: opts.mode,
        playerCount: opts.playerCount,
        defenderCount: opts.defenderCount,
        attackerCount: opts.attackerCount,
      });
    }

    const supportedCounts = opts.isGuest ? null : getMapSupportedPlayerCounts(opts.mapId, opts.mode, opts.isProcedural);
    if (this.mapPlayerCountsEl) {
      this.mapPlayerCountsEl.replaceChildren();
      if (supportedCounts && supportedCounts.length > 0 && typeof document !== 'undefined') {
        this.mapPlayerCountsEl.hidden = false;
        for (const c of supportedCounts) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'bt lobby-preset-btn';
          setDataAttr(btn, 'mapPlayers', String(c));
          const active = c === opts.playerCount;
          btn.classList.toggle('active', active);
          btn.classList.toggle('on', active);
          btn.setAttribute('aria-pressed', String(active));
          btn.tabIndex = active ? 0 : -1;
          btn.textContent = `${c}P`;
          this.mapPlayerCountsEl.appendChild(btn);
        }
        syncRovingTabindex(this.mapPlayerCountsEl, '[data-map-players]');
      } else {
        this.mapPlayerCountsEl.hidden = true;
      }
    }

    if (this.teamPresetsEl) {
      const hidePresets =
        opts.mode === 'tactical_gauntlet' ||
        (opts.mode === 'nomadic_mcv' && Boolean(supportedCounts)) ||
        !opts.hasTeamPresets;
      this.teamPresetsEl.hidden = hidePresets;
    }

    if (this.btnSwapSides) {
      this.btnSwapSides.hidden = opts.mode !== 'monolith_siege' || opts.isGuest;
    }

    if (this.gauntletCoopEl) {
      this.gauntletCoopEl.hidden = opts.mode !== 'tactical_gauntlet';
    }
  }

  setRoomMode(isRoom: boolean): void {
    if (!this.rosterListEl) return;
    if (isRoom) {
      setDataAttr(this.rosterListEl, 'room', 'true');
    } else if (this.rosterListEl.dataset) {
      delete this.rosterListEl.dataset.room;
    }
  }
}
