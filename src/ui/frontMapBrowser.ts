import { uiById, uiQuery } from './deferredDom.js';
import { listenerOptions } from './lifetime.js';
/**
 * Battlefield column & full-screen Map Browser (`src/ui/frontMapBrowser.ts`).
 *
 * Manages:
 * - Per-mode map pools (`getMapsForMode` + Siege `includeSkirmishMaps` <= 4P + Custom Seed where allowed)
 * - Battlefield column header (`SKIRMISH MAPS` switch on Siege, `N / M` pool index),
 *   details (`name`, `tag`, `specs`, clamped `desc`), and `Prev` / `CHANGE MAP` / `Next` controls
 * - Full-screen Map Browser (`#front-maps`): player-count & biome filters with live cross-counts,
 *   5-column card grid (`#lobby-map-cards`) led by Custom Seed where allowed, and the right-hand
 *   Detail panel (large preview or `#lobby-procedural-panel` Custom Seed generator) + Confirm Map.
 */

import {
  getLocalizedMapDesc,
  getLocalizedMapName,
  getLocalizedThemeDesc,
  getLocalizedThemeName,
} from '../i18n/catalogFormat.js';
import { t, tPlural } from '../i18n/format.js';
import {
  GAUNTLET_MAP_BY_ID,
  MAP_CATALOG,
  MAPS,
  NOMAD_MAP_BY_ID,
  PROCEDURAL_OPTIONS,
  SIEGE_MAP_BY_ID,
  SURVIVAL_MAP_BY_ID,
  getMapsForMode,
  getSelectableMapPlayerCounts,
} from '../game/config.js';
import type { MapMeta } from '../game/types.js';
import { bindRovingGroup, syncRovingTabindex } from './frontKeyboard.js';
import { syncPressedButtonGroup } from './domUtils.js';
import { FRONT_MENU_ACCENTS, getModeBrief, type LobbyGameMode } from './lobbyModeBriefs.js';
import {
  formatGauntletMedalBadge,
  formatSiegeBestBadge,
  getGauntletBestMedal,
  getSiegePersonalBest,
  loadGauntletMedals,
  loadSiegePersonalBests,
  type GauntletMedalsStore,
  type SiegePersonalBestStore,
} from './matchHistory.js';

export const BIOME_ORDER: readonly string[] = Object.freeze(['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera']);

export const THEME_LABELS: Record<string, string> = Object.fromEntries(
  (PROCEDURAL_OPTIONS?.themes || []).map((t) => [t.id, t.label])
);
export const RESOURCE_LABELS: Record<string, string> = Object.fromEntries(
  (PROCEDURAL_OPTIONS?.resources || []).map((r) => [r.id, r.label])
);
export const URBAN_LABELS: Record<string, string> = Object.fromEntries(
  (PROCEDURAL_OPTIONS?.urbanDensity || []).map((u) => [u.id, u.label])
);
export const WATER_LABELS: Record<string, string> = Object.fromEntries(
  (PROCEDURAL_OPTIONS?.waterLevel || []).map((w) => [w.id, w.label])
);

export interface ModeMapPool {
  mode: LobbyGameMode;
  presetMaps: MapMeta[];
  allowsCustomSeed: boolean;
  includeSkirmishMaps: boolean;
}

export interface MapSpecRow {
  label: string;
  value: string;
}

export interface MapFilterOption {
  id: string;
  label: string;
  count: number;
  active: boolean;
}

export interface ProceduralDraftState {
  enabled: boolean;
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
  seedText?: string;
}

export interface FrontMapBrowserCardDeps {
  mapId: string;
  theme: string;
  players?: number;
  canvas: HTMLCanvasElement;
  thumb: HTMLElement;
}

export interface FrontMapBrowserCallbacks {
  getMode: () => LobbyGameMode;
  getIncludeSkirmishMaps: () => boolean;
  getSelectedMapId: () => string;
  isProceduralEnabled: () => boolean;
  getProceduralState: () => ProceduralDraftState;
  setProceduralState: (patch: Partial<ProceduralDraftState>, refreshPreview?: boolean) => void;
  getSiegeConfig: () => { difficulty: string; variant: string };
  isGuestReadonly: () => boolean;
  onSelectStepMap: (mapId: string) => void;
  onCommitBrowserSelection: (selection: { mapId: string; playerFilter: string }) => void;
  onCancelBrowser: (restoreProcedural?: ProceduralDraftState) => void;
  onOpenBrowserView: () => void;
  queueCardThumbnail: (deps: FrontMapBrowserCardDeps) => void;
  cancelCardQueue: () => void;
  pumpCardQueue: () => void;
  renderDetailPreview: (canvas: HTMLCanvasElement, mapId: string) => void;
  onUiClick?: () => void;
}

