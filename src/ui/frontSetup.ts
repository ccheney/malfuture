import { listenerOptions } from './lifetime.js';
/**
 * Match Setup frame, mode tabs, mode header, and Rules column (`src/ui/frontSetup.ts`).
 *
 * Drives `#match-setup` (`#skirmish-dialog` `'setup'` view): the 64 px top bar with
 * `MAIN MENU` back button and 6-mode tab strip (`#lobby-gamemode-toggle`), the 80 px
 * mode header with WIN/LOSE route chips from `getModeBrief`, the Rules/Mutators tabs
 * with live active-mutator badge, and chosen-value readouts for `MODE_SETTING_FIELDS`.
 */

import { formatCredits, t } from '../i18n/format.js';
import { EXPANSION_MUTATOR_DEFAULTS, type ExpansionMutators } from './expansionHud.js';
import { handleRovingTabKeydown, syncSelectedTabButton } from './domUtils.js';
import {
  FRONT_MENU_ACCENTS,
  FRONT_MENU_MODES,
  MODE_SETTING_FIELDS,
  getBriefOrLabel,
  getModeBrief,
  getModeSettingValue,
  type BriefRoute,
  type LobbyBriefContext,
  type LobbyGameMode,
  type ModeBrief,
  type ModeSettingField,
} from './lobbyModeBriefs.js';

export interface FrontSetupModeMeta {
  mode: LobbyGameMode;
  accent: string;
  rulesTabTitle: string;
  deployLabel: string;
}

export const FRONT_SETUP_MODE_META: Readonly<Record<LobbyGameMode, FrontSetupModeMeta>> = Object.freeze({
  skirmish: {
    mode: 'skirmish',
    accent: FRONT_MENU_ACCENTS.skirmish,
    rulesTabTitle: 'MATCH RULES',
    deployLabel: 'Deploy Skirmish',
  },
  siege_protocol: {
    mode: 'siege_protocol',
    accent: FRONT_MENU_ACCENTS.siege_protocol,
    rulesTabTitle: 'SIEGE RULES',
    deployLabel: 'Deploy Siege',
  },
  monolith_siege: {
    mode: 'monolith_siege',
    accent: FRONT_MENU_ACCENTS.monolith_siege,
    rulesTabTitle: 'MONOLITH RULES',
    deployLabel: 'Deploy Monolith Siege',
  },
  superweapon_race: {
    mode: 'superweapon_race',
    accent: FRONT_MENU_ACCENTS.superweapon_race,
    rulesTabTitle: 'DOOMSDAY RULES',
    deployLabel: 'Deploy Doomsday',
  },
  nomadic_mcv: {
    mode: 'nomadic_mcv',
    accent: FRONT_MENU_ACCENTS.nomadic_mcv,
    rulesTabTitle: 'NOMADIC RULES',
    deployLabel: 'Deploy Nomadic',
  },
  tactical_gauntlet: {
    mode: 'tactical_gauntlet',
    accent: FRONT_MENU_ACCENTS.tactical_gauntlet,
    rulesTabTitle: 'OPERATION',
    deployLabel: 'Deploy Operation',
  },
});

export function getSetupModeMeta(mode: LobbyGameMode): FrontSetupModeMeta {
  const base = FRONT_SETUP_MODE_META[mode] ?? FRONT_SETUP_MODE_META.skirmish;
  return {
    ...base,
    rulesTabTitle: t(`modes.${base.mode}.rulesTabTitle`, undefined, base.rulesTabTitle),
    deployLabel: t(`modes.${base.mode}.deployLabel`, undefined, base.deployLabel),
  };
}

