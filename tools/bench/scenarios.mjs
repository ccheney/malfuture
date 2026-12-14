import { WORLD_SIZE } from '../../src/engine/math.js';
import { FACTION_ORDER } from '../../src/game/config.js';

export function matchConfig(players, mapId, offline = false) {
  return {
    mapId,
    seed: 1337,
    procedural: { players },
    slots: Array.from({ length: players }, (_, i) => ({
      faction: FACTION_ORDER[i % FACTION_ORDER.length],
      allianceTeam: i + 1,
      isHuman: offline && i === 0,
      difficulty: 'brutal',
    })),
  };
}

export function deployArmies(host, players, reinforcements) {
  const center = WORLD_SIZE / 2;
  for (let team = 0; team < players && reinforcements; team++) {
    const ids = [];
    const angle = (team * Math.PI * 2) / players;
    for (let i = 0; i < reinforcements; i++) {
      const x = center + 48 * Math.cos(angle) + (i % 10) * 2 - 9;
      const z = center + 48 * Math.sin(angle) + Math.floor(i / 10) * 2 - 9;
      const unit = host.spawnUnit(team, i % 3 ? 'droid' : 'scout', x, z);
      if (unit) ids.push(unit.id);
    }
    host.issueMove(ids, center, center, { attackMove: true });
  }
}

// Three simultaneous fights, with the middle one in view for the browser run.
// Keep this separate from normal starts so the troops here never count as AI production.
export function deployBattlefronts(sim, replenish = false) {
  if (sim.teams.length !== 6) throw new Error('Battlefronts require six teams');
  const lineup = ['tank', 'tank', 'rocket', 'flamer', 'siege', 'swarmer', 'railgun', 'gunship', 'empwalker', 'tank'];
  const center = WORLD_SIZE / 2;
  const living = new Uint32Array(6);
  if (replenish) {
    for (const u of sim.units) if (u.hp > 0 && !u.isDecoy && u.weapon && u.team >= 0 && u.team < 6) living[u.team]++;
  }
  let added = 0;
  for (let team = 0; team < 6; team++) {
    if (sim.teams[team].defeated || living[team] >= 80) continue;
    const offset = Math.floor(team / 2) - 1;
    const x = center + offset * WORLD_SIZE / 4;
    const z = center + offset * WORLD_SIZE / 3;
    const side = team % 2 ? 1 : -1;
    const ids = [];
    for (let rank = 0; rank < 8 && living[team] + ids.length < 80; rank++) {
      for (let col = 0; col < lineup.length && living[team] + ids.length < 80; col++) {
        const type = lineup[(col + rank) % lineup.length];
        const u = sim.spawnUnit(team, type, x + (col - 4.5) * 2.8, z + side * (13 + rank * 2.8));
        if (!u) throw new Error('Could not deploy ' + type);
        ids.push(u.id);
      }
    }
    added += ids.length;
    sim.issueMove(ids, x, z - side * 12, { attackMove: true });
  }
  return added;
}
