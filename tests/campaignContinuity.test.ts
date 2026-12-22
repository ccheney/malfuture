import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vite-plus/test';
import sceneCuts from '../src/game/campaign/broadcasts/sceneCuts.json';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { getDayTwelveRelayWitnesses, HANDOFF_WITNESSES } from '../src/game/campaign/narrative/cast.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignCommandId } from '../src/game/campaign/types.js';
import { lastLiftScenes } from '../src/ui/campaignInteractivePanels.js';
import { storyArt, timedPictures } from '../src/ui/campaignPictures.js';

interface Shot {
  file: string;
  group: string;
  scene: string;
  shot: string;
  job: string;
  firstCue: number;
  endCueExclusive: number;
  references: string[];
}

const ledger: Shot[] = JSON.parse(
  readFileSync(new URL('../docs/campaign/visual-provenance.json', import.meta.url), 'utf8')
).images;
const shots = ledger.filter((entry) => entry.file.endsWith('.webp'));
const byFile = new Map(shots.map((entry) => [entry.file, entry]));

// A pickup can use a mesh angle (@), a solo study (%) or a paired/earlier
// plate. Test the subject of the reference, never an exact prompt or set list.
const subjects: Record<string, string[]> = {
  'pell-tack': ['pell', 'tack'],
  'shift-pair': ['may', 'brother'],
  'venn-marshal': ['venn', 'forty-seven'],
  'tik-mother': ['tik', 'long-mother'],
  'coil-sunday': ['coil', 'sunday'],
  dual: ['nine-driver', 'family'],
  face: ['shared-face'],
  mask: ['shared-face'],
  room: ['sunday'],
  '#rustborn-door': ['sunday'],
  '~10': ['pell', 'tack'],
  '~16-1': ['tik'],
  '~20-1': ['june'],
};
function references(row: Shot) {
  return row.references.flatMap((ref) => {
    const id = ref.replace(/^[@%]/, '').replace(/-(angle|front|right|rear|overhead|three-quarter)$/, '');
    return subjects[id] ?? [id];
  });
}

function checkCast(row: Shot, ...people: string[]) {
  const refs = references(row);
  for (const id of people) {
    assert(refs.includes(id), `${row.scene} / ${row.shot} needs ${id}, found ${row.references.join(', ')}`);
  }
}

function playedShot(art: string) {
  const file = storyArt(art).split('/').at(-1)!;
  const row = byFile.get(file);
  assert(row, `Missing cinematic ledger entry for ${file}`);
  return row;
}

// The player resolves the shot, including renamed files such as 02 → shift-answer.
// Follow the relevant spoken phrase if neighboring cuts are split or retimed.
function cueShot(scene: keyof typeof sceneCuts, phrase: string, expected: string, ...people: string[]) {
  const recordings = sceneCuts[scene].recordings;
  const track = sceneTrack(
    scene,
    CAMPAIGN_COMMAND_ORDER.find((id) => id in recordings)
  );
  const index = track.cues.findIndex((c) => c.text.includes(phrase));
  const cue = track.cues[index];
  assert(cue, `Missing "${phrase}" in ${scene}`);
  const frame = timedPictures(track).findLast((f) => f.startMs <= cue.startMs);
  assert(frame, `Missing picture in ${scene} for "${phrase}"`);
  const row = playedShot(frame.art);
  assert.equal(row.scene, scene, frame.art);
  assert.equal(row.shot, expected, `${scene} / "${phrase}"`);
  assert(row.firstCue <= index && index < row.endCueExclusive, expected);
  checkCast(row, ...people);
  return row;
}

