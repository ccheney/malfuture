/**
 * Side-swapped observer duels. Copy this file to each checkout under tools/
 * and use the same engine and flags to compare revisions.
 *
 * bun build tools/ai-faction-series.mjs --target=node --outfile=/tmp/duels.mjs
 * node /tmp/duels.mjs --list
 * node /tmp/duels.mjs --game hard-01a
 * node /tmp/duels.mjs --matrix --difficulty hard --leg a > first.json
 * node /tmp/duels.mjs --matrix --difficulty hard --leg b > second.json
 * node /tmp/duels.mjs --merge first.json second.json > hard.json
 * node /tmp/duels.mjs --matrix --credits 1500 --caches chaos --disasters chaos
 * node /tmp/duels.mjs --matrix --map procedural --density dense --difficulty insane
 *
 * The base --seed advances by 97 per unordered matchup. Both seats and all
 * difficulties use that matchup's seed. Insane uses the game's unfair ID.
 * --ticks defaults to 60 minutes at 20 Hz. Time limits never award a winner.
 * A team's wondersDestroyed counts its own lost structures, at any stage.
 * Countdown attempts distinguish enemy HP damage from a lost or replaced timer.
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { AI_DIFFICULTIES, FACTION_ORDER, MAPS, SIM_DT, SIM_TICK_HZ } from '../src/game/config.js';
import { MUTATOR_DEFAULTS } from '../src/game/expansionConfig.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';

const difficulties = ['hard', 'brutal', 'unfair'];
const armor = new Set(['tank', 'siege', 'railgun', 'leviathan']);
const outcomes = {
  wonder: 'wonder_ascendance',
  relic: 'relic_ascendance',
  sacred: 'sacred_resonator',
};
const seconds = (tick) => tick / SIM_TICK_HZ;
const increment = (counts, key) => { counts[key] = (counts[key] ?? 0) + 1; };

function schedule(seed) {
  const pairs = FACTION_ORDER.flatMap((a, i) => FACTION_ORDER.slice(i + 1).map((b) => [a, b]));
  return difficulties.flatMap((difficulty) => pairs.flatMap(([a, b], i) =>
    ['a', 'b'].map((leg) => ({
      id: difficulty + '-' + String(i + 1).padStart(2, '0') + leg,
      difficulty,
      leg,
      seed: (seed - 1 + i * 97) % 0xffffffff + 1,
      factions: leg === 'a' ? [a, b] : [b, a],
    }))
  ));
}

function rulesFor(values) {
  const mapId = values.map ?? 'bridgehead';
  const seed = Number(values.seed ?? 31781);
  const startingCredits = Number(values.credits ?? 1000);
  const maxTicks = Number(values.ticks ?? 60 * 60 * SIM_TICK_HZ);
  if (MAPS[mapId]?.players !== 2 && mapId !== 'procedural') throw new Error('Choose a duel map');
  if (!Number.isInteger(seed) || seed <= 0 || seed > 0xffffffff) throw new Error('Invalid base seed');
  if (!Number.isSafeInteger(maxTicks) || maxTicks <= 0) throw new Error('Invalid tick limit');
  if (![1000, 1500, 3000, 7500].includes(startingCredits)) throw new Error('Choose a skirmish credit preset');
  const mutators = {
    ...MUTATOR_DEFAULTS,
    relics: true, relicVictory: true, bridges: true, sacredVictory: true,
    wonders: true, sceneRules: true, diplomacy: true,
    caches: values.caches ?? 'standard',
    disasters: values.disasters ?? 'standard',
  };
  for (const key of ['caches', 'disasters']) {
    if (!['standard', 'chaos'].includes(mutators[key])) throw new Error('Choose standard or chaos for ' + key);
  }
  if (values.density && (mapId !== 'procedural' || !['sparse', 'standard', 'dense'].includes(values.density))) {
    throw new Error('--density sparse|standard|dense requires --map procedural');
  }
  return {
    mapId, seed, startingCredits, maxTicks, tickHz: SIM_TICK_HZ, mutators,
    ...(mapId === 'procedural' && { procedural: { players: 2, urbanDensity: values.density ?? 'standard' } }),
  };
}

// Owner changes are checked each tick. Remember the last claimant through a
// neutral interval (for example a core dropped and delivered by a rival).
function watchControl(objects, ownerKey, rows, kind) {
  const owners = objects.map((obj) => obj[ownerKey]);
  const previous = owners.slice();
  const counts = rows.map((_, seat) => owners.filter((team) => team === seat).length);
  for (const row of rows) row.control[kind] = { claims: 0, takenFromEnemy: 0, peak: counts[row.seat] };
  return () => {
    let changed = false;
    for (let i = 0; i < objects.length; i++) {
      const team = objects[i][ownerKey];
      if (team === owners[i]) continue;
      if (rows[owners[i]]) counts[owners[i]]--;
      owners[i] = team;
      if (!rows[team]) continue;
      const info = rows[team].control[kind];
      info.claims++;
      if (rows[previous[i]] && previous[i] !== team) info.takenFromEnemy++;
      counts[team]++;
      previous[i] = team;
      changed = true;
    }
    // Simultaneous exchanges must not manufacture a transient all-sites lead.
    if (changed) for (const row of rows) {
      const info = row.control[kind];
      info.peak = Math.max(info.peak, counts[row.seat]);
    }
  };
}

function observe(sim, rows) {
  const clock = () => seconds(sim.tick);
  const controls = [
    watchControl(sim.salvageNodes, 'owner', rows, 'relays'),
    watchControl(sim.worldMechanics.sacredSites, 'owner', rows, 'sites'),
    watchControl(sim.worldMechanics.techLandmarks, 'owner', rows, 'landmarks'),
    watchControl(sim.relics.relics, 'socketTeam', rows, 'cores'),
  ];
  const attempts = [];
  const active = {};
  function checkTimer(kind, state) {
    const current = active[kind];
    const building = kind === 'wonder' ? sim.buildingById.get(state.buildingId) : null;
    const running = state.active && (kind !== 'wonder' || (building?.hp > 0 && building.team === state.team));
    if (current) {
      if (running && current.seat === state.team && current.buildingId === state.buildingId) return;
      // A Relic victory turns off a concurrent Sacred timer on the same tick.
      // That timer was ended by the match, not an opposing site capture.
      if (sim.gameOver && !running && kind !== 'wonder') return;
      const prior = kind === 'wonder' && sim.buildingById.get(current.buildingId);
      current.endSec = clock();
      current.result = prior && prior.team !== current.seat ? 'captured' : running ? 'superseded' : 'stopped';
      active[kind] = null;
    }
    if (!running) return;
    const attempt = { kind, seat: state.team, startSec: clock(), durationSec: state.duration };
    if (building) Object.assign(attempt, { buildingId: building.id, firstEnemyHitSec: null, enemyDamage: 0 });
    attempts.push(attempt);
    active[kind] = attempt;
  }

  // Two Wonders can reach stage three within one sim step. Record activation
  // immediately and distinguish replacing the global timer from destruction.
  const activate = sim.strategy._activateWonderVictory.bind(sim.strategy);
  sim.strategy._activateWonderVictory = (...args) => {
    const result = activate(...args);
    checkTimer('wonder', sim.strategy.wonderVictory);
    return result;
  };
  const kill = sim.killBuilding.bind(sim);
  sim.killBuilding = (b, attacker, ...rest) => {
    if (b.type === 'wonder' && !b._deadHandled) {
      rows[b.team].wondersDestroyed++;
      const attempt = active.wonder;
      if (attempt?.buildingId === b.id) {
        attempt.result = 'destroyed';
        attempt.endSec = clock();
        attempt.killer = rows[attacker?.team]?.seat ?? null;
        active.wonder = null;
      }
    }
    return kill(b, attacker, ...rest);
  };
  const damage = sim.damageBuilding.bind(sim);
  sim.damageBuilding = (b, amount, attacker, ...rest) => {
    const before = b.hp;
    const timer = active.wonder;
    const result = damage(b, amount, attacker, ...rest);
    const enemy = rows[attacker?.team];
    if (enemy && enemy.seat !== b.team && b.hp < before) {
      if (b.type === 'yard') enemy.firstYardHitSec ??= clock();
      if (timer?.buildingId === b.id) {
        timer.firstEnemyHitSec ??= clock();
        timer.enemyDamage += before - b.hp;
      }
    }
    return result;
  };

  // Observe the trainer interval only. Spawning a decoy, leaving a garrison
  // and collecting a reward are not paid production.
  const train = sim._updateProduction.bind(sim);
  sim._updateProduction = (...args) => {
    const start = sim.units.length;
    const result = train(...args);
    for (let i = start; i < sim.units.length; i++) {
      const unit = sim.units[i];
      const row = rows[unit.team];
      increment(row.trained, unit.type);
      if (unit.weapon) row.armedBuilt++;
      if (unit.weapon && unit.flying) row.armedAirBuilt++;
      if (armor.has(unit.type)) {
        row.firstArmorSec ??= clock();
        row.armorBuilt++;
      }
    }
    return result;
  };

  return {
    attempts,
    afterTick() {
      for (const update of controls) update();
      checkTimer('wonder', sim.strategy.wonderVictory);
      checkTimer('relic', sim.relics.ascendance);
      checkTimer('sacred', sim.worldMechanics.sacredVictory);
    },
    finish() {
      for (const attempt of attempts) {
        if (attempt.kind === 'wonder') attempt.enemyDamage = Math.round(attempt.enemyDamage);
        if (attempt.result) continue;
        attempt.endSec = clock();
        attempt.result = !sim.gameOver ? 'time_limit' :
          sim.victoryReason === outcomes[attempt.kind] && sim.winningTeam === attempt.seat ? 'won' : 'match_ended';
      }
    },
  };
}

function play(job, rules) {
  const { mapId, startingCredits, mutators, procedural, maxTicks } = rules;
  const slots = job.factions.map((faction, seat) => ({
    faction, difficulty: job.difficulty, isHuman: false, allianceTeam: seat + 1,
  }));
  const sim = new Simulation({
    gameMode: 'skirmish', enableAI: true, localTeam: -1, seed: job.seed,
    mapId, procedural, slots, startingCredits, mutators,
  });
  const defaults = AI_DIFFICULTIES[job.difficulty];
  if (sim.localTeam !== -1 || sim.gameMode !== 'skirmish' || sim.map.seed !== job.seed ||
      sim.teams.length !== 2 || sim.aiControllers.length !== 2 || !sim.isEnemyTeam(0, 1) ||
      !isDeepStrictEqual(sim.mutators, mutators) || sim.teams.some((team, seat) =>
        team.isHuman || team.difficulty !== job.difficulty || team.faction !== job.factions[seat] ||
        sim._getUnfairAiMult(seat, 'incomeMult') !== defaults.incomeMult ||
        sim._getUnfairAiMult(seat, 'buildRateMult') !== defaults.buildRateMult ||
        team.credits !== startingCredits)) throw new Error('Unexpected duel setup for ' + job.id);

  const teams = sim.teams.map((team) => ({
    seat: team.id, faction: team.faction, trained: {}, armedBuilt: 0, armedAirBuilt: 0,
    armorBuilt: 0, firstArmorSec: null, firstYardHitSec: null, wondersDestroyed: 0, control: {},
  }));
  const monitor = observe(sim, teams);
  while (sim.tick < maxTicks && !sim.gameOver) {
    sim.step(SIM_DT);
    monitor.afterTick();
  }
  monitor.finish();
  for (const row of teams) {
    const stats = sim.stats[row.seat];
    row.kills = stats.kills;
    row.buildingsLost = stats.buildingsLost;
    row.alloyEarned = Math.round(stats.alloyEarned);
    row.vtxEarned = Math.round(stats.earned);
  }
  if (sim.gameOver && ![-1, 0, 1].includes(sim.winningTeam)) throw new Error('Missing result in ' + job.id);
  const winner = sim.gameOver && sim.winningTeam >= 0 ? sim.winningTeam : null;
  return {
    ...job, tick: sim.tick, seconds: seconds(sim.tick), gameOver: sim.gameOver, winner,
    winnerFaction: teams[winner]?.faction ?? null,
    reason: !sim.gameOver ? 'time_limit' : sim.victoryReason || (winner === null ? 'draw' : 'elimination'),
    attempts: monitor.attempts, teams, hash: computeSimCheckpointHash(sim),
  };
}

function summarize(matches) {
  const summary = {};
  for (const difficulty of difficulties) {
    const subset = matches.filter((r) => r.difficulty === difficulty);
    if (!subset.length) continue;
    const durations = subset.map((r) => r.seconds).sort((a, b) => a - b);
    const middle = Math.floor(durations.length / 2);
    const counts = {
      games: subset.length, decided: 0, draws: 0, timeouts: 0, winsBySeat: [0, 0],
      medianSec: (durations[middle] + durations[Math.floor((durations.length - 1) / 2)]) / 2,
      reasons: {}, countdowns: {}, factions: {},
    };
    for (const r of subset) {
      if (!r.gameOver) counts.timeouts++;
      else if (r.winner === null) counts.draws++;
      else {
        counts.decided++;
        counts.winsBySeat[r.winner]++;
      }
      increment(counts.reasons, r.reason);
      for (const attempt of r.attempts) {
        const byKind = counts.countdowns[attempt.kind] ??= { attempts: 0 };
        byKind.attempts++;
        increment(byKind, attempt.result);
        if (attempt.kind === 'wonder') {
          if (attempt.firstEnemyHitSec !== null) increment(byKind, 'attacked');
          if (attempt.killer === 1 - attempt.seat) increment(byKind, 'destroyedByEnemy');
        }
      }
      for (const row of r.teams) {
        const f = counts.factions[row.faction] ??= {
          games: 0, wins: 0, losses: 0, draws: 0, timeouts: 0, reasons: {},
          armedBuilt: 0, armorBuilt: 0, armedAirBuilt: 0, sitesTakenFromEnemy: 0, relaysTakenFromEnemy: 0,
        };
        f.games++;
        if (!r.gameOver) f.timeouts++;
        else if (r.winner === null) f.draws++;
        else if (r.winner === row.seat) {
          f.wins++;
          increment(f.reasons, r.reason);
        } else f.losses++;
        for (const key of ['armedBuilt', 'armorBuilt', 'armedAirBuilt']) f[key] += row[key];
        f.sitesTakenFromEnemy += row.control.sites.takenFromEnemy;
        f.relaysTakenFromEnemy += row.control.relays.takenFromEnemy;
      }
    }
    summary[difficulty] = counts;
  }
  return summary;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      list: { type: 'boolean' }, matrix: { type: 'boolean' }, merge: { type: 'boolean' },
      game: { type: 'string' }, leg: { type: 'string' }, difficulty: { type: 'string' },
      seed: { type: 'string' }, ticks: { type: 'string' }, map: { type: 'string' }, credits: { type: 'string' },
      caches: { type: 'string' }, disasters: { type: 'string' }, density: { type: 'string' },
    },
  });
  if (values.merge) {
    if (!positionals.length || Object.keys(values).length > 1) throw new Error('Use --merge with only report files');
    const reports = positionals.map((path) => JSON.parse(readFileSync(path, 'utf8')));
    const rules = reports[0].rules;
    const order = new Map(schedule(rules.seed).map((job, index) => [job.id, index]));
    const matches = reports.flatMap((r) => {
      if (!isDeepStrictEqual(r.rules, rules) || !r.matches?.length) throw new Error('Incompatible duel reports');
      return r.matches;
    }).sort((a, b) => order.get(a.id) - order.get(b.id));
    if (matches.some((m) => !order.has(m.id))) throw new Error('Unknown duel ID');
    if (new Set(matches.map((m) => m.id)).size !== matches.length) throw new Error('Duplicate duel IDs');
    return { rules, summary: summarize(matches), matches };
  }
  if (positionals.length || [values.list, values.matrix, values.game].filter(Boolean).length > 1) {
    throw new Error('Choose --list, --matrix or --game ID');
  }
  const rules = rulesFor(values);
  const label = values.difficulty?.toLowerCase() ?? 'all';
  const difficulty = label === 'insane' ? 'unfair' : label;
  if (difficulty !== 'all' && !difficulties.includes(difficulty)) throw new Error('Unknown difficulty');
  const jobs = schedule(rules.seed).filter((job) =>
    (difficulty === 'all' || difficulty === job.difficulty) &&
    (!values.leg || values.leg === job.leg) && (!values.game || values.game === job.id));
  if (!jobs.length) throw new Error('No matching duels, see --list for IDs');
  if (!values.matrix && !values.game) return { rules, jobs };
  const matches = jobs.map((job) => {
    const result = play(job, rules);
    console.error(job.id, result.factions.join(' vs '), result.winnerFaction ?? '-', result.reason, result.seconds + 's');
    return result;
  });
  return { rules, summary: summarize(matches), matches };
}

process.stdout.write(JSON.stringify(main(), null, 2) + '\n');
