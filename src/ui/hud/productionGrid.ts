import { presentInfoCard } from './infoCard.js';
import { listenerOptions } from '../lifetime.js';
import {
  FACTIONS,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  UI_CATEGORIES,
  YARD_TIERS,
  FACILITY_TIERS,
  SALVAGE_SMELTER_RATE,
  SMELTER_ALLOY_PER_SEC,
  SMELTER_VTX_PER_ALLOY,
  SMELTER_VTX_RESERVE_FRAC,
  getDefName,
  getDefShort,
  getDefDesc,
  getFactionBuildingOrder,
  getFactionResearchOrder,
  getFactionUnitOrder,
  getUiTabLabel,
  getUiCategoryLabel,
  resolveBuildingDef,
  resolveResearchDef,
  resolveUnitDef,
} from '../../game/config.js';
import { formatKeyCodeLabel } from '../../game/input.js';
import { TILE_SIZE, clamp } from '../../engine/math.js';
import { commandCoreOffer } from '../../game/sim/commandCore.js';
import { LOGISTICS } from '../../game/sim/logisticsConfig.js';
import {
  getCampaignHudRosterView,
  type CampaignHudRosterView,
  type CampaignPowerId,
  type CampaignRosterSimLike,
} from '../../game/campaign/chapterRoster.js';
import { sapperRepairDetails, wonderRepairDetails } from '../../game/entityStats.js';
import { getLocalizedFactionDesc, getLocalizedFactionName } from '../../i18n/catalogFormat.js';
import { formatNumber, t } from '../../i18n/format.js';
import { isTeamResearchDone } from '../../net/modeTelemetry.js';
import { setToggleLabel, writeText } from '../domUtils.js';
import { attachFallbackTooltip } from '../popoverHelpers.js';
import { type FactionId } from '../../game/types.js';
import {
  type HudSimLike,
  type HudEntityDef,
  computeBuildShortfall,
  getEffectiveItemCost,
  getBuildCardState,
  formatRequirement,
  getEntityIconHtml,
  formatHudCampaignDesc,
} from './viewModels.js';
import type { HUDController } from './controller.js';

export function rebuildTabGrid(this: HUDController, tab: string): void {
  // The paused background match behind the menu needs no production cards or tooltip triggers.
  const body = typeof document === 'undefined' ? null : document.body?.classList;
  if (body?.contains?.('is-booting') || body?.contains?.('in-lobby')) {
    this._pendingGridBuild = tab;
    return;
  }
  this._pendingGridBuild = null;
  const simTeamIdx = this._lastSim ? (this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0) : 0;
  const activeFactionId =
    (simTeamIdx >= 0 ? this._lastSim?.teams?.[simTeamIdx]?.faction : null) || this._activeFaction || 'ironbloom';
  const rosterView = getCampaignHudRosterView(
    this._lastSim as unknown as CampaignRosterSimLike,
    simTeamIdx,
    activeFactionId
  );
  if (
    !this.productionGrid ||
    (this._builtTab === tab && this._builtFaction === activeFactionId && this._builtRosterKey === rosterView.key)
  ) {
    return;
  }
  this._builtTab = tab;
  this._builtFaction = activeFactionId;
  this._builtRosterKey = rosterView.key;
  for (const cleanup of this._cardTooltipCleanups) {
    cleanup();
  }
  this._cardTooltipCleanups = [];
  this.productionGrid.replaceChildren();
  this._cards.clear();
  this._catHeaders.clear();

  const items: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }> = [];
  if (tab === 'structures') {
    const wondersDisabled =
      this._lastSim?.mutators?.wonders === false &&
      !(rosterView.restricted && rosterView.itemsByTab.structures.includes('wonder'));
    const ids = rosterView.restricted ? rosterView.itemsByTab.structures : getFactionBuildingOrder(activeFactionId);
    for (const id of ids) {
      if (id === 'wonder' && wondersDisabled) continue;
      const def = (resolveBuildingDef(id, activeFactionId) || BUILDINGS[id]) as unknown as HudEntityDef | undefined;
      if (def && def.buildable !== false) items.push({ kind: 'building', def });
    }
  } else if (tab === 'research') {
    const ids = rosterView.restricted ? rosterView.itemsByTab.research : getFactionResearchOrder(activeFactionId);
    for (const id of ids) {
      const def = (resolveResearchDef(id, activeFactionId) || RESEARCH[id]) as unknown as HudEntityDef | undefined;
      if (def) items.push({ kind: 'research', def });
    }
  } else {
    const wantCat = tab === 'droids' ? 'droid' : 'vehicle';
    const ids = rosterView.restricted
      ? tab === 'droids'
        ? rosterView.itemsByTab.droids
        : rosterView.itemsByTab.vehicles
      : getFactionUnitOrder(activeFactionId);
    for (const id of ids) {
      const def = (resolveUnitDef(id, activeFactionId) || UNITS[id]) as unknown as HudEntityDef | undefined;
      if (def && def.category === wantCat) items.push({ kind: 'unit', def });
    }
  }
  if (rosterView.restricted && items.length === 0) return;

  const cats = (UI_CATEGORIES as Record<string, Array<{ id: string; label: string; accent?: string }>>)[tab] || [];
  const grouped = new Map<string, Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>>();
  for (const cat of cats) grouped.set(cat.id, []);
  const uncategorized: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }> = [];
  for (const entry of items) {
    const bucket = entry.def.uiCategory && grouped.get(entry.def.uiCategory);
    if (bucket) bucket.push(entry);
    else uncategorized.push(entry);
  }

  const sections: Array<{
    cat: { id: string; label: string; accent?: string };
    list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>;
  }> = [];
  for (const cat of cats) {
    const list = grouped.get(cat.id);
    if (list && list.length > 0) sections.push({ cat, list });
  }
  if (uncategorized.length > 0) {
    sections.push({
      cat: { id: 'other', label: t('uiHud.prod.categoryOther', undefined, 'OTHER'), accent: 'cyan' },
      list: uncategorized,
    });
  }

  // Compact / available-first toggle toolbar (#177)
  const toolbar = document.createElement('div');
  toolbar.className = 'prod-grid-toolbar';
  const compactBtn = document.createElement('button');
  compactBtn.type = 'button';
  compactBtn.className = this._compactLockedCats ? 'bt prod-compact-btn is-active' : 'bt prod-compact-btn';
  compactBtn.setAttribute('aria-pressed', String(this._compactLockedCats));
  setToggleLabel(
    compactBtn,
    this._compactLockedCats,
    t('uiHud.prod.availableFirstOn', undefined, 'AVAILABLE FIRST: ON'),
    t('uiHud.prod.compactLocked', undefined, 'COMPACT LOCKED')
  );
  compactBtn.addEventListener(
    'click',
    () => {
      this._compactLockedCats = !this._compactLockedCats;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage?.setItem('malfuture_compact_locked_v1', this._compactLockedCats ? '1' : '0');
        }
      } catch {
        // Ignore storage failures
      }
      this._expandedLockedCats.clear();
      this._builtTab = null;
      this._rebuildTabGrid(this.activeTab);
      if (this._lastSim) {
        const pTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
        const tObj = this._lastSim.teams?.[pTeam] || {};
        this._updateProductionCards(this._lastSim, tObj, {});
      }
      this.cb.onUiClick?.();
    },
    listenerOptions(this)
  );
  this._compactToggleBtn = compactBtn;
  toolbar.appendChild(compactBtn);
  this.productionGrid.appendChild(toolbar);

  const simForLockCheck = this._lastSim;
  const lockTeamIdx = simForLockCheck ? (simForLockCheck.localTeam ?? simForLockCheck.playerTeam ?? 0) : 0;
  const isCatAllLocked = (list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>): boolean => {
    if (!simForLockCheck) return false;
    for (const { def } of list) {
      const prereq = def.prereq || [];
      if (prereq.length === 0 || simForLockCheck.hasPrereqs?.(lockTeamIdx, prereq)) {
        return false;
      }
    }
    return true;
  };

  const orderedSections = this._compactLockedCats
    ? [...sections].sort((a, b) => Number(isCatAllLocked(a.list)) - Number(isCatAllLocked(b.list)))
    : sections;
  renderProductionCategories.call(
    this,
    orderedSections,
    tab,
    isCatAllLocked,
    activeFactionId,
    simForLockCheck,
    lockTeamIdx,
    rosterView
  );
}

