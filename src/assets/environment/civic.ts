import type { CpuMesh, ModelMap } from '../models.js';
import { utilities } from './civic/utilities.js';
import { venues } from './civic/venues.js';
import { publicWorks } from './civic/public.js';
import { gardens } from './civic/gardens.js';
import { commons } from './civic/commons.js';
import { transit } from './civic/transit.js';

export const civicVariants: Record<string, string[]> = {
  industrialComplex: ['enamelKilns'],
  nightMarketBazaar: ['fishAuctionMarket'],
  ramenArcade: ['lanternTeahouse'],
  neonCapsuleHotel: ['hostelRoofGarden'],
  cyberParkFountain: ['lotusReflectingPool'],
  skyGardenTerrace: ['cascadeApartments'],
  cargoContainerYard: ['refrigeratedFreightYard'],
};

export function buildCivic(models: ModelMap<CpuMesh>): void {
  utilities(models);
  transit(models);
  commons(models);
  gardens(models);
  publicWorks(models);
  venues(models);
}
