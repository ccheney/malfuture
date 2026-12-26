import { uiById, uiQuery, mountView } from '../deferredDom.js';
import { listenerOptions } from '../lifetime.js';
import { getLocalizedFactionShort } from '../../i18n/catalogFormat.js';
import { t } from '../../i18n/format.js';
import {
  FACTIONS,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  getDefName,
  getDefShort,
  getDefDesc,
  getTechTreeEraHeaders,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveResearchDef,
} from '../../game/config.js';
import { EMBLEM_SVGS } from '../hud.js';
import { attachFallbackTooltip } from '../popoverHelpers.js';
import { isTeamResearchDone } from '../../net/modeTelemetry.js';
import { type SimulationLike } from '../../game/types.js';
import {
  getTechNodeStatus,
  type TechEntityDef,
  type TechGraphNode,
  TECH_TREE_LAYOUT,
  getTechTreeUnlocks,
} from './viewModels.js';
import type { DialogsController } from './controller.js';

export function bindTechGraphControls(this: DialogsController): void {
  const techFilterBar = this.techFilterBar;
  if (techFilterBar) {
    techFilterBar.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('.tech-filter-btn');
        if (!btn) return;
        this._techFilter = btn.dataset.filter || 'all';
        for (const b of techFilterBar.querySelectorAll('.tech-filter-btn')) {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.classList.toggle('on', active);
          b.setAttribute('aria-pressed', String(active));
        }
        this._applyTechFilter();
        this.onUiClick();
      },
      listenerOptions(this)
    );
  }

  const viewport = this.techTreeViewport;
  if (viewport) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let scrollL = 0;
    let scrollT = 0;
    viewport.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('.tech-graph-node')) return;
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        scrollL = viewport.scrollLeft;
        scrollT = viewport.scrollTop;
        viewport.classList.add('is-panning');
        viewport.setPointerCapture?.(e.pointerId);
      },
      listenerOptions(this)
    );
    viewport.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        if (!dragging) return;
        viewport.scrollLeft = scrollL - (e.clientX - startX);
        viewport.scrollTop = scrollT - (e.clientY - startY);
      },
      listenerOptions(this)
    );
    const stopPan = (): void => {
      dragging = false;
      viewport.classList.remove('is-panning');
    };
    viewport.addEventListener('pointerup', stopPan, listenerOptions(this));
    viewport.addEventListener('pointercancel', stopPan, listenerOptions(this));
  }
}

export function applyTechFilter(this: DialogsController): void {
  if (!this.techTreeContainer) return;
  const f = this._techFilter || 'all';
  for (const node of this.techTreeContainer.querySelectorAll<HTMLElement>('.tech-graph-node')) {
    const match = f === 'all' || node.dataset.kind === f;
    node.classList.toggle('is-dimmed', !match);
    node.classList.toggle('is-filtered-out', !match);
  }
}

export function openTechTree(
  this: DialogsController,
  sim: (SimulationLike & Record<string, any>) | null | undefined,
  { currentlyPaused = false, focusNodeId = null }: { currentlyPaused?: boolean; focusNodeId?: string | null } = {}
): void {
  mountView('tech');
  if (!this.techDialog || this.techDialog.open) return;
  this._wasPausedBeforeModal = currentlyPaused;
  if (focusNodeId) {
    this._techSelectedId = focusNodeId;
  }
  this._renderTechTree(sim);
  this._markDialogOpened?.(this.techDialog);
  this.techDialog.showModal();
  this.onPauseChange(true);
  if (this.techTreeViewport) {
    if (focusNodeId && this.techTreeContainer) {
      const targetNode = Array.from(this.techTreeContainer.querySelectorAll<HTMLElement>('.tech-graph-node')).find(
        (el) => el.dataset.nodeId === focusNodeId
      );
      if (targetNode) {
        const vp = this.techTreeViewport;
        const left = parseFloat(targetNode.style.left || '0');
        const top = parseFloat(targetNode.style.top || '0');
        const w = parseFloat(targetNode.style.width || '180');
        const h = parseFloat(targetNode.style.height || '90');
        vp.scrollLeft = Math.max(0, left + w * 0.5 - (vp.clientWidth || 640) * 0.5);
        vp.scrollTop = Math.max(0, top + h * 0.5 - (vp.clientHeight || 420) * 0.5);
        return;
      }
    }
    this.techTreeViewport.scrollLeft = 0;
    this.techTreeViewport.scrollTop = 0;
  }
}

