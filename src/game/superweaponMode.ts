/**
 * Doomsday Protocol (`superweapon_race`) — Zero-DOM Arms-Race Mode System
 *
 * Manages:
 *  - Mode-scoped arms-race economy pacing (`1.75x` fast / `2.25x` overdrive starting VTX/Alloy & yields)
 *  - Accelerated `-40%` T2/T3 tech, superweapon, and Wonder build times
 *  - Shortened `catalyst_strike` base cooldown (`45s` default, stacking with Relic T3 `-40%` -> `27s`)
 *  - Independent per-`superweapon` charge timers up to `catalystCap` (`1 | 2 | 'unlimited'`)
 *  - Brief `2.5s` pre-impact Catalyst Strike windup for counterplay (lockdown, unit splits, backup domes)
 *  - Brownout/EMP/power-off shutdown respect (`requiresPower: true`)
 *  - Global Doomsday Telemetry (`DoomsdayTelemetryState`) with strict Fog-of-War coordinate privacy
 *  - Deterministic Save/Restore and Host-Authoritative NetSync (`_netVer`)
 */

import { SeededRNG, TILE_SIZE, clamp } from '../engine/math.js';
import {
  countLiveTeamBuildings,
  forEachLiveEntity,
  forEachPlayableTeam,
  isPlainRecord,
  packActiveModeState,
  resolveModeActiveFlag,
  restoreModeRngState,
  round2,
} from './modeHelpers.js';
import {
  BASE_ALLOY_STORAGE,
  BASE_STORAGE,
  BUILDINGS,
  POWERS,
  RESEARCH,
  STARTING_ALLOY,
  SUPERWEAPON_RACE_CONFIG,
  getDefName,
  getDefShort,
  getSuperweaponCatalystCapLimit,
  getSuperweaponEconomyMult,
  getSuperweaponTechTimeMult,
  normalizeSuperweaponRaceConfig,
} from './config.js';
import { formatSimTextFallback, simText, type SimTextDescriptor } from './simTextKeys.js';
import type { SimBuildingState, Simulation } from './simulation.js';
import type {
  CommandFailure,
  DoomsdayAnnouncement,
  DoomsdayAnnouncementKind,
  DoomsdayLauncherStatus,
  DoomsdayLauncherTelemetry,
  DoomsdayPendingStrike,
  DoomsdayTeamTelemetry,
  DoomsdayTelemetryState,
  DoomsdayTelemetryStrike,
  DoomsdayWonderTelemetry,
  SuperweaponRaceConfig,
} from './types.js';

export interface DoomsdayLauncherRecord {
  buildingId: number;
  team: number;
  cooldownRemaining: number;
  fullCooldown: number;
  builtAnnounced: boolean;
  readyAnnounced: boolean;
}

interface InternalAnnouncement {
  seq: number;
  kind: DoomsdayAnnouncementKind;
  team: number;
  teamId: number;
  faction: string;
  buildingId: number | null;
  stage?: number;
  windupSec?: number;
  time: number;
  label: string;
  rawX: number | null;
  rawZ: number | null;
}

function describeDoomsdayAnnouncement(
  sim: Simulation,
  kind: DoomsdayAnnouncementKind,
  team: number,
  faction: string,
  stage?: number,
  windupSec?: number,
  teamNameOverride?: string
): { desc: SimTextDescriptor; label: string } {
  const teamLabel = teamNameOverride || sim.teams?.[team]?.name || `TEAM ${team + 1}`;
  let desc: SimTextDescriptor;
  if (kind === 'wonder_stage') {
    const wonderShort = getDefShort(BUILDINGS.wonder, faction).toUpperCase();
    desc = simText('doomsday.wonderStage', { team: teamLabel, wonder: wonderShort, stage: stage ?? 1 });
  } else if (kind === 'doomsday_built') {
    const swName = getDefName(BUILDINGS.superweapon, faction).toUpperCase();
    desc = simText('doomsday.built', { team: teamLabel, weapon: swName });
  } else if (kind === 'doomsday_launch') {
    const catName = getDefName(POWERS.catalyst_strike, faction).toUpperCase();
    const delay = windupSec ?? SUPERWEAPON_RACE_CONFIG.strikeWindupSec;
    desc = simText('doomsday.launch', { team: teamLabel, weapon: catName, windup: delay.toFixed(1) });
  } else {
    const catName = getDefName(POWERS.catalyst_strike, faction).toUpperCase();
    desc = simText('doomsday.ready', { team: teamLabel, weapon: catName });
  }
  return { desc, label: formatSimTextFallback(desc) };
}

const MAX_ANNOUNCEMENTS = 32;

export class SuperweaponModeSystem {
  sim: Simulation;
  rng: SeededRNG;
  active: boolean;
  config: SuperweaponRaceConfig;
  elapsedSec: number;
  launchers: Map<number, DoomsdayLauncherRecord>;
  pendingStrikes: DoomsdayPendingStrike[];
  nextStrikeId: number;
  announcements: InternalAnnouncement[];
  nextAnnouncementSeq: number;
  seenWonders: Map<number, number>;
  bootstrapped: boolean;
  _netVer: number;
  private _lastNetSignature: string;
  // Guests receive public objective status independently of the visible building roster.
  private publicTelemetry?: Pick<DoomsdayTelemetryState, 'teams' | 'pendingStrikes'>;

  constructor(sim: Simulation, options: { skipInit?: boolean } = {}) {
    this.sim = sim;
    this.rng = new SeededRNG(((sim.seed || 1337) ^ 0xd0035da7) >>> 0);
    this.active = sim.gameMode === 'superweapon_race';
    this.config = normalizeSuperweaponRaceConfig(sim.superweaponConfig);
    this.elapsedSec = 0;
    this.launchers = new Map();
    this.pendingStrikes = [];
    this.nextStrikeId = 1;
    this.announcements = [];
    this.nextAnnouncementSeq = 1;
    this.seenWonders = new Map();
    this.bootstrapped = false;
    this._netVer = 1;
    this._lastNetSignature = '';

    if (this.active && !options.skipInit) {
      this.bootstrapMatch();
    }
  }

