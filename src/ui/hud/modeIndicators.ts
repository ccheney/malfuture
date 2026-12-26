import { mountView } from '../deferredDom.js';
import { getActiveColorblindMode, getSemanticPalette } from '../../assets/palette.js';
import { DEFAULT_KEYBINDS, formatKeyCodeLabel } from '../../game/input.js';
import { t } from '../../i18n/format.js';
import {
  getWaveTrackerViewState,
  getDoomsdayStackViewState,
  getNomadicCaravanViewState,
  getMonolithSiegeViewState,
  getGauntletHudViewState,
  type HudSimLike,
} from './viewModels.js';
import type { HUDController } from './controller.js';

export function updateMonolithSiegeHud(this: HUDController, sim: HudSimLike, uiState: Record<string, any> = {}): void {
  const pill = this.monolithPillEl;
  if (!pill) return;
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
  const view = getMonolithSiegeViewState(sim, playerTeam, ignoreFog);
  this._monolithLastView = view;
  if (view.visible) mountView('monolith-siege');
  this._setHidden('monolithPillHidden', pill, !view.visible);
  if (!view.visible) return;

  const stateSig = `${view.phaseKey}|${view.role}|${view.citadelRevealed ? 1 : 0}`;
  if (this._domCache.monolithStateKey !== stateSig) {
    this._domCache.monolithStateKey = stateSig;
    if (pill.dataset) {
      pill.dataset.phase = view.phaseKey;
      pill.dataset.role = view.role;
      pill.dataset.revealed = view.citadelRevealed ? 'true' : 'false';
    }
    if (this.monolithPhaseBadgeEl?.dataset) {
      this.monolithPhaseBadgeEl.dataset.phase = view.phaseKey;
    }
  }

  this._setText('monolithRole', this.monolithRoleBadgeEl, view.roleText);
  this._setText('monolithPhase', this.monolithPhaseBadgeEl, view.phaseText);
  this._setText('monolithClock', this.monolithClockTimerEl, view.timerText);
  this._setText('monolithOuterText', this.monolithOuterTextEl, view.outerText);
  this._setText('monolithKeepText', this.monolithKeepTextEl, view.keepText);

  if (this._domCache.monolithClockPct !== view.clockFillPct) {
    this._domCache.monolithClockPct = view.clockFillPct;
    if (this.monolithClockFillEl?.style) this.monolithClockFillEl.style.width = `${view.clockFillPct}%`;
    this.monolithClockProgressEl?.setAttribute?.('aria-valuenow', String(view.clockFillPct));
  }
  if (this._domCache.monolithOuterPct !== view.outerPct) {
    this._domCache.monolithOuterPct = view.outerPct;
    if (this.monolithOuterFillEl?.style) this.monolithOuterFillEl.style.width = `${view.outerPct}%`;
    this.monolithOuterBarEl?.setAttribute?.('aria-valuenow', String(view.outerPct));
  }
  if (this._domCache.monolithKeepPct !== view.keepPct) {
    this._domCache.monolithKeepPct = view.keepPct;
    if (this.monolithKeepFillEl?.style) this.monolithKeepFillEl.style.width = `${view.keepPct}%`;
    this.monolithKeepBarEl?.setAttribute?.('aria-valuenow', String(view.keepPct));
  }
}

