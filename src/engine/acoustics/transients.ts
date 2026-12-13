import { clamp } from '../math.js';

// Strongest 100 ms after pitch-neutral mono fold-down, before manifest gain, distance and bus processing.
// Match takes within a family. Leave sustained sounds, voices and quiet base work at their authored levels.
const activeLevels: Readonly<Record<string, number>> = {
  shot_city_beam: -19,
  shot_tracer: -17,
  shot_flame: -18,
  shot_shell: -20,
  shot_mortar: -18,
  shot_missile: -23,
  shot_swarm: -20,
  shot_prism: -19,
  shot_rail: -18,
  impact_metal: -24,
  impact_armor: -18.5,
  explosion_small: -17,
  explosion_big: -14,
  emp_shockwave: -16,
  crystal_detonate: -17,
  shield_break: -18,
};

export interface Take {
  gain: number;
  offset: number;
  duration: number;
}

/** One pass at decode. Weight the band above the bass and keep leading detail before the attack. */
export function measureTake(
  key: string,
  buffer: Pick<AudioBuffer, 'length' | 'duration' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'>
): Take | undefined {
  const target = activeLevels[key];
  if (!Number.isFinite(target) || buffer.length < buffer.sampleRate * 0.1) return;
  const sr = buffer.sampleRate;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const step = Math.round(sr * 0.005);
  const blocks = Math.ceil(left.length / step);
  const power = new Float32Array(blocks);
  const c1 = 1 - Math.exp((-2 * Math.PI * 190) / sr);
  const c2 = 1 - Math.exp((-2 * Math.PI * 1800) / sr);
  let low = 0,
    mid = 0,
    peak = 0;
  let windowPower = 0,
    loudest = 0,
    attack = 0;
  for (let j = 0; j < blocks; j++) {
    const end = Math.min(left.length, (j + 1) * step);
    let e = 0;
    for (let i = j * step; i < end; i++) {
      const x = (left[i] + right[i]) * 0.5;
      peak = Math.max(peak, Math.abs(x));
      low += c1 * (x - low);
      mid += c2 * (x - mid);
      e += 0.55 * x * x + 0.45 * (x - low) ** 2 + 0.64 * (x - mid) ** 2;
    }
    power[j] = e / step;
    windowPower += power[j] - (j >= 20 ? power[j - 20] : 0);
    loudest = Math.max(loudest, windowPower / 20);
    attack = Math.max(attack, power[j]);
  }
  if (loudest < 1e-7) return;
  let start = 0,
    end = blocks;
  while (start < blocks && power[start] < attack * 0.008) start++;
  while (end > start && power[end - 1] < attack * 0.0008) end--;
  // Reserve 10 ms of pre-attack detail and 125 ms beyond the last meaningful decay.
  const offset = clamp(((start - 2) * step) / sr, 0, 0.45);
  const finish = Math.min(buffer.duration, ((end + 25) * step) / sr);
  const gain = Math.min(0.95 / peak, clamp(10 ** (target / 20) / Math.sqrt(loudest), 0.35, 3.8));
  return { gain, offset, duration: finish - offset };
}
