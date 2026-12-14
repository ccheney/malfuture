// One 250 ms replay frame at 8× can advance 40 simulation ticks at 20 Hz.
const HISTORY = 40;

// The local build frontier changes independently of other teams' buildings.
// All views share the pixels, but each consumes its own last revision. Keep
// this publication counter separate from the simulation's adjacency cache.
const influenceRevisions = new WeakMap<object, number>();
let nextInfluenceRevision = 1;

export function publishInfluenceField(sim: { influenceField: Uint8Array; influenceDirty: boolean }): void {
  sim.influenceDirty = true;
  influenceRevisions.set(sim.influenceField, nextInfluenceRevision++);
}

export function influenceFieldRevision(field?: ArrayLike<number>): number | undefined {
  return field && influenceRevisions.get(field);
}

interface TextureBounds {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/**
 * Retain a short history of derived map edits in producer scratch space.
 * Each renderer tracks its own uploaded revision. A slow draw can catch up
 * by uploading current pixels over the union, without retaining old images.
 */
export class TextureChanges {
  readonly pixels: Uint8Array;
  revision = 0;
  private readonly recent = new Int32Array(HISTORY * 4);

  constructor(pixels: Uint8Array) {
    this.pixels = pixels;
  }

  publish(x0: number, z0: number, x1: number, z1: number): void {
    if (x1 < x0 || z1 < z0) return;
    const i = (this.revision % HISTORY) * 4;
    this.recent[i] = x0;
    this.recent[i + 1] = z0;
    this.recent[i + 2] = x1;
    this.recent[i + 3] = z1;
    this.revision++;
  }

  boundsSince(revision: number, out: TextureBounds): boolean {
    if (!(revision >= 0 && revision < this.revision) || this.revision - revision > HISTORY) return false;
    const recent = this.recent;
    let i = (revision % HISTORY) * 4;
    out.x0 = recent[i];
    out.z0 = recent[i + 1];
    out.x1 = recent[i + 2];
    out.z1 = recent[i + 3];
    while (++revision < this.revision) {
      i = (revision % HISTORY) * 4;
      out.x0 = Math.min(out.x0, recent[i]);
      out.z0 = Math.min(out.z0, recent[i + 1]);
      out.x1 = Math.max(out.x1, recent[i + 2]);
      out.z1 = Math.max(out.z1, recent[i + 3]);
    }
    return true;
  }
}
