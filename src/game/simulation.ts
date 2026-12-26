import { createPathRequests, beginNavigationTick } from './sim/pathRequests.js';
import { updateUpkeep } from './sim/upkeep.js';
import { SIM_DT, AI_DIFFICULTIES } from './config.js';
import { updateCrystalSim, type CrystalSimLike } from './crystalSim.js';
import { AIController } from './ai.js';
import { stepStructuralDebris } from './sim/structuralDebris.js';
import { MAX_EFFECTS, propsAndCratersMethods } from './sim/propsAndCraters.js';
import { effectAudio } from './sim/effectAudio.js';
import { cityAmbientMethods } from './sim/cityAmbient.js';
import { environmentAndFogMethods } from './sim/environmentAndFog.js';
import {
  computeTeamFacilityCaps,
  economyMethods,
  getFacilitySlotInfo,
  type FacilitySlotInfo,
  type FacilityType,
  type TeamFacilityCaps,
} from './sim/economy.js';
import { placementMethods } from './sim/placement.js';
import { productionMethods } from './sim/production.js';
import { buildingsAndPowersMethods } from './sim/buildingsAndPowers.js';
import { harvesterMethods } from './sim/harvesters.js';
import { combatMethods } from './sim/combat.js';
import { weaponsAndProjectilesMethods } from './sim/weaponsAndProjectiles.js';
import { repairDronesMethods } from './sim/repairDrones.js';
import { updateLogistics } from './sim/logistics.js';
import { combatDamageMethods } from './sim/combatDamage.js';
import { commandsMethods } from './sim/commands.js';
import { stepAirlifts } from './sim/airlift.js';
import { serializationMethods } from './sim/serialization.js';
import { netCommandsMethods } from './sim/netCommands.js';
import { netSnapshotApplyMethods } from './sim/netSnapshotApply.js';
import { factionMechanicsMethods, stepFactionMechanics, type FactionMechanicsSimLike } from './sim/factionMechanics.js';
import { recordNetEvent } from './sim/netWorldSync.js';
import { snapshotUnitPrevPose, stepDronePrevAndDecay } from './sim/simHelpers.js';
import { handOverStances } from './sim/pursuit.js';
import { stepCampaignMissionRuntime } from './sim/campaignMissionRuntime.js';
import type {
  SimulationState,
  SimTeamState,
  SimTarget,
  SimEffect,
  SimNetEvent,
  SimMap,
  SimAIController,
  SimulationOptions,
} from './sim/stateTypes.js';

import * as outcomes from './sim/outcomes.js';
import { initializeSimulation } from './sim/setup.js';
export type * from './sim/stateTypes.js';
export { HARV_STATE, SALVAGER_STATE } from './sim/harvesters.js';
export {
  COVER_DEFAULT_DAMAGE_MULT,
  WALL_COVER_DAMAGE_MULT,
  coverFieldMultiplierAfterWall,
  getCoverDamageMultiplier,
  getUnitCoverField,
  isInfantryUnit,
  isUnitInCover,
} from './sim/combat.js';
export {
  computeTeamFacilityCaps,
  getFacilitySlotInfo,
  type FacilitySlotInfo,
  type FacilityType,
  type TeamFacilityCaps,
};
export { SAVE_VERSION, validateSavedSnapshot, validateSavedMatchPayload } from './sim/serialization.js';

/** Authoritative 20 Hz simulation. The shell owns sequencing and delegates domain rules. */
export class Simulation {
  pathRequests = createPathRequests();
  constructor(mapOrOptions: SimMap | SimulationOptions = {}, maybeOptions: SimulationOptions | null = null) {
    initializeSimulation.call(this, mapOrOptions, maybeOptions);
  }

  _getToggleableAITeam(teamIndex: number): SimTeamState | null {
    if (this.isNetClient || this.campaignRuntime) return null;
    const ts = this.teams[teamIndex];
    if (!ts || ts.defeated || ts.isWaveDirector) return null;
    if (this.tacticalGauntlet?.active && this.tacticalGauntlet.isHostileTeam(teamIndex)) return null;
    return ts;
  }

