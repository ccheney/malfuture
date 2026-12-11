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
