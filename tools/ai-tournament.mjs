/**
 * Headless Multi-Seed AI 2.0 Benchmark & Difficulty/Balance Verification Harness.
 *
 * Usage:
 *   bun tools/ai-tournament.mjs                        # Full multi-seed tournament
 *   bun tools/ai-tournament.mjs --quick                # Fast 30s-45s CI / smoke verification
 *   bun tools/ai-tournament.mjs --matches 3 --ticks 7200
 *   bun tools/ai-tournament.mjs --matrix               # 5x5 cross-faction matrix (20 non-mirror pairings)
 *   bun tools/ai-tournament.mjs --matrix --maps rustbasin,caldera --ticks 14400 --workers 4
 *
 * Programmatic API:
 *   import { runTournament, runFactionMatrix } from './ai-tournament.mjs';
 *   const result = await runTournament({ quick: true });
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { MAP_SIZE } from '../src/engine/math.js';
import {
  SIM_DT,
  AI_DIFFICULTIES,
  BUILDINGS,
  UNITS,
  FACTION_ORDER,
} from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { median, runJobsInWorkerPool } from './mirror-balance.mjs';

export const MATRIX_DEFAULT_MAPS = ['rustbasin', 'shattered_causeway', 'caldera', 'blackout_megaplex'];
export const MATRIX_DEFAULT_TICKS = 24000; // 20 minutes @ 20 Hz
export const MATRIX_QUICK_TICKS = 14400; // 12 minutes @ 20 Hz
export const MATRIX_PASS_WIN_RATE_RANGE = [0.45, 0.55];
export const MATRIX_WARN_WIN_RATE_RANGE = [0.35, 0.65];

const MATRIX_WIN_RATE_EPS = 1e-9;
const MATRIX_VICTORY_ALLIANCE_SOURCES = {
  relic_ascendance: (sim) => sim.relics?.ascendance?.alliance,
  wonder_ascendance: (sim) => sim.strategy?.wonderVictory?.alliance,
  sacred_resonator: (sim) => sim.worldMechanics?.sacredVictory?.alliance,
};

const FAIR_DIFFICULTIES = ['easy', 'normal', 'hard', 'brutal'];
const WALL_TYPES = new Set(['wall', 'wallgate', 'wallturret']);
const REQUIRED_MAPS = ['rustbasin', 'sunken_harbor', 'terrace_mesa', 'quadrant_megaplex'];
const FULL_MATCH_TICKS = 14400; // 12 minutes @ 20 Hz
const EARLY_FOG_AUDIT_SEC = 15.0;

const QUICK_SCHEDULE = [
  {
    id: 'q1_brutal_easy_rustbasin',
    mapId: 'rustbasin',
    seed: 1337,
    t0: { faction: 'ironbloom', difficulty: 'brutal' },
    t1: { faction: 'glassbone', difficulty: 'easy' },
    ladderPair: 'brutal_vs_easy',
  },
  {
    id: 'q2_brutal_normal_harbor',
    mapId: 'sunken_harbor',
    seed: 2048,
    t0: { faction: 'aurelia', difficulty: 'brutal' },
    t1: { faction: 'aurelia', difficulty: 'normal' },
    ladderPair: 'brutal_vs_normal',
  },
  {
    id: 'q3_hard_easy_mesa',
    mapId: 'terrace_mesa',
    seed: 3072,
    t0: { faction: 'rustborn', difficulty: 'hard' },
    t1: { faction: 'chitin', difficulty: 'easy' },
    ladderPair: 'hard_vs_easy',
  },
  {
    id: 'q4_brutal_normal_megaplex',
    mapId: 'quadrant_megaplex',
    seed: 4096,
    t0: { faction: 'chitin', difficulty: 'brutal' },
    t1: { faction: 'rustborn', difficulty: 'normal' },
    ladderPair: 'brutal_vs_normal',
  },
  {
    id: 'q5_brutal_hard_rustbasin',
    mapId: 'rustbasin',
    seed: 5120,
    t0: { faction: 'glassbone', difficulty: 'brutal' },
    t1: { faction: 'ironbloom', difficulty: 'hard' },
    ladderPair: null,
  },
];

const FULL_SCHEDULE = [
  ...QUICK_SCHEDULE,
  {
    id: 'f6_brutal_easy_harbor',
    mapId: 'sunken_harbor',
    seed: 6144,
    t0: { faction: 'aurelia', difficulty: 'brutal' },
    t1: { faction: 'rustborn', difficulty: 'easy' },
    ladderPair: 'brutal_vs_easy',
  },
  {
    id: 'f7_brutal_easy_mesa',
    mapId: 'terrace_mesa',
    seed: 7168,
    t0: { faction: 'chitin', difficulty: 'brutal' },
    t1: { faction: 'ironbloom', difficulty: 'easy' },
    ladderPair: 'brutal_vs_easy',
  },
  {
    id: 'f8_brutal_easy_megaplex',
    mapId: 'quadrant_megaplex',
    seed: 8192,
    t0: { faction: 'rustborn', difficulty: 'brutal' },
    t1: { faction: 'aurelia', difficulty: 'easy' },
    ladderPair: 'brutal_vs_easy',
  },
  {
    id: 'f9_brutal_normal_rustbasin',
    mapId: 'rustbasin',
    seed: 9216,
    t0: { faction: 'ironbloom', difficulty: 'brutal' },
    t1: { faction: 'ironbloom', difficulty: 'normal' },
    ladderPair: 'brutal_vs_normal',
  },
  {
    id: 'f10_brutal_normal_mesa',
    mapId: 'terrace_mesa',
    seed: 10240,
    t0: { faction: 'glassbone', difficulty: 'brutal' },
    t1: { faction: 'glassbone', difficulty: 'normal' },
    ladderPair: 'brutal_vs_normal',
  },
  {
    id: 'f11_hard_easy_harbor',
    mapId: 'sunken_harbor',
    seed: 11264,
    t0: { faction: 'ironbloom', difficulty: 'hard' },
    t1: { faction: 'glassbone', difficulty: 'easy' },
    ladderPair: 'hard_vs_easy',
  },
  {
    id: 'f12_brutal_mirror_megaplex',
    mapId: 'quadrant_megaplex',
    seed: 12288,
    t0: { faction: 'aurelia', difficulty: 'brutal' },
    t1: { faction: 'glassbone', difficulty: 'brutal' },
    ladderPair: null,
  },
];

/**
 * Compute an objective composite power score for a team at match end or timeout.
 */
export function computeTeamPowerScore(sim, team) {
  let buildingValue = 0;
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!b || b.team !== team || b.hp <= 0) continue;
    const def = BUILDINGS[b.type];
    buildingValue += (def?.cost || 0) + (def?.alloyCost || 0) * 2;
  }

  let combatArmyValue = 0;
  let harvesterValue = 0;
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!u || u.team !== team || u.hp <= 0) continue;
    const def = UNITS[u.type];
    const val = (def?.cost || 0) + (def?.alloyCost || 0) * 2;
    if (u.type === 'harvester') harvesterValue += val;
    else combatArmyValue += val;
  }

  const st = sim.stats?.[team] || {};
  const relaysOwned = (sim.salvageNodes || []).filter((n) => n && n.owner === team).length;
  const socketedRelics = (sim.relics?.relics || []).filter((r) => r && r.socketTeam === team).length;
  const landmarksOwned = (sim.worldMechanics?.techLandmarks || []).filter((l) => l && l.owner === team).length;
  const researchCount = sim.teams?.[team]?.research?.size || 0;
  const victoryBonus = sim.winner === team ? 50000 : 0;

  return Math.round(
    buildingValue +
      combatArmyValue * 1.5 +
      harvesterValue +
      (st.earned || 0) * 0.25 +
      (st.alloyEarned || 0) * 0.5 +
      (st.kills || 0) * 150 +
      relaysOwned * 800 +
      socketedRelics * 1500 +
      landmarksOwned * 700 +
      researchCount * 500 +
      victoryBonus
  );
}