export function updateNomadicCaravanHud(this: HUDController, sim: HudSimLike, uiState: Record<string, any> = {}): void {
  const pill = this.nomadicPillEl;
  if (!pill) return;
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
  const provisional = getNomadicCaravanViewState(sim, playerTeam, ignoreFog);
  let peak = 0;
  if (provisional.visible && provisional.anchorKey) {
    const prev = this._nomadicLocalPeakByAnchor.get(provisional.anchorKey) || 0;
    peak = Math.max(prev, provisional.reserveBaseline);
    if (peak > prev) {
      if (this._nomadicLocalPeakByAnchor.size > 24) this._nomadicLocalPeakByAnchor.clear();
      this._nomadicLocalPeakByAnchor.set(provisional.anchorKey, peak);
    }
  }
  const view =
    peak > provisional.reserveBaseline ? getNomadicCaravanViewState(sim, playerTeam, ignoreFog, peak) : provisional;
  this._nomadicLastView = view;
  if (view.visible) mountView('nomadic-caravan');
  this._setHidden('nomadicPillHidden', pill, !view.visible);
  if (!view.visible) return;

  const stateSig = `${view.statusKey}|${view.integrityTone}|${view.reserveTone}|${view.isLowReserve ? 1 : 0}`;
  if (this._domCache.nomadicStateKey !== stateSig) {
    this._domCache.nomadicStateKey = stateSig;
    if (pill.dataset) {
      pill.dataset.status = view.statusKey;
      pill.dataset.integrityTone = view.integrityTone;
      pill.dataset.reserveTone = view.reserveTone;
    }
    pill.classList?.toggle?.('is-low-reserve', view.isLowReserve);
  }

  this._setText('nomadicStatus', this.nomadicStatusEl, view.statusText);
  this._setText('nomadicFootprint', this.nomadicFootprintEl, view.footprintText);
  this._setText('nomadicIntegrityText', this.nomadicIntegrityTextEl, view.integrityText);
  this._setText('nomadicReserveText', this.nomadicReserveTextEl, view.reserveText);
  this._setText('nomadicActionLabel', this.nomadicActionLabelEl, view.actionLabel);

  if (this._domCache.nomadicIntPct !== view.integrityPct) {
    this._domCache.nomadicIntPct = view.integrityPct;
    if (this.nomadicIntegrityFillEl?.style) this.nomadicIntegrityFillEl.style.width = `${view.integrityPct}%`;
    this.nomadicIntegrityBarEl?.setAttribute?.('aria-valuenow', String(view.integrityPct));
  }
  if (this._domCache.nomadicResPct !== view.reservePct) {
    this._domCache.nomadicResPct = view.reservePct;
    if (this.nomadicReserveFillEl?.style) this.nomadicReserveFillEl.style.width = `${view.reservePct}%`;
    this.nomadicReserveBarEl?.setAttribute?.('aria-valuenow', String(view.reservePct));
  }
  if (this.nomadicActionBtn) {
    const dis = view.actionKind === 'none';
    if (this._domCache.nomadicActionDis !== dis) {
      this._domCache.nomadicActionDis = dis;
      this.nomadicActionBtn.disabled = dis;
    }
    const keyLabel = formatKeyCodeLabel(this._keybinds?.packDeploy || DEFAULT_KEYBINDS.packDeploy);
    this._setText('nomadicActionKey', this.nomadicActionKeyEl, keyLabel);
  }
}

