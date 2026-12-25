import { graphicsChipKind, graphicsChipName } from '../engine/graphicsChip.js';
import { t } from '../i18n/index.js';

/** The settings row: the chip's name, or plainly that there is none at work. */
export function graphicsChipLabel(renderer: string): string {
  const name = graphicsChipName(renderer);
  if (graphicsChipKind(renderer) !== 'software') return name;
  return t('uiFront.settings.graphicsChipSoftware', { name }, `None: drawn in software (${name})`);
}