/**
 * Compute current alive combat army resource value (excluding harvesters).
 */
export function computeArmyValue(sim, team) {
  let total = 0;
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!u || u.team !== team || u.hp <= 0 || u.type === 'harvester') continue;
    const def = UNITS[u.type];
    total += (def?.cost || 0) + (def?.alloyCost || 0) * 2;
  }
  return total;
}

/**
 * Count 2x2 wall waffle blobs for a given team (wall / wallgate / wallturret).
 */
export function countWall2x2Blobs(sim, team) {
  const occupied = new Set();
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!b || b.team !== team || b.hp <= 0 || !WALL_TYPES.has(b.type)) continue;
    occupied.add(b.tz * MAP_SIZE + b.tx);
  }
  let blobs = 0;
  for (const idx of occupied) {
    const tx = idx % MAP_SIZE;
    const tz = (idx - tx) / MAP_SIZE;
    if (tx + 1 >= MAP_SIZE || tz + 1 >= MAP_SIZE) continue;
    if (
      occupied.has(idx + 1) &&
      occupied.has(idx + MAP_SIZE) &&
      occupied.has(idx + MAP_SIZE + 1)
    ) {
      blobs++;
    }
  }
  return blobs;
}

function isTargetNearFriendlyAsset(sim, team, wx, wz) {
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!b || b.team !== team || b.hp <= 0) continue;
    if (Math.hypot(wx - b.x, wz - b.z) <= 28) return true;
  }
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!u || u.team !== team || u.hp <= 0 || u.type !== 'harvester') continue;
    if (Math.hypot(wx - u.x, wz - u.z) <= 18) return true;
  }
  return false;
}

function isTargetNearNeutralObjective(sim, wx, wz) {
  const nearList = (arr, radius) => {
    if (!Array.isArray(arr)) return false;
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (item && Math.hypot(wx - item.x, wz - item.z) <= radius) return true;
    }
    return false;
  };
  return (
    nearList(sim.salvageNodes, 12) ||
    nearList(sim.relics?.relics, 12) ||
    nearList(sim.caches?.caches, 12) ||
    nearList(sim.worldMechanics?.techLandmarks, 12)
  );
}

function getEnemySpawnWorldCoords(sim, team) {
  const coords = [];
  for (let i = 0; i < sim.teams.length; i++) {
    if (i === team || !sim.isEnemyTeam(team, i)) continue;
    const sp = sim.map?.spawns?.[i];
    if (sp && typeof sim.map.tileToWorld === 'function') {
      coords.push(sim.map.tileToWorld(sp.tx, sp.tz));
    }
  }
  return coords;
}

function attachAntiTrickleAudit(sim, matchAudit) {
  const origMove = sim.issueMove.bind(sim);
  const spawnWorlds = sim.teams.map((_, ti) => {
    const sp = sim.map?.spawns?.[ti];
    return sp && typeof sim.map.tileToWorld === 'function'
      ? sim.map.tileToWorld(sp.tx, sp.tz)
      : { x: 0, z: 0 };
  });

  sim.issueMove = (unitIds, wx, wz, options = {}) => {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    if (ids.length >= 1 && ids.length <= 3 && options?.attackMove === true) {
      const u0 = sim.units.find((u) => u && u.id === ids[0] && u.hp > 0);
      if (u0 && sim.teams[u0.team]?.isAI) {
        const team = u0.team;
        const ownSp = spawnWorlds[team];
        const enemySpawns = getEnemySpawnWorldCoords(sim, team);
        const dOwn = Math.hypot(wx - ownSp.x, wz - ownSp.z);
        let minEnemyDist = Infinity;
        for (let i = 0; i < enemySpawns.length; i++) {
          const d = Math.hypot(wx - enemySpawns[i].x, wz - enemySpawns[i].z);
          if (d < minEnemyDist) minEnemyDist = d;
        }
        const towardEnemySpawn = dOwn > 36 && (minEnemyDist <= 44 || minEnemyDist < dOwn);
        if (towardEnemySpawn && !isTargetNearNeutralObjective(sim, wx, wz)) {
          if (isTargetNearFriendlyAsset(sim, team, wx, wz)) {
            matchAudit.outpostDefenseOrders++;
          } else {
            const unitTypes = ids
              .map((id) => sim.units.find((u) => u && u.id === id)?.type || 'unknown');
            matchAudit.trickleViolations.push({
              time: Number(sim.time.toFixed(2)),
              team,
              difficulty: sim.teams[team].difficulty,
              count: ids.length,
              unitTypes,
              x: Number(wx.toFixed(1)),
              z: Number(wz.toFixed(1)),
              minEnemyDist: Number(minEnemyDist.toFixed(1)),
            });
          }
        }
      }
    }
    return origMove(unitIds, wx, wz, options);
  };
}

function inspectControllerPerception(sim, ctrl, fogViolations) {
  const team = ctrl.team;
  const fog = sim.teamFogs?.[team];
  if (!fog) return;

  const knownBuildings = ctrl.perception?.knownEnemyBuildings || ctrl.knownEnemyBuildings;
  const knownUnits = ctrl.perception?.knownEnemyUnits || ctrl.knownEnemyUnits;

  const checkMap = (mapObj, kind) => {
    if (!mapObj || typeof mapObj.entries !== 'function') return;
    for (const [id, rec] of mapObj.entries()) {
      if (!rec || !Number.isFinite(rec.x) || !Number.isFinite(rec.z)) continue;
      if (sim.time === 0) {
        fogViolations.push({
          time: 0,
          team,
          kind,
          entityId: id,
          reason: 'non-empty enemy intel at tick 0',
        });
      } else if (!fog.isWorldExplored(rec.x, rec.z)) {
        fogViolations.push({
          time: Number(sim.time.toFixed(2)),
          team,
          kind,
          entityId: id,
          x: Number(rec.x.toFixed(1)),
          z: Number(rec.z.toFixed(1)),
          reason: 'un-explored enemy position in early perception',
        });
      }
    }
  };

  checkMap(knownBuildings, 'building');
  checkMap(knownUnits, 'unit');
}

function verifyInfluenceMapFinite(ctrl) {
  const imap = ctrl.influenceMap;
  if (!imap) return true;
  const layers = ['threat', 'control', 'vulnerability', 'resource', 'flankCorridor'];
  for (let i = 0; i < layers.length; i++) {
    const arr = imap[layers[i]];
    if (!arr) continue;
    for (let j = 0; j < arr.length; j++) {
      if (!Number.isFinite(arr[j])) return false;
    }
  }
  return true;
}