export function updateDoomsdayStack(this: HUDController, sim: HudSimLike, uiState: Record<string, any> = {}): void {
  if (!this.doomsdayStackEl && sim?.gameMode === 'superweapon_race') {
    this._ensureDoomsdayStackDom();
  }
  const stackEl = this.doomsdayStackEl;
  if (!stackEl) return;

  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
  const view = getDoomsdayStackViewState(sim, playerTeam, ignoreFog, this.readOnlyMode || playerTeam < 0);
  this._setHidden('doomsdayStackHidden', stackEl, !view.visible);
  this.doomsdayStackEl?.parentElement?.classList?.toggle('doomsday-visible', view.visible);
  if (!view.visible) return;

  if (this.doomsdayAlertEl) {
    const hasStrike = view.pendingStrikeCount > 0;
    this._setHidden('doomsdayStrikeAlertHidden', this.doomsdayAlertEl, !hasStrike);
    if (hasStrike) {
      this._setText(
        'doomsdayStrikeAlertText',
        this.doomsdayAlertEl,
        view.pendingStrikeCount > 1
          ? t('uiHud.doomsday.salvoCount', { count: view.pendingStrikeCount }, `SALVO ×${view.pendingStrikeCount}`)
          : t('uiHud.doomsday.strikeInbound', undefined, 'STRIKE INBOUND')
      );
    }
  }

  const rowsHost = this.doomsdayRowsEl;
  if (!rowsHost || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
  if (!this._doomsdayRowPool) this._doomsdayRowPool = [];

  const stackKey =
    `${view.pendingStrikeCount}|` +
    view.teams
      .map(
        (t) =>
          `${t.team}:${t.defeated ? 1 : 0}:${t.lowPower ? 1 : 0}:${t.canJump ? 1 : 0}:${t.jumpX ?? ''}:${t.jumpZ ?? ''}:${t.colorHex}|` +
          t.cannons
            .map((c) => `c${c.buildingId}:${c.status}:${c.timerText}:${c.revealed ? 1 : 0}:${c.x ?? ''}:${c.z ?? ''}`)
            .join(',') +
          `|` +
          t.wonders
            .map(
              (w) =>
                `w${w.buildingId}:${w.ascendanceActive ? 1 : 0}:${w.timerText}:${w.revealed ? 1 : 0}:${w.x ?? ''}:${w.z ?? ''}`
            )
            .join(',')
      )
      .join(';');

  if (this._domCache.doomsdayStackKey === stackKey) return;
  this._domCache.doomsdayStackKey = stackKey;

  const teams = view.teams;
  while (this._doomsdayRowPool.length < teams.length) {
    const row = document.createElement('div');
    row.className = 'doomsday-row';
    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'doomsday-row-team';
    const chipsWrap = document.createElement('span');
    chipsWrap.className = 'doomsday-chips';
    const idleChip = document.createElement('span');
    idleChip.className = 'doomsday-chip is-idle';
    idleChip.textContent = t('uiHud.doomsday.standby', undefined, 'STANDBY');
    chipsWrap.appendChild(idleChip);
    row.append(label, chipsWrap);
    rowsHost.appendChild(row);
    this._doomsdayRowPool.push({ row, label, chipsWrap, chips: [], idleChip, structKey: '' });
  }

  for (let i = 0; i < this._doomsdayRowPool.length; i++) {
    const slot = this._doomsdayRowPool[i];
    if (i >= teams.length) {
      if (!slot.row.hidden) slot.row.hidden = true;
      continue;
    }
    const tm = teams[i];
    if (slot.row.hidden) slot.row.hidden = false;

    if (slot.label.textContent !== tm.name) slot.label.textContent = tm.name;
    slot.row.classList?.toggle?.('is-defeated', tm.defeated);
    slot.row.style?.setProperty?.('--doomsday-team-col', tm.colorHex);

    if (slot.row.dataset) {
      slot.row.dataset.team = String(tm.team);
      slot.row.dataset.revealed = tm.canJump ? 'true' : 'false';
      if (tm.canJump && tm.jumpX !== null && tm.jumpZ !== null) {
        slot.row.dataset.x = String(tm.jumpX);
        slot.row.dataset.z = String(tm.jumpZ);
      } else {
        delete slot.row.dataset.x;
        delete slot.row.dataset.z;
      }
    }
    if (slot.label.dataset) {
      slot.label.dataset.team = String(tm.team);
      slot.label.dataset.revealed = tm.canJump ? 'true' : 'false';
      if (tm.canJump && tm.jumpX !== null && tm.jumpZ !== null) {
        slot.label.dataset.x = String(tm.jumpX);
        slot.label.dataset.z = String(tm.jumpZ);
      } else {
        delete slot.label.dataset.x;
        delete slot.label.dataset.z;
      }
    }
    slot.label.setAttribute?.('aria-disabled', String(!tm.canJump));
    slot.label.title = tm.canJump
      ? t('uiHud.doomsday.jumpToTeamTip', { name: tm.name }, `Click to jump camera to ${tm.name}`)
      : t('uiHud.doomsday.hiddenTeamTip', { name: tm.name }, `${tm.name} — location hidden under Fog of War`);

    const chipItems: Array<{
      kind: 'cannon' | 'wonder';
      text: string;
      status: string;
      ascendance: boolean;
      revealed: boolean;
      x: number | null;
      z: number | null;
      tip: string;
    }> = [];

    for (let c = 0; c < tm.cannons.length; c++) {
      const cn = tm.cannons[c];
      const prefix = tm.cannons.length > 1 ? `C${cn.index} ` : '';
      chipItems.push({
        kind: 'cannon',
        text: `${prefix}${cn.timerText}`,
        status: cn.status,
        ascendance: false,
        revealed: cn.revealed,
        x: cn.x,
        z: cn.z,
        tip: cn.revealed
          ? t(
              'uiHud.doomsday.jumpCannonTip',
              { timer: cn.timerText },
              `Click to jump to Catalyst Cannon (${cn.timerText})`
            )
          : t(
              'uiHud.doomsday.hiddenCannonTip',
              { timer: cn.timerText },
              `Catalyst Cannon (${cn.timerText}) — hidden under Fog of War`
            ),
      });
    }
    for (let w = 0; w < tm.wonders.length; w++) {
      const wn = tm.wonders[w];
      chipItems.push({
        kind: 'wonder',
        text: wn.timerText,
        status: wn.constructing ? 'constructing' : wn.ascendanceActive ? 'ready' : 'charging',
        ascendance: wn.ascendanceActive,
        revealed: wn.revealed,
        x: wn.x,
        z: wn.z,
        tip: wn.revealed
          ? t(
              'uiHud.doomsday.jumpWonderTip',
              { timer: wn.timerText },
              `Click to jump to Sovereignty Spire (${wn.timerText})`
            )
          : t(
              'uiHud.doomsday.hiddenWonderTip',
              { timer: wn.timerText },
              `Sovereignty Spire (${wn.timerText}) — hidden under Fog of War`
            ),
      });
    }

    const idleHidden = chipItems.length > 0 || tm.defeated;
    if (slot.idleChip.hidden !== idleHidden) slot.idleChip.hidden = idleHidden;
    if (!idleHidden) {
      const idleTxt = tm.lowPower
        ? t('uiHud.doomsday.lowPwr', undefined, 'LOW PWR')
        : t('uiHud.doomsday.noSilo', undefined, 'NO SILO');
      if (slot.idleChip.textContent !== idleTxt) slot.idleChip.textContent = idleTxt;
    }

    while (slot.chips.length < chipItems.length) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'doomsday-chip';
      slot.chipsWrap.appendChild(chip);
      slot.chips.push(chip);
    }

    for (let k = 0; k < slot.chips.length; k++) {
      const chipEl = slot.chips[k];
      if (k >= chipItems.length) {
        if (!chipEl.hidden) chipEl.hidden = true;
        continue;
      }
      const item = chipItems[k];
      if (chipEl.hidden) chipEl.hidden = false;
      if (chipEl.textContent !== item.text) chipEl.textContent = item.text;
      chipEl.classList?.toggle?.('is-wonder', item.kind === 'wonder');
      if (chipEl.dataset) {
        chipEl.dataset.kind = item.kind;
        chipEl.dataset.status = item.status;
        chipEl.dataset.ascendance = item.ascendance ? 'true' : 'false';
        chipEl.dataset.revealed = item.revealed ? 'true' : 'false';
        if (item.revealed && item.x !== null && item.z !== null) {
          chipEl.dataset.x = String(item.x);
          chipEl.dataset.z = String(item.z);
        } else {
          delete chipEl.dataset.x;
          delete chipEl.dataset.z;
        }
      }
      chipEl.title = item.tip;
    }
  }
}

