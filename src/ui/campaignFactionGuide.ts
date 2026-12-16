import { TILE_SIZE } from '../engine/math.js';
import type { CampaignCommandId, CampaignMissionDef, CampaignMissionId } from '../game/campaign/types.js';
import { BUILDINGS, POWERS, RESEARCH, UNITS, getDefName, getUiTabLabel, getYardTierName } from '../game/config.js';
import {
  computeFurnaceStacks,
  FACTION_MECHANICS_CONSTANTS as rules,
  type FactionBuildingLike,
} from '../game/sim/factionMechanics.js';
import { openingTactic } from './tutorialAdvice.js';

// Keep the guide a reader of public, local team information. In particular,
// there is no need to inspect the map, rival bases, or hidden resource deposits.
type GuideBuilding = Pick<FactionBuildingLike, 'id' | 'team' | 'x' | 'z' | 'hp'> &
  Partial<
    Pick<
      FactionBuildingLike,
      | 'type'
      | 'maxHp'
      | 'tx'
      | 'tz'
      | 'w'
      | 'h'
      | 'buildProgress'
      | 'poweredOff'
      | 'empTimer'
      | 'yardTier'
      | 'upgradingTier'
      | 'harmonicTier'
    >
  >;

export interface CampaignGuideState {
  readonly buildings?: readonly GuideBuilding[];
  readonly teams?: readonly {
    readonly powerProduced?: number;
    readonly powerConsumed?: number;
    readonly research?: ReadonlySet<string>;
    readonly queues?: { readonly research?: readonly { readonly id?: string | number; readonly type?: string }[] };
    readonly powerCooldowns?: { readonly recon_sweep?: number };
  }[];
}

export interface GuidePlacement {
  readonly type: string | null;
  readonly tx: number;
  readonly tz: number;
  readonly valid: boolean;
}

export interface FactionLesson {
  readonly title: string;
  readonly text: string;
  readonly informational?: boolean;
}

const opening: Record<CampaignCommandId, string> = {
  ironbloom: 'Keep the Cybertruck beside damaged vehicles. It repairs them as you travel.',
  glassbone:
    'Delta-Bikes cloak after four seconds without firing. Their first attack from hiding deals 35% more damage.',
  chitin: 'Stalkers pounce automatically. Bring the brood close together so the first one in has support.',
  aurelia: 'Pull back when a shield runs low. Five seconds without a hit lets it start recharging.',
  rustborn:
    'Drive your Technical over a scrap crate after a fight. It repairs damage and raises the survivor’s scrap tier.',
};

export function advanceTactic(faction: CampaignCommandId): string {
  return 'Ctrl + right-click to move and fight. ' + opening[faction];
}

const recon: Record<CampaignCommandId, string> = {
  ironbloom: 'Scan just before the attack. Marked enemies take 15% more damage.',
  glassbone: 'Include your own squad in the scan. It gains 20% damage and 15% range.',
  chitin: 'Scan the route ahead before a chase. Your brood moves 20% faster during the hunt.',
  aurelia: 'Catch an enemy in the scan to slow that faction’s production by 25%.',
  rustborn: 'Bring down a marked unit before the mark fades for 50 Vitrix, 20 Alloy and a scrap crate.',
};

