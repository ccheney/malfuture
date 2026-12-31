import { uiById, mountView } from '../deferredDom.js';
import { listenerOptions } from '../lifetime.js';
import { getLocalizedMapName, getLocalizedModeName } from '../../i18n/catalogFormat.js';
import { t } from '../../i18n/format.js';
import {
  type SavesDialogData,
  buildNextGauntletOperationOptions,
  buildSwapSidesRematchOptions,
  type StoredReplaySummary,
  formatClock,
} from './viewModels.js';
import type { DialogsController } from './controller.js';

export function bindArchives(this: DialogsController): void {
  this.btnEndgamePublishConfirm?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      const title = (this.endgamePublishTitle?.value || '').trim();
      void this.onPublishReplay('current', title, 'endgame');
    },
    listenerOptions(this)
  );
  this.btnEndgameCopyUrl?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      const url = this.endgamePublishUrl?.value || '';
      if (url) {
        void this._copyTextToClipboard(
          url,
          this.endgamePublishStatus,
          t('uiFront.publish.linkCopied', undefined, 'Link copied to clipboard!')
        );
      }
    },
    listenerOptions(this)
  );

  const savesDialog = this.savesDialog;
  if (savesDialog) {
    const dropZoneEl = uiById('saves-drop-zone');
    const setDropHintState = (active: boolean): void => {
      dropZoneEl?.classList.toggle('is-drag-over', active);
    };
    savesDialog.addEventListener(
      'close',
      () => {
        if (this._shouldIgnoreSuppressedClose(savesDialog)) return;
        savesDialog.returnValue = '';
        setDropHintState(false);
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
          this.onModalClose();
        }
      },
      listenerOptions(this)
    );

    let dragDepth = 0;
    const resetDropVisual = (): void => {
      dragDepth = 0;
      setDropHintState(false);
    };
    savesDialog.addEventListener(
      'dragenter',
      (e: DragEvent) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepth++;
        setDropHintState(true);
      },
      listenerOptions(this)
    );
    savesDialog.addEventListener(
      'dragover',
      (e: DragEvent) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      },
      listenerOptions(this)
    );
    savesDialog.addEventListener(
      'dragleave',
      () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) resetDropVisual();
      },
      listenerOptions(this)
    );
    savesDialog.addEventListener(
      'drop',
      (e: DragEvent) => {
        const file = e.dataTransfer?.files?.[0] || null;
        if (!file) {
          resetDropVisual();
          return;
        }
        e.preventDefault();
        resetDropVisual();
        this.onUiClick();
        this.onImportReplay(file);
      },
      listenerOptions(this)
    );
  }
  this.btnReplayExport?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.onExportReplay();
    },
    listenerOptions(this)
  );
  this.btnReplayPublishCurrent?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this._savesPublishTargetSource = 'current';
      if (this.savesPublishPanel) this.savesPublishPanel.hidden = false;
      if (this.savesPublishResult) this.savesPublishResult.hidden = true;
      if (this.savesPublishStatus) {
        this.savesPublishStatus.textContent = t(
          'uiFront.publish.editAndUploadSaves',
          undefined,
          'Edit title and click Upload & Copy.'
        );
      }
      this.savesPublishTitle?.focus();
    },
    listenerOptions(this)
  );
  this.btnSavesPublishConfirm?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      const title = (this.savesPublishTitle?.value || '').trim();
      void this.onPublishReplay(this._savesPublishTargetSource || 'current', title, 'saves');
    },
    listenerOptions(this)
  );
  this.btnSavesCopyUrl?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      const url = this.savesPublishUrl?.value || '';
      if (url) {
        void this._copyTextToClipboard(
          url,
          this.savesPublishStatus,
          t('uiFront.publish.linkCopied', undefined, 'Link copied to clipboard!')
        );
      }
    },
    listenerOptions(this)
  );
  this.btnReplayImport?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.replayFileInput?.click();
    },
    listenerOptions(this)
  );
  this.replayFileInput?.addEventListener(
    'change',
    () => {
      const file = this.replayFileInput?.files?.[0] || null;
      if (this.replayFileInput) this.replayFileInput.value = '';
      if (file) {
        this.onImportReplay(file);
      }
    },
    listenerOptions(this)
  );
  if (this.savesReplaySpeedGroup) {
    this.savesReplaySpeedGroup.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-replay-speed]');
        if (!btn) return;
        const speed = Number(btn.dataset.replaySpeed) || 1;
        this.onUiClick();
        this.onReplaySpeedChange(speed);
      },
      listenerOptions(this)
    );
  }

  const endgameDialog = this.endgameDialog;
  if (endgameDialog) {
    // CHANGE SETUP: cover the battlefield on the submit itself. The close event that opens the
    // lobby is a queued task, so a frame could paint between the debrief closing and the lobby.
    endgameDialog.addEventListener(
      'submit',
      (e) => {
        const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
        if (submitter?.value === 'setup') this.lobbyStage.raise();
      },
      listenerOptions(this)
    );
    endgameDialog.addEventListener(
      'close',
      () => {
        if (this._shouldIgnoreSuppressedClose(endgameDialog)) return;
        const rv = endgameDialog.returnValue;
        endgameDialog.returnValue = '';
        const commandDesk = this._endgameCommandDesk;
        this._endgameCommandDesk = undefined;
        this.onEndgameClose(rv);
        this.onUiClick();
        if (rv === 'replay' && this._endgameCanRematch) {
          this.onReplay(this.getSkirmishOptions());
        } else if (rv === 'new-seed' && this._endgameCanRematch) {
          this.onNewSeedRematch(this.getSkirmishOptions());
        } else if (rv === 'command-desk' && commandDesk) {
          commandDesk();
        } else if (rv === 'swap-sides' && this._endgameCanSwapSides) {
          const swapped = buildSwapSidesRematchOptions(this.getSkirmishOptions());
          this.setSkirmishOptions(swapped);
          this.onSwapSidesRematch(swapped);
        } else if (rv === 'continue-endless' && this._endgameCanContinueEndless) {
          this.onContinueEndless();
        } else if (rv === 'next-operation' && this._endgameCanNextOperation && this._endgameNextOperationId) {
          const nextOpts = buildNextGauntletOperationOptions(this.getSkirmishOptions(), this._endgameNextOperationId);
          this.setSkirmishOptions(nextOpts);
          this.onNextOperation(nextOpts);
        } else if (rv === 'setup') {
          this.openSkirmish({ isPauseMenu: false, view: 'setup' });
        } else if (!this.isAnyModalOpen()) {
          this.onModalClose();
        }
      },
      listenerOptions(this)
    );
  }
}

