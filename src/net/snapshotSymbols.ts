// V1 wire IDs are positions. Never reorder or repurpose an entry.
// An unlisted name or value travels as UTF-8. No per-peer dictionary state.
export const FIELD_NAMES: readonly string[] = Object.freeze(
  `acidLevelOffset acidSurgeActive active activeDisaster activeSwarms activeTows allianceTeam alloy alloyDrain
alloyEarned alloyIncome alloyStorageCap an ascendance baseNetSeq bd bias big blastProfile blueprintBuffs
bounties br bridges building buildings buildingsBuilt buildingsLost burnupSats caches catalyst_strike
chokes cinematic clk cloak color colorIndex colorStyle crashedHulks craterMines credits cryoLeaks crystals
cs ct cw cycleDurationSec dayNight dc defeated delta depth diplomacy directives disasters do doctrines
doomsday droid dropBunkerCooldowns dropTimer earned emp emp_shockwave enabled endX endZ eventSeq events
faction forceNight fr fs fx gameMode gameOver gapTimer garrisons gauntletConfig geoVents gustPhase h
harvested hazards height holoBridgeTimers ht id intensity ionStormActive ionStormBias isHuman
isWaveDirector k killerTeam kills kind launchingRockets lc life lightningBolts lightningCooldown
lightningFlash lockdowns logisticsDrones lowPower maglevTrain mapgenVersion marketPrice maxLife maxPasses
minimapStatic mode monolithSiege monolithSiegeConfig msh mutators name neonRain netSeq neutralEntities
nomadic nomadicConfig orbitalSat orbitalSats passIndex passesRemaining photonicLinks powerConsumed
powerCooldowns powerProduced precipIntensity progress propId queues radius radiusTiles rawScrap rawScrapCap
rawVtx rawVtxCap readyBuilding reconZones recon_sweep relicVictory relics removedBuildings
removedRepairDrones removedSalvageNodes removedScrapFields removedSwarms removedTiles
removedUnitRepairDrones removedUnits repairDrones research sabotage sabotages sacredSites sacredVictory
salvageNodes satCount scale sceneRules scrapCrates scrapFields scrapProcessCap scrapProcessRate
scrapPurityMult seepReserves seq serverTime sh shake shieldDomes shockwaves siegeConfig skyTint
skyTintIntensity skydropCooldowns sl slagPools sleepers snowDepth srd st startX startZ startingCredits
stats storageCap strategy streetTransformers superweaponConfig surrendered tacticalGauntlet targetType team
teams techLandmarks tick tiles time timeOfDay towAuto towAutoFailed towAutoHot toxic transitionTimer tx
type tz ugvPatrol unitRepairDrones units unitsBuilt unitsLost vaults vehicle version victoryReason
vtxProcessCap vtxProcessRate vtxPurityMult vtxRelayIncome vxp w waveSurvival waystations weather wetness
windAngle windSpeed windX windZ winner winningAlliance winningTeam wonderStages wonderVictory wonders
worldMechanics wx wz x y yaw z`.split(/\s+/)
);

export const STRING_VALUES: readonly string[] = Object.freeze(
  `ATTACKING ATTACK_MOVE GUARD IDLE MOVING active aggressive air alert alloy alloy_pallet ammo attack aurelia
bridge bridge_0 bridge_1 bridge_2 bridge_3 bridge_4 bridge_5 bridge_6 building capture causeway chitin
clear crater damage droid droid_squad droidbay drone empty extractor factory fog fx garrison_0 garrison_1
geo_reactor glassbone ground harvest harvester hover impact intact ironbloom light nano_gantry nano_kit
neutral overwatch_spire power projectile recon_burst refinery repair retreat rogue_turret running rustborn
salvager scout sentry_mech shockwave skirmish skydrop_pad substation_0 substation_1 substation_2
substation_3 substation_4 substation_5 unit vitrix_canister war watch_post_0 watch_post_1 watch_post_2
watch_post_3 watch_post_4 watch_post_5 waystation_0 waystation_1 waystation_2 waystation_3 yard`.split(/\s+/)
);

export const fieldIds: ReadonlyMap<string, number> = new Map(FIELD_NAMES.map((key, i) => [key, i]));
export const stringIds: ReadonlyMap<string, number> = new Map(STRING_VALUES.map((value, i) => [value, i]));
