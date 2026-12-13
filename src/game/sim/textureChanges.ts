/**
 * Bounds of the most recent edit to a derived RGBA map. Keep this with the
 * producer's scratch data. Each renderer tracks its own uploaded revision.
 */
export class TextureChanges {
  readonly pixels: Uint8Array;
  revision = 0;
  x0 = 0;
  z0 = 0;
  x1 = 0;
  z1 = 0;

  constructor(pixels: Uint8Array) {
    this.pixels = pixels;
  }

  publish(x0: number, z0: number, x1: number, z1: number): void {
    if (x1 < x0 || z1 < z0) return;
    this.x0 = x0;
    this.z0 = z0;
    this.x1 = x1;
    this.z1 = z1;
    this.revision++;
  }
}
