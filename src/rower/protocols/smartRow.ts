import { t } from '../../i18n';
import { fullUuid, type ProtocolLink } from '../gattLink';
import { PacketError } from '../packetReader';
import type { RowerMetrics } from '../types';
import { AT_REST, type RowerProtocol } from './protocol';

const SERVICE = 0x1234;
const WRITE = 0x1235;
const NOTIFY = 0x1236;

const POLL_MS = 1000;
const POLL = 0x24; // "$"
/** "$", return, "V@", return: asks for the version and sets the counters to zero. */
const GREETING = [0x24, 0x0d, 0x56, 0x40, 0x0d];
const KEY_PAUSE_MS = 100;
/** Letter, 5 digits of distance, 8 characters of values, 2 of checksum. */
const MESSAGE_LENGTH = 16;

const digits = (text: string, from: number, to: number): number => Number(text.slice(from, to).replace(/ /g, '0'));

/** Decodes one SmartRow message such as `d00042 2450017B3`: which values it holds depends on its first letter. */
export function parseSmartRowMessage(text: string): RowerMetrics | undefined {
  if (!/^[a-fx-z]/.test(text)) return undefined;
  if (text.length < MESSAGE_LENGTH) throw new PacketError(`SmartRow truncated: ${text.length} of ${MESSAGE_LENGTH} characters`);
  let sum = 0;
  for (let i = 0; i < 14; i++) sum += text.charCodeAt(i);
  const expected = (sum & 0xff).toString(16).padStart(2, '0');
  if (text.slice(14, 16).toLowerCase() !== expected) throw new PacketError(`SmartRow checksum: ${text.slice(14, 16)} instead of ${expected}`);

  const totalDistance = digits(text, 1, 6);
  if (!Number.isFinite(totalDistance)) throw new PacketError(`SmartRow distance "${text.slice(1, 6)}"`);
  const m: RowerMetrics = { totalDistance };
  const set = (key: keyof RowerMetrics, value: number) => {
    if (Number.isFinite(value)) m[key] = value;
  };
  switch (text[0]) {
    case 'a':
      set('elapsedTime', digits(text, 6, 9) * 60 + digits(text, 9, 11));
      break;
    case 'c':
      set('power', digits(text, 6, 9));
      set('avgPower', digits(text, 9, 14) / 10);
      break;
    case 'd':
      set('strokeRate', digits(text, 6, 9) / 10);
      set('strokeCount', digits(text, 9, 13));
      break;
    case 'e':
      set('pace', digits(text, 6, 7) * 60 + digits(text, 7, 9));
      set('avgPace', digits(text, 9, 10) * 60 + digits(text, 10, 12));
      break;
    case 'f':
      // "!" means that nobody is rowing.
      if (text[11] === '!') Object.assign(m, AT_REST);
      break;
  }
  return m;
}

async function open(link: ProtocolLink): Promise<void> {
  let rest = '';
  let locked = false;
  let resting = false;
  await link.subscribe(SERVICE, NOTIFY, (view) => {
    rest += String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    if (!locked && /V3\.|KEYLOCK/.test(rest)) {
      locked = true;
      link.problem(t('Dieses SmartRow hat Firmware V3 mit Schlüsselsperre. Es gibt seine Daten nur an die SmartRow-App.', 'This SmartRow has firmware V3, which is locked. It gives its data only to the SmartRow app.'));
    }
    // A message ends with a return; the last piece stays unless it is complete already.
    const pieces = rest.split(/[\r\n]+/);
    const last = pieces.pop() ?? '';
    if (last.length >= MESSAGE_LENGTH) pieces.push(last);
    rest = last.length >= MESSAGE_LENGTH ? '' : last;
    let m: RowerMetrics | undefined;
    for (const piece of pieces) {
      const part = parseSmartRowMessage(piece);
      if (!part) continue;
      m = { ...m, ...part };
      // Only message "f" tells that nobody rows; the others go on with the last stroke.
      if (piece.startsWith('f')) resting = part.strokeRate === 0;
    }
    return m && (resting ? { ...m, ...AT_REST } : m);
  });
  await link.greet(SERVICE, WRITE, GREETING.map((byte) => [[byte], 'Begrüßung']), KEY_PAUSE_MS);
  link.every(POLL_MS, () => link.write(SERVICE, WRITE, [POLL], 'Abfrage', true));
}

/** SmartRow power meter in the pulley of WaterRower machines. */
export const smartRow: RowerProtocol = {
  id: 'smartrow',
  label: 'SmartRow',
  tested: false,
  get machines() {
    return t('WaterRower mit SmartRow-Umlenkrolle (Firmware V3 ist gesperrt)', 'WaterRower with the SmartRow pulley (firmware V3 is locked)');
  },
  filters: [{ services: [SERVICE] }, { namePrefix: 'SmartRow' }, { namePrefix: 'SMARTROW' }],
  services: [SERVICE],
  suits: (services) => (services.has(fullUuid(SERVICE)) ? 80 : 0),
  open,
};
