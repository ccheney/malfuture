import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Simulation } from '../src/game/simulation.js';
import {
  isAlertForViewer,
  isViewerTeam,
  newestViewerAlertSince,
  shouldCombatCueHeatMusic,
  type CombatMusicContext,
} from '../src/game/visibilityHelpers.js';
import { createThreeWayHexSim, must } from './simBatchHelpers.js';

const ROOT = join(import.meta.dirname, '..');

function ctx(over: Partial<CombatMusicContext> = {}): CombatMusicContext {
  return {
    localTeam: 0,
    ignoreFog: false,
    isAllyTeam: (a, b) => (a === 0 && b === 3) || (a === 3 && b === 0),
    isPosVisible: () => true,
    ...over,
  };
}

const fogged = ctx({ isPosVisible: () => false });

test('battle music heats only for fights that involve the viewer team or an ally', () => {
  const rows: Array<[string, Parameters<typeof shouldCombatCueHeatMusic>[0], CombatMusicContext, boolean]> = [
    ['viewer fires', { team: 0, victimTeam: 1 }, ctx(), true],
    ['viewer is hit', { team: 2, victimTeam: 0 }, ctx(), true],
    ['viewer fires into fog', { team: 0, victimTeam: 1 }, fogged, true],
    ['viewer is hit from fog', { team: 2, victimTeam: 0 }, fogged, true],
    ['ally fires', { team: 3, victimTeam: 1 }, ctx(), true],
    ['ally is hit', { team: 1, victimTeam: 3 }, ctx(), true],
    ['two AIs, in view', { team: 1, victimTeam: 2 }, ctx(), false],
    ['two AIs, in fog', { team: 1, victimTeam: 2 }, fogged, false],
    ['AI fires at nothing', { team: 1 }, ctx(), false],
    ['untagged map event in view', { wx: 10, wz: 10 }, ctx(), true],
    ['untagged map event in fog', { wx: 10, wz: 10 }, fogged, false],
    ['observer sees two AIs', { team: 1, victimTeam: 2 }, ctx({ localTeam: -1 }), true],
    ['fog off sees two AIs', { team: 1, victimTeam: 2 }, ctx({ ignoreFog: true }), true],
  ];
  for (const [label, cue, view, want] of rows) {
    assert.equal(shouldCombatCueHeatMusic(cue, view), want, label);
  }
});

test('isViewerTeam rejects missing, negative and fractional teams', () => {
  const view = ctx();
  assert.equal(isViewerTeam(0, view), true);
  assert.equal(isViewerTeam(3, view), true);
  assert.equal(isViewerTeam(1, view), false);
  assert.equal(isViewerTeam(undefined, view), false);
  assert.equal(isViewerTeam(null, view), false);
  assert.equal(isViewerTeam(-1, view), false);
  assert.equal(isViewerTeam(0.5, view), false);
  assert.equal(isViewerTeam(0, ctx({ localTeam: -1 })), false);
});

test('legacy alerts from other teams stay off the viewer minimap and alert feed', () => {
  const view = ctx();
  const rows: Array<[string, { type?: string; team?: number | null }, boolean]> = [
    ['own alert', { type: 'relic', team: 0 }, true],
    ['ally alert', { type: 'relic', team: 3 }, true],
    ['other team relic pickup', { type: 'relic', team: 1 }, false],
    ['other team capture', { type: 'capture', team: 2 }, false],
    ['untagged alert', { type: 'info' }, true],
    ['game-wide sacred countdown', { type: 'sacred', team: 1 }, true],
    ['game-wide wonder countdown', { type: 'wonder', team: 2 }, true],
    ['game-wide bounty', { type: 'bounty', team: 1 }, true],
  ];
  for (const [label, alert, want] of rows) assert.equal(isAlertForViewer(alert, view), want, label);
  assert.equal(isAlertForViewer({ type: 'relic', team: 1 }, ctx({ localTeam: -1 })), true, 'observer');
  assert.equal(isAlertForViewer({ type: 'relic', team: 1 }, ctx({ ignoreFog: true })), true, 'fog off');
  assert.equal(isAlertForViewer(null, view), false, 'no alert');
});

test('the alert sound finds the viewer alert behind a newer alert from another team', () => {
  const view = ctx();
  const alerts = [
    { type: 'attack', team: 0, time: 4 },
    { type: 'attack', team: 0, time: 10 },
    { type: 'relic', team: 1, time: 10 },
  ];
  const first = newestViewerAlertSince(alerts, 5, view);
  assert.equal(first.alert, alerts[1], 'own alert under a rival relic pickup still beeps');
  assert.equal(first.newestTime, 10);
  const again = newestViewerAlertSince(alerts, first.newestTime, view);
  assert.equal(again.alert, null, 'nothing beeps twice');
  assert.equal(again.newestTime, 10);

  const rivalOnly = newestViewerAlertSince([{ type: 'capture', team: 2, time: 12 }], 10, view);
  assert.equal(rivalOnly.alert, null, 'another team alert stays quiet');
  assert.equal(rivalOnly.newestTime, 12, 'and is still marked heard');

  const stale = newestViewerAlertSince([{ type: 'attack', team: 0, time: 3 }], 10, view);
  assert.deepEqual(stale, { alert: null, newestTime: 10 }, 'old alerts are ignored');
  assert.deepEqual(newestViewerAlertSince(null, -1, view), { alert: null, newestTime: -1 });
});

