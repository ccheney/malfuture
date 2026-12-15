import type { CampaignMissionDef } from '../game/campaign/types.js';
import { createMemoryStorage, resolveLocalStorage, type KeyValueStorageLike } from './domUtils.js';

// Local input proficiency belongs to this player, never to a simulation or a replay.
export interface CampaignControls {
  readonly selectedIds: readonly number[];
  readonly cameraX: number;
  readonly cameraZ: number;
  readonly height: number;
  readonly groupCount: number;
  readonly placing: boolean;
  readonly paused: boolean;
}

type Lesson =
  | 'select'
  | 'move'
  | 'pan'
  | 'squad'
  | 'zoom'
  | 'advance'
  | 'construct'
  | 'train'
  | 'rally'
  | 'waypoint'
  | 'group'
  | 'minimap'
  | 'research'
  | 'repair'
  | 'upgrade'
  | 'book';

const help: Record<Lesson, [string, string]> = {
  select: ['Select a unit', 'Left-click a unit or drag a box around several. Right-click open ground to move them.'],
  move: ['Move out', 'Right-click open ground to move the selected units. Drag a box to select a group.'],
  pan: ['Look ahead', 'Hold W, A, S or D to move the camera toward your objective.'],
  squad: ['Move as a squad', 'Hold the left mouse button and drag a box around several units.'],
  zoom: ['Check the route', 'Scroll the mouse wheel to zoom out for a wider view.'],
  advance: ['Advance together', 'Hold Ctrl and right-click open ground. Your squad will engage enemies along the way.'],
  construct: ['Start building', 'Open Structures and select an available building.'],
  train: ['Reinforce', 'Choose an available unit in Droids or Vehicles to start training.'],
  rally: [
    'Set a rally point',
    'Select a production building, then right-click the ground where new units should gather.',
  ],
  waypoint: ['Plan a route', 'With a unit selected, hold Shift and right-click to add another destination.'],
  group: ['Save a squad', 'Select your squad and press Ctrl + 1. Press 1 to select them again.'],
  minimap: ['Scan the district', 'Left-click the minimap to move the camera there.'],
  research: ['Improve your forces', 'Open Research and choose an available upgrade.'],
  repair: ['Restore a structure', 'Choose Repair, then select a damaged friendly building.'],
  upgrade: ['Expand the yard', 'Select your yard and choose an available tier upgrade.'],
  book: [
    'Review the mission',
    'Open the mission log with B. Orders show your next stop. Radio replays calls you’ve received.',
  ],
};

const preferenceKey = 'malfuture.campaign.controls.v1';
const fallback = createMemoryStorage();
export class CampaignCoach {
  private readonly storage: KeyValueStorageLike;
  private readonly learned = new Set<Lesson>();
  private readonly lessons: Lesson[] = [];
  private disabled = false;
  private origin?: CampaignControls;
  private buildingCount = 0;
  private last = '';
  private readonly panel: HTMLElement;
  private readonly title: HTMLElement;
  private readonly copy: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly mission: CampaignMissionDef;

