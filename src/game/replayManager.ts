/**
 * Deterministic 20 Hz Match Recorder, Gzipped `.malfreplay` Exporter/Importer,
 * and 1x / 2x / 4x PlaybackController for MALFUTURE.
 * Pure ES module with zero runtime npm dependencies.
 */

import { SIM_DT } from './config.js';
import { gzipString, gunzipToString, isGzipBytes } from './storageWorker.js';
import { MAPGEN_VERSION, type SimulationLike } from './types.js';

export const REPLAY_FORMAT = 'malfreplay';
export const REPLAY_VERSION = 1;
export const REPLAY_TICK_RATE = 20;
export const REPLAY_SIM_DT = SIM_DT;
export const VALID_PLAYBACK_SPEEDS = Object.freeze([1, 2, 4] as const);

export interface ReplayHeader {
  mapId: string;
  seed: number;
  mapgenVersion: number;
  procedural: Record<string, unknown> | null;
  matchConfig: Record<string, unknown>;
  teams: Array<Record<string, unknown>>;
  localTeam: number;
  mutators: Record<string, unknown> | null;
  startingCredits: number | undefined;
  version: string;
  [key: string]: unknown;
}

export interface ReplayHeaderInput {
  mapId?: string;
  map?: string;
  seed?: number;
  mapgenVersion?: number;
  procedural?: Record<string, unknown> | null;
  matchConfig?: Record<string, unknown>;
  teams?: Array<Record<string, unknown>>;
  localTeam?: number;
  mutators?: Record<string, unknown> | null;
  startingCredits?: number;
  version?: string;
  [key: string]: unknown;
}

export interface ReplayCommandEntry {
  tick: number;
  seq: number;
  team: number;
  cmd: string;
  payload: Record<string, unknown>;
}

export interface ReplayCommandInput {
  tick?: number;
  seq?: number;
  team?: number;
  cmd?: string;
  payload?: Record<string, unknown>;
}

export interface ReplayData {
  format: string;
  v: number;
  mapgenVersion: number;
  tickRate: number;
  createdAt: number;
  header: ReplayHeader;
  totalTicks: number;
  commands: ReplayCommandEntry[];
}

export interface ReplaySimLike extends SimulationLike {
  step?: (dt: number) => void;
}

export interface PlaybackOptions {
  sim?: ReplaySimLike | null;
  onTickCommands?: (tick: number, commands: ReplayCommandEntry[]) => void;
  onEnded?: () => void;
  speed?: number;
  autoPlay?: boolean;
}

export interface PlaybackStepResult {
  tick: number;
  commands: ReplayCommandEntry[];
  ended: boolean;
}

export interface PlaybackState {
  playing: boolean;
  paused: boolean;
  ended: boolean;
  speed: number;
  currentTick: number;
  totalTicks: number;
  progress: number;
  elapsedSec: number;
  totalSec: number;
  header: ReplayHeader;
}

function cloneValue<T>(value: T): T {
  if (value == null || typeof value !== 'object') return value;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fall through to JSON clone
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeHeader(raw: ReplayHeaderInput = {}): ReplayHeader {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    mapId: String(src.mapId || src.map || 'rustbasin'),
    seed: typeof src.seed === 'number' && Number.isFinite(src.seed) ? src.seed >>> 0 : 1337,
    mapgenVersion:
      typeof src.mapgenVersion === 'number' && Number.isFinite(src.mapgenVersion) ? src.mapgenVersion : MAPGEN_VERSION,
    procedural: src.procedural ? cloneValue(src.procedural) : null,
    matchConfig: src.matchConfig ? cloneValue(src.matchConfig) : {},
    teams: Array.isArray(src.teams) ? cloneValue(src.teams) : [],
    localTeam: Number.isInteger(src.localTeam) ? (src.localTeam as number) : 0,
    mutators: src.mutators ? cloneValue(src.mutators) : null,
    startingCredits:
      typeof src.startingCredits === 'number' && Number.isFinite(src.startingCredits) ? src.startingCredits : undefined,
    version: String(src.version || '1.0.0'),
  };
}

