/**
 * Deterministic 20 Hz Match Recorder, Gzipped `.malfreplay` Exporter/Importer,
 * and 1x / 2x / 4x PlaybackController for MALFUTURE.
 * Pure ES module with zero runtime npm dependencies.
 */

import { SIM_DT } from './config.js';
import { gzipString, gunzipToString, isGzipBytes } from './storageWorker.js';

export const REPLAY_FORMAT = 'malfreplay';
export const REPLAY_VERSION = 1;
export const REPLAY_TICK_RATE = 20;
export const REPLAY_SIM_DT = SIM_DT;
export const VALID_PLAYBACK_SPEEDS = Object.freeze([1, 2, 4]);

function cloneValue(value) {
  if (value == null || typeof value !== 'object') return value;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fall through to JSON clone
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeHeader(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    mapId: String(src.mapId || src.map || 'rustbasin'),
    seed: Number.isFinite(src.seed) ? src.seed >>> 0 : 1337,
    procedural: src.procedural ? cloneValue(src.procedural) : null,
    matchConfig: src.matchConfig ? cloneValue(src.matchConfig) : {},
    teams: Array.isArray(src.teams) ? cloneValue(src.teams) : [],
    localTeam: Number.isInteger(src.localTeam) ? src.localTeam : 0,
    mutators: src.mutators ? cloneValue(src.mutators) : null,
    startingCredits: Number.isFinite(src.startingCredits) ? src.startingCredits : undefined,
    version: String(src.version || '1.0.0'),
  };
}

function normalizeCommandEntry(tick, command, maybeCmd, maybePayload, seq) {
  let team = 0;
  let cmd = '';
  let payload = {};

  if (command && typeof command === 'object') {
    team = Number.isInteger(command.team) ? command.team : 0;
    cmd = String(command.cmd || '');
    payload = command.payload && typeof command.payload === 'object' ? cloneValue(command.payload) : {};
  } else {
    team = Number.isInteger(command) ? command : 0;
    cmd = String(maybeCmd || '');
    payload = maybePayload && typeof maybePayload === 'object' ? cloneValue(maybePayload) : {};
  }

  if (!cmd) {
    throw new Error('Replay command must specify a non-empty cmd name');
  }

  return {
    tick: Math.max(0, Math.floor(Number(tick) || 0)),
    seq,
    team,
    cmd,
    payload,
  };
}

export function validateAndNormalizeReplay(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid .malfreplay payload: expected object');
  }
  if (raw.format !== REPLAY_FORMAT) {
    throw new Error(`Unsupported replay format "${String(raw.format)}"`);
  }
  if (raw.v !== REPLAY_VERSION) {
    throw new Error(`Unsupported replay version "${String(raw.v)}"`);
  }
  if (!raw.header || typeof raw.header !== 'object') {
    throw new Error('Invalid .malfreplay payload: missing header');
  }
  if (!Array.isArray(raw.commands)) {
    throw new Error('Invalid .malfreplay payload: commands must be an array');
  }

  const commands = raw.commands
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        throw new Error(`Invalid replay command at index ${idx}`);
      }
      const seq = Number.isFinite(entry.seq) ? entry.seq : idx;
      return normalizeCommandEntry(entry.tick, entry, undefined, undefined, seq);
    })
    .sort((a, b) => a.tick - b.tick || a.seq - b.seq);

  const maxCmdTick = commands.length > 0 ? commands[commands.length - 1].tick + 1 : 0;
  const totalTicks = Math.max(maxCmdTick, Math.max(0, Math.floor(Number(raw.totalTicks) || 0)));

  return {
    format: REPLAY_FORMAT,
    v: REPLAY_VERSION,
    tickRate: Number.isFinite(raw.tickRate) && raw.tickRate > 0 ? raw.tickRate : REPLAY_TICK_RATE,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    header: normalizeHeader(raw.header),
    totalTicks,
    commands,
  };
}

