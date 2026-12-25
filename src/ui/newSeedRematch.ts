import { keepMap, mapKey, type MapRequest } from '../game/matchMap.js';
import { buildNewSeedRematchOptions } from './dialogs.js';
import { MapMaker, type MadeMap } from './mapMaker.js';

type MatchSetup = Parameters<typeof buildNewSeedRematchOptions>[0];
type RematchOptions = ReturnType<typeof buildNewSeedRematchOptions>;

/** What the match will ask `matchMap` for. */
const mapOf = ({ mapId, seed, procedural }: RematchOptions): MapRequest => [mapId, seed, procedural];

/**
 * NEW SEED REMATCH. The seed is picked when the end screen opens, and a worker makes its map while the
 * player reads. Without a worker, or before it is done, the match generates that same map itself.
 */
export class NewSeedRematch {
  private readonly startWorker?: () => Worker;
  private roll: number | null = null;
  private maker: MapMaker | null = null;
  private made: MadeMap | null = null;

  constructor(startWorker?: () => Worker) {
    this.startWorker = startWorker;
  }

  prepare(setup: MatchSetup): void {
    this.drop();
    this.roll = Math.random();
    this.maker = new MapMaker((made) => {
      this.made = made;
      this.maker?.close();
    }, this.startWorker);
    this.maker.ask(mapOf(this.options(setup)));
  }

  /** The rematch to start now. Its map, if made, is handed to `matchMap`. */
  take(setup: MatchSetup): RematchOptions {
    const options = this.options(setup);
    if (this.made?.key === mapKey(...mapOf(options))) keepMap(this.made.key, this.made.data);
    this.drop();
    return options;
  }

  /** The player went another way. A map takes megabytes, so do not hold on to it. */
  drop(): void {
    this.maker?.close();
    this.maker = this.made = this.roll = null;
  }

  private options(setup: MatchSetup): RematchOptions {
    return buildNewSeedRematchOptions(setup, () => this.roll ?? Math.random());
  }
}