// Keep the new tactic in the chapter introducing it, particularly where a
// later chapter has no production at all. No sequence of old tips on entry.
const tactics: Partial<Record<CampaignMissionId, readonly [string, string]>> = {
  'ironbloom-05': [
    'Face the front',
    'Anvil tanks take 25% less damage from the front and 15% more from the rear. Keep their noses toward the threat.',
  ],
  'ironbloom-06': [
    'Anchor the battery',
    'Select a Rail-Howitzer and choose Anchor. After 1.5 seconds it gains 35% range. Unanchor before moving.',
  ],
  'ironbloom-07': [
    'Extend the line',
    'A High-Tension Stanchion extends your building area. A nearby Pillbox fires 15% faster.',
  ],
  'ironbloom-08': [
    'Protect the Juggernaut',
    'Keep the armored front toward the defenders. A Cybertruck close behind can repair the hull between pushes.',
  ],
  'ironbloom-09': [
    'Hold both hinges',
    'Press 0 for Forty-Seven. Aim Great Gate toward the incoming raid and leave a K-9 Striker free to carry the Bell.',
  ],
  'glassbone-05': [
    'Feed a prism',
    'Keep idle Split-Prism Spires within 11 tiles of the firing spire. Each of up to two feeders adds 25% damage.',
  ],
  'glassbone-06': [
    'Hide a reserve',
    'Stop a squad within 10 tiles of a powered Refraction Relay-Node. Its veil can cloak even units that normally stay visible.',
  ],
  'glassbone-07': [
    'Strike from hiding',
    'Power an Obsidian Halo-Pylon. Its Phase-Null Pulse can cloak your own vehicles immediately for an ambush.',
  ],
  'glassbone-08': [
    'Bring the party home',
    'Press 0 for Pell. Leave a mirror by the stairs and keep it intact. Return to Sender recalls up to five nearby ground units.',
  ],
  'glassbone-09': [
    'Scout in silence',
    'A Delta-Bike can cloak while moving. Keep it out of fights for four seconds and save its opening strike for the next shutter.',
  ],
  'chitin-05': [
    'Grow a Ravager',
    'With a completed Synapse Cathedral, select a Mantis Stalker and choose Morph. Guard the cocoon for 4.5 seconds.',
  ],
  'chitin-06': [
    'Grow another feeding ground',
    'A powered Mycelial Node-Spire spreads roots and grows new Vitrix. Place it on a route your Grazers can reach safely.',
  ],
  'chitin-07': [
    'Hold the exposed bank',
    'Press 0 for Tik. Grow a Living District near the crossing and keep the brood by its heart. Nearby losses trigger healing.',
  ],
  'chitin-08': [
    'Change the front line',
    'With a completed Synapse Cathedral, Karkinos Crushers gain two new forms. Select a Crusher and choose Morph behind cover.',
  ],
  'chitin-09': [
    'Lay a living path',
    'A moving Sovereign Hive-Titan seeds roots within eight tiles. Keep the carrier close to the path it leaves.',
  ],
  'aurelia-05': [
    'Share the shield',
    'Pull damaged units inside a powered Celestial Aegis Projector. Its dome helps recharge their personal shields.',
  ],
  'aurelia-06': [
    'Keep a reserve',
    'At 150 spare power, Helios pays 8 Vitrix and 0.8 Alloy every second. Shield recovery is 35% faster.',
  ],
  'aurelia-07': [
    'Shelter the crews',
    'A shield hit by EMP takes eight seconds to start recovering. Rotate fresh guards in while the others recharge.',
  ],
  'aurelia-08': [
    'Protect the landing',
    'Scan the enemy before the barges arrive. A successful sweep slows reinforcement production by 25%.',
  ],
  'aurelia-09': [
    'Catch the light',
    'Press 0 for June. Take the Photograph before the skimmers lose shields. Keep them in frame for six seconds to restore what they lost.',
  ],
  'rustborn-05': [
    'Move the workshop',
    'Select your Junk-Forge Barracks or Diesel War-Garage and choose Pack Rig. Move the trailer to clear ground and choose Deploy.',
  ],
  'rustborn-06': [
    'Borrow power',
    'A Jumper-Cable Tower within five tiles of a substation or powered enemy building draws 45 extra power.',
  ],
  'rustborn-07': [
    'Keep the convoy supplied',
    'Deploy the workshop trailer near the crossing. A fresh rally point there saves reinforcements the long drive from camp.',
  ],
  'rustborn-08': [
    'Repair the lead rig',
    'Press 0 for Aunt Coil. Open her workshop beside the damaged tow rig to repair it with a spare part.',
  ],
  'rustborn-09': [
    'Keep the escort rolling',
    'Give the next scrap crate to the escort that already has one. The second tier adds 25% damage, but the vehicle explodes if lost.',
  ],
};

