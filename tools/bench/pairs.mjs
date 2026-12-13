export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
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
    lower,
    tied,
  };
}
