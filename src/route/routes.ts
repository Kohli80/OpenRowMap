import { t } from '../i18n';

/**
 * The routes a rower can choose from; each has a folder under `public/routes`. `name` is the one in its route.json,
 * `title` the one in the menus, `place` the city or country it lies in, `goal` the place that is rowed to; `back` has both for the other direction.
 */
export const ROUTES = [
  { id: 'linz-ottensheim', place: 'Linz', get title() { return t('Linz bis Ottensheim', 'Linz to Ottensheim'); }, goal: 'Ottensheim', back: { get title() { return t('Ottensheim bis Linz', 'Ottensheim to Linz'); }, goal: 'Linz' }, name: 'Donau: Linz – Ottensheim' },
  { id: 'london-thames', get place() { return t('London', 'London'); }, get title() { return t('Westminster bis Tower Bridge', 'Westminster to Tower Bridge'); }, goal: 'Tower Bridge', back: { get title() { return t('Tower Bridge bis Westminster', 'Tower Bridge to Westminster'); }, goal: 'Westminster' }, name: 'Themse: Westminster – Tower Bridge' },
  { id: 'geirangerfjord', get place() { return t('Norwegen', 'Norway'); }, title: 'Geirangerfjord', goal: 'Geiranger', back: { get title() { return t('Geirangerfjord ab Geiranger', 'Geirangerfjord from Geiranger'); }, goal: 'Sunnylvsfjord' }, name: 'Norwegen: Geirangerfjord' },
  { id: 'sydney-harbour', get place() { return t('Sydney', 'Sydney'); }, get title() { return t('Farm Cove bis Darling Harbour', 'Farm Cove to Darling Harbour'); }, goal: 'Darling Harbour', back: { get title() { return t('Darling Harbour bis Farm Cove', 'Darling Harbour to Farm Cove'); }, goal: 'Farm Cove' }, name: 'Sydney: Farm Cove – Darling Harbour' },
] as const;

export type RouteId = (typeof ROUTES)[number]['id'];

export const DEFAULT_ROUTE: RouteId = 'linz-ottensheim';

export const isRouteId = (v: unknown): v is RouteId => ROUTES.some((r) => r.id === v);

/** A route and the direction it is rowed in. */
export interface Trip {
  route: RouteId;
  /** From its end to its start. */
  back: boolean;
}

/** Where the sights lie on one side all the way, the usual view is turned towards them: radians, positive to the left, rowed from start to end. */
const VIEW_TURN: Partial<Record<RouteId, number>> = { 'sydney-harbour': (25 * Math.PI) / 180 };

/** How far the usual view of a trip is turned around the boat; the other way the same bank lies on the other side. */
export const viewTurn = ({ route, back }: Trip): number => (VIEW_TURN[route] ?? 0) * (back ? -1 : 1);

export function tripText({ route, back }: Trip): { title: string; goal: string } {
  const r = ROUTES.find((o) => o.id === route)!;
  return back ? r.back : r;
}

/** Name under which something is remembered for a trip; the usual direction has the name of its route alone. */
export const tripKey = ({ route, back }: Trip) => (back ? `${route}.back` : route);