function renderProductionCategories(
  this: HUDController,
  orderedSections: {
    cat: { id: string; label: string; accent?: string };
    list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>;
  }[],
  tab: string,
  isCatAllLocked: (list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>) => boolean,
  activeFactionId: any,
  simForLockCheck: HudSimLike | null,
  lockTeamIdx: number,
  rosterView: CampaignHudRosterView
): void {
  if (!this.productionGrid) return;

  for (const { cat, list } of orderedSections) {
    const catKey = `${tab}:${cat.id}`;
    const allLocked = this._compactLockedCats && isCatAllLocked(list);
    const isCollapsed = this._collapsedCats.has(catKey) || (allLocked && !this._expandedLockedCats.has(catKey));
    const hdr = document.createElement('button');
    hdr.type = 'button';
    hdr.className = isCollapsed ? 'prod-cat-header is-collapsed' : 'prod-cat-header';
    if (allLocked) hdr.classList.add('is-all-locked');
    hdr.dataset.cat = cat.id;
    hdr.dataset.catKey = catKey;
    hdr.dataset.accent = cat.accent || 'cyan';
    hdr.setAttribute('aria-expanded', String(!isCollapsed));
    const chevSpan = document.createElement('span');
    chevSpan.className = 'prod-cat-chevron';
    chevSpan.setAttribute('aria-hidden', 'true');
    chevSpan.textContent = '▾';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'prod-cat-label';
    titleSpan.textContent = cat.id === 'other' ? cat.label : getUiCategoryLabel(tab, cat.id, activeFactionId);
    const countSpan = document.createElement('span');
    countSpan.className = 'prod-cat-count';
    countSpan.textContent = `${list.length}`;
    const badge = document.createElement('span');
    badge.className = 'prod-cat-badge';
    badge.hidden = !allLocked;
    if (allLocked) badge.textContent = t('uiHud.prod.locked', undefined, 'LOCKED');
    hdr.append(chevSpan, titleSpan, badge, countSpan);
    hdr.addEventListener(
      'click',
      () => {
        const currentlyCollapsed = hdr.classList.contains('is-collapsed');
        const nextCollapsed = !currentlyCollapsed;
        if (hdr.classList.contains('is-all-locked') && this._compactLockedCats) {
          if (nextCollapsed) this._expandedLockedCats.delete(catKey);
          else this._expandedLockedCats.add(catKey);
        }
        if (nextCollapsed) this._collapsedCats.add(catKey);
        else this._collapsedCats.delete(catKey);
        hdr.classList.toggle('is-collapsed', nextCollapsed);
        hdr.setAttribute('aria-expanded', String(!nextCollapsed));
        if (this.productionGrid) {
          for (const card of this.productionGrid.querySelectorAll<HTMLElement>('.prod-card')) {
            if (card.dataset.catKey === catKey) {
              card.classList.toggle('is-cat-collapsed', nextCollapsed);
            }
          }
        }
        try {
          if (typeof window !== 'undefined') {
            window.localStorage?.setItem('malfuture_collapsed_cats_v1', JSON.stringify([...this._collapsedCats]));
          }
        } catch {
          // Ignore storage failures
        }
        this.cb.onUiClick?.();
      },
      listenerOptions(this)
    );
    this._catHeaders.set(catKey, badge);
    this.productionGrid.appendChild(hdr);

    for (const { kind, def } of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isCollapsed ? 'prod-card cd is-cat-collapsed' : 'prod-card cd';
      btn.dataset.kind = kind;
      btn.dataset.type = def.id;
      btn.dataset.catKey = catKey;

      const thumb = document.createElement('div');
      thumb.className = 'prod-thumb';

      const pctOverlayEl = document.createElement('span');
      pctOverlayEl.className = 'prod-pct-overlay';
      pctOverlayEl.hidden = true;
      const pctLabelEl = document.createElement('span');
      pctLabelEl.className = 'nm prod-pct-val';
      pctLabelEl.textContent = '0%';
      const pctBarTrack = document.createElement('span');
      pctBarTrack.className = 'bar prod-pct-bar';
      const pctBarEl = document.createElement('i');
      pctBarEl.className = 'flow';
      pctBarTrack.appendChild(pctBarEl);
      pctOverlayEl.append(pctLabelEl, pctBarTrack);

      const readyTag = document.createElement('span');
      readyTag.className = 'prod-ready-tag';
      const placingPill = document.createElement('span');
      placingPill.className = 'nm pulse prod-placing-pill';
      const placingLabel = t('uiHud.prod.placing', undefined, 'PLACING');
      if (placingLabel === 'PLACING') {
        placingPill.textContent = 'PLACING';
      } else {
        placingPill.textContent = placingLabel;
      }
      readyTag.appendChild(placingPill);
      readyTag.hidden = true;

      const shortfallEl = document.createElement('span');
      shortfallEl.className = 'prod-shortfall-bar';
      shortfallEl.hidden = true;
      const shortfallTextEl = document.createElement('span');
      shortfallTextEl.className = 'nm prod-shortfall-text';
      shortfallEl.appendChild(shortfallTextEl);

      const lockOverlayEl = document.createElement('span');
      lockOverlayEl.className = 'prod-lock-overlay';
      lockOverlayEl.hidden = true;
      lockOverlayEl.innerHTML = `<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5h8v6H4zM5.5 7.5V5a2.5 2.5 0 015 0v2.5"/></svg>`;

      const doneTag = document.createElement('span');
      doneTag.className = 'prod-done-tag';
      doneTag.innerHTML = `<span class="nm prod-online-pill">${t('uiHud.prod.online', undefined, 'ONLINE')}</span>`;
      doneTag.hidden = true;

      let popBadge = null;
      let popCapTag = null;
      if (kind === 'unit') {
        popBadge = document.createElement('span');
        popBadge.className = 'prod-pop-badge nm';
        const population =
          def.id === 'leviathan' && simForLockCheck
            ? commandCoreOffer(simForLockCheck, lockTeamIdx).popCost
            : (def.popCost ?? 1);
        popBadge.textContent = `${formatNumber(population)}P`;

        popCapTag = document.createElement('span');
        popCapTag.className = 'prod-pop-cap-tag';
        const popCapPill = document.createElement('span');
        popCapPill.className = 'nm prod-popcap-pill';
        popCapPill.textContent =
          rosterView.restricted && rosterView.maxYardTier <= 1
            ? 'POP CAP'
            : t(
                'uiHud.prod.popCapUpgradeYard',
                { yard: getDefShort(BUILDINGS.yard, activeFactionId).toUpperCase() },
                `POP CAP — UPGRADE ${getDefShort(BUILDINGS.yard, activeFactionId).toUpperCase()}`
              );
        popCapTag.appendChild(popCapPill);
        popCapTag.hidden = true;
      }

      const queueBadge = document.createElement('span');
      queueBadge.className = 'prod-queue-badge nm';
      queueBadge.hidden = true;

      const art = document.createElement('div');
      art.className = 'prod-art';
      art.innerHTML = getEntityIconHtml(def.id, this._factionIcons);

      const powerEl = document.createElement('span');
      powerEl.className = 'prod-power nm';
      if (kind === 'building') {
        const pw = def.power || 0;
        powerEl.innerHTML = `<svg viewBox="0 0 16 16" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M9 1L3 9h4l-1 6 6-8H8z"/></svg>${pw >= 0 ? `+${pw}` : `${pw}`}`;
        powerEl.classList.add(pw >= 0 ? 'pos' : 'neg');
      } else {
        powerEl.textContent = `${def.buildTime}s`;
      }

      thumb.append(art, powerEl, pctOverlayEl, readyTag, doneTag, shortfallEl, lockOverlayEl, queueBadge);
      if (popBadge) thumb.appendChild(popBadge);
      if (popCapTag) thumb.appendChild(popCapTag);

      const nameEl = document.createElement('div');
      nameEl.className = 'prod-name cdn';
      nameEl.textContent = getDefShort(def, activeFactionId);

      const meta = document.createElement('div');
      meta.className = 'prod-meta cdm';

      const costEl = document.createElement('span');
      costEl.className = 'prod-cost';
      costEl.textContent = `$${def.cost}`;

      const alloyEl = document.createElement('span');
      alloyEl.className = 'prod-alloy';
      alloyEl.textContent = (def.alloyCost || 0) > 0 ? `${def.alloyCost}A` : '';

      meta.append(costEl, alloyEl);
      btn.append(thumb, nameEl, meta);

      btn.addEventListener(
        'click',
        (e) => {
          if (btn.classList.contains('lk') && this._lastSim) {
            this._guideMissingPrerequisite(this._lastSim, kind, def.id, def.prereq || []);
            return;
          }
          this.cb.onProductionClick?.(kind, def.id, e);
        },
        listenerOptions(this)
      );
      btn.addEventListener(
        'contextmenu',
        (e) => {
          e.preventDefault();
          this.cb.onProductionRightClick?.(kind, def.id);
        },
        listenerOptions(this)
      );
      if (this.buildInfoCard) {
        const cleanup = attachFallbackTooltip(
          btn,
          this.buildInfoCard,
          () => {
            this._activeInfoTrigger = btn;
            this._activeInfoMeta = { kind, def };
            this._renderBuildInfoCard(kind, def, this._lastSim);
          },
          { placement: 'left', gap: 10, rightReserve: 354 }
        );
        this._cardTooltipCleanups.push(cleanup);
      }

      this.productionGrid.appendChild(btn);
      this._cards.set(`${kind}:${def.id}`, {
        btn,
        art,
        nameEl,
        pctOverlayEl,
        pctLabelEl,
        pctBarEl,
        shortfallEl,
        shortfallTextEl,
        lockOverlayEl,
        readyTag,
        doneTag,
        popBadge,
        popCapTag,
        queueBadge,
        powerEl,
        costEl,
        alloyEl,
        def,
        kind,
      });
    }
  }
}

