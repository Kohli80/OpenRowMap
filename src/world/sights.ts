import { t } from '../i18n';
import type { RouteId, Trip } from '../route/routes';

/** A sight that is named in the picture while the boat comes past. */
export interface Sight {
  name: string;
  /** The place its line points to: x east, z south on the local plane, y metres above sea level. */
  x: number;
  y: number;
  z: number;
  /** The stretch, in metres rowed, on which it stands free and large enough in the picture. */
  from: number;
  to: number;
}

/** The stretches for both directions; in one of them a sight may lie behind the boat all the time. */
interface SightOfRoute extends Pick<Sight, 'name' | 'x' | 'y' | 'z'> {
  there?: [number, number];
  back?: [number, number];
}

/**
 * Chosen by hand from the landmarks and waterfalls of the routes; the map knows many more, mostly small chapels and
 * streams. The stretches follow from terrain and buildings in the line of sight and were looked at in the app.
 */
export const SIGHTS: Record<RouteId, SightOfRoute[]> = {
  'linz-ottensheim': [
    { name: 'Quadrill', x: -442, y: 363, z: 1042, there: [20, 230], back: [11860, 11940] },
    { name: 'Brucknerhaus', x: -782.6, y: 276.9, z: 1177.3, there: [700, 960], back: [11680, 11850] },
    { name: 'Mariendom', x: -1288, y: 385, z: 2279, there: [1000, 1250] },
    { name: 'Lentos', x: -1082.2, y: 275.6, z: 1418.5, there: [1150, 1420], back: [11575, 11640] },
    { name: 'Ars Electronica Center', x: -1365, y: 285, z: 1250.7, there: [1270, 1480] },
    { name: 'Linzer Schloss', x: -1539.7, y: 312.9, z: 1748.7, there: [1450, 1750], back: [10150, 10700] },
    { name: 'Kalvarienbergkirche', x: -3253.5, y: 315, z: 1656.9, there: [3050, 3400], back: [8700, 9250] },
    { name: 'Stift Wilhering', x: -8391.7, y: 291.8, z: -262.5, there: [8450, 8850] },
    { name: 'Schloss Ottensheim', x: -9586, y: 324, z: -951, there: [10400, 11000], back: [1000, 1800] },
  ],
  'london-thames': [
    { name: 'London Eye', x: -1363.3, y: 55, z: 131.6, there: [0, 140], back: [3210, 3400] },
    { name: 'OXO Tower', x: -572.4, y: 60, z: -433, there: [1100, 1400], back: [1800, 2000] },
    { name: 'St Paul’s Cathedral', x: 111, y: 113, z: -1034, there: [1150, 1700], back: [1030, 1110] },
    { name: 'Tate Modern', x: 46, y: 100, z: -379, there: [1450, 1700], back: [700, 1150] },
    { name: 'The Shard', x: 914.4, y: 300, z: -15, there: [1600, 1950] },
    { name: 'Shakespeare’s Globe', x: 228.8, y: 30.4, z: -410.3, there: [2050, 2250] },
    { name: 'HMS Belfast', x: 1292.4, y: 32, z: -231.3, there: [3150, 3380], back: [50, 350] },
    { name: 'Tower of London', x: 1671.1, y: 43.1, z: -411.4, there: [3300, 3550] },
    { name: 'Shell Mex House', x: -1477.5, y: 52, z: -584.1, there: [200, 600] },
    { name: 'Walkie-Talkie', x: 1140.7, y: 168, z: -754.2, there: [1150, 1800] },
    { name: 'Tower 42', x: 1112.5, y: 180, z: -1197.7, there: [1100, 1800] },
    { name: '22 Bishopsgate', x: 1181.9, y: 270, z: -1110.4, there: [1100, 1800] },
    { name: 'One Blackfriars', x: -336.9, y: 160, z: -374.6, there: [1090, 1280] },
    { name: 'Cheesegrater', x: 1223.4, y: 232, z: -1037.4, there: [2040, 2110] },
    { name: 'Southwark Cathedral', x: 718.4, y: 50, z: -186.6, there: [2375, 2700] },
    { name: 'Tower Bridge', x: 1722.8, y: 66, z: -151.1, there: [3130, 3700] },
    { name: 'The Monument', x: 973.6, y: 68, z: -627.9, back: [120, 550] },
    { name: 'National Theatre', x: -959, y: 42, z: -309.2, back: [2230, 2580] },
    { name: 'Big Ben', x: -1702.8, y: 92, z: 423, back: [3470, 3800] },
    { name: 'Houses of Parliament', x: -1757.3, y: 98, z: 687.3, back: [3450, 3620] },
  ],
  geirangerfjord: [
    { name: 'Ljosurfossen', x: 5144.9, y: 123, z: 6548.1, there: [8700, 9700], back: [7600, 8400] },
    { name: 'Brudesløret', x: 5259.5, y: 126.3, z: 5316.8, there: [9800, 10050] },
    { name: 'De syv søstrene', x: 6740.7, y: 111.7, z: 4078.3, there: [11100, 12600], back: [5600, 5950] },
    { name: 'Friaren', x: 7511.6, y: 119.4, z: 4767.9, there: [11250, 12200] },
    { name: 'Gjerdefossen', x: 9903.9, y: 118.4, z: 2127.2, there: [14700, 15850], back: [1400, 2300] },
  ],
  'sydney-harbour': [
    { name: 'Sydney Opera House', x: 588, y: 50, z: -590, there: [80, 560], back: [2870, 3400] },
    { name: 'Sydney Harbour Bridge', x: 209, y: 105, z: -1190, there: [600, 850], back: [2250, 2650] },
    { name: 'Walsh Bay', x: -491, y: 17, z: -676, there: [1580, 1680] },
    { name: 'Barangaroo Reserve', x: -690, y: 18, z: -560, there: [1750, 2050] },
    { name: 'Crown Sydney', x: -738, y: 70, z: 4, there: [2560, 2640], back: [500, 850] },
    { name: 'HMB Endeavour', x: -873, y: 26, z: 707, there: [3450, 3690] },
    { name: 'HMAS Vampire', x: -850, y: 20, z: 801, there: [3600, 3735] },
    { name: 'International Towers', x: -639, y: 48, z: 208, there: [2950, 3100], back: [20, 450] },
    { get name() { return t('Cape-Bowling-Green-Leuchtturm', 'Cape Bowling Green Lighthouse'); }, x: -898, y: 21, z: 741, there: [3300, 3680] },
    { name: 'Pyrmont Bridge', x: -788, y: 15, z: 952, there: [4030, 4110], back: [10, 170] },
    { name: 'Fort Denison', x: 1562, y: 14, z: -806, back: [2760, 3000] },
    { name: 'Royal Botanic Garden', x: 867, y: 14, z: 320, back: [3700, 4250] },
  ],
};

