export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Percentile bootstrap of the median paired change, with a fixed seed so a rerun
// of the same measurements reports the same interval.
function medianInterval(changes, resamples = 2000) {
  let state = 0x9e3779b9;
  const medians = [];
  for (let i = 0; i < resamples; i++) {
    const sample = [];
    for (let j = 0; j < changes.length; j++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      sample.push(changes[Math.floor((state / 2 ** 32) * changes.length)]);
    }
    medians.push(median(sample));
  }
  medians.sort((a, b) => a - b);
  return [medians[Math.floor(resamples * 0.025)], medians[Math.ceil(resamples * 0.975) - 1]];
}

// One paired median per page load, and a 95% interval that resamples loads first and pairs within them.
// A load can favour one side for as long as the page lives, so pairs from one load are not independent.
export function summarizeLoads(loads) {
  const changes = loads.map(({ before, after }) => before.map((base, i) => 100 * (after[i] / base - 1)));
  const perLoad = changes.map(median);
  let state = 0x9e3779b9;
  const pick = (list) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return list[Math.floor((state / 2 ** 32) * list.length)];
  };
  const medians = [];
  for (let i = 0; i < 2000; i++) {
    medians.push(median(changes.map(() => {
      const load = pick(changes);
      return median(load.map(() => pick(load)));
    })));
  }
  medians.sort((a, b) => a - b);
  return {
    before: median(loads.flatMap((l) => l.before)),
    after: median(loads.flatMap((l) => l.after)),
    percent: median(perLoad),
    interval: [medians[50], medians[1949]],
    perLoad,
  };
}

// Each pair is one pass on the same scenario in alternating process order.
// Retain both views. A ratio of medians can hide how often a change wins.
export function summarizePairs(baselines, candidates) {
  if (!baselines.length || baselines.length !== candidates.length) throw new Error('Expected complete run pairs');
  const before = median(baselines);
  const after = median(candidates);
  let lower = 0;
  let tied = 0;
  const changes = [];
  for (let i = 0; i < baselines.length; i++) {
    const base = baselines[i];
    const candidate = candidates[i];
    if (!Number.isFinite(base) || !Number.isFinite(candidate) || base < 0 || candidate < 0)
      throw new Error('Expected nonnegative, finite measurements');
    if (candidate < base) lower++;
    if (candidate === base) tied++;
    if (base > 0) changes.push(100 * (candidate / base - 1));
  }
  return {
    before,
    after,
    changePercent: before === 0 ? null : 100 * (after / before - 1),
    pairedMedianPercent: changes.length === baselines.length ? median(changes) : null,
    // 95% interval of that paired median.
    interval: changes.length === baselines.length ? medianInterval(changes) : [null, null],
    lower,
    tied,
  };
}
