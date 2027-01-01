import { t } from '../../i18n';
import { FTMS_CONTROL_POINT, FTMS_SERVICE, INDOOR_BIKE_DATA_CHARACTERISTIC, ROWER_DATA_CHARACTERISTIC, parseIndoorBikeData, parseRowerData } from '../ftmsParser';
import { fullUuid, type ProtocolLink } from '../gattLink';
import type { RowerMetrics } from '../types';
import type { RowerProtocol } from './protocol';

/** Some machines send nothing before the app took control and pressed "start". */
const START_AFTER_MS = 3000;
const REQUEST_CONTROL = 0x00;
const START_OR_RESUME = 0x07;
const RESPONSE = 0x80;
const RESULTS: Record<number, string> = {
  1: 'angenommen',
  2: 'nicht unterstützt',
  3: 'falscher Parameter',
  4: 'fehlgeschlagen',
  5: 'Steuerung nicht erlaubt',
};

async function open(link: ProtocolLink, characteristic: number, parse: (view: DataView) => RowerMetrics): Promise<void> {
  let packets = 0;
  await link.subscribe(FTMS_SERVICE, characteristic, (view) => {
    packets++;
    return parse(view);
  });
  if (!link.has(FTMS_SERVICE, FTMS_CONTROL_POINT)) {
    link.log('info', 'kein Steuerpunkt, das Gerät muss von selbst senden');
    return;
  }
  link.after(START_AFTER_MS, async () => {
    if (packets > 0) return;
    link.log('info', 'noch keine Pakete, starte das Gerät über den Steuerpunkt');
    await link.subscribe(FTMS_SERVICE, FTMS_CONTROL_POINT, (view) => {
      if (view.byteLength >= 3 && view.getUint8(0) === RESPONSE) {
        const result = view.getUint8(2);
        link.log(result === 1 ? 'ok' : 'warn', `Steuerpunkt: Befehl 0x${view.getUint8(1).toString(16).padStart(2, '0')} ${RESULTS[result] ?? `Antwort ${result}`}`);
      }
      return undefined;
    });
    await link.write(FTMS_SERVICE, FTMS_CONTROL_POINT, [REQUEST_CONTROL], 'Steuerung anfordern');
    await link.write(FTMS_SERVICE, FTMS_CONTROL_POINT, [START_OR_RESUME], 'Start');
  });
}

const hasFtms = (services: ReadonlySet<string>): boolean => services.has(fullUuid(FTMS_SERVICE));

/** Bluetooth SIG standard for fitness machines, Rower Data 0x2AD1. */
export const ftms: RowerProtocol = {
  id: 'ftms',
  get label() {
    return t('FTMS Rudergerät', 'FTMS rowing machine');
  },
  tested: true,
  get machines() {
    return t('Bluetooth-Standard: viele neuere Geräte, WaterRower mit ComModule, Geräte für Kinomap und Zwift', 'Bluetooth standard: many newer machines, WaterRower with ComModule, machines for Kinomap and Zwift');
  },
  filters: [{ services: [FTMS_SERVICE] }],
  services: [FTMS_SERVICE],
  suits: (services) => (hasFtms(services) ? 100 : 0),
  open: (link) => open(link, ROWER_DATA_CHARACTERISTIC, parseRowerData),
};

/** Rowers whose module reports itself as an exercise bike, Indoor Bike Data 0x2AD2. */
export const ftmsBike: RowerProtocol = {
  id: 'ftms-bike',
  get label() {
    return t('FTMS als Fahrrad', 'FTMS as a bike');
  },
  tested: false,
  get machines() {
    return t('Rudergeräte, deren Bluetooth-Modul sich als Fahrrad meldet', 'Rowing machines whose Bluetooth module presents itself as a bike');
  },
  filters: [{ services: [FTMS_SERVICE] }],
  services: [FTMS_SERVICE],
  suits: (services) => (hasFtms(services) ? 90 : 0),
  open: (link) => open(link, INDOOR_BIKE_DATA_CHARACTERISTIC, parseIndoorBikeData),
};
