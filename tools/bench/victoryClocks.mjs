// Observer-only match telemetry. Events are checked every tick to distinguish
// a destroyed Wonder from a match that ends while a different clock runs.
export function trackVictoryClocks(sim, seconds) {
  const history = [];
  const active = new Map();

  function close(kind, outcome) {
    const entry = active.get(kind);
    if (!entry) return;
    entry.end = seconds();
    entry.outcome = outcome;
    active.delete(kind);
  }

  function inspect(kind, clock, sample) {
    const buildingId = kind === 'wonder' ? clock?.buildingId : undefined;
    let event = active.get(kind);
    if (event && (!clock?.active || clock.team !== event.team || buildingId !== event.buildingId)) {
      const endedByMatch = sim.gameOver && !clock?.active && kind !== 'wonder';
      const prior = kind === 'wonder' ? sim.buildingById.get(event.buildingId) : null;
      const captured = prior && prior.hp > 0 && prior.team !== event.team;
      if (captured) event.capturedBy = prior.team;
      close(kind, event.destroyedAt != null ? 'destroyed' : captured ? 'captured' : endedByMatch ? 'other-win' : 'interrupted');
      event = null;
    }
    if (!clock?.active) return;
    const target = buildingId == null ? null : sim.buildingById.get(buildingId);
    if (!event) {
      event = { kind, team: clock.team, start: seconds(), buildingId, duration: clock.duration };
      if (target) Object.assign(event, {
        maxHp: target.maxHp, minHp: target.hp, damageByTeam: {}, peakByTeam: {}, peakCommitted: {},
        liveRivals: sim.teams.filter((t) => !t.defeated && sim.isEnemyTeam(t.id, clock.team)).length,
        peakAttackers: 0, peakDefenders: 0, secondsUnderPressure: 0,
      });
      history.push(event);
      active.set(kind, event);
    }
    event.remaining = Math.round(clock.timeLeft * 100) / 100;
    if (!sample || !target || !event.peakByTeam) return;
    const counts = new Uint16Array(sim.teams.length);
    const marching = new Uint16Array(sim.teams.length);
    let attackers = 0;
    let defenders = 0;
    for (const u of sim.units) {
      if (u.hp <= 0 || u.isDecoy || u.garrisonedIn != null || !u.weapon) continue;
      if (!u.weapon.airOnly && sim.isEnemyTeam(u.team, event.team)) {
        // Orders and actual arrivals are deliberately separate. A simultaneous
        // commitment can still be cut off on the road or die at the perimeter.
        const destination = u.waypoints?.at(-1) ?? u.moveGoal;
        if (u.attackTargetId === buildingId ||
            (destination && (u.state === 'MOVING' || u.state === 'ATTACK_MOVE') &&
             Math.hypot(destination.x - target.x, destination.z - target.z) <= 12)) {
          marching[u.team]++;
        }
      }
      if (Math.hypot(u.x - target.x, u.z - target.z) > 40) continue;
      if (sim.isAllyTeam(u.team, event.team)) defenders++;
      else if (!u.weapon.airOnly && sim.isEnemyTeam(u.team, event.team)) {
        attackers++;
        counts[u.team]++;
      }
    }
    for (let i = 0; i < counts.length; i++) {
      if (counts[i]) event.peakByTeam[i] = Math.max(event.peakByTeam[i] ?? 0, counts[i]);
      if (marching[i]) event.peakCommitted[i] = Math.max(event.peakCommitted[i] ?? 0, marching[i]);
    }
    event.peakAttackers = Math.max(event.peakAttackers, attackers);
    event.peakDefenders = Math.max(event.peakDefenders, defenders);
    if (attackers) event.secondsUnderPressure++;
  }

  return {
    update(sample) {
      inspect('wonder', sim.strategy?.wonderVictory, sample);
      inspect('core', sim.relics?.ascendance, sample);
      inspect('spire', sim.worldMechanics?.sacredVictory, sample);
    },
    recordDamage(b, attacker, hpBefore) {
      const event = active.get('wonder');
      if (event?.buildingId !== b.id || !event.damageByTeam) return;
      event.minHp = Math.min(event.minHp, Math.max(0, b.hp));
      if (b.hp <= 0) event.destroyedAt = seconds();
      if (attacker?.team != null && sim.isEnemyTeam(attacker.team, b.team)) {
        const key = attacker.team;
        event.damageByTeam[key] = (event.damageByTeam[key] ?? 0) + hpBefore - Math.max(0, b.hp);
      }
    },
    finish() {
      for (const [kind, event] of active) {
        const reason = kind === 'wonder' ? 'wonder_ascendance' : kind === 'core' ? 'relic_ascendance' : 'sacred_resonator';
        const won = sim.gameOver && sim.winningTeam === event.team && sim.victoryReason === reason;
        close(kind, event.destroyedAt != null ? 'destroyed' : won ? 'won' : sim.gameOver ? 'other-win' : 'time-limit');
      }
      return history;
    },
  };
}