export function openSavesDialog(
  this: DialogsController,
  data: SavesDialogData = {},
  { currentlyPaused = false } = {}
): void {
  mountView('saves');
  if (!this.savesDialog) return;
  if (!this.skirmishDialog?.open) {
    this._wasPausedBeforeModal = currentlyPaused;
  }
  this.renderSavesAndReplays(data);
  if (!this.savesDialog.open) {
    this._markDialogOpened?.(this.savesDialog);
    this.savesDialog.showModal();
  }
  this.onPauseChange(true);
}

export function renderSavesAndReplays(
  this: DialogsController,
  {
    backendInfo = null,
    slots = [],
    replays = [],
    hasActiveMatch = false,
    canExportReplay,
    playbackState = null,
  }: SavesDialogData = {}
): void {
  if (this.savesBackendKicker && backendInfo) {
    // Players see where saves live, not which browser storage API holds them.
    this.savesBackendKicker.textContent = t('uiFront.saves.localArchive', undefined, 'LOCAL ARCHIVE');
  }
  if (this.saveSlotNameInput) {
    this.saveSlotNameInput.disabled = !hasActiveMatch;
  }

  const visibleSlots = (Array.isArray(slots) ? slots : []).filter((s) => s && s.slotId !== 'autosave');
  const usedSlots = visibleSlots.filter((s) => s.occupied).length;
  const totalSlots = Math.max(visibleSlots.length, 5);
  const usedEl = uiById('saves-used-count');
  if (usedEl) {
    usedEl.textContent = t(
      'uiFront.saves.usedCount',
      { used: usedSlots, total: totalSlots },
      `${usedSlots} / ${totalSlots} USED`
    );
  }
  const footerSummaryEl = uiById('saves-footer-summary');
  if (footerSummaryEl) {
    const replayCount = Array.isArray(replays) ? replays.length : 0;
    footerSummaryEl.textContent = t(
      'uiFront.saves.footerSummary',
      { used: usedSlots, total: totalSlots, replays: replayCount },
      `${usedSlots} OF ${totalSlots} SLOTS USED · ${replayCount} REPLAYS ARCHIVED`
    );
  }

  if (this.saveSlotsList) {
    this.saveSlotsList.replaceChildren();
    visibleSlots.forEach((slot, idx) => {
      const row = document.createElement('div');
      row.className = `sl ${slot.occupied ? '' : 'em'}`.trim();

      const num = document.createElement('span');
      num.className = 'nm sl-num';
      num.textContent = `0${idx + 1}`;

      const thumb = document.createElement('span');
      thumb.className = 'sl-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      thumb.innerHTML = slot.occupied
        ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 2.5h9l2 2v9h-11zM5 2.5v4h6v-4M5 10.5h6"/></svg>'
        : '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 3.5v9M3.5 8h9"/></svg>';

      const info = document.createElement('div');
      info.className = 'sl-meta';
      const title = document.createElement('div');
      title.className = 'sl-title';
      const slotUpper = String(slot.slotId || '').toUpperCase();
      title.textContent = slot.name ? `${slotUpper} · ${slot.name}` : slotUpper;
      const sub = document.createElement('div');
      sub.className = 'sl-sub';
      if (slot.occupied && slot.summary) {
        const m = String(
          slot.summary.mapId
            ? getLocalizedMapName(slot.summary.mapId, slot.summary.mapName)
            : slot.summary.mapName || getLocalizedModeName('skirmish', 'Skirmish')
        );
        const fac = String(slot.summary.factionName || slot.faction || '');
        const bld = Number.isFinite(Number(slot.summary.buildings))
          ? t(
              'uiFront.saves.bldgShort',
              { count: Number(slot.summary.buildings) },
              `${Number(slot.summary.buildings)} bldg`
            )
          : '';
        const uni = Number.isFinite(Number(slot.summary.units))
          ? t('uiFront.saves.unitsShort', { count: Number(slot.summary.units) }, `${Number(slot.summary.units)} units`)
          : '';
        const c = formatClock(slot.summary.elapsedSec || 0);
        const kb = slot.byteLength ? ` · ${(slot.byteLength / 1024).toFixed(1)} KB` : '';
        const parts = [m, fac, bld, uni, c].filter(Boolean);
        sub.textContent = `${parts.join(' · ')}${kb}`;
      } else {
        sub.textContent = t('uiFront.saves.emptySlot', undefined, 'Empty Slot');
      }
      info.append(title, sub);

      const actions = document.createElement('div');
      actions.className = 'sl-actions';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'bt';
      saveBtn.textContent = t('uiFront.saves.saveBtn', undefined, 'SAVE');
      saveBtn.disabled = !hasActiveMatch;
      saveBtn.addEventListener(
        'click',
        () => {
          this.onUiClick();
          const customName = (this.saveSlotNameInput?.value || '').trim();
          if (this.saveSlotNameInput) this.saveSlotNameInput.value = '';
          this.onSaveSlot(slot.slotId, customName || undefined);
        },
        listenerOptions(this)
      );

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = `bt ${slot.occupied ? '' : 'lk'}`.trim();
      loadBtn.textContent = t('uiFront.saves.loadBtn', undefined, 'LOAD');
      loadBtn.disabled = !slot.occupied;
      loadBtn.addEventListener(
        'click',
        () => {
          this.onUiClick();
          this.onLoadSlot(slot.slotId);
        },
        listenerOptions(this)
      );

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = `bt ib sl-del-btn ${slot.occupied ? '' : 'lk'}`.trim();
      delBtn.innerHTML =
        '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9M7 7v4M9 7v4"/></svg>';
      delBtn.title = t('uiFront.saves.deleteSlotTitle', undefined, 'Delete Save Slot');
      delBtn.setAttribute('aria-label', t('uiFront.saves.deleteSlotAria', undefined, 'Delete save slot'));
      delBtn.disabled = !slot.occupied;
      delBtn.addEventListener(
        'click',
        () => {
          this.onUiClick();
          this.onDeleteSlot(slot.slotId);
        },
        listenerOptions(this)
      );

      actions.append(saveBtn, loadBtn, delBtn);
      row.append(num, thumb, info);
      if (slot.occupied) {
        const chip = document.createElement('span');
        chip.className = 'ch ch-ok sl-chip';
        chip.textContent = 'SAVED';
        chip.textContent = t('uiFront.saves.savedChip', undefined, 'SAVED');
        row.append(chip);
      }
      row.append(actions);
      this.saveSlotsList?.appendChild(row);
    });
  }

  if (this.savesReplaySpeedGroup && playbackState) {
    const spd = Number(playbackState.speed) || 1;
    for (const btn of this.savesReplaySpeedGroup.querySelectorAll<HTMLElement>('[data-replay-speed]')) {
      const active = Number(btn.dataset.replaySpeed) === spd;
      btn.classList.toggle('active', active);
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  const exportReady = canExportReplay !== undefined ? Boolean(canExportReplay) : Boolean(hasActiveMatch);

  const statusRowEl = this.savesReplayStatus?.closest('.saves-status-row');
  const replayLoaded = Boolean(playbackState && (playbackState.totalTicks ?? 0) > 0);
  statusRowEl?.classList.toggle('is-active', replayLoaded);

  if (this.savesReplayStatus) {
    if (replayLoaded && playbackState) {
      const cur = formatClock(playbackState.elapsedSec || 0);
      const tot = formatClock(playbackState.totalSec || 0);
      const speed = playbackState.speed || 1;
      this.savesReplayStatus.textContent = t(
        'uiFront.saves.replayLoaded',
        { cur, tot, speed },
        `REPLAY LOADED · ${cur} / ${tot} (${speed}×)`
      );
    } else if (hasActiveMatch) {
      this.savesReplayStatus.textContent = t(
        'uiFront.saves.replayRecording',
        undefined,
        'You can export this replay while the match is still being recorded.'
      );
    } else if (exportReady) {
      this.savesReplayStatus.textContent = t(
        'uiFront.saves.replayReadyExport',
        undefined,
        'You can now export the replay as a .malfreplay file.'
      );
    } else {
      this.savesReplayStatus.textContent = t('uiFront.saves.noReplayLoaded', undefined, 'No active replay loaded.');
    }
  }

  if (this.btnReplayExport) {
    this.btnReplayExport.disabled = !exportReady;
  }
  if (this.btnReplayPublishCurrent) {
    this.btnReplayPublishCurrent.disabled = !exportReady;
  }
  renderReplayArchives.call(this, replays);
}

function renderReplayArchives(this: DialogsController, replays: StoredReplaySummary[]): void {
  if (this.replayArchiveList) {
    this.replayArchiveList.replaceChildren();
    const list = Array.isArray(replays) ? replays : [];
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'saves-empty';
      empty.textContent = t('uiFront.saves.noReplayArchives', undefined, 'No saved .malfreplay archives yet.');
      this.replayArchiveList.appendChild(empty);
    } else {
      for (const rep of list) {
        const row = document.createElement('div');
        row.className = 'sl sl-replay';

        const icon = document.createElement('span');
        icon.className = 'sl-replay-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML =
          '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3.5h11v9h-11zM2.5 6.5h11M5.5 3.5v3M10.5 3.5v3M7 8.5l2.5 1.5L7 11.5z"/></svg>';

        const info = document.createElement('div');
        info.className = 'sl-meta';
        const lbl = document.createElement('div');
        lbl.className = 'sl-title';
        lbl.textContent = String(rep.mapName || rep.replayId || t('uiFront.saves.replayDefault', undefined, 'Replay'));
        const sub = document.createElement('div');
        sub.className = 'sl-sub';
        const dur = formatClock((rep.totalTicks || 0) / 20);
        sub.textContent = t(
          'uiFront.saves.replayMeta',
          { dur, cmds: rep.commandCount || 0 },
          `${dur} · ${rep.commandCount || 0} cmds`
        );
        info.append(lbl, sub);

        const actions = document.createElement('div');
        actions.className = 'sl-actions';

        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'bt';
        playBtn.innerHTML =
          '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 3.5l7 4.5-7 4.5z"/></svg>';
        const playSpan = document.createElement('span');
        playSpan.textContent = t('uiFront.saves.playBtn', undefined, 'PLAY');
        playBtn.appendChild(playSpan);
        playBtn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            this.onPlayStoredReplay(rep.replayId);
          },
          listenerOptions(this)
        );

        const pubBtn = document.createElement('button');
        pubBtn.type = 'button';
        pubBtn.className = 'bt';
        pubBtn.textContent = t('uiFront.saves.publishBtn', undefined, 'PUBLISH');
        pubBtn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            this._savesPublishTargetSource = rep.replayId;
            if (this.savesPublishPanel) this.savesPublishPanel.hidden = false;
            if (this.savesPublishResult) this.savesPublishResult.hidden = true;
            if (this.savesPublishTitle) {
              this.savesPublishTitle.value = String(
                rep.mapName || rep.replayId || t('uiFront.saves.defaultPublishTitle', undefined, 'MALFUTURE Replay')
              );
            }
            if (this.savesPublishStatus) {
              this.savesPublishStatus.textContent = t(
                'uiFront.publish.editAndUploadSaves',
                undefined,
                'Edit title and click Upload & Copy.'
              );
            }
            this.savesPublishTitle?.focus();
          },
          listenerOptions(this)
        );

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'bt ib sl-del-btn';
        delBtn.innerHTML =
          '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9M7 7v4M9 7v4"/></svg>';
        delBtn.setAttribute('aria-label', t('uiFront.saves.deleteReplayAria', undefined, 'Delete replay archive'));
        delBtn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            this.onDeleteStoredReplay(rep.replayId);
          },
          listenerOptions(this)
        );

        actions.append(playBtn, pubBtn, delBtn);
        row.append(icon, info, actions);
        this.replayArchiveList.appendChild(row);
      }
    }
  }
}

