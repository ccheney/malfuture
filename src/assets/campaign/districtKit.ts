// Nearby props share the work of the landmark. Both flanks must remain passable.
export const DISTRICT_KIT = {
  castingBed: ['steamVentGrate', 'cableSpool'],
  ringCrane: ['tarpedCargo', 'chevronPostRow'],
  lockRod: ['steamVentGrate', 'coneRow'],
  ballotHall: ['stringLightPole', 'spNoticeBoard'],
  weighbridge: ['chevronPostRow', 'palletStack'],
  streetEye: ['neonLanternArch', 'reflectorPostRow'],
  dispensary: ['spPergolaBench', 'stringLightPole'],
  memoryRack: ['droneChargingPad', 'hologramProjectorPad'],
  ringline: ['crosswalkSignalArch', 'stringLightPole'],
  signalBox: ['cableSpool', 'reflectorPostRow'],
  clutch: ['sporeFern', 'marshFungus'],
  rootArch: ['bushMoss', 'sporeFern'],
  ventFan: ['steamVentGrate', 'sporeFern'],
  harnessRail: ['marshFungus', 'campaign_lamp_cut_answering'],
  nurseryPod: ['bushMoss', 'ashMothSwarm'],
  tideGate: ['spCanalMarkerPost', 'reedBed'],
  heliostat: ['spTerracedPlanter', 'spSolarCargoTrike'],
  glasshouse: ['spAmphoraPlanters', 'spWildflowerTuft'],
  skyLift: ['stringLightPole', 'tarpedCargo'],
  uplink: ['droneChargingPad', 'cableSpool'],
  roadSchool: ['tyreStack', 'chevronPostRow'],
  rigJack: ['tyreStack', 'scrapPileSmall'],
  deedBooth: ['coneRow', 'reflectorPostRow'],
  roadKitchen: ['frontierBrazier', 'stringLightPole'],
  transitNine: ['campaign_lamp_service_lit', 'crosswalkSignalArch'],
  bellCradle: ['reflectorPostRow', 'campaign_lamp_cut_answering'],
} as const;

export type DistrictLandmark = keyof typeof DISTRICT_KIT;
export const districtModelId = (style: string) => 'campaign_site_' + style;
