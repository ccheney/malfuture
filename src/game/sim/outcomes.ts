import { resolveElimination } from './victory.js';
import { BUILDINGS, UNITS, normalizeSiegeConfig, getSiegeTargetWaves } from '../config.js';
import type { Simulation } from '../simulation.js';
import type { SimTeamState } from './stateTypes.js';

const CORE_PROD_TYPES = new Set(['yard', 'droidbay', 'factory', 'helipad', 'superweapon']);

export function _scuttleDefeatedTeam(this: Simulation, team: number): void {
  const ts = this.teams[team];
  if (!ts) return;
  if (ts.queues) {
    ts.queues.building.length = 0;
    ts.queues.droid.length = 0;
    ts.queues.vehicle.length = 0;
    ts.queues.research.length = 0;
  }
  ts.readyBuilding = null;
  ts.readyBuildingFree = false;
  for (let i = 0; i < this.buildings.length; i++) {
    const b = this.buildings[i];
    if (!b || b.team !== team) continue;
    b.packing = false;
    b.packProgress = 0;
    b.repairing = false;
    b.poweredOff = true;
  }
}

export function surrenderTeam(this: Simulation, team: number): boolean {
  const ts = this.teams[team];
  if (!ts || ts.defeated || this.gameOver) return false;
  ts.surrendered = true;
  ts.defeated = true;
  this._scuttleDefeatedTeam(team);
  this._checkVictory();
  return true;
}

export function _tallyVictoryAssets(
  this: Simulation,
  teamCount: number
): {
  essentialCount: Int32Array;
  allBuildingsCount: Int32Array;
  coreProdCount: Int32Array;
  totalUnits: Int32Array;
  mcvCount: Int32Array;
  yardCount: Int32Array;
  combatUnits: Int32Array;
  capable: Uint8Array;
} {
  if (this._victoryEssential.length < teamCount) {
    this._victoryAllBuildings = new Int32Array(teamCount);
    this._victoryEssential = new Int32Array(teamCount);
    this._victoryCoreProd = new Int32Array(teamCount);
    this._victoryTotalUnits = new Int32Array(teamCount);
    this._victoryMcv = new Int32Array(teamCount);
    this._victoryYard = new Int32Array(teamCount);
    this._victoryCombatUnits = new Int32Array(teamCount);
    this._victoryCapable = new Uint8Array(teamCount);
    this._victoryAliveTeams = new Uint32Array(teamCount);
  }
  const essentialCount = this._victoryEssential;
  const allBuildingsCount = this._victoryAllBuildings;
  allBuildingsCount.fill(0, 0, teamCount);
  const coreProdCount = this._victoryCoreProd;
  const totalUnits = this._victoryTotalUnits;
  const mcvCount = this._victoryMcv;
  const yardCount = this._victoryYard;
  const combatUnits = this._victoryCombatUnits;
  const capable = this._victoryCapable;
  essentialCount.fill(0, 0, teamCount);
  coreProdCount.fill(0, 0, teamCount);
  totalUnits.fill(0, 0, teamCount);
  mcvCount.fill(0, 0, teamCount);
  yardCount.fill(0, 0, teamCount);
  combatUnits.fill(0, 0, teamCount);
  capable.fill(0, 0, teamCount);

  for (let i = 0; i < this.buildings.length; i++) {
    const b = this.buildings[i];
    if (!b || b.hp <= 0 || b.team < 0 || b.team >= teamCount) continue;
    allBuildingsCount[b.team]++;
    if (b.type === 'yard') yardCount[b.team]++;
    const def = BUILDINGS[b.type];
    if (!def || def.nonEssentialForVictory) continue;
    essentialCount[b.team]++;
    if (CORE_PROD_TYPES.has(b.type)) coreProdCount[b.team]++;
  }
  for (let i = 0; i < this.units.length; i++) {
    const u = this.units[i];
    if (!u || u.hp <= 0 || u.team < 0 || u.team >= teamCount) continue;
    totalUnits[u.team]++;
    if (u.type === 'mcv' || UNITS[u.type]?.isMcv) mcvCount[u.team]++;
    else if (u.type === 'dropship') combatUnits[u.team] += u.passengerCount ?? 0;
    else if (u.type !== 'harvester' && u.type !== 'salvager' && !u.isSalvager) combatUnits[u.team]++;
  }
  return {
    essentialCount,
    allBuildingsCount,
    coreProdCount,
    totalUnits,
    mcvCount,
    yardCount,
    combatUnits,
    capable,
  };
}

