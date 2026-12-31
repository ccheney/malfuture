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
        'Leave space near your turbine for a bunker. Any production building within {tiles} tiles trains units faster.'
      );
    case 'glassbone':
      return t(
        'uiHud.ftue.base.glassbone',
        { tiles: rules.glassbone.photonicLinkMaxTiles },
        'Place a Prism-Cell within {tiles} tiles of your yard to link them and earn more credits from each load of Vitrix.'
      );
    case 'chitin':
      return t(
        'uiHud.ftue.base.chitin',
        undefined,
        'Buildings repair themselves twice as fast on the Vitrix roots spreading out from your nexus and refinery.'
      );
    case 'aurelia':
      return t(
        'uiHud.ftue.base.aurelia',
        { power: rules.aurelia.heliosTier1Power, income: rules.aurelia.heliosTier1VtxPerSec },
        'Keep {power} power in reserve to earn {income} extra credits per second and recharge shields faster.'
      );
    case 'rustborn':
      return t(
        'uiHud.ftue.base.rustborn',
        undefined,
        'Rustborn smelters burn through scrap fast. A short haul from the scrapyard keeps them fed and your crews out of danger.'
      );
  }
}

export function fieldTactic(faction: FactionId): string {
  switch (faction) {
    case 'ironbloom':
      return t(
        'uiHud.ftue.field.ironbloom',
        undefined,
        'A turret beside a turbine fires faster, so put them along the refinery road to fend off raids.'
      );
    case 'glassbone':
      return t(
        'uiHud.ftue.field.glassbone',
        undefined,
        'Skimmers cloak between fights and hit harder from hiding. Wait until raiders enter turret range to spring the ambush.'
      );
    case 'chitin':
      return t(
        'uiHud.ftue.field.chitin',
        undefined,
        'Kills on Vitrix roots or crystals earn credits, so a turret covering the field can help pay for replacements.'
      );
    case 'aurelia':
      return t(
        'uiHud.ftue.field.aurelia',
        undefined,
        'Fall back behind shielded defenses to recharge. Give your troops extra time if an EMP hit them.'
      );
    case 'rustborn':
      return t(
        'uiHud.ftue.field.rustborn',
        undefined,
        'Your turret hits groups of raiders. Collect their scrap crates afterward to heal and gain permanent combat bonuses.'
      );
  }
}

export function economyTactic(faction: FactionId): string {
  switch (faction) {
    case 'ironbloom':
      return t(
        'uiHud.ftue.economy.ironbloom',
        { scout: getDefName(UNITS.scout, faction) },
        'Station your {scout} along the haul route so it can repair passing vehicles between trips.'
      );
    case 'glassbone':
      return t(
        'uiHud.ftue.economy.glassbone',
        undefined,
        'Glassbone harvesters work fast but are fragile. A safe route behind your defenses can pay better than a risky shortcut.'
      );
    case 'chitin':
      return t(
        'uiHud.ftue.economy.chitin',
        undefined,
        'Harvesters make short trips to the Vitrix growing around your refinery, keeping credits flowing for reinforcements.'
      );
    case 'aurelia':
      return t(
        'uiHud.ftue.economy.aurelia',
        undefined,
        'A field across the river may be closer than one down the road, since your harvesters can glide over water.'
      );
    case 'rustborn':
      return t(
        'uiHud.ftue.economy.rustborn',
        undefined,
        'When a scrapyard runs dry, pack up your barracks and vehicle factory so they can follow the convoy.'
      );
  }
}
