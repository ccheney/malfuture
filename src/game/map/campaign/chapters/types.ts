import type { CampaignCommandId, CampaignMissionNumber, SurveyGridCoord } from '../../../campaign/types.js';
import type { HomeSize } from '../homes/types.js';

// Local keys map to the faction's chapter meshes. Prefix an existing city prop with @.
// Each group goes near that address. The first item is the hero, the others its supporting cast.
// A route adds a sequence of low props or ground markings along the travel direction.
export interface ChapterSet {
  readonly sites: Readonly<Record<SurveyGridCoord, readonly string[]>>;
  // Turning room for wide formations on bends and loading aprons, in tiles.
  readonly turningBays?: readonly (readonly [
    cell: SurveyGridCoord,
    dx: number,
    dz: number,
    halfWidth: number,
    halfDepth: number,
  ])[];
  readonly routes: readonly (readonly [from: SurveyGridCoord, to: SurveyGridCoord, key: string])[];
  readonly street: readonly string[]; // 3+ low props, can include existing @ assets
  // Local landmark facing the deployment apron. Defaults to the first lot.
  readonly yardLandmark?: string;
  readonly lots: readonly string[]; // 3+ structures, can include existing @ assets
  readonly surface: 'foundry' | 'neon' | 'root' | 'salt' | 'scrap' | 'harbor' | 'rail' | 'quarry' | 'garden';
}
export interface ChapterPlan<F extends CampaignCommandId> {
  readonly sizes: Readonly<Record<string, HomeSize>>;
  readonly chapters: Readonly<Record<`${F}-${CampaignMissionNumber}`, ChapterSet>>;
}