export class PlaybackController {
  constructor(replayData, options = {}) {
    this.replay = validateAndNormalizeReplay(replayData);
    this.sim = options.sim || null;
    this.onTickCommands = typeof options.onTickCommands === 'function' ? options.onTickCommands : null;
    this.onEnded = typeof options.onEnded === 'function' ? options.onEnded : null;

    this.tickRate = this.replay.tickRate || REPLAY_TICK_RATE;
    this.stepDt = 1 / this.tickRate;
    this.totalTicks = this.replay.totalTicks;
    this.speed = 1;
    this.setSpeed(options.speed ?? 1);

    this._commandsByTick = new Map();
    for (let i = 0; i < this.replay.commands.length; i++) {
      const cmd = this.replay.commands[i];
      let bucket = this._commandsByTick.get(cmd.tick);
      if (!bucket) {
        bucket = [];
        this._commandsByTick.set(cmd.tick, bucket);
      }
      bucket.push(cmd);
    }

    this.currentTick = 0;
    this.accumulator = 0;
    this.playing = Boolean(options.autoPlay);
    this.paused = false;
    this.ended = false;
  }

  setSpeed(speed) {
    const num = Number(speed);
    this.speed = VALID_PLAYBACK_SPEEDS.includes(num) ? num : 1;
    return this.speed;
  }

  getSpeed() {
    return this.speed;
  }

  play() {
    if (this.ended) return false;
    this.playing = true;
    this.paused = false;
    return true;
  }

  pause() {
    this.paused = true;
    this.playing = false;
  }

  togglePause() {
    if (this.playing && !this.paused) {
      this.pause();
    } else {
      this.play();
    }
    return this.playing;
  }

  stop() {
    this.playing = false;
    this.paused = false;
    this.accumulator = 0;
  }

  reset(sim = this.sim) {
    this.currentTick = 0;
    this.accumulator = 0;
    this.ended = false;
    this.playing = false;
    this.paused = false;
    if (sim) this.sim = sim;
  }

  getCommandsForTick(tick) {
    const bucket = this._commandsByTick.get(Math.floor(tick));
    if (!bucket || bucket.length === 0) return [];
    return bucket.map((c) => ({
      tick: c.tick,
      seq: c.seq,
      team: c.team,
      cmd: c.cmd,
      payload: cloneValue(c.payload),
    }));
  }

  stepTick(sim = this.sim) {
    if (this.ended) {
      return { tick: this.currentTick, commands: [], ended: true };
    }
    const tick = this.currentTick;
    const cmds = this.getCommandsForTick(tick);

    if (sim && typeof sim.executeNetCommand === 'function') {
      for (let i = 0; i < cmds.length; i++) {
        const entry = cmds[i];
        sim.executeNetCommand(entry.team, entry.cmd, cloneValue(entry.payload));
      }
    }

    if (this.onTickCommands) {
      this.onTickCommands(tick, cmds);
    }

    if (sim && typeof sim.step === 'function') {
      sim.step(this.stepDt);
    }

    this.currentTick = tick + 1;
    if (this.totalTicks > 0 && this.currentTick >= this.totalTicks) {
      this.ended = true;
      this.playing = false;
      this.onEnded?.();
    }

    return {
      tick,
      commands: cmds,
      ended: this.ended,
    };
  }

  stepTicks(count, sim = this.sim) {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    const out = [];
    for (let i = 0; i < n && !this.ended; i++) {
      out.push(this.stepTick(sim));
    }
    return out;
  }

  update(frameDt, sim = this.sim) {
    if (!this.playing || this.paused || this.ended) return [];
    if (!Number.isFinite(frameDt) || frameDt <= 0) return [];

    this.accumulator += Math.min(frameDt, 0.25) * this.speed;
    const stepped = [];
    const maxTicksPerFrame = Math.max(32, Math.ceil((0.25 * this.speed) / this.stepDt) + 4);
    while (this.accumulator + 1e-9 >= this.stepDt && !this.ended && stepped.length < maxTicksPerFrame) {
      this.accumulator = Math.max(0, this.accumulator - this.stepDt);
      stepped.push(this.stepTick(sim));
    }
    return stepped;
  }

  getState() {
    const total = Math.max(0, this.totalTicks);
    const progress = total > 0 ? Math.min(1, this.currentTick / total) : 0;
    return {
      playing: this.playing,
      paused: this.paused,
      ended: this.ended,
      speed: this.speed,
      currentTick: this.currentTick,
      totalTicks: total,
      progress,
      elapsedSec: this.currentTick * this.stepDt,
      totalSec: total * this.stepDt,
      header: this.replay.header,
    };
  }
}

export class ReplayManager {
  constructor() {
    this._recording = false;
    this._header = normalizeHeader({});
    this._commands = [];
    this._cmdSeq = 0;
    this._createdAt = 0;
    this._totalTicks = 0;
    this.playback = null;
  }