  enableAIForTeam(teamIndex: number, difficulty = 'normal'): boolean {
    const ts = this._getToggleableAITeam(teamIndex);
    if (!ts) return false;
    ts.isHuman = false;
    ts.isAI = true;
    ts.difficulty = Object.hasOwn(AI_DIFFICULTIES, difficulty) ? difficulty : 'normal';
    handOverStances(this.units, teamIndex, ts);
    // The team leaves diplomacy: its stances go back to what the lobby set.
    this.strategy?.resetAiStances?.();
    const existing = this.aiControllers.find((c) => c && c.team === teamIndex);
    if (existing) return true;
    const ctrl = new AIController(this, teamIndex, { difficulty: ts.difficulty }) as unknown as SimAIController;
    this.aiControllers.push(ctrl);
    if (!this.ai) this.ai = ctrl;
    return true;
  }

  disableAIForTeam(teamIndex: number): boolean {
    const ts = this._getToggleableAITeam(teamIndex);
    if (!ts) return false;
    ts.isHuman = true;
    ts.isAI = false;
    handOverStances(this.units, teamIndex, ts);
    this.aiControllers = this.aiControllers.filter((c) => !c || c.team !== teamIndex);
    this.ai = this.aiControllers[0] || null;
    return true;
  }

  _recordNetEvent(ev: SimNetEvent | null): void {
    if (this.isNetClient || !ev) return;
    recordNetEvent(this, ev);
  }

  _recordEntityLoss(
    kind: 'unit' | 'building',
    id: number,
    type: string,
    team: number,
    x: number,
    z: number,
    killerTeam: number | null
  ): void {
    const rec = {
      kind,
      id,
      type,
      team,
      x: Math.round((Number(x) || 0) * 10) / 10,
      z: Math.round((Number(z) || 0) * 10) / 10,
      killerTeam: typeof killerTeam === 'number' && Number.isInteger(killerTeam) && killerTeam >= 0 ? killerTeam : null,
      tick: this.tick ?? 0,
    };
    this._recentLosses.push(rec);
    if (this._recentLosses.length > 128) {
      this._recentLosses.shift();
    }
    this._recordNetEvent({
      k: 'loss',
      kind: rec.kind,
      id: rec.id,
      type: rec.type,
      team: rec.team,
      x: rec.x,
      z: rec.z,
      killerTeam: rec.killerTeam,
      tick: rec.tick,
    });
  }

