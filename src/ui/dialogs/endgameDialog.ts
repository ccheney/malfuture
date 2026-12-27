import { uiById, mountView } from '../deferredDom.js';
import { getLocalizedMapName, getLocalizedModeName } from '../../i18n/catalogFormat.js';
import { formatNumber, t } from '../../i18n/format.js';
import { MAPS } from '../../game/config.js';
import {
  getGauntletBestMedal,
  getSiegePersonalBest,
  loadGauntletMedals,
  loadSiegePersonalBests,
  recordGauntletMedal,
  recordSiegePersonalBest,
  type GauntletMedalComparison,
  type SiegeBestComparison,
} from '../matchHistory.js';
import { type GameModeId } from '../../game/types.js';
import {
  type DebriefRawStats,
  type DebriefStatCell,
  type SiegeEndgameStats,
  computeSiegeDebriefStats,
  type MonolithSiegeEndgameStats,
  computeMonolithSiegeDebriefStats,
  type GauntletEndgameStats,
  getNextGauntletOperationId,
  computeGauntletDebriefStats,
  getSiegeCoopBreakdownRows,
  computeDebriefStats,
  type DebriefTeam,
  getDebriefTeamRows,
  type EndgameDebriefData,
  setRematchPriority,
  buildOrbitalDispatch,
} from './viewModels.js';
import type { DialogsController } from './controller.js';

