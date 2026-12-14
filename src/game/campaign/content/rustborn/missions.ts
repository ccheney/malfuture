/**
 * Rustborn Nomads ("House on Wheels") complete 9-mission registry & verification facade (#392–#400).
 *
 * Composes:
 *  - `m01to05.ts` & `m06to09.ts` (all 9 authored missions + M8 #341 convoy + M9 #349 CoreRelay)
 *  - `../missionKit.ts` (25-cell authored map validation, isolated rehearsal matrix, zero-leak checks)
 *  - `./home.ts` (souvenir ticket, property portrait, minted street name, strict Coil-missing-at-departure invariant)
 *  - `../../chapterRoster.ts` (#333 Rustborn chapter progression & faction restriction enforcement)
 *
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine/render, ui,
 * factionLore, or i18n imports.
 */

import { buildChapterRosterHudView, resolveCampaignChapterRoster } from '../../chapterRoster.js';
import { createFreshCampaignProfileStore, recordMissionVictory, type CampaignProfileStore } from '../../profiles.js';
import { makeMissionId, type CampaignMissionId, type CampaignMissionIndex } from '../../types.js';
import {
  verifyAuthoredMissionMatrix,
  type AuthoredCampaignMission,
  type AuthoredMissionMatrixSummary,
} from '../missionKit.js';
import {
  rehearseRustbornFirstDelivery,
  rehearseRustbornLegalTender,
  rehearseRustbornMileOfTeeth,
  resolvePrintedStreetAddressName,
  resolveRustbornCarryForward,
  resolveRustbornCoilInvariant,
  type RustbornCoilDepartureInvariant,
  type RustbornHomeCarryForwardLedger,
} from './home.js';
import { RUSTBORN_MISSIONS_01_TO_05, RUSTBORN_MISSION_01 } from './m01to05.js';
import {
  RUSTBORN_MISSIONS_06_TO_09,
  RUSTBORN_MISSION_09,
  rehearseRustborn08SchoolPull,
  rehearseRustborn09CoreRelay,
} from './m06to09.js';

export {
  RUSTBORN_MISSION_01,
  RUSTBORN_MISSION_02,
  RUSTBORN_MISSION_03,
  RUSTBORN_MISSION_04,
  RUSTBORN_MISSION_05,
  RUSTBORN_MISSIONS_01_TO_05,
} from './m01to05.js';
export {
  RUSTBORN_MISSION_06,
  RUSTBORN_MISSION_07,
  RUSTBORN_MISSION_08,
  RUSTBORN_MISSION_09,
  RUSTBORN_MISSIONS_06_TO_09,
  rehearseRustborn08SchoolPull,
  rehearseRustborn09CoreRelay,
  type Rustborn08SchoolPullResult,
  type Rustborn09CoreRelayOptions,
  type Rustborn09CoreRelayResult,
} from './m06to09.js';

export const RUSTBORN_MISSIONS: readonly AuthoredCampaignMission[] = Object.freeze([
  ...RUSTBORN_MISSIONS_01_TO_05,
  ...RUSTBORN_MISSIONS_06_TO_09,
]);

export const RUSTBORN_MISSION_BY_ID: Readonly<Record<string, AuthoredCampaignMission>> = Object.freeze(
  Object.fromEntries(RUSTBORN_MISSIONS.map((m) => [m.missionId, m]))
);

export function getRustbornMission(missionId: CampaignMissionId): AuthoredCampaignMission {
  const found = RUSTBORN_MISSION_BY_ID[missionId];
  if (!found) {
    throw new Error(`Unknown Rustborn mission "${missionId}".`);
  }
  return found;
}

// ============================================================================
// Shared-Battle & Cross-Campaign Reconciliation Contracts (docs/campaign/notes.md)
// ============================================================================

export interface RustbornSharedBattleContract {
  readonly key: string;
  readonly rustbornMissionId: CampaignMissionId;
  readonly counterpartMissionIds: readonly CampaignMissionId[];
  readonly mustAgree: readonly string[];
  readonly allowedToVary: readonly string[];
  readonly sharedAudioCueIds: readonly string[];
}