export function updateProductionCards(
  this: HUDController,
  sim: HudSimLike,
  team: Record<string, any>,
  uiState: Record<string, any>
): void {
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const credits = team.credits ?? 0;
  const ownedTypes = new Set<string>();
  const onlineCountByType: Record<string, number> = Object.create(null);
  const constructingByType = new Map<string, { count: number; maxProg: number }>();
  for (const b of sim.buildings || []) {
    if (!b || b.dead || b.hp <= 0 || b.team !== playerTeam) continue;
    if (b.buildProgress !== undefined && b.buildProgress < 1.0) {
      const cur = constructingByType.get(b.type);
      if (!cur) {
        constructingByType.set(b.type, { count: 1, maxProg: b.buildProgress });
      } else {
        cur.count += 1;
        if (b.buildProgress > cur.maxProg) cur.maxProg = b.buildProgress;
      }
    } else {
      ownedTypes.add(b.type);
      if (!b.poweredOff) {
        onlineCountByType[b.type] = (onlineCountByType[b.type] || 0) + 1;
      }
    }
  }

  const updateCatBadge = (key: string, trainerType: string): void => {
    const badge = this._catHeaders.get(key);
    if (!badge) return;
    const cnt = onlineCountByType[trainerType] || 0;
    badge.hidden = cnt <= 1;
    if (cnt > 1) badge.textContent = t('uiHud.prod.speedMultiplier', { count: cnt }, `${cnt}× SPEED`);
  };
  updateCatBadge('droids:combat', 'droidbay');
  updateCatBadge('droids:specialist', 'droidbay');
  updateCatBadge('vehicles:economy', 'factory');
  updateCatBadge('vehicles:combat', 'factory');
  updateCatBadge('vehicles:drone_air', 'helipad');

  const bQueue = team.buildQueue || team.queues?.building || null;
  const readyBuilding = team.readyBuilding || bQueue?.ready || null;
  const placingType = uiState?.placement?.active ? uiState.placement.type : null;
  const dQueue = team.droidQueue || team.queues?.droid || null;
  const vQueue = team.vehicleQueue || team.queues?.vehicle || null;
  const rQueue = team.researchQueue || team.queues?.research || null;

  // Update vertical tab rail queue activity meters (#132)
  if (typeof document !== 'undefined') {
    const headPct = (q: any, fallbackBuildingMax = 0): number => {
      if (fallbackBuildingMax > 0) return clamp(fallbackBuildingMax * 100, 0, 100);
      if (Array.isArray(q) && q.length > 0) {
        const item = q[0];
        const tot = item.total ?? item.buildTime ?? 10;
        const prog = item.progress ?? (item.remaining != null ? Math.max(0, tot - item.remaining) : 0);
        return Math.max(8, clamp((prog / Math.max(0.01, tot)) * 100, 0, 100));
      }
      if (q && (q.active || (Array.isArray(q.items) && q.items.length > 0))) {
        const tot = q.active?.total ?? q.total ?? 10;
        const prog = q.active?.progress ?? q.progress ?? 0;
        return Math.max(8, clamp((prog / Math.max(0.01, tot)) * 100, 0, 100));
      }
      return 0;
    };
    let maxBuildProg = 0;
    for (const cur of constructingByType.values()) {
      if (cur.maxProg > maxBuildProg) maxBuildProg = cur.maxProg;
    }
    const tabPcts: Record<string, number> = {
      structures: readyBuilding ? 100 : headPct(bQueue, maxBuildProg),
      droids: headPct(dQueue),
      vehicles: headPct(vQueue),
      research: headPct(rQueue),
    };
    // The rail's buttons are static: look them up once and write only on change.
    this._tabRail ??= Array.from(document.querySelectorAll<HTMLElement>('.build-tab'), (tabBtn) => ({
      tabBtn,
      name: tabBtn.dataset.tab || '',
      barEl: tabBtn.querySelector<HTMLElement>('.tab-progress'),
    }));
    for (const { tabBtn, name, barEl } of this._tabRail) {
      const p = tabPcts[name] ?? 0;
      const h = `${p.toFixed(1)}%`;
      const key = `tabRail:${name}`;
      if (this._domCache[key] === h) continue;
      this._domCache[key] = h;
      tabBtn.classList.toggle('has-activity', p > 0);
      if (barEl) barEl.style.height = h;
    }
  }

  const isResearchDone = (id: string): boolean => isTeamResearchDone(sim, playerTeam, team, id);

  const readQueueInfo = (
    q: any,
    defId: string,
    defaultTime: number,
    matchTrainer: string | null = null
  ): { pct: number; count: number } => {
    if (!q) return { pct: 0, count: 0 };
    if (Array.isArray(q)) {
      let count = 0;
      let firstLaneItem: any = null;
      for (const item of q) {
        const id = item.type || item.id || item;
        if (id === defId) count++;
        if (matchTrainer) {
          const tr = UNITS[id]?.trainedAt || 'factory';
          if (tr === matchTrainer && !firstLaneItem) firstLaneItem = item;
        }
      }
      let pct = 0;
      const head = matchTrainer ? firstLaneItem : q[0];
      if (head && (head.type || head.id || head) === defId) {
        const rem = head.remaining ?? head.timeLeft;
        const tot = head.total ?? head.buildTime ?? defaultTime;
        const prog = head.progress != null ? head.progress : rem != null ? Math.max(0, tot - rem) : 0;
        pct = clamp(prog / Math.max(0.01, tot), 0, 1) * 100;
      }
      return { pct, count };
    }
    const activeType = q.active?.type ?? q.type;
    let pct = 0;
    if (activeType === defId) {
      const prog = q.active?.progress ?? q.progress ?? 0;
      const tot = q.active?.total ?? q.total ?? defaultTime;
      pct = clamp(prog / Math.max(0.01, tot), 0, 1) * 100;
    }
    let count = 0;
    if (Array.isArray(q.items)) {
      count = q.items.filter((item: any) => (item.type || item) === defId).length;
    } else if (typeof q.countOf === 'function') {
      count = q.countOf(defId);
    } else if (activeType === defId) {
      count = q.count || 1;
    }
    return { pct, count };
  };

  const localFactionId = (team.faction || team.factionId || 'ironbloom') as FactionId;
  const cardRosterView = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, localFactionId);
  const popUsage = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(playerTeam) : null;
  const popUsedQueued = popUsage ? (popUsage.used || 0) + (popUsage.queued || 0) : 0;
  const popCap = popUsage ? (popUsage.cap ?? YARD_TIERS?.[4]?.popCap ?? 280) : (YARD_TIERS?.[4]?.popCap ?? 280);
  // With no yard the cap is 0, but the one MCV that rebuilds it stays trainable (sim rule).
  const mcvPopExempt = Boolean(sim.isMcvPopCapExempt?.(playerTeam, 'mcv'));

  const expectedWonder =
    sim.mutators?.wonders !== false &&
    (!cardRosterView.restricted || cardRosterView.itemsByTab.structures.includes('wonder'));
  if (this.activeTab === 'structures' && this.productionGrid && this._cards.has('building:wonder') !== expectedWonder) {
    this._builtTab = null;
    this._rebuildTabGrid(this.activeTab);
  }

  if (this._compactLockedCats && this.productionGrid) {
    let lockSig = `${this.activeTab}:`;
    for (const entry of this._cards.values()) {
      const prereqsMet = (entry.def.prereq || []).every((p: string) => ownedTypes.has(p) || isResearchDone(p));
      lockSig += prereqsMet ? '1' : '0';
    }
    if (this._lastCatLockSig && this._lastCatLockSig !== lockSig) {
      this._lastCatLockSig = lockSig;
      this._builtTab = null;
      this._rebuildTabGrid(this.activeTab);
      this._updateProductionCards(sim, team, uiState);
      return;
    }
    this._lastCatLockSig = lockSig;
  }
  updateQueueState.call(
    this,
    localFactionId,
    ownedTypes,
    isResearchDone,
    team,
    sim,
    playerTeam,
    credits,
    popUsage,
    popUsedQueued,
    popCap,
    mcvPopExempt,
    constructingByType,
    placingType,
    readyBuilding,
    readQueueInfo,
    bQueue,
    rQueue,
    dQueue,
    vQueue
  );
}

