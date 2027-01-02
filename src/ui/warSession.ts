import { readFieldLog } from '../game/campaign/deadWeight/dispatchLog.js';
import type { Memento } from '../game/legendRoster.js';
import { reportText } from '../i18n/warReports.js';
import type { CampaignSessionController, CampaignSessionHost, CampaignLiveSimHandle } from './campaignSession.js';
import type { CampaignLaunchRequest } from './frontCampaign.js';
import type { CampaignHomeVisitId, SurveyGridCoord } from '../game/campaign/types.js';
import { warCommand, localOperation, localLine, preparationFor, warResult } from '../i18n/deadWeight.js';
import { deskText as word } from './deadWeightDeskText.js';
import { OPERATIONS, operationFor, type WarOperation, type Plan } from '../game/campaign/deadWeight/book.js';
import { warSeed, departure, warScenario, type WarFlags } from '../game/campaign/deadWeight/scenario.js';
import { warCarryover } from '../game/campaign/deadWeight/records.js';
import { buildWarHomeScenario } from '../game/campaign/deadWeight/home.js';
import { fieldReport } from '../game/campaign/deadWeight/fieldOrders.js';
import { deploymentCalls, fieldLine, LINES, type FieldLine } from '../game/campaign/deadWeight/lines.js';
import { mapCampaignDifficultyToAi } from '../game/campaign/finale/pentadSkirmish.js';
import { loadCampaignMap } from '../game/map/campaign/loader.js';
import { warHomeMapSpec, loadWarMap } from '../game/map/campaign/warMap.js';
import {
  createWarFieldAudio,
  createWarScore,
  type WarAudioOutput,
  type WarVoiceOutput,
} from '../engine/campaign/warSound.js';
import { MissionAftermath } from '../engine/render/missionAftermath.js';
import { battleMix } from '../engine/campaign/warMix.js';
import { CAMPAIGN_COMMANDS, type CampaignCommandId } from '../engine/campaign/audioTypes.js';
import { mountWarHome } from './deadWeightHome.js';
import { equipped } from './warLoadout.js';
import { WarProgress } from './warProgress.js';
import { WarField } from './warField.js';

interface WarHost extends CampaignSessionHost {
  onUiClick?(): void;
  issueFieldOrder(order: string): boolean;
  frameDeployment?(x: number, z: number, height: number): void;
  syncWorkshopSelection?(): void;
  voiceOutput?(faction: CampaignCommandId): WarVoiceOutput | undefined;
  setFieldVoiceActive?(active: boolean): void;
  musicOutput?(): WarAudioOutput | undefined;
  selectionHeat?(): number | null;
}
const caption: Record<string, string> = {
  load: 'Targeting lock',
  breach: 'Ground breaking',
  burrow: 'Burrow opening',
  hit: 'Heavy impact',
  volley: 'Salvo',
  rail: 'Rail gun',
  forge: 'Machine press',
  water: 'Water rising',
  static: 'Signal lost',
  tow: 'Cable engaged',
  burn: 'Fire',
  flight: 'Aircraft overhead',
};

export interface WarSession extends CampaignSessionController {
  readonly aftermath?: MissionAftermath;
}

