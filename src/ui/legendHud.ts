import { LEGENDS, type LegendRoster, type Memento } from '../game/legendRoster.js';
import type { Legend } from '../game/sim/legends.js';
import type { Simulation } from '../game/simulation.js';
import type { FactionId } from '../game/types.js';
import type { AudioEngine } from '../engine/audio.js';
import { resolveAssetUrl } from '../engine/assetUrl.js';

const masks = {
  ironbloom: 'M5 8H14V28H34V8H43V39H34V34H14V39H5ZM17 11H31V23H17ZM20 15V18H28V15Z',
  glassbone: 'M3 6L19 14L23 38L10 26ZM45 6L29 14L25 38L38 26ZM24 3L29 10L24 18L19 10Z',
  chitin:
    'M10 7L21 14H27L38 7L31 18L35 22L43 19L40 25L33 27L39 34L32 31L24 42L16 31L9 34L15 27L8 25L5 19L13 22L17 18ZM15 21L20 27H23L21 22ZM33 21L28 27H25L27 22Z',
  aurelia:
    'M24 4L36 9L24 14L12 9ZM3 13L15 17L21 34L9 24ZM45 13L33 17L27 34L39 24ZM17 17L24 19L31 17L27 35L24 42L21 35Z',
  rustborn:
    'M8 8H19L24 14L29 8H40L35 16L30 18L39 30L43 31L44 40H34L25 26L14 40H4L5 31L10 30L18 18L13 16ZM20 18L24 23L28 18L24 15Z',
};
export function portrait(faction: FactionId) {
  return (
    '<svg viewBox="0 0 48 48" width="38" height="38" aria-hidden="true"><path fill="' +
    LEGENDS[faction].color +
    '" fill-rule="evenodd" d="' +
    masks[faction] +
    '"/></svg>'
  );
}
export function legendBadge(target: HTMLElement, key: unknown, roster?: LegendRoster, reveal = false) {
  if (typeof key !== 'string' || !Object.hasOwn(LEGENDS, key)) return;
  const id = key as FactionId,
    def = LEGENDS[id],
    style = roster?.[id],
    doc = target.ownerDocument ?? document;
  const badge = doc.createElement('div');
  badge.className = 'legend-badge' + (style ? '' : ' locked');
  badge.innerHTML = portrait(id) + '<div><strong>' + def.name + '</strong><small></small></div>';
  const sub = badge.querySelector('small');
  if (sub)
    sub.textContent = style
      ? (reveal ? 'Legend unlocked for Skirmish' : 'Starting Legend') + ' · ' + def.mementos[style === 'first' ? 0 : 1]
      : 'Complete this faction’s campaign to unlock';
  badge.title = def.trait;
  target.appendChild(badge);
}
// Offsets align with the cast transcript cues, excluding mission-specific dialogue.
const excerpts: Record<FactionId, [string, number, number]> = {
  ironbloom: ['gate47_ib09_pleasant_day', 5.52, 1.85],
  glassbone: ['pell_optional_route_bark', 4.65, 2.7],
  chitin: ['tik_optional_spoon_bark', 0, 4.35],
  aurelia: ['june_optional_missed_visit_audit', 4.65, 1.92],
  rustborn: ['coil_optional_missed_visit_bark', 5.46, 1.26],
};
type Point = { x: number; z: number };
type Controls = {
  audio: AudioEngine;
  select: (id: number) => void;
  focus: (pos: Point) => void;
  dispatch: (p: Record<string, unknown>) => boolean;
  pick: (e: PointerEvent) => Point | null;
  toast: (s: string) => void;
};
const countdown = (at: number, time: number) => Math.max(0, Math.ceil(at - time));