function updateQueueState(
  this: HUDController,
  localFactionId: FactionId,
  ownedTypes: Set<string>,
  isResearchDone: (id: string) => boolean,
  team: Record<string, any>,
  sim: HudSimLike,
  playerTeam: number,
  credits: any,
  popUsage: any,
  popUsedQueued: any,
  popCap: any,
  mcvPopExempt: boolean,
  constructingByType: Map<string, { count: number; maxProg: number }>,
  placingType: any,
  readyBuilding: any,
  readQueueInfo: (
    q: any,
    defId: string,
    defaultTime: number,
    matchTrainer?: string | null
  ) => { pct: number; count: number },
  bQueue: any,
  rQueue: any,
  dQueue: any,
  vQueue: any
): void {
  for (const entry of this._cards.values()) {
    const {
      btn,
      nameEl,
      pctOverlayEl,
      pctLabelEl,
      pctBarEl,
      shortfallEl,
      shortfallTextEl,
      lockOverlayEl,
      readyTag,
      doneTag,
      popBadge,
      popCapTag,
      queueBadge,
      costEl,
      alloyEl,
      def,
      kind,
    } = entry;
    const cardShort = getDefShort(def, localFactionId);
    const prereqsMet = (def.prereq || []).every((p: string) => ownedTypes.has(p) || isResearchDone(p));
    const alloy = team.alloy ?? 0;
    const core = kind === 'unit' && def.id === 'leviathan' ? commandCoreOffer(sim, playerTeam) : null;
    const { vtx: effCost, alloy: effAlloyCost } = getEffectiveItemCost(sim, playerTeam, kind, core ?? def);
    const shortfall = computeBuildShortfall(effCost, effAlloyCost, credits, alloy);
    const affordable = !shortfall.isShort;
    const costText = `$${effCost}`;
    const alloyText = effAlloyCost > 0 ? `${effAlloyCost}A` : '';
    const popCost = kind === 'unit' ? (core?.popCost ?? def.popCost ?? 1) : 0;
    const isPopCapped = Boolean(
      popCost > 0 &&
      kind === 'unit' &&
      popUsage &&
      popUsedQueued + popCost > popCap &&
      !(mcvPopExempt && (def.id === 'mcv' || def.isMcv))
    );
    const btMult =
      typeof sim.doomsday?.getBuildTimeMult === 'function' ? sim.doomsday.getBuildTimeMult(kind, def.id) : 1;
    const effBuildTime = Math.max(0.01, def.buildTime * btMult);
    const capFailure =
      kind === 'building' && def.id === 'superweapon'
        ? (sim.doomsday?.getCatalystCapFailure?.(playerTeam, 'superweapon', { includeReadyAndQueue: true }) ?? null)
        : null;
    const isCapBlocked = Boolean(capFailure);

    let pct = 0;
    let count = 0;
    let isPlacingState = false;
    let isDone = false;

    if (kind === 'building') {
      const activeBuild = constructingByType.get(def.id);
      if (placingType === def.id || readyBuilding === def.id) {
        isPlacingState = true;
        pct = activeBuild ? clamp(activeBuild.maxProg * 100, 0, 100) : 100;
        count = activeBuild ? activeBuild.count : 0;
      } else if (activeBuild) {
        pct = clamp(activeBuild.maxProg * 100, 0, 100);
        count = activeBuild.count;
      } else {
        const info = readQueueInfo(bQueue, def.id, effBuildTime);
        pct = info.pct;
        count = info.count;
      }
    } else if (kind === 'research') {
      isDone = isResearchDone(def.id);
      if (isDone) {
        pct = 100;
      } else {
        const info = readQueueInfo(rQueue, def.id, effBuildTime);
        pct = info.pct;
        count = info.count;
      }
    } else {
      const q = def.category === 'droid' ? dQueue : vQueue;
      const trainer = def.category === 'vehicle' ? def.trainedAt || 'factory' : null;
      const info = readQueueInfo(q, def.id, effBuildTime, trainer);
      pct = info.pct;
      count = info.count;
    }

    const pctRounded = Math.round(clamp(pct, 0, 100));
    const cardState = getBuildCardState({
      kind,
      // A queued flagship keeps its progress overlay when the last Core is reserved.
      prereqsMet: prereqsMet && (core?.coreId !== null || count > 0),
      isDone,
      isPlacing: isPlacingState,
      inProgress: pct > 0 || count > 0,
      isShort: !affordable,
      isPopCapped,
    });
    const isLockedCard = cardState === 'locked';
    const isActiveCard = cardState === 'constructing' || cardState === 'training';
    const unaff = cardState === 'short';
    const stateKey = `${isLockedCard ? 1 : 0}|${isDone ? 1 : 0}|${isPlacingState ? 1 : 0}|${isActiveCard ? 1 : 0}|${isPopCapped ? 1 : 0}|${isCapBlocked ? 1 : 0}|${popCost}|${unaff ? shortfall.label : ''}|${count}|${costText}|${alloyText}|${pctRounded}|${cardShort}|${core?.coreId === null}`;
    if (entry._lastStateKey === stateKey) continue;
    entry._lastStateKey = stateKey;

    if (nameEl) writeText(nameEl, cardShort);
    if (core && entry.powerEl) {
      writeText(entry.powerEl, core.coreId === 0 ? `${def.buildTime}s` : `${def.buildTime}s · ◆1`);
    }
    writeText(costEl, costText);
    writeText(alloyEl, alloyText);

    if (btn.dataset.cardState !== cardState) btn.dataset.cardState = cardState;
    const cardReason = isDone
      ? 'done'
      : isLockedCard
        ? 'locked'
        : isPopCapped
          ? 'pop_cap'
          : isCapBlocked
            ? 'cap_blocked'
            : unaff
              ? shortfall.shortVtx > 0 && shortfall.shortAlloy > 0
                ? 'short_credits_and_alloy'
                : shortfall.shortAlloy > 0
                  ? 'short_alloy'
                  : 'short_credits'
              : isPlacingState
                ? 'placing'
                : isActiveCard
                  ? 'active'
                  : 'ready';
    if (btn.dataset.cardReason !== cardReason) btn.dataset.cardReason = cardReason;
    if (core?.coreId === null && prereqsMet) {
      btn.setAttribute('aria-description', t('uiHud.ascendance.needCore', undefined, 'Need 1 Core'));
    } else if (core?.coreId) {
      const requirement = t('uiHud.support.coreCost', undefined, '1 Singularity Core');
      btn.setAttribute('aria-description', unaff ? `${requirement} · ${shortfall.label}` : requirement);
    } else if (unaff && shortfall.label) {
      btn.setAttribute('aria-description', shortfall.label);
    } else {
      btn.removeAttribute('aria-description');
    }
    btn.disabled = isDone || isPopCapped || isCapBlocked;
    btn.setAttribute('aria-disabled', String(isLockedCard || isDone || isPopCapped || isCapBlocked));
    btn.classList.toggle('locked', isLockedCard);
    btn.classList.toggle('lk', isLockedCard);
    btn.classList.toggle('is-pop-capped', prereqsMet && !isDone && isPopCapped);
    btn.classList.toggle('is-cap-blocked', prereqsMet && !isDone && isCapBlocked);
    btn.classList.toggle('research-done', isDone);
    btn.classList.toggle('active-build', isActiveCard);
    btn.classList.toggle('ab', isActiveCard);
    btn.classList.toggle('ready-place', isPlacingState);
    btn.classList.toggle('pc', isPlacingState);
    btn.classList.toggle('na', unaff);

    costEl.classList.toggle('unaffordable', unaff && shortfall.shortVtx > 0);
    costEl.classList.toggle('is-short', unaff && shortfall.shortVtx > 0);
    alloyEl.classList.toggle('is-short', unaff && shortfall.shortAlloy > 0);

    if (kind === 'unit') {
      const localFaction =
        this._lastSim?.teams?.[this._lastSim?.localTeam ?? this._lastSim?.playerTeam ?? 0]?.faction ||
        this._activeFaction ||
        'ironbloom';
      btn.removeAttribute('title');
      if (prereqsMet && !isDone && isPopCapped) {
        btn.setAttribute(
          'aria-label',
          t(
            'uiHud.prod.unitPopCapAria',
            { name: cardShort, yard: getDefShort(BUILDINGS.yard, localFaction).toUpperCase() },
            `${cardShort} — POP CAP — UPGRADE ${getDefShort(BUILDINGS.yard, localFaction).toUpperCase()}`
          )
        );
      } else {
        btn.removeAttribute('aria-label');
      }
    }

    if (popBadge) {
      writeText(popBadge, `${formatNumber(popCost)}P`);
      popBadge.classList.toggle('is-capped', isPopCapped);
    }
    if (popCapTag) {
      popCapTag.hidden = !(prereqsMet && !isDone && isPopCapped);
    }

    pctOverlayEl.hidden = !isActiveCard;
    if (isActiveCard) {
      writeText(pctLabelEl, `${pctRounded}%`);
      pctBarEl.style.width = `${pctRounded}%`;
    }

    readyTag.hidden = !isPlacingState;
    lockOverlayEl.hidden = !isLockedCard;
    shortfallEl.hidden = !unaff;
    if (unaff) {
      writeText(shortfallTextEl, shortfall.label);
    }

    if (doneTag) doneTag.hidden = !isDone;
    // Training shows its queue (×1 and up); construction shows a count only for several sites.
    if (count > (kind === 'building' ? 1 : 0) && !isDone) {
      queueBadge.hidden = false;
      writeText(queueBadge, `×${count}`);
    } else {
      queueBadge.hidden = true;
    }
  }
}