export function _isTeamOutOfAssets(
  this: Simulation,
  teamIndex: number,
  essentialCount: Int32Array,
  mcvCount: Int32Array,
  totalUnits: Int32Array,
  combatUnits: Int32Array
): boolean {
  return (
    essentialCount[teamIndex] === 0 &&
    mcvCount[teamIndex] === 0 &&
    (totalUnits[teamIndex] === 0 || combatUnits[teamIndex] === 0 || (this.stats[teamIndex]?.buildingsBuilt || 0) > 0)
  );
}

export function _resolveTeamVictoryOutcome(
  this: Simulation,
  winTeamObj: SimTeamState | null,
  reason: string,
  teamCount: number,
  lt: number
): void {
  this.gameOver = true;
  this.victoryReason = reason;
  if (!winTeamObj) {
    this.winningTeam = -1;
    this.winningAlliance = -1;
    this.winner = -1;
    return;
  }
  this.winningTeam = winTeamObj.id;
  this.winningAlliance = winTeamObj.allianceTeam ?? winTeamObj.id + 1;
  this.winner =
    lt >= 0 && this.isAllyTeam(lt, winTeamObj.id) ? lt : teamCount === 2 ? winTeamObj.id : this.winningAlliance;
}

export function _forEachTeamDefeatCheck(
  this: Simulation,
  teamCount: number,
  checkDefeat: (t: number, ts: SimTeamState, wasDefeated: boolean) => void
): void {
  for (let t = 0; t < teamCount; t++) {
    const ts = this.teams[t];
    if (!ts) continue;
    const wasDefeated = Boolean(ts.defeated);
    if (ts.surrendered) {
      ts.defeated = true;
    } else {
      checkDefeat(t, ts, wasDefeated);
    }
    if (ts.defeated && !wasDefeated) {
      this._scuttleDefeatedTeam(t);
    }
  }
}

export function _checkVictory(this: Simulation): void {
  if (this.gameOver) return;
  if (this.campaignRuntime) {
    if (this.campaignRuntime.applyOutcomeToSimulation(this)) return;
    if (this.campaignRuntime.suppressesCompetingEnding('elimination')) return;
  }
  if (this.gameMode === 'siege_protocol') {
    this._checkSiegeProtocolVictory();
    return;
  }
  if (this.gameMode === 'monolith_siege') {
    this._checkMonolithSiegeVictory();
    return;
  }
  if (this.gameMode === 'tactical_gauntlet') {
    this._checkTacticalGauntletVictory();
    return;
  }
  const teamCount = this.teams.length;
  const { essentialCount, coreProdCount, totalUnits, mcvCount, yardCount, combatUnits, capable } =
    this._tallyVictoryAssets(teamCount);

  for (let t = 0; t < teamCount; t++) {
    if (this.teams[t] && !this.teams[t].defeated) {
      if (coreProdCount[t] > 0 || mcvCount[t] > 0 || combatUnits[t] > 0) capable[t] = 1;
    }
  }

  const suddenDeathMcv = this.gameMode === 'nomadic_mcv' && Boolean(this.nomadic?.isSuddenDeathMcvEnabled());
  let anyNewSuddenDeath = false;

  this._forEachTeamDefeatCheck(teamCount, (t, ts, wasDefeated) => {
    if (suddenDeathMcv && yardCount[t] === 0 && mcvCount[t] === 0) {
      ts.defeated = true;
      if (!wasDefeated) {
        anyNewSuddenDeath = true;
        this.nomadic?.markTeamSuddenDeathEliminated?.(t);
      }
    } else if (this._isTeamOutOfAssets(t, essentialCount, mcvCount, totalUnits, combatUnits)) {
      ts.defeated = true;
    } else if (
      coreProdCount[t] === 0 &&
      mcvCount[t] === 0 &&
      combatUnits[t] === 0 &&
      (this.stats[t]?.buildingsBuilt || 0) > 0
    ) {
      let enemyCapable = false;
      for (let o = 0; o < teamCount; o++) {
        if (capable[o] && this.isEnemyTeam(t, o)) {
          enemyCapable = true;
          break;
        }
      }
      if (enemyCapable) ts.defeated = true;
    }
  });

  resolveElimination(this, teamCount);
  if (this.gameOver && anyNewSuddenDeath && !this.victoryReason) {
    this.victoryReason = 'sudden_death_mcv';
  }
}

export function continueSiegeEndless(this: Simulation): boolean {
  if (this.gameMode !== 'siege_protocol' || !this.waveSurvival) return false;
  return Boolean(this.waveSurvival.continueEndless?.());
}

