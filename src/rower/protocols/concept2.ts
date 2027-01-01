import { t } from '../../i18n';
import type { ProtocolLink } from '../gattLink';
import { PacketReader } from '../packetReader';
import type { RowerMetrics } from '../types';
import { AT_REST, type RowerProtocol } from './protocol';

const uuid = (id: string): string => `ce06${id}-43e5-11e4-916c-0800200c9a66`;
/** Advertised by the PM5 while it waits for an app. */
const DISCOVERY_SERVICE = uuid('0000');
const INFO_SERVICE = uuid('0010');
const CONTROL_SERVICE = uuid('0020');
const ROWING_SERVICE = uuid('0030');
const GENERAL_STATUS = uuid('0031');
const ADDITIONAL_STATUS = uuid('0032');
const ADDITIONAL_STROKE = uuid('0036');

const NO_HEART_RATE = 255;

/** Byte 9 of General Status: 0 while nobody rows. A short packet counts as rowing. */
export function pm5Rowing(view: DataView): boolean {
  return view.byteLength <= 9 || view.getUint8(9) !== 0;
}

/** General Status: time in 0.01 s, distance in 0.1 m. */
export function parsePm5General(view: DataView): RowerMetrics {
  const r = new PacketReader(view, 'PM5 General Status');
  return { elapsedTime: r.uint24('elapsed time') / 100, totalDistance: r.uint24('distance') / 10 };
}

/** Additional Status: stroke rate, heart rate, pace in 0.01 s per 500 m. */
export function parsePm5Additional(view: DataView): RowerMetrics {
  const r = new PacketReader(view, 'PM5 Additional Status');
  r.skip(3, 'elapsed time');
  r.skip(2, 'speed');
  const m: RowerMetrics = { strokeRate: r.uint8('stroke rate') };
  const heartRate = r.uint8('heart rate');
  if (heartRate !== NO_HEART_RATE && heartRate > 0) m.heartRate = heartRate;
  m.pace = r.uint16('pace') / 100;
  m.avgPace = r.uint16('average pace') / 100;
  return m;
}

/** Additional Stroke Data, once per stroke: power in watts and the stroke count. */
export function parsePm5Stroke(view: DataView): RowerMetrics {
  const r = new PacketReader(view, 'PM5 Additional Stroke Data');
  r.skip(3, 'elapsed time');
  const power = r.uint16('power');
  r.skip(2, 'calories');
  return { power, strokeCount: r.uint16('stroke count') };
}

async function open(link: ProtocolLink): Promise<void> {
  // Only General Status tells that the rower has stopped; the others keep their last values.
  let rowing = false;
  const atRest = (m: RowerMetrics): RowerMetrics => (rowing ? m : { ...m, ...AT_REST });
  await link.subscribe(ROWING_SERVICE, GENERAL_STATUS, (view) => {
    rowing = pm5Rowing(view);
    return atRest(parsePm5General(view));
  });
  await link.subscribe(ROWING_SERVICE, ADDITIONAL_STATUS, (view) => atRest(parsePm5Additional(view)));
  await link.subscribe(ROWING_SERVICE, ADDITIONAL_STROKE, (view) => atRest(parsePm5Stroke(view)));
}

/** Concept2's own service of the PM5 monitor. */
export const concept2: RowerProtocol = {
  id: 'concept2',
  label: 'Concept2 PM5',
  tested: false,
  get machines() {
    return t('Concept2 RowErg mit PM5 (am Monitor „Connect“ wählen)', 'Concept2 RowErg with PM5 (choose “Connect” on the monitor)');
  },
  filters: [{ services: [DISCOVERY_SERVICE] }, { services: [ROWING_SERVICE] }, { namePrefix: 'PM5' }],
  services: [DISCOVERY_SERVICE, INFO_SERVICE, CONTROL_SERVICE, ROWING_SERVICE],
  // Newer PM5 offer FTMS as well; their own service says more.
  suits: (services) => (services.has(ROWING_SERVICE) ? 110 : 0),
  open,
};
