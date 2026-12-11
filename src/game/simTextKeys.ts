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
  'disaster.orbital_crash.label': 'DREADNOUGHT FALL',
  'disaster.orbital_crash.subtitle': 'ORBITAL DREADNOUGHT ENTERING ATMOSPHERE — ALL COMMANDS LOCKED',
  'disaster.orbital_crash.warning': 'CATACLYSM ALERT: Orbital Dreadnought reentry detected!',
  'disaster.orbital_crash.impactPopup': 'DREADNOUGHT IMPACT!',
  'disaster.orbital_crash.relicAlert': 'SINGULARITY CORE EXPOSED IN DREADNOUGHT WRECKAGE!',
  'disaster.ion_storm.label': 'VITRIX ION STORM',
  'disaster.ion_storm.subtitle': 'ELECTROMAGNETIC ION STORM ERUPTING — ALL COMMANDS LOCKED',
  'disaster.ion_storm.alert': 'ION STORM ACTIVE: Gunships slowed, Drone Sorties disrupted, Voltaic crystals surging!',
  'disaster.acid_surge.label': 'ACID SEEP SURGE',
  'disaster.acid_surge.subtitle': 'ACID SEEP SURGE RISING — ALL COMMANDS LOCKED',
  'disaster.acid_surge.alert': 'ACID SEEP SURGE: Lowlands flooding! Vitrix crystal fields hyper-blooming!',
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
  'economy.silosNeeded': '{silo}s needed! Credit storage full.',
  'economy.silosNeededShort': 'SILOS NEEDED',
  'economy.alloyVaultsNeeded': '{vault} needed! Alloy storage full.',
  'economy.lowPower': 'LOW POWER',
  'economy.relayCapturedPopup': 'SALVAGE RELAY CAPTURED!',
  'economy.relayCapturedPing': 'SALVAGE RELAY CAPTURED',
  'economy.relayOnlineAlert': 'SALVAGE RELAY ONLINE (+{aly} ALY & +{scrap} SCRAP/s, +{vtx} VTX & +{raw} RAW/s)',
  'economy.relayLostPopup': 'RELAY LOST',
  'economy.useMcvRelocate': 'USE MCV [U] TO RELOCATE',

  // Combat & general alerts
  'alert.underAttack': 'UNDER ATTACK!',
  'alert.baseUnderAttack': 'BASE UNDER ATTACK!',
  'alert.baseUnderAttackPing': 'BASE UNDER ATTACK',
  'alert.unitUnderAttack': 'UNIT UNDER ATTACK',
  'alert.harvesterUnderAttack': '{unit} UNDER ATTACK',
  'alert.enemyDetected': 'ENEMY DETECTED',
  'alert.hostileMcvTransit': 'HOSTILE MCV IN TRANSIT',
  'alert.structureCaptured': 'STRUCTURE CAPTURED!',
  'alert.corrosion': 'CORROSION! Unit taking Vitrix radiation!',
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
