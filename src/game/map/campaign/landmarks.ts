import type { DistrictLandmark } from '../../../assets/campaign/districtKit.js';
import type { CampaignMissionId, SurveyGridCoord } from '../../campaign/types.js';
import type { CampaignMapSpec } from './types.js';

type Frontage = readonly [SurveyGridCoord, DistrictLandmark];
type StreetPlan = readonly Frontage[];

// Place the district's most recognisable machinery first. Pairs and repeated
// structures mark related sites across a map, whichever route the player takes.
export const MISSION_LANDMARKS = {
  'ironbloom-01': [
    ['D4', 'rigJack'],
    ['B5', 'roadKitchen'],
    ['C3', 'ringCrane'],
    ['E2', 'weighbridge'],
    ['B3', 'deedBooth'],
  ],
  'ironbloom-02': [
    ['B3', 'castingBed'],
    ['D3', 'castingBed'],
    ['C3', 'ringCrane'],
    ['A2', 'harnessRail'],
  ],
  'ironbloom-03': [
    ['D4', 'ringCrane'],
    ['C3', 'weighbridge'],
    ['D2', 'deedBooth'],
    ['C2', 'lockRod'],
  ],
  'ironbloom-04': [
    ['B3', 'ringline'],
    ['D3', 'ringline'],
    ['B2', 'signalBox'],
    ['E3', 'signalBox'],
    ['E4', 'memoryRack'],
  ],
  'ironbloom-05': [
    ['D3', 'castingBed'],
    ['D1', 'lockRod'],
    ['D4', 'ballotHall'],
    ['B4', 'roadKitchen'],
  ],
  'ironbloom-06': [
    ['C2', 'weighbridge'],
    ['D5', 'weighbridge'],
    ['B3', 'ringCrane'],
    ['D3', 'ringCrane'],
    ['C4', 'tideGate'],
  ],
  'ironbloom-07': [
    ['B3', 'ballotHall'],
    ['C1', 'ballotHall'],
    ['D3', 'ballotHall'],
    ['C3', 'lockRod'],
    ['A4', 'roadKitchen'],
  ],
  'ironbloom-08': [
    ['E2', 'ballotHall'],
    ['B3', 'lockRod'],
    ['C3', 'lockRod'],
    ['E3', 'lockRod'],
    ['B4', 'ventFan'],
  ],
  'ironbloom-09': [
    ['E5', 'bellCradle'],
    ['B2', 'lockRod'],
    ['D2', 'lockRod'],
    ['C2', 'ringCrane'],
    ['D1', 'deedBooth'],
  ],
  'glassbone-01': [
    ['D1', 'dispensary'],
    ['D4', 'streetEye'],
    ['B2', 'streetEye'],
    ['B5', 'memoryRack'],
    ['C1', 'skyLift'],
  ],
  'glassbone-02': [
    ['C2', 'dispensary'],
    ['B3', 'dispensary'],
    ['E3', 'dispensary'],
    ['D4', 'streetEye'],
  ],
  'glassbone-03': [
    ['C3', 'memoryRack'],
    ['D1', 'ringline'],
    ['A3', 'memoryRack'],
    ['A2', 'signalBox'],
    ['D5', 'signalBox'],
  ],
  'glassbone-04': [
    ['D3', 'memoryRack'],
    ['B4', 'ringline'],
    ['B2', 'castingBed'],
    ['C3', 'skyLift'],
  ],
  'glassbone-05': [
    ['B2', 'signalBox'],
    ['D2', 'signalBox'],
    ['E3', 'signalBox'],
    ['B5', 'memoryRack'],
  ],
  'glassbone-06': [
    ['C3', 'transitNine'],
    ['C2', 'streetEye'],
    ['C4', 'streetEye'],
    ['E1', 'tideGate'],
    ['E2', 'streetEye'],
  ],
  'glassbone-07': [
    ['C3', 'ringline'],
    ['B4', 'signalBox'],
    ['E2', 'signalBox'],
    ['B1', 'signalBox'],
    ['C2', 'memoryRack'],
  ],
  'glassbone-08': [
    ['C3', 'skyLift'],
    ['B2', 'streetEye'],
    ['D2', 'streetEye'],
    ['D4', 'streetEye'],
    ['B4', 'streetEye'],
    ['E2', 'memoryRack'],
  ],
  'glassbone-09': [
    ['A4', 'bellCradle'],
    ['B3', 'lockRod'],
    ['C3', 'lockRod'],
    ['D3', 'lockRod'],
    ['E4', 'rootArch'],
  ],
  'chitin-01': [
    ['A3', 'nurseryPod'],
    ['E3', 'nurseryPod'],
    ['D5', 'rootArch'],
    ['E2', 'clutch'],
  ],
  'chitin-02': [
    ['B3', 'clutch'],
    ['C3', 'nurseryPod'],
    ['A1', 'rootArch'],
    ['E2', 'rootArch'],
    ['E3', 'clutch'],
  ],
  'chitin-03': [
    ['A2', 'clutch'],
    ['C3', 'clutch'],
    ['E3', 'clutch'],
    ['D4', 'nurseryPod'],
    ['A5', 'rigJack'],
  ],
  'chitin-04': [
    ['C1', 'harnessRail'],
    ['A2', 'ventFan'],
    ['E2', 'ventFan'],
    ['C4', 'ventFan'],
    ['C3', 'rootArch'],
  ],
  'chitin-05': [
    ['C3', 'nurseryPod'],
    ['B2', 'clutch'],
    ['D2', 'clutch'],
    ['C4', 'clutch'],
    ['A4', 'ringline'],
  ],
  'chitin-06': [
    ['C2', 'weighbridge'],
    ['A2', 'nurseryPod'],
    ['C3', 'nurseryPod'],
    ['C4', 'clutch'],
    ['E5', 'rootArch'],
  ],
  'chitin-07': [
    ['A4', 'nurseryPod'],
    ['E4', 'nurseryPod'],
    ['C3', 'rootArch'],
    ['B1', 'ventFan'],
    ['D1', 'ventFan'],
  ],
  'chitin-08': [
    ['A4', 'rootArch'],
    ['E4', 'rootArch'],
    ['C4', 'rootArch'],
    ['C3', 'harnessRail'],
    ['B2', 'clutch'],
  ],
  'chitin-09': [
    ['A3', 'bellCradle'],
    ['B2', 'rootArch'],
    ['B3', 'nurseryPod'],
    ['C4', 'rootArch'],
    ['E3', 'rigJack'],
  ],
  'aurelia-01': [
    ['C1', 'tideGate'],
    ['C2', 'tideGate'],
    ['A5', 'skyLift'],
    ['B4', 'heliostat'],
    ['E2', 'ringCrane'],
  ],
  'aurelia-02': [
    ['B2', 'glasshouse'],
    ['D2', 'glasshouse'],
    ['D3', 'heliostat'],
    ['C3', 'tideGate'],
  ],
  'aurelia-03': [
    ['C1', 'heliostat'],
    ['C3', 'skyLift'],
    ['A1', 'ringline'],
    ['A2', 'rigJack'],
    ['B2', 'tideGate'],
  ],
  'aurelia-04': [
    ['E4', 'deedBooth'],
    ['C4', 'tideGate'],
    ['E2', 'deedBooth'],
    ['C3', 'deedBooth'],
    ['C5', 'glasshouse'],
  ],
  'aurelia-05': [
    ['B4', 'ringline'],
    ['D4', 'ringline'],
    ['B5', 'skyLift'],
    ['D5', 'skyLift'],
    ['E5', 'glasshouse'],
  ],
  'aurelia-06': [
    ['C1', 'heliostat'],
    ['A3', 'heliostat'],
    ['C3', 'heliostat'],
    ['C4', 'uplink'],
    ['E1', 'streetEye'],
  ],
  'aurelia-07': [
    ['C3', 'uplink'],
    ['B4', 'glasshouse'],
    ['D4', 'glasshouse'],
    ['D2', 'heliostat'],
    ['C4', 'ringCrane'],
  ],
  'aurelia-08': [
    ['C1', 'uplink'],
    ['E3', 'memoryRack'],
    ['C4', 'skyLift'],
    ['E2', 'nurseryPod'],
    ['B1', 'heliostat'],
  ],
  'aurelia-09': [
    ['B3', 'heliostat'],
    ['A4', 'heliostat'],
    ['E4', 'bellCradle'],
    ['A3', 'tideGate'],
    ['C2', 'glasshouse'],
  ],
  'rustborn-01': [
    ['D4', 'rigJack'],
    ['E1', 'transitNine'],
    ['D1', 'deedBooth'],
    ['D5', 'weighbridge'],
  ],
  'rustborn-02': [
    ['B2', 'deedBooth'],
    ['A2', 'roadKitchen'],
    ['E4', 'deedBooth'],
    ['D2', 'roadKitchen'],
  ],
  'rustborn-03': [
    ['C4', 'weighbridge'],
    ['A2', 'rigJack'],
    ['D4', 'ringCrane'],
    ['C1', 'deedBooth'],
    ['C3', 'roadKitchen'],
  ],
  'rustborn-04': [
    ['B3', 'weighbridge'],
    ['D3', 'weighbridge'],
    ['A2', 'deedBooth'],
    ['E1', 'roadKitchen'],
  ],
  'rustborn-05': [
    ['C2', 'roadKitchen'],
    ['E2', 'deedBooth'],
    ['E3', 'rigJack'],
    ['D3', 'roadSchool'],
  ],
  'rustborn-06': [
    ['C3', 'roadKitchen'],
    ['B5', 'roadSchool'],
    ['C1', 'weighbridge'],
    ['A3', 'weighbridge'],
  ],
  'rustborn-07': [
    ['C3', 'deedBooth'],
    ['C1', 'weighbridge'],
    ['A2', 'weighbridge'],
    ['E2', 'weighbridge'],
    ['B5', 'weighbridge'],
    ['D5', 'weighbridge'],
  ],
  'rustborn-08': [
    ['C3', 'roadSchool'],
    ['D3', 'rigJack'],
    ['E1', 'rootArch'],
    ['B1', 'deedBooth'],
  ],
  'rustborn-09': [
    ['A5', 'bellCradle'],
    ['D2', 'roadSchool'],
    ['C3', 'rigJack'],
    ['A1', 'heliostat'],
    ['B4', 'deedBooth'],
  ],
} as const satisfies Record<CampaignMissionId, StreetPlan>;

