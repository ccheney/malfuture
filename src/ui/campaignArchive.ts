/**
 * Direct-DOM Civilian Archive Reader Drawer (#344).
 *
 * Displays Vesper's civilian archive in exact encounter order for the active command,
 * capped by historical replay timeline and stripped of all author-only notes. Supports
 * silent reading with plain audio descriptions, optional voice playback with instant
 * stop on close or urgent order, missed-item / scenery-loss alternate recovery, and
 * keyboard navigation (Escape, ArrowUp, ArrowDown).
 *
 * Zero framework deps, strict `.textContent` escaping, `#06121a` ink on cyan fills,
 * zero completion counters, and zero instructional HUD copy.
 */

import {
  CIVILIAN_ARCHIVE_COLLECTION_BY_ID,
  createArchiveVoiceController,
  projectArchiveReaderView,
  recoverMissedArchiveItem,
  sanitizeArchiveText,
  type ArchiveCollectionId,
  type ArchiveEncounterLedger,
  type ArchiveReaderContext,
  type ArchiveReaderView,
  type ArchiveVoiceStopReason,
  type CivilianArchiveItem,
  type ProjectedArchiveEntry,
  type RecoverableArchiveOpportunity,
} from '../game/campaign/archive/index.js';
import type { CampaignCommandId } from '../game/campaign/narrative/types.js';

const ARCHIVE_ACCENTS: Readonly<Record<CampaignCommandId, string>> = Object.freeze({
  ironbloom: '#e84c3d',
  glassbone: '#2cf6ff',
  chitin: '#6df28a',
  aurelia: '#f5b93b',
  rustborn: '#ff8b3d',
});

export interface CampaignArchiveDrawerOptions {
  readonly parentEl?: HTMLElement | null;
  readonly silentReadingMode?: boolean;
  readonly voicePlaybackEnabled?: boolean;
  readonly onPlayVoice?: (cueId: string, item: CivilianArchiveItem) => void;
  readonly onStopVoice?: (cueId: string, reason: ArchiveVoiceStopReason) => void;
  readonly onLedgerChange?: (nextLedger: ArchiveEncounterLedger) => void;
  readonly onClose?: () => void;
}