test('personal histories follow the same cast from introduction to the decisive action', () => {
  cueShot('ironbloom-prologue', 'mind out of the gate', 'p-transfer', 'forty-seven');
  cueShot('ironbloom-prologue', 'Chair Venn taught', '01', 'venn', 'forty-seven');
  cueShot('ironbloom-01', 'up on blocks', 'blocks', 'brother');
  cueShot('ironbloom-01', 'amber lights', '02', 'may', 'brother');
  cueShot('ironbloom-01', 'welding spider named Tack', '03', 'tack', 'forty-seven');
  cueShot('ironbloom-08', 'your shoulders', '06', 'forty-seven');

  cueShot('glassbone-prologue', 'your limp', 'borrowed-limp', 'pell', 'prism');
  cueShot('glassbone-01', 'old runner takes your hand', 'touch-glass', 'runner', 'prism');
  cueShot('glassbone-02', 'clamped over his tongue', 'jaw-seal', 'rill');
  cueShot('glassbone-02', 'on a bottle', '09', 'rill');
  cueShot('glassbone-08', 'child from the Covenant', 'tik-locker', 'tik');
  cueShot('glassbone-09', 'full weight leaves', 'book-transfer', 'pell', 'prism');

  cueShot('chitin-05', 'left foot tucked', 'c-left', 'long-mother', 'oracle');
  cueShot('chitin-05', 'Tik tries', 'c-mimic', 'tik');
  cueShot('chitin-07', 'turn her head away', '17', 'tik', 'oracle');
  cueShot('chitin-08', 'Tik goes in after her', '18', 'tik', 'long-mother');
  cueShot('chitin-09', 'shelter the carrier', 'c-shelter', 'long-mother');
  for (const row of shots.filter((s) => /^chitin-(prologue|0[1-4]|visit-[12])$/.test(s.scene))) {
    assert(!references(row).includes('long-mother'), `Great body before the molts in ${row.shot}`);
  }

  cueShot('rustborn-01', 'under a borrowed tow rig', 'p-bay', 'coil');
  cueShot('rustborn-08', 'empty school', '29', 'coil', 'school');
  cueShot('rustborn-08', 'carry her back', 'r-carry', 'scrapjack', 'coil');
});

test('the shared orbital face, June in the field and the Orbital Director stay distinct', () => {
  cueShot('aurelia-prologue', 'throat microphone', 'a-gale-voice', 'director');
  cueShot('aurelia-prologue', 'same gold face', '19', 'shared-face');
  cueShot('aurelia-01', 'June takes a picture', '20', 'june');
  cueShot('aurelia-09', 'Orris calls', 'a-offer', 'shared-face');
  cueShot('aurelia-09', 'June answers', 'a-view', 'june');
  // Station children also borrow faceplates. Apply this exclusion specifically
  // to Orris and June's office, not to June helping children share a face.
  for (const row of shots.filter((s) =>
    ['19', 'a-rain', 'w-shared', 'w-lean', 'w-sideways', 'z-shared', 'z-before'].includes(s.shot)
  )) {
    checkCast(row, 'shared-face');
    assert(!references(row).includes('june'), `Duplicate mobile June in ${row.shot}`);
  }
});

test('opposite witnesses keep the same actors on the moving train, scale camera and kitchen threshold', () => {
  for (const [id, first, second] of [
    [
      'witness-day5-maglev-swap',
      cueShot('ironbloom-04', 'weigh slip', '04', 'pell', 'tack'),
      cueShot('glassbone-04', 'original weight', '10', 'pell', 'tack'),
    ],
    [
      'witness-day8-slag-delta',
      cueShot('ironbloom-06', 'onto the block and waves', 'wave-scale', 'tack'),
      cueShot('chitin-06', 'waving both arms', 'c-wave', 'tack'),
    ],
    [
      'witness-day8-terrace-mesa',
      cueShot('aurelia-06', 'mayor of Sunday', '23', 'june', 'sunday'),
      cueShot('rustborn-06', 'borrow a pencil', '28', 'june', 'sunday'),
    ],
  ] as const) {
    const witness = HANDOFF_WITNESSES.find((w) => w.id === id);
    assert(witness, id);
    assert.deepEqual(new Set([first.scene, second.scene]), new Set(witness.chapterIds), id);
    assert.notEqual(first.job, second.job, id + ' needs a reverse angle');
  }
  cueShot('chitin-06', 'marking arm', '16', 'tik');
  cueShot('aurelia-06', 'same kitchen', '22', 'june', 'sunday');
  cueShot('rustborn-09', 'polished flank', '30', 'sunday', 'skimmer');
});