function runSingleMatch(spec, ticksPerMatch) {
  const wallT0 = Date.now();
  const sim = new Simulation({
    mapId: spec.mapId,
    seed: spec.seed,
    slots: [
      { isHuman: false, faction: spec.t0.faction, difficulty: spec.t0.difficulty, allianceTeam: 1 },
      { isHuman: false, faction: spec.t1.faction, difficulty: spec.t1.difficulty, allianceTeam: 2 },
    ],
  });

  const matchAudit = {
    trickleViolations: [],
    outpostDefenseOrders: 0,
    fogViolations: [],
    multViolations: [],
    influenceMapNaN: false,
  };
  attachAntiTrickleAudit(sim, matchAudit);

  const teamTrackers = [0, 1].map((team) => {
    const ctrl = sim.aiControllers.find((c) => c && c.team === team);
    if (ctrl && ctrl.difficulty !== 'unfair') {
      if (ctrl.incomeMult !== undefined && ctrl.incomeMult !== 1.0) {
        matchAudit.multViolations.push({ team, field: 'incomeMult', value: ctrl.incomeMult });
      }
      if (ctrl.buildRateMult !== undefined && ctrl.buildRateMult !== 1.0) {
        matchAudit.multViolations.push({ team, field: 'buildRateMult', value: ctrl.buildRateMult });
      }
    }
    return {
      team,
      faction: sim.teams[team].faction,
      difficulty: sim.teams[team].difficulty,
      hasWave3AI: Boolean(
        ctrl && (ctrl.perception || ctrl.brain || ctrl.economicSolver || ctrl.squadCommander)
      ),
      peakArmyValue: 0,
      peakRelays: 0,
      peakHarvesters: 0,
      maxWall2x2Blobs: 0,
      techCompletedAt: null,
    };
  });

  // Check t = 0 perception cleanliness
  for (const ctrl of sim.aiControllers) {
    inspectControllerPerception(sim, ctrl, matchAudit.fogViolations);
  }

  for (let tick = 0; tick < ticksPerMatch; tick++) {
    sim.step(SIM_DT);

    if (sim.time < EARLY_FOG_AUDIT_SEC && tick % 10 === 0) {
      for (const ctrl of sim.aiControllers) {
        inspectControllerPerception(sim, ctrl, matchAudit.fogViolations);
      }
    }

    if (tick % 20 === 0 || sim.gameOver) {
      for (let ti = 0; ti < 2; ti++) {
        const tr = teamTrackers[ti];
        const armyVal = computeArmyValue(sim, ti);
        if (armyVal > tr.peakArmyValue) tr.peakArmyValue = armyVal;

        const relays = (sim.salvageNodes || []).filter((n) => n && n.owner === ti).length;
        if (relays > tr.peakRelays) tr.peakRelays = relays;

        let harvCount = 0;
        for (let ui = 0; ui < sim.units.length; ui++) {
          const u = sim.units[ui];
          if (u && u.team === ti && u.hp > 0 && u.type === 'harvester') harvCount++;
        }
        if (harvCount > tr.peakHarvesters) tr.peakHarvesters = harvCount;

        const blobs = countWall2x2Blobs(sim, ti);
        if (blobs > tr.maxWall2x2Blobs) tr.maxWall2x2Blobs = blobs;

        if (tr.techCompletedAt === null) {
          const hasCompletedTech = sim.buildings.some(
            (b) => b && b.team === ti && b.hp > 0 && b.type === 'tech' && (b.buildProgress ?? 1.0) >= 1.0
          );
          if (hasCompletedTech) tr.techCompletedAt = sim.time;
        }
      }

      if (tick % 100 === 0) {
        for (const ctrl of sim.aiControllers) {
          if (!verifyInfluenceMapFinite(ctrl)) matchAudit.influenceMapNaN = true;
        }
      }
    }

    if (sim.gameOver) break;
  }

  const teams = teamTrackers.map((tr) => {
    const ti = tr.team;
    const st = sim.stats[ti] || {};
    const powerScore = computeTeamPowerScore(sim, ti);
    const researchCount = sim.teams[ti]?.research?.size || 0;
    const doctrine = sim.strategy?.doctrines?.[ti] || null;
    return {
      ...tr,
      won: sim.winner === ti,
      defeated: Boolean(sim.teams[ti]?.defeated),
      powerScore,
      buildingsBuilt: st.buildingsBuilt || 0,
      unitsBuilt: st.unitsBuilt || 0,
      kills: st.kills || 0,
      earned: Math.round(st.earned || 0),
      researchCount,
      doctrine,
      techHadTimeForDoctrine: tr.techCompletedAt !== null && sim.time - tr.techCompletedAt >= 5.0,
    };
  });

  return {
    id: spec.id,
    mapId: spec.mapId,
    seed: spec.seed,
    ladderPair: spec.ladderPair,
    ticksRun: sim.tick,
    simTimeSec: Number(sim.time.toFixed(1)),
    elapsedMs: Date.now() - wallT0,
    winner: sim.winner,
    victoryReason: sim.victoryReason || null,
    teams,
    audit: matchAudit,
  };
}

function buildSchedule({ matches, quick }) {
  const base = quick ? QUICK_SCHEDULE : FULL_SCHEDULE;
  if (!Number.isInteger(matches) || matches <= 0) return base;
  const out = [];
  for (let i = 0; i < matches; i++) {
    const template = base[i % base.length];
    const cycle = Math.floor(i / base.length);
    out.push({
      ...template,
      id: cycle === 0 ? template.id : `${template.id}_r${cycle + 1}`,
      seed: template.seed + cycle * 997,
    });
  }
  return out;
}

function aggregateBy(matchResults, keyFn) {
  const map = new Map();
  for (const m of matchResults) {
    for (const t of m.teams) {
      const k = keyFn(t);
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          matches: 0,
          wins: 0,
          scoreLeads: 0,
          totalScore: 0,
          totalBuildings: 0,
          totalPeakArmy: 0,
          totalPeakRelays: 0,
          totalResearch: 0,
          totalHarvesters: 0,
          totalEarned: 0,
          wallBlobs: 0,
          doctrinesChosen: 0,
          techCompletedCount: 0,
        });
      }
      const opp = m.teams[1 - t.team];
      const b = map.get(k);
      b.matches++;
      if (t.won) b.wins++;
      if (t.won || (!m.winner && t.powerScore > opp.powerScore)) b.scoreLeads++;
      b.totalScore += t.powerScore;
      b.totalBuildings += t.buildingsBuilt;
      b.totalPeakArmy += t.peakArmyValue;
      b.totalPeakRelays += t.peakRelays;
      b.totalResearch += t.researchCount;
      b.totalHarvesters += t.peakHarvesters;
      b.totalEarned += t.earned;
      b.wallBlobs += t.maxWall2x2Blobs;
      if (t.doctrine) b.doctrinesChosen++;
      if (t.techHadTimeForDoctrine) b.techCompletedCount++;
    }
  }
  return map;
}

function pad(val, width, rightAlign = false) {
  const s = String(val);
  if (s.length >= width) return s;
  const fill = ' '.repeat(width - s.length);
  return rightAlign ? fill + s : s + fill;
}

