/**
 * The routes a rower can choose from; each has a folder under `public/routes`. `name` is the one in its route.json,
 * `title` the one in the menus, `place` the city or country it lies in, `goal` the place that is rowed to; `back` has both for the other direction.
 */
export const ROUTES = [
  { id: 'linz-ottensheim', place: 'Linz', title: 'Linz bis Ottensheim', goal: 'Ottensheim', back: { title: 'Ottensheim bis Linz', goal: 'Linz' }, name: 'Donau: Linz – Ottensheim' },
  { id: 'london-thames', place: 'London', title: 'Westminster bis Tower Bridge', goal: 'Tower Bridge', back: { title: 'Tower Bridge bis Westminster', goal: 'Westminster' }, name: 'Themse: Westminster – Tower Bridge' },
  { id: 'geirangerfjord', place: 'Norwegen', title: 'Geirangerfjord', goal: 'Geiranger', back: { title: 'Geirangerfjord ab Geiranger', goal: 'Sunnylvsfjord' }, name: 'Norwegen: Geirangerfjord' },
  { id: 'sydney-harbour', place: 'Sydney', title: 'Farm Cove bis Darling Harbour', goal: 'Darling Harbour', back: { title: 'Darling Harbour bis Farm Cove', goal: 'Farm Cove' }, name: 'Sydney: Farm Cove – Darling Harbour' },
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

export function tripText({ route, back }: Trip): { title: string; goal: string } {
  const r = ROUTES.find((o) => o.id === route)!;
  return back ? r.back : r;
}

/** Name under which something is remembered for a trip; the usual direction has the name of its route alone. */
export const tripKey = ({ route, back }: Trip) => (back ? `${route}.back` : route);