const complete = (b: GuideBuilding) => (b.buildProgress ?? 1) >= 1;
const online = (b: GuideBuilding) => complete(b) && !b.poweredOff && (b.empTimer ?? 0) <= 0;

function plannedBuilding(placement: GuidePlacement): FactionBuildingLike {
  const { tx, tz } = placement;
  const type = placement.type!;
  const { w, h } = BUILDINGS[type];
  return {
    id: -1,
    type,
    team: 0,
    tx,
    tz,
    x: (tx + w / 2) * TILE_SIZE,
    z: (tz + h / 2) * TILE_SIZE,
    w,
    h,
    hp: 1,
    maxHp: 1,
  };
}

// Ask the live furnace rule about a footprint, including a second turbine
// placed after the bunker. A preview never gets inserted into the match.
function furnaceGuide(own: readonly GuideBuilding[], placement?: GuidePlacement | null): string {
  const powers = own.filter((b) => b.type === 'power').map((b) => ({ ...b, type: 'power', maxHp: b.maxHp ?? b.hp }));
  const bays = own
    .filter((b) => b.type === 'droidbay')
    .map((b) => ({ ...b, type: 'droidbay', maxHp: b.maxHp ?? b.hp }));
  const preview =
    placement?.valid && (placement.type === 'power' || placement.type === 'droidbay')
      ? plannedBuilding(placement)
      : undefined;
  if (preview?.type === 'power') powers.push(preview);
  const active = bays.filter(online);
  const targets = preview?.type === 'droidbay' ? [preview] : active.length ? active : bays;
  const sim = { teams: [{ id: 0, faction: 'ironbloom', credits: 0 }], units: [], buildings: powers };
  const stacks = Math.max(0, ...targets.map((b) => computeFurnaceStacks(sim, b)));
  const gap = rules.ironbloom.furnaceMaxTileGap;
  if (!targets.length)
    return (
      'Keep the 3 × 4 UGV Assembly Bunker within ' +
      gap +
      ' tiles of a turbine, edge to edge. One speeds training by 20%, two by 35%.'
    );
  if (!powers.some(online))
    return 'The bunker needs an online turbine within ' + gap + ' tiles. The bonus starts when construction finishes.';
  if (!stacks)
    return preview
      ? 'Outside furnace range. Leave at most ' +
          gap +
          ' tiles between the bunker and an online turbine for 20% faster training.'
      : 'No furnace bonus. Another turbine within ' + gap + ' tiles of the bunker would speed training by 20%.';
  const subject = preview
    ? 'This layout gives'
    : targets.some(online)
      ? 'The bunker has'
      : 'Once complete, the bunker will have';
  return (
    subject +
    (stacks === 2
      ? ' the full 35% training bonus.'
      : ' a 20% training bonus. A second nearby turbine raises it to 35%.')
  );
}

