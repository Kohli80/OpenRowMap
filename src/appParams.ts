export interface AppParams {
  /** Use the simulated rower instead of Bluetooth (`?sim=1`). */
  sim: boolean;
  /** Simulation speed multiplier (`&speed=10`), 1-100. */
  speed: number;
}

const MAX_SPEED = 100;

/** Reads app options from a URL query string such as `location.search`. */
export function parseAppParams(search: string): AppParams {
  const params = new URLSearchParams(search);
  const sim = ['1', 'true', 'yes'].includes((params.get('sim') ?? '').toLowerCase());
  const rawSpeed = Number(params.get('speed'));
  const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? Math.min(rawSpeed, MAX_SPEED) : 1;
  return { sim, speed };
}