export function openEndgame(
  this: DialogsController,
  {
    victory,
    observerMode = false,
    canRematch = true,
    canContinueEndless = false,
    isReplayPlayback = false,
    gameMode = 'skirmish',
    siegeStats = null,
    monolithStats = null,
    gauntletStats = null,
    reason,
    mapName,
    teams,
    localTeam = 0,
    stats = {},
    canExportReplay = false,
    defaultReplayTitle = '',
    orbitalFront,
  }: {
    victory: boolean;
    observerMode?: boolean;
    /** False after an online, replay or observer match: PLAY AGAIN and NEW SEED REMATCH hide. */
    canRematch?: boolean;
    /** True after a Holdout Victory in Siege Protocol to continue seamlessly into Endless. */
    canContinueEndless?: boolean;
    isReplayPlayback?: boolean;
    gameMode?: GameModeId | string;
    siegeStats?: SiegeEndgameStats | null;
    monolithStats?: MonolithSiegeEndgameStats | null;
    gauntletStats?: GauntletEndgameStats | null;
    reason?: string;
    mapName?: string;
    localTeam?: number;
    teams?: DebriefTeam[];
    stats?: DebriefRawStats;
    canExportReplay?: boolean;
    defaultReplayTitle?: string;
    orbitalFront?: { nextMapName: string; dispatch: string; onCommandDesk: () => void };
  }
): void {
  mountView('endgame');
  if (!this.endgameDialog || this.endgameDialog.open) return;

  const isSiege = gameMode === 'siege_protocol' || Boolean(siegeStats);
  const isMonolith = gameMode === 'monolith_siege' || Boolean(monolithStats);
  const isDoomsday = gameMode === 'superweapon_race';
  const isNomadic = gameMode === 'nomadic_mcv';
  const isGauntlet = gameMode === 'tactical_gauntlet' || Boolean(gauntletStats);
  const isSkirmish = gameMode === 'skirmish' && !isSiege && !isMonolith && !isGauntlet;
  const front = isSkirmish && canRematch && !observerMode && !isReplayPlayback ? orbitalFront : undefined;
  this._endgameCommandDesk = front?.onCommandDesk;
  const preferNextDistrict = Boolean(front && victory);
  // An observer's match neither won nor lost: it takes the neutral (non-defeat) styling.
  this.endgameDialog.dataset.outcome = observerMode ? 'observer' : victory ? 'victory' : 'defeat';

  if (this.endgameDebrief) {
    this.endgameDebrief.hidden = true;
  }
  const gradeColEl = uiById('endgame-grade-col');
  if (gradeColEl) {
    gradeColEl.dataset.grade = '';
  }
  const gradeLetterEl = uiById('endgame-grade-letter');
  if (gradeLetterEl) {
    gradeLetterEl.textContent = '—';
  }
  const gradeScaleEl = uiById('endgame-grade-scale');
  if (gradeScaleEl) {
    for (const el of gradeScaleEl.querySelectorAll('.gs')) {
      el.classList.remove('on');
    }
  }
  const grWrap = gradeColEl?.querySelector('.gr');
  grWrap?.setAttribute('aria-label', t('uiFront.endgame.gradePendingAria', undefined, 'Tactical grade pending'));

  const nextOpId = isGauntlet
    ? (gauntletStats?.nextOperationId ??
      getNextGauntletOperationId(String(gauntletStats?.operationId || 'gauntlet_blackout')))
    : null;
  const nextOpName = nextOpId
    ? gauntletStats?.nextOperationName ||
      getLocalizedMapName(nextOpId, MAPS[nextOpId]?.shortName || MAPS[nextOpId]?.name || nextOpId)
    : null;

  this._endgameCanRematch = Boolean(canRematch);
  this._endgameCanSwapSides = Boolean(isMonolith && canRematch && !observerMode);
  this._endgameCanContinueEndless = Boolean(isSiege && victory && !observerMode && canContinueEndless);
  this._endgameNextOperationId = nextOpId;
  this._endgameCanNextOperation = Boolean(isGauntlet && nextOpId && canRematch && !observerMode);
  if (this.btnEndgameNewSeed) {
    this.btnEndgameNewSeed.hidden = !canRematch || isGauntlet;
    this.btnEndgameNewSeed.textContent = front
      ? `Next district · ${front.nextMapName}`
      : t('html.dialogs.endgame.newSeedBtn', undefined, 'NEW SEED REMATCH');
    setRematchPriority(this.btnEndgameNewSeed, preferNextDistrict);
  }
  if (this.btnEndgameSwapSides) this.btnEndgameSwapSides.hidden = !this._endgameCanSwapSides;
  if (this.btnEndgamePlayAgain) {
    this.btnEndgamePlayAgain.hidden = !canRematch;
    setRematchPriority(this.btnEndgamePlayAgain, !preferNextDistrict);
    this.btnEndgamePlayAgain.textContent = front
      ? 'Fight again'
      : isGauntlet
        ? t('uiFront.endgame.retryOperation', undefined, 'RETRY OPERATION')
        : isSiege || isMonolith
          ? t('uiFront.endgame.sameSeedRematch', undefined, 'SAME SEED REMATCH')
          : t('uiFront.endgame.playAgain', undefined, 'PLAY AGAIN');
  }
  if (this.btnEndgameContinueEndless) {
    this.btnEndgameContinueEndless.hidden = !this._endgameCanContinueEndless;
  }
  if (this.btnEndgameNextOperation) {
    this.btnEndgameNextOperation.hidden = !this._endgameCanNextOperation;
    if (this._endgameCanNextOperation && nextOpName) {
      this.btnEndgameNextOperation.textContent = t(
        'uiFront.debrief.gauntlet.nextOp',
        { name: String(nextOpName).toUpperCase() },
        `NEXT: ${String(nextOpName).toUpperCase()}`
      );
    }
  }
  if (this.btnEndgameExportReplay) {
    this.btnEndgameExportReplay.hidden = !canExportReplay;
  }
  if (this.btnEndgamePublishReplay) {
    this.btnEndgamePublishReplay.hidden = !canExportReplay;
  }
  if (this.endgamePublishPanel) {
    this.endgamePublishPanel.hidden = true;
  }
  if (this.endgamePublishTitle && defaultReplayTitle) {
    this.endgamePublishTitle.value = defaultReplayTitle;
  }

  if (this.endgameKicker) {
    const msRole = monolithStats?.role;
    const medalWord = gauntletStats?.medal
      ? t(`uiFront.medal.${gauntletStats.medal}`, undefined, gauntletStats.medal.toUpperCase())
      : t('uiFront.endgame.operationalMedal', undefined, 'OPERATIONAL');
    this.endgameKicker.textContent = observerMode
      ? t('uiFront.endgame.kicker.observer', undefined, 'MATCH CONCLUDED')
      : isGauntlet
        ? victory
          ? t('uiFront.endgame.kicker.gauntletWin', { medal: medalWord }, `TACTICAL GAUNTLET // ${medalWord} MEDAL`)
          : t('uiFront.endgame.kicker.gauntletLose', undefined, 'TACTICAL GAUNTLET // OPERATION FAILED')
        : isSiege
          ? victory
            ? t('uiFront.endgame.kicker.siegeWin', undefined, 'SIEGE PROTOCOL // CITADEL HELD')
            : t('uiFront.endgame.kicker.siegeLose', undefined, 'SIEGE PROTOCOL // CITADEL FALLEN')
          : isMonolith
            ? msRole === 'attacker'
              ? victory
                ? t('uiFront.endgame.kicker.monolithAtkWin', undefined, 'MONOLITH SIEGE // CITADEL BREACHED')
                : t('uiFront.endgame.kicker.monolithAtkLose', undefined, 'MONOLITH SIEGE // SIEGE REPELLED')
              : victory
                ? t('uiFront.endgame.kicker.monolithDefWin', undefined, 'MONOLITH SIEGE // CITADEL HELD')
                : t('uiFront.endgame.kicker.monolithDefLose', undefined, 'MONOLITH SIEGE // CITADEL FALLEN')
            : victory
              ? t('uiFront.endgame.kicker.victory', undefined, 'SECTOR SECURED')
              : t('uiFront.endgame.kicker.defeat', undefined, 'COMMAND LOST');
  }
  if (this.endgameTitle) {
    this.endgameTitle.textContent = observerMode
      ? t('uiFront.endgame.title.observer', undefined, 'MATCH COMPLETE')
      : victory
        ? t('uiFront.endgame.title.victory', undefined, 'VICTORY')
        : t('uiFront.endgame.title.defeat', undefined, 'DEFEAT');
  }
  if (this.endgameSubtitle) {
    this.endgameSubtitle.textContent =
      reason ||
      (observerMode
        ? t('uiFront.endgame.sub.observer', undefined, 'OBSERVER FEED ENDED — TELEMETRY READY FOR REPLAY')
        : isGauntlet
          ? victory
            ? t('uiFront.endgame.sub.gauntletWin', undefined, 'OPERATION OBJECTIVES COMPLETED')
            : t('uiFront.endgame.sub.gauntletLose', undefined, 'STRIKE SQUAD NEUTRALIZED')
          : victory
            ? t('uiFront.endgame.sub.victory', undefined, 'HOSTILE FORCES & STRUCTURES NEUTRALIZED')
            : t('uiFront.endgame.sub.defeat', undefined, 'ALL FRIENDLY STRUCTURES DESTROYED'));
  }

  const heroTeamsEl = uiById('endgame-hero-teams');
  if (heroTeamsEl) {
    heroTeamsEl.replaceChildren();
    const teamList = Array.isArray(teams) ? teams : [];
    const defenderCount = teamList.filter((tm) => !tm.isWaveDirector).length;
    const gauntletPlayerCount = teamList.filter(
      (tm) => tm.isHuman !== false && !(tm as { isHostileTeam?: boolean }).isHostileTeam
    ).length;
    if (mapName || teamList.length > 0) {
      const mapChip = document.createElement('span');
      mapChip.className = 'ch';
      const modeUpper = (modeId: string, fallback: string) => getLocalizedModeName(modeId, fallback).toUpperCase();
      const countLabel = isGauntlet
        ? ` · ${Math.max(1, gauntletPlayerCount)}P ${modeUpper('tactical_gauntlet', 'TACTICAL GAUNTLET')}`
        : isSiege
          ? ` · ${Math.max(1, defenderCount)}P ${modeUpper('siege_protocol', 'SIEGE PROTOCOL')}`
          : isMonolith
            ? ` · ${teamList.length}P ${modeUpper('monolith_siege', 'MONOLITH SIEGE')}`
            : isDoomsday
              ? ` · ${teamList.length}P ${modeUpper('superweapon_race', 'DOOMSDAY PROTOCOL')}`
              : isNomadic
                ? ` · ${teamList.length}P ${modeUpper('nomadic_mcv', 'NOMADIC PROTOCOL')}`
                : teamList.length > 0
                  ? ` · ${teamList.length}P ${modeUpper('skirmish', 'SKIRMISH')}`
                  : '';
      mapChip.textContent = `${String(mapName || t('uiFront.endgame.defaultSector', undefined, 'SECTOR')).toUpperCase()}${countLabel}`;
      heroTeamsEl.appendChild(mapChip);
    }
    for (const row of getDebriefTeamRows(Array.isArray(teams) ? teams : [], localTeam)) {
      const chip = document.createElement('span');
      chip.className = `ch endgame-team-chip ${row.tone}`;
      chip.textContent = row.label;
      heroTeamsEl.appendChild(chip);
    }
  }
  renderEndgameStats.call(
    this,
    front,
    isGauntlet,
    gauntletStats,
    victory,
    observerMode,
    isReplayPlayback,
    isSiege,
    siegeStats,
    isMonolith,
    monolithStats,
    stats,
    teams,
    localTeam
  );
}