export interface CampaignArchiveDrawer {
  readonly root: HTMLElement;
  readonly liveRegion: HTMLElement;
  readonly encounterList: HTMLElement;
  readonly articlePane: HTMLElement;
  readonly recoverySection: HTMLElement;
  readonly investigationsList: HTMLElement;
  readonly replayBadge: HTMLElement;
  readonly btnSilentMode: HTMLButtonElement;
  readonly btnVoiceToggle: HTMLButtonElement;
  readonly btnClose: HTMLButtonElement;
  open(ledger: ArchiveEncounterLedger, context: ArchiveReaderContext, selectItemId?: string): ArchiveReaderView;
  update(ledger: ArchiveEncounterLedger, context: ArchiveReaderContext, selectItemId?: string): ArchiveReaderView;
  selectItem(itemId: string): boolean;
  setCollectionFilter(collectionId: ArchiveCollectionId | 'all'): void;
  toggleSilentReadingMode(force?: boolean): boolean;
  playSelectedVoice(): boolean;
  stopVoice(reason?: ArchiveVoiceStopReason): void;
  handleUrgentOrder(): void;
  recoverOpportunity(itemId: string): boolean;
  close(): void;
  getView(): ArchiveReaderView | null;
  getSelectedItemId(): string | null;
  isOpen(): boolean;
  dispose(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cls: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function btn(doc: Document, cls: string, label: string, ariaLabel?: string): HTMLButtonElement {
  const node = el(doc, 'button', cls, label);
  node.type = 'button';
  if (ariaLabel) node.setAttribute('aria-label', ariaLabel);
  return node;
}

export function createCampaignArchiveDrawer(options: CampaignArchiveDrawerOptions = {}): CampaignArchiveDrawer {
  const rawDoc = options.parentEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!rawDoc) throw new Error('createCampaignArchiveDrawer requires a DOM document');
  const doc: Document = rawDoc;

  const mountTarget = options.parentEl || doc.getElementById('app') || doc.body;
  doc.getElementById('campaign-archive-drawer')?.remove();
  doc.getElementById('campaign-archive-live')?.remove();

  const voice = createArchiveVoiceController({
    silentReadingMode: options.silentReadingMode,
    voicePlaybackEnabled: options.voicePlaybackEnabled,
    onPlayCue: options.onPlayVoice,
    onStopCue: options.onStopVoice,
  });

  const liveRegion = el(doc, 'div', 'campaign-archive-live');
  liveRegion.id = 'campaign-archive-live';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');

  const root = el(doc, 'section', 'campaign-archive-drawer');
  root.id = 'campaign-archive-drawer';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Vesper Street Archive');
  root.hidden = true;

  // Header
  const header = el(doc, 'header', 'campaign-archive-header');
  const titleWrap = el(doc, 'div', 'campaign-archive-title-wrap');
  const heading = el(doc, 'h2', 'campaign-archive-title', 'VESPER STREET ARCHIVE');
  const timelineMeta = el(doc, 'p', 'campaign-archive-meta nm');
  titleWrap.appendChild(heading);
  titleWrap.appendChild(timelineMeta);

  const headerControls = el(doc, 'div', 'campaign-archive-controls');
  const replayBadge = el(doc, 'span', 'ch ch-warn campaign-archive-replay-badge');
  replayBadge.hidden = true;
  const btnSilentMode = btn(doc, 'bt campaign-archive-btn-silent', 'SILENT MODE');
  const btnVoiceToggle = btn(doc, 'bt pr campaign-archive-btn-voice', 'LISTEN');
  const btnClose = btn(doc, 'bt campaign-archive-btn-close', 'CLOSE');
  headerControls.appendChild(replayBadge);
  headerControls.appendChild(btnSilentMode);
  headerControls.appendChild(btnVoiceToggle);
  headerControls.appendChild(btnClose);
  header.appendChild(titleWrap);
  header.appendChild(headerControls);

  // Filter bar (only populated with collections present in the player's visible encounter list)
  const filterBar = el(doc, 'div', 'campaign-archive-filters');
  filterBar.setAttribute('role', 'tablist');
  filterBar.setAttribute('aria-label', 'Archive collections');

  // Split body: left encounter-order ledger + right article reader & linked threads
  const body = el(doc, 'div', 'campaign-archive-body');

  const sidebar = el(doc, 'aside', 'campaign-archive-sidebar pl');
  const encounterHeading = el(doc, 'div', 'lb campaign-archive-section-lb', 'ENCOUNTER ORDER');
  const encounterList = el(doc, 'div', 'campaign-archive-list');
  encounterList.setAttribute('role', 'listbox');
  encounterList.setAttribute('aria-label', 'Encountered archive items');

  const recoverySection = el(doc, 'div', 'campaign-archive-recovery');
  recoverySection.hidden = true;
  const recoveryHeading = el(doc, 'div', 'lb campaign-archive-section-lb', 'DESK RECOVERY');
  const recoveryList = el(doc, 'div', 'campaign-archive-recovery-list');
  recoverySection.appendChild(recoveryHeading);
  recoverySection.appendChild(recoveryList);

  sidebar.appendChild(encounterHeading);
  sidebar.appendChild(encounterList);
  sidebar.appendChild(recoverySection);

  const articlePane = el(doc, 'article', 'campaign-archive-article pl');
  articlePane.setAttribute('role', 'region');
  articlePane.setAttribute('aria-label', 'Archive item reader');
  const articleCollectionEl = el(doc, 'div', 'lb campaign-archive-collection');
  const articleTitleEl = el(doc, 'h3', 'campaign-archive-item-title');
  const articleSubtitleEl = el(doc, 'p', 'campaign-archive-item-subtitle');
  const articleDatesRow = el(doc, 'div', 'campaign-archive-dates');
  const articlePubDateEl = el(doc, 'span', 'ch campaign-archive-pub-date');
  const articleArtifactDateEl = el(doc, 'span', 'ch campaign-archive-artifact-date');
  const articleRecoveryBadgeEl = el(doc, 'span', 'ch ch-info campaign-archive-recovery-badge');
  articleDatesRow.appendChild(articlePubDateEl);
  articleDatesRow.appendChild(articleArtifactDateEl);
  articleDatesRow.appendChild(articleRecoveryBadgeEl);

  const articleAudioDescEl = el(doc, 'p', 'campaign-archive-audio-desc');
  const articleTranscriptWrap = el(doc, 'div', 'campaign-archive-transcript');
  const articleSourceEl = el(doc, 'p', 'campaign-archive-provenance nm');

  const threadsWrap = el(doc, 'section', 'campaign-archive-threads');
  const threadsHeading = el(doc, 'div', 'lb campaign-archive-section-lb', 'LINKED EVIDENCE');
  const investigationsList = el(doc, 'div', 'campaign-archive-thread-list');
  threadsWrap.appendChild(threadsHeading);
  threadsWrap.appendChild(investigationsList);

  articlePane.appendChild(articleCollectionEl);
  articlePane.appendChild(articleTitleEl);
  articlePane.appendChild(articleSubtitleEl);
  articlePane.appendChild(articleDatesRow);
  articlePane.appendChild(articleAudioDescEl);
  articlePane.appendChild(articleTranscriptWrap);
  articlePane.appendChild(articleSourceEl);
  articlePane.appendChild(threadsWrap);

  body.appendChild(sidebar);
  body.appendChild(articlePane);

  root.appendChild(header);
  root.appendChild(filterBar);
  root.appendChild(body);

  if (mountTarget) {
    mountTarget.appendChild(root);
    mountTarget.appendChild(liveRegion);
  }

  let currentLedger: ArchiveEncounterLedger | null = null;
  let currentContext: ArchiveReaderContext | null = null;
  let currentView: ArchiveReaderView | null = null;
  let selectedItemId: string | null = null;
  let activeCollectionFilter: ArchiveCollectionId | 'all' = 'all';

  const getFilteredEntries = (view: ArchiveReaderView): readonly ProjectedArchiveEntry[] =>
    activeCollectionFilter === 'all'
      ? view.entries
      : view.entries.filter((e) => e.item.collectionId === activeCollectionFilter);

  const renderFilters = (view: ArchiveReaderView) => {
    const presentCols = new Set(view.entries.map((e) => e.item.collectionId));
    if (activeCollectionFilter !== 'all' && !presentCols.has(activeCollectionFilter)) {
      activeCollectionFilter = 'all';
    }
    const buttons: HTMLButtonElement[] = [];
    const allBtn = btn(doc, 'campaign-archive-filter-btn', 'ALL');
    allBtn.setAttribute('role', 'tab');
    allBtn.setAttribute('aria-selected', activeCollectionFilter === 'all' ? 'true' : 'false');
    allBtn.classList.toggle('is-active', activeCollectionFilter === 'all');
    allBtn.addEventListener('click', () => setCollectionFilter('all'));
    buttons.push(allBtn);

    for (const colId of presentCols) {
      const col = CIVILIAN_ARCHIVE_COLLECTION_BY_ID.get(colId);
      const label = col ? col.title : colId;
      const tab = btn(doc, 'campaign-archive-filter-btn', label);
      tab.setAttribute('role', 'tab');
      tab.setAttribute('data-collection', colId);
      const isSelected = activeCollectionFilter === colId;
      tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      tab.classList.toggle('is-active', isSelected);
      tab.addEventListener('click', () => setCollectionFilter(colId));
      buttons.push(tab);
    }
    filterBar.replaceChildren(...buttons);
  };

  const renderArticle = (view: ArchiveReaderView, entry: ProjectedArchiveEntry | null) => {
    const vState = voice.getState();
    btnSilentMode.setAttribute('aria-pressed', vState.silentReadingMode ? 'true' : 'false');
    btnSilentMode.classList.toggle('is-active', vState.silentReadingMode);

    if (!entry) {
      articleCollectionEl.textContent = 'STREET ARCHIVE';
      articleTitleEl.textContent = 'NO PAPERS ON FILE';
      articleSubtitleEl.textContent = '';
      articleSubtitleEl.hidden = true;
      articlePubDateEl.textContent =
        view.effectiveDay === 'post-fracture' ? 'POST-FRACTURE' : `DAY ${String(view.effectiveDay)}`;
      articleArtifactDateEl.hidden = true;
      articleRecoveryBadgeEl.hidden = true;
      articleAudioDescEl.textContent = '';
      articleAudioDescEl.hidden = true;
      articleTranscriptWrap.replaceChildren();
      articleSourceEl.textContent = '';
      threadsWrap.hidden = true;
      btnVoiceToggle.disabled = true;
      btnVoiceToggle.textContent = 'LISTEN';
      return;
    }

    const col = CIVILIAN_ARCHIVE_COLLECTION_BY_ID.get(entry.item.collectionId);
    articleCollectionEl.textContent = col ? col.title.toUpperCase() : entry.item.collectionId;
    articleTitleEl.textContent = entry.item.title;
    if (entry.item.subtitle) {
      articleSubtitleEl.textContent = entry.item.subtitle;
      articleSubtitleEl.hidden = false;
    } else {
      articleSubtitleEl.textContent = '';
      articleSubtitleEl.hidden = true;
    }

    articlePubDateEl.textContent = `PUBLISHED · ${entry.item.publicationDate}`;
    if (entry.item.embeddedArtifactDate) {
      articleArtifactDateEl.textContent = `RECORDED · ${entry.item.embeddedArtifactDate}`;
      articleArtifactDateEl.hidden = false;
    } else {
      articleArtifactDateEl.textContent = '';
      articleArtifactDateEl.hidden = true;
    }

    if (entry.recoveryBadgeLabel) {
      articleRecoveryBadgeEl.textContent = entry.recoveryBadgeLabel;
      articleRecoveryBadgeEl.hidden = false;
    } else {
      articleRecoveryBadgeEl.textContent = '';
      articleRecoveryBadgeEl.hidden = true;
    }

    articleAudioDescEl.textContent = `[Audio: ${entry.audioDescription}]`;
    articleAudioDescEl.hidden = false;

    const paragraphs = sanitizeArchiveText(entry.silentReadingText)
      .split(/\n+/)
      .filter((p) => p.trim().length > 0)
      .map((p) => el(doc, 'p', 'campaign-archive-paragraph', p));
    articleTranscriptWrap.replaceChildren(...paragraphs);

    articleSourceEl.textContent = entry.recoveredViaAlternate
      ? `${entry.item.primaryDiscoveryLocation.placeLabel} · ${entry.recoveryBadgeLabel ?? 'RECOVERED'}`
      : entry.item.primaryDiscoveryLocation.placeLabel;

    const isPlayingThis = vState.activeItemId === entry.item.itemId;
    btnVoiceToggle.disabled = vState.silentReadingMode || !entry.voiceAvailable;
    btnVoiceToggle.textContent = isPlayingThis ? 'STOP VOICE' : 'LISTEN';
    btnVoiceToggle.setAttribute('aria-pressed', isPlayingThis ? 'true' : 'false');

    // Linked investigations touching this item (strictly already-discovered items only)
    const matchingThreads = view.investigations.filter((inv) => inv.discoveredItemIds.includes(entry.item.itemId));
    if (matchingThreads.length === 0) {
      threadsWrap.hidden = true;
      investigationsList.replaceChildren();
    } else {
      threadsWrap.hidden = false;
      const threadNodes: HTMLElement[] = [];
      for (const thread of matchingThreads) {
        const card = el(doc, 'div', 'campaign-archive-thread');
        card.setAttribute('data-investigation-id', thread.id);
        card.appendChild(el(doc, 'div', 'campaign-archive-thread-title', thread.title));
        const chips = el(doc, 'div', 'campaign-archive-thread-chips');
        for (const step of thread.visibleSteps) {
          if (step.itemId) {
            const chip = btn(doc, 'campaign-archive-thread-chip', step.label);
            chip.setAttribute('data-item-id', step.itemId);
            chip.classList.toggle('is-current', step.itemId === entry.item.itemId);
            chip.addEventListener('click', () => selectItem(step.itemId as string));
            chips.appendChild(chip);
          } else {
            chips.appendChild(el(doc, 'span', 'campaign-archive-thread-note', step.label));
          }
        }
        card.appendChild(chips);
        threadNodes.push(card);
      }
      investigationsList.replaceChildren(...threadNodes);
    }
  };

  const renderRecovery = (opportunities: readonly RecoverableArchiveOpportunity[]) => {
    if (opportunities.length === 0) {
      recoverySection.hidden = true;
      recoveryList.replaceChildren();
      return;
    }
    recoverySection.hidden = false;
    const rows = opportunities.map((opp) => {
      const row = el(doc, 'div', 'campaign-archive-recovery-row');
      row.setAttribute('data-recovery-item-id', opp.itemId);
      const info = el(doc, 'div', 'campaign-archive-recovery-info');
      info.appendChild(el(doc, 'div', 'campaign-archive-recovery-title', opp.title));
      info.appendChild(el(doc, 'div', 'campaign-archive-recovery-custodian', opp.recoveryPath.custodian));
      const action = btn(doc, 'bt pr campaign-archive-btn-recover', 'RECOVER', `Recover ${opp.title}`);
      action.addEventListener('click', () => recoverOpportunity(opp.itemId));
      row.appendChild(info);
      row.appendChild(action);
      return row;
    });
    recoveryList.replaceChildren(...rows);
  };

  function sync(): ArchiveReaderView | null {
    if (!currentLedger || !currentContext) return null;
    const vState = voice.getState();
    const view = projectArchiveReaderView(currentLedger, {
      ...currentContext,
      silentReadingMode: vState.silentReadingMode,
      voicePlaybackEnabled: vState.voicePlaybackEnabled,
      activeVoiceItemId: vState.activeItemId,
    });
    currentView = view;

    root.setAttribute('data-command', view.commandId);
    root.setAttribute('data-effective-day', String(view.effectiveDay));
    root.setAttribute('data-replay-active', view.replayActive ? 'true' : 'false');
    root.setAttribute('data-silent-mode', view.silentReadingMode ? 'true' : 'false');
    root.style.setProperty('--ca-accent', ARCHIVE_ACCENTS[view.commandId]);

    timelineMeta.textContent =
      view.effectiveDay === 'post-fracture'
        ? `${view.commandId.toUpperCase()} · POST-FRACTURE`
        : `${view.commandId.toUpperCase()} · DAY ${String(view.effectiveDay)}`;

    if (view.replayActive) {
      replayBadge.textContent = `CHAPTER REPLAY · DAY ${String(view.effectiveDay)}`;
      replayBadge.hidden = false;
    } else {
      replayBadge.textContent = '';
      replayBadge.hidden = true;
    }

    renderFilters(view);

    const visibleEntries = getFilteredEntries(view);
    if (!selectedItemId || !visibleEntries.some((e) => e.item.itemId === selectedItemId)) {
      selectedItemId = visibleEntries[0]?.item.itemId ?? null;
    }

    const listNodes = visibleEntries.map((entry) => {
      const row = btn(doc, 'campaign-archive-row', '');
      row.setAttribute('role', 'option');
      row.setAttribute('data-item-id', entry.item.itemId);
      row.setAttribute('data-encounter-index', String(entry.encounter.encounterIndex));
      const isSelected = entry.item.itemId === selectedItemId;
      row.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      row.classList.toggle('is-selected', isSelected);

      row.appendChild(el(doc, 'span', 'campaign-archive-row-title', entry.item.title));
      row.appendChild(el(doc, 'span', 'campaign-archive-row-date nm', entry.item.publicationDate));
      row.addEventListener('click', () => selectItem(entry.item.itemId));
      return row;
    });
    encounterList.replaceChildren(...listNodes);

    const activeEntry = visibleEntries.find((e) => e.item.itemId === selectedItemId) ?? null;
    if (vState.activeItemId && (!activeEntry || activeEntry.item.itemId !== vState.activeItemId)) {
      voice.stop('item_change');
    }
    renderArticle(view, activeEntry);
    renderRecovery(view.recoverableOpportunities);

    if (activeEntry) {
      liveRegion.textContent = `${activeEntry.item.title} · ${activeEntry.item.publicationDate}`;
    }
    return view;
  }

  const open = (
    ledger: ArchiveEncounterLedger,
    context: ArchiveReaderContext,
    selectId?: string
  ): ArchiveReaderView => {
    currentLedger = ledger;
    currentContext = context;
    if (context.silentReadingMode !== undefined) {
      voice.setSilentReadingMode(context.silentReadingMode);
    }
    if (selectId) selectedItemId = selectId;
    root.hidden = false;
    const view = sync();
    return view as ArchiveReaderView;
  };

  const update = (
    ledger: ArchiveEncounterLedger,
    context: ArchiveReaderContext,
    selectId?: string
  ): ArchiveReaderView => {
    currentLedger = ledger;
    currentContext = context;
    if (selectId) selectedItemId = selectId;
    return sync() as ArchiveReaderView;
  };

  function selectItem(itemId: string): boolean {
    if (!currentView) return false;
    const match = currentView.entries.find((e) => e.item.itemId === itemId);
    if (!match) return false;
    if (activeCollectionFilter !== 'all' && match.item.collectionId !== activeCollectionFilter) {
      activeCollectionFilter = 'all';
    }
    if (selectedItemId !== itemId) {
      voice.stop('item_change');
    }
    selectedItemId = itemId;
    sync();
    return true;
  }

  function setCollectionFilter(collectionId: ArchiveCollectionId | 'all'): void {
    activeCollectionFilter = collectionId;
    sync();
  }

  const toggleSilentReadingMode = (force?: boolean): boolean => {
    const next = force !== undefined ? Boolean(force) : !voice.getState().silentReadingMode;
    voice.setSilentReadingMode(next);
    if (!next) voice.setVoicePlaybackEnabled(true);
    sync();
    return next;
  };

  const playSelectedVoice = (): boolean => {
    if (!currentView || !selectedItemId) return false;
    const entry = currentView.entries.find((e) => e.item.itemId === selectedItemId);
    if (!entry) return false;
    const started = voice.playItem(entry.item);
    sync();
    return started;
  };

  const stopVoice = (reason: ArchiveVoiceStopReason = 'user_stop'): void => {
    voice.stop(reason);
    sync();
  };

  const handleUrgentOrder = (): void => {
    voice.handleUrgentOrder();
    sync();
  };

  function recoverOpportunity(itemId: string): boolean {
    if (!currentLedger || !currentContext) return false;
    const res = recoverMissedArchiveItem(currentLedger, { itemId, context: currentContext });
    if (!res.added) return false;
    currentLedger = res.ledger;
    selectedItemId = itemId;
    options.onLedgerChange?.(currentLedger);
    sync();
    return true;
  }

  const close = (): void => {
    voice.handleClose();
    root.hidden = true;
    options.onClose?.();
  };

  btnSilentMode.addEventListener('click', () => toggleSilentReadingMode());
  btnVoiceToggle.addEventListener('click', () => {
    const st = voice.getState();
    if (st.activeItemId && st.activeItemId === selectedItemId) stopVoice('user_stop');
    else playSelectedVoice();
  });
  btnClose.addEventListener('click', close);

  const onKeyDown = (raw: Event) => {
    if (root.hidden || !currentView) return;
    const e = raw as KeyboardEvent;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const visible = getFilteredEntries(currentView);
      if (visible.length === 0) return;
      e.preventDefault();
      const idx = visible.findIndex((entry) => entry.item.itemId === selectedItemId);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = idx < 0 ? 0 : (idx + delta + visible.length) % visible.length;
      selectItem(visible[nextIdx].item.itemId);
    }
  };

  const keyTarget = typeof window !== 'undefined' ? window : doc;
  keyTarget.addEventListener?.('keydown', onKeyDown);

  return {
    root,
    liveRegion,
    encounterList,
    articlePane,
    recoverySection,
    investigationsList,
    replayBadge,
    btnSilentMode,
    btnVoiceToggle,
    btnClose,
    open,
    update,
    selectItem,
    setCollectionFilter,
    toggleSilentReadingMode,
    playSelectedVoice,
    stopVoice,
    handleUrgentOrder,
    recoverOpportunity,
    close,
    getView: () => currentView,
    getSelectedItemId: () => selectedItemId,
    isOpen: () => !root.hidden,
    dispose: () => {
      voice.handleClose();
      keyTarget.removeEventListener?.('keydown', onKeyDown);
      root.remove();
      liveRegion.remove();
    },
  };
}