export const RUSTBORN_SHARED_BATTLES: readonly RustbornSharedBattleContract[] = Object.freeze([
  Object.freeze({
    key: 'acid_bridgehead',
    rustbornMissionId: 'rustborn-03',
    counterpartMissionIds: Object.freeze(['ironbloom-03'] as const),
    mustAgree: Object.freeze([
      'Union claims the half-mold while Rustborn weighs twelve contract tonnes of scrap without selling the mold.',
      'Suspended bridge piano plays the same plank chord heard from underneath in Rustborn and above in Ironbloom.',
    ]),
    allowedToVary: Object.freeze([
      'Clerk Bast’s weigh office may stand intact or collapse into the acid river independently in each book.',
      'Debrief stays on its own side of the bridge without assuming the other book’s clerk outcome.',
    ]),
    sharedAudioCueIds: Object.freeze(['comm:sfx:suspended-piano-plank']),
  }),
  Object.freeze({
    key: 'harbor_exchange',
    rustbornMissionId: 'rustborn-04',
    counterpartMissionIds: Object.freeze(['aurelia-04'] as const),
    mustAgree: Object.freeze([
      'Aurelia’s Auditor always takes the deed printer while Sunday’s town always clears the free span.',
      'Overhead impact printer is heard through two floors of concrete like a woodpecker from Rustborn’s lower lane.',
    ]),
    allowedToVary: Object.freeze([
      'One-coin road purchase price is an early discovery for a quick Scrapjack or a surprise at Mission 7 causeways.',
      'Coin may be carried to Mission 7 Registry or spent at the fish booth for one emergency lowering.',
    ]),
    sharedAudioCueIds: Object.freeze(['comm:sfx:rustborn-printer-concrete']),
  }),
  Object.freeze({
    key: 'terrace_mesa',
    rustbornMissionId: 'rustborn-06',
    counterpartMissionIds: Object.freeze(['aurelia-06'] as const),
    mustAgree: Object.freeze([
      'June meets Sunday at the kitchen screen door during lunch and recognizes the clean square under load.',
      'Both commands test the same three lift foundations (Sun, High, West) above the valley school scale.',
    ]),
    allowedToVary: Object.freeze([
      'Either command may be first to recognize the clean square; High and West may be verified in either order.',
      'Thermal vent at D1 may be sealed with the surveyor pancake gasket or suppressed by a Borehole Steam Rig.',
    ]),
    sharedAudioCueIds: Object.freeze(['comm:sfx:rustborn-printer-concrete', 'sfx:geotap_vent']),
  }),
  Object.freeze({
    key: 'day12_mine_road_relay',
    rustbornMissionId: 'rustborn-09',
    counterpartMissionIds: Object.freeze(['chitin-09', 'aurelia-09'] as const),
    mustAgree: Object.freeze([
      'Chitin Mantis Stalker hands the 31 kg singleton Bell to Rustborn Dune-Ripper Technical at 04:31.',
      'Rustborn Dune-Ripper Technical hands the Bell to Aurelia Valkyrie Skimmer at 04:46 with chair scrape and curtain reflection.',
      'Classroom window crossing matches the descending school and surviving tractor bell count from School’s out.',
    ]),
    allowedToVary: Object.freeze([
      'Crossing window spans 90s..138s based on 1..9 surviving tractors from rustborn-08.',
      'High gate may open via homing pigeon Bus lighthouse winch or Wrench-Rat capture of the landward booth.',
    ]),
    sharedAudioCueIds: Object.freeze([
      'sfx:relic_pickup',
      'chime:2note:rustborn',
      'comm:sfx:rustborn-tin-pavement-bell',
    ]),
  }),
]);

// ============================================================================
// #333 Rustborn Chapter Progression & Faction Restriction Audit
// ============================================================================

export interface RustbornChapterProgressionAudit {
  readonly passed: boolean;
  readonly errors: readonly string[];
  readonly chapterSummaries: ReadonlyArray<{
    readonly chapter: CampaignMissionIndex;
    readonly maxYardTier: number;
    readonly visibleTabs: readonly string[];
    readonly canPackYard: boolean;
    readonly packableFacilities: readonly string[];
    readonly fieldOnlyCoreObjective: boolean;
    readonly canManufactureCore: false;
  }>;
}

