// Route asset format, shared by the build script (tools/build-route) and the app.
// Keep this file free of imports so Node can load it directly from the build script.

/** Values per path sample in path.bin: x, z, cumulative distance, water level (all Float32). */
export const PATH_STRIDE = 4;

export interface RoutePoint {
  label: string;
  lat: number;
  lon: number;
}

/**
 * route.json. Coordinates are metres on a local plane around `origin`:
 * x = east, z = south, y = up (metres above sea level).
 */
export interface RouteMeta {
  version: 1;
  id: string;
  name: string;
  /** Route length in metres along the path. */
  length: number;
  start: RoutePoint;
  end: RoutePoint;
  origin: { lat: number; lon: number };
  path: {
    file: string;
    /** Number of samples; each has PATH_STRIDE Float32 values. */
    samples: number;
    /** Spacing between samples in metres. */
    spacing: number;
  };
  terrain: {
    file: string;
    /** Grid vertices along x and z. Heights are Uint16, row-major (z rows, x columns). */
    width: number;
    height: number;
    cellSize: number;
    minX: number;
    minZ: number;
    /** height = value * heightScale + heightOffset */
    heightScale: number;
    heightOffset: number;
    minHeight: number;
    maxHeight: number;
  };
  water: {
    file: string;
    /** Float32 x, y, z per vertex, followed by Uint32 triangle indices. */
    vertexCount: number;
    indexCount: number;
  };
  attribution: string[];
}