  markNetDirty(): void {
    this._netVer++;
  }

  getEconomyYieldMult(): number {
    return this.active ? getSuperweaponEconomyMult(this.config.economyPace) : 1.0;
  }

  getTechTimeMult(): number {
    return this.active ? getSuperweaponTechTimeMult(this.config.economyPace) : 1.0;
  }

  getBuildTimeMult(category: 'building' | 'research' | 'unit', type: string): number {
    if (!this.active) return 1.0;
    const mult = this.getTechTimeMult();
    if (category === 'building') {
      const def = BUILDINGS[type];
      if (!def) return 1.0;
      if (type === 'superweapon' || type === 'wonder' || def.uiCategory === 'tech') {
        return mult;
      }
      return 1.0;
    }
    if (category === 'research') {
      const def = RESEARCH[type];
      if (!def) return 1.0;
      const isT2OrT3 = (def.prereq || []).some((req) => (BUILDINGS[req]?.tier ?? 1) >= 2 || Boolean(RESEARCH[req]));
      return isT2OrT3 ? mult : 1.0;
    }
    return 1.0;
  }

  getCatalystBaseCooldownSec(): number {
    if (!this.active) return POWERS.catalyst_strike?.cooldown ?? 90;
    return this.config.catalystCooldownSec;
  }

  getCatalystCapLimit(): number | null {
    return getSuperweaponCatalystCapLimit(this.config.catalystCap);
  }

  getWonderCountdownSec(): number {
    if (!this.active) return 240;
    return this.config.wonderCountdownSec;
  }

  getStrikeWindupSec(): number {
    return SUPERWEAPON_RACE_CONFIG.strikeWindupSec;
  }

  bootstrapMatch(): void {
    if (!this.active || this.bootstrapped) return;
    this.bootstrapped = true;

    const mult = this.getEconomyYieldMult();
    forEachPlayableTeam(this.sim.teams, (ts) => {
      ts.credits = Math.round(ts.credits * mult);
      ts.alloy = Math.round((ts.alloy ?? STARTING_ALLOY) * mult);
      ts.baseStorage = Math.max(ts.baseStorage || BASE_STORAGE, Math.round(BASE_STORAGE * mult), ts.credits);
      ts.storageCap = Math.max(ts.storageCap || 0, ts.baseStorage);
      ts.baseAlloyStorage = Math.max(
        ts.baseAlloyStorage || BASE_ALLOY_STORAGE,
        Math.round(BASE_ALLOY_STORAGE * mult),
        ts.alloy
      );
      ts.alloyStorageCap = Math.max(ts.alloyStorageCap || 0, ts.baseAlloyStorage);
    });

    this.markNetDirty();
  }

  getTeamSuperweaponCount(
    team: number,
    opts: { includeReadyAndQueue?: boolean; completedOnly?: boolean } = {}
  ): number {
    let count = countLiveTeamBuildings(
      this.sim.buildings,
      team,
      (b) => b.type === 'superweapon' && (!opts.completedOnly || (b.buildProgress ?? 1.0) >= 1.0)
    );
    if (opts.includeReadyAndQueue) {
      const ts = this.sim.teams?.[team];
      if (ts?.readyBuilding === 'superweapon') count++;
      const q = ts?.queues?.building || [];
      for (let i = 0; i < q.length; i++) {
        if (q[i]?.type === 'superweapon') count++;
      }
    }
    return count;
  }

  getCatalystCapFailure(
    team: number,
    type: string,
    options: { free?: boolean; includeReadyAndQueue?: boolean } = {}
  ): CommandFailure | null {
    if (!this.active || type !== 'superweapon' || options.free) return null;
    const limit = this.getCatalystCapLimit();
    if (limit === null) return null;
    const have = this.getTeamSuperweaponCount(team, {
      includeReadyAndQueue: Boolean(options.includeReadyAndQueue),
    });
    if (have >= limit) {
      return { code: 'BUILDING_CAP', have, need: limit };
    }
    return null;
  }

  canPlaceBuildingType(team: number, type: string, options: { free?: boolean } = {}): boolean {
    return this.getCatalystCapFailure(team, type, { free: options.free, includeReadyAndQueue: false }) === null;
  }

  private _isBuildingOnline(b: SimBuildingState): boolean {
    const ts = this.sim.teams?.[b.team];
    if (!b || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) return false;
    if (!ts || ts.defeated || ts.lowPower) return false;
    if (b.poweredOff || (b.empTimer || 0) > 1.5) return false;
    return true;
  }

