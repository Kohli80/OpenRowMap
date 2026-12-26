/** The routes a rower can choose from; each has a folder under `public/routes`. `name` is the one in its route.json. */
export const ROUTES = [
  { id: 'linz-ottensheim', label: 'Donau: Linz', name: 'Donau: Linz – Ottensheim' },
  { id: 'london-thames', label: 'Themse: London', name: 'Themse: Westminster – Tower Bridge' },
  { id: 'geirangerfjord', label: 'Norwegen: Geirangerfjord', name: 'Norwegen: Geirangerfjord' },
] as const;

export type RouteId = (typeof ROUTES)[number]['id'];

export const DEFAULT_ROUTE: RouteId = 'linz-ottensheim';

export const isRouteId = (v: unknown): v is RouteId => ROUTES.some((r) => r.id === v);