function titleCase(str: string): string {
  return String(str || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function isModeSpecificMap(mapId: string): boolean {
  return Boolean(
    SURVIVAL_MAP_BY_ID[mapId] || SIEGE_MAP_BY_ID[mapId] || NOMAD_MAP_BY_ID[mapId] || GAUNTLET_MAP_BY_ID[mapId]
  );
}

/**
 * Returns the selectable map pool for `mode`:
 * `getMapsForMode(mode)` plus catalog maps <= 4P and Custom Seed on Siege Protocol when `includeSkirmishMaps` is on,
 * and Custom Seed wherever the mode allows it.
 */
export function getModeMapPool(
  mode: LobbyGameMode,
  { includeSkirmishMaps = false }: { includeSkirmishMaps?: boolean } = {}
): ModeMapPool {
  if (mode === 'siege_protocol') {
    const survival = getMapsForMode('siege_protocol').filter((m) => m.id !== 'procedural');
    if (!includeSkirmishMaps) {
      return {
        mode,
        presetMaps: survival,
        allowsCustomSeed: false,
        includeSkirmishMaps: false,
      };
    }
    const extraCatalog = MAP_CATALOG.filter((m) => m.id !== 'procedural' && m.players > 0 && m.players <= 4);
    const seen = new Set<string>(survival.map((m) => m.id));
    const combined = [...survival, ...extraCatalog.filter((m) => !seen.has(m.id))];
    return {
      mode,
      presetMaps: combined,
      allowsCustomSeed: true,
      includeSkirmishMaps: true,
    };
  }

  const raw = getMapsForMode(mode);
  const allowsCustomSeed = raw.some((m) => m.id === 'procedural');
  const presetMaps = raw.filter((m) => m.id !== 'procedural');
  return {
    mode,
    presetMaps,
    allowsCustomSeed,
    includeSkirmishMaps: Boolean(includeSkirmishMaps),
  };
}

/** Whether a preset map matches a numeric player-count filter (`'all'` or `'2'`..`'6'`). */
export function mapMatchesPlayerFilter(map: MapMeta, playerFilter: string): boolean {
  if (!playerFilter || playerFilter === 'all') return true;
  const target = Number(playerFilter);
  if (!Number.isFinite(target)) return true;
  const supported = getSelectableMapPlayerCounts(map);
  if (supported) {
    return supported.includes(target);
  }
  return map.players === target;
}

/** Player-count badge label shown on map cards (`2P`, `1-4P`, `2-4P`, `2-6P`, `2/4/6P`, `1-2P`). */
export function formatMapPlayerBadge(map: MapMeta): string {
  if (SURVIVAL_MAP_BY_ID[map.id]) return '1-4P';
  if (GAUNTLET_MAP_BY_ID[map.id]) return '1-2P';
  const supported = getSelectableMapPlayerCounts(map);
  if (supported) {
    const sorted = [...supported].sort((a, b) => a - b);
    if (sorted.length > 1) {
      const contiguous = sorted.every((v, idx) => idx === 0 || v === sorted[idx - 1] + 1);
      return contiguous ? `${sorted[0]}-${sorted[sorted.length - 1]}P` : `${sorted.join('/')}P`;
    }
  }
  return `${map.players || 2}P`;
}

/** Builds the 2x2 spec rows for a map (catalog: BIOME/VITRIX/URBAN/LAYOUT; mode maps: BIOME/TYPE). */
export function buildBattlefieldSpecs(
  mapMeta: MapMeta,
  {
    isProcedural = false,
    procedural,
  }: {
    isProcedural?: boolean;
    procedural?: Partial<ProceduralDraftState>;
  } = {}
): MapSpecRow[] {
  const theme = isProcedural ? procedural?.theme || 'megacity' : mapMeta.theme || 'wasteland';
  const biomeLabel = getLocalizedThemeName(theme, THEME_LABELS[theme] || titleCase(theme));
  const lblBiome = t('uiFront.maps.spec.biome', undefined, 'BIOME');
  const lblVitrix = t('uiFront.maps.spec.vitrix', undefined, 'VITRIX');
  const lblUrban = t('uiFront.maps.spec.urban', undefined, 'URBAN');
  const lblLayout = t('uiFront.maps.spec.layout', undefined, 'LAYOUT');
  if (isProcedural) {
    const resources = procedural?.resources || 'standard';
    const urban = procedural?.urbanDensity || 'standard';
    const water = procedural?.waterLevel || 'rivers';
    return [
      { label: lblBiome, value: biomeLabel },
      {
        label: lblVitrix,
        value: t(
          `modes.procedural.resources.${resources}`,
          undefined,
          RESOURCE_LABELS[resources] || titleCase(resources)
        ),
      },
      {
        label: lblUrban,
        value: t(`modes.procedural.urbanDensity.${urban}`, undefined, URBAN_LABELS[urban] || titleCase(urban)),
      },
      {
        label: lblLayout,
        value: t(`modes.procedural.waterLevel.${water}`, undefined, WATER_LABELS[water] || titleCase(water)),
      },
    ];
  }
  if (isModeSpecificMap(mapMeta.id)) {
    const typeFallback = mapMeta.tag || titleCase(mapMeta.layout || 'Sector');
    return [
      { label: lblBiome, value: biomeLabel },
      {
        label: t('uiFront.maps.spec.type', undefined, 'TYPE'),
        value: t(`maps.${mapMeta.id}.tag`, undefined, typeFallback),
      },
    ];
  }
  const urbanKey = theme === 'megacity' ? 'dense' : 'standard';
  const urbanFallback = theme === 'megacity' ? 'Dense' : 'Standard';
  const layoutKey = mapMeta.layout || 'standard';
  return [
    { label: lblBiome, value: biomeLabel },
    { label: lblVitrix, value: t('modes.procedural.resources.standard', undefined, 'Standard') },
    { label: lblUrban, value: t(`modes.procedural.urbanDensity.${urbanKey}`, undefined, urbanFallback) },
    {
      label: lblLayout,
      value: t(`uiFront.maps.layout.${layoutKey}`, undefined, titleCase(mapMeta.layout || 'Standard')),
    },
  ];
}

/** Computes player-count filter chips (`ALL` + counts present in pool) with cross-filtered counts. */
export function computePlayerFilterOptions(
  presetMaps: readonly MapMeta[],
  activePlayerFilter: string,
  activeBiomeFilter: string
): MapFilterOption[] {
  const countsPresent = new Set<number>();
  for (const m of presetMaps) {
    const supported = getSelectableMapPlayerCounts(m);
    if (supported) {
      for (const p of supported) countsPresent.add(p);
    } else if (m.players > 0) {
      countsPresent.add(m.players);
    }
  }
  const sortedCounts = [...countsPresent].sort((a, b) => a - b);
  const matchesBiome = (m: MapMeta): boolean => activeBiomeFilter === 'all' || m.theme === activeBiomeFilter;
  const out: MapFilterOption[] = [
    {
      id: 'all',
      label: t('uiFront.common.all', undefined, 'ALL'),
      count: presetMaps.filter(matchesBiome).length,
      active: activePlayerFilter === 'all',
    },
  ];
  for (const p of sortedCounts) {
    const id = String(p);
    out.push({
      id,
      label: t('uiFront.common.playerCountShort', { count: p }, `${p}P`),
      count: presetMaps.filter((m) => mapMatchesPlayerFilter(m, id) && matchesBiome(m)).length,
      active: activePlayerFilter === id,
    });
  }
  return out;
}

/** Computes biome filter chips (`ALL` + biomes present in pool) with cross-filtered counts. */
export function computeBiomeFilterOptions(
  presetMaps: readonly MapMeta[],
  activePlayerFilter: string,
  activeBiomeFilter: string
): MapFilterOption[] {
  const present = new Set(presetMaps.map((m) => m.theme));
  const ordered = [
    ...BIOME_ORDER.filter((b) => present.has(b)),
    ...[...present].filter((b) => !BIOME_ORDER.includes(b)),
  ];
  const matchesPlayers = (m: MapMeta): boolean => mapMatchesPlayerFilter(m, activePlayerFilter);
  const out: MapFilterOption[] = [
    {
      id: 'all',
      label: t('uiFront.common.all', undefined, 'ALL'),
      count: presetMaps.filter(matchesPlayers).length,
      active: activeBiomeFilter === 'all',
    },
  ];
  for (const b of ordered) {
    out.push({
      id: b,
      label: getLocalizedThemeName(b, THEME_LABELS[b] || titleCase(b)).toUpperCase(),
      count: presetMaps.filter((m) => m.theme === b && matchesPlayers(m)).length,
      active: activeBiomeFilter === b,
    });
  }
  return out;
}

/** Steps one position (`+1` or `-1`) through the current mode's preset pool, wrapping cleanly. */
export function stepModeMapPool(presetMaps: readonly MapMeta[], currentMapId: string, dir: 1 | -1): MapMeta | null {
  if (presetMaps.length === 0) return null;
  const idx = presetMaps.findIndex((m) => m.id === currentMapId);
  if (idx < 0) {
    return dir >= 0 ? presetMaps[0] : presetMaps[presetMaps.length - 1];
  }
  const nextIdx = (idx + dir + presetMaps.length) % presetMaps.length;
  return presetMaps[nextIdx];
}

export function appendMapModeRecordBadge(
  container: HTMLElement,
  opts: {
    mapId: string;
    isSiege: boolean;
    isGauntlet: boolean;
    siegeStore: SiegePersonalBestStore | null;
    siegeCfg?: { difficulty: string; variant: string } | null;
    gauntletStore: GauntletMedalsStore | null;
    extraClass?: string;
  }
): void {
  const extra = opts.extraClass ? ` ${opts.extraClass}` : '';
  if (opts.isSiege && opts.siegeStore && opts.siegeCfg) {
    const bestEntry = getSiegePersonalBest(opts.siegeStore, {
      mapId: opts.mapId,
      difficulty: opts.siegeCfg.difficulty,
      variant: opts.siegeCfg.variant,
    });
    const bestBadge = formatSiegeBestBadge(bestEntry);
    if (bestBadge.hasRecord) {
      const recEl = document.createElement('span');
      recEl.className = `lobby-map-record-badge${extra}`;
      recEl.textContent = bestBadge.text;
      recEl.title = bestBadge.title;
      container.appendChild(recEl);
    }
  } else if (opts.isGauntlet && opts.gauntletStore) {
    const bestEntry = getGauntletBestMedal(opts.gauntletStore, { operationId: opts.mapId });
    const medalBadge = formatGauntletMedalBadge(bestEntry);
    if (medalBadge.hasMedal && medalBadge.medal) {
      const recEl = document.createElement('span');
      recEl.className = `lobby-map-record-badge gauntlet-medal-badge${extra} medal-${medalBadge.medal}`;
      recEl.textContent = medalBadge.text;
      recEl.title = medalBadge.title;
      container.appendChild(recEl);
    }
  }
}

function appendMapCardLabels(
  btn: HTMLButtonElement,
  media: HTMLSpanElement,
  nameText: string,
  biomeText: string
): void {
  const tick = document.createElement('span');
  tick.className = 'maps-card-tick';
  tick.textContent = '✓';
  media.appendChild(tick);

  const title = document.createElement('b');
  title.className = 'maps-card-name';
  title.textContent = nameText;

  const sub = document.createElement('small');
  sub.className = 'maps-card-biome';
  sub.textContent = biomeText;

  btn.append(media, title, sub);
}

export class FrontMapBrowserController {
  // Setup Battlefield column refs
  colRoot: HTMLElement | null;
  mapPosEl: HTMLElement | null;
  btnMapPrev: HTMLButtonElement | null;
  btnChangeMap: HTMLButtonElement | null;
  btnMapNext: HTMLButtonElement | null;

  // Map Browser (#front-maps) refs
  root: HTMLElement | null;
  modeBadgeEl: HTMLElement | null;
  shownCountEl: HTMLElement | null;
  playerFiltersEl: HTMLElement | null;
  biomeFiltersEl: HTMLElement | null;
  cardsGridEl: HTMLElement | null;
  detailMapEl: HTMLElement | null;
  detailCanvasEl: HTMLCanvasElement | null;
  detailBadgeEl: HTMLElement | null;
  detailNameEl: HTMLElement | null;
  detailTagEl: HTMLElement | null;
  detailDescEl: HTMLElement | null;
  detailSpecsEl: HTMLElement | null;
  proceduralPanelEl: HTMLElement | null;
  btnConfirmEl: HTMLButtonElement | null;

  // Custom Seed button-group refs synced with #proc-* selects
  procPlayersValEl: HTMLElement | null;
  procThemeValEl: HTMLElement | null;
  procThemeGroupEl: HTMLElement | null;
  procThemeDescEl: HTMLElement | null;
  procResourcesValEl: HTMLElement | null;
  procResourcesGroupEl: HTMLElement | null;
  procUrbanValEl: HTMLElement | null;
  procUrbanGroupEl: HTMLElement | null;
  procWaterValEl: HTMLElement | null;
  procWaterGroupEl: HTMLElement | null;
  procThemeSelect: HTMLSelectElement | null;
  procResourcesSelect: HTMLSelectElement | null;
  procUrbanSelect: HTMLSelectElement | null;
  procWaterSelect: HTMLSelectElement | null;

  private _cb: FrontMapBrowserCallbacks;
  private _playerFilter = 'all';
  private _biomeFilter = 'all';
  private _draftMapId = 'rustbasin';
  private _procSnapshot: ProceduralDraftState | null = null;
  private _bound = false;

  constructor(callbacks: FrontMapBrowserCallbacks) {
    this._cb = callbacks;
    const byId = (id: string): HTMLElement | null => (typeof document !== 'undefined' ? uiById(id) : null);

    this.colRoot = typeof document !== 'undefined' ? uiQuery<HTMLElement>('.fs-col-battlefield') : null;
    this.mapPosEl = byId('lobby-map-pos');
    this.btnMapPrev = byId('btn-map-prev') as HTMLButtonElement | null;
    this.btnChangeMap = byId('btn-change-map') as HTMLButtonElement | null;
    this.btnMapNext = byId('btn-map-next') as HTMLButtonElement | null;

    this.root = byId('front-maps');
    this.modeBadgeEl = byId('maps-mode-badge');
    this.shownCountEl = byId('maps-shown-count');
    this.playerFiltersEl = byId('maps-filter-players');
    this.biomeFiltersEl = byId('maps-filter-biomes');
    this.cardsGridEl = byId('lobby-map-cards');
    this.detailMapEl = byId('maps-detail-map');
    this.detailCanvasEl = byId('maps-detail-preview') as HTMLCanvasElement | null;
    this.detailBadgeEl = byId('maps-detail-badge');
    this.detailNameEl = byId('maps-detail-name');
    this.detailTagEl = byId('maps-detail-tag');
    this.detailDescEl = byId('maps-detail-desc');
    this.detailSpecsEl = byId('maps-detail-specs');
    this.proceduralPanelEl = byId('lobby-procedural-panel');
    this.btnConfirmEl = byId('btn-maps-confirm') as HTMLButtonElement | null;

    this.procPlayersValEl = byId('proc-players-val');
    this.procThemeValEl = byId('proc-theme-val');
    this.procThemeGroupEl = byId('proc-theme-group');
    this.procThemeDescEl = byId('proc-theme-desc');
    this.procResourcesValEl = byId('proc-resources-val');
    this.procResourcesGroupEl = byId('proc-resources-group');
    this.procUrbanValEl = byId('proc-urban-val');
    this.procUrbanGroupEl = byId('proc-urban-group');
    this.procWaterValEl = byId('proc-water-val');
    this.procWaterGroupEl = byId('proc-water-group');
    this.procThemeSelect = byId('proc-theme') as HTMLSelectElement | null;
    this.procResourcesSelect = byId('proc-resources') as HTMLSelectElement | null;
    this.procUrbanSelect = byId('proc-urban') as HTMLSelectElement | null;
    this.procWaterSelect = byId('proc-water') as HTMLSelectElement | null;

    this._bindEvents();
  }

  get playerFilter(): string {
    return this._playerFilter;
  }

  get biomeFilter(): string {
    return this._biomeFilter;
  }

  get draftMapId(): string {
    return this._draftMapId;
  }

  private _bindEvents(): void {
    if (this._bound) return;
    this._bound = true;

    this.btnMapPrev?.addEventListener(
      'click',
      () => {
        if (this._cb.isGuestReadonly()) return;
        this.stepMap(-1);
      },
      listenerOptions(this)
    );

    this.btnMapNext?.addEventListener(
      'click',
      () => {
        if (this._cb.isGuestReadonly()) return;
        this.stepMap(1);
      },
      listenerOptions(this)
    );

    this.btnChangeMap?.addEventListener(
      'click',
      () => {
        if (this._cb.isGuestReadonly()) return;
        this._cb.onUiClick?.();
        this._cb.onOpenBrowserView();
      },
      listenerOptions(this)
    );

    this.playerFiltersEl?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-player-filter]');
        if (!btn?.dataset.playerFilter) return;
        this._playerFilter = btn.dataset.playerFilter;
        this.renderBrowser();
        this._cb.onUiClick?.();
      },
      listenerOptions(this)
    );

    this.biomeFiltersEl?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-biome-filter]');
        if (!btn?.dataset.biomeFilter) return;
        this._biomeFilter = btn.dataset.biomeFilter;
        this.renderBrowser();
        this._cb.onUiClick?.();
      },
      listenerOptions(this)
    );

    this.btnConfirmEl?.addEventListener(
      'click',
      () => {
        this.commit();
      },
      listenerOptions(this)
    );

    const bindSegGroup = (
      groupEl: HTMLElement | null,
      attr: string,
      selectEl: HTMLSelectElement | null,
      key: 'theme' | 'resources' | 'urbanDensity' | 'waterLevel'
    ): void => {
      groupEl?.addEventListener(
        'click',
        (e: MouseEvent) => {
          const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>(`[${attr}]`);
          const val = btn?.getAttribute(attr);
          if (!val) return;
          if (selectEl) selectEl.value = val;
          this._cb.setProceduralState({ [key]: val } as Partial<ProceduralDraftState>, true);
          this.syncProceduralControls(this._cb.getProceduralState());
          this._cb.onUiClick?.();
        },
        listenerOptions(this)
      );
    };

    bindSegGroup(this.procThemeGroupEl, 'data-proc-theme', this.procThemeSelect, 'theme');
    bindSegGroup(this.procResourcesGroupEl, 'data-proc-resources', this.procResourcesSelect, 'resources');
    bindSegGroup(this.procUrbanGroupEl, 'data-proc-urban', this.procUrbanSelect, 'urbanDensity');
    bindSegGroup(this.procWaterGroupEl, 'data-proc-water', this.procWaterSelect, 'waterLevel');

    bindRovingGroup(this.playerFiltersEl, { itemSelector: '[data-player-filter]' }, listenerOptions(this));
    bindRovingGroup(this.biomeFiltersEl, { itemSelector: '[data-biome-filter]' }, listenerOptions(this));
    bindRovingGroup(
      this.procThemeGroupEl,
      { itemSelector: '[data-proc-theme]', orientation: 'both' },
      listenerOptions(this)
    );
    bindRovingGroup(this.procResourcesGroupEl, { itemSelector: '[data-proc-resources]' }, listenerOptions(this));
    bindRovingGroup(this.procUrbanGroupEl, { itemSelector: '[data-proc-urban]' }, listenerOptions(this));
    bindRovingGroup(this.procWaterGroupEl, { itemSelector: '[data-proc-water]' }, listenerOptions(this));
    bindRovingGroup(this.cardsGridEl, { itemSelector: '[data-map-id]', orientation: 'both' }, listenerOptions(this));
  }

  getCurrentPool(): ModeMapPool {
    return getModeMapPool(this._cb.getMode(), {
      includeSkirmishMaps: this._cb.getIncludeSkirmishMaps(),
    });
  }

  stepMap(dir: 1 | -1): MapMeta | null {
    const pool = this.getCurrentPool();
    const isProc = this._cb.isProceduralEnabled() || this._cb.getSelectedMapId() === 'procedural';
    const currentId = isProc ? '' : this._cb.getSelectedMapId();
    const next = stepModeMapPool(pool.presetMaps, currentId, dir);
    if (!next) return null;
    this._cb.onSelectStepMap(next.id);
    this._cb.onUiClick?.();
    return next;
  }

  syncBattlefieldColumn(): void {
    const pool = this.getCurrentPool();
    const isProc = this._cb.isProceduralEnabled() || this._cb.getSelectedMapId() === 'procedural';
    const selectedId = isProc ? 'procedural' : this._cb.getSelectedMapId();
    const isGuest = this._cb.isGuestReadonly();
    this.colRoot?.classList.toggle('is-readonly', isGuest);

    if (this.mapPosEl) {
      if (isProc && pool.allowsCustomSeed) {
        this.mapPosEl.textContent = t(
          'uiFront.maps.customPos',
          { count: pool.presetMaps.length },
          `CUSTOM · ${pool.presetMaps.length}`
        );
      } else {
        const idx = pool.presetMaps.findIndex((m) => m.id === selectedId);
        const pos = idx >= 0 ? idx + 1 : 1;
        this.mapPosEl.textContent = `${pos} / ${Math.max(1, pool.presetMaps.length)}`;
      }
    }

    const disableStep = isGuest || pool.presetMaps.length <= 1;
    if (this.btnMapPrev) this.btnMapPrev.disabled = disableStep;
    if (this.btnMapNext) this.btnMapNext.disabled = disableStep;
    if (this.btnChangeMap) this.btnChangeMap.disabled = isGuest;
  }

  open(): void {
    const pool = this.getCurrentPool();
    this._playerFilter = 'all';
    this._biomeFilter = 'all';
    const curId = this._cb.getSelectedMapId();
    const isProc = (this._cb.isProceduralEnabled() || curId === 'procedural') && pool.allowsCustomSeed;
    this._draftMapId = isProc
      ? 'procedural'
      : pool.presetMaps.some((m) => m.id === curId)
        ? curId
        : pool.presetMaps[0]?.id || 'rustbasin';
    this._procSnapshot = structuredClone(this._cb.getProceduralState());
    this.renderBrowser();
  }

  cancel(): void {
    const snap = this._procSnapshot;
    this._procSnapshot = null;
    this._cb.cancelCardQueue();
    this._cb.onCancelBrowser(snap || undefined);
  }

  commit(): void {
    const pool = this.getCurrentPool();
    let chosenId = this._draftMapId;
    if (chosenId === 'procedural' && !pool.allowsCustomSeed) {
      chosenId = pool.presetMaps[0]?.id || 'bastion_caldera';
    } else if (chosenId !== 'procedural' && !pool.presetMaps.some((m) => m.id === chosenId)) {
      chosenId = pool.presetMaps[0]?.id || 'rustbasin';
    }
    this._procSnapshot = null;
    this._cb.cancelCardQueue();
    this._cb.onCommitBrowserSelection({
      mapId: chosenId,
      playerFilter: this._playerFilter,
    });
    this._cb.onUiClick?.();
  }

  setPlayerFilter(filter: string): void {
    this._playerFilter = filter || 'all';
    this.renderBrowser();
  }

  setBiomeFilter(filter: string): void {
    this._biomeFilter = filter || 'all';
    this.renderBrowser();
  }

  selectDraftMap(mapId: string): void {
    this._draftMapId = mapId;
    this._syncCardSelectionState();
    this.renderDetailPanel();
  }

  renderBrowser(): void {
    const mode = this._cb.getMode();
    const pool = this.getCurrentPool();
    const accent = FRONT_MENU_ACCENTS[mode] || 'var(--voltaic)';
    this.root?.style?.setProperty('--a', accent);
    if (this.modeBadgeEl) {
      this.modeBadgeEl.textContent = getModeBrief(mode).name.toUpperCase();
      this.modeBadgeEl.style?.setProperty('color', accent);
      this.modeBadgeEl.style?.setProperty('border-color', accent);
    }

    const pOpts = computePlayerFilterOptions(pool.presetMaps, this._playerFilter, this._biomeFilter);
    if (!pOpts.some((o) => o.id === this._playerFilter)) {
      this._playerFilter = 'all';
    }
    const bOpts = computeBiomeFilterOptions(pool.presetMaps, this._playerFilter, this._biomeFilter);
    if (!bOpts.some((o) => o.id === this._biomeFilter)) {
      this._biomeFilter = 'all';
    }

    this._renderFilterGroup(
      this.playerFiltersEl,
      computePlayerFilterOptions(pool.presetMaps, this._playerFilter, this._biomeFilter),
      'data-player-filter'
    );
    this._renderFilterGroup(
      this.biomeFiltersEl,
      computeBiomeFilterOptions(pool.presetMaps, this._playerFilter, this._biomeFilter),
      'data-biome-filter'
    );

    const shown = this.renderGrid();
    if (this.shownCountEl) {
      this.shownCountEl.textContent = t(
        'uiFront.maps.shownCount',
        { shown: shown.length, total: pool.presetMaps.length },
        `${shown.length} OF ${pool.presetMaps.length} MAPS`
      );
    }
    this.renderDetailPanel();
  }

  private _renderFilterGroup(host: HTMLElement | null, options: MapFilterOption[], attr: string): void {
    if (!host || typeof document === 'undefined') return;
    host.replaceChildren();
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `bt${opt.active ? ' on' : ''}`;
      btn.setAttribute(attr, opt.id);
      btn.setAttribute('aria-pressed', String(opt.active));
      btn.tabIndex = opt.active ? 0 : -1;
      btn.textContent = opt.label;
      const countEl = document.createElement('span');
      countEl.className = 'nm';
      countEl.textContent = String(opt.count);
      btn.appendChild(countEl);
      host.appendChild(btn);
    }
    syncRovingTabindex(host, `[${attr}]`);
  }

  renderGrid(): MapMeta[] {
    const pool = this.getCurrentPool();
    const filtered = pool.presetMaps.filter(
      (m) =>
        mapMatchesPlayerFilter(m, this._playerFilter) && (this._biomeFilter === 'all' || m.theme === this._biomeFilter)
    );
    if (!this.cardsGridEl || typeof document === 'undefined') return filtered;

    this.cardsGridEl.replaceChildren();
    this._cb.cancelCardQueue();

    if (pool.allowsCustomSeed) {
      const customSelected = this._draftMapId === 'procedural';
      const customBtn = document.createElement('button');
      customBtn.type = 'button';
      customBtn.id = 'btn-maps-custom-seed';
      customBtn.className = `lobby-map-card maps-card maps-card-custom${customSelected ? ' selected on' : ''}`;
      customBtn.dataset.mapId = 'procedural';
      customBtn.setAttribute('role', 'option');
      customBtn.setAttribute('aria-selected', String(customSelected));
      customBtn.tabIndex = customSelected ? 0 : -1;

      const media = document.createElement('span');
      media.className = 'maps-card-media';
      media.setAttribute('aria-hidden', 'true');

      const glyph = document.createElement('span');
      glyph.className = 'maps-custom-glyph';
      glyph.textContent = t('uiFront.maps.seedGlyph', undefined, 'SEED');
      media.appendChild(glyph);

      const pBadge = document.createElement('span');
      pBadge.className = 'ch maps-card-players';
      pBadge.textContent =
        pool.mode === 'siege_protocol'
          ? t('uiFront.maps.range2to4', undefined, '2-4P')
          : t('uiFront.maps.range2to6', undefined, '2-6P');
      media.appendChild(pBadge);

      appendMapCardLabels(
        customBtn,
        media,
        t('uiFront.maps.customSeedTitle', undefined, 'CUSTOM SEED'),
        t('uiFront.maps.customSeedSub', undefined, 'SEEDED GENERATOR')
      );
      customBtn.addEventListener(
        'click',
        () => {
          this.selectDraftMap('procedural');
          this._cb.onUiClick?.();
        },
        listenerOptions(this)
      );
      this.cardsGridEl.appendChild(customBtn);
    }

    const isSiege = pool.mode === 'siege_protocol';
    const isGauntlet = pool.mode === 'tactical_gauntlet';
    const siegeCfg = isSiege ? this._cb.getSiegeConfig() : null;
    const siegeStore = isSiege ? loadSiegePersonalBests() : null;
    const gauntletStore = isGauntlet ? loadGauntletMedals() : null;

    for (const m of filtered) {
      const selected = m.id === this._draftMapId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lobby-map-card maps-card${selected ? ' selected on' : ''}`;
      btn.dataset.mapId = m.id;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(selected));
      btn.setAttribute('aria-pressed', String(selected));
      btn.tabIndex = selected ? 0 : -1;

      const media = document.createElement('span');
      media.className = 'maps-card-media';
      media.setAttribute('aria-hidden', 'true');

      const thumb = document.createElement('span');
      thumb.className = 'lobby-map-card-thumb maps-card-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      const miniCanvas = document.createElement('canvas');
      miniCanvas.className = 'lobby-map-card-canvas';
      miniCanvas.width = 160;
      miniCanvas.height = 160;
      miniCanvas.setAttribute('aria-hidden', 'true');
      thumb.appendChild(miniCanvas);
      media.appendChild(thumb);

      const pBadge = document.createElement('span');
      pBadge.className = 'ch maps-card-players';
      pBadge.textContent = formatMapPlayerBadge(m);
      media.appendChild(pBadge);

      appendMapModeRecordBadge(media, {
        mapId: m.id,
        isSiege,
        isGauntlet,
        siegeStore,
        siegeCfg,
        gauntletStore,
        extraClass: 'maps-card-record',
      });

      appendMapCardLabels(
        btn,
        media,
        getLocalizedMapName(m.id, m.name),
        getLocalizedThemeName(m.theme, THEME_LABELS[m.theme] || titleCase(m.theme))
      );
      btn.addEventListener(
        'click',
        () => {
          this.selectDraftMap(m.id);
          this._cb.onUiClick?.();
        },
        listenerOptions(this)
      );
      btn.addEventListener(
        'dblclick',
        () => {
          this._draftMapId = m.id;
          this.commit();
        },
        listenerOptions(this)
      );
      this.cardsGridEl.appendChild(btn);

      this._cb.queueCardThumbnail({
        mapId: m.id,
        theme: m.theme,
        players: isModeSpecificMap(m.id) || Boolean(getSelectableMapPlayerCounts(m)) ? m.players || 4 : undefined,
        canvas: miniCanvas,
        thumb,
      });
    }

    this._cb.pumpCardQueue();
    syncRovingTabindex(this.cardsGridEl, '[data-map-id]');
    return filtered;
  }

  private _syncCardSelectionState(): void {
    if (!this.cardsGridEl) return;
    for (const card of this.cardsGridEl.querySelectorAll<HTMLElement>('[data-map-id]')) {
      const selected = card.dataset.mapId === this._draftMapId;
      card.classList.toggle('selected', selected);
      card.classList.toggle('on', selected);
      card.setAttribute('aria-selected', String(selected));
      card.tabIndex = selected ? 0 : -1;
      if (card.dataset.mapId !== 'procedural') {
        card.setAttribute('aria-pressed', String(selected));
      }
    }
  }

  renderDetailPanel(): void {
    const pool = this.getCurrentPool();
    const isCustom = this._draftMapId === 'procedural' && pool.allowsCustomSeed;

    if (this.detailMapEl) this.detailMapEl.hidden = isCustom;
    if (this.proceduralPanelEl) this.proceduralPanelEl.hidden = !isCustom;

    if (isCustom) {
      this.syncProceduralControls(this._cb.getProceduralState());
      return;
    }

    const mapMeta =
      MAPS[this._draftMapId] || pool.presetMaps.find((m) => m.id === this._draftMapId) || pool.presetMaps[0];
    if (!mapMeta) return;

    const biomeLabel = getLocalizedThemeName(mapMeta.theme, THEME_LABELS[mapMeta.theme] || titleCase(mapMeta.theme));
    const playerLabel = formatMapPlayerBadge(mapMeta);
    if (this.detailBadgeEl) {
      this.detailBadgeEl.textContent = `${playerLabel} · ${biomeLabel}`;
    }
    if (this.detailNameEl) {
      this.detailNameEl.textContent = getLocalizedMapName(mapMeta.id, mapMeta.name);
    }
    if (this.detailTagEl) {
      const pCountText = SURVIVAL_MAP_BY_ID[mapMeta.id]
        ? t('uiFront.maps.playersRange', { range: '1-4' }, '1-4 PLAYERS')
        : GAUNTLET_MAP_BY_ID[mapMeta.id]
          ? t('uiFront.maps.playersRange', { range: '1-2' }, '1-2 PLAYERS')
          : t(
              'uiFront.maps.playersRange',
              { range: playerLabel.replace(/P$/, '') },
              `${playerLabel.replace(/P$/, '')} PLAYERS`
            );
      const tagText = t(
        `maps.${mapMeta.id}.tag`,
        undefined,
        mapMeta.tag || t('uiFront.maps.sectorDefault', undefined, 'Sector')
      );
      this.detailTagEl.textContent = `${tagText} · ${pCountText}`;
    }
    if (this.detailDescEl) {
      const desc = getLocalizedMapDesc(mapMeta.id, mapMeta.desc || mapMeta.subtitle || '');
      this.detailDescEl.textContent = desc;
      this.detailDescEl.title = desc;
    }
    if (this.detailSpecsEl && typeof document !== 'undefined') {
      const specs = buildBattlefieldSpecs(mapMeta);
      this.detailSpecsEl.replaceChildren(
        ...specs.map((row) => {
          const wrap = document.createElement('div');
          const dt = document.createElement('dt');
          dt.textContent = row.label;
          const dd = document.createElement('dd');
          dd.textContent = row.value;
          dd.title = row.value;
          wrap.append(dt, dd);
          return wrap;
        })
      );
    }
    if (this.detailCanvasEl) {
      this._cb.renderDetailPreview(this.detailCanvasEl, mapMeta.id);
    }
  }

  syncProceduralControls(proc: ProceduralDraftState): void {
    const isSiege = this._cb.getMode() === 'siege_protocol';
    const clampedPlayers = isSiege ? Math.max(2, Math.min(4, Number(proc.players) || 2)) : Number(proc.players) || 2;
    if (this.procPlayersValEl) {
      this.procPlayersValEl.textContent = tPlural(
        'uiFront.maps.procPlayers',
        clampedPlayers,
        { count: clampedPlayers },
        `${clampedPlayers} PLAYERS`
      );
    }

    const themeObj =
      (PROCEDURAL_OPTIONS?.themes || []).find((th) => th.id === proc.theme) || PROCEDURAL_OPTIONS.themes[0];
    if (this.procThemeValEl && themeObj) {
      this.procThemeValEl.textContent = getLocalizedThemeName(themeObj.id, themeObj.label).toUpperCase();
    }
    if (this.procThemeDescEl && themeObj) {
      this.procThemeDescEl.textContent = getLocalizedThemeDesc(themeObj.id, themeObj.desc || '');
    }
    syncPressedButtonGroup(this.procThemeGroupEl, '[data-proc-theme]', 'procTheme', proc.theme);

    if (this.procResourcesValEl) {
      this.procResourcesValEl.textContent = t(
        `modes.procedural.resources.${proc.resources}`,
        undefined,
        RESOURCE_LABELS[proc.resources] || proc.resources
      ).toUpperCase();
    }
    syncPressedButtonGroup(this.procResourcesGroupEl, '[data-proc-resources]', 'procResources', proc.resources);

    if (this.procUrbanValEl) {
      this.procUrbanValEl.textContent = t(
        `modes.procedural.urbanDensity.${proc.urbanDensity}`,
        undefined,
        URBAN_LABELS[proc.urbanDensity] || proc.urbanDensity
      ).toUpperCase();
    }
    syncPressedButtonGroup(this.procUrbanGroupEl, '[data-proc-urban]', 'procUrban', proc.urbanDensity);

    if (this.procWaterValEl) {
      this.procWaterValEl.textContent = t(
        `modes.procedural.waterLevel.${proc.waterLevel}`,
        undefined,
        WATER_LABELS[proc.waterLevel] || proc.waterLevel
      ).toUpperCase();
    }
    syncPressedButtonGroup(this.procWaterGroupEl, '[data-proc-water]', 'procWater', proc.waterLevel);
  }
}