  _rebuildEntityIndexMaps(): void {
    this._strTargetCache.clear();
    this.unitById.clear();
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u) {
        u._activeMicroDrones = 0;
        u._microDronesReturning = false;
        if (u.id != null) this.unitById.set(u.id, u);
      }
    }
    this.buildingById.clear();
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b && b.id != null) this.buildingById.set(b.id, b);
    }
    this.repairDroneById.clear();
    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (d && d.id != null) this.repairDroneById.set(d.id, d);
    }
    this.unitRepairDroneById.clear();
    for (let i = 0; i < this.unitRepairDrones.length; i++) {
      const d = this.unitRepairDrones[i];
      if (d && d.id != null) {
        this.unitRepairDroneById.set(d.id, d);
        if (d.hp > 0 && !d._deadHandled) {
          const owner = this.unitById.get(d.ownerUnitId);
          if (owner) {
            owner._activeMicroDrones = (owner._activeMicroDrones || 0) + 1;
            if (d.phase === 'returning') owner._microDronesReturning = true;
          }
        }
      }
    }
    this.scrapFieldById.clear();
    for (let i = 0; i < this.scrapFields.length; i++) {
      const sf = this.scrapFields[i];
      if (sf && sf.id != null) this.scrapFieldById.set(sf.id, sf);
    }
  }

  _rebuildDiplomacyMatrices(): void {
    this._allyMatrix.fill(0);
    this._enemyMatrix.fill(0);
    const n = Math.min(8, this.teams.length);
    const diploMap = this.strategy?.diplomacy;
    for (let a = 0; a < n; a++) {
      const ta = this.teams[a];
      for (let b = 0; b < n; b++) {
        const idx = (a << 3) | b;
        if (a === b) {
          this._allyMatrix[idx] = 1;
          this._enemyMatrix[idx] = 0;
          continue;
        }
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        const diplo = diploMap?.[key];
        if (diplo) {
          this._allyMatrix[idx] = diplo.stance === 'ally' ? 1 : 0;
          this._enemyMatrix[idx] = diplo.stance === 'war' ? 1 : 0;
        } else {
          const tb = this.teams[b];
          if (ta && tb && ta.allianceTeam !== undefined && tb.allianceTeam !== undefined) {
            const same = ta.allianceTeam === tb.allianceTeam;
            this._allyMatrix[idx] = same ? 1 : 0;
            this._enemyMatrix[idx] = same ? 0 : 1;
          } else {
            this._allyMatrix[idx] = 0;
            this._enemyMatrix[idx] = 1;
          }
        }
      }
    }
    this._bldSpatialVer = (this._bldSpatialVer || 0) + 1;
    this.pathfinder?.invalidateReachabilityCache?.();
  }

  _checkTeamRelation(
    teamA: number | null | undefined,
    teamB: number | null | undefined,
    mode: 'enemy' | 'ally'
  ): boolean {
    if (teamA === undefined || teamA === null || teamB === undefined || teamB === null) return false;
    if (teamA < 0 || teamB < 0) return false;
    if (teamA === teamB) return mode === 'ally';
    if (teamA < 8 && teamB < 8) {
      const mat = mode === 'enemy' ? this._enemyMatrix : this._allyMatrix;
      return mat[(teamA << 3) | teamB] === 1;
    }
    const key = teamA < teamB ? `${teamA}:${teamB}` : `${teamB}:${teamA}`;
    const diplo = this.strategy?.diplomacy?.[key];
    if (diplo) {
      return diplo.stance === (mode === 'enemy' ? 'war' : 'ally');
    }
    const a = this.teams[teamA];
    const b = this.teams[teamB];
    if (a && b && a.allianceTeam !== undefined && b.allianceTeam !== undefined) {
      return mode === 'enemy' ? a.allianceTeam !== b.allianceTeam : a.allianceTeam === b.allianceTeam;
    }
    return mode === 'enemy' ? teamA !== teamB : false;
  }

  isEnemyTeam(teamA: number | null | undefined, teamB: number | null | undefined): boolean {
    return this._checkTeamRelation(teamA, teamB, 'enemy');
  }

  isAllyTeam(teamA: number | null | undefined, teamB: number | null | undefined): boolean {
    return this._checkTeamRelation(teamA, teamB, 'ally');
  }

  pushEffect(fx: SimEffect | null): SimEffect | null {
    if (!fx) return null;
    fx.id = this._fxSeq++;
    if (this.effects.length >= MAX_EFFECTS) {
      let dropIdx = -1;
      for (let i = 0; i < this.effects.length; i++) {
        const e = this.effects[i];
        if (
          e.type === 'muzzle' ||
          e.type === 'impact' ||
          e.type === 'harvest_spark' ||
          e.type === 'repair_spark' ||
          e.type === 'bio_spark' ||
          e.type === 'spore' ||
          e.blastProfile === 'debris_puff'
        ) {
          dropIdx = i;
          break;
        }
      }
      this.effects.splice(dropIdx >= 0 ? dropIdx : 0, 1);
    }
    this.effects.push(fx);
    const sound = effectAudio(fx);
    if (sound) this._queueAudioEvent(sound);
    if (!this.isNetClient && fx.type !== 'muzzle' && fx.type !== 'harvest_spark' && fx.type !== 'impact') {
      this._recordNetEvent({
        k: 'fx',
        fx: {
          type: fx.type,
          team: fx.team,
          blastProfile: fx.blastProfile,
          destruction: fx.destruction,
          finish: fx.finish,
          loadFraction: fx.loadFraction,
          variant:
            fx.destruction === 'harvester' ||
            fx.type === 'voltaic_burst' ||
            fx.type === 'airlift' ||
            fx.type === 'repair_spark'
              ? fx.variant
              : undefined,
          ...(fx.type === 'airlift' ? { tx: fx.tx, ty: fx.ty, tz: fx.tz } : {}),
          toxic: fx.toxic,
          x: Math.round((fx.x || 0) * 10) / 10,
          y: Math.round((fx.y || 0) * 10) / 10,
          z: Math.round((fx.z || 0) * 10) / 10,
          radius: fx.radius,
          height: fx.height,
          big: fx.big,
          shake: fx.shake,
          color: fx.color,
          life: fx.life,
          maxLife: fx.maxLife,
        },
      });
    }
    return fx;
  }

  _getAlliance(team: number): number {
    return this.teams?.[team]?.allianceTeam ?? team ?? -1;
  }

  _getPooledStringTarget(
    id: string,
    kind: SimTarget['kind'],
    rawId: number | string,
    src: Record<string, unknown>,
    hpVal?: number
  ): SimTarget {
    let cached = this._strTargetCache.get(id) as (SimTarget & Record<string, unknown>) | undefined;
    if (!cached) {
      cached = { ...src, id, _rawId: rawId, kind } as unknown as SimTarget & Record<string, unknown>;
      this._strTargetCache.set(id, cached);
    } else {
      Object.assign(cached, src);
      cached.id = id;
      cached._rawId = rawId;
      cached.kind = kind;
    }
    if (cached.y === undefined) cached.y = 0;
    if (hpVal !== undefined) cached.hp = hpVal;
    else if (cached.hp === undefined) cached.hp = 1;
    return cached;
  }

  findEntityById(id: number | string | null | undefined): SimTarget | null {
    if (id == null) return null;
    if (typeof id === 'string') {
      if (id.startsWith('neutral:')) {
        const rawId = Number(id.slice(8));
        const list = this.caches?.neutralEntities;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const n = list[i];
          if (n && n.id === rawId) {
            return this._getPooledStringTarget(id, 'neutral', n.id, n as unknown as Record<string, unknown>, n.hp);
          }
        }
        return null;
      }
      if (id.startsWith('garrison:')) {
        const rawKey = id.slice(9);
        const list = this.worldMechanics?.garrisons;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const g = list[i];
          if (g && String(g.id) === rawKey && !g.destroyed) {
            return this._getPooledStringTarget(
              id,
              'garrison',
              g.id,
              g as unknown as Record<string, unknown>,
              (g.hp as number) ?? 1
            );
          }
        }
        return null;
      }
      if (id.startsWith('bridge:')) {
        const rawKey = id.slice(7);
        const list = this.worldMechanics?.bridges;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (b && String(b.id) === rawKey && b.state !== 'destroyed') {
            return this._getPooledStringTarget(
              id,
              'bridge',
              b.id,
              b as unknown as Record<string, unknown>,
              (b.hp as number) ?? 1
            );
          }
        }
        return null;
      }
      if (id.startsWith('choke:')) {
        const rawKey = id.slice(6);
        const list = this.worldMechanics?.collapsibleChokes;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          if (c && String(c.id) === rawKey) {
            if (c.state === 'cleared') return null;
            const chokeHp =
              c.state === 'collapsed' ? ((c.debrisHp as number | undefined) ?? 0) : ((c.hp as number | undefined) ?? 1);
            return chokeHp > 0
              ? this._getPooledStringTarget(id, 'choke', c.id, c as unknown as Record<string, unknown>, chokeHp)
              : null;
          }
        }
        return null;
      }
      if (id === 'maglev:train') {
        const tr = this.worldMechanics?.maglev?.train;
        return tr && tr.hp > 0
          ? this._getPooledStringTarget(id, 'maglev', 'train', tr as unknown as Record<string, unknown>, tr.hp)
          : null;
      }
      return null;
    }
    return (
      this.unitById.get(id) ??
      this.buildingById.get(id) ??
      this.repairDroneById.get(id) ??
      this.unitRepairDroneById.get(id) ??
      null
    );
  }

  step(dt = SIM_DT): void {
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? dt : SIM_DT;
    if (this.gameOver) return;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      snapshotUnitPrevPose(u);
      u.hitFlash = Math.max(0, (u.hitFlash || 0) - stepDt * 6);
      u.empTimer = Math.max(0, (u.empTimer || 0) - stepDt);
    }
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p) continue;
      p.prevX = p.x;
      p.prevY = p.y;
      p.prevZ = p.z;
    }
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b) continue;
      b.hitFlash = Math.max(0, (b.hitFlash || 0) - stepDt * 6);
      b.empTimer = Math.max(0, (b.empTimer || 0) - stepDt);
      if (b.buildProgress === undefined) {
        b.buildProgress = b.buildAnim ?? 1.0;
      } else {
        b.buildAnim = b.buildProgress;
      }
    }

    stepDronePrevAndDecay(this.repairDrones, stepDt, true);
    stepDronePrevAndDecay(this.unitRepairDrones, stepDt, true);

    this.tick++;
    beginNavigationTick(this);
    // A standard step uses the integer tick as its clock. Custom scenario
    // steps and deliberately shifted clocks keep their explicit offset.
    this.time = stepDt === SIM_DT && this.time === (this.tick - 1) * SIM_DT ? this.tick * SIM_DT : this.time + stepDt;
    for (let t = 0; t < this.teams.length; t++) {
      if (this.teams[t]) this.teams[t].alloyDrain = 0;
    }
    this._updateEnvironment(stepDt);

    // Tick commander power cooldowns and active recon zones
    for (let t = 0; t < this.teams.length; t++) {
      const cds = this.teams[t].powerCooldowns;
      cds.recon_sweep = Math.max(0, cds.recon_sweep - stepDt);
      cds.emp_shockwave = Math.max(0, (cds.emp_shockwave || 0) - stepDt);
      cds.catalyst_strike = Math.max(0, cds.catalyst_strike - stepDt);
    }
    for (let i = this.reconZones.length - 1; i >= 0; i--) {
      this.reconZones[i].life -= stepDt;
      if (this.reconZones[i].life <= 0) {
        this.reconZones.splice(i, 1);
      }
    }
    this._decayVisionReveals(stepDt);

    const cinLocked = this.isCinematicLocked();
    this.campaignRuntime?.enforceSuppressionOnSim(this);

    if (!cinLocked) {
      this._rebuildUnitSpatialGrid();
      this._updateOrbitalSatellite(stepDt);
      this._updateSalvageAndAlloy(stepDt);
      updateUpkeep(this, stepDt);
      this._updateProduction(stepDt);
      this._updateBuildings(stepDt);

      for (let i = 0; i < this.aiControllers.length; i++) {
        this.aiControllers[i].update(stepDt);
      }

      this._updateUnits(stepDt);
      stepAirlifts(this, stepDt);
      this._updateProjectiles(stepDt);
      this._updateActiveSwarms(stepDt);
      this._updateRepairDrones(stepDt);
      this._updateUnitRepairDrones(stepDt);
      this._ensureCrystalObstructGrid();
      updateCrystalSim(this as unknown as CrystalSimLike, stepDt);
      this.legends.update(stepDt);
      this.relics?.update(stepDt);
      this.caches?.update(stepDt);
      this.worldMechanics?.update(stepDt);
    }

    stepStructuralDebris(this);
    this._updateCollapsingProps(stepDt);
    this._ensureCrystalObstructGrid();
    this.disasters?.update(stepDt);

    if (!cinLocked) {
      this.sleepers?.update(stepDt);
      this.hazards?.update(stepDt);
      this.strategy?.update(stepDt);
      stepFactionMechanics(this as unknown as FactionMechanicsSimLike, stepDt);
      this.monolithSiege?.update(stepDt);
      this.waveSurvival?.update?.(stepDt);
      this.nomadic?.update(stepDt);
      this.doomsday?.update(stepDt);
      this.tacticalGauntlet?.update(stepDt);
    }

    this._cleanupDead();
    this._ensureCrystalObstructGrid();
    this._updateVisualQueues(stepDt);
    this._updateAlertPings(stepDt);

    if (this.tick % 2 === 0 || this.tick === 1) {
      this._updateFog();
    }
    if (!cinLocked) updateLogistics(this, stepDt);
    if (this.tick % 10 === 0) {
      this._checkLocalAlerts();
    }

    if (!globalThis.__MALFUTURE_NO_CAMPAIGN__ && this.campaignRuntime) {
      stepCampaignMissionRuntime(this, stepDt);
      this.campaignRuntime.stepFromSimulation(this, stepDt, cinLocked);
    }
    this._checkVictory();
  }

  /** Whether an active cataclysm cinematic locks tactical input and AI/unit simulation. */
  isCinematicLocked(): boolean {
    return Boolean(this.disasters?.isCinematicLocked?.());
  }

  _cleanupDead(): void {
    let buildingsRemoved = false;
    for (let i = this.buildings.length - 1; i >= 0; i--) {
      if (this.buildings[i].hp <= 0) {
        const b = this.buildings[i];
        if (!b._deadHandled) this.killBuilding(b);
        this.buildings.splice(i, 1);
        this.buildingById.delete(b.id);
        buildingsRemoved = true;
      }
    }
    if (buildingsRemoved) {
      this._bldSpatialVer++;
      this._influenceVersion = (this._influenceVersion || 0) + 1;
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
      this._updateWallConnections();
      this.recalculateEconomy();
    }

    for (let i = this.units.length - 1; i >= 0; i--) {
      if (this.units[i].hp <= 0) {
        const u = this.units[i];
        if (!u._deadHandled) this.killUnit(u);
        this.units.splice(i, 1);
        this.unitById.delete(u.id);
      }
    }
  }
  _scuttleDefeatedTeam(team: number): void {
    return outcomes._scuttleDefeatedTeam.call(this, team);
  }
  surrenderTeam(team: number): boolean {
    return outcomes.surrenderTeam.call(this, team);
  }
  _tallyVictoryAssets(teamCount: number): {
    essentialCount: Int32Array;
    allBuildingsCount: Int32Array;
    coreProdCount: Int32Array;
    totalUnits: Int32Array;
    mcvCount: Int32Array;
    yardCount: Int32Array;
    combatUnits: Int32Array;
    capable: Uint8Array;
  } {
    return outcomes._tallyVictoryAssets.call(this, teamCount);
  }
  _isTeamOutOfAssets(
    teamIndex: number,
    essentialCount: Int32Array,
    mcvCount: Int32Array,
    totalUnits: Int32Array,
    combatUnits: Int32Array
  ): boolean {
    return outcomes._isTeamOutOfAssets.call(this, teamIndex, essentialCount, mcvCount, totalUnits, combatUnits);
  }
  _resolveTeamVictoryOutcome(winTeamObj: SimTeamState | null, reason: string, teamCount: number, lt: number): void {
    return outcomes._resolveTeamVictoryOutcome.call(this, winTeamObj, reason, teamCount, lt);
  }
  _forEachTeamDefeatCheck(
    teamCount: number,
    checkDefeat: (t: number, ts: SimTeamState, wasDefeated: boolean) => void
  ): void {
    return outcomes._forEachTeamDefeatCheck.call(this, teamCount, checkDefeat);
  }
  _checkVictory(): void {
    return outcomes._checkVictory.call(this);
  }
  continueSiegeEndless(): boolean {
    return outcomes.continueSiegeEndless.call(this);
  }
  _checkSiegeProtocolVictory(): void {
    return outcomes._checkSiegeProtocolVictory.call(this);
  }
  _checkMonolithSiegeVictory(): void {
    return outcomes._checkMonolithSiegeVictory.call(this);
  }
  _checkTacticalGauntletVictory(): void {
    return outcomes._checkTacticalGauntletVictory.call(this);
  }
}

