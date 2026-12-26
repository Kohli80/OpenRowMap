/** Quality levels (design R9). */
export type QualityLevel = 'low' | 'basic' | 'medium' | 'high';

/** From the cheapest to the finest; `basic` is `medium` without the mirror image. */
export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'basic', 'medium', 'high'];

/** How the mirror image of banks and sky in the water is drawn. */
export interface ReflectionSettings {
  /** Size relative to the drawing buffer. */
  scale: number;
  /** Samples per pixel against jagged edges; 0 for none. */
  samples: number;
  /** Drawn again in every n-th frame. */
  every: number;
  /** Buildings that rise less above the water than this, per metre of distance, are left out; 0 for all of them. */
  leastHeight: number;
}

export interface QualitySettings {
  /** Detail imagery textures held at once. */
  detailTextures: number;
  /** Trees are shown up to this distance from the boat, in metres. */
  treeRange: number;
  /** Mirror image of banks and sky in the water; null for the colours of the sky only. */
  reflection: ReflectionSettings | null;
  /** Width of the picture of shadows and open sky, in pixels of 1.6 m; fixed at start. */
  shadePixels: number;
  /** Edge of the box around the boat with sharp shadows, metres; fixed at start. */
  shadowBox: number;
  /** Upper bound for the renderer pixel ratio. */
  maxPixelRatio: number;
}

export const QUALITY_SETTINGS: Record<QualityLevel, QualitySettings> = {
  low: { detailTextures: 5, treeRange: 400, reflection: null, shadePixels: 768, shadowBox: 12, maxPixelRatio: 1 },
  basic: { detailTextures: 8, treeRange: 1100, reflection: null, shadePixels: 1024, shadowBox: 12, maxPixelRatio: 1.25 },
  medium: { detailTextures: 8, treeRange: 1100, reflection: { scale: 0.35, samples: 0, every: 1, leastHeight: 0.05 }, shadePixels: 1024, shadowBox: 12, maxPixelRatio: 1.25 },
  high: { detailTextures: 12, treeRange: 1600, reflection: { scale: 0.5, samples: 4, every: 1, leastHeight: 0 }, shadePixels: 1280, shadowBox: 110, maxPixelRatio: 1.5 },
};

export function isQualityLevel(v: unknown): v is QualityLevel {
  return typeof v === 'string' && (QUALITY_LEVELS as readonly string[]).includes(v);
}
