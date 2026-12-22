// Single source of truth for the fir envelope. Every part of the hero tree —
// branch sprays, built-in ornaments, bead garlands, bows, fairy lights, the
// pick proxy and user ornaments — derives its coordinates from this one
// radius function, so stored ornaments (theta / height / radius) keep landing
// on the visible surface.
import * as THREE from '/vendor/three.module.min.js';

export const TREE = {
  baseY: 0.55,      // lowest foliage height
  topY: 6.05,       // foliage top
  maxRadius: 1.95,  // mean radius at the widest (lowest) tier
};
export const TREE_H = TREE.topY - TREE.baseY;

// Normalised silhouette: a soft, slightly asymmetric fir profile with gentle
// three- and five-lobed organic ripple. The raw base radius (0.035 + 1.32) is
// scaled horizontally so its widest tier matches TREE.maxRadius.
const RAW_BASE = 0.035 + 1.32;
export const RADIUS_SCALE = TREE.maxRadius / RAW_BASE;

export function rawRadius(h, theta = 0) {
  const t = Math.min(Math.max(h, 0), 1);
  return (0.035 + 1.32 * (1 - Math.pow(t, 0.95))) *
    (1 + 0.04 * Math.cos(theta * 3 + t * 6.1) + 0.028 * Math.cos(theta * 5 - t * 12));
}

/** World-space envelope radius at normalised height h and world angle theta. */
export function radiusAt(h, theta = 0) {
  return rawRadius(h, theta) * RADIUS_SCALE;
}

/** Height-only mean radius (kept for callers that need a radial estimate). */
export function foliageRadius(h) { // h: 0 bottom .. 1 top
  const t = Math.min(Math.max(h, 0), 1);
  return RADIUS_SCALE * (0.035 + 1.32 * (1 - Math.pow(t, 0.95)));
}

// Alias kept for older callers.
export function boughRadius(h) { return foliageRadius(h); }

export function surfacePoint(theta, h, radiusFactor = 1) {
  const r = radiusAt(h, theta) * radiusFactor;
  return new THREE.Vector3(
    Math.cos(theta) * r,
    TREE.baseY + h * TREE_H,
    Math.sin(theta) * r,
  );
}
