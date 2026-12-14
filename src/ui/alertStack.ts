/**
 * One alert stack: the merge rules for the HUD's notice and alert chips.
 *
 * Every notice the HUD shows (sim alert pings, announcer cues, funds and build notices) is a chip
 * in one stack at the bottom-left of the screen. This module decides when a new notice becomes a
 * new chip and when it refreshes a chip already on screen. It is presentation only: it reads no
 * sim state, the sim's pings, their order and timing are unchanged, and times are the caller's
 * wall-clock milliseconds.
 */

/**
 * Notices of one family within this many world units (16 tiles at 2 units a tile) merge into one
 * chip. The sim already drops a ping of the same kind within 20 to 24 units (10 to 12 tiles), so
 * a smaller radius would never merge anything; 32 units joins an attack, its follow-up hits and
 * the enemy-detected ping before it into one chip, while a second base or front stays separate.
 */
export const ALERT_MERGE_RADIUS = 32;

/**
 * A combat chip lives this long after its last ping or hit, so a fight that keeps going keeps one
 * chip. The sim repeats a hit alert at most every 4 s, well inside this window.
 */
export const ALERT_COMBAT_TTL_MS = 8000;

/** At most this many chips are on screen; the one refreshed longest ago makes room. */
export const ALERT_STACK_CAP = 4;

/**
 * The fallback alert button stays hidden for this long after the last chip, the time a sim alert
 * stays fresh, so it never takes over from a chip that just expired.
 */
export const ALERT_TICKER_QUIET_MS = 10000;

/** Combat cues by severity: a merged chip keeps the most severe title. */
const COMBAT_CUE_SEVERITY: Record<string, number> = {
  enemy_detected: 1,
  unit_under_attack: 2,
  harvester_under_attack: 3,
  under_attack: 4,
  yard_under_attack: 5,
  yard_critical: 6,
  yard_lost: 7,
};

const CORE_STATUS = new Set([
  'enemy_relic',
  'relic_picked_up',
  'relic_dropped',
  'relic_stolen',
  'relic_secured',
  'enemy_relic_socketed',
]);

/**
 * Repeated handoffs at one location can be missing from the ping stream.
 * The pickup/drop effect precedes its ping in the same batch. Fill just
 * those gaps for fights the viewer sees or a friendly pickup, without
 * creating a global map ping or identifying the carrier in the fog.
 */
export function unannouncedCoreCue(
  kind: 'relic_pickup' | 'relic_dropped',
  next: { kind: string; cue?: string } | undefined,
  visible: boolean,
  friendly: boolean
): string | null {
  const pickup = kind === 'relic_pickup';
  if (!visible && !(pickup && friendly)) return null;
  const announced =
    next?.kind === 'announce' &&
    (pickup ? next.cue === 'relic_picked_up' || next.cue === 'enemy_relic' : next.cue === 'relic_dropped');
  if (announced) return null;
  if (!pickup) return 'relic_dropped';
  return friendly ? 'relic_picked_up' : 'enemy_relic';
}

/** Siege Protocol alert families supporting [B] JUMP and clean merging (#188). */
export const SIEGE_ALERT_FAMILIES = new Set(['wave_telegraph', 'wave_boss', 'wave_event']);

const SIEGE_CUE_SEVERITY: Record<string, number> = {
  wave_telegraph: 3,
  wave_event: 4,
  wave_boss: 5,
};

/** Doomsday Protocol alert families supporting merged stack chips & FoW-gated [B] JUMP (#206). */
export const DOOMSDAY_ALERT_FAMILIES = new Set(['doomsday_built', 'doomsday_ready', 'doomsday_launch', 'wonder_stage']);

const DOOMSDAY_CUE_SEVERITY: Record<string, number> = {
  doomsday_built: 3,
  doomsday_ready: 4,
  wonder_stage: 4,
  doomsday_launch: 5,
};

/** Nomadic Protocol alert families supporting merged Oasis Bloom & FoW-gated MCV transit chips (#203). */
export const NOMADIC_ALERT_FAMILIES = new Set(['oasis_bloom', 'mcv_transit']);

const NOMADIC_CUE_SEVERITY: Record<string, number> = {
  oasis_bloom: 3,
  mcv_transit: 4,
};

