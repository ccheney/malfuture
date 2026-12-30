import { recordDispatch } from '../../../campaign/deadWeight/dispatchLog.js';
import { LINES } from '../../../campaign/deadWeight/lines.js';
import type { Battle } from './battle.js';

// A line earned on the ground moves out of the victory reel. Conversations
// about recovered evidence and outcomes stay in the film until they are true.
function lifetime(b: Battle) {
  switch (b.op.code) {
    case 'I1':
      return b.flag('retreat');
    case 'I3':
      return b.n('saved') > 0;
    case 'I5':
      return b.now > 9 && b.owns('shelter') && !!b.get('weight');
    case 'I6':
      return b.now > 12 && (!b.disabled('left') || !b.disabled('right'));
    case 'I8':
      return b.flag('rescuedCrew') || b.now > 10;
    case 'G1':
      return b.now > 6;
    case 'G2':
      return b.now > 10 && b.owns('vault');
    case 'G3':
      return b.now > 6;
    case 'G4':
      return b.flag('crossing:car');
    case 'G5':
      return b.flag('bait') || b.flag('alarm');
    case 'G6':
      return b.flag('diverted') || b.now > 38;
    case 'G7':
      return b.owns('mast');
    case 'C1':
      return b.now > 8;
    case 'C2':
    case 'C3':
    case 'C4':
    case 'C5':
      return b.now > 10;
    case 'C6':
      return b.now > 13;
    case 'C7':
    case 'C8':
      return b.n('saved') > 0;
    case 'A2':
    case 'A5':
    case 'R1':
    case 'R4':
    case 'R5':
    case 'R7':
    case 'R8':
      return b.now > 10;
    case 'R2':
      return b.n('smelted') > 0;
    case 'I9':
    case 'G9':
    case 'A9':
    case 'C9':
      return !!b.flag('choice');
    default:
      return false;
  }
}
// The remote scales do not share a cable. One voice, three separate
// bearings. A rushed garage attack can end the battle before a first pour.
function hotMetalRelay(b: Battle) {
  if (!b.n('pours')) return;
  const station = b.n('relay');
  if (station >= 4 || b.now < b.n('nextRelay')) return;
  const [cell, voice, gap] = (
    [
      ['B3', LINES.recall, 3],
      ['D3', LINES.echo, 3.2],
      ['C4', LINES.recall, 3],
      ['C4', LINES.deadLine, 0],
    ] as const
  )[station];
  recordDispatch(b.rt, { at: b.now, voice: voice.id, message: voice.text, cell });
  b.set('air', voice.id);
  b.set('airTime', b.now);
  b.set('airCell', cell);
  b.set('nextRelay', b.now + gap);
  b.add('relay', 1);
  if (station === 2) b.result('call', true);
}

export function fieldRadio(b: Battle) {
  if (b.ended) return;
  if (b.op.code === 'I2') return hotMetalRelay(b);
  if (b.flag('air') || b.now < 3 || !lifetime(b)) return;
  const alt = b.op.code === 'I8' && b.past('I5', 'shelter') ? LINES.saved : undefined;
  const voice = alt?.id ?? 'dw-radio-' + b.op.code;
  recordDispatch(b.rt, { at: b.now, voice, message: alt?.text ?? b.op.radio.line });
  b.set('air', voice);
  b.set('airTime', b.now);
}
