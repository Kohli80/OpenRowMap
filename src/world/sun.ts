/**
 * Sun position shared by the app and the route build (design G1). Plain numbers, no three.js,
 * so the build can import it. The orthophotos have shadows falling to the north-west, so the
 * sun stands in the south-east: azimuth 150° from north, 50° above the horizon.
 * Local axes: x east, y up, z south.
 */
export const SUN_AZIMUTH_DEG = 150;
export const SUN_ELEVATION_DEG = 50;

/** Unit vector pointing towards the sun. */
export function sunDirection(azimuth = SUN_AZIMUTH_DEG): { x: number; y: number; z: number } {
  const az = (azimuth * Math.PI) / 180;
  const el = (SUN_ELEVATION_DEG * Math.PI) / 180;
  return { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: -Math.cos(az) * Math.cos(el) };
}