test('the boarding gantry and departure chime share the launch vehicle across both eras', () => {
  const terminal = cueShot('of-01-red-bathing-cap', 'off Vesper', 'w-boarding');
  const reference = '~' + terminal.shot;
  const family = cueShot('of-01-red-bathing-cap', 'kitchen chairs', 'w-chair');
  cueShot('of-01-red-bathing-cap', 'ran down to the docks', 'w-evacuation', reference, '~' + family.shot);
  cueShot('of-02-municipal-pool', 'a ship went up', 'w-launch', '~flight-study');
  const finalDeparture = cueShot('of-03-second-circuit', 'lights of the ship', 'p-ship', '~flight-study');
  const wave = cueShot('of-03-second-circuit', 'waved at a passing bus', 'p-wave');
  assert.equal(finalDeparture.endCueExclusive, wave.firstCue);
  cueShot('b1-03-second-note-hum', 'towers used to play', 'w-then', reference, '~w-third');
  cueShot('of-05-five-waiting-vehicles', 'little mark punched', 'w-rubbing', '~w-ticket');
  cueShot('of-06-intact-vesper-two-notes', 'under the sea', 'w-vesper', '~z-vesper');

  // The witnesses describe the same empty pier with five different clocks.
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    const track = sceneTrack('b3-03-baths-testimony', command);
    const cue = track.cues.find((line) => line.text.includes('ships left early'))!;
    const art = timedPictures(track).findLast((frame) => frame.startMs <= cue.startMs)!.art;
    const pier = playedShot(art);
    assert.equal(pier.shot, 'w-empty-dock');
    assert.deepEqual(pier.references, ['~p-cranes']);
  }
});

test('the same driver returns after the flood and Night Service has one shared face', () => {
  cueShot('of-01-red-bathing-cap', 'night shift', 'w-red-bathing-cap', 'nine-driver');
  cueShot('of-01-red-bathing-cap', 'cap on the mirror', 'w-mirror', 'nine-driver');
  cueShot('of-04-anyone-for-the-baths', 'empty seats', 'w-anyone', 'nine-driver');
  cueShot('b2-05-june-stop-number', 'single gold faceplate', 'w-shared', 'shared-face');
  cueShot('b2-05-june-stop-number', 'leans close', 'w-lean', 'shared-face');
  cueShot('b2-05-june-stop-number', 'fallen asleep', 'w-sideways', 'shared-face');
  cueShot('b3-06-very-big-car-june', 'Morning, Director', 'w-clear', 'sweep');
});

test('Night Service cuts to the actual speaker for every player and reply', () => {
  const portraits: Record<CampaignCommandId, string> = {
    ironbloom: 'forty-seven',
    glassbone: 'prism',
    chitin: 'oracle',
    aurelia: 'director',
    rustborn: 'scrapjack',
  };
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    const seen = new Set<string>();
    for (const prefix of ['b2-03-circuit-active-command-', 'b2-04-circuit-recording-']) {
      const track = sceneTrack(prefix + command, command);
      const frames = timedPictures(track);
      for (const cue of track.cues) {
        const speaker = CAMPAIGN_COMMAND_ORDER.find((id) => id === cue.speaker.toLowerCase());
        if (!speaker) continue;
        const frame = frames.findLast((f) => f.startMs <= cue.startMs);
        assert(frame, track.id);
        const row = playedShot(frame.art);
        assert.equal(row.scene, track.id, frame.art);
        checkCast(row, portraits[speaker]);
        seen.add(speaker);
      }
    }
    assert.equal([...seen][0], command);
    assert.deepEqual(seen, new Set(CAMPAIGN_COMMAND_ORDER));
  }
});

test('the last carriers match the same transfers in the field and on the freight channel', () => {
  cueShot('chitin-09', 'first step with the Bell', 'c-bell', 'mantis');
  cueShot('rustborn-09', 'Mantis sets the Bell down', 'r-mine', 'mantis');
  cueShot('rustborn-09', 'gold skimmer pulls alongside', 'r-transfer', 'skimmer');
  cueShot('aurelia-09', 'take the Bell across', 'a-bell', 'skimmer');
  cueShot('ironbloom-09', 'Striker takes the Bell', 'striker-bell', 'striker');
  // Match the relay by recipient. A pickup can change the case, plate or
  // background reference while preserving who carries or witnesses the load.
  const handoffs = new Map([
    ['glassbone', cueShot('last-mile', '4:10', 'z-departure', 'pell')],
    ['chitin', cueShot('last-mile', 'Mantis takes the case', 'z-hushed', 'mantis')],
    ['rustborn', cueShot('last-mile', 'school passes the truck', 'z-passing-place', 'school')],
    ['aurelia', cueShot('last-mile', 'gold skimmer', 'z-surf', 'skimmer')],
    ['ironbloom', cueShot('last-mile', 'Striker no bigger', 'z-small-courier', 'striker')],
    ['joint', cueShot('last-mile', '5:02', 'z-white-line', 'striker')],
  ]);
  let previous = -1;
  for (const witness of getDayTwelveRelayWitnesses()) {
    const row = handoffs.get(witness.toCommand);
    assert(row && row.firstCue > previous, `Relay out of order at ${witness.filmTimestamp}`);
    previous = row.firstCue;
  }
  cueShot('last-mile', 'fare for the inspection shop', 'z-fare', 'nine-driver');
  cueShot('last-mile', 'paid for a freight transfer', 'z-deposit', 'nim', 'nine-driver');
});

