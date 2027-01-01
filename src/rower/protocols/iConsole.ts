import { t } from '../../i18n';
import { fullUuid, type ProtocolLink } from '../gattLink';
import { PacketError } from '../packetReader';
import type { RowerMetrics } from '../types';
import type { RowerProtocol } from './protocol';

/** Serial service of the usual Bluetooth module; older ones use FFF0. */
const SERIAL = { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', write: '49535343-8841-43f4-a8d4-ecbe34729bb3', notify: '49535343-1e4d-4bd9-ba61-23c647249616' };
const VENDOR = { service: 0xfff0, write: 0xfff2, notify: 0xfff1 };

const POLL_MS = 500;
const COMMAND_PAUSE_MS = 400;
const DATA_LENGTH = 23;
const ROWER = 0xe7;
/** Merach NovaRow R50 speaks the same language under another number. */
const NOVAROW = 0xe8;

/** Adds the checksum: the sum of all bytes. */
const frame = (...bytes: number[]): number[] => [...bytes, bytes.reduce((a, b) => a + b, 0) & 0xff];

/**
 * Decodes the answer to a poll: `f0 b2 01 e7`, then values with 1 added to every byte
 * (so none is zero), pairs in base 99, checksum. Undefined for other answers.
 */
export function parseIConsole(view: DataView): RowerMetrics | undefined {
  if (view.byteLength < 4 || view.getUint8(0) !== 0xf0 || view.getUint8(1) !== 0xb2) return undefined;
  if (view.byteLength !== DATA_LENGTH) throw new PacketError(`iConsole length ${view.byteLength} instead of ${DATA_LENGTH}`);
  let sum = 0;
  for (let i = 0; i < DATA_LENGTH - 1; i++) sum += view.getUint8(i);
  if ((sum & 0xff) !== view.getUint8(DATA_LENGTH - 1)) throw new PacketError('iConsole checksum');
  const one = (at: number): number => Math.max(0, view.getUint8(at) - 1);
  const pair = (at: number): number => one(at) * 99 + one(at + 1);
  const m: RowerMetrics = {
    elapsedTime: one(4) * 60 + one(5),
    strokeCount: pair(6),
    strokeRate: pair(8),
    totalDistance: pair(10),
    totalEnergy: pair(12),
    power: pair(16),
    resistanceLevel: one(20),
  };
  const heartRate = pair(14);
  if (heartRate > 0) m.heartRate = heartRate;
  // At a standstill the monitor keeps showing the last pace.
  m.pace = m.strokeRate! > 0 ? one(18) * 60 + one(19) : 0;
  return m;
}

async function open(link: ProtocolLink): Promise<void> {
  const { service, write, notify } = link.has(SERIAL.service, SERIAL.notify) ? SERIAL : VENDOR;
  await link.subscribe(service, notify, parseIConsole);
  const novaRow = /^MRK-R11S-/i.test(link.deviceName);
  const id = novaRow ? NOVAROW : ROWER;
  const greeting: Array<[number[], string]> = novaRow
    ? [
        [frame(0xf0, 0xa5, 0x44, 0x01, 0x04), 'Bluetooth-Modus'],
        [frame(0xf0, 0xa0, 0x44, 0x01), 'Bluetooth-Modus'],
        [frame(0xf0, 0xa0, 0x01, id), 'Anmeldung'],
      ]
    : [
        [frame(0xf0, 0xa0, 0x01, 0x00), 'Anmeldung'],
        [frame(0xf0, 0xa0, 0x01, id), 'Anmeldung'],
        [frame(0xf0, 0xa1, 0x01, id), 'Gerätestatus'],
        [frame(0xf0, 0xa3, 0x01, id, 0x01), 'Modus'],
        // The checksum of this one is wrong (0x86 would be right), but it is what working apps send.
        [[0xf0, 0xa4, 0x01, id, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0x83], 'Vorgaben'],
      ];
  greeting.push([frame(0xf0, 0xa5, 0x01, id, 0x02), 'Start']);
  await link.greet(service, write, greeting, COMMAND_PAUSE_MS);
  link.every(POLL_MS, () => link.write(service, write, frame(0xf0, 0xa2, 0x01, id), 'Abfrage', true));
}

/** Monitors of the iConsole+ app, built into the machines of many brands. */
export const iConsole: RowerProtocol = {
  id: 'iconsole',
  label: 'iConsole+',
  tested: false,
  get machines() {
    return t('Skandika, Christopeit, Toorx, Odin, Merach NovaRow R50 und andere mit iConsole+-App', 'Skandika, Christopeit, Toorx, Odin, Merach NovaRow R50 and others with the iConsole+ app');
  },
  filters: [
    { services: [SERIAL.service] },
    { namePrefix: 'i-Console' },
    { namePrefix: 'I-CONSOLE' },
    { namePrefix: 'iConsole' },
    { namePrefix: 'ICONSOLE' },
    { namePrefix: 'MRK-R11S-' },
  ],
  services: [SERIAL.service, VENDOR.service],
  suits: (services, name) => {
    const named = /^(i-?console|MRK-R11S-)/i.test(name);
    if (services.has(SERIAL.service)) return 60;
    // Many languages share FFF0; without the name another one is more likely.
    return services.has(fullUuid(VENDOR.service)) ? (named ? 60 : 30) : 0;
  },
  open,
};
