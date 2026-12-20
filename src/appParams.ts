export interface AppParams {
  /** Use the simulated rower instead of Bluetooth (`?sim=1`). */
  sim: boolean;
  /** Simulation speed multiplier (`&speed=10`), 1-100. */
  speed: number;
  /** Debug: show the world standing at this distance in metres, without a rower (`?at=3000`). */
  at: number | undefined;
}

const MAX_SPEED = 100;

/** Reads app options from a URL query string such as `location.search`. */
export function parseAppParams(search: string): AppParams {
  const params = new URLSearchParams(search);
  const sim = ['1', 'true', 'yes'].includes((params.get('sim') ?? '').toLowerCase());
  const rawSpeed = Number(params.get('speed'));
  const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? Math.min(rawSpeed, MAX_SPEED) : 1;
  const rawAt = params.get('at');
  const at = rawAt !== null && rawAt !== '' && Number.isFinite(Number(rawAt)) ? Math.max(0, Number(rawAt)) : undefined;
  return { sim, speed, at };
}
