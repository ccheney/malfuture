/**
 * Pure, locale-free simulation text descriptor contract (`src/game/simTextKeys.ts`).
 *
 * Simulation, map, and network modules emit structured keys + typed parameters rather
 * than depending on `src/i18n/` or browser globals. In English (or headless tests),
 * `formatSimTextFallback` resolves the canonical English string deterministically;
 * UI layers localize via `src/i18n/simFormat.ts` in the viewer's own locale.
 */

export type SimTextParams = Record<string, string | number>;

export interface SimTextDescriptor {
  readonly key: string;
  readonly params?: Readonly<SimTextParams>;
}

export type NetSystemChatEventKind = 'peer_joined' | 'peer_left' | 'peer_reconnected' | 'ai_takeover';

export interface NetSystemChatEvent {
  readonly kind: NetSystemChatEventKind;
  readonly name: string;
  readonly slotIndex: number;
}

export type NetKickCode = 'HOST_RECLAIMED_SLOT' | 'PLAYER_COUNT_REDUCED' | 'REMOVED_BY_HOST' | 'REMOVED';

export type WorkerPathBlockedCode = 'no_path' | 'blocked';

const POPUP_TEMPLATES = {
  'popup.corrosion': 'CORROSION!',
  'popup.windCrash': 'WIND CRASH!',
  'popup.swarmDown': 'SWARM DOWN \u00d7{count}',
  'popup.intercept': 'EMP INTERCEPT \u00d7{count}',
  'popup.captured': 'CAPTURED!',
  'popup.promoted': 'PROMOTED \u2605!',
  'popup.popCap': 'POP CAP \u2014 UPGRADE {name}!',
  'popup.walls3': 'CITADEL WALLS T3!',
  'popup.walls2': 'WALLS TIER 2!',
  'popup.unlocked': '{name} UNLOCKED!',
  'popup.upgrade': 'UPGRADE -${cost}',
  'popup.packing': 'PACKING TO MCV...',
  'popup.packed': 'PACKED TO MCV!',
  'popup.maxYards': 'MAX YARDS ({count}) REACHED!',
  'popup.clearGround': 'CLEAR {w}x{h} GROUND TO DEPLOY!',
  'popup.deployYard': 'YARD DEPLOYING!',
  'popup.orbitFull': 'ORBIT FULL \u2014 LAUNCH WHEN A PASS ENDS',
  'popup.liftoff': 'LIFTOFF! STARSHIP STACK ASCENDING',
  'popup.stageSeparation': 'STAGE SEPARATION',
  'popup.arrayDeployed': 'STARSHIELD ARRAY DEPLOYED!',
  'popup.boosterCaught': 'BOOSTER CAUGHT!',
  'popup.shipCaught': 'STARSHIP CAUGHT!',
  'popup.padLost': '{name} LOST \u2014 RECOVERY ABORTED',
  'popup.restacked': 'STARSHIP RESTACKED \u2014 READY FOR PAYLOAD',
  'popup.deorbit': 'STARSHIELD ARRAY DEORBITING \u2014 ATMOSPHERIC BURN-UP',
  'popup.stackReady': 'STARSHIP STACK READY \u2014 LOAD STARSHIELD ARRAY',
  'popup.payloadReady': 'STARSHIELD PAYLOAD ARMED \u2014 READY TO LAUNCH',
  'popup.yardOnline': '{name} ONLINE ({cap} POP)!',
  'popup.facilityOnline': '{name} T{tier} ONLINE ({rate} {resource}/s)!',
  'popup.storageOnline': '{name} T2 ONLINE (+10,000 {resource})!',
  'popup.tow': 'TOW LATCHED',
  'popup.harpooned': 'HARPOONED! (-60% SPD)',
  'popup.blueprint': '+{amount} SCRAP & BLUEPRINT BUFF (+10% DMG)',
  'popup.lockdown': 'COMPOUND LOCKDOWN (+60% ARMOR)',
  'popup.sabotage': 'FACTORY SABOTAGED! (-${amount})',
  'popup.wonder': '{name} STAGE {stage}/3',
  'popup.pod': 'ORBITAL DROP-POD!',
  'popup.vault': 'VAULT UNLOCKED!',
  'popup.alloy': '+{amount} ALLOY!',
  'popup.shield': 'NANO OVERSHIELD!',
  'popup.shields': 'NANO OVERSHIELD ({count})!',
  'popup.combatChip': 'COMBAT CHIP \u2605!',
  'popup.recon': 'SAT-RECON BURST!',
  'popup.rig': '+1 RECON RIG!',
  'popup.droids': '+{count} DROID SQUAD!',
  'popup.voltaic': 'VOLTAIC BLAST!',
  'popup.vaultCore': 'VAULT CORE UNEARTHED!',
  'popup.vaultTech': 'TECH UNLOCKED: {name}!',
  'popup.jackpot': 'JACKPOT! +${vtx} / +{alloy} ALLOY',
  'popup.decoy': '\u26a0 VOLTAIC DECOY!',
  'popup.sapper': 'SAPPER CORE GRAB!',
  'popup.coreAcquired': 'CORE ACQUIRED!',
  'popup.coreDropped': 'CORE DROPPED!',
  'popup.socketed': 'CORE SOCKETED ({count}/{cap})',
  'popup.ejected': 'CORES EJECTED!',
  'popup.released': 'CORE RELEASED!',
  'popup.heist': 'CORE HEIST!',
  'popup.bunker': 'ORBITAL DROP-BUNKER!',
  'popup.sprung': '{name} SPRUNG!',
  'popup.sleeper': 'SLEEPER ARMED',
  'popup.cryo': 'CRYO LEAK SEALED!',
  'popup.boil': 'CRYO FLASH-BOIL!',
  'popup.transformer': 'TRANSFORMER EMP ARC!',
  'popup.eruption': 'GEOTHERMAL ERUPTION!',
  'popup.spire': 'OVERWATCH SPIRE ONLINE (24-TILE RADAR)',
  'popup.gantry': 'NANO-GANTRY ONLINE (+2.5 HP/s REPAIR)',
  'popup.dropPad': 'SKYDROP PAD ONLINE (FREE PODS)',
  'popup.geo': 'GEO-REACTOR ONLINE (+{power} POWER)',
  'popup.substation': 'SUBSTATION ONLINE (+{power} POWER)',
  'popup.watchPost': 'WATCH POST ONLINE ({radius}-TILE RADAR)',
  'popup.landmark': 'TECH LANDMARK CAPTURED!',
  'popup.skydrop': 'SKYDROP SQUAD!',
  'popup.maglev': 'MAGLEV DERAILED!',
  'popup.viaduct': 'VIADUCT DESTROYED!',
  'popup.causeway': 'CAUSEWAY DESTROYED!',
  'popup.bridge': 'BRIDGE DESTROYED!',
  'popup.holoViaduct': 'HOLO-VIADUCT ONLINE!',
  'popup.holoCauseway': 'HOLO-CAUSEWAY ONLINE!',
  'popup.holoBridge': 'HOLO-BRIDGE ONLINE!',
  'popup.garrison': 'GARRISONED ({count}/{cap})',
  'popup.evacuated': 'GARRISON EJECTED',
  'popup.tunnelCollapse': 'TUNNEL PORTAL COLLAPSED!',
  'popup.chokeCollapse': 'CHOKEPOINT COLLAPSED!',
  'popup.tunnelClear': 'TUNNEL CLEARED!',
  'popup.chokeClear': 'CHOKE CLEARED!',
  'popup.waystation': 'WAYSTATION CAPTURED!',
  'popup.cargo': '+{amount} CARGO ALLOY!',
  'popup.supply': '+180 VTX / +65 ALLOY',
  'popup.resonator': 'RESONATOR CLAIMED!',
} as const;