function firstBase(
  faction: CampaignCommandId,
  own: readonly GuideBuilding[],
  team: NonNullable<CampaignGuideState['teams']>[number] | undefined,
  placement?: GuidePlacement | null
): FactionLesson {
  const plan = ['power', 'refinery', 'droidbay'];
  const missing = plan.find((type) => !own.some((b) => b.type === type && online(b)));
  const type = placement?.type && plan.includes(placement.type) ? placement.type : missing;
  const power = own.find((b) => b.type === 'power' && online(b));
  const tab = getUiTabLabel('structures', faction);
  const name = (id: string) => getDefName(BUILDINGS[id], faction);
  const training = 'Open ' + getUiTabLabel('droids', faction) + ' to train a ' + getDefName(UNITS.droid, faction) + '.';
  const incoming = own.find((b) => b.type === type && !complete(b));
  const offline = own.find((b) => b.type === type && complete(b) && !online(b));
  if (type && !placement?.type && offline) {
    return {
      title: name(type) + ' offline',
      text: offline.poweredOff
        ? 'Switch its power back on to restore production.'
        : 'The EMP has interrupted operations. Protect the building until power returns.',
    };
  }
  if (type && placement?.type && !placement.valid)
    return {
      title: 'Find clear ground',
      text:
        'This footprint is blocked. ' +
        (faction === 'ironbloom' && type !== 'refinery'
          ? 'Keep the turbine and bunker within 3 tiles of each other.'
          : 'Move the footprint onto clear ground inside your base.'),
    };
  let advice = openingTactic(faction);
  if (type === 'refinery') {
    advice =
      'A free ' + getDefName(UNITS.harvester, faction) + ' comes with it. Keep the road to the Vitrix field short.';
    if (faction === 'ironbloom') advice += ' Save space by the turbine for the bunker.';
    if (faction === 'chitin')
      advice = 'The Assimilator grows fresh Vitrix nearby. Keep a clear path to the crystals for its free Grazer.';
  } else if (faction === 'ironbloom') {
    advice = furnaceGuide(own, placement);
  } else if (faction === 'glassbone') {
    if (placement?.type === 'power') {
      const p = plannedBuilding(placement);
      const linked = own.some(
        (b) =>
          b.type === 'yard' &&
          online(b) &&
          Math.hypot(b.x - p.x, b.z - p.z) <= rules.glassbone.photonicLinkMaxTiles * TILE_SIZE
      );
      advice = linked
        ? 'In range of the Arcology. The link will increase Vitrix income when the cell comes online.'
        : 'Too far for a link. Keep the center within 16 tiles of the Arcology for more Vitrix per load.';
    } else if (power) {
      // Only links to the Arcology raise purity. Two cells can also be
      // linked to one another even though both are too far from the yard.
      const tier = own.find((b) => b.type === 'yard' && online(b))?.harmonicTier ?? 0;
      if (!tier) advice = 'No prism link yet. A cell within 16 tiles of the Arcology raises Vitrix purity.';
      else if (!type)
        advice = 'Shard Skimmers cloak between fights. Their first hit from hiding deals 35% more damage.';
      else
        advice =
          tier === 1
            ? 'Prism link active. The first link adds 5 percentage points to Vitrix purity.'
            : 'Two links at the Arcology give the full 10 extra percentage points of Vitrix purity.';
    }
  } else if (faction === 'chitin' && type !== 'power') {
    advice = type
      ? 'Plant the Incubator on seeded ground. With enough Alloy it recovers 12 HP per second on roots, twice the usual rate.'
      : 'Enemy units lost on roots or crystals return 20% of their Vitrix cost to the brood.';
  } else if (faction === 'aurelia' && power && team?.powerProduced !== undefined) {
    const spare = team.powerProduced - (team.powerConsumed ?? 0);
    advice =
      spare >= 150
        ? 'Helios is paying 8 Vitrix and 0.8 Alloy a second. Shields recharge 35% faster.'
        : spare >= 50
          ? 'Helios is paying 4 Vitrix a second. Keep 50 spare power for 20% faster shield recovery.'
          : 'Reach 50 spare power for 4 Vitrix a second and 20% faster shield recovery.';
  } else if (faction === 'rustborn') {
    if (type === 'power')
      advice = 'A Dynamo unlocks the Barracks. Even during a power shortage, Rustborn crews train at 80% speed.';
    else if (type)
      advice =
        'Leave a clear exit for your Gunners. After a fight, move them onto scrap crates to heal and gain a combat tier.';
    else advice = 'The first scrap crate raises a fighter’s maximum health and firing speed by 15% each.';
  }
  if (!type) return { title: 'Base online', text: advice + ' ' + training, informational: true };
  if (incoming && !placement?.type) return { title: 'Building ' + name(type), text: advice };
  return { title: placement?.type ? 'Place ' + name(type) : tab + ' · ' + name(type), text: advice };
}

