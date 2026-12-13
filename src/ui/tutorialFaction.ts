import { PLAYABLE_FACTIONS, normalizeFactionId, type FactionId } from '../game/config.js';
import { getLocalizedFactionDesc, getLocalizedFactionName, getLocalizedFactionShort } from '../i18n/catalogFormat.js';
import { portraitUrl } from './holoPortrait.js';
import { openingTactic } from './tutorialAdvice.js';

export class TutorialFactionPicker {
  private readonly inputs = new Map<FactionId, HTMLInputElement>();
  private readonly root: HTMLElement;
  faction: FactionId = 'ironbloom';

  constructor(root: HTMLElement) {
    this.root = root;
    const choices = root.querySelector('.fm-commanders');
    if (!choices) return;
    for (const faction of PLAYABLE_FACTIONS) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'tutorial-faction';
      input.value = faction;
      input.setAttribute('aria-label', getLocalizedFactionName(faction));
      label.title = getLocalizedFactionName(faction);
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = portraitUrl(faction);
      const name = document.createElement('span');
      name.textContent = getLocalizedFactionShort(faction);
      label.append(input, img, name);
      choices.appendChild(label);
      this.inputs.set(faction, input);
      input.addEventListener('change', () => {
        if (input.checked) this.select(faction);
      });
    }
    this.select(this.faction);
  }

  select(choice?: string): void {
    this.faction = normalizeFactionId(choice);
    const input = this.inputs.get(this.faction);
    if (input) input.checked = true;
    const name = this.root.querySelector('.fm-faction-name');
    const desc = this.root.querySelector('.fm-faction-desc');
    const tip = this.root.querySelector('.fm-faction-tip');
    if (name) name.textContent = getLocalizedFactionName(this.faction);
    if (desc) desc.textContent = getLocalizedFactionDesc(this.faction);
    if (tip) tip.textContent = openingTactic(this.faction);
  }

  focus(): void {
    this.inputs.get(this.faction)?.focus();
  }
}