export const SIM_TEXT_TEMPLATES: Readonly<Record<string, string>> = Object.freeze({
  // Team fallback label
  teamLabel: 'TEAM {n}',

  // Doomsday Protocol / superweapon announcements & alerts
  'doomsday.built': '{team}: {weapon} ONLINE',
  'doomsday.ready': '{team}: {weapon} READY',
  'doomsday.launch': '{team}: {weapon} LAUNCHED ({windup}s IMPACT)',
  'doomsday.inbound': '{weapon} INBOUND ({windup}s)!',
  'doomsday.inboundShort': '{weapon} INBOUND!',
  'doomsday.wonderStage': '{team}: {wonder} STAGE {stage}/3',

  // Disasters
  'disaster.meteor_shower.label': 'METEOR SHOWER',
  'disaster.meteor_shower.subtitle': 'Nine meteors will hit the marked ground',
  'disaster.meteor_shower.alert': 'Clear the marked areas before the meteors hit!',
  'disaster.gravity_vortex.label': 'GRAVITY VORTEX',
  'disaster.gravity_vortex.subtitle': 'The vortex pulls in units and tears buildings apart',
  'disaster.gravity_vortex.alert': 'Pull back before the gravity vortex drags you in!',
  'disaster.orbital_crash.label': 'DREADNOUGHT FALL',
  'disaster.orbital_crash.subtitle': 'ORBITAL DREADNOUGHT ENTERING ATMOSPHERE — ALL COMMANDS LOCKED',
  'disaster.orbital_crash.warning': 'An orbital dreadnought is entering the atmosphere!',
  'disaster.orbital_crash.impactPopup': 'DREADNOUGHT IMPACT!',
  'disaster.orbital_crash.relicAlert': 'SINGULARITY CORE EXPOSED IN DREADNOUGHT WRECKAGE!',
  'disaster.ion_storm.label': 'VITRIX ION STORM',
  'disaster.ion_storm.subtitle': 'ELECTROMAGNETIC ION STORM ERUPTING — ALL COMMANDS LOCKED',
  'disaster.ion_storm.alert':
    'The ion storm slows aircraft, disrupts drone sorties and doubles the spread of Voltaic crystals.',
  'disaster.acid_surge.label': 'ACID SEEP SURGE',
  'disaster.acid_surge.subtitle': 'ACID SEEP SURGE RISING — ALL COMMANDS LOCKED',
  'disaster.acid_surge.alert': 'Acid is flooding the lowlands and driving rapid Vitrix growth!',
  'disaster.acid_surge.floodPopup': 'ACID FLOOD!',

  // Tactical Gauntlet
  'gauntlet.checkpointReached': 'CHECKPOINT REACHED',
  'gauntlet.checkpointNamed': 'CHECKPOINT: {label}',
  'gauntlet.skydropSquad': 'SKYDROP SQUAD!',
  'gauntlet.nanoKitRecovery': 'NANO-KIT RECOVERY!',
  'gauntlet.nanoKitRecoveryCount': 'NANO-KIT RECOVERY ({count})!',
  'gauntlet.sectorAlarm': 'SECTOR ALARM!',
  'gauntlet.sectorAlarmPing': '{sector} ALARM!',
  'gauntlet.sectorBlackout': 'SECTOR POWER BLACKOUT!',

  // Workers / Harvesters / Salvagers
  'worker.pathBlockedPopup': 'PATH BLOCKED!',
  'worker.harvesterTrappedVitrix': 'HARVESTER TRAPPED — CANNOT REACH VITRIX',
  'worker.harvesterBlockedRefinery': 'HARVESTER BLOCKED — CANNOT REACH REFINERY',
  'worker.salvagerTrappedScrap': 'SALVAGER TRAPPED — CANNOT REACH SCRAP',
  'worker.salvagerBlockedSmelter': 'SALVAGER BLOCKED — CANNOT REACH SMELTER',
  'worker.noPath': 'NO PATH — CLEAR OBSTRUCTION',
  'worker.blocked': 'PATH BLOCKED — CLEAR OBSTRUCTION',

  // Economy popups & alerts
  'economy.rawVtxPopup': '+{amount} RAW VTX',
  'economy.rawScrapPopup': '+{amount} SCRAP',
  'economy.creditsPopup': '+${amount}',
  'economy.insufficientFunds': 'INSUFFICIENT FUNDS',
  'economy.silosNeeded': 'You need a {silo} to store more credits.',
  'economy.silosNeededShort': 'SILOS NEEDED',
  'economy.alloyVaultsNeeded': 'You need more Alloy storage ({vault}).',
  'economy.lowPower': 'LOW POWER',
  'economy.relayCapturedPopup': 'SALVAGE RELAY CAPTURED!',
  'economy.relayCapturedPing': 'SALVAGE RELAY CAPTURED',
  'economy.relayOnlineAlert': 'SALVAGE RELAY ONLINE (+{aly} ALY & +{scrap} SCRAP/s, +{vtx} VTX & +{raw} RAW/s)',
  'economy.relayLostPopup': 'RELAY LOST',
  'economy.useMcvRelocate': 'USE MCV [U] TO RELOCATE',

  ...POPUP_TEMPLATES,

  // Combat & general alerts
  'alert.underAttack': 'UNDER ATTACK!',
  'alert.coreSacrificed': 'Core sacrificed · +60s',
  'alert.baseUnderAttack': 'BASE UNDER ATTACK!',
  'alert.baseUnderAttackPing': 'BASE UNDER ATTACK',
  'alert.unitUnderAttack': 'UNIT UNDER ATTACK',
  'alert.harvesterUnderAttack': '{unit} UNDER ATTACK',
  'alert.enemyDetected': 'ENEMY DETECTED',
  'alert.hostileMcvTransit': 'HOSTILE MCV IN TRANSIT',
  'alert.structureCaptured': 'STRUCTURE CAPTURED!',
  'alert.corrosion': 'Vitrix radiation is corroding this unit!',
  'alert.superweaponReady': '{weapon} READY',
  'alert.powerDeployed': '{power} DEPLOYED!',
  'alert.buildingReady': '{building} ready to place',
  'alert.researchComplete': '{research} complete!',

  // Multiplayer system chat & kicks
  'net.peer_joined': '{name} joined the lobby (Slot {slot}).',
  'net.peer_left': '{name} left the lobby.',
  'net.peer_reconnected': '{name} reconnected — reclaimed Slot {slot}.',
  'net.ai_takeover': '{name} disconnected — AI Commander (Normal) took over Slot {slot}.',
  'net.kick.HOST_RECLAIMED_SLOT': 'Host reclaimed Slot 1',
  'net.kick.PLAYER_COUNT_REDUCED': 'Map player count reduced',
  'net.kick.REMOVED_BY_HOST': 'Removed by host',
  'net.kick.REMOVED': 'Removed from lobby',
});