/** Tactical Gauntlet alert families supporting merged RTT objective/alarm/skydrop/checkpoint chips (#213). */
export const GAUNTLET_ALERT_FAMILIES = new Set([
  'objective_complete',
  'checkpoint_claimed',
  'sector_alarm',
  'skydrop_inbound',
  'power_blackout',
]);

const GAUNTLET_CUE_SEVERITY: Record<string, number> = {
  checkpoint_claimed: 3,
  objective_complete: 4,
  skydrop_inbound: 4,
  power_blackout: 4,
  sector_alarm: 5,
};

/** Sim ping kinds that are one fight: base attack, unit or harvester attack, enemy detected. */
const COMBAT_PING_KINDS = new Set(['attack', 'unit_attack', 'enemy']);

/** The merge family of an announcer cue and its ping kind, or null for a notice with no place. */
export function alertFamilyFor(cue?: string | null, pingKind?: string | null): string | null {
  if (cue && CORE_STATUS.has(cue)) return 'core_status';
  if (cue === 'doomsday_launch' || cue === 'catalyst_launch' || pingKind === 'doomsday_launch') {
    return 'doomsday_launch';
  }
  if (cue === 'doomsday_ready' || pingKind === 'doomsday_ready') {
    return 'doomsday_ready';
  }
  if (cue === 'doomsday_built' || pingKind === 'doomsday_built') {
    return 'doomsday_built';
  }
  if (cue === 'wonder_stage' || pingKind === 'wonder_stage' || pingKind === 'wonder') {
    return 'wonder_stage';
  }
  if (cue === 'oasis_bloom' || pingKind === 'oasis' || pingKind === 'oasis_bloom') {
    return 'oasis_bloom';
  }
  if (cue === 'mcv_transit' || cue === 'mcv_relocate' || pingKind === 'mcv_transit' || pingKind === 'mcv_relocate') {
    return 'mcv_transit';
  }
  if (cue === 'objective_complete' || pingKind === 'objective_complete') return 'objective_complete';
  if (cue === 'checkpoint_claimed' || pingKind === 'checkpoint_claimed') return 'checkpoint_claimed';
  if (cue === 'sector_alarm' || pingKind === 'sector_alarm') return 'sector_alarm';
  if (cue === 'skydrop_inbound' || pingKind === 'skydrop_inbound') return 'skydrop_inbound';
  if (cue === 'power_blackout' || pingKind === 'power_blackout') return 'power_blackout';
  if (cue === 'wave_boss' || pingKind === 'wave_boss') return 'wave_boss';
  if (cue === 'wave_telegraph' || cue === 'wave_incoming' || pingKind === 'wave_telegraph' || pingKind === 'wave') {
    return 'wave_telegraph';
  }
  if (
    cue === 'wave_event' ||
    cue === 'orbital_supply_drop' ||
    cue === 'guarded_vault' ||
    pingKind === 'wave_event' ||
    pingKind === 'vault'
  ) {
    return 'wave_event';
  }
  if ((cue && cue in COMBAT_CUE_SEVERITY) || (pingKind && COMBAT_PING_KINDS.has(pingKind))) return 'combat';
  if (cue === 'low_power') return 'power';
  if (pingKind) return `ping:${pingKind}`;
  return null;
}

export interface AlertToastOptions {
  family?: string | null;
  x?: number;
  z?: number;
  severity?: number;
  jump?: boolean;
}

/**
 * Chip options for an announcer event. Only events with a sim ping (or Siege portal/event)
 * carry a place; the rest merge by their text.
 */