function printSummaryTables(result, verbose = true) {
  if (!verbose) return;
  const line = '-'.repeat(98);
  console.log('\n=== MALFUTURE AI 2.0 BENCHMARK & BALANCE REPORT ===');
  console.log(
    `Mode: ${result.quick ? 'quick' : 'full'} | Matches: ${result.matches.length} | Ticks/Match: ${result.ticksPerMatch} | Wall Time: ${(result.elapsedMs / 1000).toFixed(1)}s | Wave3 AI: ${result.hasWave3AI ? 'ACTIVE' : 'LEGACY (pre-Wave3)'}`
  );

  console.log('\n[Match Results]');
  for (const m of result.matches) {
    const [a, b] = m.teams;
    const winStr = m.winner === 0 ? 'T0 WIN' : m.winner === 1 ? 'T1 WIN' : 'TIME  ';
    console.log(
      `  ${pad(m.id, 28)} | ${pad(m.mapId, 17)} | ${winStr} | ` +
        `T0(${a.difficulty}/${a.faction})=${pad(a.powerScore, 6, true)} vs ` +
        `T1(${b.difficulty}/${b.faction})=${pad(b.powerScore, 6, true)} | ` +
        `B:${a.buildingsBuilt}/${b.buildingsBuilt} R:${a.researchCount}/${b.researchCount} Rel:${a.peakRelays}/${b.peakRelays} (${(m.elapsedMs / 1000).toFixed(1)}s)`
    );
  }

  console.log('\n[Difficulty Summary]');
  console.log(line);
  console.log(
    `${pad('Difficulty', 12)} ${pad('Games', 6, true)} ${pad('Win%', 7, true)} ${pad('Lead%', 7, true)} ${pad('AvgScore', 10, true)} ${pad('AvgBldg', 8, true)} ${pad('AvgArmy', 9, true)} ${pad('AvgRelay', 9, true)} ${pad('AvgRes', 7, true)} ${pad('AvgHarv', 8, true)} ${pad('Blobs', 6, true)}`
  );
  console.log(line);
  for (const diff of [...FAIR_DIFFICULTIES, ...(AI_DIFFICULTIES.unfair ? ['unfair'] : [])]) {
    const d = result.difficultyStats[diff];
    if (!d || d.matches === 0) continue;
    const winPct = `${((d.wins / d.matches) * 100).toFixed(0)}%`;
    const leadPct = `${((d.scoreLeads / d.matches) * 100).toFixed(0)}%`;
    console.log(
      `${pad(diff, 12)} ${pad(d.matches, 6, true)} ${pad(winPct, 7, true)} ${pad(leadPct, 7, true)} ` +
        `${pad(Math.round(d.totalScore / d.matches), 10, true)} ` +
        `${pad((d.totalBuildings / d.matches).toFixed(1), 8, true)} ` +
        `${pad(Math.round(d.totalPeakArmy / d.matches), 9, true)} ` +
        `${pad((d.totalPeakRelays / d.matches).toFixed(1), 9, true)} ` +
        `${pad((d.totalResearch / d.matches).toFixed(1), 7, true)} ` +
        `${pad((d.totalHarvesters / d.matches).toFixed(1), 8, true)} ` +
        `${pad(d.wallBlobs, 6, true)}`
    );
  }

  console.log('\n[5-Faction Balance Report]');
  console.log(line);
  console.log(
    `${pad('Faction', 12)} ${pad('Games', 6, true)} ${pad('Win%', 7, true)} ${pad('Lead%', 7, true)} ${pad('AvgScore', 10, true)} ${pad('AvgBldg', 8, true)} ${pad('AvgArmy', 9, true)} ${pad('AvgRelay', 9, true)} ${pad('AvgRes', 7, true)} ${pad('Doctrines', 10, true)}`
  );
  console.log(line);
  for (const faction of FACTION_ORDER) {
    const f = result.factionStats[faction];
    if (!f || f.matches === 0) continue;
    const winPct = `${((f.wins / f.matches) * 100).toFixed(0)}%`;
    const leadPct = `${((f.scoreLeads / f.matches) * 100).toFixed(0)}%`;
    const docStr = `${f.doctrinesChosen}/${f.techCompletedCount}`;
    console.log(
      `${pad(faction, 12)} ${pad(f.matches, 6, true)} ${pad(winPct, 7, true)} ${pad(leadPct, 7, true)} ` +
        `${pad(Math.round(f.totalScore / f.matches), 10, true)} ` +
        `${pad((f.totalBuildings / f.matches).toFixed(1), 8, true)} ` +
        `${pad(Math.round(f.totalPeakArmy / f.matches), 9, true)} ` +
        `${pad((f.totalPeakRelays / f.matches).toFixed(1), 9, true)} ` +
        `${pad((f.totalResearch / f.matches).toFixed(1), 7, true)} ` +
        `${pad(docStr, 10, true)}`
    );
  }
  console.log(line);

  console.log('\n[Invariants & Audits]');
  for (const chk of result.checks) {
    console.log(`  [${chk.status}] ${chk.name}: ${chk.detail}`);
  }
  console.log(
    `\nTOURNAMENT RESULT: ${result.passed ? 'PASS' : 'FAIL'} (${result.failures.length} failure(s))`
  );
}

/**
 * Run the headless multi-seed AI tournament and verify all fairness, anti-trickle,
 * difficulty ladder, and base architect invariants.
 */