export function auditRustbornChapterProgression(): RustbornChapterProgressionAudit {
  const errors: string[] = [];
  const chapterSummaries: Array<{
    readonly chapter: CampaignMissionIndex;
    readonly maxYardTier: number;
    readonly visibleTabs: readonly string[];
    readonly canPackYard: boolean;
    readonly packableFacilities: readonly string[];
    readonly fieldOnlyCoreObjective: boolean;
    readonly canManufactureCore: false;
  }> = [];

  for (let i = 1; i <= 9; i++) {
    const ch = i as CampaignMissionIndex;
    const p = resolveCampaignChapterRoster('rustborn', ch);
    const hud = buildChapterRosterHudView(p);

    // Faction restrictions must hold in EVERY chapter (never sleeper, aegis_dome, skimmer, or upg_wall_t3).
    for (const forbidden of ['sleeper', 'aegis_dome', 'skimmer', 'upg_wall_t3']) {
      if (p.allowedBuildings.has(forbidden) || p.allowedUnits.has(forbidden) || p.allowedResearch.has(forbidden)) {
        errors.push(`ch${ch}:faction restriction leaked ${forbidden}`);
      }
    }

    if (ch === 1 && (hud.visibleTabs.length !== 0 || p.allowedUnits.has('towrig'))) {
      errors.push('ch1:must hide all production tabs and deny borrowed towrig production');
    }
    if (
      ch === 2 &&
      (!p.allowedBuildings.has('power') || !p.allowedUnits.has('droid') || p.allowedUnits.has('towrig'))
    ) {
      errors.push('ch2:expected power+droid without ch3 towrig leak');
    }
    if (
      ch === 3 &&
      (!p.allowedUnits.has('towrig') || !p.allowedResearch.has('upg_scrap_smelting') || p.maxYardTier < 2)
    ) {
      errors.push('ch3:expected Heavy Salvage Tow-Rig, Afterburner Kiln-Torches, and Scrap Stronghold T2');
    }
    if (
      ch === 4 &&
      (!p.allowedBuildings.has('radar') || !p.allowedUnits.has('engineer') || !p.allowedPowers.has('recon_sweep'))
    ) {
      errors.push('ch4:expected Salvaged Periscope Rig, Wrench-Rats, and Scrap-Dish Ping');
    }
    if (
      ch === 5 &&
      (!p.canPackYard ||
        !p.packableFacilities.has('factory') ||
        !p.packableFacilities.has('droidbay') ||
        !p.allowedUnits.has('mcv') ||
        !p.allowedDoctrines.has('rustborn_scrap_fortress') ||
        !p.allowedDoctrines.has('rustborn_diesel_convoy'))
    ) {
      errors.push('ch5:expected Yard/Barracks/Garage folding, Nomad Land-Train, and both Rustborn doctrines');
    }
    if (ch === 6 && (!p.allowedUnits.has('siege') || !p.allowedBuildings.has('geotap'))) {
      errors.push('ch6:expected Thunderhead Howitzers and Borehole Steam Rig');
    }
    if (
      ch === 7 &&
      (!p.allowedBuildings.has('artillery') ||
        !p.allowedResearch.has('upg_edict_overdrive') ||
        !p.allowedUnits.has('dropship'))
    ) {
      errors.push('ch7:expected Scrap-Howitzer Pits, Nitro-Diesel Redline, and Skybus');
    }
    if (ch === 8 && (p.maxYardTier !== 4 || !p.allowedUnits.has('leviathan'))) {
      errors.push('ch8:expected Tier-4 citadel and Rust-Crown War-Rig');
    }
    if (ch === 9 && (!p.fieldOnlyCoreObjective || p.canManufactureCore)) {
      errors.push('ch9:expected field-only Bell objective with core manufacturing banned');
    }

    chapterSummaries.push(
      Object.freeze({
        chapter: ch,
        maxYardTier: p.maxYardTier,
        visibleTabs: hud.visibleTabs,
        canPackYard: p.canPackYard,
        packableFacilities: Object.freeze([...p.packableFacilities]),
        fieldOnlyCoreObjective: p.fieldOnlyCoreObjective,
        canManufactureCore: p.canManufactureCore,
      })
    );
  }

  return Object.freeze({
    passed: errors.length === 0,
    errors: Object.freeze(errors),
    chapterSummaries: Object.freeze(chapterSummaries),
  });
}