test('the welder keeps all four legs until the bearing breaks and never regains them in the present', () => {
  cueShot('ironbloom-09', 'reading the names', 'tack-names', 'tack');
  for (const row of shots) {
    const afterBreak = /^(yard-[56]$|landing-|lift-|view$|after-)/.test(row.scene);
    const wrongBody = afterBreak ? 'tack' : 'hurt';
    assert(!references(row).includes(wrongBody), `${row.scene} / ${row.shot} cannot use ${wrongBody}`);
  }
  cueShot('yard-4', 'riding the rings', 'z-oval', 'tack');
  cueShot('yard-4', 'spare into place', 'z-spare', 'tack');
  cueShot('yard-4', 'one whole turn', 'z-true');
  cueShot('yard-4', 'teeth of the first ring', 'z-teeth');
  cueShot('yard-5', 'third note', 'z-third', 'hurt');
  cueShot('after-hospital', 'through a vent', 'z-vent', 'hurt');
  cueShot('after-ironbloom', 'three legs short', 'z-braced', 'hurt');
  cueShot('after-ironbloom-lost', 'three legs short', 'z-steady', 'hurt');
});

test('the closing recollections return to a single housing before June moves to the window', () => {
  for (const [scene, memory, window] of [
    ['after-aurelia', 'z-shared', 'z-long-cord'],
    ['after-aurelia-children', 'z-before', 'z-green-seat'],
  ] as const) {
    cueShot(scene, 'same gold face', memory, 'shared-face');
    cueShot(scene, 'phone cord', window, 'june');
  }
  cueShot('after-chitin', 'six extra legs', 'z-twelve', 'tik');
  cueShot('after-chitin-nursery', 'six too many', 'z-squeeze', 'tik');
});

test('passenger shots and personal outcomes stay on their own side of each choice', () => {
  const lifts: Record<string, string> = {
    'ironbloom-lift-dies': 'z-pass-hot',
    'ironbloom-lift-shop': 'z-late-clamp',
    'glassbone-lift-racks': 'z-stamp-racks',
    'glassbone-lift-charts': 'z-stamp-chart',
    'chitin-lift-long-mother': 'z-fish-eye',
    'chitin-lift-nursery': 'z-wait-next',
    'aurelia-lift-pots': 'z-tagged',
    'aurelia-lift-children': 'z-blink',
    'rustborn-lift-school': 'z-pie-tin',
    'rustborn-lift-kitchen': 'z-pan',
  };
  const endings = [
    'z-last-in-line',
    'z-no-chair',
    'z-out-loud',
    'z-count-glass',
    'z-twelve',
    'z-squeeze',
    'z-seed-call',
    'z-door-marks',
    'z-hubcap',
    'z-tray',
  ];
  cueShot('after-ironbloom', 'Chair Venn waits', 'z-last-in-line', 'venn');
  cueShot('after-glassbone', 'out loud', 'z-out-loud', 'rill');
  cueShot('after-glassbone-silent', 'fingertip', 'z-count-glass', 'rill');
  for (const row of shots.filter((s) => s.scene === 'after-ironbloom-lost')) {
    assert(!references(row).includes('venn'), `Venn did not survive the cab in ${row.shot}`);
  }
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    for (const { id } of CAMPAIGN_CATALOG.ending.roadChoices[command].options) {
      for (const venn of [true, false])
        for (const voice of [true, false]) {
          const outcome = {
            ironbloom: venn ? 'z-last-in-line' : 'z-no-chair',
            glassbone: voice ? 'z-out-loud' : 'z-count-glass',
            chitin: id === 'chitin-lift-nursery' ? 'z-squeeze' : 'z-twelve',
            aurelia: id === 'aurelia-lift-children' ? 'z-door-marks' : 'z-seed-call',
            rustborn: id === 'rustborn-lift-school' ? 'z-hubcap' : 'z-tray',
          }[command];
          const played = lastLiftScenes(command, id, venn, voice).flatMap((scene) =>
            timedPictures(sceneTrack(scene.id, command)).map((frame) => playedShot(frame.art).shot)
          );
          const choices = played.filter(
            (shot) => shot && (Object.values(lifts).includes(shot) || endings.includes(shot))
          );
          assert.deepEqual(choices, [lifts[id], outcome], `${id}, Venn alive ${venn}, Rill has voice ${voice}`);
        }
    }
  }
});
