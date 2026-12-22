/** Quality levels (design R9). */
export type QualityLevel = 'low' | 'medium' | 'high';

export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'medium', 'high'];

export interface QualitySettings {
  /** Detail imagery textures held at once. */
  detailTextures: number;
  /** Trees are shown up to this distance from the boat, in metres. */
  treeRange: number;
  /** Planar reflection of banks and sky in the water. */
  reflection: boolean;
  /** Upper bound for the renderer pixel ratio. */
  maxPixelRatio: number;
}

export const QUALITY_SETTINGS: Record<QualityLevel, QualitySettings> = {
  low: { detailTextures: 5, treeRange: 400, reflection: false, maxPixelRatio: 1 },
  medium: { detailTextures: 8, treeRange: 1100, reflection: false, maxPixelRatio: 1.25 },
  high: { detailTextures: 12, treeRange: 1600, reflection: true, maxPixelRatio: 1.5 },
};

export function isQualityLevel(v: unknown): v is QualityLevel {
  return typeof v === 'string' && (QUALITY_LEVELS as readonly string[]).includes(v);
}