/** Create a pure, serializable simulation text descriptor. */
export function simText(key: string, params?: SimTextParams): SimTextDescriptor {
  if (!params || Object.keys(params).length === 0) {
    return { key };
  }
  return { key, params: { ...params } };
}

/** Type guard for `SimTextDescriptor`. */
export function isSimTextDescriptor(value: unknown): value is SimTextDescriptor {
  return Boolean(value && typeof value === 'object' && typeof (value as { key?: unknown }).key === 'string');
}

/** Interpolate `{token}` placeholders into a template string. */
export function interpolateSimTemplate(template: string, params?: Readonly<SimTextParams>): string {
  if (!params) return template;
  let out = template;
  for (const [token, val] of Object.entries(params)) {
    out = out.replaceAll(`{${token}}`, String(val));
  }
  return out;
}

/**
 * Resolve a `SimTextDescriptor` to its canonical English string without touching `src/i18n/`.
 */
export function formatSimTextFallback(desc: SimTextDescriptor, explicitFallback?: string): string {
  const template = Object.hasOwn(SIM_TEXT_TEMPLATES, desc.key)
    ? SIM_TEXT_TEMPLATES[desc.key]
    : (explicitFallback ?? desc.key);
  return interpolateSimTemplate(template, desc.params);
}

/** Normalize a raw kick code string into a closed `NetKickCode` enum value. */
export function normalizeNetKickCode(raw: unknown): NetKickCode {
  if (
    raw === 'HOST_RECLAIMED_SLOT' ||
    raw === 'PLAYER_COUNT_REDUCED' ||
    raw === 'REMOVED_BY_HOST' ||
    raw === 'REMOVED'
  ) {
    return raw;
  }
  return 'REMOVED';
}

/** Map a `NetSystemChatEvent` to its `SimTextDescriptor`. */
export function netSystemChatEventToDescriptor(ev: NetSystemChatEvent): SimTextDescriptor {
  return simText(`net.${ev.kind}`, {
    name: ev.name,
    slot: ev.slotIndex + 1,
  });
}

/** Keep the canonical text for headless clients and the descriptor for each viewer's HUD. */
export interface PopupText {
  text: string;
  textKey: string;
  textParams?: SimTextParams;
}

export function popupText(
  key: keyof typeof POPUP_TEMPLATES | 'economy.rawScrapPopup',
  params?: SimTextParams
): PopupText {
  const text = interpolateSimTemplate(SIM_TEXT_TEMPLATES[key], params);
  return params ? { text, textKey: key, textParams: params } : { text, textKey: key };
}
