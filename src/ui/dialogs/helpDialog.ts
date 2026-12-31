import { mountView } from '../deferredDom.js';
import { listenerOptions } from '../lifetime.js';
import { t } from '../../i18n/format.js';
import { formatEntityDisplayName } from '../../i18n/simFormat.js';
import { formatKeyCodeLabel } from '../../game/input.js';
import { getManualHotkeys, filterManualHotkeys } from './viewModels.js';
import type { DialogsController } from './controller.js';

export function bindHelpControls(this: DialogsController): void {
  if (this.helpHotkeyFilter) {
    this.helpHotkeyFilter.addEventListener(
      'input',
      () => {
        this._helpQuery = this.helpHotkeyFilter?.value || '';
        this._renderHelpHotkeys();
      },
      listenerOptions(this)
    );
  }
  if (this.helpHotkeyCats) {
    this.helpHotkeyCats.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-cat]');
        if (!btn) return;
        this._helpCategory = btn.dataset.cat || 'ALL';
        for (const el of this.helpHotkeyCats?.querySelectorAll<HTMLButtonElement>('[data-cat]') || []) {
          const active = el === btn;
          el.classList.toggle('on', active);
          el.classList.toggle('active', active);
          el.setAttribute('aria-pressed', String(active));
        }
        this._renderHelpHotkeys();
        this.onUiClick();
      },
      listenerOptions(this)
    );
  }
  this._renderHelpHotkeys();
}

export function renderHelpHotkeys(this: DialogsController): void {
  const all = getManualHotkeys(this._helpFaction, this._keybinds);
  const filtered = filterManualHotkeys(all, this._helpQuery, this._helpCategory);
  if (this.helpHotkeyCount) {
    this.helpHotkeyCount.textContent = t(
      'uiFront.manual.bindingsCount',
      { shown: filtered.length, total: all.length },
      `${filtered.length} / ${all.length} BINDINGS`
    );
  }
  if (this.helpHotkeyRows) {
    this.helpHotkeyRows.replaceChildren();
    for (const entry of filtered) {
      const row = document.createElement('div');
      row.className = 'row hk';
      const keysWrap = document.createElement('span');
      keysWrap.className = 'hk-keys';
      for (const keyText of entry.keys) {
        const kSpan = document.createElement('span');
        kSpan.className = 'k';
        kSpan.textContent = keyText;
        keysWrap.appendChild(kSpan);
      }
      const descEl = document.createElement('span');
      descEl.className = 'hk-desc';
      descEl.textContent = entry.desc;
      row.append(keysWrap, descEl);
      this.helpHotkeyRows.appendChild(row);
    }
  }
  if (this.helpHotkeyEmpty) {
    this.helpHotkeyEmpty.hidden = filtered.length > 0;
  }
}

export function openHelp(
  this: DialogsController,
  { currentlyPaused = false, factionId = null }: { currentlyPaused?: boolean; factionId?: string | null } = {}
): void {
  mountView('help');
  if (!this.helpDialog || this.helpDialog.open) return;
  if (!this.skirmishDialog?.open) {
    this._wasPausedBeforeModal = currentlyPaused;
  }
  const rawFac =
    factionId ||
    this.lobbyState?.slots?.[0]?.faction ||
    (this.skirmishConfig?.playerFaction as string | undefined) ||
    'ironbloom';
  const fac = rawFac === 'random' ? 'ironbloom' : rawFac;
  this._syncHelpManualFactionCopy(fac);
  this._helpCategory = 'ALL';
  this._helpQuery = '';
  if (this.helpHotkeyFilter) {
    this.helpHotkeyFilter.value = '';
  }
  if (this.helpHotkeyCats) {
    for (const el of this.helpHotkeyCats.querySelectorAll<HTMLButtonElement>('[data-cat]')) {
      const active = (el.dataset.cat || 'ALL') === 'ALL';
      el.classList.toggle('on', active);
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
    }
  }
  this._renderHelpHotkeys();
  this._markDialogOpened?.(this.helpDialog);
  this.helpDialog.showModal();
  this.onPauseChange(true);
}

