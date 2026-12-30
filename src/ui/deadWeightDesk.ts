import { warSurvey } from './warSurvey.js';
import { playWarFilm } from './deadWeightFilms.js';
import { createWarFilmAudio } from '../engine/campaign/warSound.js';
import { getLocalizedFactionShort } from '../i18n/catalogFormat.js';
import {
  deskOperation as operationFor,
  preparationFor as homeForChapter,
  warMode,
  warCommand,
} from '../i18n/deadWeight.js';
import { type WarOperation } from '../game/campaign/deadWeight/book.js';
import type { WarFilmRequest } from '../game/campaign/deadWeight/filmReels.js';
import { type WarVisit } from '../game/campaign/deadWeight/preparations.js';
import {
  chooseWarHome,
  clearTransientCampaign,
  hasWarAccess,
  mustPreserveCampaign,
  openWarStore,
  readTransientCampaign,
  warHistory,
  writeTransientCampaign,
} from '../game/campaign/deadWeight/records.js';
import {
  createFreshCampaignProfileStore,
  resetCommandProfile,
  setCommandDifficulty,
  type CampaignProfileStore,
} from '../game/campaign/profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_DIFFICULTY_ORDER,
  makeMissionId,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignMissionIndex,
} from '../game/campaign/types.js';
import { isSessionOnlyCampaignStorage, StorageManager } from '../game/storageManager.js';
import { campaignBackdrop } from './campaignGallery.js';
import { buildWarArchive, type WarArchiveTab } from './deadWeightDeskArchive.js';
import {
  allChaptersWon,
  commandOperations,
  continueAt,
  deskModel,
  districtRequest,
  launchLabel,
  missionRequest,
  preceding,
  recordLine,
} from './deadWeightDeskModel.js';
import { action, navigate, node, num, refit, tag } from './deadWeightDeskParts.js';
import { deskText as word } from './deadWeightDeskText.js';
import {
  buildCampaignSaveNotice,
  formatCampaignDifficultyLabel,
  mapGamepadStateToCampaignAction,
  type CampaignControllerAction,
  type CampaignLaunchRequest,
  type CampaignProfileStorageLike,
  type FrontCampaignCallbacks,
} from './frontCampaign.js';
import { FACTION_BRIEF_META } from './frontCommanders.js';
import { portraitUrl } from './holoPortrait.js';
import { prefersReducedMotion } from './introSettings.js';
import { disposeDom, listenerOptions } from './lifetime.js';
import { loadStoredSettings } from './settingsStore.js';

type DeskLayer = 'archive' | 'reset' | 'replace' | 'briefing';
type DeskOpen = { returnFocusTo?: HTMLElement | null; selectedCommandId?: CampaignCommandId };
const faction = (id: CampaignCommandId) => warCommand(id).name;
const isResume = (request: CampaignLaunchRequest) =>
  request.mode === 'resume_checkpoint' || request.mode === 'resume_interrupted';

/** The live front end. It reads authored operations directly. Historical checkpoints
 * and their older objectives are confined to the read-only record. */
