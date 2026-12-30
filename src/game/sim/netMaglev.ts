// Guest playback falls between two buffered snapshots. Leave the authoritative train
// coordinates intact for fog, targeting and saves, and keep just the display interval here.
type RailSample = readonly [x: number, y: unknown, z: number, ...unknown[]];
type TrainInterval = { from: RailSample; to: RailSample; fraction: number };
const intervals = new WeakMap<object, TrainInterval>();

function hasPosition(row: unknown): row is RailSample {
  return Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[2]);
}

export function setGuestTrainInterval(train: object, from: unknown, to: unknown, fraction: number) {
  if (!hasPosition(from) || !hasPosition(to)) {
    intervals.delete(train);
    return;
  }
  const interval = intervals.get(train);
  if (interval) {
    interval.from = from;
    interval.to = to;
    interval.fraction = fraction;
  } else {
    intervals.set(train, { from, to, fraction });
  }
}

export function guestTrainInterval(train: object) {
  return intervals.get(train);
}