test('a relic theft cue names the thief and the robbed team', () => {
  const src = readFileSync(join(ROOT, 'src/game/relicSystem.ts'), 'utf8');
  assert.match(src, /_emitAudio\('relic_stolen', \{[^}]*team: sapper\.team,[^}]*victimTeam: building\.team/);
  const main = readFileSync(join(ROOT, 'src/app/audioBridge.ts'), 'utf8');
  assert.match(main, /case 'relic_stolen':[\s\S]{0,300}?heatCombat\(2\.2, true, combatCue\(ev, wx, wz\)\)/);
  const robbed = { team: 1, victimTeam: 0 };
  assert.equal(shouldCombatCueHeatMusic(robbed, fogged), true, 'theft from the viewer counts in the fog');
  assert.equal(shouldCombatCueHeatMusic({ team: 1, victimTeam: 2 }, ctx()), false, 'theft between rivals does not');
});

/** Bus and legacy-stream kinds that heat battle music in `dispatchAudioCues`. */
const COMBAT_KINDS: ReadonlySet<string> = new Set([
  'weapon',
  'explosion',
  'drone_launch',
  'building_collapse',
  'legacy:explosion',
  'legacy:shot',
  'legacy:muzzle',
  'legacy:prism',
  'legacy:rail',
  'legacy:swarm',
  'legacy:emp_pulse',
  'legacy:emp_shockwave',
]);

type BusEvent = { kind: string; team?: number; victimTeam?: number; wx?: number; wz?: number };

function homeOf(sim: Simulation, team: number): { x: number; z: number } {
  const hq = must(sim.buildings.find((b) => b.team === team && b.hp > 0));
  return { x: hq.x, z: hq.z };
}

/** Three tanks a side, halfway between the team 1 and team 2 bases, fought for ten seconds. */
function runSkirmish(left: number, right: number): { sim: Simulation; events: BusEvent[] } {
  const sim = createThreeWayHexSim();
  const a = homeOf(sim, 1);
  const b = homeOf(sim, 2);
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  for (let k = 0; k < 3; k++) {
    must(sim.spawnUnit(left, 'tank', mx - 4, mz + k * 2));
    must(sim.spawnUnit(right, 'tank', mx + 4, mz + k * 2));
  }
  const events: BusEvent[] = [];
  let lastSeq = -1;
  for (let i = 0; i < 200; i++) {
    sim.step(0.05);
    events.push(...(sim.drainAudioEvents() as BusEvent[]));
    for (const ev of sim.audioEvents as Array<{
      seq?: number;
      type: string;
      team?: number;
      victimTeam?: number;
      x?: number;
      z?: number;
    }>) {
      if ((ev.seq ?? 0) <= lastSeq) continue;
      lastSeq = ev.seq ?? 0;
      events.push({ kind: `legacy:${ev.type}`, team: ev.team, victimTeam: ev.victimTeam, wx: ev.x, wz: ev.z });
    }
  }
  return { sim, events };
}

test('two AI teams fighting out of sight never heat the viewer battle music', () => {
  const { sim, events } = runSkirmish(1, 2);
  const weapons = events.filter((e) => e.kind === 'weapon');
  assert.ok(weapons.length > 0, 'the skirmish fires weapons');
  for (const e of weapons) {
    assert.ok(e.team === 1 || e.team === 2, `weapon cue carries the shooter team, got ${String(e.team)}`);
    assert.ok(
      e.victimTeam === 1 || e.victimTeam === 2,
      `weapon cue carries the victim team, got ${String(e.victimTeam)}`
    );
  }
  const fog = sim.fog as { isWorldVisible?: (x: number, z: number) => boolean } | undefined;
  const view: CombatMusicContext = {
    localTeam: 0,
    ignoreFog: false,
    isAllyTeam: (x, y) => sim.isAllyTeam(x, y),
    isPosVisible: (x, z) => typeof x !== 'number' || typeof z !== 'number' || Boolean(fog?.isWorldVisible?.(x, z)),
  };
  const combat = events.filter((e) => COMBAT_KINDS.has(e.kind));
  assert.ok(
    combat.some((e) => e.kind === 'legacy:explosion'),
    'the skirmish destroys something on the legacy stream too'
  );
  for (const e of combat) {
    assert.ok(e.team === 1 || e.team === 2, `${e.kind} carries a fighting team, got ${JSON.stringify(e)}`);
  }
  assert.deepEqual(
    combat.filter((e) => shouldCombatCueHeatMusic(e, view)).map((e) => e.kind),
    [],
    'no AI-vs-AI cue heats music, in sight or not'
  );
});

test('the viewer team joining a fight heats battle music', () => {
  const { sim, events } = runSkirmish(0, 1);
  const view: CombatMusicContext = {
    localTeam: 0,
    ignoreFog: false,
    isAllyTeam: (x, y) => sim.isAllyTeam(x, y),
    isPosVisible: () => false,
  };
  const heating = events.filter((e) => e.kind === 'weapon' && shouldCombatCueHeatMusic(e, view));
  assert.ok(heating.length > 0, 'weapon cues from a fight the viewer is in heat music');
  assert.ok(
    heating.some((e) => e.team === 0) && heating.some((e) => e.victimTeam === 0),
    'both shooting and being shot count'
  );
});

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

test('battle music heat goes through the team gate', () => {
  const offenders: string[] = [];
  for (const file of walk(join(ROOT, 'src'))) {
    const rel = file.slice(ROOT.length + 1);
    if (rel === 'src/engine/music.ts') continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/\bnotifyCombat\(/.test(line)) return;
      if (
        rel === 'src/app/audioBridge.ts' &&
        /shouldCombatCueHeatMusic\(cue, musicView\)\) music\.notifyCombat\(/.test(line)
      )
        return;
      if (rel === 'src/app/mount.ts' && /triggerBattleMusic/.test(lines.slice(Math.max(0, i - 4), i + 1).join('\n')))
        return;
      offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, [], 'call notifyCombat only through heatCombat in src/app/audioBridge.ts');
});