function renderEndgameStats(
  this: DialogsController,
  front: { nextMapName: string; dispatch: string; onCommandDesk: () => void } | undefined,
  isGauntlet: boolean,
  gauntletStats: GauntletEndgameStats | null,
  victory: boolean,
  observerMode: boolean,
  isReplayPlayback: boolean,
  isSiege: boolean,
  siegeStats: SiegeEndgameStats | null,
  isMonolith: boolean,
  monolithStats: MonolithSiegeEndgameStats | null,
  stats: DebriefRawStats,
  teams: DebriefTeam[] | undefined,
  localTeam: number
): void {
  if (!this.endgameDialog) return;
  if (this.endgameStats) {
    this.endgameStats.replaceChildren();
    if (front) {
      this.endgameStats.appendChild(buildOrbitalDispatch(front.dispatch));
      this.endgameDialog.setAttribute('aria-describedby', 'endgame-orbital-dispatch');
    } else {
      this.endgameDialog.removeAttribute('aria-describedby');
    }
    let entries: DebriefStatCell[];
    if (isGauntlet && gauntletStats) {
      let medalComp: GauntletMedalComparison;
      if (victory && gauntletStats.medal && !observerMode && !isReplayPlayback) {
        medalComp = recordGauntletMedal({
          operationId: String(gauntletStats.operationId),
          medal: gauntletStats.medal,
          difficulty: gauntletStats.difficulty,
          score: gauntletStats.score,
          timeSec: gauntletStats.elapsedSec,
          preservationPct: gauntletStats.preservationPct,
          secondaryCompleted: gauntletStats.secondaryCompleted,
          secondaryTotal: gauntletStats.secondaryTotal,
        });
      } else {
        const stored = loadGauntletMedals();
        const prev = getGauntletBestMedal(stored, {
          operationId: String(gauntletStats.operationId),
          difficulty: gauntletStats.difficulty,
        });
        medalComp = {
          isNewBest: false,
          previousBestMedal: prev.bestMedal,
          bestMedal: prev.bestMedal,
          bestScore: prev.bestScore,
          bestTimeSec: prev.bestTimeSec,
        };
      }
      entries = computeGauntletDebriefStats(gauntletStats, medalComp);
    } else if (isSiege && siegeStats) {
      let bestInfo: SiegeBestComparison;
      if (!observerMode && !isReplayPlayback) {
        bestInfo = recordSiegePersonalBest({
          mapId: siegeStats.mapId,
          score: siegeStats.score,
          wavesCleared: siegeStats.wavesCleared,
          survivalTimeSec: siegeStats.survivalTimeSec,
          variant: siegeStats.variant,
          difficulty: siegeStats.difficulty,
        });
      } else {
        const stored = loadSiegePersonalBests();
        const prev = getSiegePersonalBest(stored, {
          mapId: siegeStats.mapId,
          difficulty: siegeStats.difficulty,
          variant: siegeStats.variant,
        });
        bestInfo = {
          isNewBest: false,
          previousBestScore: prev.bestScore,
          bestScore: prev.bestScore,
          bestWavesCleared: prev.bestWavesCleared,
          bestSurvivalTimeSec: prev.bestSurvivalTimeSec,
        };
      }
      entries = computeSiegeDebriefStats(siegeStats, bestInfo);
    } else if (isMonolith && monolithStats) {
      entries = computeMonolithSiegeDebriefStats(monolithStats, stats);
    } else {
      entries = computeDebriefStats(stats);
    }
    for (const item of entries) {
      const tile = document.createElement('div');
      tile.className = 'st stat-tile';
      if (item.tone !== 'default') {
        tile.dataset.tone = item.tone;
      }
      const lEl = document.createElement('span');
      lEl.className = 'lb stat-label';
      lEl.textContent = item.label;
      if (item.badge) {
        const badge = document.createElement('span');
        badge.className = 'ch siege-new-best-badge';
        badge.textContent = item.badge;
        lEl.appendChild(badge);
      }
      const vEl = document.createElement('b');
      vEl.className = 'stat-value';
      vEl.textContent = item.value;
      const sEl = document.createElement('span');
      sEl.className = 'nm stat-sub';
      sEl.textContent = item.sub;
      tile.append(lEl, vEl, sEl);
      this.endgameStats.appendChild(tile);
    }
  }

  if (this.endgameSiegeCoop && this.endgameSiegeCoopRows) {
    const coopRows =
      isSiege && siegeStats
        ? getSiegeCoopBreakdownRows(siegeStats.ledger, Array.isArray(teams) ? teams : [], localTeam)
        : [];
    this.endgameSiegeCoop.hidden = coopRows.length === 0;
    this.endgameSiegeCoopRows.replaceChildren();
    for (const row of coopRows) {
      const rowEl = document.createElement('div');
      rowEl.className = `endgame-siege-coop-row ${row.tone}`;
      const nameEl = document.createElement('div');
      nameEl.className = 'endgame-siege-coop-name';
      nameEl.textContent = row.label;
      const metricsEl = document.createElement('div');
      metricsEl.className = 'endgame-siege-coop-metrics';
      const bossPart =
        row.bossesKilled > 0
          ? t('uiFront.endgame.coopBossPart', { count: row.bossesKilled }, ` · ${row.bossesKilled} BOSS`)
          : '';
      const scoreStr = formatNumber(row.score);
      const dmgStr = formatNumber(row.damageDealt);
      metricsEl.textContent = t(
        'uiFront.endgame.coopMetrics',
        { score: scoreStr, kills: row.kills, bossPart, wreck: row.wreckageReclaimed, dmg: dmgStr },
        `SCORE ${scoreStr} · ${row.kills} KILLS${bossPart} · ${row.wreckageReclaimed} WRECK · ${dmgStr} DMG`
      );
      rowEl.append(nameEl, metricsEl);
      this.endgameSiegeCoopRows.appendChild(rowEl);
    }
  }

  // A finished match has nothing behind its debrief, so only the debrief's buttons close it. A replay can
  // still be watched again from its own controls.
  this.endgameDialog.setAttribute('closedby', isReplayPlayback ? 'closerequest' : 'none');
  this._markDialogOpened?.(this.endgameDialog);
  this.endgameDialog.showModal();
  // A previous debrief may still be scrolled down to its replay tools.
  if (front && this.endgameStats?.parentElement) this.endgameStats.parentElement.scrollTop = 0;
  this.onPauseChange(true);
}