export const sightsOf = ({ route, back }: Trip): Sight[] =>
  SIGHTS[route].flatMap(({ there, back: other, ...sight }) => {
    const stretch = back ? other : there;
    return stretch ? [{ ...sight, from: stretch[0], to: stretch[1] }] : [];
  });

/** How long a name stays, and how long the picture stays free of names afterwards, ms. */
export const NAME_MS = 6000;
export const GAP_MS = 3000;

/** Decides which sight is named: one at a time, each once in a ride, for a few seconds. */
export class SightGuide {
  private readonly named = new Set<Sight>();
  private current: Sight | undefined;
  private since = -Infinity;
  private freeFrom = -Infinity;

  constructor(private readonly sights: readonly Sight[]) {}

  /** `fits`: whether the name has a place in the picture at the moment. */
  update(distance: number, now: number, fits: (sight: Sight) => boolean): Sight | undefined {
    if (this.current && (now - this.since >= NAME_MS || !fits(this.current))) this.hide(now);
    if (!this.current && now >= this.freeFrom) {
      const next = this.sights.find((s) => distance >= s.from && distance <= s.to && !this.named.has(s) && fits(s));
      if (next) {
        this.current = next;
        this.since = now;
        this.named.add(next);
      }
    }
    return this.current;
  }

  /** Takes the name away early, e.g. for a menu. */
  hide(now: number): void {
    if (!this.current) return;
    this.current = undefined;
    this.freeFrom = now + GAP_MS;
  }

  /** A new ride: every sight may be named again. */
  reset(): void {
    this.named.clear();
    this.current = undefined;
    this.freeFrom = -Infinity;
  }
}