export class LegendHud {
  private root = document.createElement('section');
  private simulation: Simulation | null = null;
  private hero: Legend | undefined;
  private waiting = -1;
  private confirm = 0;
  private signature = '';
  private lastCue = -100;
  private voice: AudioBufferSourceNode | null = null;
  private currentClip?: Promise<AudioBuffer>;
  private state = '';
  private readonly rivalCores = new Map<number, number>();
  private enabled = false;
  private selected = false;
  private controls: Controls;
  constructor(controls: Controls, canvas: HTMLCanvasElement) {
    this.controls = controls;
    this.root.className = 'legend-console pl';
    this.root.hidden = true;
    document.getElementById('top-left-hud')?.prepend(this.root);
    this.root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button');
      if (button && this.enabled) this.click(Number(button.dataset.action));
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (
          !this.enabled ||
          e.repeat ||
          e.defaultPrevented ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          e.shiftKey ||
          (e.target as Element)?.closest?.('textarea,input,[contenteditable="true"]')
        )
          return;
        if (e.code === 'Digit0') this.click(-1);
        else if (e.key === 'Escape' && (this.waiting >= 0 || this.confirm)) this.cancel();
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true
    );
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.enabled || this.waiting < 0) return;
        const a = this.waiting;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.cancel();
        if (e.button !== 0) return;
        const point = controls.pick(e);
        if (point && !controls.dispatch({ action: a, ...point })) controls.toast('No valid target in range');
      },
      true
    );
  }
  private cancel() {
    this.waiting = -1;
    this.confirm = 0;
    this.signature = '';
  }
  private click(a: number) {
    const l = this.hero,
      s = this.simulation;
    if (!l || !s) return;
    const pending = this.confirm;
    this.cancel();
    if (a === -1) {
      if (l.id) this.controls.select(l.id);
      else this.controls.focus(l);
      return;
    }
    if (a === -2) return;
    if (a === 3 && !pending) {
      this.confirm = s.legends.socket(l)?.id ?? 0;
      return;
    }
    if (s.legends.needsPoint(l, a)) {
      this.waiting = a;
      return;
    }
    if (!this.controls.dispatch({ action: a, ...(a === 3 ? { coreId: pending } : {}) }))
      this.controls.toast('Legend order unavailable');
  }
  private stop() {
    this.voice?.stop();
    this.voice = null;
  }
  private async speak(l: Legend, s: Simulation) {
    const audio = this.controls.audio,
      ctx = audio.ctx;
    if (!ctx || !audio.voiceGain || audio.muted || audio.announcing || s.time - this.lastCue < 28) return;
    this.lastCue = s.time;
    const [stem, start, length] = excerpts[l.faction];
    try {
      this.currentClip ??= fetch(resolveAssetUrl('./assets/sfx/voices/en/campaign/' + stem + '.mp3'))
        .then((r) => r.arrayBuffer())
        .then((b) => ctx.decodeAudioData(b));
      const buffer = await this.currentClip;
      if (!this.enabled || this.simulation !== s || !this.selected || audio.announcing || !audio.voiceGain) return;
      this.stop();
      const src = ctx.createBufferSource(),
        gain = ctx.createGain();
      src.buffer = buffer;
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.82, ctx.currentTime + 0.03);
      gain.gain.setValueAtTime(0.82, ctx.currentTime + length - 0.08);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + length);
      src.connect(gain);
      gain.connect(audio.voiceGain);
      src.start(0, start, length);
      this.voice = src;
    } catch {
      this.currentClip = undefined;
    }
  }
  sync(sim: Simulation | null, team: number, selectedIds: readonly number[], enabled: boolean) {
    if (this.simulation !== sim) {
      this.stop();
      this.currentClip = undefined;
      this.lastCue = -100;
      this.rivalCores.clear();
      this.state = '';
      this.cancel();
      this.selected = false;
    }
    this.simulation = sim;
    if (sim && enabled && team >= 0) {
      // Announce the strategic change, never an enemy position.
      for (const other of sim.legends.roster)
        if (sim.isEnemyTeam(team, other.team)) {
          const previous = this.rivalCores.get(other.team);
          if (previous !== undefined && previous !== other.core)
            this.controls.toast(LEGENDS[other.faction].name + (other.core ? ' awakened' : ' lost a Core'));
          this.rivalCores.set(other.team, other.core);
        }
    }
    const l = sim?.legends?.get(team);
    this.hero = l;
    this.enabled = !!l && enabled;
    this.root.hidden = !this.enabled;
    if (!l || !sim || !enabled) {
      this.cancel();
      this.stop();
      return;
    }
    const u = sim.legends.unit(l.id),
      now = sim.time,
      def = LEGENDS[l.faction];
    const selected = !!u && selectedIds.length === 1 && selectedIds[0] === l.id;
    if (selected && !this.selected) void this.speak(l, sim);
    this.selected = selected;
    if (!selected && (this.confirm || this.waiting >= 0)) this.cancel();
    if (this.confirm && this.confirm !== sim.legends.socket(l, this.confirm)?.id) this.cancel();
    const state = !u ? 'disabled' : l.core ? 'awakened' : (l.channel?.kind ?? 'active');
    if (state !== this.state && this.state) {
      if (state === 'disabled')
        this.controls.toast(def.name + ' disabled' + (this.state === 'awakened' ? ' · Core dropped' : ''));
      if (state === 'awakened') this.controls.toast(def.name + ' awakened');
      if (state === 'active' && this.state === 'awaken') this.controls.toast('Awakening interrupted');
    }
    this.state = state;
    const socket = selected ? sim.legends.socket(l) : undefined;
    const time = l.channel
      ? countdown(l.channel.ends, now)
      : countdown(Math.max(l.stanceUntil, l.gateUntil, l.disabledUntil), now);
    const revive = countdown(l.reviveAt, now);
    const status = !u
      ? l.repair
        ? 'Recovery ' + Math.floor(l.repair) + '/8'
        : revive
          ? 'Disabled · ' + revive + 's'
          : 'Disabled'
      : l.channel
        ? { awaken: 'Awakening', recall: 'Recall', garage: 'Rebuilding' }[l.channel.kind] + ' · ' + time + 's'
        : l.disabledUntil > now
          ? 'Disrupted · ' + time + 's'
          : l.barrier && l.gateUntil > now
            ? 'Gate · ' + Math.ceil(l.barrier)
            : l.stanceUntil > now
              ? 'Deployed · ' + time + 's'
              : l.core
                ? 'Awakened'
                : def.role;
    const hp = u ? Math.ceil((100 * u.hp) / u.maxHp) : 0;
    const cds = l.ready.map((at) => countdown(at, now));
    const allowed = selected
      ? def.actions.map((_, i) =>
          sim.legends.needsPoint(l, i)
            ? !l.channel && l.disabledUntil <= now && l.stanceUntil <= now && !u?.empTimer
            : sim.legends.canAct(team, { action: i })
        )
      : [];
    const rebuild = !u && sim.legends.canAct(team, { action: 4 });
    const count = sim.relics.relics.filter((r) => r.socketTeam === team).length;
    const sig = [
      l.faction,
      l.style,
      hp,
      status,
      selected,
      l.core,
      socket?.id,
      ...cds,
      ...allowed,
      rebuild,
      l.parts,
      count,
      this.waiting,
      this.confirm,
    ].join('|');
    if (sig === this.signature) return;
    this.signature = sig;
    const emblem = portrait(l.faction);
    const style: Memento = l.style;
    const memory = def.mementos[style === 'first' ? 0 : 1];
    this.root.style.setProperty('--legend', def.color);
    this.root.innerHTML =
      '<button class="legend-select" data-action="-1" aria-keyshortcuts="0">' +
      emblem +
      '<span><strong>' +
      def.name +
      '</strong><small>' +
      status +
      '</small></span><kbd>0</kbd></button><div class="legend-vital"><i style="width:' +
      hp +
      '%"></i></div>';
    const text = (s: string) => {
      const line = document.createElement('p');
      line.textContent = s;
      this.root.append(line);
    };
    const action = (a: number, label: string, disabled = false, title = '') => {
      const btn = document.createElement('button');
      btn.className = 'legend-action bt';
      btn.dataset.action = String(a);
      btn.textContent = label;
      btn.disabled = disabled;
      btn.title = title;
      btn.dataset.tip = title;
      this.root.append(btn);
    };
    if (!u) {
      text('Field recovery · Sapper nearby for 8s');
      action(4, 'Rebuild at Yard · 450 VTX', !rebuild);
      return;
    }
    if (!selected) return;
    if (this.confirm) {
      text(
        'Awakening takes 20s. Vault tier ' +
          Math.min(3, count) +
          ' → ' +
          Math.min(3, Math.max(0, count - 1)) +
          '. Movement or damage interrupts. On death either side can claim the Core.'
      );
      action(3, 'Confirm Awakening', !sim.legends.canAct(team, { action: 3, coreId: this.confirm }));
      action(-2, 'Cancel');
      return;
    }
    if (this.waiting >= 0) {
      text(
        def.actions[this.waiting] +
          ' · ' +
          (l.faction === 'aurelia' ? 'Enemy in sight' : l.faction === 'glassbone' ? 'Destination' : 'Gate facing')
      );
      action(-2, 'Cancel');
      return;
    }
    text(memory + (l.faction === 'rustborn' ? ' · ' + l.parts + '/6 parts' : ''));
    def.actions.forEach((name, i) => {
      if (i === def.actions.length - 1 && !l.core) return;
      action(i, name + (cds[i] ? ' · ' + cds[i] + 's' : ''), !!cds[i] || !allowed[i], def.tips[i]);
    });
    if (!l.core && sim.mutators.relics !== false)
      action(
        3,
        'Awaken · 1 Core',
        !socket || !!l.channel,
        'Requires a nearby Yard or Resonance Lab with a socketed Core.'
      );
  }
}
