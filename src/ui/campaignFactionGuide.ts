import { TILE_SIZE } from '../engine/math.js';
import { objectiveDoneFlag } from '../game/campaign/runtime/liveMissionBuilder.js';
import type { CampaignScenarioEngine } from '../game/campaign/runtime/scenarioEngine.js';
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
  readonly campaignRuntime?: Pick<CampaignScenarioEngine, 'getFlag'> | null;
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
  ironbloom: 'Bring both buses to Gate 47 with a K-9 Striker or the Cybertruck. Keep them together at the gate.',
  glassbone:
    'One Delta-Bike can carry the medicine while the other holds Parking. The ambulance bay offers a detour around Old Stop.',
  chitin: 'Stalkers pounce automatically. Let an injured Stalker heal fully on the green before the next fight.',
  aurelia: 'Pull back when a shield runs low. Five seconds without a hit lets it start recharging.',
  rustborn: 'Keep the damaged Technical with the Tow-Rig. The garage needs both vehicles back for repairs.',
};

export function advanceTactic(faction: CampaignCommandId): string {
  return 'Ctrl + right-click open ground to move and fight. ' + opening[faction];
}

const recon: Record<CampaignCommandId, string> = {
  ironbloom: 'Sweep either platform before the attack. Marked enemies take 15% more damage.',
  glassbone: 'Center the scan on Records. Allies inside gain 20% damage and 15% range.',
  chitin: 'Scan a ventilation fan. Your brood moves 20% faster during the hunt.',
  aurelia: 'Scan the deed trailer as your Hostile Auditor reaches its toll. Board before the scan fades.',
  rustborn:
    'Ping the bluff first. Bring down a marked unit before the mark fades for 50 Vitrix, 20 Alloy and a scrap crate.',
};

// Keep the new tactic in the chapter introducing it, particularly where a
// later chapter has no production at all. No sequence of old tips on entry.
type Tactic = readonly [title: string, text: string, scope?: 'opening'];
const tactics: Partial<Record<CampaignMissionId, Tactic>> = {
  'ironbloom-05': [
    'Capture the power house',
    'Select an Arc-Welder Spider on its own. Right-click the power house to capture it. Keep your guns off the plant.',
    'opening',
  ],
  'ironbloom-06': [
    'Anchor the battery',
    'Move a Rail-Howitzer to a marked terrace. Choose Anchor, wait 1.5 seconds, then right-click the loader. Unanchor to move.',
    'opening',
  ],
  'ironbloom-07': [
    'Extend the line',
    'Each powered High-Tension Stanchion extends your building area. Start at the Yard and keep the chain connected.',
  ],
  'ironbloom-08': [
    'Protect the cutter carts',
    'Clear the guards before parking a marked cart on the rod. Keep it still for twelve seconds. New Cybertrucks carry no cutters.',
  ],
  'ironbloom-09': [
    'Hold both hinges',
    'Press 0 for Forty-Seven. Aim The Great Gate toward the raid. Keep guards behind him and a K-9 Striker free for the Bell.',
  ],
  'glassbone-05': [
    'Collect the witnesses',
    'Clear a switch and one matching caller. Each vehicle can carry one witness back to dispatch before its next pickup.',
  ],
  'glassbone-06': [
    'Read the drowned streets',
    'Pair a Refraction Dart with a ground observer at the marked sites. The diver’s print lets the Dart work alone.',
    'opening',
  ],
  'glassbone-07': [
    'Keep the rear car intact',
    'Hold fire on the train. Station a Gyro-Node by the wash siding to read the seal once the rear car stops.',
  ],
  'glassbone-08': [
    'Light the stairs',
    'Press 0 for Pell. Use Street Eyes at one lamp and leave a Gyro-Node at the other. A Node can repair Pell in eight seconds.',
  ],
  'glassbone-09': [
    'Pass the shutters',
    'Give the Bell to a Prism Gyro-Node. Keep it in a separate squad so the crew holding a bolt stays put when the carrier moves.',
  ],
  'chitin-05': [
    'Grow a Ravager',
    'Once the Synapse Cathedral is complete, select a Mantis Stalker and choose Morph Ravager. Guard the cocoon for 4.5 seconds.',
  ],
  'chitin-06': [
    'Beat the rising tide',
    'The first pickup starts the tide. Gather four ground fighters at each ward, or send a Weaver Mite and a Grazer.',
  ],
  'chitin-07': [
    'Hold both banks',
    'Press 0 for Tik. Grow a Living District beside a threatened nest. Its heart heals nearby guards for up to 40 seconds.',
  ],
  'chitin-08': [
    'Brace the galleries',
    'With a Synapse Cathedral, select a Karkinos Crusher and choose Morph Arachnid. A Spore-Mortar can close an evacuated gallery.',
  ],
  'chitin-09': [
    'Clear a dry crossing',
    'Select a Myriapod Grazer and right-click the roots ahead of the Bell. Leave a separate patch of green for injured escorts.',
  ],
  'aurelia-05': [
    'Make room for Unlisted',
    'Guard both platforms. Two Enforcers at either luggage lift or one Hostile Auditor at the hotel can make room for the fifth train.',
  ],
  'aurelia-06': [
    'Launch the survey',
    'Select the Orbital Starshield Port. Build the Starship stack, then the five satellites. Launch Starship and protect the port.',
  ],
  'aurelia-07': [
    'Carry the vote',
    'Send the same ground courier from the sundial to the broadcast court. Guard both nurseries and the charge hall during the vote.',
  ],
  'aurelia-08': [
    'Fly the Auditors',
    'Select the Auditors and right-click a Halo Barge. Fly at least eight tiles, then choose Unload. Keep a spare Auditor for the desk.',
    'opening',
  ],
  'aurelia-09': [
    'Catch the light',
    'Press 0 for June. At the projector, use 05:17 Photograph on an escort with at least half its shield. Keep it in frame for six seconds.',
    'opening',
  ],
  'rustborn-05': [
    'Move Sunday’s Yard',
    'Select the original Convoy Rig-Citadel and choose Pack to Land-Train. Deploy at the saddle, then pack again for the oasis.',
  ],
  'rustborn-06': [
    'Keep both scales steady',
    'Leave one Tow-Rig at the valley scale. Move another to each square with a Thunderhead Howitzer nearby for cover.',
  ],
  'rustborn-07': [
    'Staff the toll plates',
    'Deploy the spare Nomad Land-Train on the middle island. Leave a separate vehicle on each plate. Tow-Rigs count too.',
  ],
  'rustborn-08': [
    'Repair the tractors',
    'Press 0 for Aunt Coil. Group the damaged tractors beside her and open Roadside Workshop. They can share each spare part.',
  ],
  'rustborn-09': [
    'Clear the passing bay',
    'Bring two Tow-Rigs to the wrecks and keep a Dune-Ripper Technical free for the Bell. Only another Technical can recover it.',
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
  const troop = getDefName(UNITS.droid, faction);
  const training =
    'Open ' +
    getUiTabLabel('droids', faction) +
    ' to train ' +
    (faction === 'glassbone'
      ? 'a pair of ' + troop + 's for each of two pharmacies'
      : faction === 'aurelia'
        ? 'two ' + troop + 's'
        : 'a ' + troop) +
    '.';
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
  if (tip) {
    const [title, text, scope] = tip;
    // Completed objectives remain complete on checkpoint restore. Avoid
    // directing the player back to a captured plant or demolished loader.
    if (scope === 'opening' && sim.campaignRuntime?.getFlag(objectiveDoneFlag(mission.objectives[0].id))) return;
    return { title, text, informational: true };
  }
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
