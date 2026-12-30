import type { Simulation, SimEffect } from '../../game/simulation.js';
import type { StructuralBreakup } from '../../game/types.js';
import { airImpact } from '../../game/sim/airCrash.js';
import { breakupSeconds, debrisLanding, debrisPuff } from '../../game/sim/structuralDebris.js';

// Long enough for the blast, its propagation delay and the last pieces to land.
// A capture or extraction without a nearby death only needs a short beat.
const BLAST_SECONDS = 2.65;
const QUIET_SECONDS = 0.6;

interface FinalField {
  time?: number;
  tick?: number;
  localTeam?: number;
  fog?: { isWorldVisible?(x: number, z: number): boolean } | null;
  structuralBreakups?: readonly StructuralBreakup[];
  effects?: readonly SimEffect[];
}

function visible(field: FinalField, point: { x: number; z: number; concealed?: boolean; team?: number }) {
  if (point.concealed && point.team !== field.localTeam) return false;
  return field.fog?.isWorldVisible?.(point.x, point.z) ?? false;
}

function remaining(field: FinalField, cue: unknown) {
  // A scripted strike can hit empty ground, and the objective may check
  // its casualties on the following tick (e.g. the Chitin mortar salvo).
  const [tick, sound] = typeof cue === 'string' ? cue.split('|') : [];
  const ageTicks = (field.tick ?? 0) - Number(tick);
  const strike = ageTicks >= 0 && ageTicks <= 1 && ['hit', 'volley', 'breach'].includes(sound);
  let seconds = strike ? BLAST_SECONDS : QUIET_SECONDS;
  for (const fx of field.effects ?? []) {
    if (fx.destruction && visible(field, fx)) seconds = Math.max(seconds, BLAST_SECONDS - (fx.maxLife - fx.life));
  }
  for (const b of field.structuralBreakups ?? []) {
    if (!visible(field, b)) continue;
    const age = (field.time ?? 0) - b.startedAt;
    const end = b.crash ? b.crash.at + BLAST_SECONDS : breakupSeconds(b) + 0.15;
    seconds = Math.max(seconds, end - age);
  }
  return seconds;
}

function copyQueues(source: Simulation): Simulation {
  // The city view inherits read-only buffers. Shadow every queue touched by
  // _updateVisualQueues, including its ID sequence, for the whole result screen.
  return Object.create(source, {
    time: { value: source.time, writable: true },
    _fxSeq: { value: source._fxSeq, writable: true },
    effects: { value: source.effects.map((fx) => ({ ...fx })) },
    beams: { value: source.beams.map((beam) => ({ ...beam })) },
    lights: { value: source.lights.map((light) => ({ ...light })) },
    popups: { value: source.popups.map((popup) => ({ ...popup })) },
    alerts: { value: source.alerts.map((alert) => ({ ...alert })) },
    projectiles: { value: [] },
  });
}

type ImpactSound = (kind: 'air_impact' | 'debris_puff', x: number, z: number) => void;

// A retry can reuse both the renderer and the city's starting ID. Reserve
// negative IDs for presentation-only landings so the particle pool sees each hit.
let nextLandingId = -1;

// Never step combat or perform a real landing after the outcome. The renderer
// already animates the falling pieces. Only their contact effects are pending.
function landings(view: Simulation, before: number, play: ImpactSound) {
  for (const b of view.structuralBreakups) {
    if (b.nextImpact >= b.impacts || !visible(view, b)) continue;
    for (let i = b.nextImpact; i < b.impacts; i++) {
      const hit = b.crash ?? debrisLanding(b, i);
      const at = b.startedAt + hit.at;
      if (at <= before || at > view.time || !visible(view, hit)) continue;
      const y = view.map.getHeightAtWorld(hit.x, hit.z);
      if ('radius' in hit) {
        view.effects.push({ ...debrisPuff(hit, y), id: nextLandingId-- });
        play('debris_puff', hit.x, hit.z);
      } else {
        const { effect, light } = airImpact(b.type, hit, y);
        view.effects.push({ ...effect, id: nextLandingId-- });
        view.lights.push(light);
        play('air_impact', hit.x, hit.z);
      }
    }
  }
}

/** One presentation clock per completed operation. It survives held redraws
 * behind the result and is discarded on retry, restart or exit. */
export class MissionAftermath {
  private readonly duration: number;
  private elapsed = 0;
  private view?: Simulation;

  constructor(field: FinalField, cue: unknown) {
    this.duration = remaining(field, cue);
  }

  get active() {
    return this.elapsed < this.duration;
  }

  advance(dt: number) {
    this.elapsed = Math.min(this.duration, this.elapsed + Math.max(0, Math.min(0.1, dt)));
  }

  frame(source: Simulation, play: ImpactSound) {
    const view = (this.view ??= copyQueues(source));
    const before = view.time;
    const now = source.time + this.elapsed;
    if (now > before) {
      view._updateVisualQueues(now - before);
      view.time = now;
      landings(view, before, play);
    }
    return view;
  }
}