export function alertToastOptions(
  cue: string | null | undefined,
  pingKind: string | null | undefined,
  wx: number | null | undefined,
  wz: number | null | undefined
): AlertToastOptions {
  const family = alertFamilyFor(cue, pingKind);
  const sev =
    (cue && COMBAT_CUE_SEVERITY[cue]) ||
    (cue && SIEGE_CUE_SEVERITY[cue]) ||
    (cue && DOOMSDAY_CUE_SEVERITY[cue]) ||
    (cue && NOMADIC_CUE_SEVERITY[cue]) ||
    (cue && GAUNTLET_CUE_SEVERITY[cue]) ||
    (family && SIEGE_CUE_SEVERITY[family]) ||
    (family && DOOMSDAY_CUE_SEVERITY[family]) ||
    (family && NOMADIC_CUE_SEVERITY[family]) ||
    (family && GAUNTLET_CUE_SEVERITY[family]) ||
    0;
  const opts: AlertToastOptions = { family, severity: sev };
  const isSiegeFamily = Boolean(family && SIEGE_ALERT_FAMILIES.has(family));
  const isDoomsdayFamily = Boolean(family && DOOMSDAY_ALERT_FAMILIES.has(family));
  const isNomadicFamily = Boolean(family && NOMADIC_ALERT_FAMILIES.has(family));
  const isGauntletFamily = Boolean(family && GAUNTLET_ALERT_FAMILIES.has(family));
  if (
    (pingKind || isSiegeFamily || isDoomsdayFamily || isNomadicFamily || isGauntletFamily) &&
    Number.isFinite(wx) &&
    Number.isFinite(wz)
  ) {
    opts.x = wx as number;
    opts.z = wz as number;
    if (isSiegeFamily || isDoomsdayFamily || isNomadicFamily || isGauntletFamily) opts.jump = true;
  }
  return opts;
}

/** Splits the `— [B] <JUMP>` suffix (English or localized) off a notice: the chip shows a B keycap instead. */
export function splitJumpSuffix(title: string): { text: string; jump: boolean } {
  const m = /\s*[—-]+\s*\[B\]\s*[^\s—-]+\s*$/iu.exec(title);
  if (!m) return { text: title, jump: false };
  return { text: title.slice(0, m.index).trim(), jump: true };
}

export interface AlertChipInput {
  title: string;
  detail?: string;
  tone: string;
  ttlMs: number;
  family?: string | null;
  x?: number;
  z?: number;
  severity?: number;
  jump?: boolean;
}

export interface AlertChip {
  id: number;
  title: string;
  detail: string;
  tone: string;
  family: string | null;
  x: number | null;
  z: number | null;
  severity: number;
  jump: boolean;
  count: number;
  createdAt: number;
  refreshedAt: number;
  expiresAt: number;
}

export interface AlertPushResult {
  chip: AlertChip;
  merged: boolean;
  evicted: AlertChip[];
}

const hasPlace = (x: unknown, z: unknown): boolean => Number.isFinite(x) && Number.isFinite(z);

export class AlertStackModel {
  chips: AlertChip[] = [];
  /** When a chip was last added or refreshed by a notice, for the fallback alert button. */
  lastNoticeAt = Number.NEGATIVE_INFINITY;
  private _seq = 0;
  readonly cap: number;
  readonly radius: number;

  constructor(cap = ALERT_STACK_CAP, radius = ALERT_MERGE_RADIUS) {
    this.cap = cap;
    this.radius = radius;
  }

  /** Chips still on screen at `now`. */
  live(now: number): AlertChip[] {
    return this.chips.filter((c) => c.expiresAt > now);
  }

  /** The live chip a notice merges into, if any. */
  findMatch(input: AlertChipInput, now: number): AlertChip | null {
    const family = input.family || null;
    const isDoomsday = Boolean(family && DOOMSDAY_ALERT_FAMILIES.has(family));
    const placed = Boolean(family) && hasPlace(input.x, input.z);
    let best: AlertChip | null = null;
    let bestD = Infinity;
    for (const c of this.chips) {
      if (c.expiresAt <= now) continue;
      if (isDoomsday) {
        if (c.family === family) return c;
        continue;
      }
      if (placed) {
        if (c.family !== family || c.x == null || c.z == null) continue;
        // Multi-vector Siege telegraphs and boss alerts merge cleanly into one portal-jump chip
        // across vectors so they never flood the 4-chip stack.
        if (family === 'wave_telegraph' || family === 'wave_boss') {
          return c;
        }
        if (family === 'wave_event' && c.title === input.title) return c;
        // A new carrier replaces the previous status at this fight. Discovery
        // and unrelated events at the same location keep their own chips.
        if (
          family !== 'core_status' &&
          family !== 'combat' &&
          family !== 'mcv_transit' &&
          family !== 'wave_event' &&
          c.title !== input.title
        ) {
          continue;
        }
        const d = Math.hypot(c.x - (input.x as number), c.z - (input.z as number));
        if (d <= this.radius && d < bestD) {
          best = c;
          bestD = d;
        }
      } else if (c.x == null && c.title === input.title && c.detail === (input.detail || '') && c.tone === input.tone) {
        return c;
      }
    }
    return best;
  }

