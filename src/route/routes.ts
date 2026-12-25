/** The routes a rower can choose from; each has a folder under `public/routes`. */
export const ROUTES = [
  { id: 'linz-ottensheim', label: 'Donau: Linz' },
  { id: 'london-thames', label: 'Themse: London' },
  { id: 'geirangerfjord', label: 'Norwegen: Geirangerfjord' },
] as const;

export type RouteId = (typeof ROUTES)[number]['id'];

export const DEFAULT_ROUTE: RouteId = 'linz-ottensheim';

export const isRouteId = (v: unknown): v is RouteId => ROUTES.some((r) => r.id === v);
