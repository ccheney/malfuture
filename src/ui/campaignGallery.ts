import { resolveAssetUrl } from '../engine/assetUrl.js';
import type { CampaignCommandId } from '../game/campaign/types.js';

// Menu art follows the story ID even when a recording or its opening shot changes.
export function campaignGalleryArt(id: string): string {
  return resolveAssetUrl('./assets/campaign/gallery/' + id + '.webp');
}

export function campaignBackdrop(command: CampaignCommandId): string {
  return `url("${campaignGalleryArt(command + '-menu')}")`;
}