export function syncHelpManualFactionCopy(this: DialogsController, fac: string): void {
  this._helpFaction = fac;
  if (!this.helpDialog) return;
  type NotePart = string | { k: string };
  const fill = (el: Element, parts: readonly NotePart[]): void => {
    el.replaceChildren(
      ...parts.map((p) => {
        if (typeof p === 'string') return document.createTextNode(p);
        const k = document.createElement('span');
        k.className = 'k';
        k.textContent = p.k;
        return k;
      })
    );
  };
  const setNote = (key: string, title: readonly NotePart[], body: readonly NotePart[]): void => {
    const host = this.helpDialog?.querySelector(`[data-manual-note="${key}"]`);
    if (!host) return;
    const b = document.createElement('b');
    fill(b, title);
    const span = document.createElement('span');
    fill(span, body);
    host.replaceChildren(b, span);
  };
  const yard = formatEntityDisplayName('building', 'yard', fac);
  const yardShort = formatEntityDisplayName('building', 'yard', fac, { short: true });
  const mcvShort = formatEntityDisplayName('unit', 'mcv', fac, { short: true });
  const alloySilo = formatEntityDisplayName('building', 'alloysilo', fac);
  const refinery = formatEntityDisplayName('building', 'refinery', fac);
  const factory = formatEntityDisplayName('building', 'factory', fac);
  const droidbay = formatEntityDisplayName('building', 'droidbay', fac);
  const helipad = formatEntityDisplayName('building', 'helipad', fac);
  const hive = formatEntityDisplayName('building', 'hive', fac);
  const swarmer = formatEntityDisplayName('unit', 'swarmer', fac);
  const empTower = formatEntityDisplayName('building', 'emptower', fac);
  const empWalker = formatEntityDisplayName('unit', 'empwalker', fac);
  const empPower = formatEntityDisplayName('power', 'emp_shockwave', fac);
  const railgun = formatEntityDisplayName('unit', 'railgun', fac);
  const tech = formatEntityDisplayName('building', 'tech', fac);
  const launchpad = formatEntityDisplayName('building', 'launchpad', fac);
  const satOptics = formatEntityDisplayName('research', 'upg_sat_optics', fac);
  const aiTelemetry = formatEntityDisplayName('research', 'upg_ai_telemetry', fac);

  const refineryCopy = this.helpDialog.querySelector('[data-manual-note="refinery"]');
  if (refineryCopy) {
    refineryCopy.textContent = t(
      'uiFront.manual.note.refinery',
      { refinery },
      `Viridian Vitrix spreads 2.2× faster near acid seeps. Build your ${refinery} nearby to process the harvest.`
    );
  }
  setNote(
    'alloy',
    [t('uiFront.manual.note.alloyTitle', { alloySilo }, `Salvage Alloy & ${alloySilo}`)],
    [
      t(
        'uiFront.manual.note.alloyBody',
        { alloySilo },
        `You’ll need Alloy for advanced units. If storage fills up, build another ${alloySilo}.`
      ),
    ]
  );
  setNote(
    'mcv',
    [t('uiFront.manual.note.mcvTitle', { mcvShort }, `${mcvShort} Relocation and Expansion`)],
    [
      t('uiFront.manual.note.mcvBodyPre', { yard }, `Pack your ${yard} `),
      { k: formatKeyCodeLabel(this._keybinds.packDeploy) },
      t(
        'uiFront.manual.note.mcvBodyPost',
        { mcvShort, factory, droidbay, helipad },
        ` to move your base, or build another ${mcvShort} at the ${factory} to expand. Each extra ${factory}, ${droidbay} or ${helipad} speeds up training for its units.`
      ),
    ]
  );
  setNote(
    'orbital',
    [t('uiFront.manual.note.orbitalTitle', undefined, 'Starshield Orbital Pass')],
    [
      t(
        'uiFront.manual.note.orbitalBody',
        { launchpad },
        `Launch five Starshield satellites from the ${launchpad} to clear the Fog of War along their flight path.`
      ),
    ]
  );
  setNote(
    'hive',
    [`${hive} / ${swarmer}`],
    [
      t(
        'uiFront.manual.note.hiveBody',
        { empTower, empWalker },
        `Both launch rocket-armed micro-drones. Use the ${empTower} or ${empWalker} to intercept them.`
      ),
    ]
  );
  setNote(
    'emp',
    [`${empWalker} & ${empPower} `, { k: formatKeyCodeLabel(this._keybinds.powerEmp) }],
    [
      t(
        'uiFront.manual.note.empBody',
        undefined,
        'The EMP destroys airborne micro-drones and briefly stuns enemy forces.'
      ),
    ]
  );
  setNote(
    'railgun',
    [railgun],
    [
      t(
        'uiFront.manual.note.railgunBody',
        undefined,
        'Its high-velocity rounds punch through heavy armor from long range.'
      ),
    ]
  );
  setNote(
    'research',
    [`${satOptics} & ${aiTelemetry}`],
    [
      t(
        'uiFront.manual.note.researchBody',
        { tech, yardShort },
        `At ${yardShort} Tier 3, research both upgrades at the ${tech} to see farther, improve targeting and extend weapon range.`
      ),
    ]
  );
}
