import type { SimUnitState } from './stateTypes.js';

// The typed public fields still feed commands, views, save records, and compact
// network rows. A single prototype owns the accessors for every live unit.
// Literal construction keeps the hot fields in V8's fast-property layout.
const harvest = {
  cargo: 0,
  cargoValue: 0,
  cargoViridian: 0,
  cargoVoltaic: 0,
  cargoStarfire: undefined,
  cargoVariant: 0,
  harvestAccum: 0,
  scoopPhase: 0,
  unloadTimer: 0,
  targetCrystal: null,
  harvestAnchor: null,
  targetRefineryId: null,
  targetScrapId: null,
  targetSmelterId: null,
  cargoCapacity: 0,
  harvestRate: 0,
  unloadTime: 3,
} satisfies Partial<SimUnitState>;
const lift = {
  boardTargetId: undefined,
  passengers: undefined,
  passengerCount: undefined,
  liftOrigin: undefined,
  dropTarget: undefined,
  liftCooldown: undefined,
} satisfies Partial<SimUnitState>;
const effects = {
  harpoonCooldown: undefined,
  harpoonedTimer: undefined,
  harpoonedById: undefined,
  harpoonSlowMult: undefined,
  morphing: undefined,
  morphTargetType: undefined,
  morphProgress: undefined,
  morphArmorMult: undefined,
  mirageDecoyCooldown: undefined,
  isDecoy: undefined,
  decoyTimer: undefined,
  decoyOwnerId: undefined,
  decoyDamageMult: undefined,
  isBroodling: undefined,
  broodlingTimer: undefined,
  corrosionStacks: undefined,
  corrosionTimer: undefined,
  thermalMarkMult: undefined,
  thermalMarkTimer: undefined,
  preyMarkTimer: undefined,
  preyHuntTimer: undefined,
  preySpeedMult: undefined,
  bountyMarkTeam: undefined,
  bountyTimer: undefined,
  burnTimer: undefined,
  burnDps: undefined,
  slagSlowMult: undefined,
  slagSlowTimer: undefined,
  magneticSlowTimer: undefined,
  magneticSlowMult: undefined,
  sightJamTimer: undefined,
  sightJamMult: undefined,
  orbitalMirrorTimer: undefined,
  orbitalMirrorDmgMult: undefined,
  orbitalMirrorRangeMult: undefined,
} satisfies Partial<SimUnitState>;

export type HarvesterComponent = Pick<SimUnitState, keyof typeof harvest> & {
  badCrystalCooldown: Map<number, number>;
  badScrapCooldown: Map<number, number>;
};
export type AirliftComponent = Pick<SimUnitState, keyof typeof lift>;
export type UnitFactionStatus = Pick<SimUnitState, keyof typeof effects>;

export function createHarvester(capacity: number, rate: number, unload: number): HarvesterComponent {
  return {
    ...harvest,
    cargoCapacity: capacity,
    harvestRate: rate,
    unloadTime: unload,
    badCrystalCooldown: new Map(),
    badScrapCooldown: new Map(),
  };
}
export function createDropship(): AirliftComponent {
  return { ...lift, passengerCount: 0, liftCooldown: 0 };
}

export const unitPrototype = {};

function install<Fields extends object>(
  defaults: Partial<Fields>,
  read: (unit: SimUnitState) => Fields | null,
  allocate: (unit: SimUnitState) => Fields
) {
  for (const key of Object.keys(defaults) as (keyof Fields & string)[]) {
    const inactive = defaults[key];
    Object.defineProperty(unitPrototype, key, {
      get(this: SimUnitState) {
        const component = read(this);
        return component ? component[key] : inactive;
      },
      set(this: SimUnitState, value: Fields[typeof key]) {
        let component = read(this);
        if (!component) {
          // Save and guest decoders clear absent effects with inactive values.
          // Team 0 is a real mark owner, unlike an expired zero-second timer.
          if (
            value == null ||
            value === inactive ||
            value === false ||
            (value === 0 && key !== 'bountyMarkTeam') ||
            (value === 1 && key.endsWith('Mult'))
          )
            return;
          component = allocate(this);
        }
        component[key] = value;
      },
    });
  }
}

install<HarvesterComponent>(
  harvest,
  (u) => u.harvester,
  (u) => (u.harvester = createHarvester(0, 0, 3))
);
install<AirliftComponent>(
  lift,
  (u) => u.airlift,
  (u) => (u.airlift = { ...lift })
);
install<UnitFactionStatus>(
  effects,
  (u) => u.factionFx,
  (u) => (u.factionFx = { ...effects })
);
Object.freeze(unitPrototype);

type Inherited = keyof typeof harvest | keyof typeof lift | keyof typeof effects;
// A JavaScript literal's __proto__ establishes its prototype at creation.
// TypeScript does not include inherited properties in its inferred type.
export function liveUnit(record: Omit<SimUnitState, Inherited> & { __proto__: typeof unitPrototype }): SimUnitState {
  return record as typeof record & SimUnitState;
}