export function renderTechTree(
  this: DialogsController,
  sim: (SimulationLike & Record<string, any>) | null | undefined
): void {
  const container = this.techTreeContainer;
  if (!container) return;
  for (const cleanup of this._techTooltipCleanups) {
    try {
      cleanup();
    } catch {}
  }
  this._techTooltipCleanups = [];
  container.replaceChildren();
  const {
    nodeMap,
    ownedBuildings,
    isResearchDone,
    activeFaction,
    childrenMap,
    playerTeam,
    team,
    edgeEls,
    collectRelatives,
    nodeW,
    nodeH,
  } = drawTechGraph.call(this, sim, container);

  const nodeEls = new Map<string, HTMLButtonElement>();
  const renderInspector = (id: string): void => {
    if (!this.techInspector) return;
    const n = nodeMap.get(id) || nodeMap.get('yard');
    if (!n) return;
    const { def, kind, status, statusLabel, prereq, unlocks } = n;
    const costText =
      kind === 'power' ? 'NO COST' : `$${def.cost} VTX${def.alloyCost ? ` · ${def.alloyCost} ALLOY` : ''}`;
    const pwrText = kind === 'building' && def.power ? ` · ${def.power >= 0 ? `+${def.power}` : def.power}⚡` : '';
    const timeText = kind !== 'power' && def.buildTime ? ` · ${def.buildTime}s` : '';
    const prereqBadges = prereq.length
      ? prereq
          .map((p) => {
            const met = ownedBuildings.has(p) || isResearchDone(p);
            const pDef =
              (BUILDINGS as Record<string, TechEntityDef>)[p] ||
              (RESEARCH as Record<string, TechEntityDef>)[p] ||
              (UNITS as Record<string, TechEntityDef>)[p];
            const lbl = pDef ? getDefName(pDef, activeFaction) : p.toUpperCase();
            return `<span class="tech-insp-req ${met ? 'met' : 'miss'}">${met ? '✓' : '✕'} ${lbl}</span>`;
          })
          .join('')
      : '<span class="tech-insp-req met">✓ ORBITAL DROP</span>';
    const childIds = childrenMap.get(n.id) || [];
    const childUnlocks = childIds
      .map((cid) => nodeMap.get(cid))
      .filter((cn): cn is TechGraphNode => Boolean(cn))
      .map((cn) => `<span>${getDefName(cn.def, activeFaction)}</span>`);
    const allUnlockChips = [...(unlocks || []).map((u) => `<span>${u}</span>`), ...childUnlocks];
    const unlocksHtml = allUnlockChips.length ? allUnlockChips.join('') : '<span>Nothing further</span>';

    const canAct =
      Boolean(sim) &&
      ((kind === 'building' &&
        def.buildable &&
        typeof sim?.canQueueProduction === 'function' &&
        (sim.canQueueProduction(playerTeam, 'building', n.id) || team.readyBuilding === n.id)) ||
        (kind === 'research' &&
          typeof sim?.canQueueResearch === 'function' &&
          sim.canQueueResearch(playerTeam, n.id)) ||
        (kind === 'power' && n.prereqsMet));
    const dShort = getDefShort(def, activeFaction);
    const dName = getDefName(def, activeFaction);
    const dDesc = getDefDesc(def, activeFaction);
    const kindChip = kind === 'building' ? 'STRUCTURE' : kind === 'research' ? 'RESEARCH' : 'POWER';
    const actLabel =
      kind === 'building'
        ? team.readyBuilding === n.id
          ? 'PLACE STRUCTURE'
          : `BUILD ${dShort}`
        : kind === 'research'
          ? `RESEARCH ${dShort}`
          : `ARM ${dShort}`;

    this.techInspector.innerHTML = `
        <div class="tech-insp-meta">
          <span class="tech-insp-title">${dName}</span>
          <div class="tech-insp-chips">
            <span class="ch tech-node-badge ${status}">${statusLabel}</span>
            <span class="ch">${kindChip}</span>
          </div>
          <span class="nm tech-insp-cost">${costText}${pwrText}${timeText}</span>
        </div>
        <p class="tech-insp-desc">${dDesc}</p>
        <div class="tech-insp-right">
          <div class="tech-insp-block">
            <span class="lb">REQUIRES</span>
            <div class="tech-insp-reqs">${prereqBadges}</div>
          </div>
          <div class="tech-insp-block">
            <span class="lb">UNLOCKS</span>
            <div class="tech-insp-unlocks">${unlocksHtml}</div>
          </div>
          ${canAct ? `<button type="button" id="btn-tech-act" class="bt pr dialog-btn primary tech-act-btn">${actLabel}</button>` : ''}
        </div>
      `;
    const actBtn = uiById('btn-tech-act');
    if (actBtn) {
      actBtn.addEventListener('click', () => this.onTechAction(kind, n.id), listenerOptions(this));
    }
  };

  const setFocusNode = (focusId: string | null): void => {
    if (!focusId) {
      container.classList.remove('has-focus');
      for (const el of nodeEls.values()) {
        el.classList.remove('is-focused', 'is-ancestor', 'is-descendant');
      }
      for (const e of edgeEls) {
        e.path.classList.remove('is-edge-upstream', 'is-edge-downstream');
        e.port0.classList.remove('is-edge-upstream', 'is-edge-downstream');
        e.port1.classList.remove('is-edge-upstream', 'is-edge-downstream');
      }
      return;
    }

    const ancestors = collectRelatives(focusId, (id) => nodeMap.get(id)?.prereq || []);
    const descendants = collectRelatives(focusId, (id) => childrenMap.get(id) || []);
    container.classList.add('has-focus');

    for (const [id, el] of nodeEls.entries()) {
      el.classList.toggle('is-focused', id === focusId);
      el.classList.toggle('is-ancestor', ancestors.has(id));
      el.classList.toggle('is-descendant', descendants.has(id));
    }

    const upNodes = new Set([focusId, ...ancestors]);
    const downNodes = new Set([focusId, ...descendants]);
    for (const e of edgeEls) {
      const isUp = upNodes.has(e.from) && upNodes.has(e.to);
      const isDown = downNodes.has(e.from) && downNodes.has(e.to);
      e.path.classList.toggle('is-edge-upstream', isUp);
      e.path.classList.toggle('is-edge-downstream', !isUp && isDown);
      e.port0.classList.toggle('is-edge-upstream', isUp);
      e.port0.classList.toggle('is-edge-downstream', !isUp && isDown);
      e.port1.classList.toggle('is-edge-upstream', isUp);
      e.port1.classList.toggle('is-edge-downstream', !isUp && isDown);
    }
    renderInspector(focusId);
  };
  bindTechNodes.call(this, nodeMap, nodeW, nodeH, activeFaction, setFocusNode, container, nodeEls);

  const allFilterBtn = uiQuery<HTMLButtonElement>('#tech-filter-bar [data-filter="all"]');
  if (allFilterBtn) {
    allFilterBtn.textContent = t('uiFront.tech.filterAllCount', { count: nodeMap.size }, `ALL (${nodeMap.size})`);
  }
  const footerCountsEl = uiById('tech-footer-counts');
  if (footerCountsEl) {
    let ownedCount = 0;
    let activeCount = 0;
    let availCount = 0;
    let lockedCount = 0;
    for (const n of nodeMap.values()) {
      if (n.status === 'owned' || n.status === 'done') ownedCount++;
      else if (n.status === 'active-q' || n.status === 'placing') activeCount++;
      else if (n.status === 'available') availCount++;
      else lockedCount++;
    }
    footerCountsEl.textContent = t(
      'uiFront.tech.footerCounts',
      { owned: ownedCount, building: activeCount, available: availCount, locked: lockedCount },
      `${ownedCount} ONLINE · ${activeCount} BUILDING · ${availCount} AVAILABLE · ${lockedCount} LOCKED`
    );
  }

  this._applyTechFilter();
  const initialFocus = nodeMap.has(this._techSelectedId) ? this._techSelectedId : 'yard';
  this._techSelectedId = initialFocus;
  setFocusNode(initialFocus);
}