export class DeadWeightDesk {
  readonly root = node('section', 'dwd');
  readonly commandRail = node('div', 'dwd-commands');
  readonly diffGroup = node('div', 'dwd-difficulties');
  readonly btnPrimary = action(
    this,
    '',
    () => this.deploy(),
    'dwd-action dwd-fill dwd-primary',
    'btn-campaign-primary'
  );
  readonly btnReplayToggle = action(
    this,
    word('openArchive'),
    () => this.toggleReplayDrawer(true),
    'dwd-action',
    'btn-campaign-archive'
  );
  readonly btnReset = action(
    this,
    word('reset'),
    () => this.requestResetConfirmation(),
    'dwd-action dwd-quiet',
    'btn-campaign-reset'
  );
  readonly btnBack = action(
    this,
    '←  ' + word('back'),
    () => this.handleBackAction(),
    'dwd-action dwd-quiet',
    'btn-campaign-back'
  );
  private readonly frame = node('div', 'dwd-frame');
  private readonly alert = node('div', 'dwd-alert');
  private readonly detail = node('div', 'dwd-detail');
  private readonly side = node('aside', 'dwd-intel');
  private readonly chapterRail = node('div', 'dwd-chapters');
  private readonly extra = node('div', 'dwd-extra');
  private readonly modal = node('div', 'dwd-modal');
  private readonly entries = new Map<CampaignCommandId, { button: HTMLButtonElement; count: HTMLElement }>();
  private readonly difficulties = new Map<CampaignDifficultyId, HTMLButtonElement>();
  private readonly host: HTMLElement;
  private readonly callbacks: FrontCampaignCallbacks;
  private storage: CampaignProfileStorageLike | null;
  private ownStorage: StorageManager | null = null;
  private layer: DeskLayer | null = null;
  private panelScope = {};
  private layerScope = {};
  private previousFocus: HTMLElement | null = null;
  private caller: HTMLElement | null = null;
  private stopFilm: (() => void) | null = null;
  private filmToken = 0;
  private busy = false;
  private opening: { command?: CampaignCommandId } | null = null;
  private transient = false;
  private memoryOnly = false;
  private persisted?: CampaignProfileStore;
  private failedWrite = false;
  private saving: Promise<void> | null = null;
  private disposed = false;
  private generation = 0;
  private padFrame: number | null = null;
  private selectedIndex: CampaignMissionIndex = 1;
  private fork = false;
  private command: CampaignCommandId = 'ironbloom';
  private rememberSelection = false;
  private data = openWarStore(createFreshCampaignProfileStore());
  get store() {
    return this.data;
  }
  get viewModel() {
    return deskModel(this.data, this.command);
  }
  get selectedCommandId() {
    return this.command;
  }
  get isOpen() {
    return !this.root.hidden;
  }
  get isReplayOpen() {
    return this.layer === 'archive';
  }
  get isResetConfirmOpen() {
    return this.layer === 'reset';
  }
  private get profile() {
    return this.data.commands[this.command];
  }
  private get op() {
    return operationFor(makeMissionId(this.command, this.selectedIndex))!;
  }
  private now() {
    return this.callbacks.nowIso?.() ?? new Date().toISOString();
  }

