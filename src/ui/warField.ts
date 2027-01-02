import { BUILDINGS, UNITS, getDefName } from '../game/config.js';
import { t as translate } from '../i18n/format.js';
import { legendBadge } from './legendHud.js';
import type { Memento } from '../game/legendRoster.js';
import { reportText as say, localReport } from '../i18n/warReports.js';
import type { FieldEntry } from '../game/campaign/deadWeight/dispatchLog.js';
import { warCommand, warLegendAwaken, localOperation, warOutcome } from '../i18n/deadWeight.js';
import { warTable } from './warTable.js';
import type { Loadout } from './warLoadout.js';
import { refitCrest } from './warRefitArt.js';
import { activateWarButton, fieldControls } from './warControls.js';
import { deskText as word } from './deadWeightDeskText.js';
import { type Plan, type WarOperation } from '../game/campaign/deadWeight/book.js';
import type { FieldReport } from '../game/campaign/deadWeight/fieldOrders.js';
import type { CampaignGameMap } from '../game/map/campaign/types.js';
import { action, node, num } from './deadWeightDeskParts.js';
import { disposeDom, listenerOptions } from './lifetime.js';

interface FieldEvents {
  readonly equipped?: Loadout;
  readonly onUiClick?: () => void;
  readonly previous?: string;
  readonly dispatches: () => readonly FieldEntry[];
  readonly deploy: () => void;
  readonly desk: () => void;
  readonly retry: () => void;
  readonly restart: () => void;
  readonly pause: (paused: boolean) => void;
  readonly isPaused?: () => boolean;
  readonly issue: (order: string) => boolean;
  readonly focus: (x: number, z: number) => void;
}
const accents = {
  ironbloom: '#ff9167',
  glassbone: '#72dbff',
  chitin: '#b3ec76',
  aurelia: '#f8ce74',
  rustborn: '#ffa64e',
};
const small = (text: string) => node('span', 'dwf-label', text);
function clock(t: number) {
  return num(Math.floor(t / 60)) + ':' + num(Math.floor(t % 60));
}
function button(owner: object, label: string, handler: () => void, primary = false) {
  return action(owner, label, handler, 'dwf-btn' + (primary ? ' dwf-deploy' : ''));
}