export async function runTournament({
  matches = null,
  ticks = null,
  quick = false,
  silent = false,
} = {}) {
  const startMs = Date.now();
  const ticksPerMatch = Number.isInteger(ticks) && ticks > 0 ? ticks : FULL_MATCH_TICKS;
  const schedule = buildSchedule({ matches, quick });

  const checks = [];
  const failures = [];
  const recordCheck = (name, ok, detail, optional = false) => {
    const status = ok ? 'PASS' : optional ? 'INFO' : 'FAIL';
    checks.push({ name, status, ok, optional, detail });
    if (!ok && !optional) failures.push(`${name}: ${detail}`);
  };

  // 1. Config Zero-Cheating Audit + Optional Unfair Check
  const badDiffMults = [];
  for (const diff of FAIR_DIFFICULTIES) {
    const cfg = AI_DIFFICULTIES[diff];
    if (!cfg) {
      badDiffMults.push(`${diff}:missing`);
    } else if (cfg.incomeMult !== 1.0 || cfg.buildRateMult !== 1.0) {
      badDiffMults.push(`${diff}(inc=${cfg.incomeMult},build=${cfg.buildRateMult})`);
    }
  }
  recordCheck(
    'Zero-Cheat Config Multipliers',
    badDiffMults.length === 0,
    badDiffMults.length === 0
      ? 'easy/normal/hard/brutal all strictly 1.0x income & 1.0x build speed'
      : `invalid multipliers: ${badDiffMults.join(', ')}`
  );

  if (AI_DIFFICULTIES.unfair) {
    const u = AI_DIFFICULTIES.unfair;
    recordCheck(
      'Optional Unfair Difficulty',
      u.incomeMult > 1.0,
      `incomeMult=${u.incomeMult}, buildRateMult=${u.buildRateMult}`
    );
  } else {
    recordCheck(
      'Optional Unfair Difficulty',
      true,
      'AI_DIFFICULTIES.unfair not configured (skipped cleanly)'
    );
  }

  // 2. Run all scheduled skirmishes
  const matchResults = [];
  for (const spec of schedule) {
    matchResults.push(runSingleMatch(spec, ticksPerMatch));
  }

  const hasWave3AI = matchResults.some((m) => m.teams.some((t) => t.hasWave3AI));
  const diffMap = aggregateBy(matchResults, (t) => t.difficulty);
  const factionMap = aggregateBy(matchResults, (t) => t.faction);

  // 3. Runtime Zero-Cheating & Anti-Trickle Audits
  const allMultViolations = matchResults.flatMap((m) =>
    m.audit.multViolations.map((v) => `${m.id}:T${v.team}.${v.field}=${v.value}`)
  );
  recordCheck(
    'Zero-Cheat Controller Multipliers',
    allMultViolations.length === 0,
    allMultViolations.length === 0
      ? 'all AI controllers maintained 1.0x income & build rates'
      : allMultViolations.join('; ')
  );

  const allFogViolations = matchResults.flatMap((m) =>
    m.audit.fogViolations.map((v) => `${m.id}:T${v.team}@t=${v.time}(${v.kind}:${v.reason})`)
  );
  recordCheck(
    'Zero-Cheat Early FoW Perception (t < 15s)',
    allFogViolations.length === 0,
    allFogViolations.length === 0
      ? '0 un-explored enemy positions in perception/knownEnemy* at t < 15s'
      : `${allFogViolations.length} violation(s), first: ${allFogViolations[0]}`
  );

  const allTrickles = matchResults.flatMap((m) =>
    m.audit.trickleViolations.map(
      (v) => `${m.id}:T${v.team}@t=${v.time}(${v.count}x ${v.unitTypes.join(',')}->${v.x},${v.z})`
    )
  );
  const totalOutpostDefs = matchResults.reduce((acc, m) => acc + m.audit.outpostDefenseOrders, 0);
  recordCheck(
    'Zero-Trickle Attack Audit',
    allTrickles.length === 0,
    allTrickles.length === 0
      ? `0 offensive 1-3 unit attackMove trickles toward enemy spawns (outpost defense intercepts=${totalOutpostDefs})`
      : `${allTrickles.length} trickle(s), first: ${allTrickles[0]}`
  );

  const totalInfluenceNaN = matchResults.some((m) => m.audit.influenceMapNaN);
  if (hasWave3AI) {
    recordCheck(
      'InfluenceMap Finite Grids',
      !totalInfluenceNaN,
      totalInfluenceNaN ? 'NaN detected in AIInfluenceMap' : 'all 36x36 influence layers finite'
    );
  }

  // 4. Wall Waffle Blob Audit (strict 0 across all matches)
  const totalWallBlobs = matchResults.reduce(
    (acc, m) => acc + m.teams[0].maxWall2x2Blobs + m.teams[1].maxWall2x2Blobs,
    0
  );
  recordCheck(
    'Crisp 1-Tile Perimeter Walls',
    totalWallBlobs === 0,
    totalWallBlobs === 0
      ? '0 2x2 wall waffle blobs across all teams and matches'
      : `detected ${totalWallBlobs} 2x2 wall waffle blob(s)`
  );

  // 5. Difficulty Ladder Check
  const checkLadderPair = (pairKey, label) => {
    const pairMatches = matchResults.filter((m) => m.ladderPair === pairKey);
    if (pairMatches.length === 0) return;
    let hiScore = 0;
    let loScore = 0;
    let hiLeads = 0;
    for (const m of pairMatches) {
      hiScore += m.teams[0].powerScore;
      loScore += m.teams[1].powerScore;
      if (m.teams[0].won || (!m.winner && m.teams[0].powerScore > m.teams[1].powerScore)) {
        hiLeads++;
      }
    }
    const avgHi = Math.round(hiScore / pairMatches.length);
    const avgLo = Math.round(loScore / pairMatches.length);
    const ok = avgHi > avgLo && hiLeads >= Math.ceil(pairMatches.length * 0.5);
    recordCheck(
      `Difficulty Ladder (${label})`,
      ok,
      `${pairMatches.length} match(es): avgScore ${avgHi} vs ${avgLo} (leads=${hiLeads}/${pairMatches.length})`
    );
  };

  checkLadderPair('brutal_vs_easy', 'Brutal vs Easy');
  checkLadderPair('brutal_vs_normal', 'Brutal vs Normal');
  checkLadderPair('hard_vs_easy', 'Hard vs Easy');

  // 6. Base Architect Metrics (Brutal AI)
  const brutalEntries = matchResults.flatMap((m) =>
    m.teams.filter((t) => t.difficulty === 'brutal').map((t) => ({ match: m, team: t }))
  );
  if (brutalEntries.length > 0) {
    const fullLength = ticksPerMatch >= FULL_MATCH_TICKS;
    const minBuildings = fullLength ? 12 : Math.max(3, Math.floor(12 * (ticksPerMatch / FULL_MATCH_TICKS) * 0.6));
    const avgBldg = brutalEntries.reduce((s, e) => s + e.team.buildingsBuilt, 0) / brutalEntries.length;
    const minObsBldg = Math.min(...brutalEntries.map((e) => e.team.buildingsBuilt));
    recordCheck(
      'Architect: Brutal Buildings Built',
      avgBldg >= minBuildings && minObsBldg >= minBuildings,
      `avg=${avgBldg.toFixed(1)}, min=${minObsBldg} (target >= ${minBuildings} over ${ticksPerMatch} ticks)`
    );

    if (ticksPerMatch >= 9600) {
      const avgRes = brutalEntries.reduce((s, e) => s + e.team.researchCount, 0) / brutalEntries.length;
      const minRes = Math.min(...brutalEntries.map((e) => e.team.researchCount));
      recordCheck(
        'Architect: Brutal Research',
        avgRes >= 2 && minRes >= 2,
        `avg=${avgRes.toFixed(1)}, min=${minRes} (target >= 2)`
      );

      const avgRelays = brutalEntries.reduce((s, e) => s + e.team.peakRelays, 0) / brutalEntries.length;
      const minRelays = Math.min(...brutalEntries.map((e) => e.team.peakRelays));
      recordCheck(
        'Architect: Brutal Salvage Relays',
        avgRelays >= 1 && minRelays >= 1,
        `avgPeak=${avgRelays.toFixed(1)}, minPeak=${minRelays} (target >= 1 peak)`
      );

      const avgHarv = brutalEntries.reduce((s, e) => s + e.team.peakHarvesters, 0) / brutalEntries.length;
      const minHarv = Math.min(...brutalEntries.map((e) => e.team.peakHarvesters));
      recordCheck(
        'Architect: Brutal Harvesters',
        avgHarv >= 2 && minHarv >= 2,
        `avgPeak=${avgHarv.toFixed(1)}, minPeak=${minHarv} (target >= 2)`
      );
    }

    const techTeams = matchResults.flatMap((m) =>
      m.teams.filter((t) => t.techHadTimeForDoctrine)
    );
    if (techTeams.length > 0) {
      const chosen = techTeams.filter((t) => Boolean(t.doctrine)).length;
      const allChosen = chosen === techTeams.length;
      recordCheck(
        'Architect: Doctrines Chosen Once Tech Completes',
        allChosen,
        hasWave3AI
          ? `${chosen}/${techTeams.length} AI teams with completed tech chose a doctrine`
          : `${chosen}/${techTeams.length} chose doctrine (optional on legacy pre-Wave3 ai.js)`,
        !hasWave3AI
      );
    }
  }

  // 7. Map & Faction Coverage Check (when running full or default quick schedule)
  if (!matches || matches >= 5) {
    const mapsPlayed = new Set(matchResults.map((m) => m.mapId));
    const missingMaps = REQUIRED_MAPS.filter((m) => !mapsPlayed.has(m));
    recordCheck(
      'Map Coverage (4 Showcase Maps)',
      missingMaps.length === 0,
      missingMaps.length === 0 ? REQUIRED_MAPS.join(', ') : `missing: ${missingMaps.join(', ')}`
    );

    const missingFactions = FACTION_ORDER.filter((f) => !factionMap.has(f));
    recordCheck(
      'Faction Coverage (All 5 Factions)',
      missingFactions.length === 0,
      missingFactions.length === 0 ? FACTION_ORDER.join(', ') : `missing: ${missingFactions.join(', ')}`
    );
  }

  const result = {
    passed: failures.length === 0,
    quick: Boolean(quick),
    ticksPerMatch,
    elapsedMs: Date.now() - startMs,
    hasWave3AI,
    matches: matchResults,
    difficultyStats: Object.fromEntries(diffMap.entries()),
    factionStats: Object.fromEntries(factionMap.entries()),
    checks,
    failures,
  };

  printSummaryTables(result, !silent);
  return result;
}

function resolveMatrixLists(options = {}) {
  const factions =
    Array.isArray(options.factions) && options.factions.length > 0
      ? [...options.factions]
      : [...FACTION_ORDER];
  const maps =
    Array.isArray(options.maps) && options.maps.length > 0
      ? [...options.maps]
      : [...MATRIX_DEFAULT_MAPS];
  return { factions, maps };
}

function classifyFactionWinRate(winRate, decided) {
  if (decided <= 0 || winRate === null || !Number.isFinite(winRate)) return 'FAIL';
  if (
    winRate >= MATRIX_PASS_WIN_RATE_RANGE[0] - MATRIX_WIN_RATE_EPS &&
    winRate <= MATRIX_PASS_WIN_RATE_RANGE[1] + MATRIX_WIN_RATE_EPS
  ) {
    return 'PASS';
  }
  if (
    winRate >= MATRIX_WARN_WIN_RATE_RANGE[0] - MATRIX_WIN_RATE_EPS &&
    winRate <= MATRIX_WARN_WIN_RATE_RANGE[1] + MATRIX_WIN_RATE_EPS
  ) {
    return 'WARN';
  }
  return 'FAIL';
}

