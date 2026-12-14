import type { CharacterModel } from '../../assets/characters/index.js';
import { clamp } from '../../engine/math.js';
import type { ComicRenderer } from '../../engine/renderer.js';
import type { ModelEntryLike, RenderableItem } from '../../engine/render/programsAndBuffers.js';
import { createModelStudio, prepareModel, type StudioView } from '../../engine/render/modelStudio.js';
import { BUILDINGS, UNITS, FACTION_ORDER, FACTIONS, getDefName } from '../../game/config.js';
import { screening } from './scenes/playback.js';
import { el, humanize } from './palette.js';

const paper = [
  new Float32Array([0.25, 0.36, 0.44]),
  new Float32Array([0.045, 0.065, 0.12]),
  new Float32Array([0.74, 0.71, 0.66]),
  new Float32Array([0.585, 0.59, 0.57]),
];

export function createViewer(
  renderer: ComicRenderer,
  characters: CharacterModel[],
  propIcons: () => Record<string, string>,
  stage: (time: number) => RenderableItem[],
  changeMode: (active: boolean) => void
) {
  const canvas = el<HTMLCanvasElement>('field');
  const scene = screening(stage);
  const hasCast = characters.length > 0;
  el('scene-mode').hidden = !hasCast;
  el('categories').querySelector<HTMLButtonElement>('[value=characters]')!.hidden = !hasCast;
  const variant = el<HTMLSelectElement>('variant');
  const search = el<HTMLInputElement>('find-model');
  const zoom = el<HTMLInputElement>('zoom');
  const light = el<HTMLInputElement>('light');
  const backdrop = el<HTMLSelectElement>('paper');
  backdrop.add(new Option('Studio grey'));
  let customBackdrop = false;
  const catalog = el('catalog');
  const tabs = el('categories').querySelectorAll('button');
  const view: StudioView = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0, paper: paper[0], light: -0.55, ink: true };
  let active = false,
    spin = false,
    dirty = true;
  let draw: ReturnType<typeof createModelStudio> | undefined;
  let pose: ReturnType<typeof prepareModel> | undefined;
  let category = 'characters';
  let selected = '';
  const lib = renderer.modelLibrary!;
  function setSpin(value: boolean) {
    spin = value;
    el('spin').setAttribute('aria-pressed', String(value));
  }
  function reset(yaw?: number, portrait = false) {
    const character = category === 'characters';

    view.yaw = yaw ?? (character ? 0 : 0.66);
    view.pitch = yaw === undefined && !character ? 0.39 : 0;
    view.panY = portrait ? 3.17 : 0;
    view.panX = 0;
    const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
    view.zoom = portrait
      ? Math.min(5.75, 3.94 / Math.min(aspect, 1))
      : character
        ? Math.min(1.55, 1.03 / Math.min(1, aspect))
        : 1;
    zoom.value = String(view.zoom);
    setSpin(false);
    dirty = true;
  }
  function select(item: HTMLButtonElement, name: string, model: ModelEntryLike, detail: string) {
    selected = item.value;
    if (!customBackdrop) {
      backdrop.selectedIndex = selected === 'june' ? 3 : 0;
      view.paper = paper[backdrop.selectedIndex];
      view.matte = backdrop.selectedIndex === 3;
    }
    pose = prepareModel(renderer, model, selected, variant.value, category);
    el('model-name').textContent = name;
    el('model-detail').textContent = detail;
    el('geometry').textContent =
      pose.triangles.toLocaleString() + ' triangles · ' + pose.parts + (pose.parts === 1 ? ' part' : ' parts');
    for (const b of catalog.children) b.setAttribute('aria-pressed', String(b === item));
    reset();
  }
  function refresh(pick = false) {
    const fac = variant.value;
    const defs = category === 'units' ? UNITS : category === 'buildings' ? BUILDINGS : null;
    const character = category === 'characters';
    variant.hidden = !defs;
    el('portrait').hidden = !character;
    const images = defs ? renderer.bakeFactionIcons(fac) : category === 'props' ? propIcons() : {};
    catalog.classList.toggle('people', character);
    catalog.replaceChildren();
    function add(id: string, name: string, model?: ModelEntryLike | null, detail = id) {
      if (
        !model ||
        !Array.isArray(model.parts) ||
        !`${name} ${id}`.toLowerCase().includes(search.value.toLowerCase().trim())
      )
        return;
      const b = document.createElement('button');
      b.value = id;
      b.title = id;
      if (images[id]) {
        const img = new Image();
        img.alt = '';
        img.src = images[id];
        b.append(img);
      }
      if (character) {
        const thumbnail = document.createElement('canvas');
        thumbnail.width = thumbnail.height = 180;
        b.append(thumbnail);
      }
      b.append(name);
      b.setAttribute('aria-pressed', String(selected === id));
      b.onclick = () => select(b, name, model, detail);
      catalog.append(b);
    }
    if (defs) {
      for (const [id, def] of Object.entries(defs))
        add(
          id,
          getDefName(def, fac),
          category === 'units' ? renderer._getUnitModel(id, fac) : renderer._getBuildingModel(id, fac),
          FACTIONS[fac].name + ' · ' + id
        );
    } else if (character) {
      for (const c of characters) add(c.id, c.name, lib.features?.[`character:${c.id}`], c.role);
    } else if (category === 'props') {
      for (const key of Object.keys(lib.props ?? {}).sort()) add(key, humanize(key), lib.props?.[key]);
    } else {
      for (const [key, model] of Object.entries(lib.crystals ?? {}))
        add(key, humanize(key), Array.isArray(model) ? model[0] : model);
      const star = lib.crystals?.voltaic;
      add('starfire', 'Starfire', Array.isArray(star) ? star[0] : star);
      add('scrapPile', 'Scrap pile', lib.features?.scrapPile);
      add('salvageNode', 'Salvage node', lib.buildings?.salvageNode);
      add('wreckagePile', 'Wreckage pile', lib.features?.wreckagePile);
    }
    if (!catalog.childElementCount) catalog.textContent = 'No matches';
    if (pick)
      (catalog.querySelector<HTMLButtonElement>('[aria-pressed=true]') ?? catalog.querySelector('button'))?.click();
    catalog.scrollTop = 0;
  }
  for (const fac of FACTION_ORDER) variant.add(new Option(FACTIONS[fac].name, fac));
  for (const b of tabs)
    b.onclick = () => {
      category = b.value;
      selected = '';
      for (const t of tabs) t.setAttribute('aria-pressed', String(t === b));
      search.value = '';
      search.placeholder = 'Search ' + category;
      refresh(true);
    };
  variant.onchange = () => {
    search.value = '';
    refresh(true);
  };
  search.oninput = () => refresh();
  el('spin').onclick = () => setSpin(!spin);
  el('ink').onclick = () => {
    view.ink = !view.ink;
    el('ink').setAttribute('aria-pressed', String(view.ink));
    dirty = true;
  };
  el('home-view').onclick = () => reset();
  el('front').onclick = () => reset(0);
  el('side').onclick = () => reset(Math.PI / 2);
  el('back').onclick = () => reset(Math.PI);
  el('portrait').onclick = () => reset(0, true);
  zoom.oninput = () => {
    view.zoom = Number(zoom.value);
    dirty = true;
  };
  light.oninput = () => {
    view.light = (Number(light.value) * Math.PI) / 180;
    dirty = true;
  };
  backdrop.onchange = () => {
    customBackdrop = true;
    view.matte = backdrop.selectedIndex === 3;
    view.paper = paper[backdrop.selectedIndex];
    dirty = true;
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!active) return;
    canvas.setPointerCapture(e.pointerId);
    setSpin(false);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!active || !canvas.hasPointerCapture(e.pointerId)) return;
    if (e.shiftKey || e.buttons !== 1) {
      const factor = 9.6 / (view.zoom * Math.min(canvas.clientHeight, canvas.clientWidth));
      view.panX -= e.movementX * factor;
      view.panY += e.movementY * factor;
    } else {
      view.yaw -= e.movementX * 0.009;
      view.pitch = clamp(view.pitch + e.movementY * 0.008, -1.52, 1.52);
    }
    dirty = true;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!active) return;
      e.preventDefault();
      zoom.value = String(view.zoom * Math.exp(-e.deltaY * 0.0016));
      view.zoom = Number(zoom.value);
      dirty = true;
    },
    { passive: false }
  );
  new ResizeObserver(() => {
    dirty = true;
  }).observe(canvas);
  canvas.addEventListener('webglcontextrestored', () => {
    dirty = true;
  });
  function sync() {
    active = location.hash === '#models';
    const inScene = hasCast && location.hash === '#scene';
    document.body.classList.toggle('studio', active);
    document.body.classList.toggle('scene', inScene);
    scene.setActive(inScene);
    el('scene-mode').setAttribute('aria-pressed', String(inScene));
    el('map-mode').setAttribute('aria-pressed', String(!active && !inScene));
    el('model-mode').setAttribute('aria-pressed', String(active));
    changeMode(active || inScene);
    if (active && !pose) tabs[hasCast ? 0 : 1].click();
    dirty = true;
  }
  el('map-mode').onclick = () => {
    location.hash = 'map';
  };
  el('model-mode').onclick = () => {
    location.hash = 'models';
  };
  el('scene-mode').onclick = () => {
    location.hash = 'scene';
  };
  window.addEventListener('hashchange', sync);
  sync();
  return {
    frame(dt: number) {
      if (!renderer._shadersReady || renderer._contextLost) return;
      if (!active) {
        draw ??= createModelStudio(renderer);
        scene.frame(dt, draw);
        return;
      }
      if (!pose || (!dirty && !spin)) return;
      if (spin) view.yaw += dt * 0.56;
      draw ??= createModelStudio(renderer);
      for (const thumb of catalog.querySelectorAll<HTMLCanvasElement>('button canvas:not([data-drawn])')) {
        const id = thumb.closest('button')!.value;
        const character = lib.features?.[`character:${id}`];
        if (!character) continue;
        const thumbnailPose =
          id === selected ? pose : prepareModel(renderer, character, id, variant.value, 'characters');
        draw(thumbnailPose, {
          ...view,
          yaw: -0.12,
          pitch: 0,
          panX: 0,
          panY: 3.22,
          zoom: 3.6,
          ink: true,
          paper: paper[1],
          matte: false,
        });
        const side = Math.min(canvas.width, canvas.height);
        thumb
          .getContext('2d')
          ?.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, 180, 180);
        thumb.dataset.drawn = 'true';
      }
      draw(pose, view);
      dirty = false;
    },
  };
}
