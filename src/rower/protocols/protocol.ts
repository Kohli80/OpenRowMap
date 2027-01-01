import { t } from '../../i18n';
import type { ProtocolLink } from '../gattLink';
import type { RowerMetrics } from '../types';

export type ProtocolId = 'ftms' | 'ftms-bike' | 'concept2' | 'smartrow' | 'iconsole' | 'fitshow' | 'power';

/** One Bluetooth language rowing machines speak. */
export interface RowerProtocol {
  id: ProtocolId;
  label: string;
  /**
   * True only once somebody rowed with a real machine over this protocol in this app.
   * Everything else carries the word "ungetestet" wherever its name appears.
   */
  tested: boolean;
  /** Machines known to speak it, for the start screen. */
  machines: string;
  /** What the browser's device picker looks for. */
  filters: BluetoothLEScanFilter[];
  /** Services the app must name in the picker, or the browser hides them. */
  services: Array<number | string>;
  /**
   * How well this protocol suits a device, from its services and its name; 0 means not at all.
   * The best one is started first.
   */
  suits(services: ReadonlySet<string>, name: string): number;
  /**
   * Ms from the start of the pull to the moment at which a machine counts and reports the stroke (add-sounds, D0b).
   * Left out until it was measured on a real machine; `?stroke=` tries a value.
   */
  strokeShift?: number;
  /** Subscribes, greets the machine and starts the polls. Throws when a needed part is missing. */
  open(link: ProtocolLink): Promise<void>;
}

/** What a machine shows while nobody rows, whatever its monitor still displays. */
export const AT_REST: Readonly<RowerMetrics> = { strokeRate: 0, pace: 0, power: 0 };

export const UNTESTED = 'ungetestet';

/** Name for the user, with the note that a protocol was never tried on a real machine. */
export function protocolLabel(p: Pick<RowerProtocol, 'label' | 'tested'>): string {
  return p.tested ? p.label : `${p.label} (${t(UNTESTED, 'untested')})`;
}