  constructor(mission: CampaignMissionDef, rail: HTMLElement, storage?: KeyValueStorageLike) {
    this.mission = mission;
    this.storage = resolveLocalStorage(storage, fallback.storage);
    try {
      const pref = JSON.parse(this.storage.getItem(preferenceKey) ?? '{}');
      this.disabled = pref.disabled === true;
      if (Array.isArray(pref.learned)) for (const id of pref.learned) if (Object.hasOwn(help, id)) this.learned.add(id);
    } catch {
      /* Private browsing still allows a guide for this match. */
    }
    const { index, chapterPlans, economy } = mission;
    if (index === 1) {
      // Chapter one is also the way back into the game after a break. A move
      // from a previous run or another faction must not skip the first prompt.
      this.learned.delete('select');
      this.learned.delete('move');
      this.lessons.push('select', 'move', 'pan', 'squad', 'zoom', 'book', 'advance');
    }
    if (index === 2) this.lessons.push('minimap');
    if (index >= 2 && economy.basePreset !== 'none') {
      if (chapterPlans.buildings.length) this.lessons.push('construct');
      if (chapterPlans.units.length) this.lessons.push('train', 'rally');
    }
    if (index >= 3) this.lessons.push('waypoint', 'group');
    if (index >= 4) this.lessons.push('book');
    if (index >= 4 && economy.basePreset !== 'none' && chapterPlans.research.length) this.lessons.push('research');
    if (index >= 5 && economy.basePreset !== 'none') this.lessons.push('repair');
    if (index >= 5 && chapterPlans.maxYardTier > 1 && economy.basePreset !== 'none') this.lessons.push('upgrade');

    const doc = rail.ownerDocument ?? document;
    const button = (label: string, aria: string, action: () => void) => {
      const el = doc.createElement('button');
      el.type = 'button';
      el.className = 'bt chud-guide-button';
      el.setAttribute('aria-label', aria);
      el.title = aria;
      el.textContent = label;
      el.addEventListener('click', action);
      return el;
    };
    this.panel = doc.createElement('section');
    this.panel.className = 'chud-guide';
    this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Field guide');
    const head = doc.createElement('div');
    this.title = doc.createElement('strong');
    this.copy = doc.createElement('p');
    this.copy.setAttribute('aria-live', 'polite');
    head.append(
      this.title,
      button('SKIP', 'Skip this control', () => {
        const next = this.next();
        if (next) this.learn(next);
        this.draw();
      }),
      button('×', 'Turn off field guide', () => this.enable(false))
    );
    this.panel.append(head, this.copy);
    this.toggle = button('GUIDE', 'Toggle field guide', () => this.enable(this.disabled || !this.next()));
    this.toggle.setAttribute('aria-pressed', String(!this.disabled && !!this.next()));
    rail.querySelector('.chud-rail-actions')?.appendChild(this.toggle);
    const orders = rail.querySelector('.chud-obj-list');
    if (orders?.after) orders.after(this.panel);
    else rail.appendChild(this.panel);
    if (index === 1) this.draw();
  }
  private next() {
    return this.lessons.find((l) => !this.learned.has(l));
  }
  private save() {
    try {
      this.storage.setItem(preferenceKey, JSON.stringify({ disabled: this.disabled, learned: [...this.learned] }));
    } catch {
      /* Session only. */
    }
  }
  private enable(value: boolean) {
    this.disabled = !value;
    if (value) for (const l of this.lessons) this.learned.delete(l);
    this.save();
    this.draw();
  }
  private learn(id: Lesson) {
    if (this.disabled || this.learned.has(id)) return;
    this.learned.add(id);
    this.save();
  }
  command(cmd: string, payload: Record<string, unknown> = {}) {
    if (this.disabled || payload.cancel) return;
    if (cmd === 'move' || cmd === 'attackTarget') {
      this.learn('select');
      this.learn('move');
      if (Array.isArray(payload.unitIds) && payload.unitIds.length > 1) this.learn('squad');
      if (payload.attackMove || cmd === 'attackTarget') this.learn('advance');
      if (payload.queue) this.learn('waypoint');
    } else if (cmd === 'trainUnit') this.learn('train');
    else if (cmd === 'setRally') this.learn('rally');
    else if (cmd === 'research') this.learn('research');
    else if (cmd === 'repairBuilding' && !payload.togglePower) this.learn('repair');
    else if (cmd === 'upgradeYard') this.learn('upgrade');
    else if (cmd === 'minimap') this.learn('minimap');
    else if (cmd === 'book') this.learn('book');
  }
  update(state: CampaignControls, selected: number, available: number, buildings: number) {
    if (state.paused) return;
    if (!this.origin) {
      this.origin = state;
      this.buildingCount = buildings;
    }
    if (this.disabled) return;
    if (selected > 0) this.learn('select');
    if (selected > 1 || available === 1) this.learn('squad');
    if (Math.hypot(this.origin.cameraX - state.cameraX, this.origin.cameraZ - state.cameraZ) > 3) this.learn('pan');
    if (Math.abs(this.origin.height - state.height) > 1) this.learn('zoom');
    if (state.groupCount > 0) this.learn('group');
    if (buildings > this.buildingCount) this.learn('construct');
    this.draw(state, selected, available);
  }
  private draw(state?: CampaignControls, selected = 0, available = 1) {
    const id = this.disabled ? undefined : this.next();
    let [title, text] = id ? help[id] : ['', ''];
    if (id === 'select' && this.mission.id === 'ironbloom-01')
      text =
        'Left-click a K-9 Striker or the Cybertruck, or drag a box around several vehicles. Right-click the road to move.';
    if (id === 'move' && this.mission.id === 'ironbloom-01')
      text = 'Right-click the road near May’s lay-by to move. To send more vehicles, drag a box around them first.';
    if (id === 'construct' && state?.placing)
      text = 'Move the footprint onto valid ground and left-click to place the building.';
    if (state && id && ['move', 'advance', 'waypoint', 'group'].includes(id) && !selected) [title, text] = help.select;
    if (!available && this.mission.economy.basePreset === 'none') text = '';
    if (this.last === text) return;
    this.last = text;
    this.panel.hidden = !text;
    this.panel.dataset.lesson = id ?? '';
    this.toggle.setAttribute('aria-pressed', String(!!text));
    this.title.textContent = title;
    this.copy.textContent = text;
  }
  dispose() {
    this.panel.remove();
    this.toggle.remove();
  }
}