  constructor(host: HTMLElement, callbacks: FrontCampaignCallbacks = {}) {
    this.host = host;
    this.callbacks = callbacks;
    this.storage = callbacks.storage ?? null;
    this.root.id = 'front-campaign';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', word('desk'));
    this.alert.setAttribute('role', 'status');
    this.alert.hidden = this.modal.hidden = true;
    this.modal.setAttribute('role', 'dialog');
    this.modal.setAttribute('aria-modal', 'true');
    const header = node('header', 'dwd-top');
    const name = node('div', 'dwd-brand');
    name.append(node('strong', 'dwd-brand-name', word('title')), tag(word('desk')));
    header.append(this.btnBack, name, this.btnReplayToggle);
    const body = node('div', 'dwd-body');
    const left = node('nav', 'dwd-left');
    this.commandRail.id = 'campaign-command-rail';
    this.commandRail.setAttribute('role', 'group');
    this.commandRail.setAttribute('aria-label', word('forces'));
    for (const id of CAMPAIGN_COMMAND_ORDER) {
      const button = action(this, '', () => this.selectCommand(id), 'dwd-command');
      button.dataset.campaignCommand = id;
      button.style.setProperty('--dwd-unit', FACTION_BRIEF_META[id].color);
      const img = node('img', 'dwd-face');
      img.src = portraitUrl(id);
      img.alt = '';
      img.draggable = false;
      const copy = node('span', 'dwd-commander');
      const count = node('span', 'dwd-count');
      copy.append(
        node('strong', 'dwd-short', getLocalizedFactionShort(id)),
        node('span', 'dwd-role', warCommand(id).role)
      );
      button.append(img, copy, count);
      button.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            this.selectCommand(id);
            this.focusPrimaryControl();
          } else navigate(e, CAMPAIGN_COMMAND_ORDER, id, (next) => this.selectCommand(next, true));
        },
        listenerOptions(this)
      );
      this.entries.set(id, { button, count });
      this.commandRail.append(button);
    }
    left.append(this.commandRail, this.btnReset);
    const center = node('article', 'dwd-center');
    this.chapterRail.setAttribute('role', 'group');
    this.chapterRail.setAttribute('aria-label', word('chapters'));
    this.detail.setAttribute('aria-live', 'polite');
    center.append(this.detail, this.chapterRail);
    body.append(left, center, this.side);
    const footer = node('footer', 'dwd-footer');
    this.diffGroup.id = 'campaign-difficulty-group';
    this.diffGroup.setAttribute('role', 'radiogroup');
    this.diffGroup.setAttribute('aria-label', word('difficulty'));
    for (const diff of CAMPAIGN_DIFFICULTY_ORDER) {
      const button = action(
        this,
        formatCampaignDifficultyLabel(diff),
        () => void this.setDifficulty(diff),
        'dwd-level'
      );
      button.dataset.campaignDifficulty = diff;
      button.setAttribute('role', 'radio');
      button.addEventListener(
        'keydown',
        (e) =>
          navigate(e, CAMPAIGN_DIFFICULTY_ORDER, diff, (next) => {
            void this.setDifficulty(next);
            this.difficulties.get(next)?.focus();
          }),
        listenerOptions(this)
      );
      this.difficulties.set(diff, button);
      this.diffGroup.append(button);
    }
    footer.append(this.diffGroup, this.extra, this.btnPrimary);
    this.frame.append(header, this.alert, body, footer);
    this.root.append(this.frame, this.modal);
    host.appendChild(this.root);
    this.root.addEventListener('keydown', (e) => this.onKey(e), listenerOptions(this));
    this.modal.addEventListener(
      'click',
      (e) => {
        if (e.target === this.modal) this.dismissLayer();
      },
      listenerOptions(this)
    );
  }

  setStorage(storage: CampaignProfileStorageLike | null) {
    this.storage = storage;
  }
  private setLoading(loading: boolean) {
    this.root.setAttribute('aria-busy', String(loading));
    if (loading) {
      delete this.root.dataset.operation;
      delete this.root.dataset.command;
      delete this.btnPrimary.dataset.warDeploy;
    }
    // A prior visit may have left a different chapter and equipment
    // visible. Only Back and the faction choice are safe during a read.
    this.btnPrimary.disabled = this.btnReset.disabled = this.btnReplayToggle.disabled = loading;
    this.detail.inert = this.chapterRail.inert = this.side.inert = this.diffGroup.inert = this.extra.inert = loading;
  }

  async open(options: DeskOpen = {}) {
    if (this.disposed) return this.viewModel;
    const generation = ++this.generation;
    this.caller = options.returnFocusTo ?? (document.activeElement as HTMLElement | null);
    this.host.dataset.campaignOpen = 'true';
    this.root.hidden = false;
    this.busy = true;
    const request = { command: options.selectedCommandId };
    this.opening = request;
    this.setLoading(true);
    this.notice(word('loading'));
    // The opener disappears when the desk takes over. Keep Escape and the
    // command rail available even if the profile read has yet to settle.
    if (request.command) this.selectCommand(request.command, true);
    else this.btnBack.focus();
    if (this.saving) await this.saving;
    if (generation !== this.generation) return this.viewModel;
    const storage = this.storage ?? (this.ownStorage ??= new StorageManager());
    try {
      const loaded = await storage.loadCampaignProfiles({
        nowIso: this.now(),
        markInterruptedRuns: true,
        persistRecovery: false,
      });
      if (generation !== this.generation) return this.viewModel;
      this.transient = mustPreserveCampaign(loaded);
      this.memoryOnly = isSessionOnlyCampaignStorage(loaded.backend);
      const base = openWarStore(loaded.store);
      this.persisted = this.transient ? undefined : base;
      const recovered = readTransientCampaign(storage, this.persisted);
      const store = recovered ?? base;
      this.data = store;
      this.failedWrite = false;
      const warning = buildCampaignSaveNotice(loaded);
      if (this.transient) this.notice(word('preserved'));
      else if (this.memoryOnly) this.notice(word('noSave'));
      else this.notice(warning && warning.kind !== 'interrupted_run' ? warning.detail : '');
      if (!this.transient && (recovered || loaded.needsPersist || (store !== loaded.store && store.legacyCampaign)))
        await this.persist(store);
    } catch {
      this.transient = true;
      this.persisted = undefined;
      this.failedWrite = false;
      this.data = readTransientCampaign(storage) ?? this.data;
      this.notice(word('noSave'));
    }
    if (generation !== this.generation) return this.viewModel;
    this.opening = null;
    this.setLoading(false);
    this.busy = false;
    const command =
      request.command ?? (this.rememberSelection ? this.command : this.data.lastPlayedCommandId) ?? 'ironbloom';
    this.selectCommand(command, true);
    this.startGamepad();
    return this.viewModel;
  }

  close(options: { restoreFocus?: boolean } = {}) {
    ++this.generation;
    this.opening = null;
    ++this.filmToken;
    this.stopFilm?.();
    this.stopFilm = null;
    this.frame.inert = this.modal.inert = false;
    this.dismissLayer(false);
    this.cancelPad();
    this.root.hidden = true;
    delete this.host.dataset.campaignOpen;
    if (options.restoreFocus !== false) this.caller?.focus();
    this.callbacks.onBack?.();
  }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.isOpen) this.close({ restoreFocus: false });
    disposeDom(this.layerScope);
    disposeDom(this.panelScope);
    disposeDom(this);
    this.root.remove();
    const owned = this.ownStorage;
    if (owned) {
      if (this.saving) void this.saving.finally(() => owned.destroy());
      else owned.destroy();
    }
  }

  private notice(message: string) {
    this.alert.hidden = !message;
    this.alert.replaceChildren(node('span', 'dwd-copy', message));
    if (this.failedWrite)
      this.alert.append(
        action(this, word('retrySave'), () => {
          void this.open({ selectedCommandId: this.command, returnFocusTo: this.caller });
        })
      );
  }

  private persist(store: CampaignProfileStore): Promise<void> {
    this.data = store;
    this.callbacks.onStoreChange?.(store);
    const storage = this.storage ?? this.ownStorage;
    if (!storage) return Promise.resolve();
    if (this.transient) {
      writeTransientCampaign(storage, store);
      return Promise.resolve();
    }
    const save = async () => {
      let ok = false;
      try {
        ok = (await storage.saveCampaignProfiles(store, { nowIso: this.now() })).ok;
      } catch {
        /* a failed write keeps the previous committed snapshot */
      }
      if (ok) {
        this.persisted = store;
        clearTransientCampaign(storage, store);
      } else writeTransientCampaign(storage, store, this.persisted);
      if (this.data !== store || this.disposed) return;
      const retry = this.failedWrite;
      this.failedWrite = !ok;
      if (!ok) this.notice(word('noSave'));
      else if (retry) this.notice(this.memoryOnly ? word('noSave') : '');
    };
    const pending = (this.saving ?? Promise.resolve()).then(save).finally(() => {
      if (this.saving === pending) this.saving = null;
    });
    this.saving = pending;
    return pending;
  }

  setDifficulty(diff: CampaignDifficultyId): Promise<void> {
    if (this.busy || this.profile.difficulty === diff) return Promise.resolve();
    const pending = this.persist(setCommandDifficulty(this.data, this.command, diff, this.now()));
    this.syncDifficulty();
    return pending;
  }

  private syncDifficulty() {
    for (const [diff, button] of this.difficulties) {
      const active = this.profile.difficulty === diff;
      button.tabIndex = active ? 0 : -1;
      button.setAttribute('aria-checked', String(active));
    }
  }

  selectCommand(command: CampaignCommandId, focus = false) {
    if (this.opening) {
      this.opening.command = command;
      for (const [id, { button }] of this.entries) {
        button.setAttribute('aria-pressed', String(id === command));
        button.tabIndex = id === command ? 0 : -1;
      }
      if (focus) this.entries.get(command)?.button.focus();
      return;
    }
    if (this.busy) return;
    this.command = command;
    this.rememberSelection = true;
    this.selectChapter(continueAt(this.profile), this.profile.activeRun?.warFork === true);
    if (focus) this.entries.get(command)?.button.focus();
  }
  private selectChapter(index: CampaignMissionIndex, fork = false) {
    if (!this.profile.unlockedMissionIds.includes(makeMissionId(this.command, index))) return;
    this.selectedIndex = index;
    this.fork = fork && !!preceding(this.profile, index)?.replay;
    this.render();
  }

  focusPrimaryControl(): HTMLElement | null {
    if (!this.isOpen || this.busy) return null;
    this.btnPrimary.focus();
    return this.btnPrimary;
  }
  private render() {
    disposeDom(this.panelScope);
    this.panelScope = {};
    const scope = this.panelScope;
    const op = this.op;
    const profile = this.profile;
    const run = profile.activeRun;
    const route = warCommand(this.command);
    const accent = FACTION_BRIEF_META[this.command];
    this.root.style.setProperty('--dwd-color', accent.color);
    this.root.style.setProperty('--dwd-accent', accent.secondary);
    this.root.dataset.command = this.command;
    this.root.dataset.operation = op.id;
    for (const [id, { button, count }] of this.entries) {
      const selected = id === this.command;
      button.setAttribute('aria-pressed', String(selected));
      button.tabIndex = selected ? 0 : -1;
      const current = this.data.commands[id];
      count.textContent = allChaptersWon(current) ? '✓' : current.completedMissionIds.length + '/9';
      button.setAttribute('aria-label', faction(id) + ' · ' + current.completedMissionIds.length + ' / 9');
    }
    this.syncDifficulty();
    const commands = commandOperations(this.command);
    const chapters = commands.map((m) => {
      const unlocked = profile.unlockedMissionIds.includes(m.id);
      const completed = !!warHistory(profile, m.index);
      const b = action(
        scope,
        num(m.index),
        () => {
          this.selectChapter(m.index, run?.scenarioId === m.id && run.warFork);
          this.chapterRail.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
        },
        'dwd-chapter'
      );
      b.dataset.warMission = m.id;
      b.dataset.won = String(completed);
      b.disabled = !unlocked;
      b.title = unlocked ? m.title : word('locked');
      b.setAttribute('aria-label', [word('chapter'), m.index, b.title, completed ? word('completed') : ''].join(' '));
      b.setAttribute('aria-pressed', String(op.id === m.id));
      b.tabIndex = op.id === m.id ? 0 : -1;
      b.addEventListener(
        'keydown',
        (e) =>
          navigate(e, profile.unlockedMissionIds, m.id, (next) => {
            this.selectChapter(operationFor(next)!.index, run?.scenarioId === next && run.warFork);
            this.chapterRail.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
          }),
        listenerOptions(scope)
      );
      return b;
    });
    this.chapterRail.replaceChildren(...chapters);
    this.detail.style.setProperty('--dwd-art', campaignBackdrop(this.command));
    const top = node('div', 'dwd-headline');
    top.append(tag(faction(this.command)), node('h1', 'dwd-route', route.title));
    const lead = node('div', 'dwd-caption');
    const act = Math.floor((op.index - 1) / 3);
    const intro = node('div', 'dwd-synopsis');
    const previous = preceding(profile, op.index);
    const migrated = !!this.data.legacyCampaign && profile.unlockedMissionIds.length > 1;
    const gap = op.index > 1 && !previous;
    if (migrated && profile.completedMissionIds.length === 0 && op.index === 1) {
      const previousRun = this.data.legacyCampaign?.commands[this.command].activeRun;
      const last = previousRun?.chapterIndex ?? profile.unlockedMissionIds.length;
      const jump = action(scope, word('chapter') + ' ' + num(last) + ' →', () =>
        this.selectChapter(last as CampaignMissionIndex)
      );
      jump.dataset.warJump = String(last);
      intro.append(node('p', 'dwd-copy', previousRun ? word('oldSave') : word('oldStart')), jump);
    } else {
      const copy = op.index === 1 ? route.intro : op.situation;
      intro.append(node('p', 'dwd-copy', copy));
      if (gap) {
        const jump = action(scope, word('beginAgain'), () => this.selectChapter(1));
        intro.append(tag(word('noBonus')), jump);
      }
    }
    top.append(intro);
    const time = [word('day') + ' ' + num(op.day), op.location, op.battle];
    lead.append(tag(time.join('   /   ')), node('h2', 'dwd-op', op.title), node('p', 'dwd-objective', op.objective));
    this.detail.replaceChildren(top, lead);
    const branch = previous?.replay;
    const current = warHistory(profile, op.index);
    const request = missionRequest(profile, op, this.fork);
    this.btnPrimary.textContent = launchLabel(request) + '   ›';
    this.btnPrimary.disabled = false;
    this.btnPrimary.dataset.warDeploy = op.id;
    this.extra.replaceChildren();
    if (isResume(request)) {
      this.extra.append(action(scope, word('restart'), () => this.deploy(true), 'dwd-action', 'btn-campaign-restart'));
    } else if (current?.replay && op.index < 9) {
      this.extra.append(
        action(scope, word('fork') + ' · ' + num(op.index + 1), () =>
          this.selectChapter((op.index + 1) as CampaignMissionIndex, true)
        )
      );
    } else {
      const prologue = action(
        scope,
        '▶  ' + word('prologue'),
        () => void this.playFilm({ id: commands[0].id, phase: 'prologue' }, prologue),
        'dwd-action dwd-quiet',
        'btn-war-prologue'
      );
      this.extra.append(prologue);
    }
    if (hasWarAccess(this.data, this.command)) {
      const skirmish = action(scope, word('fifthClaim'), () => this.pentad(), 'dwd-action', 'btn-war-pentad');
      skirmish.title = word('skirmish') + ' · ' + word('noStory');
      this.extra.append(skirmish);
    }
    this.side.replaceChildren(tag(word('act') + ' ' + (act + 1) + '   /   ' + route.acts[act]));
    const visit = homeForChapter(this.command, op.index);
    const district = visit && profile.homeVisitStates[visit.id] !== 'locked' ? visit : undefined;
    if (branch) {
      const choice = node('div', 'dwd-forks');
      const set = (fork: boolean) => {
        const b = action(scope, fork ? word('branch') : word('primary'), () => this.selectChapter(op.index, fork));
        b.setAttribute('aria-pressed', String(this.fork === fork));
        b.dataset.warFork = String(fork);
        return b;
      };
      choice.append(set(false), set(true));
      const prior = commands[op.index - 2];
      this.side.append(choice, node('p', 'dwd-copy', recordLine(this.fork ? branch : previous.first, prior)));
    }
    if (district) this.renderDistrict(district);
    else if (!branch) this.side.append(this.survey(op));
    if (district || branch) {
      this.side.append(action(scope, word('intel'), () => this.showPlan(op), 'dwd-action', 'btn-war-plan'));
    } else this.side.append(this.plans(op));
    if (isResume(request)) {
      const durable = request.checkpoint && !this.memoryOnly && !this.transient && !this.failedWrite;
      const state = tag(
        (durable ? word('saved') : word('interrupted')) + ' · ' + formatCampaignDifficultyLabel(request.difficulty)
      );
      this.side.replaceChildren(state, ...this.side.children);
    }
    this.side.scrollTop = 0;
  }

  private survey(op: WarOperation) {
    const survey = node('div', 'dwd-survey');
    const grid = node('div', 'dwd-map');
    grid.setAttribute('aria-hidden', 'true');
    const sectors = node('div', 'dwd-sectors');
    for (const sector of warSurvey(op)) {
      const unit = node('span', 'dwd-point', sector.cell);
      unit.style.gridColumn = String(sector.cell.charCodeAt(0) - 64);
      unit.style.gridRow = sector.cell[1];
      grid.append(unit);
      const legend = node('div', 'dwd-cell');
      legend.append(node('b', '', sector.cell), node('span', '', sector.label));
      sectors.append(legend);
    }
    survey.append(grid, sectors);
    return survey;
  }

  private plans(op: WarOperation) {
    const body = node('div', 'dwd-plans');
    body.append(tag([warMode(op.mode), op.enemies.map(faction).join(' + ')].join('   /   ')));
    for (const key of ['A', 'B'] as const) {
      const plan = node('div', 'dwd-plan');
      plan.append(node('b', 'dwd-letter', key), node('p', 'dwd-copy', op.plans[key]));
      body.append(plan);
    }
    body.append(node('p', 'dwd-stakes', op.stakes));
    return body;
  }

  private renderDistrict(visit: WarVisit) {
    const scope = this.panelScope;
    const call = action(
      scope,
      word('visit') + '  ↗',
      () => this.launch(districtRequest(this.profile, visit.id)),
      'dwd-action',
      'btn-campaign-visit'
    );
    this.side.append(
      node('h3', 'dwd-district', visit.district),
      tag(visit.title),
      call,
      refit(scope, this.profile, visit, (choice) => {
        const store = chooseWarHome(this.data, visit.id, choice, this.now());
        void this.persist(store);
        this.render();
        this.btnPrimary.focus();
      })
    );
  }

  private showPlan(op: WarOperation) {
    const box = this.openLayer('briefing', op.title);
    box.append(this.survey(op), this.plans(op));
  }

  private pentad() {
    if (!hasWarAccess(this.data, this.command)) return;
    const op = operationFor(makeMissionId(this.command, 9))!;
    const box = this.openLayer('briefing', word('fifthClaim'));
    const request: CampaignLaunchRequest = {
      ...missionRequest(this.profile, op, false, true),
      mode: 'pentad_skirmish',
      isReplay: false,
      difficulty: this.profile.difficulty,
    };
    box.append(
      node('p', 'dwd-copy', word('skirmish') + ' · ' + word('noStory')),
      action(
        this.layerScope,
        word('play'),
        () => {
          this.dismissLayer(false);
          this.launch(request);
        },
        'dwd-action dwd-fill',
        'btn-war-pentad-start'
      )
    );
  }

  private deploy(clean = false) {
    if (this.busy || !this.isOpen) return;
    const op = this.op;
    const request = missionRequest(this.profile, op, this.fork, clean);
    const active = this.profile.activeRun;
    const replacing = active?.kind === 'mission' && !isResume(request);
    const district = homeForChapter(this.command, op.index);
    const skips = !!district && this.profile.homeVisitStates[district.id] === 'available' && !isResume(request);
    if (!replacing && !skips) {
      this.launch(request);
      return;
    }
    const box = this.openLayer('replace', replacing ? word('confirmRestart') : word('unaltered'));
    const row = node('div', 'dwd-flex');
    const cancel = action(this.layerScope, word('cancel'), () => this.dismissLayer());
    if (replacing) box.append(node('p', 'dwd-copy', word('loss')));
    if (skips) box.append(node('p', 'dwd-copy', district.district + ' · ' + word('pending')));
    row.append(
      cancel,
      action(
        this.layerScope,
        replacing ? word('confirmLaunch') : word('skip') + ' · ' + word('begin'),
        () => {
          this.dismissLayer(false);
          if (skips) {
            void this.persist(chooseWarHome(this.data, district.id, 'skip', this.now()));
            this.render();
          }
          this.launch(request);
        },
        'dwd-action dwd-fill',
        'btn-war-replace'
      )
    );
    box.append(row);
    cancel.focus();
  }

  private launch(request: CampaignLaunchRequest) {
    if (this.busy || !this.isOpen) return;
    const go = () => {
      if (!this.isOpen || this.disposed) return;
      this.dismissLayer(false);
      this.callbacks.onUiClick?.();
      try {
        const launched = this.callbacks.onLaunch?.(request);
        if (launched) {
          this.busy = true;
          this.btnPrimary.disabled = true;
          const generation = this.generation;
          void launched
            .catch(() => {
              if (this.generation === generation) this.notice(word('launchFailed'));
            })
            .finally(() => {
              if (this.generation !== generation) return;
              this.busy = false;
              this.btnPrimary.disabled = false;
            });
        }
      } catch {
        this.notice(word('launchFailed'));
      }
    };
    if (this.saving) {
      const generation = this.generation;
      this.busy = true;
      this.btnPrimary.disabled = true;
      void this.saving.then(() => {
        if (generation !== this.generation) return;
        this.busy = false;
        this.btnPrimary.disabled = false;
        go();
      });
    } else go();
  }

  private openLayer(layer: DeskLayer, title: string, restore?: HTMLElement) {
    if (!this.layer) this.previousFocus = restore ?? (document.activeElement as HTMLElement | null);
    disposeDom(this.layerScope);
    this.layerScope = {};
    this.layer = layer;
    this.frame.inert = true;
    this.modal.hidden = false;
    this.modal.dataset.warLayer = layer;
    this.modal.setAttribute('aria-label', title);
    const panel = node('section', 'dwd-dialog');
    const head = node('header', 'dwd-record-head');
    const close = action(
      this.layerScope,
      word('dismiss') + '  ×',
      () => this.dismissLayer(),
      'dwd-action',
      'btn-war-dismiss'
    );
    head.append(node('h2', 'dwd-pop-title', title), close);
    panel.append(head);
    this.modal.replaceChildren(panel);
    close.focus();
    return panel;
  }

  private dismissLayer(restore = true) {
    if (!this.layer) return;
    disposeDom(this.layerScope);
    this.layer = null;
    this.frame.inert = false;
    this.modal.hidden = true;
    this.modal.replaceChildren();
    if (restore) this.previousFocus?.focus();
    this.previousFocus = null;
  }

  toggleReplayDrawer(open = !this.isReplayOpen) {
    if (!open) {
      this.dismissLayer();
      return;
    }
    this.archive('chapters');
  }

  private archive(tab: WarArchiveTab) {
    const box = this.openLayer('archive', word('openArchive'), this.btnReplayToggle);
    const view = buildWarArchive({
      scope: this.layerScope,
      store: this.data,
      command: this.command,
      tab,
      onTab: (next) => this.archive(next),
      onFilm: (req, trigger) => void this.playFilm(req, trigger),
      onSelect: (op, fork) => {
        this.dismissLayer(false);
        this.command = op.commandId;
        this.selectChapter(op.index, fork);
        this.btnPrimary.focus();
      },
      onVisit: (visit) => this.launch(districtRequest(this.profile, visit.id)),
    });
    box.append(view);
    view.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }

  requestResetConfirmation() {
    const box = this.openLayer('reset', word('resetConfirm'), this.btnReset);
    const cancel = action(this.layerScope, word('cancel'), () => this.dismissLayer());
    const row = node('div', 'dwd-flex');
    row.append(
      cancel,
      action(
        this.layerScope,
        word('resetAction'),
        () => void this.confirmCommandReset(),
        'dwd-action dwd-danger',
        'btn-war-reset-confirm'
      )
    );
    box.append(tag(faction(this.command)), node('p', 'dwd-copy', word('resetWarning')), row);
    cancel.focus();
  }

  async confirmCommandReset() {
    if (!this.isResetConfirmOpen) return;
    this.dismissLayer(false);
    const next = resetCommandProfile(this.data, this.command, this.now());
    const pending = this.persist(next);
    this.selectChapter(1);
    this.btnPrimary.focus();
    await pending;
  }

  private playFilm(request: WarFilmRequest, trigger: HTMLButtonElement) {
    if (this.stopFilm) return;
    const token = ++this.filmToken;
    const finish = () => {
      if (token !== this.filmToken) return;
      this.stopFilm = null;
      this.frame.inert = !!this.layer;
      this.modal.inert = false;
      trigger.focus();
    };
    this.frame.inert = this.modal.inert = true;
    this.stopFilm = () => {};
    try {
      const settings = loadStoredSettings();
      const volume = () => (settings.sfxMuted ? 0 : settings.masterVol * settings.sfxVol);
      const voice = () => (settings.voicesDisabled ? 0 : volume());
      this.stopFilm = playWarFilm(this.root, {
        ...request,
        ...createWarFilmAudio(voice, volume),
        reducedMotion:
          settings.reducedMotionMode === 'auto' ? prefersReducedMotion() : settings.reducedMotionMode === 'on',
        onFinish: finish,
        onBack: finish,
      });
    } catch {
      if (token !== this.filmToken) return;
      finish();
      trigger.textContent = word('playError');
    }
  }

  private onKey(event: KeyboardEvent) {
    if (!this.isOpen || this.stopFilm) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.handleBackAction();
      return;
    }
    if (event.key === 'Tab' && this.layer) {
      const buttons = this.focusable();
      const first = buttons[0];
      const last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  handleBackAction() {
    if (this.stopFilm) {
      ++this.filmToken;
      this.stopFilm();
      this.stopFilm = null;
      this.frame.inert = !!this.layer;
      this.modal.inert = false;
      return;
    }
    if (this.layer) this.dismissLayer();
    else this.close({ restoreFocus: true });
  }
  private focusable() {
    const parent = this.layer ? this.modal : this.frame;
    return [...parent.querySelectorAll<HTMLButtonElement>('button')].filter(
      (b) => !b.disabled && !b.hidden && b.tabIndex >= 0 && !b.closest('[hidden]')
    );
  }
  handleControllerInput(input: CampaignControllerAction) {
    if (!this.isOpen) return;
    if (input === 'back') {
      this.handleBackAction();
      return;
    }
    if (this.busy || this.stopFilm) return;
    const active = document.activeElement as HTMLButtonElement | null;
    const onCommand = !!active?.dataset?.campaignCommand;
    if (
      !this.layer &&
      (input === 'prev_command' || input === 'next_command' || (onCommand && (input === 'up' || input === 'down')))
    ) {
      const n = CAMPAIGN_COMMAND_ORDER.indexOf(this.command) + (input === 'prev_command' || input === 'up' ? -1 : 1);
      this.selectCommand(CAMPAIGN_COMMAND_ORDER[(n + 5) % 5], true);
      return;
    }
    if (input === 'confirm') {
      if (!this.layer && (onCommand || !active || !active.closest('#front-campaign'))) this.focusPrimaryControl();
      else active?.click();
      return;
    }
    const targets = this.focusable();
    const direction = input === 'up' || input === 'left' ? -1 : 1;
    if (!targets.length) return;
    const i = active ? targets.indexOf(active) : -1;
    targets[(i + direction + targets.length) % targets.length].focus();
  }
  private cancelPad() {
    if (this.padFrame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.padFrame);
    this.padFrame = null;
  }
  private startGamepad() {
    this.cancelPad();
    if (typeof navigator === 'undefined' || !navigator.getGamepads || typeof requestAnimationFrame !== 'function')
      return;
    let held: CampaignControllerAction | null = null;
    const poll = () => {
      if (!this.isOpen) return;
      let input: CampaignControllerAction | null = null;
      try {
        for (const device of navigator.getGamepads()) {
          input = mapGamepadStateToCampaignAction(device);
          if (input) break;
        }
      } catch {
        return;
      }
      if (input && input !== held) this.handleControllerInput(input);
      held = input;
      if (this.isOpen) this.padFrame = requestAnimationFrame(poll);
    };
    this.padFrame = requestAnimationFrame(poll);
  }
}