export function enableEndgameReplay(this: DialogsController, defaultReplayTitle = ''): void {
  if (this.btnEndgameExportReplay) this.btnEndgameExportReplay.hidden = false;
  if (this.btnEndgamePublishReplay) this.btnEndgamePublishReplay.hidden = false;
  if (this.endgamePublishTitle && defaultReplayTitle && !this.endgamePublishTitle.value.trim()) {
    this.endgamePublishTitle.value = defaultReplayTitle;
  }
}

export function setEndgameDebrief(this: DialogsController, debrief: EndgameDebriefData | null | undefined): void {
  if (!this.endgameDebrief || !debrief) return;
  const rawGrade = String(debrief.tacticalGrade || 'B')
    .trim()
    .toUpperCase()
    .charAt(0);
  const grade = ['S', 'A', 'B', 'C', 'D'].includes(rawGrade) ? rawGrade : 'B';
  const srcTag =
    debrief.source === 'ai'
      ? t('uiFront.endgame.debriefSrcAi', undefined, 'ON-DEVICE AI')
      : t('uiFront.endgame.debriefSrcArchive', undefined, 'TACTICAL ARCHIVE');
  if (this.endgameDebriefGrade) {
    this.endgameDebriefGrade.textContent = t(
      'uiFront.endgame.debriefGradeLine',
      { grade, source: srcTag },
      `GRADE ${grade} · ${srcTag}`
    );
  }
  const gradeColEl = uiById('endgame-grade-col');
  if (gradeColEl) {
    gradeColEl.dataset.grade = grade;
    gradeColEl
      .querySelector('.gr')
      ?.setAttribute('aria-label', t('uiFront.endgame.gradeAria', { grade }, `Tactical grade ${grade}`));
  }
  const gradeLetterEl = uiById('endgame-grade-letter');
  if (gradeLetterEl) {
    gradeLetterEl.textContent = grade;
  }
  const gradeScaleEl = uiById('endgame-grade-scale');
  if (gradeScaleEl) {
    for (const el of gradeScaleEl.querySelectorAll<HTMLElement>('.gs')) {
      el.classList.toggle('on', el.dataset.grade === grade);
    }
  }
  if (this.endgameDebriefHeadline) {
    this.endgameDebriefHeadline.textContent = String(debrief.headline || '');
  }
  if (this.endgameDebriefTurning) {
    this.endgameDebriefTurning.textContent = String(debrief.turningPoint || '');
  }
  if (this.endgameDebriefLists) {
    this.endgameDebriefLists.replaceChildren();
    const buildCol = (heading: string, isStrength: boolean, items: unknown): HTMLDivElement => {
      const wrap = document.createElement('div');
      const h = document.createElement('span');
      h.className = isStrength ? 'lb endgame-list-heading-strength' : 'lb endgame-list-heading-improve';
      h.textContent = heading;
      wrap.appendChild(h);
      const ul = document.createElement('ul');
      ul.className = 'endgame-list-ul';
      const svgPath = isStrength ? 'M3 8.5l3.2 3.2L13 4.8' : 'M8 13V3.5M4 7.2l4-3.7 4 3.7';
      for (const item of Array.isArray(items) ? items : []) {
        const li = document.createElement('li');
        li.className = `endgame-li ${isStrength ? 'is-strength' : 'is-improve'}`;
        li.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${svgPath}"/></svg>`;
        const txt = document.createElement('span');
        txt.textContent = String(item);
        li.appendChild(txt);
        ul.appendChild(li);
      }
      wrap.appendChild(ul);
      return wrap;
    };
    this.endgameDebriefLists.append(
      buildCol(t('uiFront.endgame.strengths', undefined, 'STRENGTHS'), true, debrief.strengths),
      buildCol(t('uiFront.endgame.improvements', undefined, 'IMPROVEMENTS'), false, debrief.improvements)
    );
  }
  if (this.endgameDebriefSignoff) {
    this.endgameDebriefSignoff.textContent = String(debrief.commanderSignoff || '');
  }
  this.endgameDebrief.hidden = false;
}
