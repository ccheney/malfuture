import { BUILDINGS, FACTION_ORDER, FACTIONS, getDefName, MAPS, UNITS } from '../../game/config.js';
import {
  type ProceduralMapOptions,
  PROC_DENSITY_PRESETS,
  PROC_RESOURCE_PRESETS,
  resolveMapSeed,
} from '../../game/map/constants.js';
import { crystals, type Brush, type SandboxWorld } from './world.js';

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const select = (id: string) => el<HTMLSelectElement>(id);

export function humanize(key: string) {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());
}

export function bindMaps(load: (mapId: string, seed: number, options: ProceduralMapOptions) => void) {
  const map = select('map');
  const seed = el<HTMLInputElement>('seed');
  const form = el<HTMLFormElement>('maps');
  function options(id: string, values: string[], initial: string) {
    const input = select(id);
    for (const v of values) input.add(new Option(humanize(v), v));
    input.value = initial;
    return input;
  }
  map.add(new Option('Custom procedural', 'procedural'));
  for (const meta of Object.values(MAPS)) {
    if (meta.id !== 'procedural') map.add(new Option(meta.name, meta.id));
  }
  const theme = options('theme', ['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera'], 'megacity');
  const players = options('players', MAPS.procedural.configurablePlayers!.map(String), '2');
  const resources = options('resources', Object.keys(PROC_RESOURCE_PRESETS), 'standard');
  const density = options('density', Object.keys(PROC_DENSITY_PRESETS), 'standard');
  const water = options('water', ['dry', 'rivers', 'islands'], 'rivers');
  map.onchange = () => {
    const procedural = map.value === 'procedural';
    el('generator').hidden = !procedural;
    seed.value = String(resolveMapSeed(map.value));
    button('load').textContent = procedural ? 'Generate' : 'Load map';
  };
  map.value = 'rustbasin';
  map.dispatchEvent(new Event('change'));
  form.onsubmit = (e) => {
    e.preventDefault();
    const value = resolveMapSeed(map.value, seed.value);
    try {
      load(
        map.value,
        value,
        map.value === 'procedural'
          ? {
              players: Number(players.value),
              theme: theme.value,
              resources: resources.value,
              urbanDensity: density.value,
              waterLevel: water.value,
            }
          : {}
      );
      seed.value = String(value);
      el('active-map').textContent = MAPS[map.value].name + ' · ' + seed.value;
    } catch (error) {
      el('status').textContent = 'Map unavailable';
      console.error(error);
    }
  };
  button('roll').onclick = () => {
    seed.value = String(crypto.getRandomValues(new Uint32Array(1))[0]);
    form.requestSubmit();
  };
  form.requestSubmit();
}

export function createPalette(
  props: string[],
  icons: (faction: string, kind: Brush['kind']) => Record<string, string>,
  changeOwner: (team: number) => void
) {
  const filter = el<HTMLInputElement>('filter');
  const items = el('items');
  const factions = el('factions');
  const kinds = el('kinds').querySelectorAll('button');
  let team = 0;
  let kind: Brush['kind'] = 'unit';
  let tool: Brush | 'erase' | null = null;
  let degrees = 0;
  let label = '';
  const keys = {
    unit: Object.keys(UNITS),
    building: Object.keys(BUILDINGS),
    prop: props.sort(),
    resource: [...Object.keys(crystals), 'Scrap'],
    base: [],
  };

  function choose(next: typeof tool, title: string) {
    tool = next;
    label = title;
    el('status').textContent = title;
    button('erase').setAttribute('aria-pressed', String(tool === 'erase'));
    button('command').setAttribute('aria-pressed', String(!tool));
    const brush = tool && tool !== 'erase' ? tool : null;
    button('base').setAttribute('aria-pressed', String(brush?.kind === 'base'));
    button('rotate').disabled = !brush || brush.kind === 'building' || brush.kind === 'resource';
    for (const item of items.querySelectorAll('button'))
      item.setAttribute('aria-pressed', String(brush?.kind === kind && brush.type === item.value));
    el('field').style.cursor = tool ? 'crosshair' : 'default';
  }

  function refresh() {
    const faction = FACTION_ORDER[team];
    const images = kind === 'resource' ? {} : icons(faction, kind);
    items.replaceChildren();
    for (const type of keys[kind]) {
      const name =
        kind === 'building'
          ? getDefName(BUILDINGS[type], faction)
          : kind === 'unit'
            ? getDefName(UNITS[type], faction)
            : humanize(type);
      if (tool && tool !== 'erase' && tool.kind === kind && tool.type === type) label = name;
      if (!`${name} ${type}`.toLowerCase().includes(filter.value.trim().toLowerCase())) continue;
      const item = document.createElement('button');
      item.value = type;
      item.title = type;
      if (images[type]) {
        const img = new Image();
        img.src = images[type];
        img.alt = '';
        item.append(img);
      }
      item.append(name);
      item.onclick = () => choose({ kind, type }, name);
      items.append(item);
    }
    if (!items.childElementCount) items.textContent = 'No matches';
    items.scrollTop = 0;
    choose(tool, label);
  }

  for (const [i, id] of FACTION_ORDER.entries()) {
    const b = document.createElement('button');
    const img = new Image();
    img.src = '/assets/portraits/' + id + '.webp';
    img.alt = b.title = FACTIONS[id].name;
    b.append(img);
    b.onclick = () => {
      team = i;
      changeOwner(team);
      el('name').textContent = b.title;
      for (const tab of factions.children) tab.setAttribute('aria-pressed', String(tab === b));
      refresh();
    };
    factions.append(b);
  }
  const command = () => choose(null, 'Command');
  for (const b of kinds)
    b.onclick = () => {
      for (const tab of kinds) tab.setAttribute('aria-pressed', String(tab === b));
      kind = b.value as Brush['kind'];
      filter.value = '';
      filter.placeholder = 'Search ' + b.textContent.toLowerCase();
      command();
      refresh();
    };
  filter.oninput = refresh;
  button('base').onclick = () => choose({ kind: 'base', type: 'yard' }, 'Faction base');
  button('erase').onclick = () => choose('erase', 'Erase');
  button('command').onclick = command;
  button('rotate').onclick = () => {
    degrees = (degrees + 90) % 360;
    button('rotate').textContent = '↻ ' + degrees + '°';
  };
  kinds[0].click();
  (factions.firstElementChild as HTMLButtonElement).click();
  button('base').click();
  return {
    get tool() {
      return tool;
    },
    get yaw() {
      return (degrees * Math.PI) / 180;
    },
    get team() {
      return team;
    },
    command,
    report(ok: boolean) {
      el('status').textContent = ok ? label : label + ' · Unavailable here';
    },
  };
}

export function updateCounts(sim: SandboxWorld) {
  const text = `${sim.units.length} unit${sim.units.length === 1 ? '' : 's'} · ${sim.buildings.length} building${sim.buildings.length === 1 ? '' : 's'}`;
  if (el('counts').textContent !== text) el('counts').textContent = text;
}