const SETTING_VALUE_LABELS: Readonly<Record<ModeSettingField, Readonly<Record<string, string>>>> = Object.freeze({
  'siege-variant': {
    endless: 'ENDLESS SIEGE',
    holdout_15: 'HOLDOUT · 15 WAVES',
    holdout_20: 'HOLDOUT · 20 WAVES',
  },
  'siege-difficulty': {
    standard: 'STANDARD',
    hard: 'HARD',
    brutal: 'BRUTAL',
    nightmare: 'NIGHTMARE',
  },
  'siege-defeat': {
    essential: 'ESSENTIAL BASE',
    all_buildings: 'EVERY STRUCTURE',
  },
  'monolith-role': {
    defender: 'DEFENDER',
    attacker: 'ATTACKER',
  },
  'monolith-duration': {
    '900': '15M',
    '1200': '20M',
    '1500': '25M',
  },
  'monolith-tier': {
    standard: 'STANDARD',
    fortified: 'FORTIFIED',
  },
  'gauntlet-operation': {
    gauntlet_blackout: 'BLACKOUT',
    gauntlet_cryo_pass: 'CRYO PASS',
    gauntlet_causeway: 'CAUSEWAY',
  },
  'gauntlet-loadout': {
    combined_arms: 'COMBINED-ARMS',
    stealth_specops: 'STEALTH SPEC-OPS',
    heavy_breacher: 'HEAVY BREACHER',
  },
  'gauntlet-difficulty': {
    standard: 'STANDARD',
    hard: 'HARD',
    brutal: 'BRUTAL',
  },
  'gauntlet-players': {
    '1': 'SOLO 1P',
    '2': '2P CO-OP',
  },
  'doomsday-cap': {
    '1': '1',
    '2': '2',
    unlimited: 'UNLIMITED',
  },
  'doomsday-pace': {
    fast: 'FAST',
    overdrive: 'OVERDRIVE',
  },
  'doomsday-wonder': {
    '120': '120S',
    '150': '150S',
    '240': '240S',
  },
  'nomadic-depletion': {
    fast: 'FAST',
    extreme: 'EXTREME',
  },
  'nomadic-sudden-death': {
    on: 'ON',
    off: 'OFF',
  },
  'nomadic-cap': {
    '10': '10 (LEAN)',
    '14': '14 (STANDARD)',
    '20': '20 (EXPANDED)',
  },
});

export function formatModeSettingChosenLabel(field: ModeSettingField, value: string): string {
  const table = SETTING_VALUE_LABELS[field];
  if (table && value in table) {
    return t(`uiFront.setup.val.${field}.${value}`, undefined, table[value]);
  }
  return String(value || '').toUpperCase();
}

/**
 * Counts active mutators visible in `mode`, matching `_syncMutatorVisibility` rules.
 */
export function countActiveMutators(
  mode: LobbyGameMode,
  siegeVariant: string | undefined,
  mutators: Partial<ExpansionMutators> | Record<string, unknown> | null | undefined
): number {
  const m = { ...EXPANSION_MUTATOR_DEFAULTS, ...(mutators || {}) };
  const hideDiploAndSacred = mode === 'siege_protocol' || mode === 'monolith_siege' || mode === 'tactical_gauntlet';
  const hideRelicVictory =
    (mode === 'siege_protocol' && siegeVariant === 'endless') ||
    mode === 'monolith_siege' ||
    mode === 'tactical_gauntlet';
  const hideWonders = mode === 'monolith_siege' || mode === 'tactical_gauntlet';

  let count = 0;
  if (m.relics) count++;
  if (!hideRelicVictory && m.relics && m.relicVictory) count++;
  if (m.bridges) count++;
  if (!hideDiploAndSacred && m.sacredVictory) count++;
  if (!hideWonders && m.wonders) count++;
  if (m.sceneRules) count++;
  if (!hideDiploAndSacred && m.diplomacy) count++;
  if (m.exploredMap) count++;
  if (m.caches && m.caches !== 'off') count++;
  if (m.disasters && m.disasters !== 'off') count++;
  return count;
}

export interface FrontSetupCallbacks {
  onSelectMode: (mode: LobbyGameMode) => void;
  onUiClick?: () => void;
}