const HOMES: Record<string, StreetPlan> = {
  ironbloom: [
    ['C1', 'skyLift'],
    ['D1', 'castingBed'],
    ['B2', 'memoryRack'],
    ['A3', 'roadKitchen'],
    ['A5', 'ventFan'],
    ['E4', 'lockRod'],
    ['B1', 'deedBooth'],
    ['E2', 'ringline'],
  ],
  glassbone: [
    ['A3', 'transitNine'],
    ['A2', 'signalBox'],
    ['C2', 'memoryRack'],
    ['D3', 'ventFan'],
    ['E2', 'streetEye'],
    ['D5', 'dispensary'],
    ['E5', 'skyLift'],
    ['B4', 'roadKitchen'],
  ],
  chitin: [
    ['C1', 'nurseryPod'],
    ['B1', 'clutch'],
    ['A1', 'rootArch'],
    ['B2', 'rootArch'],
    ['C2', 'harnessRail'],
    ['E3', 'nurseryPod'],
    ['C5', 'rootArch'],
    ['A4', 'clutch'],
  ],
  aurelia: [
    ['C1', 'skyLift'],
    ['A1', 'glasshouse'],
    ['A3', 'heliostat'],
    ['A2', 'glasshouse'],
    ['B5', 'tideGate'],
    ['D5', 'tideGate'],
    ['E2', 'skyLift'],
    ['E4', 'glasshouse'],
  ],
  rustborn: [
    ['B3', 'rigJack'],
    ['C4', 'roadKitchen'],
    ['B1', 'deedBooth'],
    ['A5', 'deedBooth'],
    ['E2', 'roadSchool'],
    ['E1', 'weighbridge'],
    ['D2', 'deedBooth'],
    ['A3', 'rigJack'],
  ],
  joint_yard: [
    ['C2', 'bellCradle'],
    ['C1', 'skyLift'],
    ['C3', 'weighbridge'],
    ['C4', 'ringCrane'],
  ],
};
const RETURN_VISITS: Record<string, readonly [StreetPlan, StreetPlan]> = {
  ironbloom: [
    [
      ['D2', 'lockRod'],
      ['C4', 'transitNine'],
    ],
    [
      ['B3', 'ballotHall'],
      ['E3', 'signalBox'],
    ],
  ],
  glassbone: [
    [
      ['C4', 'signalBox'],
      ['B2', 'memoryRack'],
    ],
    [
      ['B5', 'streetEye'],
      ['C5', 'streetEye'],
    ],
  ],
  chitin: [
    [
      ['C4', 'harnessRail'],
      ['E4', 'rootArch'],
    ],
    [
      ['D3', 'clutch'],
      ['E5', 'rootArch'],
    ],
  ],
  aurelia: [
    [
      ['D4', 'skyLift'],
      ['E5', 'streetEye'],
    ],
    [
      ['D3', 'heliostat'],
      ['B3', 'memoryRack'],
    ],
  ],
  rustborn: [
    [
      ['B5', 'deedBooth'],
      ['D5', 'weighbridge'],
      ['E5', 'deedBooth'],
    ],
    [
      ['B5', 'roadKitchen'],
      ['D5', 'roadSchool'],
      ['E5', 'rigJack'],
    ],
  ],
};
export function districtFrontages(spec: CampaignMapSpec, profile: string): StreetPlan {
  if (spec.missionId && MISSION_LANDMARKS[spec.missionId]) return MISSION_LANDMARKS[spec.missionId];
  if (spec.id === 'last-lift') return HOMES.joint_yard;
  if (!spec.id.includes('home')) return [];
  const extra = RETURN_VISITS[profile];
  const stage = spec.id.endsWith('_m4') ? extra?.[0] : spec.id.endsWith('_m7') ? extra?.[1] : undefined;
  return [...(stage ?? []), ...(HOMES[profile] ?? [])];
}