  private _getSortedCompletedSuperweapons(team: number): SimBuildingState[] {
    const list: SimBuildingState[] = [];
    const buildings = this.sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.team !== team || b.hp <= 0 || b.type !== 'superweapon') continue;
      if ((b.buildProgress ?? 1.0) < 1.0) continue;
      list.push(b);
    }
    list.sort((a, b) => a.id - b.id);
    return list;
  }

  private _getActiveLaunchersForTeam(team: number): SimBuildingState[] {
    const completed = this._getSortedCompletedSuperweapons(team);
    const limit = this.getCatalystCapLimit();
    if (limit === null || completed.length <= limit) return completed;
    return completed.slice(0, limit);
  }

  private _getTeamFactionId(team: number): string {
    return this.sim.teams?.[team]?.faction || 'ironbloom';
  }

  private _isWorldPosRevealed(viewerTeam: number, wx: number, wz: number, ownerTeam: number): boolean {
    if (viewerTeam < 0) return true;
    if (this.sim.isAllyTeam?.(viewerTeam, ownerTeam)) return true;
    const fog = this.sim.getTeamFog?.(viewerTeam);
    return Boolean(fog?.isWorldExplored?.(wx, wz));
  }

  private _isStrikeTargetRevealed(viewerTeam: number, strike: DoomsdayPendingStrike): boolean {
    if (viewerTeam < 0) return true;
    if (this.sim.isAllyTeam?.(viewerTeam, strike.team)) return true;
    const fog = this.sim.getTeamFog?.(viewerTeam);
    if (fog?.isWorldExplored?.(strike.x, strike.z)) return true;
    const warnRadius = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE + 8.0;
    const warnSq = warnRadius * warnRadius;
    const isAllyNearStrike = (
      list: ReadonlyArray<{ hp: number; team: number; x: number; z: number } | null | undefined>
    ) => {
      let near = false;
      forEachLiveEntity(list, (e) => {
        if (near || !this.sim.isAllyTeam?.(viewerTeam, e.team)) return;
        const dx = e.x - strike.x;
        const dz = e.z - strike.z;
        if (dx * dx + dz * dz <= warnSq) near = true;
      });
      return near;
    };
    return isAllyNearStrike(this.sim.buildings) || isAllyNearStrike(this.sim.units);
  }

  private _recordAnnouncement(
    kind: DoomsdayAnnouncementKind,
    team: number,
    buildingId: number | null,
    label: string,
    rawX: number | null,
    rawZ: number | null,
    opts: {
      stage?: number;
      windupSec?: number;
      desc?: SimTextDescriptor;
      skipLocalAlert?: boolean;
      pingKind?: string;
      pingCue?: string;
    } = {}
  ): void {
    const faction = this._getTeamFactionId(team);
    const resolved = opts.desc
      ? { desc: opts.desc, label }
      : describeDoomsdayAnnouncement(this.sim, kind, team, faction, opts.stage, opts.windupSec);
    const entry: InternalAnnouncement = {
      seq: this.nextAnnouncementSeq++,
      kind,
      team,
      teamId: team,
      faction,
      buildingId,
      ...(opts.stage !== undefined ? { stage: opts.stage } : {}),
      ...(opts.windupSec !== undefined ? { windupSec: opts.windupSec } : {}),
      time: this.sim.time,
      label: label || resolved.label,
      rawX,
      rawZ,
    };
    this.announcements.push(entry);
    if (this.announcements.length > MAX_ANNOUNCEMENTS) {
      this.announcements.shift();
    }

    if (!this.config.globalTelemetry || opts.skipLocalAlert || !this.sim._simInitialized) {
      return;
    }

    const lt = this.sim.localTeam ?? 0;
    const hasPos = rawX !== null && rawZ !== null && Number.isFinite(rawX) && Number.isFinite(rawZ);
    const revealed = hasPos && this._isWorldPosRevealed(lt, rawX!, rawZ!, team);

    if (revealed && hasPos) {
      this.sim.pushAlert?.(opts.pingKind || 'superweapon', entry.label, rawX!, rawZ!, lt, resolved.desc);
      if (opts.pingCue) {
        this.sim.pushAlertPing?.(opts.pingKind || 'superweapon', rawX!, rawZ!, entry.label, opts.pingCue, 5.5, {
          bypassDedup: kind === 'doomsday_launch' || kind === 'wonder_stage',
          textKey: resolved.desc.key,
          ...(resolved.desc.params ? { textParams: { ...resolved.desc.params } } : {}),
        });
      }
    } else {
      // Unrevealed enemy site: emit global alert/audio without leaking hidden map coordinates
      this.sim.pushAlert?.(opts.pingKind || 'superweapon', entry.label, 0, 0, lt, resolved.desc);
      if (opts.pingCue) {
        this.sim._emitAudioEvent?.({
          kind: 'announce',
          cue: opts.pingCue,
          pingKind: opts.pingKind || 'superweapon',
          faction: this._getTeamFactionId(lt >= 0 ? lt : team),
          wx: 0,
          wz: 0,
          label: entry.label,
          textKey: resolved.desc.key,
          ...(resolved.desc.params ? { textParams: { ...resolved.desc.params } } : {}),
        });
      }
    }
  }

  private _syncLaunchersAndWonders(): void {
    const aliveSuperweapons: SimBuildingState[] = [];
    const aliveWonderIds = new Set<number>();

    forEachLiveEntity(this.sim.buildings, (b) => {
      if (b.type === 'superweapon') {
        aliveSuperweapons.push(b);
      } else if (b.type === 'wonder') {
        aliveWonderIds.add(b.id);
        if ((b.buildProgress ?? 1.0) >= 1.0 && !this.seenWonders.has(b.id)) {
          const stage = b.wonderStage ?? this.sim.strategy?.wonderStages?.[b.id] ?? 1;
          this.seenWonders.set(b.id, stage);
          const fac = this._getTeamFactionId(b.team);
          const wonderShort = getDefShort(BUILDINGS.wonder, fac).toUpperCase();
          this._recordAnnouncement(
            'wonder_stage',
            b.team,
            b.id,
            `${this.sim.teams?.[b.team]?.name || `TEAM ${b.team + 1}`}: ${wonderShort} STAGE ${stage}/3`,
            b.x,
            b.z,
            { stage, pingKind: 'wonder', pingCue: 'wonder_stage' }
          );
        }
      }
    });

    for (const id of this.seenWonders.keys()) {
      if (!aliveWonderIds.has(id)) {
        this.seenWonders.delete(id);
      }
    }

    aliveSuperweapons.sort((a, b) => a.id - b.id);
    const aliveSwIds = new Set<number>();

    for (let i = 0; i < aliveSuperweapons.length; i++) {
      const b = aliveSuperweapons[i];
      aliveSwIds.add(b.id);
      let rec = this.launchers.get(b.id);
      const fullCd = Math.max(
        1,
        this.sim.getPowerFullCooldown?.(b.team, 'catalyst_strike') ?? this.config.catalystCooldownSec
      );
      if (!rec) {
        rec = {
          buildingId: b.id,
          team: b.team,
          cooldownRemaining: 0,
          fullCooldown: fullCd,
          builtAnnounced: false,
          readyAnnounced: false,
        };
        this.launchers.set(b.id, rec);
      } else {
        if (rec.team !== b.team) {
          rec.team = b.team;
          rec.readyAnnounced = false;
        }
        if (rec.cooldownRemaining <= 0) {
          rec.fullCooldown = fullCd;
        }
      }

      if ((b.buildProgress ?? 1.0) >= 1.0) {
        if (!rec.builtAnnounced) {
          rec.builtAnnounced = true;
          const fac = this._getTeamFactionId(b.team);
          const swName = getDefName(BUILDINGS.superweapon, fac).toUpperCase();
          const teamLabel = this.sim.teams?.[b.team]?.name || `TEAM ${b.team + 1}`;
          this._recordAnnouncement('doomsday_built', b.team, b.id, `${teamLabel}: ${swName} ONLINE`, b.x, b.z, {
            pingKind: 'superweapon',
            pingCue: 'doomsday_built',
          });
        }
        const online = this._isBuildingOnline(b);
        if (online && rec.cooldownRemaining <= 0 && !rec.readyAnnounced) {
          rec.readyAnnounced = true;
          this._announceLauncherReady(b);
        } else if (!online || rec.cooldownRemaining > 0) {
          if (rec.cooldownRemaining > 0) rec.readyAnnounced = false;
        }
      }
    }

    for (const id of this.launchers.keys()) {
      if (!aliveSwIds.has(id)) {
        this.launchers.delete(id);
      }
    }
  }

  private _announceLauncherReady(b: SimBuildingState, teamName?: string): void {
    const fac = this._getTeamFactionId(b.team);
    const catName = getDefName(POWERS.catalyst_strike, fac).toUpperCase();
    const teamLabel = teamName || this.sim.teams?.[b.team]?.name || `TEAM ${b.team + 1}`;
    this._recordAnnouncement('doomsday_ready', b.team, b.id, `${teamLabel}: ${catName} READY`, b.x, b.z, {
      pingKind: 'superweapon',
      pingCue: 'superweapon_ready',
    });
  }

  private _syncTeamPowerCooldown(team: number): void {
    const ts = this.sim.teams?.[team];
    if (!ts || !ts.powerCooldowns) return;
    const active = this._getActiveLaunchersForTeam(team);
    if (active.length === 0) {
      ts.powerCooldowns.catalyst_strike = 0;
      return;
    }

    let minOnlineCd = Infinity;
    let minAnyCd = Infinity;
    for (let i = 0; i < active.length; i++) {
      const b = active[i];
      const rec = this.launchers.get(b.id);
      const cd = rec ? Math.max(0, rec.cooldownRemaining) : 0;
      if (cd < minAnyCd) minAnyCd = cd;
      if (!b.poweredOff && (b.empTimer || 0) <= 1.5) {
        if (cd < minOnlineCd) minOnlineCd = cd;
      }
    }

    ts.powerCooldowns.catalyst_strike = Number.isFinite(minOnlineCd)
      ? minOnlineCd
      : Number.isFinite(minAnyCd)
        ? minAnyCd
        : 0;
  }

  syncNow(): void {
    if (!this.active) return;
    this._syncLaunchersAndWonders();
    const teams = this.sim.teams || [];
    for (let t = 0; t < teams.length; t++) {
      this._syncTeamPowerCooldown(t);
    }
  }

  private _onStrategicBuildingChanged(building: SimBuildingState | null | undefined): void {
    if (!this.active || !building) return;
    if (building.type === 'superweapon' || building.type === 'wonder') {
      this.syncNow();
      this.markNetDirty();
    }
  }

  onBuildingPlaced(building: SimBuildingState | null | undefined): void {
    this._onStrategicBuildingChanged(building);
  }

  onBuildingCompleted(building: SimBuildingState | null | undefined): void {
    this._onStrategicBuildingChanged(building);
  }

  onWonderStageAdvanced(team: number, building: SimBuildingState, stage: number): void {
    if (!this.active || !building) return;
    this.seenWonders.set(building.id, stage);
    const fac = this._getTeamFactionId(team);
    const wonderShort = getDefShort(BUILDINGS.wonder, fac).toUpperCase();
    const teamLabel = this.sim.teams?.[team]?.name || `TEAM ${team + 1}`;
    this._recordAnnouncement(
      'wonder_stage',
      team,
      building.id,
      `${teamLabel}: ${wonderShort} STAGE ${stage}/3`,
      building.x,
      building.z,
      { stage, pingKind: 'wonder', pingCue: 'wonder_stage' }
    );
    this.markNetDirty();
  }

  private _findReadyLauncher(
    team: number,
    requireRecord: boolean
  ): { building: SimBuildingState; record: DoomsdayLauncherRecord | undefined } | null {
    if (!this.active) return null;
    const ts = this.sim.teams?.[team];
    if (!ts || ts.defeated || ts.lowPower) return null;
    this._syncLaunchersAndWonders();
    const active = this._getActiveLaunchersForTeam(team);
    for (let i = 0; i < active.length; i++) {
      const b = active[i];
      if (!this._isBuildingOnline(b)) continue;
      const rec = this.launchers.get(b.id);
      if (requireRecord ? rec && rec.cooldownRemaining <= 0 : !rec || rec.cooldownRemaining <= 0) {
        return { building: b, record: rec };
      }
    }
    return null;
  }

  hasReadyLauncher(team: number): boolean {
    return this._findReadyLauncher(team, false) !== null;
  }

  launchCatalystStrike(team: number, wx: number, wz: number): boolean {
    const ready = this._findReadyLauncher(team, true);
    if (!ready || !ready.record) return false;
    const ts = this.sim.teams![team];
    const chosen = ready.building;
    const chosenRec = ready.record;

    const fullCd = Math.max(1, this.sim.getPowerFullCooldown(team, 'catalyst_strike'));
    chosenRec.fullCooldown = fullCd;
    chosenRec.cooldownRemaining = fullCd;
    chosenRec.readyAnnounced = false;
    chosen.charge = 0;

    const windupSec = this.getStrikeWindupSec();
    const strike: DoomsdayPendingStrike = {
      id: this.nextStrikeId++,
      team,
      launcherId: chosen.id,
      x: wx,
      z: wz,
      delayRemaining: windupSec,
      totalDelay: windupSec,
      launchedAtSec: this.sim.time,
    };
    this.pendingStrikes.push(strike);

    this._syncTeamPowerCooldown(team);

    const fac = this._getTeamFactionId(team);
    const catName = getDefName(POWERS.catalyst_strike, fac).toUpperCase();
    const { desc: launchDesc, label } = describeDoomsdayAnnouncement(
      this.sim,
      'doomsday_launch',
      team,
      fac,
      undefined,
      windupSec,
      ts.name
    );

    this.sim.pushAudioEvent?.('catalyst_launch', { x: wx, z: wz, team, windupSec });

    const lt = this.sim.localTeam ?? 0;
    const targetVisible = this._isStrikeTargetRevealed(lt, strike);

    this.announcements.push({
      seq: this.nextAnnouncementSeq++,
      kind: 'doomsday_launch',
      team,
      teamId: team,
      faction: fac,
      buildingId: chosen.id,
      windupSec,
      time: this.sim.time,
      label,
      rawX: chosen.x,
      rawZ: chosen.z,
    });
    if (this.announcements.length > MAX_ANNOUNCEMENTS) {
      this.announcements.shift();
    }

    if (this.config.globalTelemetry && this.sim._simInitialized) {
      if (targetVisible) {
        const inboundDesc = simText('doomsday.inbound', { weapon: catName, windup: windupSec.toFixed(1) });
        const inboundShortDesc = simText('doomsday.inboundShort', { weapon: catName });
        this.sim.pushAlert?.('superweapon', formatSimTextFallback(inboundDesc), wx, wz, lt, inboundDesc);
        this.sim.pushAlertPing?.(
          'superweapon',
          wx,
          wz,
          formatSimTextFallback(inboundShortDesc),
          'catalyst_launch',
          windupSec,
          {
            bypassDedup: true,
            textKey: inboundShortDesc.key,
            textParams: inboundShortDesc.params ? { ...inboundShortDesc.params } : undefined,
          }
        );
      } else {
        this.sim.pushAlert?.('superweapon', label, 0, 0, lt, launchDesc);
      }
    }

    this.markNetDirty();
    return true;
  }

  update(dt: number): void {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsedSec += dt;

    this._syncLaunchersAndWonders();

    const teams = this.sim.teams || [];
    for (let t = 0; t < teams.length; t++) {
      const ts = teams[t];
      if (!ts || ts.defeated || ts.isWaveDirector) continue;
      const active = this._getActiveLaunchersForTeam(t);
      const activeSet = new Set<number>();
      for (let i = 0; i < active.length; i++) {
        activeSet.add(active[i].id);
      }
      const buildings = this.sim.buildings || [];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (b && b.hp > 0 && b.team === t && b.type === 'superweapon' && !activeSet.has(b.id)) {
          b.charge = 0;
        }
      }
      for (let i = 0; i < active.length; i++) {
        const b = active[i];
        const rec = this.launchers.get(b.id);
        if (!rec) continue;
        const online = this._isBuildingOnline(b);
        if (online && rec.cooldownRemaining > 0) {
          rec.cooldownRemaining = Math.max(0, rec.cooldownRemaining - dt);
          if (rec.cooldownRemaining <= 0) {
            rec.cooldownRemaining = 0;
            if (!rec.readyAnnounced) {
              rec.readyAnnounced = true;
              this._announceLauncherReady(b, ts.name);
            }
          }
        }
        b.charge = online
          ? rec.fullCooldown > 0
            ? clamp(1.0 - rec.cooldownRemaining / rec.fullCooldown, 0, 1)
            : 1.0
          : 0;
      }
      this._syncTeamPowerCooldown(t);
    }

    // Advance pre-impact strike windups and trigger impact on expiry
    for (let i = this.pendingStrikes.length - 1; i >= 0; i--) {
      const s = this.pendingStrikes[i];
      s.delayRemaining = Math.max(0, s.delayRemaining - dt);
      if (s.delayRemaining <= 0) {
        this.pendingStrikes.splice(i, 1);
        const launcher = this.sim.buildingById?.get(s.launcherId) ?? null;
        this.sim._resolveCatalystStrikeImpact(s.team, s.x, s.z, launcher);
      }
    }

    // Track net dirty signature
    let sig = `${this.pendingStrikes.length}:${this.announcements.length}:${this.seenWonders.size}`;
    for (const rec of this.launchers.values()) {
      sig += `|${rec.buildingId}:${rec.team}:${Math.round(rec.cooldownRemaining * 10)}`;
    }
    for (let i = 0; i < this.pendingStrikes.length; i++) {
      const s = this.pendingStrikes[i];
      sig += `|s${s.id}:${Math.round(s.delayRemaining * 10)}`;
    }
    if (sig !== this._lastNetSignature) {
      this._lastNetSignature = sig;
      this._netVer++;
    }
  }

  getState(viewerTeam: number = this.sim.localTeam ?? 0): DoomsdayTelemetryState {
    const economyMult = this.getEconomyYieldMult();
    const techTimeMult = this.getTechTimeMult();
    const catalystCapLimit = this.getCatalystCapLimit();
    const windupSec = this.getStrikeWindupSec();

    const wonderVictoryRaw = this.sim.strategy?.wonderVictory;
    const wonderDuration = wonderVictoryRaw?.duration ?? this.getWonderCountdownSec();
    const wonderVictory = {
      active: Boolean(wonderVictoryRaw?.active),
      team: wonderVictoryRaw?.team ?? -1,
      alliance: wonderVictoryRaw?.alliance ?? -1,
      buildingId: wonderVictoryRaw?.buildingId ?? null,
      timeLeft: wonderVictoryRaw?.timeLeft ?? wonderDuration,
      duration: wonderDuration,
    };

    const teams = this.sim.teams || [];
    const buildings = this.sim.buildings || [];
    const teamTelemetry: DoomsdayTeamTelemetry[] = [];

    for (let t = 0; t < teams.length; t++) {
      const ts = teams[t];
      if (!ts || ts.isWaveDirector) continue;

      const teamSws = buildings
        .filter((b) => b && b.team === t && b.hp > 0 && b.type === 'superweapon')
        .sort((a, b) => a.id - b.id);

      const completedActiveIds = new Set(this._getActiveLaunchersForTeam(t).map((b) => b.id));
      const cannons: DoomsdayLauncherTelemetry[] = [];
      let completedCount = 0;
      let activeCannonCount = 0;
      let constructingCannonCount = 0;
      let onlineCannonCount = 0;
      let readyCannonCount = 0;
      let offlineCannonCount = 0;
      let nextReadySec: number | null = null;

      for (let i = 0; i < teamSws.length; i++) {
        const b = teamSws[i];
        const prog = b.buildProgress ?? 1.0;
        const constructing = prog < 1.0;
        const rec = this.launchers.get(b.id);
        const fullCd = rec?.fullCooldown ?? this.config.catalystCooldownSec;
        const cdRem = rec ? rec.cooldownRemaining : 0;
        const lowPower = Boolean(ts.lowPower);
        const poweredOff = Boolean(b.poweredOff);
        const empDisabled = (b.empTimer || 0) > 1.5;
        const online = !constructing && !lowPower && !poweredOff && !empDisabled;
        const isCappedOut = !constructing && !completedActiveIds.has(b.id);

        let status: DoomsdayLauncherStatus;
        if (constructing) {
          status = 'constructing';
          constructingCannonCount++;
        } else {
          completedCount++;
          if (!isCappedOut) activeCannonCount++;
          if (!online || isCappedOut) {
            status = 'offline';
            if (!isCappedOut) offlineCannonCount++;
          } else if (cdRem <= 0) {
            status = 'ready';
            onlineCannonCount++;
            readyCannonCount++;
            nextReadySec = 0;
          } else {
            status = 'charging';
            onlineCannonCount++;
            if (nextReadySec === null || cdRem < nextReadySec) {
              nextReadySec = cdRem;
            }
          }
        }

        const revealed = this._isWorldPosRevealed(viewerTeam, b.x, b.z, b.team);
        const chargeProgress = constructing
          ? 0
          : online && !isCappedOut
            ? fullCd > 0
              ? clamp(1.0 - cdRem / fullCd, 0, 1)
              : 1.0
            : 0;

        cannons.push({
          buildingId: b.id,
          team: b.team,
          status,
          cooldownRemaining: Math.round(cdRem * 100) / 100,
          fullCooldown: Math.round(fullCd * 100) / 100,
          chargeProgress: Math.round(chargeProgress * 1000) / 1000,
          constructing,
          buildProgress: Math.round(prog * 1000) / 1000,
          online: online && !isCappedOut,
          lowPower,
          poweredOff,
          empDisabled,
          revealed,
          x: revealed ? b.x : null,
          z: revealed ? b.z : null,
        });
      }

      const teamWonders = buildings
        .filter((b) => b && b.team === t && b.hp > 0 && b.type === 'wonder')
        .sort((a, b) => a.id - b.id);
      const wonders: DoomsdayWonderTelemetry[] = [];
      let bestStage = 0;
      let teamWonderRemaining: number | null = null;
      let teamWonderDuration: number | null = null;

      for (let i = 0; i < teamWonders.length; i++) {
        const w = teamWonders[i];
        const prog = w.buildProgress ?? 1.0;
        const constructing = prog < 1.0;
        const stage = constructing ? 0 : (this.sim.strategy?.wonderStages?.[w.id] ?? w.wonderStage ?? 1);
        if (stage > bestStage) bestStage = stage;
        const ascActive = wonderVictory.active && wonderVictory.buildingId === w.id;
        const rem = ascActive ? wonderVictory.timeLeft : 0;
        const dur = wonderVictory.duration;
        if (ascActive) {
          teamWonderRemaining = rem;
          teamWonderDuration = dur;
        }
        const revealed = this._isWorldPosRevealed(viewerTeam, w.x, w.z, w.team);
        wonders.push({
          buildingId: w.id,
          team: w.team,
          stage,
          constructing,
          buildProgress: Math.round(prog * 1000) / 1000,
          ascendanceActive: ascActive,
          countdownRemaining: Math.round(rem * 100) / 100,
          countdownDuration: dur,
          revealed,
          x: revealed ? w.x : null,
          z: revealed ? w.z : null,
        });
      }

      teamTelemetry.push({
        team: t,
        faction: ts.faction,
        name: ts.name,
        allianceTeam: ts.allianceTeam,
        defeated: Boolean(ts.defeated),
        cannonCount: activeCannonCount,
        totalCannonCount: completedCount,
        constructingCannonCount,
        onlineCannonCount,
        readyCannonCount,
        offlineCannonCount,
        lowPower: Boolean(ts.lowPower),
        nextReadySec: nextReadySec !== null ? Math.round(nextReadySec * 100) / 100 : null,
        cannons,
        wonderStage: bestStage,
        wonders,
        wonderCountdownRemaining: teamWonderRemaining !== null ? Math.round(teamWonderRemaining * 100) / 100 : null,
        wonderCountdownDuration: teamWonderDuration,
      });
    }

    const pendingStrikes: DoomsdayTelemetryStrike[] = this.pendingStrikes.map((s) => {
      const revealed = this._isStrikeTargetRevealed(viewerTeam, s);
      return {
        id: s.id,
        team: s.team,
        launcherId: s.launcherId,
        delayRemaining: Math.round(s.delayRemaining * 100) / 100,
        totalDelay: s.totalDelay,
        launchedAtSec: Math.round(s.launchedAtSec * 100) / 100,
        revealed,
        x: revealed ? s.x : null,
        z: revealed ? s.z : null,
      };
    });

    const announcements: DoomsdayAnnouncement[] = this.announcements.map((a) => {
      const hasPos = a.rawX !== null && a.rawZ !== null;
      const revealed = hasPos && this._isWorldPosRevealed(viewerTeam, a.rawX!, a.rawZ!, a.team);
      const { desc, label: derivedLabel } = describeDoomsdayAnnouncement(
        this.sim,
        a.kind,
        a.team,
        a.faction,
        a.stage,
        a.windupSec
      );
      return {
        seq: a.seq,
        kind: a.kind,
        team: a.team,
        teamId: a.teamId,
        faction: a.faction,
        buildingId: a.buildingId,
        ...(a.stage !== undefined ? { stage: a.stage } : {}),
        ...(a.windupSec !== undefined ? { windupSec: a.windupSec } : {}),
        time: Math.round(a.time * 100) / 100,
        label: a.label || derivedLabel,
        textKey: desc.key,
        ...(desc.params ? { textParams: { ...desc.params } } : {}),
        revealed,
        x: revealed ? a.rawX : null,
        z: revealed ? a.rawZ : null,
      };
    });

    return {
      active: this.active,
      config: { ...this.config },
      economyMult,
      techTimeMult,
      catalystCapLimit,
      strikeWindupSec: windupSec,
      elapsedSec: Math.round(this.elapsedSec * 100) / 100,
      globalTelemetry: this.config.globalTelemetry,
      teams: this.publicTelemetry?.teams ?? teamTelemetry,
      pendingStrikes: this.publicTelemetry?.pendingStrikes ?? pendingStrikes,
      wonderVictory,
      announcements,
    };
  }

  serialize(): Record<string, unknown> {
    return {
      active: this.active,
      rngState: this.rng.state,
      config: { ...this.config },
      elapsedSec: this.elapsedSec,
      nextStrikeId: this.nextStrikeId,
      nextAnnouncementSeq: this.nextAnnouncementSeq,
      bootstrapped: this.bootstrapped,
      launchers: Array.from(this.launchers.values()).map((l) => ({ ...l })),
      pendingStrikes: this.pendingStrikes.map((s) => ({ ...s })),
      announcements: this.announcements.map((a) => ({ ...a })),
      seenWonders: Array.from(this.seenWonders.entries()),
    };
  }

  private _restoreSeenWonders(raw: unknown): void {
    this.seenWonders.clear();
    if (!Array.isArray(raw)) return;
    for (let i = 0; i < raw.length; i++) {
      const pair = raw[i];
      if (Array.isArray(pair) && typeof pair[0] === 'number' && typeof pair[1] === 'number') {
        this.seenWonders.set(pair[0], pair[1]);
      }
    }
  }

  restore(data: Record<string, unknown> | null | undefined): boolean {
    if (!isPlainRecord(data)) return false;
    this.publicTelemetry = this.sim.isNetClient ? (data.publicTelemetry as typeof this.publicTelemetry) : undefined;
    this.active = resolveModeActiveFlag(data, this.sim.gameMode, 'superweapon_race');
    restoreModeRngState(this.rng, data.rngState);
    this.config = normalizeSuperweaponRaceConfig(
      (data.config as Partial<SuperweaponRaceConfig>) || this.sim.superweaponConfig
    );
    this.elapsedSec =
      typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec) ? Math.max(0, data.elapsedSec) : 0;
    this.nextStrikeId =
      typeof data.nextStrikeId === 'number' && Number.isFinite(data.nextStrikeId)
        ? Math.max(1, Math.round(data.nextStrikeId))
        : 1;
    this.nextAnnouncementSeq =
      typeof data.nextAnnouncementSeq === 'number' && Number.isFinite(data.nextAnnouncementSeq)
        ? Math.max(1, Math.round(data.nextAnnouncementSeq))
        : 1;
    this.bootstrapped = data.bootstrapped !== undefined ? Boolean(data.bootstrapped) : true;

    this.launchers.clear();
    if (Array.isArray(data.launchers)) {
      for (let i = 0; i < data.launchers.length; i++) {
        const raw = data.launchers[i] as Partial<DoomsdayLauncherRecord> | null;
        if (!raw || typeof raw.buildingId !== 'number') continue;
        this.launchers.set(raw.buildingId, {
          buildingId: raw.buildingId,
          team: typeof raw.team === 'number' ? raw.team : 0,
          cooldownRemaining:
            typeof raw.cooldownRemaining === 'number' && Number.isFinite(raw.cooldownRemaining)
              ? Math.max(0, raw.cooldownRemaining)
              : 0,
          fullCooldown:
            typeof raw.fullCooldown === 'number' && Number.isFinite(raw.fullCooldown)
              ? Math.max(1, raw.fullCooldown)
              : this.config.catalystCooldownSec,
          builtAnnounced: Boolean(raw.builtAnnounced),
          readyAnnounced: Boolean(raw.readyAnnounced),
        });
      }
    }

    this.pendingStrikes = [];
    if (Array.isArray(data.pendingStrikes)) {
      for (let i = 0; i < data.pendingStrikes.length; i++) {
        const raw = data.pendingStrikes[i] as Partial<DoomsdayPendingStrike> | null;
        if (!raw || typeof raw.x !== 'number' || typeof raw.z !== 'number') continue;
        this.pendingStrikes.push({
          id: typeof raw.id === 'number' ? raw.id : this.nextStrikeId++,
          team: typeof raw.team === 'number' ? raw.team : 0,
          launcherId: typeof raw.launcherId === 'number' ? raw.launcherId : 0,
          x: raw.x,
          z: raw.z,
          delayRemaining:
            typeof raw.delayRemaining === 'number' && Number.isFinite(raw.delayRemaining)
              ? Math.max(0, raw.delayRemaining)
              : 0,
          totalDelay:
            typeof raw.totalDelay === 'number' && Number.isFinite(raw.totalDelay)
              ? Math.max(0.1, raw.totalDelay)
              : this.getStrikeWindupSec(),
          launchedAtSec: typeof raw.launchedAtSec === 'number' ? raw.launchedAtSec : 0,
        });
      }
    }

    this.announcements = [];
    if (Array.isArray(data.announcements)) {
      for (let i = 0; i < data.announcements.length; i++) {
        const raw = data.announcements[i] as Partial<InternalAnnouncement> | null;
        if (!raw || typeof raw.kind !== 'string') continue;
        const team = typeof raw.team === 'number' ? raw.team : typeof raw.teamId === 'number' ? raw.teamId : 0;
        const faction = typeof raw.faction === 'string' ? raw.faction : 'ironbloom';
        const windupSec =
          typeof raw.windupSec === 'number' && Number.isFinite(raw.windupSec) ? raw.windupSec : undefined;
        const derived = describeDoomsdayAnnouncement(this.sim, raw.kind, team, faction, raw.stage, windupSec);
        this.announcements.push({
          seq: typeof raw.seq === 'number' ? raw.seq : this.nextAnnouncementSeq++,
          kind: raw.kind,
          team,
          teamId: team,
          faction,
          buildingId: typeof raw.buildingId === 'number' ? raw.buildingId : null,
          ...(raw.stage !== undefined ? { stage: raw.stage } : {}),
          ...(windupSec !== undefined ? { windupSec } : {}),
          time: typeof raw.time === 'number' ? raw.time : 0,
          label: typeof raw.label === 'string' && raw.label ? raw.label : derived.label,
          rawX: typeof raw.rawX === 'number' ? raw.rawX : null,
          rawZ: typeof raw.rawZ === 'number' ? raw.rawZ : null,
        });
      }
    }

    this._restoreSeenWonders(data.seenWonders);

    this._lastNetSignature = '';
    this.markNetDirty();
    return true;
  }

  packNet(): Record<string, unknown> | null {
    return packActiveModeState(this.active, this.config, {
      elapsedSec: round2(this.elapsedSec),
      nextStrikeId: this.nextStrikeId,
      nextAnnouncementSeq: this.nextAnnouncementSeq,
      launchers: Array.from(this.launchers.values()).map((l) => [
        l.buildingId,
        l.team,
        round2(l.cooldownRemaining),
        round2(l.fullCooldown),
        l.builtAnnounced ? 1 : 0,
        l.readyAnnounced ? 1 : 0,
      ]),
      pendingStrikes: this.pendingStrikes.map((s) => [
        s.id,
        s.team,
        s.launcherId,
        round2(s.x),
        round2(s.z),
        round2(s.delayRemaining),
        round2(s.totalDelay),
        round2(s.launchedAtSec),
      ]),
      announcements: this.announcements.map((a) => [
        a.seq,
        a.kind,
        a.teamId,
        a.faction,
        a.buildingId,
        a.stage ?? null,
        round2(a.time),
        '',
        a.rawX !== null ? round2(a.rawX) : null,
        a.rawZ !== null ? round2(a.rawZ) : null,
        a.windupSec !== undefined ? round2(a.windupSec) : null,
      ]),
      seenWonders: Array.from(this.seenWonders.entries()),
    });
  }

  applyNet(data: Record<string, unknown> | null | undefined): boolean {
    if (!isPlainRecord(data)) return false;
    this.publicTelemetry = this.sim.isNetClient ? (data.publicTelemetry as typeof this.publicTelemetry) : undefined;
    this.active = resolveModeActiveFlag(data, this.sim.gameMode, 'superweapon_race');
    if (data.config && typeof data.config === 'object') {
      this.config = normalizeSuperweaponRaceConfig(data.config as Partial<SuperweaponRaceConfig>);
    }
    if (typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec)) {
      this.elapsedSec = Math.max(0, data.elapsedSec);
    }
    if (typeof data.nextStrikeId === 'number' && Number.isFinite(data.nextStrikeId)) {
      this.nextStrikeId = Math.max(1, Math.round(data.nextStrikeId));
    }
    if (typeof data.nextAnnouncementSeq === 'number' && Number.isFinite(data.nextAnnouncementSeq)) {
      this.nextAnnouncementSeq = Math.max(1, Math.round(data.nextAnnouncementSeq));
    }
    if (Array.isArray(data.launchers)) {
      this.launchers.clear();
      for (let i = 0; i < data.launchers.length; i++) {
        const row = data.launchers[i] as unknown[];
        if (!Array.isArray(row) || typeof row[0] !== 'number') continue;
        this.launchers.set(row[0], {
          buildingId: row[0],
          team: Number(row[1]) || 0,
          cooldownRemaining: Math.max(0, Number(row[2]) || 0),
          fullCooldown: Math.max(1, Number(row[3]) || this.config.catalystCooldownSec),
          builtAnnounced: Boolean(row[4]),
          readyAnnounced: Boolean(row[5]),
        });
      }
    }
    if (Array.isArray(data.pendingStrikes)) {
      this.pendingStrikes = [];
      for (let i = 0; i < data.pendingStrikes.length; i++) {
        const row = data.pendingStrikes[i] as unknown[];
        if (!Array.isArray(row) || typeof row[0] !== 'number') continue;
        this.pendingStrikes.push({
          id: row[0],
          team: Number(row[1]) || 0,
          launcherId: Number(row[2]) || 0,
          x: Number(row[3]) || 0,
          z: Number(row[4]) || 0,
          delayRemaining: Math.max(0, Number(row[5]) || 0),
          totalDelay: Math.max(0.1, Number(row[6]) || this.getStrikeWindupSec()),
          launchedAtSec: Number(row[7]) || 0,
        });
      }
    }
    if (Array.isArray(data.announcements)) {
      this.announcements = [];
      for (let i = 0; i < data.announcements.length; i++) {
        const row = data.announcements[i] as unknown[];
        if (!Array.isArray(row) || typeof row[1] !== 'string') continue;
        const kind = row[1] as DoomsdayAnnouncementKind;
        const team = Number(row[2]) || 0;
        const faction = typeof row[3] === 'string' ? row[3] : 'ironbloom';
        const stage = typeof row[5] === 'number' ? row[5] : undefined;
        const windupSec =
          typeof row[10] === 'number' && Number.isFinite(row[10])
            ? row[10]
            : kind === 'doomsday_launch'
              ? this.getStrikeWindupSec()
              : undefined;
        const derived = describeDoomsdayAnnouncement(this.sim, kind, team, faction, stage, windupSec);
        const wireLabel = typeof row[7] === 'string' && row[7] ? row[7] : derived.label;
        this.announcements.push({
          seq: Number(row[0]) || 1,
          kind,
          team,
          teamId: team,
          faction,
          buildingId: typeof row[4] === 'number' ? row[4] : null,
          ...(stage !== undefined ? { stage } : {}),
          ...(windupSec !== undefined ? { windupSec } : {}),
          time: Number(row[6]) || 0,
          label: wireLabel,
          rawX: typeof row[8] === 'number' ? row[8] : null,
          rawZ: typeof row[9] === 'number' ? row[9] : null,
        });
      }
    }
    if (Array.isArray(data.seenWonders)) {
      this._restoreSeenWonders(data.seenWonders);
    }
    this.bootstrapped = true;
    this._lastNetSignature = '';
    this._netVer++;
    return true;
  }
}