function normalizeSetupMode(raw: string | undefined): LobbyGameMode {
  if (
    raw === 'siege_protocol' ||
    raw === 'monolith_siege' ||
    raw === 'superweapon_race' ||
    raw === 'nomadic_mcv' ||
    raw === 'tactical_gauntlet'
  ) {
    return raw;
  }
  return 'skirmish';
}

export class FrontSetupController {
  root: HTMLElement | null;
  modeTablist: HTMLElement | null;
  modeBriefEl: HTMLElement | null;
  subtitleEl: HTMLElement | null;
  kindEl: HTMLElement | null;
  taglineEl: HTMLElement | null;
  winHost: HTMLElement | null;
  loseHost: HTMLElement | null;
  rulesTabsEl: HTMLElement | null;
  tabRulesBtn: HTMLElement | null;
  tabMutatorsBtn: HTMLElement | null;
  mutatorsCountEl: HTMLElement | null;
  setupPaneEl: HTMLElement | null;
  mutatorsPaneEl: HTMLElement | null;

  private _cb: FrontSetupCallbacks;
  private _bound = false;

  constructor(callbacks: FrontSetupCallbacks) {
    this._cb = callbacks;
    const byId = (id: string): HTMLElement | null =>
      typeof document !== 'undefined' ? document.getElementById(id) : null;

    this.root = byId('match-setup');
    this.modeTablist = byId('lobby-gamemode-toggle');
    this.modeBriefEl = byId('lobby-mode-brief');
    this.subtitleEl = byId('lobby-subtitle');
    this.kindEl = byId('lobby-mode-kind');
    this.taglineEl = byId('lobby-mode-tagline');
    this.winHost = byId('lobby-mode-brief-win');
    this.loseHost = byId('lobby-mode-brief-lose');
    this.rulesTabsEl = byId('lobby-left-tabs');
    this.tabRulesBtn = byId('tab-lobby-setup');
    this.tabMutatorsBtn = byId('tab-lobby-mutators');
    this.mutatorsCountEl = byId('lobby-mutators-count');
    this.setupPaneEl = byId('lobby-setup-pane');
    this.mutatorsPaneEl = byId('lobby-mutators-pane');

    this._ensureModeTabMarkup();
    this._bindEvents();
  }

  private _ensureModeTabMarkup(): void {
    if (!this.modeTablist || typeof document === 'undefined') return;
    const buttons = this.modeTablist.querySelectorAll<HTMLElement>('[data-game-mode]');
    for (const btn of buttons) {
      const mode = normalizeSetupMode(btn.dataset.gameMode);
      const meta = getSetupModeMeta(mode);
      const brief = getModeBrief(mode);
      btn.style?.setProperty('--a', meta.accent);
      if (!btn.querySelector('b') && typeof document.createElement === 'function') {
        const title = document.createElement('b');
        title.textContent = brief.name;
        const kind = document.createElement('small');
        kind.textContent = brief.kind;
        btn.replaceChildren(title, kind);
      }
    }
  }

