/** Save-safe, renderer-independent battlefield warnings. All positions and
 * distances are in world units. Omit tx and tz to mark the source alone. */
export type WarVisualKind =
  | 'shell'
  | 'laser'
  | 'rail'
  | 'load'
  | 'burrow'
  | 'strike'
  | 'shield'
  | 'tow'
  | 'blast'
  | 'warning'
  | 'core'
  | 'jam'
  | 'heat'
  | 'flood';

export interface WarVisual {
  readonly kind: WarVisualKind;
  readonly x: number;
  readonly z: number;
  readonly tx?: number;
  readonly tz?: number;
  readonly radius?: number;
  /** Windup from zero to one. */
  readonly progress?: number;
  /** The weapon is firing or the hazard is active. */
  readonly active?: boolean;
}
