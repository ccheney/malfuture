import type { RenderableItem } from '../../../engine/render/programsAndBuffers.js';
import type { createModelStudio } from '../../../engine/render/modelStudio.js';
import { el } from '../palette.js';
import { cast, currentLine, duration, lines, shotAt } from './hall.js';

export function screening(stage: (time: number) => RenderableItem[]) {
  const field = el<HTMLCanvasElement>('field');
  const cinema = (value: boolean) => document.body.classList.toggle('cinema', value);
  el('cinema').onclick = () => {
    cinema(true);
    field.focus();
  };
  field.addEventListener('click', () => {
    if (document.body.classList.contains('cinema')) cinema(false);
  });
  const scrub = el<HTMLInputElement>('scrub');
  const toggle = el('play-scene'),
    dialogue = el('dialogue'),
    script = el('script');
  const repeat = el('repeat-scene'),
    subtitles = el('subtitles');
  const camera = el<HTMLSelectElement>('camera-cut');
  const rate = el<HTMLSelectElement>('rate');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let playing = !reduced,
    dirty = true,
    time = 0,
    active = false;
  if (reduced) camera.selectedIndex = 1;
  let current = -1;
  const paper = new Float32Array([0.1, 0.16, 0.22]);
  const enabled = (b: HTMLElement) => b.getAttribute('aria-pressed') === 'true';
  function play(run: boolean) {
    if (run && time >= duration) time = 0;
    playing = run;
    toggle.textContent = playing ? 'Pause' : 'Play';
    dirty = true;
  }
  function seek(t: number) {
    time = t;
    dirty = true;
  }
  const buttons = lines.map((l) => {
    const b = document.createElement('button');
    const speaker = document.createElement('b');
    speaker.textContent = cast[l.actor] + ' · ' + l.start.toFixed(2) + 's';
    b.append(speaker, l.text);
    b.dataset.actor = String(l.actor);
    b.onclick = () => {
      seek(l.start);
      if (!playing) play(true);
    };
    script.append(b);
    return b;
  });
  scrub.max = String(duration);
  scrub.oninput = () => {
    play(false);
    seek(Number(scrub.value));
  };
  toggle.onclick = () => play(!playing);
  el('restart-scene').onclick = () => {
    seek(0);
    play(true);
  };
  el('skip-scene').onclick = () => {
    seek(duration);
    play(false);
  };
  camera.onchange = () => {
    dirty = true;
  };
  for (const button of [repeat, subtitles])
    button.onclick = () => {
      button.setAttribute('aria-pressed', String(!enabled(button)));
      dirty = true;
    };
  window.addEventListener(
    'keydown',
    (e) => {
      if (!active || e.repeat || e.target instanceof HTMLSelectElement) return;
      if (e.target instanceof HTMLInputElement && e.target !== scrub) return;
      if (e.code === 'Escape') cinema(false);
      if (e.code === 'Home') {
        e.preventDefault();
        play(false);
        seek(0);
      }
      if (e.code === 'End') {
        e.preventDefault();
        play(false);
        seek(duration);
      }
      if (e.code === 'Space') {
        e.preventDefault();
        play(!playing);
      }
      if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        e.preventDefault();
        play(false);
        seek(Math.max(0, Math.min(duration, (Math.round(time * 24) + (e.code === 'ArrowRight' ? 1 : -1)) / 24)));
      }
    },
    true
  );
  new ResizeObserver(() => {
    dirty = true;
  }).observe(el('field'));
  el('field').addEventListener('webglcontextrestored', () => {
    dirty = true;
  });
  return {
    setActive(value: boolean) {
      active = value;
      if (!value) cinema(false);
      play(playing);
    },
    frame(dt: number, draw: ReturnType<typeof createModelStudio>) {
      if (!playing && !dirty) return;
      if (playing) {
        time += dt * parseFloat(rate.value);
        if (time >= duration) {
          if (enabled(repeat)) time %= duration;
          else {
            time = duration;
            play(false);
          }
        }
      }
      const { target, yaw, pitch, distance, pair } = shotAt(time, camera.selectedIndex === 1);
      const aspect = field.width / field.height;
      const framing = pair ? Math.max(1, 1.27 / Math.max(1, aspect)) : 1;
      draw(
        { list: stage(time), distance: distance * framing, floorY: -4, crystal: -1, fineDetail: true },
        { target, yaw, pitch, zoom: 1, panX: 0, panY: 0, paper, light: 0.045, ink: true }
      );
      const l = currentLine(time);
      const index = l ? lines.indexOf(l) : -1;
      if (index !== current) {
        if (current >= 0) buttons[current].removeAttribute('aria-current');
        current = index;
        if (l) {
          const b = buttons[index];
          b.setAttribute('aria-current', 'true');
          const offset = b.getBoundingClientRect().top - script.getBoundingClientRect().top;
          if (offset < 0 || offset + b.offsetHeight > script.clientHeight)
            script.scrollTop += offset - script.clientHeight * 0.38;
          el('speaker').textContent = cast[l.actor];
          el('line').textContent = l.text;
          dialogue.dataset.actor = String(l.actor);
        }
      }
      dialogue.hidden = !enabled(subtitles) || !l;
      scrub.value = String(time);
      el('timecode').textContent = time.toFixed(2) + 's';
      dirty = false;
    },
  };
}