export class WarField {
  private readonly root = node('div', 'dwf');
  private readonly rail = node('aside', 'dwf-rail');
  private readonly open: HTMLButtonElement;
  private returnFocus = false;
  private readonly task = node('strong', 'dwf-task');
  private readonly metric = node('div', 'dwf-metric');
  private readonly threat = node('div', 'dwf-threat');
  private readonly opportunity = node('div', 'dwf-option');
  private readonly actions = node('div', 'dwf-actions');
  private readonly pins = node('div', 'dwf-pins');
  private readonly signal = node('div', 'dwf-signal');
  private readonly heat = node('div', 'dwf-heat');
  private readonly audioCaption = node('div', 'dwf-caption');
  private readonly overlay = node('div', 'dwf-overlay');
  private readonly modal = node('section', 'dwf-card');
  private readonly op: WarOperation;
  private readonly events: FieldEvents;
  private readonly map: CampaignGameMap;
  private signalEnd = 0;
  private currentTime = 0;
  private lastActions = '';
  private keepPaused = false;
  private lastPins = '';
  private current?: FieldReport;
  private choiceScope = {};
  private pinScope = {};
  private pageScope = {};
  private page: 'orders' | 'briefing' | 'result' | null = null;
  constructor(parent: HTMLElement, op: WarOperation, map: CampaignGameMap, events: FieldEvents) {
    op = localOperation(op);
    this.op = op;
    this.map = map;
    this.events = events;
    this.root.id = 'campaign-hud-root';
    this.root.style.setProperty('--command', accents[op.commandId]);
    this.rail.setAttribute('aria-label', say('Field orders'));
    const top = node('div', 'dwf-top');
    this.open = button(this, word('orders'), () => {
      this.returnFocus = document.activeElement === this.open;
      this.keepPaused = events.isPaused?.() ?? false;
      events.pause(true);
      this.briefing('orders');
    });
    const fold = button(this, '−', () => {
      const folded = this.rail.classList.toggle('is-folded');
      fold.textContent = folded ? '+' : '−';
      fold.setAttribute('aria-expanded', String(!folded));
    });
    fold.setAttribute('aria-label', say('Toggle field report'));
    fold.setAttribute('aria-expanded', 'true');
    top.append(small(num(op.index) + ' / ' + op.title), this.open, fold);
    this.rail.append(
      top,
      this.task,
      this.metric,
      this.threat,
      this.opportunity,
      this.heat,
      this.actions,
      this.pins,
      this.signal
    );
    this.rail.hidden = true;
    this.overlay.hidden = true;
    this.audioCaption.hidden = true;
    this.modal.setAttribute('role', 'dialog');
    this.modal.setAttribute('aria-modal', 'true');
    this.signal.setAttribute('role', 'status');
    this.overlay.append(this.modal);
    this.root.append(this.rail, this.overlay, this.audioCaption);
    parent.append(this.root);
    // A pointer click on a pin must leave Space available for tactical pause.
    // Keyboard activation has zero click detail and keeps the tab stop.
    this.root.addEventListener(
      'click',
      (e) => {
        if ((e.target as Element).closest('button:enabled')) this.events.onUiClick?.();
        if (!e.detail || this.page) return;
        this.returnFocus = false;
        (e.target as Element).closest('button')?.blur();
      },
      listenerOptions(this, true)
    );
    this.root.addEventListener(
      'keydown',
      (e) => {
        if (!this.page) {
          if (e.target !== document.activeElement || document.activeElement?.tagName !== 'BUTTON') return;
          if (e.altKey || e.metaKey || e.ctrlKey) return;
          // Let the browser activate focused orders and pins before the
          // window's chat, pause and fullscreen Tab shortcuts see the key.
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab') {
            e.stopPropagation();
            if (e.repeat && e.key !== 'Tab') e.preventDefault();
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) this.back();
          return;
        }
        activateWarButton(e);
        if (e.key === ' ' || e.key === 'Enter') {
          e.stopPropagation();
          if (e.repeat) e.preventDefault();
          return;
        }
        if (e.key !== 'Tab') return;
        const buttons = this.modal.querySelectorAll<HTMLElement>('button:enabled, [tabindex="0"]');
        if (!buttons.length) return;
        const idx = Array.from(buttons).indexOf(document.activeElement as HTMLElement);
        const next = (idx + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        e.preventDefault();
        e.stopPropagation();
        buttons[next].focus();
      },
      listenerOptions(this)
    );
  }
  get blocking() {
    return this.page !== null;
  }
  settle() {
    this.rail.hidden = true;
    this.root.classList.add('is-settling');
  }
  private clear() {
    disposeDom(this.pageScope);
    this.pageScope = {};
    this.modal.replaceChildren();
    this.modal.classList.remove('is-result');
    delete this.modal.dataset.warResult;
    delete this.overlay.dataset.warView;
  }
  private back() {
    if (this.page === 'orders') this.resume();
    else if (this.page) this.events.desk();
  }
  private resume() {
    this.page = null;
    this.overlay.hidden = true;
    this.rail.hidden = false;
    this.clear();
    if (this.returnFocus) this.open.focus();
    this.returnFocus = false;
    if (!this.keepPaused) this.events.pause(false);
    this.keepPaused = false;
  }
  briefing(kind: 'briefing' | 'orders' = 'briefing', extra = '') {
    this.clear();
    this.page = kind;
    this.overlay.hidden = false;
    this.rail.hidden = true;
    const { op, map } = this;
    this.overlay.dataset.warView = kind;
    const table = warTable(op, map.campaign.spec, {
      kind,
      equipped: this.events.equipped,
      previous: this.events.previous,
      extra,
    });
    this.modal.setAttribute('aria-labelledby', 'dwf-title');
    if (kind === 'orders') this.appendLog(table.info);
    const footer = node('div', 'dwf-footer');
    const go = button(
      this.pageScope,
      kind === 'orders' ? (this.keepPaused ? word('dismiss') : word('resume')) : say('Deploy'),
      () => {
        if (this.page !== kind) return;
        if (kind === 'orders') {
          this.resume();
          return;
        }
        this.page = null;
        this.overlay.hidden = true;
        this.rail.hidden = false;
        this.clear();
        this.events.deploy();
      },
      true
    );
    go.classList.add('chud-btn-deploy');
    footer.append(button(this.pageScope, word('desk'), this.events.desk), go);
    this.modal.append(table.head, table.layout, footer);
    fieldControls(this.pageScope, this.modal, () => this.back());
    go.focus({ preventScroll: true });
    this.modal.scrollTop = 0;
  }
  private appendLog(container: HTMLElement) {
    const entries = this.events.dispatches();
    if (!entries.length) return;
    const feed = node('section', 'dwf-log');
    feed.append(small(say('Field log')));
    const list = node('ol', 'dwf-log-items');
    list.tabIndex = 0;
    list.setAttribute('aria-label', say('Field log'));
    for (const item of [...entries].reverse()) {
      const row = node('li', '');
      row.append(
        node('time', '', clock(item.at) + (item.cell ? '  ' + item.cell : '')),
        node('span', '', item.message)
      );
      if (item.voice) row.classList.add('dwf-transmission');
      list.append(row);
    }
    feed.append(list);
    container.append(feed);
  }
  inspect(heat: number | null) {
    this.heat.hidden = heat == null;
    if (heat == null) return;
    this.heat.textContent =
      say('Heat signature') + '  ' + ('▰'.repeat(heat) + '▱'.repeat(3 - heat)) + '  ' + heat + '/3';
  }
  outcome(
    won: boolean,
    plan: Plan,
    reason: string,
    elapsed: number,
    canRetry: boolean,
    saved: boolean,
    report: string,
    reward?: Memento
  ) {
    this.clear();
    this.page = 'result';
    this.root.classList.remove('is-settling');
    this.rail.hidden = this.audioCaption.hidden = true;
    this.overlay.hidden = false;
    this.modal.classList.add('is-result');
    this.overlay.dataset.warView = 'result';
    this.modal.dataset.warResult = won ? 'victory' : 'defeat';
    const op = this.op;
    const banner = node('header', 'dw-result-banner');
    const service = node('div', 'dw-result-header');
    const title = node('h1', 'dwf-title', won ? say('Victory') : say('Defeat'));
    title.id = 'dwf-title';
    this.modal.setAttribute('aria-labelledby', title.id);
    service.append(
      node('span', 'dw-label', warCommand(op.commandId).name + '  /  ' + word('operation') + ' ' + num(op.index)),
      title
    );
    banner.append(refitCrest(op.commandId), service);
    const record = node('section', 'dw-result-record');
    record.tabIndex = 0;
    const heading = won && op.index === 9 ? word('fracture') : word('fieldReport');
    record.setAttribute('aria-label', heading);
    const stats = node('div', 'dw-result-stats');
    stats.append(node('span', '', op.location), node('b', '', clock(elapsed)));
    record.append(
      node('h2', 'dw-result-mission', op.title),
      stats,
      node('span', 'dw-label', heading + (won ? '  /  ' + word('intel') + ' ' + plan : '')),
      node('p', 'dwf-objective', won ? report || op.objective : say(reason))
    );
    if (won) record.append(node('p', 'dwf-account', warOutcome(op, plan)));
    if (won && saved && reward) {
      legendBadge(record, op.commandId, { [op.commandId]: reward }, true);
      record.append(node('p', 'dwf-awaken', warLegendAwaken(op.commandId)));
    }
    if (!won && this.current) record.append(node('p', 'dwf-cost', this.current.metric));
    if (!saved) record.append(node('p', 'dwf-cost', word('noSave')));
    if (!won) this.appendLog(record);
    const footer = node('div', 'dwf-footer');
    const desk = button(this.pageScope, word('desk'), this.events.desk, won);
    const restart = button(this.pageScope, word('retry'), this.events.restart, !canRetry && !won);
    const retry = button(this.pageScope, say('Retry checkpoint'), this.events.retry, true);
    if (won) footer.append(restart, desk);
    else {
      footer.append(desk, restart);
      if (canRetry) footer.append(retry);
    }
    this.modal.append(banner, record, footer);
    fieldControls(this.pageScope, this.modal, () => this.back());
    (won ? desk : canRetry ? retry : restart).focus({ preventScroll: true });
    this.modal.scrollTop = 0;
  }
  live() {
    this.root.classList.remove('is-settling');
    this.page = null;
    this.clear();
    this.overlay.hidden = true;
    this.rail.hidden = false;
    this.lastActions = this.lastPins = '';
    this.signal.textContent = '';
    this.signalEnd = 0;
  }
  message(text: string, time: number) {
    this.signal.textContent = text;
    this.signalEnd = time + 5;
  }
  update(report: FieldReport, time: number, caption: string) {
    report = localReport(report);
    const goal = report.goal;
    if (goal) {
      const task =
        'building' in goal
          ? translate('dw.setup.build', { name: getDefName(BUILDINGS[goal.building], goal.faction) })
          : translate('dw.setup.train', {
              name: getDefName(UNITS[goal.unit], goal.faction),
              count: goal.trained,
              total: goal.total,
            });
      report = { ...report, task };
    }
    this.current = report;
    this.currentTime = time;
    const replace = (el: HTMLElement, text: string) => {
      if (el.textContent !== text) el.textContent = text;
      el.hidden = !text;
    };
    replace(this.task, report.task);
    replace(this.metric, report.metric);
    replace(this.threat, report.threat);
    replace(this.opportunity, report.opportunity);
    replace(this.audioCaption, caption);
    if (this.signalEnd && time > this.signalEnd) {
      this.signal.textContent = '';
      this.signalEnd = 0;
    }
    const actions = JSON.stringify(report.actions);
    if (this.lastActions !== actions) {
      const focus = (document.activeElement as HTMLElement | null)?.dataset?.warOrder;
      let next = this.open;
      disposeDom(this.choiceScope);
      this.choiceScope = {};
      this.actions.replaceChildren();
      this.lastActions = actions;
      const firing = report.actions.some((a) => a.available && a.target);
      this.actions.classList.toggle('has-shot', firing);
      for (const a of report.actions) {
        const origin = a.target && a.target !== a.cell ? [a.cell, a.target].filter(Boolean).join(' → ') : a.cell;
        const btn = button(this.choiceScope, (origin ? origin + '  ' : '') + a.label, () => {
          if (!this.events.issue(a.id)) {
            this.message(say('Order unavailable'), this.currentTime);
          } else if (this.events.isPaused?.()) {
            // The simulation already holds this one order for its next step.
            // Keep the map and unit commands available during tactical pause.
            for (const order of this.actions.querySelectorAll('button')) order.disabled = true;
            btn.append(node('small', '', say('Queued for resume')));
            this.lastActions = '';
          }
        });
        btn.dataset.warOrder = a.id;
        if (a.target) btn.classList.add('is-shot');
        btn.disabled = !a.available;
        if (a.reason) {
          btn.title = a.reason;
          btn.append(node('small', '', a.reason));
        }
        this.actions.append(btn);
        if (focus === a.id && a.available) next = btn;
      }
      if (focus) next.focus();
    }
    const pins = report.pins.map((p) => p.cell + '|' + p.label + '|' + p.urgent).join(';');
    if (this.lastPins !== pins) {
      const focus = (document.activeElement as HTMLElement | null)?.dataset?.warPin;
      let next = this.open;
      disposeDom(this.pinScope);
      this.pinScope = {};
      this.lastPins = pins;
      this.pins.replaceChildren();
      report.pins.forEach((p, i) => {
        const jump = button(this.pinScope, p.cell + '  ' + p.label, () => {
          const pin = this.current?.pins[i];
          if (!pin) return;
          const center = this.map.campaign.cells[pin.cell].worldCenter;
          this.events.focus(pin.x ?? center.x, pin.z ?? center.z);
        });
        jump.classList.toggle('urgent', !!p.urgent);
        jump.dataset.warPin = p.cell;
        this.pins.append(jump);
        if (focus === p.cell && next === this.open) next = jump;
      });
      if (focus) next.focus();
    }
  }
  dispose() {
    for (const scope of [this, this.choiceScope, this.pinScope, this.pageScope]) disposeDom(scope);
    this.root.remove();
  }
}