// ============================================================================
// End-to-End Home <-> Mission Continuity & Strict Coil-Missing-At-Departure Check
// ============================================================================

export interface RustbornCampaignContinuityOptions {
  readonly streetName?: string;
  readonly survivingTractorsInM8?: number;
  readonly declineVisit3?: boolean;
}

export interface RustbornCampaignContinuityReport {
  readonly passed: boolean;
  readonly store: CampaignProfileStore;
  readonly ticketSkipsM2Wait: boolean;
  readonly portraitSkipsM5ClaimsTent: boolean;
  readonly resolvedStreetName: string;
  readonly isCustomStreetName: boolean;
  readonly coilPresentBeforePostM7Departure: boolean;
  readonly coilAtPostM7Departure: RustbornCoilDepartureInvariant;
  readonly coilAtM8Start: RustbornCoilDepartureInvariant;
  readonly coilAtM9Start: RustbornCoilDepartureInvariant;
  readonly survivingTractorsCarriedToM9: number;
  readonly bellCountCarriedToLastLift: number;
  readonly crossingWindowSecInM9: number;
  readonly finalCarryForward: RustbornHomeCarryForwardLedger;
}

/**
 * Verifies full Rustborn continuity across all 9 missions and 3 Rolling Garage home visits:
 *  - M1 -> Visit 1 -> M2 souvenir ticket carry-forward
 *  - M4 -> Visit 2 -> M5 stationary property portrait carry-forward
 *  - M7 -> Visit 3 -> M8 -> M9 -> Last Lift minted street address & tractor bell count
 *  - Strict Coil-missing-at-departure invariant matching `rustborn/home.ts`!
 */