export function updateWaveTracker(this: HUDController, sim: HudSimLike, uiState: Record<string, any> = {}): void {
  const pill = this.waveTrackerPillEl;
  if (!pill) return;
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
  const view = getWaveTrackerViewState(sim, playerTeam, ignoreFog);
  if (view.visible) mountView('wave-tracker');
  this._setHidden('waveTrackerPill', pill, !view.visible);
  if (!view.visible) return;

  const sem = getSemanticPalette();
  const cbMode = getActiveColorblindMode();
  if (this._domCache.wavePalette !== cbMode) {
    this._domCache.wavePalette = cbMode;
    pill.style?.setProperty?.('--wave-accent', sem.allyHex);
    pill.style?.setProperty?.('--wave-ok', sem.friendlyHex);
    pill.style?.setProperty?.('--wave-warn', sem.warningHex);
    pill.style?.setProperty?.('--wave-danger', sem.enemyHex);
  }

  const waveStateSig = `${view.phaseKey}:${view.isBoss ? 1 : 0}`;
  if (this._domCache.waveStateSig !== waveStateSig) {
    this._domCache.waveStateSig = waveStateSig;
    if (pill.dataset) {
      pill.dataset.phase = view.phaseKey;
      pill.dataset.boss = view.isBoss ? 'true' : 'false';
    }
    if (this.wavePhaseEl?.dataset) {
      this.wavePhaseEl.dataset.phase = view.phaseKey;
      this.wavePhaseEl.dataset.boss = view.isBoss ? 'true' : 'false';
    }
  }
  this._setText('waveNum', this.waveNumEl, view.waveText);
  if (this.wavePhaseEl) {
    this._setText('wavePhase', this.wavePhaseEl, view.phaseText);
  }
  this._setText('waveTimer', this.waveTimerEl, view.timerText);
  const pctRounded = Math.round(view.fillPct);
  if (this._domCache.wavePct !== pctRounded) {
    this._domCache.wavePct = pctRounded;
    if (this.waveFillEl?.style) this.waveFillEl.style.width = `${pctRounded}%`;
    this.waveProgressEl?.setAttribute?.('aria-valuenow', String(pctRounded));
  }
  this._setText('waveHostiles', this.waveHostilesEl, view.hostilesText);
  if (this.waveEventEl) {
    this._setHidden('waveEventHidden', this.waveEventEl, !view.eventText);
    if (view.eventText) {
      this._setText('waveEvent', this.waveEventEl, view.eventText);
      if (this._domCache.waveEventTone !== view.eventTone) {
        this._domCache.waveEventTone = view.eventTone;
        if (this.waveEventEl.dataset) this.waveEventEl.dataset.tone = view.eventTone;
      }
    }
  }
  this._setText('waveScore', this.waveScoreEl, view.scoreText);
  if (this.waveTelegraphBannerEl) {
    this._setHidden('waveTelegraphHidden', this.waveTelegraphBannerEl, !view.telegraphBanner.visible);
    if (view.telegraphBanner.visible) {
      this._setText('waveTelegraphThreat', this.waveTelegraphThreatEl, view.telegraphBanner.threatText);
      this._setText('waveTelegraphPortals', this.waveTelegraphPortalsEl, view.telegraphBanner.portalsText);
      this._setText('waveTelegraphComp', this.waveTelegraphCompEl, view.telegraphBanner.compText);
    }
  }
}

