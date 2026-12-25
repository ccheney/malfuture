/** A worker's first message: its script has loaded and the work has begun. */
export const WORK_STARTED = 'started';

/**
 * Do some of the page's work in a worker while the main thread does something else. The function
 * returned waits for the result. It gives null when the worker is missing, broken, too slow or not
 * even loaded yet, so the caller can do the work itself.
 */
export function workAhead<T>(start: () => Worker, limitMs = 4000): () => Promise<T | null> {
  let worker: Worker;
  try {
    worker = start();
  } catch {
    return () => Promise.resolve(null);
  }
  let started = false;
  let finish = (_result: T | null): void => {};
  const result = new Promise<T | null>((resolve) => {
    finish = (value) => {
      worker.terminate();
      resolve(value);
    };
  });
  worker.onerror = () => finish(null);
  worker.onmessage = ({ data }: MessageEvent<T | typeof WORK_STARTED>) => {
    if (data === WORK_STARTED) started = true;
    else finish(data as T);
  };
  return () => {
    if (started) setTimeout(() => finish(null), limitMs);
    else finish(null);
    return result;
  };
}