export function verifyRustbornCampaignContinuity(
  options: RustbornCampaignContinuityOptions = {}
): RustbornCampaignContinuityReport {
  const streetName = options.streetName ?? 'NO END';
  const survivingTractors = Math.max(1, Math.min(9, Math.floor(options.survivingTractorsInM8 ?? 3)));
  let store = createFreshCampaignProfileStore('2026-11-01T06:00:00.000Z');

  // M1 -> Visit 1 -> M2..M4 -> Visit 2 -> M5..M7
  store = recordMissionVictory(store, {
    missionId: makeMissionId('rustborn', 1),
    difficulty: 'standard',
    durationSec: 540,
    storyFlags: RUSTBORN_MISSION_01.carryover.emittedFlags,
    timestampIso: '2026-11-01T07:00:00.000Z',
  }).store;

  const v1 = rehearseRustbornMileOfTeeth({ store, teethRaised: 4, timestampIso: '2026-11-01T08:00:00.000Z' });
  store = v1.store;
  const ticketSkipsM2Wait = resolveRustbornCarryForward(store.commands.rustborn).souvenirTicket.skipsTurnoutWaitInM2;

  for (const idx of [2, 3, 4] as const) {
    const m = RUSTBORN_MISSIONS[idx - 1];
    store = recordMissionVictory(store, {
      missionId: m.missionId,
      difficulty: 'standard',
      durationSec: 600 + idx * 60,
      storyFlags: m.carryover.emittedFlags,
      timestampIso: `2026-11-0${idx}T10:00:00.000Z`,
    }).store;
  }

  const v2 = rehearseRustbornLegalTender({
    store,
    photoOutcome: 'garden_fence_slowdown',
    timestampIso: '2026-11-05T11:00:00.000Z',
  });
  store = v2.store;
  const portraitSkipsM5ClaimsTent = resolveRustbornCarryForward(store.commands.rustborn).propertyPortrait
    .skipsClaimsTentInM5;

  for (const idx of [5, 6, 7] as const) {
    const m = RUSTBORN_MISSIONS[idx - 1];
    const extra: Record<string, boolean | string | number> =
      idx === 7
        ? { ...m.carryover.emittedFlags, 'rustborn.street_name': streetName, 'rustborn-07.street_name': streetName }
        : { ...m.carryover.emittedFlags };
    store = recordMissionVictory(store, {
      missionId: m.missionId,
      difficulty: 'standard',
      durationSec: 700 + idx * 60,
      storyFlags: extra,
      timestampIso: `2026-11-0${idx}T12:00:00.000Z`,
    }).store;
  }

  // Right before post-M7 Visit 3 departure: Coil is STILL present in garage.
  const coilBeforeV3 = resolveRustbornCoilInvariant(store.commands.rustborn, 'post_m7', false);
  const coilPresentBeforePostM7Departure = coilBeforeV3.coilPresentInGarage && !coilBeforeV3.coilMissingAtDeparture;

  // Visit 3 (completed OR declined) triggers strict Coil-missing-at-departure!
  const v3 = rehearseRustbornFirstDelivery({
    store,
    streetName,
    decline: options.declineVisit3,
    timestampIso: '2026-11-10T18:00:00.000Z',
  });
  store = v3.store;
  const coilAtPostM7Departure = v3.coilDeparture;
  const coilAtM8Start = resolveRustbornCoilInvariant(store.commands.rustborn, 'post_m7', true);

  // M8 School's out -> live #341 tractor pull & bell count carry-forward
  const m8Pull = rehearseRustborn08SchoolPull({ survivingTractors, useMechanicRecovery: survivingTractors > 1 });
  store = recordMissionVictory(store, {
    missionId: 'rustborn-08',
    difficulty: 'standard',
    durationSec: 1200,
    storyFlags: m8Pull.carryForwardFlags,
    timestampIso: '2026-11-11T15:00:00.000Z',
  }).store;
  const coilAtM9Start = resolveRustbornCoilInvariant(store.commands.rustborn, 'post_m7', false);

  // M9 On the front seat -> live #349 CoreRelay handoff consuming M8 tractor count!
  const m9Relay = rehearseRustborn09CoreRelay({ survivingTractorsFromM8: m8Pull.survivingTractors });
  store = recordMissionVictory(store, {
    missionId: 'rustborn-09',
    difficulty: 'standard',
    durationSec: 1320,
    storyFlags: {
      ...RUSTBORN_MISSION_09.carryover.emittedFlags,
      'rustborn.m9_crossing_window_sec': m9Relay.crossingWindowSec,
      'rustborn.m9_bell_count': m9Relay.bellCount,
    },
    timestampIso: '2026-11-12T04:46:00.000Z',
  }).store;

  const addr = resolvePrintedStreetAddressName(store.commands.rustborn);
  const finalCarryForward = resolveRustbornCarryForward(store.commands.rustborn);

  const passed =
    ticketSkipsM2Wait &&
    portraitSkipsM5ClaimsTent &&
    addr.streetName === (streetName.trim() || 'Route 04') &&
    coilPresentBeforePostM7Departure &&
    coilAtPostM7Departure.coilMissingAtDeparture &&
    !coilAtPostM7Departure.coilPresentInGarage &&
    coilAtPostM7Departure.axleSheetRolledEmpty &&
    coilAtM8Start.coilMissingAtDeparture &&
    coilAtM9Start.coilMissingAtDeparture &&
    m8Pull.passed &&
    m9Relay.passed &&
    m9Relay.crossingWindowSec === m8Pull.day12CrossingWindowSec &&
    m9Relay.bellCount === m8Pull.bellCount;

  return Object.freeze({
    passed,
    store,
    ticketSkipsM2Wait,
    portraitSkipsM5ClaimsTent,
    resolvedStreetName: addr.streetName,
    isCustomStreetName: addr.isCustomMintedName,
    coilPresentBeforePostM7Departure,
    coilAtPostM7Departure,
    coilAtM8Start,
    coilAtM9Start,
    survivingTractorsCarriedToM9: m8Pull.survivingTractors,
    bellCountCarriedToLastLift: m9Relay.bellCount,
    crossingWindowSecInM9: m9Relay.crossingWindowSec,
    finalCarryForward,
  });
}

// ============================================================================
// Matrix Verification Runners (composing missionKit.ts)
// ============================================================================

export function verifyRustbornMission(missionId: CampaignMissionId): AuthoredMissionMatrixSummary {
  return verifyAuthoredMissionMatrix(getRustbornMission(missionId));
}

export function verifyAllRustbornMissions(): readonly AuthoredMissionMatrixSummary[] {
  return Object.freeze(RUSTBORN_MISSIONS.map((m) => verifyAuthoredMissionMatrix(m)));
}