export function createWarSession(host: WarHost): WarSession {
  const progress = new WarProgress(host.storageManager);
  let request: CampaignLaunchRequest | undefined, op: WarOperation | undefined;
  let field: WarField | undefined, home: ReturnType<typeof mountWarHome> | undefined;
  let sim: CampaignLiveSimHandle | null = null;
  let score: ReturnType<typeof createWarScore> | undefined;
  let song: CampaignCommandId | undefined;
  let paused = false,
    playing = false,
    generation = 0;
  let ending:
    | { playback: MissionAftermath; won: boolean; flags: WarFlags; plan: Plan; seconds: number; reward?: Memento }
    | undefined;
  let volumes = host.getAudioSettings?.() ?? {};
  let subtitles = host.isSoundCaptionsEnabled?.() ?? false;
  let fireView = '',
    landed = false;
  let lastReport = '',
    lastCue = '',
    subtitle = '',
    until = 0,
    wall = 0;
  let call = '',
    lastLog = '',
    heardThrough = -1,
    airEnd = 0;
  // Radio follows playback time. At high simulation speeds a new report
  // can arrive while a previous voice is still on the air.
  const pending: { line: FieldLine; cell?: SurveyGridCoord }[] = [];
  const output = () => (volumes.muted ? 0 : (volumes.master ?? 1));
  const audio = createWarFieldAudio(
    () => output() * (volumes.voice ?? 1),
    () => output() * (volumes.sfx ?? 1),
    host.voiceOutput,
    host.setFieldVoiceActive
  );
  function selectSong(id: CampaignCommandId) {
    score?.dispose();
    song = id;
    score = createWarScore(
      id,
      () => (volumes.musicMuted ? 0 : (volumes.master ?? 1) * (volumes.music ?? 1)),
      host.musicOutput?.()
    );
  }
  function resetDisplay() {
    fireView = '';
    lastReport = lastCue = subtitle = call = lastLog = '';
    heardThrough = -1;
    until = airEnd = 0;
    pending.length = 0;
  }
  function transmit(line: FieldLine, cell?: SurveyGridCoord) {
    if (call) {
      pending.push({ line, cell });
      return;
    }
    audio.onCue(line);
    const spoken = localLine(line);
    call = (cell ? cell + ' · ' : '') + spoken.speaker + ' · ' + spoken.text;
    // Both the speech and its caption follow elapsed playback time at any game speed.
    airEnd =
      wall + Math.max(2.5, (audio.durationMs(line.id) ?? 0) / 1000 + 0.3, Array.from(spoken.text).length * 0.046);
  }
  function playCue(cue: unknown) {
    if (typeof cue !== 'string' || cue === lastCue) return;
    lastCue = cue;
    const id = cue.split('|')[1];
    audio.effect(id === 'burrow' ? 'breach' : id);
    subtitle = subtitles || !output() || volumes.sfx === 0 ? reportText(caption[id] ?? '') : '';
    until = wall + 2.2;
  }
  function dispatches() {
    const engine = sim?.campaignRuntime;
    return !engine
      ? []
      : readFieldLog(engine)
          .filter((item) => !item.voice || fieldLine(item.voice))
          .map((item) => {
            const line = item.voice && fieldLine(item.voice);
            if (line) {
              const cue = localLine(line);
              return { ...item, message: cue.speaker + ' · ' + cue.text };
            }
            return { ...item, message: reportText(item.message) };
          });
  }
  function teardown() {
    ++generation;
    progress.close();
    audio.onStop();
    score?.dispose();
    score = undefined;
    song = undefined;
    field?.dispose();
    field = undefined;
    home?.dispose();
    home = undefined;
    sim = null;
    op = undefined;
    request = undefined;
    playing = paused = false;
    ending = undefined;
    resetDisplay();
    host.setSkirmishMusicSuppressed?.(false);
  }
  function desk() {
    const command = request?.commandId;
    host.setPaused(true);
    teardown();
    const token = generation;
    void progress.flush().then(() => {
      if (token === generation) return host.openCampaignDesk(command);
    });
  }
  function deploy(restored: boolean) {
    if (!sim?.campaignRuntime || !request || !field) return;
    audio.onStop();
    sim.campaignRuntime.setBriefingPaused(false);
    ending = undefined;
    playing = true;
    resetDisplay();
    if (restored) {
      // A spent cue is part of the field log, not a new event on resume.
      lastCue = String(sim.campaignRuntime.getFlag('dw:cue') ?? '');
      lastLog = String(sim.campaignRuntime.getFlag('dw:log') ?? '');
      heardThrough = readFieldLog(sim.campaignRuntime).at(-1)?.at ?? -1;
    }
    progress.watch(sim, request, restored, (id, durable) => {
      if (!playing || !field || !op || !sim?.campaignRuntime) return;
      const checkpoints = sim.campaignRuntime.definition.checkpoints;
      const checkpoint = checkpoints?.find((cp) => cp.id === id);
      if (!durable) field.message(word('noSave'), sim.time ?? 0);
      else if (checkpoint && checkpoint !== checkpoints?.[0])
        field.message(word('saved') + ' · ' + reportText(checkpoint.label ?? op.title), sim.time ?? 0);
    });
    field.live();
    host.setPaused(false);
    const order = !restored && op && deploymentCalls[op.code];
    if (order) transmit(order);
  }
  async function restartCurrentChapter() {
    if (!request) return;
    const fresh = { ...request, checkpoint: undefined, mode: 'clean_restart_chapter' as const };
    await launch(fresh, true);
  }
  function retry() {
    if (!op || !sim) return;
    if (progress.retry(sim, op)) deploy(true);
    else void restartCurrentChapter();
  }
  async function launch(req: CampaignLaunchRequest, quick = false) {
    teardown();
    const token = generation;
    if (req.mode === 'pentad_skirmish') {
      host.closeFrontMenu();
      host.startPentadSkirmish?.(req.commandId, req.difficulty);
      return;
    }
    const [store] = await Promise.all([progress.load(), host.loadCampaignModels?.()]);
    if (token !== generation) return;
    const parent = host.parentEl ?? document.body;
    const profile = store.commands[req.commandId];
    const visit = req.kind === 'home_visit' ? (req.scenarioId as CampaignHomeVisitId) : null;
    const operation = visit ? undefined : operationFor(req.scenarioId);
    if (
      !visit &&
      (!operation ||
        operation.commandId !== req.commandId ||
        operation.index !== req.chapterIndex ||
        !profile.unlockedMissionIds.includes(operation.id))
    )
      throw new Error('Operation unavailable.');
    const prep = operation && preparationFor(operation.commandId, operation.index);
    const load = equipped(profile, prep);
    if (req.warPrepared && load?.choice !== req.warPrepared) throw new Error('Loadout unavailable.');
    const seed = warSeed(req.scenarioId);
    const flags = warCarryover(profile, req.chapterIndex, req.warFork);
    const map = visit ? loadCampaignMap(warHomeMapSpec(visit), { seed }) : loadWarMap(operation!, seed);
    const scenarioDef = visit ? buildWarHomeScenario(visit) : warScenario(operation!, req.difficulty, flags);
    request = req;
    op = operation;
    host.closeFrontMenu();
    try {
      sim = host.startCampaignMatch({
        request: req,
        map,
        scenarioDef,
        aiFaction: operation?.enemies[0] ?? (req.commandId === 'ironbloom' ? 'aurelia' : 'ironbloom'),
        aiDifficulty: mapCampaignDifficultyToAi(req.difficulty),
        seed,
        startPaused: true,
        enableAI: false,
      });
      if (!sim?.campaignRuntime) throw new Error('No campaign field.');
      host.setSkirmishMusicSuppressed?.(true);
      host.setPaused(true);
      selectSong(req.commandId);
      if (visit) {
        home = mountWarHome(parent, {
          sim,
          map,
          profile,
          visitId: visit,
          focusLocation: host.focusLocation,
          onUiClick: host.onUiClick,
          isPaused: () => paused,
          onLeave(choice) {
            if (choice && !req.isReplay) progress.prepare(visit, choice);
            desk();
          },
        });
        playing = true;
        host.setPaused(false);
        return;
      }
      if (!operation) return;
      const start = map.campaign.cells[departure(operation)].worldCenter;
      if (operation.code === 'I1' && host.frameDeployment) {
        // Both ends of the demonstration shot and the player's tanks fit in
        // a single frame. The first order never competes with a scripted pan.
        const line = map.campaign.cells.E2.worldCenter;
        host.frameDeployment((start.x + line.x) / 2, (start.z + line.z) / 2, 102);
      } else if (operation.code === 'C9' && host.frameDeployment && req.mode !== 'resume_checkpoint') {
        // The Locust's last sweep catches four rival armies at the lip.
        // The Nexus pin returns to the colony. Never pan away during play.
        const lip = map.campaign.cells.C2.worldCenter;
        host.frameDeployment(lip.x, lip.z, 82);
      } else if (
        host.frameDeployment &&
        req.mode !== 'resume_checkpoint' &&
        operation.index > 2 &&
        (operation.mode === 'Build' || operation.mode === 'Mobile')
      ) {
        host.frameDeployment(start.x, start.z, 68);
      } else host.focusLocation?.(start.x, start.z);
      const prior = OPERATIONS.find((o) => o.commandId === operation.commandId && o.index === operation.index - 1);
      const lastPlan = prior && flags['dw:plan:' + prior.code];
      const previous = prior && (lastPlan === 'A' || lastPlan === 'B') ? warResult(prior, lastPlan, flags) : '';
      field = new WarField(parent, operation, map, {
        previous,
        equipped: load,
        onUiClick: host.onUiClick,
        dispatches,
        deploy: () => deploy(false),
        desk,
        retry,
        restart: () => void restartCurrentChapter(),
        pause: host.setPaused,
        isPaused: () => paused,
        issue: host.issueFieldOrder,
        focus: (x, z) => host.focusLocation?.(x, z),
      });
      if (progress.restore(sim, req)) {
        deploy(true);
        return;
      }
      if (quick || req.warPrepared) {
        deploy(false);
        return;
      }
      sim.campaignRuntime.setBriefingPaused(true);
      const notice =
        req.mode === 'resume_checkpoint'
          ? reportText('The earlier checkpoint wouldn’t load, so the mission restarted.')
          : progress.temporary
            ? word('noSave')
            : req.warFork
              ? word('forkDescription')
              : '';
      field.briefing('briefing', notice);
    } catch (error) {
      desk();
      throw error;
    }
  }
  function outcome(won: boolean, flags: WarFlags) {
    if (!op || !request || !sim || ending) return;
    playing = false;
    field?.settle();
    // The scenario has locked gameOver. Save the winning tick immediately
    // while the player can still see and hear the hit.
    const plan: Plan = flags['dw:plan:' + op.code] === 'B' ? 'B' : 'A';
    const seconds = sim.time ?? 0;
    ending = { playback: new MissionAftermath(sim, flags['dw:cue']), won, flags, plan, seconds };
    if (won) ending.reward = progress.victory(op, request, plan, flags, seconds);
  }
  function revealResult() {
    if (!ending || !op || !sim) return;
    host.setPaused(true);
    audio.onStop();
    const { won, flags, plan, seconds, reward } = ending;
    const token = generation;
    // The result includes the actual save status, even when the store fell back
    // to this session. A return to the desk invalidates the pending result.
    void progress.flush().then(() => {
      if (token !== generation || !op) return;
      field?.outcome(
        won,
        plan,
        String(flags['dw:reason'] ?? op.stakes),
        seconds,
        progress.canRetry,
        !progress.temporary,
        won ? warResult(op, plan, flags) : '',
        reward
      );
    });
  }
  function syncFrame(current: CampaignLiveSimHandle | null, dt: number) {
    if (!request || !sim || current !== sim || !sim.campaignRuntime) return;
    if (!paused) wall += Math.min(0.25, dt);
    const rt = sim.campaignRuntime;
    const live = playing && !paused;
    const playback = ending?.playback;
    const settling = !paused && playback?.active;
    const t = sim.time ?? 0;
    score?.update(
      wall,
      live ? battleMix(sim, op?.code ?? '') : { pressure: 0, interrupted: false },
      audio.speaking(),
      !live && !settling
    );
    if (settling && !document.hidden && !playback.panning) {
      // A scripted final strike belongs to the first frame at the impact.
      playCue(rt.getFlag('dw:cue'));
      playback.advance(dt);
      if (!playback.active) revealResult();
    }
    if (!live) return;
    if (home) {
      home.sync();
      return;
    }
    if (!field || !op) return;
    // Two brief camera cuts, never a continuous lock. The player can pan
    // immediately. Only explicit orders can supply these surveyed coordinates.
    const shot = rt.getFlag('dw:fireView');
    if (typeof shot === 'string' && shot && (shot !== fireView || !landed) && !sim.gameOver) {
      const { x, z, tx, tz, start, duration } = JSON.parse(shot);
      const elapsed = t - start;
      const first = shot !== fireView;
      fireView = shot;
      landed = elapsed >= duration * 0.54 || !!host.isReducedMotion?.();
      if (elapsed <= duration && [x, z, tx, tz].every(Number.isFinite)) {
        if (landed) host.frameDeployment?.(tx, tz, 56);
        else if (first) host.frameDeployment?.(x, z, 54);
      }
    }
    if (op.code === 'R4' || op.code === 'R5' || op.code === 'R8') host.syncWorkshopSelection?.();
    if (op.code === 'R5') field.inspect(host.selectionHeat?.() ?? null);
    // The log preserves simultaneous calls and bearings, independently of
    // which effect won the sound slot this tick. Parse it only on a change.
    const log = rt.getFlag('dw:log');
    if (typeof log === 'string' && log !== lastLog) {
      lastLog = log;
      const entries = readFieldLog(rt);
      for (const entry of entries) {
        if (entry.at <= heardThrough || !entry.voice) continue;
        const line = fieldLine(entry.voice);
        if (line) transmit(line, entry.cell);
      }
      heardThrough = entries.at(-1)?.at ?? heardThrough;
    }
    if (call && wall >= airEnd && !audio.speaking()) {
      call = '';
      audio.endTransmission();
      while (pending.length) {
        const next = pending.shift()!;
        // A fast attack can resolve these warnings during the opening call.
        if (next.line === LINES.I1Bunker && rt.getFlag('dw:retreat')) continue;
        if (next.line === LINES.I8West && rt.getFlag('dw:resolution')) continue;
        transmit(next.line, next.cell);
        break;
      }
    }
    if (!sim.gameOver) playCue(rt.getFlag('dw:cue'));
    const checkpoint = Number(rt.getFlag('dw:saved'));
    const source = String(rt.getFlag('dw:report') ?? '');
    const text = [call, wall < until ? subtitle : ''].filter(Boolean).join('\n');
    if ((source && lastReport !== source + text) || (checkpoint >= 0 && Math.floor(t) !== Math.floor(t - dt))) {
      lastReport = source + text;
      const current = fieldReport(rt);
      if (current) field.update(current, t, text);
    }
    if (rt.getFlag('dw:lost') || rt.getFlag('dw:win')) {
      const state = rt.getState();
      if (state.outcome !== 'running') outcome(state.outcome === 'victory', state.flags);
    }
  }
  return {
    launch,
    restartCurrentChapter,
    returnToCampaignDesk: desk,
    syncFrame,
    teardown,
    getMenuSubtitle: () => (op ? numChapter(op) : request ? word('visits') : null),
    isActive: () => !!request,
    get aftermath() {
      return ending?.playback;
    },
    isOverlayBlockingInput: () => !!field?.blocking || !!ending,
    getActiveTrackTitle: () => (song ? warCommand(song).title : null),
    changeTrack(direction) {
      if (!song || !request) return false;
      const len = CAMPAIGN_COMMANDS.length;
      selectSong(CAMPAIGN_COMMANDS[(CAMPAIGN_COMMANDS.indexOf(song) + len + direction) % len]);
      return true;
    },
    setPaused(value) {
      if (paused && !value) lastReport = '';
      paused = value;
      audio.onPause(value);
    },
    syncAudioSettings(settings) {
      volumes = settings;
      audio.sync();
    },
    syncAccessibilitySettings(settings) {
      subtitles = settings.soundCaptionsEnabled ?? subtitles;
    },
    // Orders go through the simulation's verified command path.
    observeCommand() {},
  };
}
function numChapter(op: WarOperation) {
  return word('chapter') + ' ' + op.index + ' · ' + localOperation(op).title + ' · ' + warCommand(op.commandId).name;
}
