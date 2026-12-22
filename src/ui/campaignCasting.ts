import { FOUNDRY_RAIDS, WATCHES } from '../game/campaign/runtime/fieldRules.js';

export interface CastingProgress {
  time: string;
  guarded: string;
  next: string;
  paused: boolean;
  percent: number;
}

function clock(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export function castingProgress(elapsedMs: number, staffed: number): CastingProgress {
  const { seconds, needed } = WATCHES['ironbloom-02'];
  const t = Math.min(seconds, Math.max(0, elapsedMs / 1000));
  const index = FOUNDRY_RAIDS.findLastIndex((r) => r.at <= t);
  const current = FOUNDRY_RAIDS[index],
    future = FOUNDRY_RAIDS[index + 1];
  const paused = staffed < needed;
  let next = 'All three raids dispatched';
  if (paused) next = staffed ? 'Cooling paused until both beds are secure' : 'Station a separate guard at each bed';
  else if (current && t - current.at < 12)
    next = `Raid ${index + 1} of ${FOUNDRY_RAIDS.length} · ${current.target} under threat`;
  else if (future) next = `Raid ${index + 2} · ${future.target} · Starts in ${clock(future.at - t)}`;
  else next = 'Final raid · Hold both beds';
  return {
    time: (paused ? 'Paused · ' : 'Cools in ') + clock(seconds - t),
    guarded: staffed + '/' + needed + ' guarded',
    next,
    paused,
    percent: Math.min(100, (t / seconds) * 100),
  };
}
