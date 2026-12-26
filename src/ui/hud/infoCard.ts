/** All tactical, production and faction triggers share one native hint popover.
 * A content switch invalidates the previous presenter's own text cache.
 */
type InfoKind = 'build' | 'directive' | 'doctrine' | 'simple';
const presenters = new WeakMap<HTMLElement, InfoKind>();

export function hudInfoCard(host: HTMLElement | null): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const existing = document.getElementById('build-info-card');
  if (existing) return existing;
  const card = document.createElement('aside');
  card.id = 'build-info-card';
  card.className = 'comic-panel build-info-card';
  card.setAttribute('popover', 'hint');
  card.setAttribute('role', 'tooltip');
  card.setAttribute('aria-hidden', 'true');
  (host || document.body)?.appendChild(card);
  return card;
}

export function presenting(card: HTMLElement | null, kind: InfoKind): boolean {
  return !!card && presenters.get(card) === kind;
}

export function presentInfoCard(card: HTMLElement, kind: InfoKind): boolean {
  if (presenting(card, kind)) return false;
  presenters.set(card, kind);
  card.classList?.toggle('build-info-card', kind !== 'simple');
  card.classList?.toggle('hud-tooltip-popover', kind === 'simple');
  card.classList?.toggle('hudv2-info-card', kind === 'directive' || kind === 'doctrine');
  if (card.dataset) delete card.dataset.tone;
  return true;
}
