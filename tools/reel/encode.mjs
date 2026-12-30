// Encode a single, silent, seamless loop. Run after tools/render-menu-reel.mjs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

// One frame per sample from the 120 Hz capture. No frame duplication or motion estimation.
const fps = 30;
const dissolve = 44;
const seconds = (frames) => (frames / fps).toFixed(6);

// First frame, exclusive end and exposure. Hold the daytime shots closer
// to the night scenes so a cut never lights up the whole menu.
const timeline = [
  ['clash', 0, 512, 1],
  ['train', 0, 504, 0.96],
  ['harvest', 20, 540, 0.87],
  ['siege', 12, 740, 0.84],
  ['bridge', 60, 564, 0.77],
  ['tow', 0, 480, 1.06],
  ['airRaid', 8, 720, 1],
];

// Bake the soft focus into the video once. A short shutter blend smooths
// tracer flashes. Roll off highlights more than shadows and mute faction colors.
function grade(exposure) {
  const chroma = `128+(val-128)*0.55*${exposure}`;
  const luma = `16+(val-16)*(0.94-0.26*(val-16)/219)*${exposure}`;
  return `tmix=frames=3:weights='1 4 1',gblur=sigma=1.65:steps=2,lutyuv=y='${luma}':u='${chroma}':v='${chroma}'`;
}

const run = (args) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });

function assemble(input, output) {
  const args = ['-filter_complex_threads', '6'];
  const filters = [];
  const scaled = `scale=1920:1080:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv444p,setsar=1`;
  const lengths = [];
  for (const [i, [shot, start, end, exposure]] of timeline.entries()) {
    statSync(join(input, shot, String(end - 1).padStart(4, '0') + '.png'));
    args.push(
      '-threads',
      '2',
      '-framerate',
      String(fps),
      '-start_number',
      String(start),
      '-i',
      join(input, shot, '%04d.png'),
    );
    filters.push(`[${i}:v]trim=end_frame=${end - start},${scaled},${grade(exposure)}[s${i}]`);
    lengths.push(end - start);
  }
  // Play the opening frames during the last dissolve so that the loop point
  // itself is two consecutive frames of uninterrupted action.
  filters.push(
    '[s0]split[head][tail]',
    `[head]trim=start_frame=${dissolve},setpts=PTS-STARTPTS[m0]`,
    `[tail]trim=end_frame=${dissolve}[s${timeline.length}]`,
  );
  lengths.push(dissolve);
  let frames = lengths[0] - dissolve;
  for (let i = 1; i < lengths.length; i++) {
    filters.push(
      `[m${i - 1}][s${i}]xfade=duration=${seconds(dissolve)}:offset=${seconds(frames - dissolve)}[m${i}]`,
    );
    frames += lengths[i] - dissolve;
  }
  run([
    ...args,
    '-filter_complex',
    filters.join(';'),
    '-map',
    `[m${timeline.length}]`,
    '-an',
    '-frames:v',
    String(frames),
    '-c:v',
    'libx264',
    '-qp',
    '0',
    '-threads',
    '10',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    output,
  ]);
  return frames;
}

function deliver(input, out, work) {
  const master = join(work, 'edit.mkv');
  const frames = assemble(input, master);
  const source = [
    '-threads',
    '4',
    '-i',
    master,
    '-an',
    '-pix_fmt',
    'yuv420p',
    '-colorspace',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_primaries',
    'bt709',
  ];
  const encoded = join(work, 'encoded.mp4');
  function publish(name, av1 = false) {
    // Remux to move the MP4 index ahead of the first frame and omit encoder metadata.
    const target = join(out, name + '.mp4');
    run([
      '-i',
      encoded,
      '-c:v',
      'copy',
      '-map_metadata',
      '-1',
      '-fflags',
      '+bitexact',
      '-flags:v',
      '+bitexact',
      ...(av1 ? [] : ['-bsf:v', 'filter_units=remove_types=6']),
      '-movflags',
      '+faststart',
      target,
    ]);
    console.log(target, frames, 'frames', statSync(target).size, 'bytes');
  }

  function h264(name, width, rate, peak) {
    // Two passes keep the rapid train pan and the debris readable within a fixed budget.
    const settings = [
      ...source,
      '-vf',
      `scale=${width}:-2:flags=lanczos`,
      '-c:v',
      'libx264',
      '-profile:v',
      'high',
      '-threads',
      '10',
      '-preset',
      'slower',
      // Regular B-frame groups keep the two-minute MP4's timing table under 32 KiB.
      '-x264-params',
      'bframes=5:b-adapt=0:b-pyramid=none:aq-mode=2:aq-strength=0.6',
      '-level:v',
      '3.1',
      '-refs',
      '4',
      '-b:v',
      rate + 'k',
      '-maxrate',
      peak + 'k',
      '-bufsize',
      2 * rate + 'k',
      '-g',
      '180',
      '-passlogfile',
      join(work, 'analysis'),
    ];
    run([...settings, '-pass', '1', '-f', 'null', '-']);
    run([...settings, '-pass', '2', encoded]);
    publish(name);
  }

  function av1(name, width, rate) {
    run([
      ...source,
      ...(width === 1920 ? [] : ['-vf', `scale=${width}:-2:flags=lanczos`]),
      '-c:v',
      'libsvtav1',
      '-preset',
      '4',
      '-b:v',
      rate + 'k',
      '-svtav1-params',
      'lp=7:tune=0',
      '-g',
      '192',
      encoded,
    ]);
    publish(name, true);
  }
  h264('frontline-small', 768, 188, 335);
  av1('frontline-small-av1', 1024, 180);
  h264('frontline', 1280, 570, 960);
  av1('frontline-av1', 1920, 490);
}

const {
  values: { input, out },
} = parseArgs({ options: { input: { type: 'string' }, out: { type: 'string' } } });
if (!input || !out) throw new Error('Pass --input <frame folder> --out <video folder>');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(input, 'encode-'));
try {
  deliver(input, out, work);
} finally {
  rmSync(work, { recursive: true, force: true });
}