  startRecording(header = {}) {
    this._recording = true;
    this._header = normalizeHeader(header);
    this._commands = [];
    this._cmdSeq = 0;
    this._createdAt = Date.now();
    this._totalTicks = 0;
  }

  isRecording() {
    return this._recording;
  }

  getCommandCount() {
    return this._commands.length;
  }

  advanceTick(tick) {
    if (!this._recording) return;
    const t = Math.max(0, Math.floor(Number(tick) || 0));
    if (t > this._totalTicks) this._totalTicks = t;
  }

  setTotalTicks(tick) {
    const t = Math.max(0, Math.floor(Number(tick) || 0));
    this._totalTicks = Math.max(this._totalTicks, t);
  }

  recordCommand(tick, command, maybeCmd = undefined, maybePayload = undefined) {
    if (!this._recording) return null;
    const entry = normalizeCommandEntry(tick, command, maybeCmd, maybePayload, this._cmdSeq++);
    this._commands.push(entry);
    if (entry.tick + 1 > this._totalTicks) {
      this._totalTicks = entry.tick + 1;
    }
    return entry;
  }

  stopRecording(finalTick = null) {
    if (finalTick !== null && finalTick !== undefined && Number.isFinite(Number(finalTick))) {
      this._totalTicks = Math.max(this._totalTicks, Math.max(0, Math.floor(Number(finalTick))));
    }
    this._recording = false;
    return this.getReplayData();
  }

  getReplayData() {
    const sortedCommands = this._commands.slice().sort((a, b) => a.tick - b.tick || a.seq - b.seq);
    const minTotal = sortedCommands.length > 0 ? sortedCommands[sortedCommands.length - 1].tick + 1 : 0;
    return {
      format: REPLAY_FORMAT,
      v: REPLAY_VERSION,
      tickRate: REPLAY_TICK_RATE,
      createdAt: this._createdAt || Date.now(),
      header: normalizeHeader(this._header),
      totalTicks: Math.max(this._totalTicks, minTotal),
      commands: sortedCommands.map((c) => ({
        tick: c.tick,
        seq: c.seq,
        team: c.team,
        cmd: c.cmd,
        payload: cloneValue(c.payload),
      })),
    };
  }

  async exportReplayBytes(replayData = this.getReplayData()) {
    const normalized = validateAndNormalizeReplay(replayData);
    const json = JSON.stringify(normalized);
    const { bytes } = await gzipString(json);
    return bytes;
  }

  async exportReplayBlob(replayData = this.getReplayData()) {
    const bytes = await this.exportReplayBytes(replayData);
    const mime = isGzipBytes(bytes) ? 'application/gzip' : 'application/json';
    return new Blob([bytes], { type: mime });
  }

  async importReplayData(input) {
    if (input == null) {
      throw new Error('Cannot import empty replay data');
    }

    let parsed = null;
    if (typeof input === 'string') {
      parsed = JSON.parse(input);
    } else if (input instanceof Uint8Array) {
      const json = await gunzipToString(input);
      parsed = JSON.parse(json);
    } else if (input instanceof ArrayBuffer) {
      const json = await gunzipToString(new Uint8Array(input));
      parsed = JSON.parse(json);
    } else if (typeof Blob !== 'undefined' && (input instanceof Blob || typeof input.arrayBuffer === 'function')) {
      const buf = await input.arrayBuffer();
      const json = await gunzipToString(new Uint8Array(buf));
      parsed = JSON.parse(json);
    } else if (typeof input === 'object') {
      parsed = input;
    } else {
      throw new Error('Unsupported replay import input type');
    }

    return validateAndNormalizeReplay(parsed);
  }

  createPlayback(replayData, options = {}) {
    return new PlaybackController(replayData, options);
  }

  loadReplay(replayData, options = {}) {
    this.playback = new PlaybackController(replayData, options);
    return this.playback;
  }

  setPlaybackSpeed(speed) {
    return this.playback ? this.playback.setSpeed(speed) : 1;
  }

  play() {
    return this.playback ? this.playback.play() : false;
  }

  pause() {
    this.playback?.pause();
  }

  stepPlaybackTick(sim = null) {
    return this.playback ? this.playback.stepTick(sim || this.playback.sim) : null;
  }

  updatePlayback(frameDt, sim = null) {
    return this.playback ? this.playback.update(frameDt, sim || this.playback.sim) : [];
  }

  getPlaybackState() {
    return this.playback ? this.playback.getState() : null;
  }

  stopPlayback() {
    this.playback?.stop();
    this.playback = null;
  }
}
