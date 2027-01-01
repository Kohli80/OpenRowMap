import { t } from '../../i18n';
import { fullUuid, type ProtocolLink } from '../gattLink';
import { PacketError } from '../packetReader';
import type { RowerMetrics } from '../types';
import type { RowerProtocol } from './protocol';

const SERVICE = 0xfff0;
const NOTIFY = 0xfff1;
const WRITE = 0xfff2;

const POLL_MS = 500;
const RUNNING = 2;
const STATUS_LENGTH = 15;
const TOTALS_LENGTH = 13;

/** `02`, the command, the XOR of its bytes, `03`. */
const frame = (...command: number[]): number[] => [0x02, ...command, command.reduce((a, b) => a ^ b, 0), 0x03];
const STATUS = frame(0x42);
const TOTALS = frame(0x43, 0x01);

/**
 * Decodes one answer: 0x42 is what happens now, 0x43 01 are the totals.
 * `checkStatus` drops the values of a machine that says it is not running.
 */
export function parseFitShow(view: DataView, checkStatus = true): RowerMetrics | undefined {
  const n = view.byteLength;
  if (n < 4 || view.getUint8(0) !== 0x02) return undefined;
  if (view.getUint8(n - 1) !== 0x03) throw new PacketError('FitShow frame without its end');
  let xor = 0;
  for (let i = 1; i < n - 2; i++) xor ^= view.getUint8(i);
  if (xor !== view.getUint8(n - 2)) throw new PacketError('FitShow checksum');
  const u16 = (at: number): number => view.getUint16(at, true);
  const command = view.getUint8(1);
  if (command === 0x42 && n === STATUS_LENGTH) {
    if (checkStatus && view.getUint8(2) !== RUNNING) return { strokeRate: 0, power: 0 };
    const m: RowerMetrics = { strokeRate: u16(6), power: u16(9) / 10 };
    if (view.getUint8(8) > 0) m.heartRate = view.getUint8(8);
    return m;
  }
  if (command === 0x42 && n === 5) return { strokeRate: 0, power: 0 }; // status only: not running
  if (command === 0x43 && n === TOTALS_LENGTH && view.getUint8(2) === 0x01) {
    const distance = u16(5);
    return {
      elapsedTime: u16(3),
      // The highest bit switches from metres to tens of metres.
      totalDistance: (distance & 0x7fff) * (distance & 0x8000 ? 10 : 1),
      totalEnergy: u16(7) / 10,
      strokeCount: u16(9),
    };
  }
  return undefined;
}

async function open(link: ProtocolLink): Promise<void> {
  // Merach and FitPlus machines use another greeting and do not report a running state.
  const fitPlus = /^(MRK-|XWROW-)/i.test(link.deviceName);
  await link.subscribe(SERVICE, NOTIFY, (view) => parseFitShow(view, !fitPlus));
  const greeting: Array<[number[], string]> = fitPlus
    ? [[[0xaa, 0x01, 0x00, 0x01, 0x55], 'Anmeldung']]
    : [
        [frame(0x41, 0x02), 'Fähigkeiten'],
        [TOTALS, 'Summen'],
        [STATUS, 'Status'],
        [frame(0x44, 0x01), 'Bereit'],
        [frame(0x44, 0x02), 'Start'],
      ];
  await link.greet(SERVICE, WRITE, greeting, POLL_MS);
  let status = true;
  link.every(POLL_MS, async () => {
    const bytes = status ? STATUS : TOTALS;
    status = !status;
    await link.write(SERVICE, WRITE, bytes, 'Abfrage', true);
  });
}

/** FitShow modules and the closely related FitPlus ones. */
export const fitShow: RowerProtocol = {
  id: 'fitshow',
  label: 'FitShow / FitPlus',
  tested: false,
  get machines() {
    return t('Geräte mit Namen FS-…, MRK-… (Merach) oder XWROW-…', 'Machines named FS-…, MRK-… (Merach) or XWROW-…');
  },
  filters: [{ services: [SERVICE] }, { namePrefix: 'FS-' }, { namePrefix: 'MRK-' }, { namePrefix: 'XWROW-' }],
  services: [SERVICE],
  suits: (services) => (services.has(fullUuid(SERVICE)) ? 40 : 0),
  open,
};