export function factionLesson(
  mission: CampaignMissionDef,
  sim: CampaignGuideState,
  placement?: GuidePlacement | null
): FactionLesson | undefined {
  const { commandId, chapterPlans: plans, index } = mission;
  const tip = tactics[mission.id];
  if (tip) return { title: tip[0], text: tip[1], informational: true };
  if (mission.economy.basePreset === 'none' || !sim.buildings) return;
  const own = sim.buildings.filter((b) => b.team === 0 && b.hp > 0);
  const team = sim.teams?.[0];
  const built = (id: string) => own.some((b) => b.type === id && complete(b));
  const build = (id: string, text: string) => {
    const name = getDefName(BUILDINGS[id], commandId);
    if (own.some((b) => b.type === id && !complete(b))) return { title: 'Building ' + name, text };
    if (own.some((b) => b.type === id && !online(b)))
      return { title: name + ' offline', text: 'Restore power to bring it back online.' };
    return { title: getUiTabLabel('structures', commandId) + ' · ' + name, text };
  };
  if (index === 2 && ['power', 'refinery', 'droidbay'].every((type) => plans.buildings.includes(type)))
    return firstBase(commandId, own, team, placement);
  if (
    index === 3 &&
    plans.buildings.includes('extractor') &&
    plans.buildings.includes('factory') &&
    plans.research.length
  ) {
    if (!built('refinery'))
      return build('refinery', 'The refinery unlocks your scrap processor and supplies a harvester for Vitrix.');
    if (!built('extractor'))
      return build(
        'extractor',
        commandId === 'ironbloom'
          ? 'Place it within 3 tiles of a turbine. Heat improves scrap processing and turns excess Vitrix into Alloy at a better rate.'
          : commandId === 'rustborn'
            ? 'Your scrap processor works 15% faster. Keep its free salvager close to wrecks for a steady supply of Alloy.'
            : 'It comes with a salvager. Send a fighter for the marked workshop supplies once the processor is running.'
      );
    if (own.some((b) => b.type === 'yard' && (b.upgradingTier ?? 0) === 2))
      return {
        title: 'Headquarters upgrading',
        text: 'Keep the workshop road clear for your salvager. Vehicle production unlocks at the next tier.',
      };
    if (!own.some((b) => b.type === 'yard' && (b.yardTier ?? 1) >= 2))
      return {
        title: 'Upgrade to ' + getYardTierName(2, commandId),
        text: 'Select headquarters for the tier upgrade. The marked workshop supplies can help cover the cost.',
      };
    if (!built('factory'))
      return build(
        'factory',
        commandId === 'ironbloom'
          ? 'Place it within 3 tiles of the turbine for 20% faster vehicle production. Two turbines give 35%.'
          : 'Your factory unlocks vehicle production. Leave a clear route out for new crews.'
      );
    const id = plans.research[0];
    if (team?.research?.has(id)) return;
    const missing = RESEARCH[id].prereq?.find((type) => !built(type));
    if (missing) return build(missing, 'This building unlocks ' + getDefName(RESEARCH[id], commandId) + '.');
    return {
      title:
        (team?.queues?.research?.some((order) => order.id === id || order.type === id)
          ? 'Researching '
          : getUiTabLabel('research', commandId) + ' · ') + getDefName(RESEARCH[id], commandId),
      text: {
        rustborn: 'This research increases the Alloy from each scrap load by 15% and processing capacity by 25%.',
        ironbloom:
          'This research reinforces all your walls. Build them beside a Pillbox to increase its armor and firing speed.',
        chitin:
          'After research, the brood takes 15% less damage on roots and crystals. Fight on ground the Nexus has seeded.',
        glassbone:
          'Crystal research improves both processing capacity and yield. Link a second Prism-Cell for even more Vitrix per load.',
        aurelia:
          'This research raises refinery capacity by 25%. Keep 50 power spare to process Vitrix another 10% faster.',
      }[commandId],
    };
  }
  if (index === 4 && plans.powers.includes('recon_sweep')) {
    if ((team?.powerCooldowns?.recon_sweep ?? 0) > 0) return;
    const scan = getDefName(POWERS.recon_sweep, commandId);
    if (!own.some((b) => b.type === 'radar' && online(b)))
      return build('radar', 'Power the radar to unlock ' + scan + '. ' + recon[commandId]);
    return { title: scan, text: recon[commandId] };
  }
}
