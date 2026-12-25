import { mapKey, type MapData, type MapRequest } from '../game/matchMap.js';

/** A map from the worker, and the name to keep it under. */
export interface MadeMap {
  key: string;
  data: MapData;
}

/**
 * Has a worker generate the maps chosen in the lobby, so that choosing one does not stop the page.
 * It makes one at a time. Of the requests that arrive meanwhile, only the newest is still wanted.
 */
export class MapMaker {
  private readonly done: (made: MadeMap | null) => void;
  private readonly start: () => Worker;
  private worker: Worker | null = null;
  private making: string | null = null;
  private next: MapRequest | null = null;
  private broken = false;

  /** `done` hears of each map, or null when the worker cannot make any more. */
  constructor(
    done: MapMaker['done'],
    start = () => new Worker(new URL('./mapWorker.ts', import.meta.url), { type: 'module' })
  ) {
    this.done = done;
    this.start = start;
  }

  /** False when there is no worker to ask. The caller then has to generate the map itself. */
  ask(request: MapRequest): boolean {
    if (!this.worker && !this.broken) this.open();
    if (!this.worker) return false;
    if (this.making === null) this.send(request);
    else this.next = this.making === mapKey(...request) ? null : request;
    return true;
  }

  /** Stop the worker, along with whatever it is making. */
  close(): void {
    this.worker?.terminate();
    this.worker = null;
    this.making = this.next = null;
  }

  private open(): void {
    try {
      this.worker = this.start();
    } catch {
      this.broken = true;
      return;
    }
    this.worker.onerror = () => {
      this.close();
      this.broken = true;
      this.done(null);
    };
    this.worker.onmessage = ({ data }: MessageEvent<MadeMap>) => {
      this.making = null;
      const { next } = this;
      this.next = null;
      if (next) this.send(next);
      this.done(data);
    };
  }

  private send(request: MapRequest): void {
    this.making = mapKey(...request);
    this.worker?.postMessage(request);
  }
}