export function renderBuildInfoCard(
  this: HUDController,
  kind: string,
  def: HudEntityDef | null | undefined,
  sim: HudSimLike | null | undefined,
  hotkey = ''
): void {
  const card = this.buildInfoCard;
  if (!card || !def) return;
  if (presentInfoCard(card, 'build')) this._lastBuildInfoKey = '';
  if (kind === 'dock' || kind === 'power') return renderDockOrPowerInfo.call(this, kind, sim, def, hotkey, card);
  const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
  const team = sim?.teams?.[playerTeam] || {};
  const credits = team.credits ?? 0;
  const alloy = team.alloy ?? 0;
  const factionDef = FACTIONS[(team.faction || team.factionId || 'ironbloom') as FactionId];

  const ownedTypes = new Set<string>();
  for (const b of sim?.buildings || []) {
    if (b && !b.dead && b.hp > 0 && b.team === playerTeam) ownedTypes.add(b.type);
  }
  const factionId = factionDef?.id || team.faction || this._activeFaction || 'ironbloom';
  const infoRosterView = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
  const isResearchDone = (id: string): boolean => {
    if (sim && typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
    const r = team.research;
    if (!r) return false;
    return r instanceof Set ? r.has(id) : Array.isArray(r) ? r.includes(id) : Boolean(r[id]);
  };
  const prereqList: string[] = def.prereq || [];
  let prereqMask = '';
  let prereqsMet = true;
  for (let i = 0; i < prereqList.length; i++) {
    const p = prereqList[i];
    const met = ownedTypes.has(p) || isResearchDone(p);
    prereqMask += met ? '1' : '0';
    if (!met) prereqsMet = false;
  }

  const core = kind === 'unit' && def.id === 'leviathan' && sim ? commandCoreOffer(sim, playerTeam) : null;
  if (core) {
    prereqMask += `:${core.coreId}:${core.banked}:${core.ascendance}`;
    if (core.coreId === null) prereqsMet = false;
  }
  const { vtx: effCost, alloy: effAlloy } = getEffectiveItemCost(sim, playerTeam, kind, core ?? def);
  const popUsage = kind === 'unit' && typeof sim?.getPopUsage === 'function' ? sim.getPopUsage(playerTeam) : null;
  const popCost = kind === 'unit' ? (core?.popCost ?? def.popCost ?? 1) : 0;
  const popBlocked = Boolean(
    popCost > 0 &&
    popUsage &&
    (popUsage.used || 0) + (popUsage.queued || 0) + popCost > (popUsage.cap ?? YARD_TIERS?.[4]?.popCap ?? 280) &&
    !sim?.isMcvPopCapExempt?.(playerTeam, def.id)
  );
  const doneItem = kind === 'research' && isResearchDone(def.id);
  const isReady = team.readyBuilding === def.id;
  const yardTier = team.yardTier ?? 1;
  const btMult =
    typeof sim?.doomsday?.getBuildTimeMult === 'function' ? sim.doomsday.getBuildTimeMult(kind, def.id) : 1;
  const effBuildTime = Math.round(def.buildTime * btMult * 10) / 10;
  const capFailure =
    kind === 'building' && def.id === 'superweapon'
      ? (sim?.doomsday?.getCatalystCapFailure?.(playerTeam, 'superweapon', { includeReadyAndQueue: true }) ?? null)
      : null;
  const lackVtx = credits < effCost;
  const lackAlloy = alloy < effAlloy;
  const canToggleInPlace = typeof card.querySelector === 'function';
  const cardKey = `${kind}:${def.id}:${hotkey}:${factionId}:${infoRosterView.key}:${effCost}:${effAlloy}:${effBuildTime}:${capFailure ? `${capFailure.have}/${capFailure.need}` : ''}:${prereqMask}:${doneItem ? 1 : 0}:${isReady ? 1 : 0}:${popBlocked ? 1 : 0}:${yardTier}${canToggleInPlace ? '' : `:${lackVtx ? 1 : 0}:${lackAlloy ? 1 : 0}`}`;
  if (this._lastBuildInfoKey === cardKey) {
    if (canToggleInPlace) {
      this._buildInfoVtxChip?.classList?.toggle('lack', lackVtx);
      this._buildInfoAlloyChip?.classList?.toggle('lack', lackAlloy);
    }
    return;
  }
  this._lastBuildInfoKey = cardKey;

  const stats: Array<[string, string]> = [];
  if (def.hp) stats.push([t('uiHud.info.stat.hp', undefined, 'HP'), String(def.hp)]);
  if (def.storage) stats.push([t('uiHud.info.stat.cap', undefined, 'CAP'), `+${def.storage}`]);
  if (def.alloyStorage) stats.push([t('uiHud.stats.label.alloyCap', undefined, 'ALLOY CAP'), `+${def.alloyStorage}`]);
  if (def.healRate) stats.push([t('uiHud.info.stat.repair', undefined, 'REPAIR'), `${def.healRate} HP/s`]);
  if (def.speed) stats.push([t('uiHud.stats.label.speed', undefined, 'SPEED'), `${def.speed}`]);
  if (!def.isSalvager && def.cargoCapacity)
    stats.push([t('uiHud.info.stat.cargo', undefined, 'CARGO'), `${def.cargoCapacity} VTX`]);
  if (def.isSalvager && def.harvestRate)
    stats.push([t('uiHud.stats.label.salvage', undefined, 'SALVAGE'), `${def.harvestRate.toFixed(1)}/s`]);
  if (def.isSalvager && def.cargoCapacity) {
    stats.push([
      t('uiHud.stats.label.cargoCap', undefined, 'CARGO CAP'),
      t('uiHud.info.unit.scrap', { value: def.cargoCapacity }, `${def.cargoCapacity} SCRAP`),
    ]);
  }
  if (def.sight) {
    stats.push([
      t('uiHud.stats.label.sight', undefined, 'SIGHT'),
      t('uiHud.info.unit.tiles', { value: def.sight }, `${def.sight} TILES`),
    ]);
  }
  if (def.weapon) {
    const w = def.weapon;
    const dps = w.cooldown ? Math.round((w.damage / w.cooldown) * 10) / 10 : w.damage;
    stats.push([t('uiHud.info.stat.damage', undefined, 'DAMAGE'), `${w.damage} (${dps}/s)`]);
    stats.push([
      t('uiHud.stats.label.range', undefined, 'RANGE'),
      // World units, as in the inspector. Sight is in tiles, which are two units wide.
      `${w.minRange ? `${w.minRange}–${w.range}` : w.range}u`,
    ]);
    if (w.splash) stats.push([t('uiHud.info.stat.splash', undefined, 'SPLASH'), `${w.splash} T`]);
    if (w.empDuration) stats.push([t('uiHud.info.stat.empStun', undefined, 'EMP STUN'), `${w.empDuration}s`]);
  }
  if (def.radResist != null) {
    stats.push([t('uiHud.stats.label.radShld', undefined, 'RAD SHLD'), `${Math.round(def.radResist * 100)}%`]);
  }

  const bonuses: string[] = [];
  appendProductionStats.call(this, kind, def, factionId, bonuses, infoRosterView, stats, core, factionDef);

  const prereqNames = prereqList.map((p: string) => {
    const pDef =
      (BUILDINGS as Record<string, HudEntityDef>)[p] ||
      (RESEARCH as Record<string, HudEntityDef>)[p] ||
      (UNITS as Record<string, HudEntityDef>)[p];
    const pName = pDef ? getDefName(pDef, factionId) : p.toUpperCase();
    const met = ownedTypes.has(p) || isResearchDone(p);
    return formatRequirement(pName, met, Boolean((RESEARCH as Record<string, unknown>)[p]));
  });

  if (core && core.coreId !== 0) {
    prereqNames.push(
      core.coreId === null
        ? t('uiHud.ascendance.needCore', undefined, 'Need 1 Core')
        : formatRequirement(t('uiHud.support.coreCost', undefined, '1 Singularity Core'), true, false)
    );
  }
  const pwrChip =
    kind === 'building' && def.power
      ? `<span class="ch info-cost-chip ${def.power >= 0 ? 'pwr-gen' : 'pwr-use'}">${def.power >= 0 ? `+${def.power}` : def.power} ${t('uiHud.resource.pwr', undefined, 'PWR')}</span>`
      : '';
  const alloyChip =
    effAlloy > 0
      ? `<span class="ch info-cost-chip alloy ${lackAlloy ? 'lack' : ''}">${effAlloy} ${t('uiHud.resource.alloy', undefined, 'ALLOY')}</span>`
      : '';
  const popChip =
    kind === 'unit'
      ? `<span class="ch info-cost-chip pop ${popBlocked ? 'lack' : ''}">${formatNumber(popCost)} ${t('uiHud.resource.pop', undefined, 'POP')}</span>`
      : '';
  if (capFailure) {
    const capHave = capFailure.have ?? 0;
    const capNeed = capFailure.need ?? 0;
    bonuses.unshift(
      t(
        'uiHud.info.catalystCapReached',
        { have: capHave, need: capNeed },
        `CATALYST CAP REACHED (${capHave}/${capNeed})`
      )
    );
  } else if (popBlocked) {
    bonuses.unshift(
      infoRosterView.restricted && yardTier >= infoRosterView.maxYardTier
        ? 'POP CAP'
        : t(
            'uiHud.prod.popCapUpgradeYard',
            { yard: getDefShort(BUILDINGS.yard, factionId).toUpperCase() },
            `POP CAP — UPGRADE ${getDefShort(BUILDINGS.yard, factionId).toUpperCase()}`
          )
    );
  }

  const stateLabel = doneItem
    ? t('uiHud.prod.online', undefined, 'ONLINE')
    : !prereqsMet
      ? t('uiHud.prod.locked', undefined, 'LOCKED')
      : isReady
        ? t('uiHud.prod.placing', undefined, 'PLACING')
        : capFailure
          ? t('uiHud.info.maxCap', undefined, 'MAX CAP')
          : kind === 'research'
            ? t('uiHud.info.researchBadge', undefined, 'RESEARCH')
            : t('uiHud.info.tierBadge', { tier: def.tier || 1 }, `TIER ${def.tier || 1}`);
  card.dataset.tone = kind === 'research' ? 'orchid' : !prereqsMet ? 'muted' : 'cyan';

  const reqLabel = t('uiHud.info.reqLabel', undefined, 'REQ:');
  const reqNone = t('uiHud.info.reqNone', undefined, 'NONE');
  const safeInfoDesc = formatHudCampaignDesc(
    sim,
    kind,
    def.id,
    getDefDesc(def, factionDef?.id || team.faction || 'ironbloom'),
    factionId
  );
  card.innerHTML = `
      <div class="info-card-head">
        <h3 class="info-card-title">${getDefName(def, factionDef?.id || team.faction || 'ironbloom')}</h3>
        <span class="ch info-card-tier ${!prereqsMet ? 'is-locked' : kind === 'research' ? 'is-orchid' : ''}">${stateLabel}</span>
      </div>
      <div class="info-card-costs">
        <span class="ch info-cost-chip vtx ${lackVtx ? 'lack' : ''}">$${effCost} ${t('uiHud.resource.vtx', undefined, 'VTX')}</span>
        ${alloyChip}
        ${popChip}
        ${pwrChip}
        <span class="ch info-cost-chip time">${effBuildTime}s</span>
      </div>
      <p class="info-card-desc">${safeInfoDesc}</p>
      ${stats.length ? `<div class="info-card-stats">${stats.map(([k, v]) => `<div class="info-stat"><span>${k}</span><span>${v}</span></div>`).join('')}</div>` : ''}
      ${bonuses.length ? `<div class="info-card-bonus">${bonuses.join(' · ')}</div>` : ''}
      <div class="info-card-req nm ${prereqsMet ? 'met' : 'locked'}">${reqLabel} ${prereqNames.length ? prereqNames.join(' + ') : reqNone}</div>
    `;
  this._buildInfoVtxChip = canToggleInPlace ? card.querySelector<HTMLElement>('.info-cost-chip.vtx') : null;
  this._buildInfoAlloyChip = canToggleInPlace ? card.querySelector<HTMLElement>('.info-cost-chip.alloy') : null;
}

function appendProductionStats(
  this: HUDController,
  kind: string,
  def: HudEntityDef,
  factionId: any,
  bonuses: string[],
  infoRosterView: CampaignHudRosterView,
  stats: [string, string][],
  core: import('../../game/sim/commandCore.js').CommandCoreOffer | null,
  factionDef: import('../../game/types.js').FactionDef
): void {
  if (kind === 'building') {
    if (def.spawnsHarvester) {
      const harv = getDefName(UNITS.harvester, factionId);
      bonuses.push(
        t('uiHud.info.bonus.freeHarvester', { name: harv }, `Comes with 1 free ${harv} when construction finishes.`)
      );
    }
    if (def.id === 'refinery') {
      bonuses.push(
        infoRosterView.restricted && infoRosterView.maxFacilityTier < 3
          ? `Refines Raw Vitrix into Credits (${FACILITY_TIERS.refinery[1].processRate}/s base).`
          : t(
              'uiHud.info.bonus.refinery',
              { rate: FACILITY_TIERS.refinery[1].processRate },
              `Refines Raw Vitrix into credits at ${FACILITY_TIERS.refinery[1].processRate}/s before upgrades (T1–T3).`
            )
      );
    }
    if (def.id === 'extractor') {
      bonuses.push(
        SALVAGE_SMELTER_RATE > 0
          ? t(
              'uiHud.info.bonus.extractorTrickle',
              { rate: SALVAGE_SMELTER_RATE },
              `Supplies ${SALVAGE_SMELTER_RATE} Alloy/s for advanced technology.`
            )
          : infoRosterView.restricted && infoRosterView.maxFacilityTier < 3
            ? `Includes 1 free ${getDefName(UNITS.salvager, factionId)} & smelts Raw Scrap into Alloy (${FACILITY_TIERS.extractor[1].processRate.toFixed(1)}/s base).`
            : t(
                'uiHud.info.bonus.extractorSalvager',
                {
                  name: getDefName(UNITS.salvager, factionId),
                  rate: FACILITY_TIERS.extractor[1].processRate.toFixed(1),
                },
                `Comes with 1 free ${getDefName(UNITS.salvager, factionId)}. Smelts Raw Scrap into Alloy at ${FACILITY_TIERS.extractor[1].processRate.toFixed(1)}/s before upgrades (T1–T3).`
              )
      );
      bonuses.push(
        t(
          'uiHud.info.bonus.extractorValve',
          {
            vtxPerAlloy: SMELTER_VTX_PER_ALLOY,
            rate: SMELTER_ALLOY_PER_SEC,
            pct: Math.round(SMELTER_VTX_RESERVE_FRAC * 100),
          },
          `When Raw Scrap runs out and VTX storage is at least ${Math.round(SMELTER_VTX_RESERVE_FRAC * 100)}% full, the smelter can turn ${SMELTER_VTX_PER_ALLOY} VTX into 1 Alloy at up to ${SMELTER_ALLOY_PER_SEC}/s.`
        )
      );
    }
    if (def.id === 'repairbay') {
      const droneMax = def.droneMax || 6;
      bonuses.push(
        t(
          'uiHud.info.bonus.repairbay',
          { count: droneMax, rate: def.healRate },
          'Each of the {count} repair drones covers your whole base and uses Alloy to restore {rate} HP/s. Lost drones regenerate.'
        )
      );
    }
    if (def.id === 'wonder') bonuses.push(wonderRepairDetails(factionId));
    if (def.id === 'hive') {
      bonuses.push(
        t(
          'uiHud.info.bonus.hive',
          undefined,
          'Keeps 80 drones in reserve and sends out 18 at a time. Survivors return after each attack (range 16.5).'
        )
      );
    }
    if (def.id === 'artillery') {
      const minR = def.weapon?.minRange ?? 6;
      const pct = Math.round(((def.weapon?.bonusVsSiege ?? 1.5) - 1) * 100);
      bonuses.push(
        t(
          'uiHud.info.bonus.artillery',
          { minRange: minR, pct },
          `Counter-battery fire against ground targets only. +${pct}% against siege units, with a ${minR}-tile blind spot.`
        )
      );
    }
    if (def.id === 'emptower') {
      const key = formatKeyCodeLabel(this._keybinds.powerEmp);
      const name = getDefName(POWERS.emp_shockwave, factionId);
      bonuses.push(
        t('uiHud.info.bonus.emptower', { key, name }, `Intercepts drone swarms and unlocks [${key}] ${name}.`)
      );
    }
    if (def.id === 'radar') {
      const key = formatKeyCodeLabel(this._keybinds.powerRecon);
      const name = getDefName(POWERS.recon_sweep, factionId);
      bonuses.push(t('uiHud.info.bonus.radar', { key, name }, `Reveals the minimap and unlocks [${key}] ${name}.`));
    }
    if (def.id === 'superweapon') {
      const key = formatKeyCodeLabel(this._keybinds.powerCatalyst);
      const name = getDefName(POWERS.catalyst_strike, factionId);
      bonuses.push(
        t('uiHud.info.bonus.superweapon', { key, name }, `Unlocks [${key}] ${name} while the grid has power.`)
      );
    }
  } else if (kind === 'unit') {
    const w = def.weapon;
    if ((w?.bonusVsAir ?? 0) > 1) {
      const pct = Math.round((w.bonusVsAir - 1) * 100);
      bonuses.push(t('uiHud.info.bonus.vsAirSwarms', { pct }, `+${pct}% vs Air & Swarms`));
    }
    if ((w?.bonusVsVehicle ?? 0) > 1) {
      const pct = Math.round((w.bonusVsVehicle - 1) * 100);
      bonuses.push(t('uiHud.stats.trait.vsArmor', { pct }, `+${pct}% vs Armor`));
    }
    if ((w?.bonusVsSiege ?? 0) > 1) {
      const pct = Math.round((w.bonusVsSiege - 1) * 100);
      bonuses.push(t('uiHud.info.bonus.vsSiege', { pct }, `+${pct}% vs Siege`));
    }
    if ((w?.bonusVsBuilding ?? 0) > 1) {
      const pct = Math.round((w.bonusVsBuilding - 1) * 100);
      bonuses.push(t('uiHud.info.bonus.vsStructures', { pct }, `+${pct}% vs Structures`));
    }
    if ((w?.bonusVsDroid ?? 0) > 1) {
      const pct = Math.round((w.bonusVsDroid - 1) * 100);
      const droidsLbl = getUiTabLabel('droids', factionId);
      bonuses.push(t('uiHud.info.bonus.vsDroidsTab', { pct, label: droidsLbl }, `+${pct}% vs ${droidsLbl}`));
    }
    if (w?.interceptsSwarms) {
      bonuses.push(t('uiHud.info.bonus.interceptsSwarms', undefined, 'Active Drone-Swarm & Missile Interception'));
    }
    if (def.id === 'logistics') {
      const drone = t(
        `lore.${factionId}.unit.logistics.drone`,
        undefined,
        t('uiHud.inspector.drones', undefined, 'DRONES')
      );
      stats.push([drone, `${LOGISTICS.droneCount} × ${LOGISTICS.droneHp} HP`]);
      stats.push([
        t('uiHud.info.stat.repair', undefined, 'REPAIR'),
        `${LOGISTICS.droneCount} × ${LOGISTICS.healRate} HP/s`,
      ]);
      stats.push([
        t('uiHud.stats.label.range', undefined, 'RANGE'),
        t('uiHud.info.unit.tiles', { value: LOGISTICS.radius / TILE_SIZE }, '{value} TILES'),
      ]);
    }
    if (core) {
      stats.push([
        t('uiHud.stats.label.range', undefined, 'RANGE'),
        t('uiHud.info.unit.tiles', { value: def.commandAuraRadius / TILE_SIZE }, '{value} TILES'),
      ]);
      if (core.coreId === 0) bonuses.push(t('uiHud.support.sealed', undefined, 'Sealed reactor'));
      if (core.coreId && core.banked <= 3) {
        bonuses.push(
          t('uiHud.support.coreTier', { from: core.banked, to: core.banked - 1 }, 'Vault T{from} → T{to} on deployment')
        );
      }
      if (core.coreId && core.ascendance)
        bonuses.push(t('uiHud.support.coreVictory', undefined, 'Deployment ends Ascendance'));
    }
    if (def.maglev && w) {
      bonuses.push(t('uiHud.info.bonus.maglev', undefined, 'Maglev Hover Chassis + Hypersonic Railgun'));
    }
    if (def.isEngineer) {
      bonuses.push(t('uiHud.info.bonus.engineer', undefined, 'Instantly captures Salvage Relays and enemy structures'));
      bonuses.push(sapperRepairDetails());
    }
    if (factionDef && !core && def.id !== 'logistics') {
      const facName = getLocalizedFactionName(factionDef.id);
      const facTagline = getLocalizedFactionDesc(factionDef.id, factionDef.tagline);
      bonuses.push(`${facName}: ${facTagline}`);
    }
  } else if (kind === 'research') {
    if (def.uiCategory === 'edicts') {
      bonuses.push(
        t(
          'uiHud.info.bonus.edictResearch',
          undefined,
          'Unlocks a reusable Commander Edict with a 45s duration and 90s cooldown.'
        )
      );
    } else {
      bonuses.push(
        t(
          'uiHud.info.bonus.permResearch',
          undefined,
          'This permanent upgrade applies to your entire faction, including units you train later.'
        )
      );
    }
  }
}

function renderDockOrPowerInfo(
  this: HUDController,
  kind: string,
  sim: HudSimLike | null | undefined,
  def: HudEntityDef,
  hotkey: string,
  card: HTMLElement
): void {
  if (kind === 'dock') {
    const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const factionId = sim?.teams?.[playerTeam]?.faction || this._activeFaction || 'ironbloom';
    const dockRoster = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
    let title = def.name;
    let desc = def.desc || '';
    if (def.id === 'dock_home') {
      const yardName = getDefName(BUILDINGS.yard, factionId);
      const mcvShort = getDefShort(UNITS.mcv, factionId);
      title = t('uiHud.dock.jumpToYardTitle', { yard: yardName }, `Jump to ${yardName}`);
      desc =
        dockRoster.restricted && !dockRoster.canPackYard && !dockRoster.itemsByTab.vehicles.includes('mcv')
          ? `Centers the tactical camera on your primary ${yardName}.`
          : t(
              'uiHud.dock.jumpToYardDesc',
              { yard: yardName, mcv: mcvShort },
              `Centers the camera on your main ${yardName} or ${mcvShort}.`
            );
    } else if (def.id === 'dock_harv' || def.id === 'dock_salv') {
      const harvName = getDefName(def.id === 'dock_harv' ? UNITS.harvester : UNITS.salvager, factionId);
      title = t('uiHud.dock.cycleHarvTitle', { harv: harvName }, `Cycle ${harvName}s`);
      desc = t(
        'uiHud.dock.cycleHarvDesc',
        { harv: harvName },
        `Selects the next active ${harvName} and centers the camera on it.`
      );
    } else if (def.id === 'dock_army') {
      const droidsTab = getUiTabLabel('droids', factionId).toLowerCase();
      const vehTab = getUiTabLabel('vehicles', factionId).toLowerCase();
      desc =
        dockRoster.restricted && dockRoster.hasHiddenFuturePlans
          ? 'Selects all combat units under your command.'
          : t(
              'uiHud.dock.armyDynamicDesc',
              { droids: droidsTab, vehicles: vehTab },
              `Selects all your combat units, including ${droidsTab}, ${vehTab} and aircraft.`
            );
    }
    const liveKey = this._getHotkeyForDefId(def.id) || hotkey;
    const dockKey = `dock:${def.id}:${factionId}:${dockRoster.key}:${title}:${liveKey || def.tierText || ''}`;
    if (this._lastBuildInfoKey === dockKey) return;
    this._lastBuildInfoKey = dockKey;
    this._buildInfoVtxChip = null;
    this._buildInfoAlloyChip = null;
    const tierBadge = liveKey
      ? t('uiHud.info.hotkeyBadge', { key: liveKey }, `HOTKEY [${liveKey}]`)
      : def.tierText || t('uiHud.info.tacticalFallback', undefined, 'TACTICAL');
    card.innerHTML = `
        <div class="info-card-head">
          <h3 class="info-card-title">${title}</h3>
          <span class="info-card-tier">${tierBadge}</span>
        </div>
        <p class="info-card-desc">${desc}</p>
      `;
    return;
  }
  if (kind === 'power') {
    const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const team = sim?.teams?.[playerTeam] || {};
    const factionId = team.faction || this._activeFaction || 'ironbloom';
    const powerRoster = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
    if (powerRoster.restricted && !powerRoster.visiblePowers.includes(def.id as CampaignPowerId)) {
      return;
    }
    const { ownedTypes, onlineTypes } = this._collectCompletedBuildingSets(sim, playerTeam);
    const prereqs: string[] = def.prereq || [];
    const prereqsMet = prereqs.every((p) => ownedTypes.has(p));
    const onlineMet = prereqs.every((p) => onlineTypes.has(p));
    const cd = typeof sim?.getPowerCooldown === 'function' ? Math.max(0, sim.getPowerCooldown(playerTeam, def.id)) : 0;
    const fullCd =
      typeof sim?.getPowerFullCooldown === 'function'
        ? sim.getPowerFullCooldown(playerTeam, def.id)
        : Number(def.cooldown || 45);
    const cdBucket = cd > 0.05 ? Math.ceil(cd) : 0;
    const pwrKey = `power:${def.id}:${factionId}:${hotkey}:${prereqsMet ? 1 : 0}:${onlineMet ? 1 : 0}:${team.lowPower ? 1 : 0}:${cdBucket}:${fullCd}:${ownedTypes.size}`;
    if (this._lastBuildInfoKey === pwrKey) return;
    this._lastBuildInfoKey = pwrKey;
    this._buildInfoVtxChip = null;
    this._buildInfoAlloyChip = null;
    const stats: Array<[string, string]> = [];
    stats.push([t('uiHud.info.stat.cooldown', undefined, 'COOLDOWN'), `${Math.round(fullCd)}s`]);
    if (def.radiusTiles) {
      stats.push([
        t('uiHud.info.stat.radius', undefined, 'RADIUS'),
        t('uiHud.info.unit.tiles', { value: def.radiusTiles }, `${def.radiusTiles} TILES`),
      ]);
    }
    if (def.damage) stats.push([t('uiHud.info.stat.damage', undefined, 'DAMAGE'), `${def.damage}`]);
    if (def.duration) stats.push([t('uiHud.info.stat.duration', undefined, 'DURATION'), `${def.duration}s`]);
    if (def.empDuration) stats.push([t('uiHud.info.stat.empStun', undefined, 'EMP STUN'), `${def.empDuration}s`]);
    const prereqNames = prereqs.map((p: string) => {
      const pDef = (BUILDINGS as Record<string, HudEntityDef>)[p];
      const pName = pDef ? getDefName(pDef, factionId) : p.toUpperCase();
      return formatRequirement(pName, ownedTypes.has(p), false);
    });
    const statusText = !prereqsMet
      ? t('uiHud.prod.locked', undefined, 'LOCKED')
      : !onlineMet
        ? t('uiHud.power.offline', undefined, 'OFFLINE')
        : def.id === 'catalyst_strike' && team.lowPower
          ? t('uiHud.power.lowPower', undefined, 'LOW POWER')
          : cd > 0.05
            ? t('uiHud.power.cdShort', { sec: Math.ceil(cd) }, `CD ${Math.ceil(cd)}s`)
            : t('uiHud.power.ready', undefined, 'READY');
    const keyPrefix = hotkey ? t('uiHud.info.keyPrefix', { key: hotkey }, `KEY [${hotkey}] · `) : '';
    const reqLabel = t('uiHud.info.reqLabel', undefined, 'REQ:');
    const reqNone = t('uiHud.info.reqNone', undefined, 'NONE');
    card.innerHTML = `
        <div class="info-card-head">
          <h3 class="info-card-title">${getDefName(def, factionId)}</h3>
          <span class="info-card-tier">${keyPrefix}${statusText}</span>
        </div>
        <p class="info-card-desc">${getDefDesc(def, factionId)}</p>
        ${stats.length ? `<div class="info-card-stats">${stats.map(([k, v]) => `<div class="info-stat"><span>${k}</span><span>${v}</span></div>`).join('')}</div>` : ''}
        <div class="info-card-req ${prereqsMet ? '' : 'locked'}">${reqLabel} ${prereqNames.length ? prereqNames.join(' + ') : reqNone}</div>
      `;
    return;
  }
}

export function collectCompletedBuildingSets(
  this: HUDController,
  sim: HudSimLike | null | undefined,
  playerTeam: number
): { ownedTypes: Set<string>; onlineTypes: Set<string> } {
  const ownedTypes = new Set<string>();
  const onlineTypes = new Set<string>();
  for (const b of sim?.buildings || []) {
    if (b && !b.dead && b.hp > 0 && b.team === playerTeam && (b.buildProgress ?? 1) >= 1) {
      ownedTypes.add(b.type);
      if (!b.poweredOff && (b.empTimer || 0) <= 1.5) onlineTypes.add(b.type);
    }
  }
  return { ownedTypes, onlineTypes };
}
