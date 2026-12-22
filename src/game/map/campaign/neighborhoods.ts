import { hash2D } from '../constants.js';
import { getSceneKitById } from '../sceneKits/index.js';
import type { ResolvedCampaignCell } from './types.js';
import type { CampaignDressingProfileId } from './dressing.js';

// The address determines the business. The district determines what spills out onto the pavement.
// Reuse physical pieces from skirmish scenes, never their pickups, hazards, signs or rule hooks.
const STREETS = {
  foundry: ['refinery_flare_works', 'steamVentGrate', 'cableSpool', 'barrelCluster', 'frontierBrazier'],
  machinery: ['container_freight_yard', 'tarpedCargo', 'palletStack', 'frontierHaulTruck', 'coneRow'],
  quarry: ['quarry_crusher_pit', 'rockCrag', 'scrapPileSmall', 'chevronPostRow', 'dryGrassTuft'],
  station: ['monorail_transfer_overpass', 'crosswalkSignalArch', 'stringLightPole', 'tarpedCargo', 'reflectorPostRow'],
  checkpoint: ['highway_toll_checkpoint', 'coneRow', 'chevronPostRow', 'stringLightPole', 'barrelCluster'],
  clinic: ['logistics_helipad_depot', 'spNoticeBoard', 'spPergolaBench', 'spAmphoraPlanters', 'stringLightPole'],
  night: ['billboard_forest', 'neonLanternArch', 'stringLightPole', 'spPergolaBench', 'spNoticeBoard'],
  dispatch: ['comm_array_outpost', 'droneChargingPad', 'cableSpool', 'scavengerDroneFlock', 'stringLightPole'],
  flood: ['pump_station', 'reedBed', 'spCanalMarkerPost', 'marshFungus', 'steamVentGrate'],
  nursery: ['bio_conservatory_glade', 'bushMoss', 'sporeFern', 'ashMothSwarm', 'treeCluster'],
  hive: ['megastructure_remnant', 'sporeFern', 'marshFungus', 'rockCrag', 'ashMothSwarm'],
  orchard: ['greenhouse_farm', 'spVinePergolaArch', 'spTerracedPlanter', 'spSolarCargoTrike', 'spWildflowerTuft'],
  plaza: ['sp_pergola_promenade', 'spArtNouveauLamp', 'spWindChimeTotem', 'spPergolaBench', 'spAmphoraPlanters'],
  market: ['sp_artisan_market', 'spSolarCargoTrike', 'stringLightPole', 'tarpedCargo', 'spNoticeBoard'],
  breakers: ['scrapyard_breaker', 'tyreStack', 'scrapPileSmall', 'frontierBrazier', 'scavengerDroneFlock'],
  stop: ['roadside_motor_pool', 'frontierHaulTruck', 'tyreStack', 'coneRow', 'cableSpool'],
  ridge: ['wind_turbine_ridge', 'thornScrub', 'dryGrassTuft', 'rockCrag', 'reflectorPostRow'],
  power: ['grid_power_substation', 'cableSpool', 'steamVentGrate', 'reflectorPostRow', 'stringLightPole'],
  tanks: ['tank_farm_depot', 'barrelCluster', 'steamVentGrate', 'chevronPostRow', 'palletStack'],
  freight: ['crate_depot', 'tarpedCargo', 'palletStack', 'frontierHaulTruck', 'stringLightPole'],
} as const;
type Street = keyof typeof STREETS;
const ADDRESS_TYPES: readonly [RegExp, Street][] = [
  [/clock|whistle|broadcast|signal|relay|transmitter|radio|dial/, 'dispatch'],
  [/kitchen|lunch|market|soup|ramen|café|payday|canteen|stall/, 'market'],
  [/bus|lay.by|turnout|parking|wheel|garage|motor|truck|cab |wash/, 'stop'],
  [/scrap|salvage|wreck|breaker|junk|jack |pit$/, 'breakers'],
  [/forge|stack|steel|mill|boiler|mold|furnace|kiln|dryer|heat/, 'foundry'],
  [/hopper|grit|sand|mine|quarry|crusher|clay|slag|ore /, 'quarry'],
  [/train|station|tram|platform|maglev|rail|spur|carriage/, 'station'],
  [/power|grid|battery|capacitor|rod |coil|turbine/, 'power'],
  [/tank|silo|reserve|oil|fuel|diesel/, 'tanks'],
  [/cargo|crane|dock|quay|pier|hoist|convoy|gantry|ship/, 'machinery'],
  [/flood|pool|drain|marsh|canal|tide|weir|water|bath|brine|pump|ford|sea /, 'flood'],
  [/parcel|depot|freight|sorting|warehouse|loading|mail/, 'freight'],
  [/toll|gate|checkpoint|customs|bypass|barrier|junction/, 'checkpoint'],
  [/ward|pharmacy|hospital|chem|clinic|bed |medicine/, 'clinic'],
  [/light|sign|neon|club|arcade|hotel|dye|mall|alley/, 'night'],
  [/nursery|spore|root|clutch|moss|pine|fern|leaf|leaves|brood/, 'nursery'],
  [/comb|rib|wing|mouth|hook|shell|tooth|jaw|hive/, 'hive'],
  [/garden|glasshouse|orchard|green|palm|grove|seed/, 'orchard'],
  [/plaza|square|court|hall|ballot|memorial|registry|office|steps/, 'plaza'],
  [/wind|ridge|cliff|rock|canyon|ledge|salt|shelf|hill/, 'ridge'],
];
const LOCAL: Record<CampaignDressingProfileId, readonly Street[]> = {
  ironbloom: ['foundry', 'machinery', 'power', 'tanks'],
  glassbone: ['night', 'clinic', 'dispatch', 'station'],
  chitin: ['nursery', 'hive', 'flood', 'nursery'],
  aurelia: ['orchard', 'plaza', 'market', 'power'],
  rustborn: ['stop', 'breakers', 'ridge', 'market'],
  joint_yard: ['freight', 'machinery', 'station', 'checkpoint'],
};

export function resolveStreetScene(cell: ResolvedCampaignCell, profile: CampaignDressingProfileId, seed: number) {
  const label = cell.name.toLowerCase();
  const local = LOCAL[profile];
  const type =
    ADDRESS_TYPES.find(([pattern]) => pattern.test(label))?.[1] ??
    local[Math.floor(hash2D(cell.colIndex, cell.rowIndex, seed + 401) * local.length)];
  const [kitId, ...details] = STREETS[type];
  const kit = getSceneKitById(kitId);
  if (!kit) throw new Error(`Unknown campaign scene kit ${kitId}`);
  return { anchor: kit.nucleus.propType, details };
}