function normalizeCommandEntry(
  tick: number,
  command: ReplayCommandInput | number,
  maybeCmd: string | undefined,
  maybePayload: Record<string, unknown> | undefined,
  seq: number
): ReplayCommandEntry {
  let team = 0;
  let cmd = '';
  let payload: Record<string, unknown> = {};

  if (command && typeof command === 'object') {
    team = Number.isInteger(command.team) ? (command.team as number) : 0;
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

export function validateAndNormalizeReplay(raw: unknown): ReplayData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid .malfreplay payload: expected object');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== REPLAY_FORMAT) {
    throw new Error(`Unsupported replay format "${String(obj.format)}"`);
  }
  if (obj.v !== REPLAY_VERSION) {
    throw new Error(`Unsupported replay version "${String(obj.v)}"`);
  }
  if (!obj.header || typeof obj.header !== 'object') {
    throw new Error('Invalid .malfreplay payload: missing header');
  }
  const rawMapgenVersion =
    obj.mapgenVersion !== undefined ? obj.mapgenVersion : (obj.header as Record<string, unknown>).mapgenVersion;
  if (rawMapgenVersion !== MAPGEN_VERSION) {
    const gotLabel = rawMapgenVersion === undefined ? 'unversioned' : String(rawMapgenVersion);
    throw new Error(`Incompatible replay map generator version (${gotLabel}, expected ${MAPGEN_VERSION}).`);
  }
  if (!Array.isArray(obj.commands)) {
    throw new Error('Invalid .malfreplay payload: commands must be an array');
  }

  const commands = (obj.commands as ReplayCommandInput[])
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        throw new Error(`Invalid replay command at index ${idx}`);
      }
      const seq = typeof entry.seq === 'number' && Number.isFinite(entry.seq) ? entry.seq : idx;
      return normalizeCommandEntry(entry.tick ?? 0, entry, undefined, undefined, seq);
    })
    .sort((a, b) => a.tick - b.tick || a.seq - b.seq);

  const maxCmdTick = commands.length > 0 ? commands[commands.length - 1].tick + 1 : 0;
  const totalTicks = Math.max(maxCmdTick, Math.max(0, Math.floor(Number(obj.totalTicks) || 0)));

  return {
    format: REPLAY_FORMAT,
    v: REPLAY_VERSION,
    mapgenVersion: MAPGEN_VERSION,
    tickRate:
      typeof obj.tickRate === 'number' && Number.isFinite(obj.tickRate) && obj.tickRate > 0
        ? obj.tickRate
        : REPLAY_TICK_RATE,
    createdAt: typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
    header: normalizeHeader(obj.header as ReplayHeaderInput),
    totalTicks,
    commands,
  };
}

export class PlaybackController {
  replay: ReplayData;
  sim: ReplaySimLike | null;
  onTickCommands: ((tick: number, commands: ReplayCommandEntry[]) => void) | null;
  onEnded: (() => void) | null;
  tickRate: number;
  stepDt: number;
  totalTicks: number;
  speed: number;
  _commandsByTick: Map<number, ReplayCommandEntry[]>;
  currentTick: number;
  accumulator: number;
  playing: boolean;
  paused: boolean;
  ended: boolean;