function resolveSimWinnerTeam(sim) {
  if (!sim.gameOver) return -1;
  const source = MATRIX_VICTORY_ALLIANCE_SOURCES[sim.victoryReason];
  if (source) {
    const alliance = source(sim);
    if (alliance === 1) return 0;
    if (alliance === 2) return 1;
  }
  return sim.winner === 0 || sim.winner === 1 ? sim.winner : -1;
}

/**
 * Build a balanced side-swapped 1v1 non-mirror faction matrix schedule.
 * For every unordered pair {A, B} (A !== B) on every (map, seed), schedules both
 * (A as side 0 vs B as side 1) and (B as side 0 vs A as side 1) on the same seed.
 */
export function buildFactionMatrixSchedule(options = {}) {
  const quick = Boolean(options.quick);
  const { factions, maps } = resolveMatrixLists(options);
  const seedsPerMap = Math.max(1, Number(options.seedsPerMap ?? 1));
  const maxTicks = Math.max(
    100,
    Number(options.ticks ?? (quick ? MATRIX_QUICK_TICKS : MATRIX_DEFAULT_TICKS))
  );
  const difficulty = options.difficulty || 'brutal';
  const baseSeed = Number(options.baseSeed ?? 2200);
  const startingCredits = Number.isFinite(options.startingCredits)
    ? Number(options.startingCredits)
    : undefined;
  const sceneRules = typeof options.sceneRules === 'boolean' ? options.sceneRules : true;

  const unorderedPairs = [];
  for (let i = 0; i < factions.length; i++) {
    for (let j = i + 1; j < factions.length; j++) {
      if (factions[i] === factions[j]) continue;
      unorderedPairs.push([factions[i], factions[j]]);
    }
  }

  const jobs = [];
  let pairSeq = 0;
  for (let mi = 0; mi < maps.length; mi++) {
    const mapId = maps[mi];
    for (let si = 0; si < seedsPerMap; si++) {
      for (let pi = 0; pi < unorderedPairs.length; pi++) {
        const [fa, fb] = unorderedPairs[pi];
        const seed = baseSeed + pairSeq * 97;
        pairSeq++;
        const baseSpec = {
          mapId,
          seed,
          difficulty,
          maxTicks,
          sceneRules,
          ...(startingCredits !== undefined ? { startingCredits } : {}),
          unorderedPairKey: `${fa}__${fb}`,
        };
        jobs.push({
          ...baseSpec,
          id: `${mapId}_s${si}_${fa}_vs_${fb}`,
          t0: { faction: fa, difficulty },
          t1: { faction: fb, difficulty },
          faction0: fa,
          faction1: fb,
          pairKey: `${fa}_vs_${fb}`,
          swapped: false,
        });
        jobs.push({
          ...baseSpec,
          id: `${mapId}_s${si}_${fb}_vs_${fa}`,
          t0: { faction: fb, difficulty },
          t1: { faction: fa, difficulty },
          faction0: fb,
          faction1: fa,
          pairKey: `${fb}_vs_${fa}`,
          swapped: true,
        });
      }
    }
  }
  return jobs;
}

/**
 * Run a single headless 1v1 cross-faction matrix match.
 */
export function runSingleMatrixMatch(spec, ticksOverride = null) {
  const wallT0 = Date.now();
  const maxTicks =
    Number.isInteger(ticksOverride) && ticksOverride > 0
      ? ticksOverride
      : Number.isInteger(spec.maxTicks) && spec.maxTicks > 0
        ? spec.maxTicks
        : MATRIX_DEFAULT_TICKS;
  const f0 = spec.t0?.faction ?? spec.faction0;
  const f1 = spec.t1?.faction ?? spec.faction1;
  const d0 = spec.t0?.difficulty ?? spec.difficulty ?? 'brutal';
  const d1 = spec.t1?.difficulty ?? spec.difficulty ?? 'brutal';

  const sim = new Simulation({
    mapId: spec.mapId,
    seed: spec.seed,
    enableAI: true,
    ...(Number.isFinite(spec.startingCredits) ? { startingCredits: spec.startingCredits } : {}),
    ...(typeof spec.sceneRules === 'boolean' ? { mutators: { sceneRules: spec.sceneRules } } : {}),
    slots: [
      { isHuman: false, faction: f0, difficulty: d0, allianceTeam: 1 },
      { isHuman: false, faction: f1, difficulty: d1, allianceTeam: 2 },
    ],
  });

  for (let tick = 0; tick < maxTicks && !sim.gameOver; tick++) {
    sim.step(SIM_DT);
  }

  let nonFiniteCount = 0;
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!Number.isFinite(u.x) || !Number.isFinite(u.z) || !Number.isFinite(u.hp)) nonFiniteCount++;
  }
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!Number.isFinite(b.x) || !Number.isFinite(b.z) || !Number.isFinite(b.hp)) nonFiniteCount++;
  }

  const winner = resolveSimWinnerTeam(sim);
  const winnerFaction = winner === 0 ? f0 : winner === 1 ? f1 : null;

  return {
    id: spec.id,
    mapId: spec.mapId,
    seed: spec.seed,
    t0: { faction: f0, difficulty: d0 },
    t1: { faction: f1, difficulty: d1 },
    faction0: f0,
    faction1: f1,
    winner,
    winnerFaction,
    victoryReason: sim.gameOver ? sim.victoryReason || 'elimination' : 'tick_cap',
    ticksRun: sim.tick,
    simTimeSec: Number(sim.time.toFixed(1)),
    nonFiniteCount,
    elapsedMs: Date.now() - wallT0,
  };
}

function resolveMatrixMatchFactions(r) {
  const f0 = r?.faction0 ?? r?.t0?.faction ?? r?.teams?.[0]?.faction ?? null;
  const f1 = r?.faction1 ?? r?.t1?.faction ?? r?.teams?.[1]?.faction ?? null;
  return [f0, f1];
}

function resolveMatrixWinnerSide(r, f0, f1) {
  if (r?.winner === 0 || r?.outcome === 'side0') return 0;
  if (r?.winner === 1 || r?.outcome === 'side1') return 1;
  if (r?.winnerFaction && f0 !== f1) {
    if (r.winnerFaction === f0) return 0;
    if (r.winnerFaction === f1) return 1;
  }
  return -1;
}

/**
 * Aggregate non-mirror 1v1 results into a 5x5 win-rate matrix and per-faction balance verdicts.
 */
