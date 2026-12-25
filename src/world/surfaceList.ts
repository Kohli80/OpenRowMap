// The photo-scanned surfaces; kept free of imports, because tools/build-surfaces reads it as well.

export const SURFACE_PIXELS = 512;

export interface Surface {
  /** Name on polyhaven.com. */
  asset: string;
  /** Metres covered by one repeat, from the page of the texture. */
  size: number;
  /** Factor on the contrast of the photo, where it is too even to be seen from a boat. */
  contrast?: number;
}

export const SURFACES: readonly Surface[] = [
  { asset: 'plastered_wall_04', size: 3.2, contrast: 1.8 },
  { asset: 'red_brick', size: 1.4 },
  { asset: 'concrete_layers_02', size: 2.6 },
  { asset: 'sandstone_blocks_08', size: 3, contrast: 3 },
  { asset: 'blue_metal_plate', size: 2.5 },
  { asset: 'box_profile_metal_sheet', size: 2 },
  { asset: 'wood_floor_deck', size: 1.8 },
  { asset: 'clay_roof_tiles_02', size: 2.5 },
];