export function _checkSiegeProtocolVictory(this: Simulation): void {
  if (this.gameOver) return;
  const teamCount = this.teams.length;
  const { essentialCount, allBuildingsCount, mcvCount } = this._tallyVictoryAssets(teamCount);

  const cfg = this.siegeConfig || normalizeSiegeConfig(null);
  const defeatRule = cfg.defeatRule;

  this._forEachTeamDefeatCheck(teamCount, (t, ts) => {
    if (ts.isWaveDirector) {
      // Wave Director never auto-defeats for 0 buildings or 0 units during wave lulls.
    } else if (defeatRule === 'all_buildings') {
      if (allBuildingsCount[t] === 0 && mcvCount[t] === 0) {
        ts.defeated = true;
      }
    } else if (essentialCount[t] === 0 && mcvCount[t] === 0) {
      ts.defeated = true;
    }
  });

  const lt = this.localTeam ?? 0;
  let defenderCount = 0;
  let firstAliveDefender: SimTeamState | null = null;
  let directorTeam: SimTeamState | null = null;
  for (let t = 0; t < teamCount; t++) {
    const ts = this.teams[t];
    if (!ts) continue;
    if (ts.isWaveDirector) {
      if (!directorTeam) directorTeam = ts;
      continue;
    }
    defenderCount++;
    if (!ts.defeated && !firstAliveDefender) {
      firstAliveDefender = ts;
    }
  }

  if (defenderCount > 0 && !firstAliveDefender) {
    this.gameOver = true;
    this.victoryReason = 'siege_defeat';
    if (directorTeam) {
      this.winningTeam = directorTeam.id;
      this.winningAlliance = directorTeam.allianceTeam ?? directorTeam.id + 1;
      this.winner = teamCount === 2 ? directorTeam.id : this.winningAlliance;
    } else {
      this.winningTeam = -1;
      this.winningAlliance = -1;
      this.winner = -1;
    }
    return;
  }

  const targetWaves = getSiegeTargetWaves(cfg.variant);
  if (targetWaves === null || !firstAliveDefender) return;

  let wonderWinnerTeam: number | null = null;
  for (let i = 0; i < this.buildings.length; i++) {
    const b = this.buildings[i];
    if (!b || b.type !== 'wonder' || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
    const owner = this.teams[b.team];
    if (!owner || owner.isWaveDirector || owner.defeated) continue;
    const stage = this.strategy?.wonderStages?.[b.id] ?? b.wonderStage ?? 1;
    if (stage >= 3) {
      wonderWinnerTeam = b.team;
      break;
    }
  }

  const ws = this.waveSurvival;
  const wsSnap = typeof ws?.getSnapshot === 'function' ? ws.getSnapshot() : null;
  const wavesCleared = ws?.ledger?.wavesCleared ?? ws?.wavesCleared ?? wsSnap?.ledger?.wavesCleared ?? 0;
  const finalWaveCleared = Boolean(ws?.finalWaveCleared) || wavesCleared >= targetWaves;

  if (wonderWinnerTeam !== null || finalWaveCleared) {
    const winTeamObj =
      (wonderWinnerTeam !== null ? this.teams[wonderWinnerTeam] : null) ||
      (lt >= 0 && this.teams[lt] && !this.teams[lt].isWaveDirector && !this.teams[lt].defeated
        ? this.teams[lt]
        : firstAliveDefender);
    this._resolveTeamVictoryOutcome(
      winTeamObj,
      wonderWinnerTeam !== null ? 'wonder_ascendance' : 'siege_holdout',
      teamCount,
      lt
    );
  }
}

export function _checkMonolithSiegeVictory(this: Simulation): void {
  if (this.gameOver) return;
  const teamCount = this.teams.length;
  const { essentialCount, totalUnits, mcvCount, combatUnits } = this._tallyVictoryAssets(teamCount);

  this._forEachTeamDefeatCheck(teamCount, (t, ts) => {
    if (ts.siegeRole === 'defender') {
      if (essentialCount[t] === 0 && mcvCount[t] === 0) {
        ts.defeated = true;
      }
    } else if (this._isTeamOutOfAssets(t, essentialCount, mcvCount, totalUnits, combatUnits)) {
      ts.defeated = true;
    }
  });

  const lt = this.localTeam ?? 0;
  let defenderCount = 0;
  let firstAliveDefender: SimTeamState | null = null;
  let firstDefender: SimTeamState | null = null;
  let attackerCount = 0;
  let firstAliveAttacker: SimTeamState | null = null;
  let firstAttacker: SimTeamState | null = null;

  for (let t = 0; t < teamCount; t++) {
    const ts = this.teams[t];
    if (!ts) continue;
    if (ts.siegeRole === 'defender') {
      defenderCount++;
      if (!firstDefender) firstDefender = ts;
      if (!ts.defeated && !firstAliveDefender) firstAliveDefender = ts;
    } else {
      attackerCount++;
      if (!firstAttacker) firstAttacker = ts;
      if (!ts.defeated && !firstAliveAttacker) firstAliveAttacker = ts;
    }
  }

  const resolveOutcome = (winTeamObj: SimTeamState | null, reason: string): void => {
    this._resolveTeamVictoryOutcome(winTeamObj, reason, teamCount, lt);
  };

  // 1. All Defenders defeated -> Attacker victory (Citadel falls)
  if (defenderCount > 0 && !firstAliveDefender) {
    const localAttacker =
      lt >= 0 && this.teams[lt]?.siegeRole === 'attacker' && !this.teams[lt]?.defeated ? this.teams[lt] : null;
    resolveOutcome(localAttacker || firstAliveAttacker || firstAttacker, 'citadel_fallen');
    return;
  }

  // 2. All Attackers eliminated -> Defender victory
  if (attackerCount > 0 && !firstAliveAttacker) {
    const localDefender =
      lt >= 0 && this.teams[lt]?.siegeRole === 'defender' && !this.teams[lt]?.defeated ? this.teams[lt] : null;
    resolveOutcome(localDefender || firstAliveDefender || firstDefender, 'attackers_eliminated');
    return;
  }

  // 3. Orbital Relief Siege Clock reaches 0:00 -> Defender victory
  if (this.monolithSiege?.isReliefArrived() && firstAliveDefender) {
    const localDefender =
      lt >= 0 && this.teams[lt]?.siegeRole === 'defender' && !this.teams[lt]?.defeated ? this.teams[lt] : null;
    resolveOutcome(localDefender || firstAliveDefender, 'orbital_relief');
  }
}

export function _checkTacticalGauntletVictory(this: Simulation): void {
  if (this.gameOver || !this.tacticalGauntlet) return;
  this.tacticalGauntlet.evaluateObjectivesAndCheckpoints();
  const playerTeams = this.tacticalGauntlet.playerTeams;
  const hostileTeams = this.tacticalGauntlet.hostileTeams;
  const summary = this.tacticalGauntlet.getObjectiveSummary();
  const lt = this.localTeam ?? 0;

  const allPlayersSurrendered = playerTeams.length > 0 && playerTeams.every((t) => Boolean(this.teams[t]?.surrendered));

  if (!allPlayersSurrendered && summary.allPrimaryComplete) {
    this.tacticalGauntlet.lockVictoryOutcome();
    this.gameOver = true;
    this.victoryReason = 'gauntlet_victory';
    const winTeam = lt >= 0 && this.tacticalGauntlet.isPlayerTeam(lt) ? lt : (playerTeams[0] ?? 0);
    const winObj = this.teams[winTeam];
    this.winningTeam = winTeam;
    this.winningAlliance = winObj?.allianceTeam ?? winTeam + 1;
    this.winner =
      lt >= 0 && this.isAllyTeam(lt, winTeam) ? lt : this.teams.length === 2 ? winTeam : this.winningAlliance;
    return;
  }

  const aliveSquad = this.tacticalGauntlet.countAlivePlayerSquadUnits();
  const pendingDrops = this.tacticalGauntlet.getPendingSkydropCount();
  if (allPlayersSurrendered || (playerTeams.length > 0 && aliveSquad === 0 && pendingDrops === 0)) {
    for (let i = 0; i < playerTeams.length; i++) {
      const t = playerTeams[i];
      const ts = this.teams[t];
      if (ts && !ts.defeated) {
        ts.defeated = true;
        this._scuttleDefeatedTeam(t);
      }
    }
    this.tacticalGauntlet.lockDefeatOutcome();
    this.gameOver = true;
    this.victoryReason = 'gauntlet_defeat';
    const hostTeam = hostileTeams[0] ?? -1;
    const hostObj = hostTeam >= 0 ? this.teams[hostTeam] : null;
    this.winningTeam = hostObj ? hostObj.id : -1;
    this.winningAlliance = hostObj ? (hostObj.allianceTeam ?? hostObj.id + 1) : -1;
    this.winner = hostObj ? (this.teams.length === 2 ? hostObj.id : this.winningAlliance) : -1;
  }
}