export function summarizeFactionMatrix(results = [], options = {}) {
  const factions =
    Array.isArray(options.factions) && options.factions.length > 0
      ? [...options.factions]
      : [...FACTION_ORDER];

  const matrix = {};
  const byFaction = {};
  for (const fa of factions) {
    matrix[fa] = {};
    byFaction[fa] = {
      faction: fa,
      matches: 0,
      decided: 0,
      wins: 0,
      losses: 0,
      undecided: 0,
      winRate: null,
      status: 'FAIL',
    };
    for (const fb of factions) {
      matrix[fa][fb] =
        fa === fb
          ? null
          : {
              factionA: fa,
              factionB: fb,
              total: 0,
              decided: 0,
              wins: 0,
              losses: 0,
              undecided: 0,
              winRate: null,
              asSide0: { total: 0, decided: 0, wins: 0 },
              asSide1: { total: 0, decided: 0, wins: 0 },
            };
    }
  }

  const byMapAccum = new Map();
  let nonMirrorMatches = 0;
  let mirrorSkipped = 0;
  let decidedTotal = 0;
  let undecidedTotal = 0;
  let side0Wins = 0;
  let side1Wins = 0;
  let nonFiniteTotal = 0;
  const decidedDurations = [];
  const allDurations = [];

  for (const r of results) {
    if (!r) continue;
    if (Number.isFinite(r.nonFiniteCount)) nonFiniteTotal += r.nonFiniteCount;
    const [f0, f1] = resolveMatrixMatchFactions(r);
    if (!f0 || !f1) continue;
    if (f0 === f1) {
      mirrorSkipped++;
      continue;
    }
    const cell01 = matrix[f0]?.[f1];
    const cell10 = matrix[f1]?.[f0];
    if (!cell01 || !cell10) continue;

    const winnerSide = resolveMatrixWinnerSide(r, f0, f1);
    const dur = Number.isFinite(r.simTimeSec)
      ? r.simTimeSec
      : Number.isFinite(r.timeSec)
        ? r.timeSec
        : null;

    nonMirrorMatches++;
    if (dur !== null) allDurations.push(dur);

    cell01.total++;
    cell01.asSide0.total++;
    cell10.total++;
    cell10.asSide1.total++;
    byFaction[f0].matches++;
    byFaction[f1].matches++;

    if (r.mapId) {
      if (!byMapAccum.has(r.mapId)) {
        byMapAccum.set(r.mapId, {
          total: 0,
          decided: 0,
          undecided: 0,
          side0Wins: 0,
          side1Wins: 0,
          durations: [],
          allDurations: [],
        });
      }
      const bm = byMapAccum.get(r.mapId);
      bm.total++;
      if (dur !== null) bm.allDurations.push(dur);
      if (winnerSide === 0 || winnerSide === 1) {
        bm.decided++;
        if (winnerSide === 0) bm.side0Wins++;
        else bm.side1Wins++;
        if (dur !== null) bm.durations.push(dur);
      } else {
        bm.undecided++;
      }
    }

    if (winnerSide === 0) {
      decidedTotal++;
      side0Wins++;
      if (dur !== null) decidedDurations.push(dur);
      cell01.decided++;
      cell01.wins++;
      cell01.asSide0.decided++;
      cell01.asSide0.wins++;
      cell10.decided++;
      cell10.losses++;
      cell10.asSide1.decided++;
      byFaction[f0].decided++;
      byFaction[f0].wins++;
      byFaction[f1].decided++;
      byFaction[f1].losses++;
    } else if (winnerSide === 1) {
      decidedTotal++;
      side1Wins++;
      if (dur !== null) decidedDurations.push(dur);
      cell01.decided++;
      cell01.losses++;
      cell01.asSide0.decided++;
      cell10.decided++;
      cell10.wins++;
      cell10.asSide1.decided++;
      cell10.asSide1.wins++;
      byFaction[f0].decided++;
      byFaction[f0].losses++;
      byFaction[f1].decided++;
      byFaction[f1].wins++;
    } else {
      undecidedTotal++;
      cell01.undecided++;
      cell10.undecided++;
      byFaction[f0].undecided++;
      byFaction[f1].undecided++;
    }
  }

  for (const fa of factions) {
    for (const fb of factions) {
      const cell = matrix[fa][fb];
      if (cell) {
        cell.winRate = cell.decided > 0 ? cell.wins / cell.decided : null;
      }
    }
  }

  const warnings = [];
  const failures = [];
  if (nonMirrorMatches === 0) {
    failures.push('no non-mirror matches recorded');
  }
  if (nonFiniteTotal > 0) {
    failures.push(`${nonFiniteTotal} non-finite entity value(s)`);
  }

  for (const f of factions) {
    const entry = byFaction[f];
    entry.winRate = entry.decided > 0 ? entry.wins / entry.decided : null;
    entry.status = classifyFactionWinRate(entry.winRate, entry.decided);
    if (entry.status === 'WARN') {
      warnings.push(
        `${f}: aggregate win rate ${(entry.winRate * 100).toFixed(1)}% (${entry.wins}/${entry.decided}) outside 45%-55%`
      );
    } else if (entry.status === 'FAIL') {
      if (entry.decided === 0) {
        failures.push(`${f}: 0 decided matches`);
      } else {
        failures.push(
          `${f}: aggregate win rate ${(entry.winRate * 100).toFixed(1)}% (${entry.wins}/${entry.decided}) outside 35%-65%`
        );
      }
    }
  }

  const byMap = {};
  for (const [mapId, bm] of byMapAccum.entries()) {
    const mapDurs = bm.durations.length > 0 ? bm.durations : bm.allDurations;
    byMap[mapId] = {
      total: bm.total,
      decided: bm.decided,
      undecided: bm.undecided,
      side0Wins: bm.side0Wins,
      side1Wins: bm.side1Wins,
      medianDurationSec: Math.round(median(mapDurs) * 10) / 10,
    };
  }

  const medianDecidedDurationSec = Math.round(median(decidedDurations) * 10) / 10;
  const medianDurationSec =
    decidedDurations.length > 0
      ? medianDecidedDurationSec
      : Math.round(median(allDurations) * 10) / 10;
  const status = failures.length > 0 ? 'FAIL' : warnings.length > 0 ? 'WARN' : 'PASS';

  return {
    factions,
    matchesTotal: nonMirrorMatches,
    mirrorSkipped,
    decidedTotal,
    undecidedTotal,
    decidedShare: nonMirrorMatches > 0 ? decidedTotal / nonMirrorMatches : 0,
    side0Wins,
    side1Wins,
    side0WinRate: decidedTotal > 0 ? side0Wins / decidedTotal : null,
    nonFiniteTotal,
    medianDurationSec,
    medianDecidedDurationSec,
    matrix,
    byFaction,
    byMap,
    warnings,
    failures,
    status,
    passed: failures.length === 0,
  };
}

/**
 * Format a crisp 5x5 win-rate matrix report string.
 */
