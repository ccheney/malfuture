import type { CampaignGameMap } from '../../map/campaign/types.js';
import type { CampaignCommandId } from '../types.js';

// Frame both the arrival circle and the highest roof at the district overview pitch.
// The courier on Glassbone's north landing would be behind the mail exchange
// on the default diagonal. Approach from the next street along instead.
const frames: Record<CampaignCommandId, readonly [height: number, lead: number, yawDeg: number]> = {
  ironbloom: [147, 30, 45],
  glassbone: [165, 35, 65],
  chitin: [144, 28, 43],
  aurelia: [147, 30, 45],
  rustborn: [137, 24, 38],
};

export function homeView(map?: CampaignGameMap | null) {
  const visit = map?.campaign?.spec?.homeVisitId;
  if (!visit) return;
  const faction = visit.split('-')[0] as CampaignCommandId;
  const hall = map.props.find((p) => p.type === 'campaign_home_' + faction);
  if (!hall) return;
  const [height, lead, deg] = frames[faction];
  const yaw = (deg * Math.PI) / 180;
  return { x: hall.x + Math.sin(yaw) * lead, z: hall.z - Math.cos(yaw) * lead, height, yaw };
}
