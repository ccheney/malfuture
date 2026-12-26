import type { Simulation, SimTeamState } from '../simulation.js';

// Losing the local army is a player result. Only the surviving alliances can
// settle elimination victory. Objective modes resolve their own conditions first.
export function resolveElimination(sim: Simulation, teamCount: number): void {
  const lt = sim.localTeam ?? 0;
  let anyAlive = false;
  let firstAlive: SimTeamState | null = null;
  let anyAliveEnemy = false;
  // The match ends for an observer when every surviving team is allied with every other. Read the
  // live stance (diplomacy between humans can ally or split teams), not the lobby alliance id.
  let aliveCount = 0;
  let allAliveAllied = true;
  const aliveTeams = sim._victoryAliveTeams;

  for (let t = 0; t < teamCount; t++) {
    const ts = sim.teams[t];
    if (!ts) continue;
    if (ts.defeated) continue;
    anyAlive = true;
    if (!firstAlive) firstAlive = ts;
    for (let a = 0; allAliveAllied && a < aliveCount; a++) {
      if (!sim.isAllyTeam(aliveTeams[a], t)) allAliveAllied = false;
    }
    aliveTeams[aliveCount++] = t;
    if (t !== lt && !sim.isAllyTeam(lt, t)) {
      anyAliveEnemy = true;
    }
  }

  if (!anyAlive || !firstAlive) {
    sim.gameOver = true;
    sim.winner = -1;
    sim.winningTeam = -1;
    sim.winningAlliance = -1;
  } else if (lt < 0) {
    if (allAliveAllied) {
      sim.gameOver = true;
      sim.winner = teamCount === 2 ? firstAlive.id : (firstAlive.allianceTeam ?? firstAlive.id);
      sim.winningTeam = firstAlive.id;
      sim.winningAlliance = firstAlive.allianceTeam ?? firstAlive.id + 1;
    }
  } else if (allAliveAllied) {
    sim.gameOver = true;
    const winTeam = sim.isAllyTeam(lt, firstAlive.id) ? lt : firstAlive.id;
    const winTeamObj = sim.teams[winTeam] || firstAlive;
    sim.winningTeam = winTeam;
    sim.winningAlliance = winTeamObj.allianceTeam ?? winTeam + 1;
    if (sim.isAllyTeam(lt, firstAlive.id)) {
      sim.winner = lt;
    } else {
      sim.winner = teamCount === 2 ? firstAlive.id : (firstAlive.allianceTeam ?? firstAlive.id);
    }
  } else if (!anyAliveEnemy) {
    sim.gameOver = true;
    sim.winner = lt;
    sim.winningTeam = lt;
    sim.winningAlliance = sim.teams[lt]?.allianceTeam ?? lt + 1;
  }
}