type PropsAndCratersMethods = typeof propsAndCratersMethods;
type CityAmbientMethods = typeof cityAmbientMethods;
type EnvironmentAndFogMethods = typeof environmentAndFogMethods;
type EconomyMethods = typeof economyMethods;
type PlacementMethods = typeof placementMethods;
type ProductionMethods = typeof productionMethods;
type BuildingsAndPowersMethods = typeof buildingsAndPowersMethods;
type HarvesterMethods = typeof harvesterMethods;
type CombatMethods = typeof combatMethods;
type WeaponsAndProjectilesMethods = typeof weaponsAndProjectilesMethods;
type RepairDronesMethods = typeof repairDronesMethods;
type CombatDamageMethods = typeof combatDamageMethods;
type CommandsMethods = typeof commandsMethods;
type SerializationMethods = typeof serializationMethods;
type NetCommandsMethods = typeof netCommandsMethods;
type NetSnapshotApplyMethods = typeof netSnapshotApplyMethods;
type BoundMethods<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : T[K];
};
type FactionMechanicsMethods = BoundMethods<typeof factionMechanicsMethods>;

export interface Simulation
  extends
    SimulationState,
    PropsAndCratersMethods,
    CityAmbientMethods,
    EnvironmentAndFogMethods,
    EconomyMethods,
    PlacementMethods,
    ProductionMethods,
    BuildingsAndPowersMethods,
    HarvesterMethods,
    CombatMethods,
    WeaponsAndProjectilesMethods,
    RepairDronesMethods,
    CombatDamageMethods,
    CommandsMethods,
    SerializationMethods,
    NetCommandsMethods,
    NetSnapshotApplyMethods,
    FactionMechanicsMethods {}

Object.assign(
  Simulation.prototype,
  propsAndCratersMethods,
  cityAmbientMethods,
  environmentAndFogMethods,
  economyMethods,
  placementMethods,
  productionMethods,
  buildingsAndPowersMethods,
  harvesterMethods,
  combatMethods,
  weaponsAndProjectilesMethods,
  repairDronesMethods,
  combatDamageMethods,
  commandsMethods,
  serializationMethods,
  netCommandsMethods,
  netSnapshotApplyMethods,
  factionMechanicsMethods
);