export function formatFactionMatrixReport(summary, meta = {}) {
  const lines = [];
  const factions = summary.factions;
  const pct = (rate) => (rate === null || !Number.isFinite(rate) ? 'n/a' : `${(rate * 100).toFixed(1)}%`);
  const colWidth = 15;
  const rowLabelWidth = 12;
  const aggWidth = 16;
  const statusWidth = 8;
  const tableWidth = rowLabelWidth + factions.length * colWidth + aggWidth + statusWidth;
  const rule = '-'.repeat(tableWidth);

  const headerParts = [
    `Matches: ${summary.matchesTotal} (decided ${summary.decidedTotal}/${summary.matchesTotal} = ${pct(summary.decidedShare)}, undecided ${summary.undecidedTotal})`,
  ];
  if (Array.isArray(meta.maps) && meta.maps.length > 0) {
    headerParts.push(`Maps: ${meta.maps.join(', ')}`);
  }
  if (Number.isFinite(meta.ticksPerMatch)) {
    headerParts.push(`Ticks/Match: ${meta.ticksPerMatch}`);
  }
  if (meta.difficulty) {
    headerParts.push(`Difficulty: ${meta.difficulty}`);
  }
  if (Number.isFinite(meta.elapsedMs)) {
    headerParts.push(`Wall: ${(meta.elapsedMs / 1000).toFixed(1)}s`);
  }

  lines.push('\n=== MALFUTURE 5x5 CROSS-FACTION BALANCE MATRIX ===');
  lines.push(headerParts.join(' | '));
  lines.push(
    `Side 0 win rate: ${summary.side0Wins}/${summary.decidedTotal} (${pct(summary.side0WinRate)}) | ` +
      `Median duration: ${summary.medianDurationSec}s | Non-finite entities: ${summary.nonFiniteTotal}`
  );

  lines.push('\n[5x5 Win-Rate Matrix (Row vs Col: win% (wins/decided))]');
  lines.push(rule);
  lines.push(
    pad('Row \\ Col', rowLabelWidth) +
      factions.map((f) => pad(f, colWidth)).join('') +
      pad('Agg Non-Mirror', aggWidth) +
      pad('Status', statusWidth)
  );
  lines.push(rule);

  for (const fa of factions) {
    const cells = factions.map((fb) => {
      const cell = summary.matrix[fa]?.[fb];
      if (!cell) return pad('--', colWidth);
      const cellStr =
        cell.decided > 0 ? `${(cell.winRate * 100).toFixed(1)}% (${cell.wins}/${cell.decided})` : `n/a (0/${cell.total})`;
      return pad(cellStr, colWidth);
    });
    const agg = summary.byFaction[fa];
    const aggStr =
      agg && agg.decided > 0
        ? `${(agg.winRate * 100).toFixed(1)}% (${agg.wins}/${agg.decided})`
        : `n/a (0/${agg?.matches ?? 0})`;
    lines.push(
      pad(fa, rowLabelWidth) +
        cells.join('') +
        pad(aggStr, aggWidth) +
        pad(`[${agg?.status ?? 'FAIL'}]`, statusWidth)
    );
  }
  lines.push(rule);

  const mapEntries = Object.entries(summary.byMap || {});
  if (mapEntries.length > 0) {
    lines.push('\n[By Map]');
    for (const [mapId, bm] of mapEntries) {
      const s0Pct = bm.decided > 0 ? `${((bm.side0Wins / bm.decided) * 100).toFixed(1)}%` : 'n/a';
      lines.push(
        `  ${pad(mapId, 20)} decided ${bm.decided}/${bm.total} | side0 ${bm.side0Wins}/${bm.decided} (${s0Pct}) | median ${bm.medianDurationSec}s`
      );
    }
  }

  if (summary.warnings.length > 0) {
    lines.push('\n[Warnings (outside 45%-55%, within 35%-65%)]');
    for (const w of summary.warnings) lines.push(`  [WARN] ${w}`);
  }
  if (summary.failures.length > 0) {
    lines.push('\n[Failures]');
    for (const fl of summary.failures) lines.push(`  [FAIL] ${fl}`);
  }

  lines.push(
    `\nMATRIX RESULT: ${summary.status} (${summary.failures.length} failure(s), ${summary.warnings.length} warning(s)) | ` +
      `Non-finite: ${summary.nonFiniteTotal} | Median duration: ${summary.medianDurationSec}s`
  );
  return lines.join('\n');
}

/**
 * Run the headless 5x5 cross-faction matrix across representative maps with optional worker pool.
 */
export async function runFactionMatrix(options = {}) {
  const startMs = Date.now();
  const jobs = buildFactionMatrixSchedule(options);
  const defaultWorkers = Math.max(1, os.availableParallelism() - 2);
  const workers = Math.max(1, Number(options.workers ?? defaultWorkers));

  let results;
  if (workers > 1 && jobs.length > 1) {
    results = await runJobsInWorkerPool(
      fileURLToPath(import.meta.url),
      { isMatrixWorker: true },
      jobs,
      workers,
      'matrix worker'
    );
  } else {
    results = jobs.map((job) => runSingleMatrixMatch(job));
  }

  const { factions, maps } = resolveMatrixLists(options);
  const ticksPerMatch = jobs[0]?.maxTicks ?? MATRIX_DEFAULT_TICKS;
  const difficulty = options.difficulty || 'brutal';
  const elapsedMs = Date.now() - startMs;
  const summary = summarizeFactionMatrix(results, { factions });

  if (!options.silent) {
    console.log(
      formatFactionMatrixReport(summary, { elapsedMs, maps, ticksPerMatch, difficulty })
    );
  }

  return {
    passed: summary.passed,
    status: summary.status,
    elapsedMs,
    maps,
    ticksPerMatch,
    difficulty,
    jobs,
    results,
    summary,
  };
}

export function parseCliArgs(argv) {
  const opts = {
    matrix: false,
    quick: false,
    matches: null,
    ticks: null,
    maps: null,
    factions: null,
    workers: null,
    seedsPerMap: null,
    difficulty: null,
    startingCredits: null,
    silent: false,
  };
  const readStr = (i, inline) => (inline !== undefined ? inline : argv[i + 1]);
  const splitCsv = (val) =>
    String(val)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eqIdx = arg.indexOf('=');
    const flag = eqIdx >= 0 ? arg.slice(0, eqIdx) : arg;
    const inline = eqIdx >= 0 ? arg.slice(eqIdx + 1) : undefined;
    const consumeVal = () => {
      if (inline !== undefined) return inline;
      return argv[++i];
    };

    if (flag === '--matrix') {
      opts.matrix = true;
    } else if (flag === '--quick' || flag === '-q') {
      opts.quick = true;
    } else if (flag === '--silent') {
      opts.silent = true;
    } else if (flag === '--matches' && readStr(i, inline) !== undefined) {
      opts.matches = Number.parseInt(consumeVal(), 10);
    } else if (flag === '--ticks' && readStr(i, inline) !== undefined) {
      opts.ticks = Number.parseInt(consumeVal(), 10);
    } else if (flag === '--workers' && readStr(i, inline) !== undefined) {
      opts.workers = Number.parseInt(consumeVal(), 10);
    } else if (flag === '--seeds' && readStr(i, inline) !== undefined) {
      opts.seedsPerMap = Number.parseInt(consumeVal(), 10);
    } else if (flag === '--credits' && readStr(i, inline) !== undefined) {
      opts.startingCredits = Number.parseInt(consumeVal(), 10);
    } else if (flag === '--difficulty' && readStr(i, inline) !== undefined) {
      opts.difficulty = consumeVal();
    } else if (flag === '--maps' && readStr(i, inline) !== undefined) {
      opts.maps = splitCsv(consumeVal());
    } else if (flag === '--factions' && readStr(i, inline) !== undefined) {
      opts.factions = splitCsv(consumeVal());
    }
  }
  return opts;
}

function isDirectEntrypoint() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (!isMainThread && workerData?.isMatrixWorker) {
  parentPort.on('message', (msg) => {
    if (msg?.stop) {
      parentPort.postMessage({ stopped: true });
      parentPort.close();
      return;
    }
    if (msg?.job) {
      try {
        parentPort.postMessage({ idx: msg.idx, result: runSingleMatrixMatch(msg.job) });
      } catch (err) {
        parentPort.postMessage({ error: err instanceof Error ? err.stack || err.message : String(err) });
      }
    }
  });
} else if (isDirectEntrypoint()) {
  const opts = parseCliArgs(process.argv.slice(2));
  const runner = opts.matrix
    ? runFactionMatrix({
        quick: opts.quick,
        silent: opts.silent,
        ...(opts.ticks !== null ? { ticks: opts.ticks } : {}),
        ...(opts.maps !== null ? { maps: opts.maps } : {}),
        ...(opts.factions !== null ? { factions: opts.factions } : {}),
        ...(opts.workers !== null ? { workers: opts.workers } : {}),
        ...(opts.seedsPerMap !== null ? { seedsPerMap: opts.seedsPerMap } : {}),
        ...(opts.difficulty !== null ? { difficulty: opts.difficulty } : {}),
        ...(opts.startingCredits !== null ? { startingCredits: opts.startingCredits } : {}),
      })
    : runTournament(opts);
  runner
    .then((res) => {
      process.exit(res.passed ? 0 : 1);
    })
    .catch((err) => {
      console.error('AI Tournament failed with unexpected error:', err);
      process.exit(1);
    });
}
