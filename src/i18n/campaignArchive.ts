import { keepTrying } from '../engine/pageLoader.js';
import type { MessageCatalog, SupportedLocale } from './types.js';

export * from './campaignTranscripts.js';

const loadedCampaignBundles = new Map<SupportedLocale, MessageCatalog>();

/** Archived transcripts are for the authoring tools, outside the live game catalog. */
export async function loadCampaignLocaleCatalog(locale: SupportedLocale): Promise<MessageCatalog> {
  const cached = loadedCampaignBundles.get(locale);
  if (cached) return cached;

  const archives = import.meta.glob<{ default: MessageCatalog }>('./locales/*/campaign.json');
  const loader = archives[`./locales/${locale}/campaign.json`];
  if (!loader) {
    return Object.freeze({});
  }
  const mod = await keepTrying(loader);
  const frozen = Object.freeze({ ...mod.default });
  loadedCampaignBundles.set(locale, frozen);
  return frozen;
}
