/** A worker's first message: its script has loaded and the work has begun. */
export const WORK_STARTED = 'started';

/** A worker the page started before its own code had loaded, and what it has said since. */
type EarlyWorker = Worker & { said?: (MessageEvent | ErrorEvent)[] };

/**
 * A script for the page's head that starts the workers at these addresses for `earlyWorker` to take.
 * One that did not arrive is started again with the rest of the page (see `pageLoader.ts`), unless the
 * main script runs by then: that starts its own. After three more tries it is left broken.
 */
export const earlyWorkerScript = (addresses: Record<string, string>): string =>
  `window.earlyWorkers={};{const go=(n,a,left)=>{try{const w=earlyWorkers[n]=new Worker(a,{type:'module'});` +
  `w.said=[];w.onmessage=e=>w.said.push(e);w.onerror=e=>{const p=window.pageLoader;` +
  `if(!p||p.started||!left||w.said.length)return w.said.push(e);` +
  `delete earlyWorkers[n];p.lineBack().then(()=>p.started||go(n,a,left-1))}}catch{}};` +
  `for(const[n,a]of Object.entries(${JSON.stringify(addresses)}))go(n,a,3)}`;

/** A worker the page started, for the first to ask. The dev server's page starts none. */
export function earlyWorker(name: string): Worker | undefined {
  const { earlyWorkers } = globalThis as { earlyWorkers?: Record<string, Worker> };
  const worker = earlyWorkers?.[name];
  delete earlyWorkers?.[name];
  return worker;
}

/**
 * Do some of the page's work in a worker while the main thread does something else. The function
 * returned waits for the result. It gives null when the worker is missing, broken or too slow, so the
 * caller can do the work itself. A worker whose script is still loading then gets `loadMs` in all.
 */
export function workAhead<T>(start: () => Worker, limitMs = 4000, loadMs = 0): () => Promise<T | null> {
  let worker: EarlyWorker;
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
  for (const event of worker.said ?? []) {
    if (event.type === 'message') worker.onmessage(event as MessageEvent);
    else worker.onerror(event as ErrorEvent);
  }
  return () => {
    setTimeout(() => finish(null), started ? limitMs : loadMs);
    return result;
  };
}