  constructor(replayData: unknown, options: PlaybackOptions = {}) {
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

  setSpeed(speed: number): number {
    const num = Number(speed);
    this.speed = (VALID_PLAYBACK_SPEEDS as readonly number[]).includes(num) ? num : 1;
    return this.speed;
  }

  getSpeed(): number {
    return this.speed;
  }

  play(): boolean {
    if (this.ended) return false;
    this.playing = true;
    this.paused = false;
    return true;
  }

  pause(): void {
    this.paused = true;
    this.playing = false;
  }

  togglePause(): boolean {
    if (this.playing && !this.paused) {
      this.pause();
    } else {
      this.play();
    }
    return this.playing;
  }

  stop(): void {
    this.playing = false;
    this.paused = false;
    this.accumulator = 0;
  }

  reset(sim: ReplaySimLike | null = this.sim): void {
    this.currentTick = 0;
    this.accumulator = 0;
    this.ended = false;
    this.playing = false;
    this.paused = false;
    if (sim) this.sim = sim;
  }

  getCommandsForTick(tick: number): ReplayCommandEntry[] {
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

  stepTick(sim: ReplaySimLike | null = this.sim): PlaybackStepResult {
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

  stepTicks(count: number, sim: ReplaySimLike | null = this.sim): PlaybackStepResult[] {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    const out: PlaybackStepResult[] = [];
    for (let i = 0; i < n && !this.ended; i++) {
      out.push(this.stepTick(sim));
    }
    return out;
  }

  update(frameDt: number, sim: ReplaySimLike | null = this.sim): PlaybackStepResult[] {
    if (!this.playing || this.paused || this.ended) return [];
    if (!Number.isFinite(frameDt) || frameDt <= 0) return [];

    this.accumulator += Math.min(frameDt, 0.25) * this.speed;
    const stepped: PlaybackStepResult[] = [];
    const maxTicksPerFrame = Math.max(32, Math.ceil((0.25 * this.speed) / this.stepDt) + 4);
    while (this.accumulator + 1e-9 >= this.stepDt && !this.ended && stepped.length < maxTicksPerFrame) {
      this.accumulator = Math.max(0, this.accumulator - this.stepDt);
      stepped.push(this.stepTick(sim));
    }
    return stepped;
  }

  getState(): PlaybackState {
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
  _recording: boolean;
  _header: ReplayHeader;
  _commands: ReplayCommandEntry[];
  _cmdSeq: number;
  _createdAt: number;
  _totalTicks: number;
  playback: PlaybackController | null;

  constructor() {
    this._recording = false;
    this._header = normalizeHeader({});
    this._commands = [];
    this._cmdSeq = 0;
    this._createdAt = 0;
    this._totalTicks = 0;
    this.playback = null;
  }

  startRecording(header: ReplayHeaderInput = {}): void {
    this._recording = true;
    this._header = normalizeHeader(header);
    this._commands = [];
    this._cmdSeq = 0;
    this._createdAt = Date.now();
    this._totalTicks = 0;
  }

  isRecording(): boolean {
    return this._recording;
  }

  getCommandCount(): number {
    return this._commands.length;
  }

  advanceTick(tick: number): void {
    if (!this._recording) return;
    const t = Math.max(0, Math.floor(Number(tick) || 0));
    if (t > this._totalTicks) this._totalTicks = t;
  }

  setTotalTicks(tick: number): void {
    const t = Math.max(0, Math.floor(Number(tick) || 0));
    this._totalTicks = Math.max(this._totalTicks, t);
  }

  recordCommand(
    tick: number,
    command: ReplayCommandInput | number,
    maybeCmd: string | undefined = undefined,
    maybePayload: Record<string, unknown> | undefined = undefined
  ): ReplayCommandEntry | null {
    if (!this._recording) return null;
    const entry = normalizeCommandEntry(tick, command, maybeCmd, maybePayload, this._cmdSeq++);
    this._commands.push(entry);
    if (entry.tick + 1 > this._totalTicks) {
      this._totalTicks = entry.tick + 1;
    }
    return entry;
  }

  stopRecording(finalTick: number | null = null): ReplayData {
    if (finalTick !== null && finalTick !== undefined && Number.isFinite(Number(finalTick))) {
      this._totalTicks = Math.max(this._totalTicks, Math.max(0, Math.floor(Number(finalTick))));
    }
    this._recording = false;
    return this.getReplayData();
  }

  getReplayData(): ReplayData {
    const sortedCommands = this._commands.slice().sort((a, b) => a.tick - b.tick || a.seq - b.seq);
    const minTotal = sortedCommands.length > 0 ? sortedCommands[sortedCommands.length - 1].tick + 1 : 0;
    return {
      format: REPLAY_FORMAT,
      v: REPLAY_VERSION,
      mapgenVersion: this._header.mapgenVersion,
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

  async exportReplayBytes(replayData: unknown = this.getReplayData()): Promise<Uint8Array<ArrayBuffer>> {
    const normalized = validateAndNormalizeReplay(replayData);
    const json = JSON.stringify(normalized);
    const { bytes } = await gzipString(json);
    return bytes;
  }

  async exportReplayBlob(replayData: unknown = this.getReplayData()): Promise<Blob> {
    const bytes = await this.exportReplayBytes(replayData);
    const mime = isGzipBytes(bytes) ? 'application/gzip' : 'application/json';
    return new Blob([bytes], { type: mime });
  }

  async importReplayData(
    input: string | Uint8Array | ArrayBuffer | Blob | Record<string, unknown>
  ): Promise<ReplayData> {
    if (input == null) {
      throw new Error('Cannot import empty replay data');
    }

    let parsed: unknown = null;
    if (typeof input === 'string') {
      parsed = JSON.parse(input);
    } else if (input instanceof Uint8Array) {
      const json = await gunzipToString(input);
      parsed = JSON.parse(json);
    } else if (input instanceof ArrayBuffer) {
      const json = await gunzipToString(new Uint8Array(input));
      parsed = JSON.parse(json);
    } else if (
      typeof Blob !== 'undefined' &&
      (input instanceof Blob || typeof (input as unknown as { arrayBuffer?: unknown }).arrayBuffer === 'function')
    ) {
      const buf = await (input as unknown as Blob).arrayBuffer();
      const json = await gunzipToString(new Uint8Array(buf));
      parsed = JSON.parse(json);
    } else if (typeof input === 'object') {
      parsed = input;
    } else {
      throw new Error('Unsupported replay import input type');
    }

    return validateAndNormalizeReplay(parsed);
  }

  createPlayback(replayData: unknown, options: PlaybackOptions = {}): PlaybackController {
    return new PlaybackController(replayData, options);
  }

  loadReplay(replayData: unknown, options: PlaybackOptions = {}): PlaybackController {
    this.playback = new PlaybackController(replayData, options);
    return this.playback;
  }

  setPlaybackSpeed(speed: number): number {
    return this.playback ? this.playback.setSpeed(speed) : 1;
  }

  play(): boolean {
    return this.playback ? this.playback.play() : false;
  }

  pause(): void {
    this.playback?.pause();
  }

  stepPlaybackTick(sim: ReplaySimLike | null = null): PlaybackStepResult | null {
    return this.playback ? this.playback.stepTick(sim || this.playback.sim) : null;
  }

  updatePlayback(frameDt: number, sim: ReplaySimLike | null = null): PlaybackStepResult[] {
    return this.playback ? this.playback.update(frameDt, sim || this.playback.sim) : [];
  }

  getPlaybackState(): PlaybackState | null {
    return this.playback ? this.playback.getState() : null;
  }

  stopPlayback(): void {
    this.playback?.stop();
    this.playback = null;
  }
}
