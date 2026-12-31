import { concept2 } from './concept2';
import { cyclingPower } from './cyclingPower';
import { fitShow } from './fitShow';
import { ftms, ftmsBike } from './ftms';
import { fullUuid } from '../gattLink';
import { iConsole } from './iConsole';
import type { ProtocolId, RowerProtocol } from './protocol';
import { smartRow } from './smartRow';

export { UNTESTED, protocolLabel, type ProtocolId, type RowerProtocol } from './protocol';

/** All protocols, the most common first. */
export const PROTOCOLS: readonly RowerProtocol[] = [ftms, concept2, iConsole, fitShow, smartRow, ftmsBike, cyclingPower];

export type ProtocolChoice = ProtocolId | 'auto';

export function isProtocolChoice(value: unknown): value is ProtocolChoice {
  return value === 'auto' || PROTOCOLS.some((p) => p.id === value);
}

/** Services of other gadgets and modules, named only so that the diagnosis can list them. */
const DIAGNOSTIC_SERVICES: ReadonlyArray<number | string> = [
  0x180a, // device information
  0x180d, // heart rate
  0x1816, // speed and cadence
  0xffe0,
  0xff00,
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic serial service
];

/**
 * What the picker is asked: filters of the chosen protocol, of all of them, or no filter at all. All UUIDs in full,
 * because Bluefy on iPad and iPhone refuses the short numbers.
 */
export function pickerOptions(choice: ProtocolChoice, allDevices: boolean): RequestDeviceOptions {
  const optionalServices = [...new Set([...PROTOCOLS.flatMap((p) => p.services), ...DIAGNOSTIC_SERVICES].map(fullUuid))];
  if (allDevices) return { acceptAllDevices: true, optionalServices };
  const chosen = choice === 'auto' ? PROTOCOLS : PROTOCOLS.filter((p) => p.id === choice);
  const filters = new Map(chosen.flatMap((p) => p.filters).map((f) => (f.services ? { ...f, services: f.services.map(fullUuid) } : f)).map((f) => [JSON.stringify(f), f]));
  return { filters: [...filters.values()], optionalServices };
}

/**
 * What to ask next when a browser refuses a request at once and without a proper error: the same again, then no filter,
 * at last nothing but the wish for a device.
 */
export function simplerOptions(options: RequestDeviceOptions): Array<{ what: string; options: RequestDeviceOptions }> {
  return [
    { what: 'noch einmal dieselbe Anfrage', options },
    ...('filters' in options ? [{ what: 'alle Geräte', options: { acceptAllDevices: true, optionalServices: options.optionalServices } }] : []),
    { what: 'alle Geräte, ohne Angabe von Diensten', options: { acceptAllDevices: true } },
  ];
}

/** Protocols to try on a device, best first. A chosen one is tried whatever the device says. */
export function candidates(choice: ProtocolChoice, services: ReadonlySet<string>, name: string): RowerProtocol[] {
  if (choice !== 'auto') return PROTOCOLS.filter((p) => p.id === choice);
  return PROTOCOLS.map((p) => ({ p, score: p.suits(services, name) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ p }) => p);
}