export function updateGauntletHud(this: HUDController, sim: HudSimLike, uiState: Record<string, any> = {}): void {
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
  const selectedIds = Array.isArray(uiState.selectedIds) ? (uiState.selectedIds as number[]) : [];
  const view = getGauntletHudViewState(sim, playerTeam, selectedIds, ignoreFog);
  this._gauntletLastView = view;

  if (view.visible) mountView('gauntlet-objectives');
  this._setHidden('gauntletObjHidden', this.gauntletObjPillEl, !view.visible);
  this._setHidden('gauntletSquadHidden', this.gauntletSquadPanelEl, !view.visible);
  if (!view.visible) return;

  if (this.gauntletObjPillEl) {
    if (this._domCache.gauntletMedal !== view.medalPace) {
      this._domCache.gauntletMedal = view.medalPace;
      if (this.gauntletObjPillEl.dataset) this.gauntletObjPillEl.dataset.medal = view.medalPace;
      if (this.gauntletMedalBadgeEl?.dataset) this.gauntletMedalBadgeEl.dataset.medal = view.medalPace;
    }
    this._setText('gauntletOpBadge', this.gauntletOpBadgeEl, view.operationName);
    this._setText('gauntletMedalBadge', this.gauntletMedalBadgeEl, view.medalLabel);
    this._setText('gauntletClockTimer', this.gauntletClockTimerEl, view.clockText);
    const hasDrop = view.skydropReady > 0;
    this._setHidden('gauntletDropHidden', this.gauntletSkydropBadgeEl, !hasDrop);
    if (hasDrop) this._setText('gauntletDropText', this.gauntletSkydropBadgeEl, view.skydropText);

    const objKey =
      view.objectives
        .map(
          (o) =>
            `${o.id}:${o.priority}:${o.completed ? 1 : 0}:${o.progressText}:${o.canJump ? 1 : 0}:${o.x ?? ''}:${o.z ?? ''}`
        )
        .join('|') +
      ';cp=' +
      view.checkpoints
        .map((c) => `${c.id}:${c.reached ? 1 : 0}:${c.canJump ? 1 : 0}:${c.x ?? ''}:${c.z ?? ''}`)
        .join('|');

    if (this._domCache.gauntletObjKey !== objKey) {
      this._domCache.gauntletObjKey = objKey;
      const listEl = this.gauntletObjListEl;
      if (listEl && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        while (this._gauntletObjPool.length < view.objectives.length) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'gauntlet-obj-row';
          btn.setAttribute('role', 'listitem');
          const pri = document.createElement('span');
          pri.className = 'gauntlet-obj-pri';
          const lbl = document.createElement('span');
          lbl.className = 'gauntlet-obj-lbl';
          const prog = document.createElement('span');
          prog.className = 'gauntlet-obj-prog nm';
          btn.append(pri, lbl, prog);
          listEl.appendChild(btn);
          this._gauntletObjPool.push({ btn, pri, lbl, prog, sig: '' });
        }
        for (let i = 0; i < this._gauntletObjPool.length; i++) {
          const slot = this._gauntletObjPool[i];
          if (i >= view.objectives.length) {
            if (!slot.btn.hidden) slot.btn.hidden = true;
            continue;
          }
          const o = view.objectives[i];
          if (slot.btn.hidden) slot.btn.hidden = false;
          const sig = `${o.id}|${o.priority}|${o.completed ? 1 : 0}|${o.label}|${o.progressText}|${o.canJump ? 1 : 0}|${o.x ?? ''}|${o.z ?? ''}`;
          if (slot.sig !== sig) {
            slot.sig = sig;
            slot.btn.classList.toggle('is-done', o.completed);
            slot.btn.classList.toggle('is-secondary', o.priority === 'secondary');
            slot.btn.disabled = !o.canJump;
            if (slot.btn.dataset) {
              slot.btn.dataset.objectiveId = o.id;
              if (o.canJump && o.x !== null && o.z !== null) {
                slot.btn.dataset.jumpX = String(o.x);
                slot.btn.dataset.jumpZ = String(o.z);
              } else {
                delete slot.btn.dataset.jumpX;
                delete slot.btn.dataset.jumpZ;
              }
            }
            slot.pri.textContent =
              o.priority === 'secondary'
                ? t('uiHud.gauntlet.priorityBonus', undefined, 'BONUS')
                : t('uiHud.gauntlet.priorityPrimary', undefined, 'PRI');
            slot.lbl.textContent = o.label;
            slot.prog.textContent = o.progressText;
          }
        }
      }

      const cpRow = this.gauntletCheckpointsEl;
      if (cpRow) {
        this._setHidden('gauntletCpRowHidden', cpRow, view.checkpoints.length === 0);
        if (
          view.checkpoints.length > 0 &&
          typeof document !== 'undefined' &&
          typeof document.createElement === 'function'
        ) {
          while (this._gauntletCheckpointPool.length < view.checkpoints.length) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'gauntlet-cp-chip';
            const dot = document.createElement('span');
            dot.className = 'gauntlet-cp-dot';
            dot.setAttribute('aria-hidden', 'true');
            const lbl = document.createElement('span');
            lbl.className = 'gauntlet-cp-lbl';
            btn.append(dot, lbl);
            cpRow.appendChild(btn);
            this._gauntletCheckpointPool.push({ btn, dot, lbl, sig: '' });
          }
          for (let i = 0; i < this._gauntletCheckpointPool.length; i++) {
            const slot = this._gauntletCheckpointPool[i];
            if (i >= view.checkpoints.length) {
              if (!slot.btn.hidden) slot.btn.hidden = true;
              continue;
            }
            const cp = view.checkpoints[i];
            if (slot.btn.hidden) slot.btn.hidden = false;
            const sig = `${cp.id}|${cp.reached ? 1 : 0}|${cp.canJump ? 1 : 0}|${cp.label}|${cp.x ?? ''}|${cp.z ?? ''}`;
            if (slot.sig !== sig) {
              slot.sig = sig;
              slot.btn.classList.toggle('is-reached', cp.reached);
              slot.btn.disabled = !cp.canJump;
              if (slot.btn.dataset) {
                slot.btn.dataset.checkpointId = cp.id;
                if (cp.canJump && cp.x !== null && cp.z !== null) {
                  slot.btn.dataset.jumpX = String(cp.x);
                  slot.btn.dataset.jumpZ = String(cp.z);
                } else {
                  delete slot.btn.dataset.jumpX;
                  delete slot.btn.dataset.jumpZ;
                }
              }
              slot.lbl.textContent = cp.label;
            }
          }
        }
      }
    }
  }

  if (this.gauntletSquadPanelEl) {
    this._setText(
      'gauntletSquadCount',
      this.gauntletSquadCountEl,
      `${view.squadAlive} / ${view.squadInitial} · ${view.preservationPct}%`
    );
    const squadKey = view.squad
      .map((u) => `${u.id}:${u.hp}:${u.maxHp}:${u.hpPct}:${u.selected ? 1 : 0}:${u.statusTags.join(',')}`)
      .join('|');
    if (this._domCache.gauntletSquadKey !== squadKey) {
      this._domCache.gauntletSquadKey = squadKey;
      const listEl = this.gauntletSquadListEl;
      if (listEl && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        while (this._gauntletSquadPool.length < view.squad.length) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'gauntlet-squad-row';
          btn.setAttribute('role', 'listitem');
          const topRow = document.createElement('div');
          topRow.className = 'gauntlet-squad-top';
          const role = document.createElement('span');
          role.className = 'gauntlet-squad-role';
          const name = document.createElement('span');
          name.className = 'gauntlet-squad-name';
          const status = document.createElement('span');
          status.className = 'gauntlet-squad-status';
          const hpText = document.createElement('span');
          hpText.className = 'gauntlet-squad-hp nm';
          topRow.append(role, name, status, hpText);
          const barTrack = document.createElement('div');
          barTrack.className = 'gauntlet-squad-bar';
          const barFill = document.createElement('div');
          barFill.className = 'gauntlet-squad-fill';
          barTrack.appendChild(barFill);
          btn.append(topRow, barTrack);
          listEl.appendChild(btn);
          this._gauntletSquadPool.push({ btn, topRow, role, name, status, hpText, barTrack, barFill, sig: '' });
        }
        for (let i = 0; i < this._gauntletSquadPool.length; i++) {
          const slot = this._gauntletSquadPool[i];
          if (i >= view.squad.length) {
            if (!slot.btn.hidden) slot.btn.hidden = true;
            continue;
          }
          const u = view.squad[i];
          if (slot.btn.hidden) slot.btn.hidden = false;
          const statusStr = u.statusTags.join(' ');
          const sig = `${u.id}|${u.roleTag}|${u.name}|${u.hp}|${u.maxHp}|${u.hpPct}|${u.hpTone}|${u.selected ? 1 : 0}|${statusStr}`;
          if (slot.sig !== sig) {
            slot.sig = sig;
            slot.btn.classList.toggle('is-selected', u.selected);
            slot.btn.setAttribute('aria-pressed', String(u.selected));
            if (slot.btn.dataset) {
              slot.btn.dataset.unitId = String(u.id);
              slot.btn.dataset.unitType = u.type;
              slot.btn.dataset.hpTone = u.hpTone;
            }
            slot.role.textContent = u.roleTag;
            slot.name.textContent = u.name;
            slot.status.textContent = statusStr;
            slot.status.hidden = statusStr.length === 0;
            slot.hpText.textContent = `${u.hpPct}%`;
            slot.barFill.style.width = `${u.hpPct}%`;
            if (slot.barFill.dataset) slot.barFill.dataset.tone = u.hpTone;
          }
        }
      }
    }
  }
}
