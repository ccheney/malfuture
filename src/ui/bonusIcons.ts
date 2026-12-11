/**
 * Compact 14x14 vector icons for Inspector buff/status chips and Core Vault bonus chips.
 * Keeps dense bonus rows to a single compact strip while full text appears on hover.
 */

export type BonusIconKind =
  | 'shield'
  | 'damage'
  | 'speed'
  | 'optics'
  | 'aura'
  | 'yield'
  | 'repair'
  | 'emp'
  | 'hazard'
  | 'drop'
  | 'chain'
  | 'veterancy'
  | 'trait';

const BONUS_ICON_SVGS: Readonly<Record<BonusIconKind, string>> = {
  shield:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8 13.2 4v3.8c0 3.2-2.2 5.4-5.2 6.4-3-1-5.2-3.2-5.2-6.4V4L8 1.8z"/></svg>',
  damage:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/><path d="M8 1.5v2.4M8 12.1v2.4M1.5 8h2.4M12.1 8h2.4"/><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none"/></svg>',
  speed:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 4.2 6.8 8l-4.6 3.8M8.2 4.2 12.8 8l-4.6 3.8"/></svg>',
  optics:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.6 8s2.4-4 6.4-4 6.4 4 6.4 4-2.4 4-6.4 4-6.4-4-6.4-4z"/><circle cx="8" cy="8" r="1.8"/></svg>',
  aura: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="8,1.8 9.8,5.8 14.2,6.3 10.9,9.2 11.8,13.6 8,11.4 4.2,13.6 5.1,9.2 1.8,6.3 6.2,5.8"/></svg>',
  yield:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="8,1.6 13,5.2 11.2,13.6 4.8,13.6 3,5.2"/><path d="M8 1.6v12M3 5.2h10"/></svg>',
  repair:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.8v10.4M2.8 8h10.4"/></svg>',
  emp: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="9.2,1.6 3.6,9 7.8,9 6.8,14.4 12.4,7 8.2,7"/></svg>',
  hazard:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2 14.2 13.2H1.8L8 2z"/><path d="M8 6.2v3.3"/><circle cx="8" cy="11.4" r="0.8" fill="currentColor" stroke="none"/></svg>',
  drop: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v8.2M4.8 7.4 8 10.6l3.2-3.2M2.5 13.5h11"/></svg>',
  chain:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="3.2" cy="8" r="1.7"/><circle cx="12.4" cy="3.8" r="1.7"/><circle cx="12.4" cy="12.2" r="1.7"/><path d="M4.8 7.3 10.8 4.5M4.8 8.7 10.8 11.5"/></svg>',
  veterancy:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.2 8 2.6l5 3.6M3 10.4 8 6.8l5 3.6M3 14 8 10.4l5 3.6"/></svg>',
  trait:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="8,2.2 13.8,8 8,13.8 2.2,8"/><circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none"/></svg>',
};

export function classifyBonusIcon(
  label: string,
  tone?: string,
  kind?: string,
  explicitIcon?: BonusIconKind
): BonusIconKind {
  if (explicitIcon && explicitIcon in BONUS_ICON_SVGS) return explicitIcon;
  if (tone === 'veterancy') return 'veterancy';
  if (tone === 'cover') return 'shield';
  if (tone === 'repair') return 'repair';
  if (tone === 'emp' || tone === 'power') return 'emp';
  if (tone === 'harvest') return 'yield';

  const s = String(label || '').toLowerCase();
  if (/(drop|bunker|orbital|catalyst|skydrop|strike)/.test(s)) return 'drop';
  if (/(chain|beam|prism|arc)/.test(s)) return 'chain';
  if (/(emp|stun|power|jam|lock)/.test(s)) return 'emp';
  if (/(rad|corros|hazard|cryo|chill|slow|acid)/.test(s)) return 'hazard';
  if (/(repair|regen|heal|spore)/.test(s)) return 'repair';
  if (/(aura|ironclad|leviathan|relic|vault|supercharge|doctrine|edict|directive|overdrive)/.test(s)) return 'aura';
  if (/(sight|optic|range|rng|radar|recon|starshield|sensor|stealth|cloak)/.test(s)) return 'optics';
  if (/(rof|ballistic|speed|build|reload|accel|rapid|swift|cd)/.test(s)) return 'speed';
  if (/(dmg|damage|shell|slag|splash|firepower|pierc|weapon|blueprint|gun|cannon)/.test(s)) return 'damage';
  if (/(hp|armor|plate|carapace|shield|hull|bunker|fort|wall|def|cover)/.test(s)) return 'shield';
  if (/(vtx|vitrix|alloy|aly|yield|harvest|salvage|cargo|credit|income|silo|economy)/.test(s)) return 'yield';
  if (/(vet|elite|hero|rank)/.test(s)) return 'veterancy';
  if (kind === 'debuff') return 'hazard';
  return 'trait';
}

export function getBonusIconSvg(label: string, tone?: string, kind?: string, explicitIcon?: BonusIconKind): string {
  return BONUS_ICON_SVGS[classifyBonusIcon(label, tone, kind, explicitIcon)];
}
