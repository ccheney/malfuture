import { UNITS, getDefName, type FactionId } from '../game/config.js';
import { FACTION_MECHANICS_CONSTANTS as rules } from '../game/sim/factionMechanics.js';
import { t } from '../i18n/format.js';

// The menu previews the same opening tactic the coach shows during placement.
export function openingTactic(faction: FactionId): string {
  switch (faction) {
    case 'ironbloom':
      return t(
        'uiHud.ftue.base.ironbloom',
        { tiles: rules.ironbloom.furnaceMaxTileGap },
        'Production buildings within {tiles} tiles of a turbine train units faster. Leave room beside it for your bunker.'
      );
    case 'glassbone':
      return t(
        'uiHud.ftue.base.glassbone',
        { tiles: rules.glassbone.photonicLinkMaxTiles },
        'A Prism-Cell within {tiles} tiles of your yard links to it. That link increases the credits you earn from each load of Vitrix.'
      );
    case 'chitin':
      return t(
        'uiHud.ftue.base.chitin',
        undefined,
        'Your nexus and refinery spread Vitrix roots. Buildings on roots repair themselves twice as fast.'
      );
    case 'aurelia':
      return t(
        'uiHud.ftue.base.aurelia',
        { power: rules.aurelia.heliosTier1Power, income: rules.aurelia.heliosTier1VtxPerSec },
        'Keeping {power} spare power earns {income} extra credits per second and speeds up shield recovery.'
      );
    case 'rustborn':
      return t(
        'uiHud.ftue.base.rustborn',
        undefined,
        'Scrap smelters work faster for Rustborn. A short route from the scrapyard keeps them supplied and your crews safe.'
      );
  }
}

export function fieldTactic(faction: FactionId): string {
  switch (faction) {
    case 'ironbloom':
      return t(
        'uiHud.ftue.field.ironbloom',
        undefined,
        'A turret near a turbine fires faster. Covering the refinery road protects both buildings from raids.'
      );
    case 'glassbone':
      return t(
        'uiHud.ftue.field.glassbone',
        undefined,
        'Skimmers cloak between fights and hit harder from hiding. They can ambush raiders as they enter turret range.'
      );
    case 'chitin':
      return t(
        'uiHud.ftue.field.chitin',
        undefined,
        'Fights on Vitrix favor your swarm. Kills on roots or crystals return credits, so a turret near the field helps fund replacements.'
      );
    case 'aurelia':
      return t(
        'uiHud.ftue.field.aurelia',
        undefined,
        'Shielded defenses give your troops time to recharge. After an EMP, shields take longer to recover.'
      );
    case 'rustborn':
      return t(
        'uiHud.ftue.field.rustborn',
        undefined,
        'Your turret hits groups. After a raid, nearby fighters can collect scrap crates to heal and gain permanent combat bonuses.'
      );
  }
}

export function economyTactic(faction: FactionId): string {
  switch (faction) {
    case 'ironbloom':
      return t(
        'uiHud.ftue.economy.ironbloom',
        { scout: getDefName(UNITS.scout, faction) },
        'Your {scout} repairs nearby friendly vehicles. It can patch up damaged haulers between trips.'
      );
    case 'glassbone':
      return t(
        'uiHud.ftue.economy.glassbone',
        undefined,
        'Glassbone harvests quickly but has fragile vehicles. A safe route behind your defenses can earn more than a shortcut through enemy territory.'
      );
    case 'chitin':
      return t(
        'uiHud.ftue.economy.chitin',
        undefined,
        'Your refinery grows fresh Vitrix nearby. Short trips to those crystals help pay for a steady stream of reinforcements.'
      );
    case 'aurelia':
      return t(
        'uiHud.ftue.economy.aurelia',
        undefined,
        'Your harvesters glide over water. A crystal field across the river may be closer than one along the road.'
      );
    case 'rustborn':
      return t(
        'uiHud.ftue.economy.rustborn',
        undefined,
        'Both your barracks and vehicle factory can pack up and move. When the scrapyard runs dry, production can follow the convoy.'
      );
  }
}