export function setPublishReplayState(
  this: DialogsController,
  scope: 'endgame' | 'saves',
  state: { busy?: boolean; status?: string; url?: string; error?: string; defaultTitle?: string }
): void {
  const isEndgame = scope === 'endgame';
  const panel = isEndgame ? this.endgamePublishPanel : this.savesPublishPanel;
  const titleEl = isEndgame ? this.endgamePublishTitle : this.savesPublishTitle;
  const confirmBtn = isEndgame ? this.btnEndgamePublishConfirm : this.btnSavesPublishConfirm;
  const statusEl = isEndgame ? this.endgamePublishStatus : this.savesPublishStatus;
  const resultEl = isEndgame ? this.endgamePublishResult : this.savesPublishResult;
  const urlEl = isEndgame ? this.endgamePublishUrl : this.savesPublishUrl;
  const openEl = isEndgame ? this.endgamePublishOpen : this.savesPublishOpen;

  if (panel) panel.hidden = false;
  if (titleEl && state.defaultTitle && !titleEl.value.trim()) {
    titleEl.value = state.defaultTitle;
  }
  if (confirmBtn) confirmBtn.disabled = Boolean(state.busy);
  if (statusEl) {
    statusEl.style.color = state.error ? '#ff7d87' : '#9fd4ff';
    statusEl.textContent = state.error || state.status || '';
  }
  if (state.url && resultEl && urlEl && openEl) {
    resultEl.hidden = false;
    urlEl.value = state.url;
    openEl.href = state.url;
    void this._copyTextToClipboard(
      state.url,
      statusEl,
      t('uiFront.publish.publishedCopied', undefined, 'Replay published. The link is on your clipboard.')
    );
  } else if (resultEl && !state.url) {
    resultEl.hidden = true;
  }
}

export function resetPublishPanels(this: DialogsController): void {
  this._savesPublishTargetSource = 'current';
  for (const [panel, titleEl, statusEl, resultEl, urlEl, btn] of [
    [
      this.savesPublishPanel,
      this.savesPublishTitle,
      this.savesPublishStatus,
      this.savesPublishResult,
      this.savesPublishUrl,
      this.btnSavesPublishConfirm,
    ],
    [
      this.endgamePublishPanel,
      this.endgamePublishTitle,
      this.endgamePublishStatus,
      this.endgamePublishResult,
      this.endgamePublishUrl,
      this.btnEndgamePublishConfirm,
    ],
  ] as const) {
    if (panel) panel.hidden = true;
    if (titleEl) titleEl.value = '';
    if (statusEl) statusEl.textContent = '';
    if (resultEl) resultEl.hidden = true;
    if (urlEl) urlEl.value = '';
    if (btn) btn.disabled = false;
  }
}