  /** Adds a notice: refreshes the matching chip, or adds a chip and evicts the stalest past the cap. */
  push(input: AlertChipInput, now: number): AlertPushResult {
    this.prune(now);
    this.lastNoticeAt = now;
    const ttl = input.family === 'combat' ? Math.max(input.ttlMs, ALERT_COMBAT_TTL_MS) : input.ttlMs;
    const severity = input.severity || 0;
    const match = this.findMatch(input, now);
    if (match) {
      // The number of handoffs is not a count of cores.
      if (match.family !== 'core_status') match.count += 1;
      match.refreshedAt = now;
      match.expiresAt = Math.max(match.expiresAt, now + ttl);
      if (severity >= match.severity) {
        match.severity = severity;
        match.title = input.title;
        if (input.detail) match.detail = input.detail;
        match.tone = input.tone;
        match.jump = match.jump || Boolean(input.jump);
      }
      if (hasPlace(input.x, input.z)) {
        match.x = input.x as number;
        match.z = input.z as number;
      }
      return { chip: match, merged: true, evicted: [] };
    }
    const evicted: AlertChip[] = [];
    while (this.chips.length >= this.cap) {
      let stalest = this.chips[0];
      for (const c of this.chips) if (c.refreshedAt < stalest.refreshedAt) stalest = c;
      this.remove(stalest.id);
      evicted.push(stalest);
    }
    const placed = Boolean(input.family) && hasPlace(input.x, input.z);
    const chip: AlertChip = {
      id: ++this._seq,
      title: input.title,
      detail: input.detail || '',
      tone: input.tone,
      family: input.family || null,
      x: placed ? (input.x as number) : null,
      z: placed ? (input.z as number) : null,
      severity,
      jump: Boolean(input.jump),
      count: 1,
      createdAt: now,
      refreshedAt: now,
      expiresAt: now + ttl,
    };
    this.chips.push(chip);
    return { chip, merged: false, evicted };
  }

  /**
   * Keeps a live chip of `family` near (x, z) on screen, for a fight that goes on after its ping.
   * Adds no chip and no count.
   */
  touch(family: string, x: number, z: number, now: number, ttlMs = ALERT_COMBAT_TTL_MS): AlertChip | null {
    if (!hasPlace(x, z)) return null;
    let best: AlertChip | null = null;
    let bestD = Infinity;
    for (const c of this.chips) {
      if (c.expiresAt <= now || c.family !== family || c.x == null || c.z == null) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d <= this.radius && d < bestD) {
        best = c;
        bestD = d;
      }
    }
    if (best) best.expiresAt = Math.max(best.expiresAt, now + ttlMs);
    return best;
  }

  remove(id: number): AlertChip | null {
    const i = this.chips.findIndex((c) => c.id === id);
    if (i < 0) return null;
    return this.chips.splice(i, 1)[0];
  }

  /** Drops expired chips and returns them. */
  prune(now: number): AlertChip[] {
    const gone = this.chips.filter((c) => c.expiresAt <= now);
    if (gone.length) this.chips = this.chips.filter((c) => c.expiresAt > now);
    return gone;
  }

  /** Clears all active chips and resets lastNoticeAt for a fresh match. */
  clear(): void {
    this.chips.length = 0;
    this.lastNoticeAt = Number.NEGATIVE_INFINITY;
  }
}

/**
 * The alert button (`#alert-ticker`, B) is a fallback at the base of the stack. Attacks belong to
 * their chips, so an attack never shows it; any other alert shows it only when no chip has been
 * on screen for {@link ALERT_TICKER_QUIET_MS}, so a chip and the button never say the same thing.
 */
export function shouldShowAlertTicker(
  button: { hasAlert: boolean; urgent: boolean },
  liveChips: number,
  msSinceLastNotice: number
): boolean {
  return button.hasAlert && !button.urgent && liveChips === 0 && msSinceLastNotice >= ALERT_TICKER_QUIET_MS;
}
