/**
 * Native <dialog> controller for Skirmish Setup, Field Manual, and Endgame Debrief.
 * Follows modern-web-guidance <dialog> accessibility & scroll containment practices.
 */

export class DialogsController {
  constructor({ onDeploy, onPauseChange, onReplay, onUiClick } = {}) {
    this.onDeploy = onDeploy || (() => {});
    this.onPauseChange = onPauseChange || (() => {});
    this.onReplay = onReplay || (() => {});
    this.onUiClick = onUiClick || (() => {});

    this.skirmishDialog = document.getElementById('skirmish-dialog');
    this.skirmishForm = document.getElementById('skirmish-form');
    this.btnResumeSkirmish = document.getElementById('btn-resume-skirmish');

    this.helpDialog = document.getElementById('help-dialog');

    this.endgameDialog = document.getElementById('endgame-dialog');
    this.endgameKicker = document.getElementById('endgame-kicker');
    this.endgameTitle = document.getElementById('endgame-title');
    this.endgameSubtitle = document.getElementById('endgame-subtitle');
    this.endgameStats = document.getElementById('endgame-stats');

    this.hasActiveMatch = false;
    this._wasPausedBeforeModal = false;

    this._bindEvents();
    this._installClosedByFallback();
  }

  _bindEvents() {
    if (this.skirmishDialog) {
      this.skirmishDialog.addEventListener('close', () => {
        const rv = this.skirmishDialog.returnValue;
        this.skirmishDialog.returnValue = '';
        if (rv === 'deploy') {
          this.hasActiveMatch = true;
          this.onUiClick();
          this.onDeploy(this.getSkirmishOptions());
        } else {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.helpDialog) {
      this.helpDialog.addEventListener('close', () => {
        const _rv = this.helpDialog.returnValue;
        this.helpDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.endgameDialog) {
      this.endgameDialog.addEventListener('close', () => {
        const rv = this.endgameDialog.returnValue;
        this.endgameDialog.returnValue = '';
        this.onUiClick();
        if (rv === 'replay') {
          this.onReplay(this.getSkirmishOptions());
        } else if (rv === 'setup') {
          this.openSkirmish({ isPauseMenu: false });
        }
      });
    }
  }

  _installClosedByFallback() {
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) {
          dialog.close('');
        }
      });
    }
  }

  isAnyModalOpen() {
    return Boolean(
      (this.skirmishDialog && this.skirmishDialog.open) ||
      (this.helpDialog && this.helpDialog.open) ||
      (this.endgameDialog && this.endgameDialog.open)
    );
  }

  getSkirmishOptions() {
    const form = this.skirmishForm;
    if (!form) {
      return { faction: 'ironbloom', map: 'rustbasin', difficulty: 'normal' };
    }
    const data = new FormData(form);
    return {
      faction: String(data.get('faction') || 'ironbloom'),
      map: String(data.get('map') || 'rustbasin'),
      difficulty: String(data.get('difficulty') || 'normal'),
    };
  }

  setSkirmishOptions({ faction, map, difficulty } = {}) {
    if (!this.skirmishForm) return;
    if (faction) {
      const el = this.skirmishForm.querySelector(`input[name="faction"][value="${faction}"]`);
      if (el) el.checked = true;
    }
    if (map) {
      const el = this.skirmishForm.querySelector(`input[name="map"][value="${map}"]`);
      if (el) el.checked = true;
    }
    if (difficulty) {
      const el = this.skirmishForm.querySelector(`input[name="difficulty"][value="${difficulty}"]`);
      if (el) el.checked = true;
    }
  }

  openSkirmish({ isPauseMenu = false, currentlyPaused = false } = {}) {
    if (!this.skirmishDialog || this.skirmishDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    if (this.btnResumeSkirmish) {
      this.btnResumeSkirmish.hidden = !(isPauseMenu && this.hasActiveMatch);
    }
    this.onPauseChange(true);
    this.skirmishDialog.showModal();
  }

  openHelp({ currentlyPaused = false } = {}) {
    if (!this.helpDialog || this.helpDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    this.onPauseChange(true);
    this.helpDialog.showModal();
  }

  openEndgame({ victory, reason, stats = {} }) {
    if (!this.endgameDialog || this.endgameDialog.open) return;
    this.onPauseChange(true);

    if (this.endgameKicker) {
      this.endgameKicker.textContent = victory ? 'SECTOR SECURED' : 'COMMAND LOST';
    }
    if (this.endgameTitle) {
      this.endgameTitle.textContent = victory ? 'VICTORY' : 'DEFEAT';
      this.endgameTitle.style.color = victory ? '#a8ff4a' : '#ff463d';
    }
    if (this.endgameSubtitle) {
      this.endgameSubtitle.textContent = reason || (
        victory
          ? 'HOSTILE FORCES & STRUCTURES NEUTRALIZED'
          : 'ALL FRIENDLY STRUCTURES DESTROYED'
      );
    }

    if (this.endgameStats) {
      this.endgameStats.replaceChildren();
      const entries = [
        ['DURATION', formatClock(stats.duration || 0)],
        ['CREDITS HARVESTED', `$${Math.round(stats.creditsHarvested || 0).toLocaleString()}`],
        ['UNITS TRAINED', String(stats.unitsTrained || 0)],
        ['ENEMIES DESTROYED', String(stats.enemiesDestroyed || 0)],
        ['STRUCTURES BUILT', String(stats.buildingsBuilt || 0)],
        ['LOSSES SUSTAINED', String(stats.unitsLost || 0)],
      ];
      for (const [label, value] of entries) {
        const tile = document.createElement('div');
        tile.className = 'stat-tile';
        const lEl = document.createElement('span');
        lEl.className = 'stat-label';
        lEl.textContent = label;
        const vEl = document.createElement('span');
        vEl.className = 'stat-value';
        vEl.textContent = value;
        tile.append(lEl, vEl);
        this.endgameStats.appendChild(tile);
      }
    }

    this.endgameDialog.showModal();
  }

  closeAll() {
    for (const d of [this.skirmishDialog, this.helpDialog, this.endgameDialog]) {
      if (d && d.open) d.close('');
    }
  }
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
