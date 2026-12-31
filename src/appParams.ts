import { isRouteId, type RouteId } from './route/routes';
import { isLightMood, isWeather, type LightMood, type Weather } from './world/atmosphere';
import { isQualityLevel, type QualityLevel } from './world/quality';

export interface AppParams {
  /** Route (`?route=london-thames`); undefined means the one chosen last. */
  route: RouteId | undefined;
  /** Row it from its end to its start (`?reverse=1`); undefined means the direction chosen last. */
  reverse: boolean | undefined;
  /** Start the simulated rower right away, without the start screen (`?sim=1`). */
  sim: boolean;
  /** Simulation speed multiplier (`&speed=10`), 1-100. */
  speed: number;
  /** Debug: show the world standing at this distance in metres, without a rower (`?at=3000`). */
  at: number | undefined;
  /** Debug: show the raw metrics and fps overlay (`?debug=1`). */
  debug: boolean;
  /** Force a quality level (`?quality=low|basic|medium|high`); undefined means automatic. */
  quality: QualityLevel | undefined;
  /** Light mood (`?light=noon|morning|evening|night`); undefined means the one chosen last. */
  light: LightMood | undefined;
  /** Weather (`?weather=clear|mist|rain`); undefined means the one chosen last. */
  weather: Weather | undefined;
  /** Ms from the start of the pull to the moment at which the machine counts the stroke (`?stroke=300`); undefined means that of the protocol. */
  stroke: number | undefined;
  /** Debug: fixed camera relative to the boat (`?view=x,y,z,tx,ty,tz`, metres east/up/south). */
  view: [number, number, number, number, number, number] | undefined;
}

const MAX_SPEED = 100;
const MAX_STROKE_SHIFT = 3000;

const flag = (params: URLSearchParams, name: string) => ['1', 'true', 'yes'].includes((params.get(name) ?? '').toLowerCase());

/** Reads app options from a URL query string such as `location.search`. */
export function parseAppParams(search: string): AppParams {
  const params = new URLSearchParams(search);
  const rawSpeed = Number(params.get('speed'));
  const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? Math.min(rawSpeed, MAX_SPEED) : 1;
  const rawAt = params.get('at');
  const at = rawAt !== null && rawAt !== '' && Number.isFinite(Number(rawAt)) ? Math.max(0, Number(rawAt)) : undefined;
  const rawStroke = Number(params.get('stroke') || NaN);
  const stroke = Number.isFinite(rawStroke) ? Math.max(-MAX_STROKE_SHIFT, Math.min(MAX_STROKE_SHIFT, rawStroke)) : undefined;
  const rawQuality = params.get('quality')?.toLowerCase();
  const quality = isQualityLevel(rawQuality) ? rawQuality : undefined;
  const rawLight = params.get('light')?.toLowerCase();
  const light = isLightMood(rawLight) ? rawLight : undefined;
  const rawWeather = params.get('weather')?.toLowerCase();
  const weather = isWeather(rawWeather) ? rawWeather : undefined;
  const rawRoute = params.get('route')?.toLowerCase();
  const route = isRouteId(rawRoute) ? rawRoute : undefined;
  const rawView = (params.get('view') ?? '').split(',').map(Number);
  const view = rawView.length === 6 && rawView.every(Number.isFinite) ? (rawView as [number, number, number, number, number, number]) : undefined;
  const reverse = params.has('reverse') ? flag(params, 'reverse') : undefined;
  return { route, reverse, sim: flag(params, 'sim'), speed, at, debug: flag(params, 'debug'), quality, light, weather, view, stroke };
}