function bindTechNodes(
  this: DialogsController,
  nodeMap: Map<string, TechGraphNode>,
  nodeW: number,
  nodeH: number,
  activeFaction: string,
  setFocusNode: (focusId: string | null) => void,
  container: HTMLElement,
  nodeEls: Map<string, HTMLButtonElement>
): void {
  for (const n of nodeMap.values()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tech-graph-node ${n.status}`;
    btn.dataset.nodeId = n.id;
    btn.dataset.kind = n.kind;
    btn.style.left = `${n.x}px`;
    btn.style.top = `${n.y}px`;
    btn.style.width = `${nodeW}px`;
    btn.style.height = `${nodeH}px`;
    if (n.status === 'active-q') {
      btn.style.setProperty('--prog', `${(n.progressPct ?? 0).toFixed(1)}%`);
    }

    const icon = document.createElement('div');
    icon.className = 'tech-node-icon';
    const bakedUrl = this._factionIcons?.[n.id];
    if (bakedUrl) {
      icon.innerHTML = `<img class="tt-icon-img" src="${bakedUrl}" alt="" style="width:100%;height:100%;object-fit:contain;" draggable="false">`;
    } else {
      icon.innerHTML = (EMBLEM_SVGS as Record<string, string>)[n.id] || '';
    }

    const info = document.createElement('div');
    info.className = 'tech-node-info';

    const top = document.createElement('div');
    top.className = 'tech-node-top';
    const nameEl = document.createElement('span');
    nameEl.className = 'tech-node-name';
    nameEl.textContent = getDefShort(n.def, activeFaction);
    const badgeEl = document.createElement('span');
    badgeEl.className = `tech-node-badge ${n.status}`;
    badgeEl.textContent = n.statusLabel;
    top.append(nameEl, badgeEl);

    const subRow = document.createElement('div');
    subRow.className = 'tech-node-subrow';
    const kindEl = document.createElement('span');
    kindEl.className = 'tech-node-kind';
    kindEl.textContent =
      n.kind === 'building'
        ? t('uiFront.tech.kind.bldg', undefined, 'BLDG')
        : n.kind === 'research'
          ? t('uiFront.tech.kind.tech', undefined, 'TECH')
          : t('uiFront.tech.kind.pwr', undefined, 'PWR');
    const costEl = document.createElement('span');
    costEl.className = 'tech-node-cost';
    costEl.textContent =
      n.kind === 'power'
        ? t('uiFront.tech.ability', undefined, 'ABILITY')
        : `$${n.def.cost}${n.def.alloyCost ? ` · ${n.def.alloyCost}A` : ''}`;
    subRow.append(kindEl, costEl);

    info.append(top, subRow);

    if (n.unlocks && n.unlocks.length > 0) {
      const unlockRow = document.createElement('div');
      unlockRow.className = 'tech-node-unlocks';
      const maxInline = n.unlocks.length > 3 ? 2 : 3;
      for (const uTag of n.unlocks.slice(0, maxInline)) {
        const chip = document.createElement('span');
        chip.className = 'tech-unlock-chip';
        chip.textContent = uTag;
        unlockRow.appendChild(chip);
      }
      if (n.unlocks.length > maxInline) {
        const more = document.createElement('span');
        more.className = 'tech-unlock-chip is-more';
        more.textContent = `+${n.unlocks.length - maxInline}`;
        more.title = n.unlocks.join(', ');
        unlockRow.appendChild(more);
      }
      info.appendChild(unlockRow);
    } else {
      const descEl = document.createElement('div');
      descEl.className = 'tech-node-subdesc';
      descEl.textContent = getDefName(n.def, activeFaction);
      info.appendChild(descEl);
    }

    btn.append(icon, info);

    btn.addEventListener('mouseenter', () => setFocusNode(n.id), listenerOptions(this));
    btn.addEventListener('focus', () => setFocusNode(n.id), listenerOptions(this));
    btn.addEventListener(
      'mouseleave',
      () => {
        if (this._techSelectedId) setFocusNode(this._techSelectedId);
        else setFocusNode(null);
      },
      listenerOptions(this)
    );
    btn.addEventListener(
      'click',
      () => {
        this._techSelectedId = n.id;
        setFocusNode(n.id);
        this.onUiClick();
      },
      listenerOptions(this)
    );

    if (this.techNodeTooltip) {
      const tooltipPop = this.techNodeTooltip;
      const cleanup = attachFallbackTooltip(
        btn,
        tooltipPop,
        (_trigger, pop) => {
          const nodeName = getDefName(n.def, activeFaction);
          const nodeDesc = getDefDesc(n.def, activeFaction);
          const costStr =
            n.kind === 'power'
              ? t('uiFront.tech.ability', undefined, 'ABILITY')
              : n.def.alloyCost
                ? t(
                    'uiFront.tech.costVtxAlloy',
                    { cost: n.def.cost, alloy: n.def.alloyCost },
                    `$${n.def.cost} VTX · ${n.def.alloyCost} ALLOY`
                  )
                : t('uiFront.tech.costVtx', { cost: n.def.cost }, `$${n.def.cost} VTX`);
          const pwrStr =
            n.kind === 'building' && n.def.power ? ` · ${n.def.power >= 0 ? `+${n.def.power}` : n.def.power}⚡` : '';
          const reqNames = n.prereq.length
            ? n.prereq
                .map((p) => {
                  const pDef =
                    (BUILDINGS as Record<string, TechEntityDef>)[p] ||
                    (RESEARCH as Record<string, TechEntityDef>)[p] ||
                    (UNITS as Record<string, TechEntityDef>)[p];
                  return pDef ? getDefShort(pDef, activeFaction) : p.toUpperCase();
                })
                .join(', ')
            : t('uiFront.tech.orbitalDrop', undefined, 'Orbital Drop');
          pop.replaceChildren();
          const head = document.createElement('div');
          head.className = 'tech-tooltip-head';
          const titleEl = document.createElement('strong');
          titleEl.className = 'tech-tooltip-title';
          titleEl.textContent = nodeName;
          const stEl = document.createElement('span');
          stEl.className = `tech-node-badge ${n.status}`;
          stEl.textContent = n.statusLabel;
          head.append(titleEl, stEl);

          const metaEl = document.createElement('div');
          metaEl.className = 'tech-tooltip-meta';
          metaEl.textContent = t(
            'uiFront.tech.tooltipMeta',
            { cost: costStr, power: pwrStr, reqs: reqNames },
            `${costStr}${pwrStr} · Req: ${reqNames}`
          );

          const descNode = document.createElement('div');
          descNode.className = 'tech-tooltip-desc';
          descNode.textContent = nodeDesc;

          pop.append(head, metaEl, descNode);
        },
        { placement: 'top', gap: 8 }
      );
      this._techTooltipCleanups.push(cleanup);
    }

    container.appendChild(btn);
    nodeEls.set(n.id, btn);
  }
}

function drawTechGraph(
  this: DialogsController,
  sim: (SimulationLike & Record<string, any>) | null | undefined,
  container: HTMLElement
) {
  const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
  const team = sim?.teams?.[playerTeam] || sim?.players?.[playerTeam] || {};
  const ownedBuildings = new Set<string>();
  for (const b of sim?.buildings || []) {
    if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
      ownedBuildings.add(b.type);
    }
  }

  const queuedBuildings = new Set<string>((team.queues?.building || []).map((q: { type: string }) => q.type));
  if (team.readyBuilding) queuedBuildings.add(team.readyBuilding);
  const queuedResearch = new Set<string>(
    (team.queues?.research || []).map((q: { id?: string; type: string }) => q.id || q.type)
  );
  const buildingProgMap = new Map<string, number>();
  for (const q of team.queues?.building || []) {
    if (!q || buildingProgMap.has(q.type)) continue;
    const bt = Math.max(0.001, Number(q.buildTime ?? BUILDINGS[q.type]?.buildTime ?? 1));
    buildingProgMap.set(q.type, Math.max(0, Math.min(100, (Number(q.progress ?? 0) / bt) * 100)));
  }
  if (team.readyBuilding) {
    buildingProgMap.set(team.readyBuilding, 100);
  }
  const researchProgMap = new Map<string, number>();
  for (const q of team.queues?.research || []) {
    const id = q?.id || q?.type;
    if (!id || researchProgMap.has(id)) continue;
    const bt = Math.max(0.001, Number(q.buildTime ?? RESEARCH[id]?.buildTime ?? 1));
    researchProgMap.set(id, Math.max(0, Math.min(100, (Number(q.progress ?? 0) / bt) * 100)));
  }

  const isResearchDone = (id: string): boolean => isTeamResearchDone(sim, playerTeam, team, id);

  const activeFaction =
    sim?.teams?.[playerTeam]?.faction ||
    ((this.skirmishConfig?.playerFaction as string | undefined) === 'random'
      ? 'ironbloom'
      : (this.skirmishConfig?.playerFaction as string | undefined)) ||
    'ironbloom';
  const techTitleEl = uiById('tech-title');
  if (techTitleEl) {
    const fShort = FACTIONS[activeFaction]
      ? getLocalizedFactionShort(activeFaction, FACTIONS[activeFaction].shortName)
      : t('uiFront.tech.defaultFaction', undefined, 'VITRIX');
    techTitleEl.textContent = t('uiFront.tech.title', { faction: fShort }, `${fShort} TECH TREE`);
  }
  const eras = getTechTreeEraHeaders(activeFaction);
  const getDef = (kind: string, id: string): TechEntityDef | undefined =>
    kind === 'building'
      ? ((resolveBuildingDef(id, activeFaction) || (BUILDINGS as Record<string, TechEntityDef>)[id]) as
          | TechEntityDef
          | undefined)
      : kind === 'research'
        ? ((resolveResearchDef(id, activeFaction) || (RESEARCH as Record<string, TechEntityDef>)[id]) as
            | TechEntityDef
            | undefined)
        : (POWERS as Record<string, TechEntityDef>)[id];

  const layoutRows = TECH_TREE_LAYOUT.filter((r) => {
    if (r.kind === 'building') return isAllowedForFaction(BUILDINGS[r.id], activeFaction);
    if (r.kind === 'research') return isAllowedForFaction(RESEARCH[r.id], activeFaction);
    return true;
  });

  const unlockMap = getTechTreeUnlocks(new Set(layoutRows.map((r) => r.id)), activeFaction);
  const layoutWithUnlocks = layoutRows.map((r) => {
    const ids = unlockMap.get(r.id);
    if (!ids || ids.length === 0) return r;
    const unlocks = ids.map((u) => {
      const def = u.kind === 'unit' ? UNITS[u.id] : BUILDINGS[u.id];
      const short = def ? getDefShort(def, activeFaction) : u.id.toUpperCase();
      return u.needsMore ? `+${short}` : short;
    });
    return { ...r, unlocks };
  });

  const colW = 200;
  const colGap = 48;
  const nodeW = 200;
  const nodeH = 64;
  const rowStep = 72;
  const padX = 16;
  const headerH = 48;
  const maxRow = Math.max(11.0, ...layoutRows.map((r) => r.row));

  const totalW = padX * 2 + eras.length * colW + (eras.length - 1) * colGap;
  const totalH = headerH + (maxRow + 1) * rowStep + 18;

  container.style.width = `${totalW}px`;
  container.style.height = `${totalH}px`;

  // Era column headers + vertical lane bands
  for (const era of eras) {
    const x = padX + era.col * (colW + colGap);
    const lane = document.createElement('div');
    lane.className = era.col % 2 === 1 ? 'tech-era-lane is-odd' : 'tech-era-lane';
    lane.style.left = `${x - 16}px`;
    lane.style.width = `${colW + 32}px`;
    lane.style.height = `${totalH}px`;

    const head = document.createElement('div');
    head.className = 'tech-era-header';
    const titleEl = document.createElement('span');
    titleEl.className = 'tech-era-title';
    titleEl.textContent = era.title;
    const subEl = document.createElement('span');
    subEl.className = 'tech-era-sub';
    subEl.textContent = era.sub;
    head.append(titleEl, subEl);
    lane.appendChild(head);
    container.appendChild(lane);
  }

  // Build lookup for nodes & SVG edges
  const nodeMap = new Map<string, TechGraphNode>();
  const childrenMap = new Map<string, string[]>();

  for (const spec of layoutWithUnlocks) {
    const def = getDef(spec.kind, spec.id);
    if (!def) continue;
    const x = padX + spec.col * (colW + colGap);
    const y = headerH + spec.row * rowStep;
    const prereq: string[] = def.prereq || [];
    const prereqsMet = prereq.every((p: string) => ownedBuildings.has(p) || isResearchDone(p));

    const { status, label: statusLabel } = getTechNodeStatus({
      kind: spec.kind,
      prereqsMet,
      owned: ownedBuildings.has(spec.id),
      placing: team.readyBuilding === spec.id,
      queued: spec.kind === 'research' ? queuedResearch.has(spec.id) : queuedBuildings.has(spec.id),
      researchDone: spec.kind === 'research' && isResearchDone(spec.id),
    });

    const progressPct =
      status === 'active-q'
        ? spec.kind === 'research'
          ? (researchProgMap.get(spec.id) ?? 0)
          : (buildingProgMap.get(spec.id) ?? 0)
        : undefined;

    const info: TechGraphNode = {
      ...spec,
      def,
      x,
      y,
      prereq,
      prereqsMet,
      status,
      statusLabel,
      progressPct,
    };
    nodeMap.set(spec.id, info);
    for (const p of prereq) {
      let arr = childrenMap.get(p);
      if (!arr) {
        arr = [];
        childrenMap.set(p, arr);
      }
      arr.push(spec.id);
    }
  }

  const collectRelatives = (startId: string, adjGetter: (id: string) => string[]): Set<string> => {
    const res = new Set<string>();
    const stack = [startId];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (!cur) continue;
      for (const next of adjGetter(cur)) {
        if (!res.has(next)) {
          res.add(next);
          stack.push(next);
        }
      }
    }
    return res;
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tech-edges-svg');
  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.setAttribute('width', String(totalW));
  svg.setAttribute('height', String(totalH));

  const edgeEls: Array<{
    from: string;
    to: string;
    path: SVGPathElement;
    port0: SVGCircleElement;
    port1: SVGCircleElement;
  }> = [];
  for (const node of nodeMap.values()) {
    for (const parentId of node.prereq) {
      const parent = nodeMap.get(parentId);
      if (!parent) continue;
      const x0 = parent.x + nodeW;
      const y0 = parent.y + nodeH * 0.5;
      const x1 = node.x;
      const y1 = node.y + nodeH * 0.5;
      const dx = Math.max(24, (x1 - x0) * 0.55);

      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', `M ${x0} ${y0} C ${x0 + dx} ${y0}, ${x1 - dx} ${y1}, ${x1} ${y1}`);
      const parentDone = parent.status === 'owned' || parent.status === 'done';
      const childDone = node.status === 'owned' || node.status === 'done';
      const cls =
        childDone && parentDone
          ? 'edge-owned'
          : parentDone && (node.status === 'available' || node.status === 'active-q' || node.status === 'placing')
            ? 'edge-available'
            : 'edge-locked';
      path.setAttribute('class', `tech-edge ${cls}`);
      path.dataset.from = parentId;
      path.dataset.to = node.id;

      const port0 = document.createElementNS(SVG_NS, 'circle');
      port0.setAttribute('cx', String(x0));
      port0.setAttribute('cy', String(y0));
      port0.setAttribute('r', '3');
      port0.setAttribute('class', `tech-port ${cls}`);

      const port1 = document.createElementNS(SVG_NS, 'circle');
      port1.setAttribute('cx', String(x1));
      port1.setAttribute('cy', String(y1));
      port1.setAttribute('r', '3');
      port1.setAttribute('class', `tech-port ${cls}`);

      svg.append(path, port0, port1);
      edgeEls.push({ from: parentId, to: node.id, path, port0, port1 });
    }
  }
  container.appendChild(svg);
  return {
    nodeMap,
    ownedBuildings,
    isResearchDone,
    activeFaction,
    childrenMap,
    playerTeam,
    team,
    edgeEls,
    collectRelatives,
    nodeW,
    nodeH,
  };
}
