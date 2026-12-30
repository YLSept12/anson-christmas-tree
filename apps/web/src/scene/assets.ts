/**
 * Single source of truth for local 3D asset URLs served from /assets/.
 * All assets are self-hosted (zero external network requests).
 */
export const ASSET_URLS = {
  t7Sculpted: '/assets/t7-sculpted.glb',
  clearingProps: '/assets/clearing-props.glb',
  gingerbread: '/assets/gingerbread.glb',
  sleigh: '/assets/sleigh.glb',
  steamTrain: '/assets/steam-train.glb',
  winterSpruces: '/assets/winter-spruces.glb',
} as const;

export type AssetKey = keyof typeof ASSET_URLS;