  private _bindEvents(): void {
    if (this._bound || !this.modeTablist) return;
    this._bound = true;

    this.modeTablist.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        const tabs = [...(this.modeTablist?.querySelectorAll<HTMLElement>('[data-game-mode]') || [])];
        handleRovingTabKeydown(
          e,
          tabs,
          (nextTab) => {
            const mode = normalizeSetupMode(nextTab.dataset.gameMode);
            if (FRONT_MENU_MODES.includes(mode)) {
              this._cb.onSelectMode(mode);
              this._cb.onUiClick?.();
            }
          },
          { skipDisabled: true }
        );
      },
      listenerOptions(this)
    );
  }

  syncModeChrome(
    mode: LobbyGameMode,
    brief: ModeBrief,
    {
      isGuest = false,
      mutators,
      siegeVariant,
    }: {
      isGuest?: boolean;
      mutators?: Partial<ExpansionMutators> | Record<string, unknown> | null;
      siegeVariant?: string;
    } = {}
  ): void {
    const meta = getSetupModeMeta(mode);
    this.root?.style?.setProperty('--a', meta.accent);

    if (this.modeTablist) {
      for (const btn of this.modeTablist.querySelectorAll<HTMLElement>('[data-game-mode]')) {
        const btnMode = normalizeSetupMode(btn.dataset.gameMode);
        const btnMeta = getSetupModeMeta(btnMode);
        btn.style?.setProperty('--a', btnMeta.accent);
        syncSelectedTabButton(btn, btnMode === mode, isGuest);
      }
    }

    // Skirmish has only one adjustable rule. Use the rest of its pane
    // for the actual victory paths, retaining a single live source of text.
    const objectives = this.winHost?.parentElement;
    const destination = mode === 'skirmish' ? this.setupPaneEl : this.modeBriefEl;
    if (objectives?.id === 'setup-objectives' && destination && objectives.parentElement !== destination)
      destination.appendChild(objectives);
    this.syncModeHeader(brief);

    if (this.tabRulesBtn) {
      this.tabRulesBtn.textContent = meta.rulesTabTitle;
    }
    this.syncMutatorBadge(mode, siegeVariant, mutators);
  }

  syncModeHeader(brief: ModeBrief): void {
    if (this.subtitleEl) {
      this.subtitleEl.textContent = brief.name;
    }
    if (this.kindEl) {
      this.kindEl.textContent = brief.kind;
    }
    if (this.taglineEl) {
      this.taglineEl.textContent = brief.tagline;
      this.taglineEl.title = `${brief.kind}: ${brief.tagline}`;
    }
    if (typeof document === 'undefined') return;
    const orLabel = getBriefOrLabel();
    const fill = (host: HTMLElement | null, routes: BriefRoute[], isLose: boolean): void => {
      if (!host) return;
      host.replaceChildren(
        ...routes.map((route) => {
          const span = document.createElement('span');
          span.className = `mode-brief-route fs-rt${isLose ? ' ls' : ''}`;
          span.dataset.or = orLabel;
          span.textContent = route.text;
          span.title = route.detail;
          return span;
        })
      );
    };
    fill(this.winHost, brief.win, false);
    fill(this.loseHost, brief.lose, true);
  }

  syncLeftTab(activeTab: 'setup' | 'mutators'): void {
    const active = activeTab === 'mutators' ? 'mutators' : 'setup';
    if (this.rulesTabsEl) {
      for (const tab of this.rulesTabsEl.querySelectorAll<HTMLElement>('[role="tab"]')) {
        const sel = tab.dataset.leftTab === active;
        tab.classList.toggle('on', sel);
        tab.setAttribute('aria-selected', String(sel));
        tab.tabIndex = sel ? 0 : -1;
      }
    }
    if (this.setupPaneEl) this.setupPaneEl.hidden = active !== 'setup';
    if (this.mutatorsPaneEl) this.mutatorsPaneEl.hidden = active !== 'mutators';
  }

  syncMutatorBadge(
    mode: LobbyGameMode,
    siegeVariant: string | undefined,
    mutators: Partial<ExpansionMutators> | Record<string, unknown> | null | undefined
  ): void {
    if (!this.mutatorsCountEl) return;
    this.mutatorsCountEl.textContent = String(countActiveMutators(mode, siegeVariant, mutators));
  }

  syncRulesValues(mode: LobbyGameMode, ctx: LobbyBriefContext, startingCredits: number): void {
    if (typeof document === 'undefined') return;
    for (const field of MODE_SETTING_FIELDS[mode]) {
      const valEl = document.getElementById(`${field}-val`);
      if (!valEl) continue;
      const val = getModeSettingValue(field, ctx);
      valEl.textContent = formatModeSettingChosenLabel(field, val);
    }
    const creditsVal = document.getElementById('lobby-credits-val');
    if (creditsVal) {
      creditsVal.textContent = formatCredits(Number(startingCredits || 1500));
    }
  }
}
