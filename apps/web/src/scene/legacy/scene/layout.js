// Single source of truth for where the mid-ground props stand.
// Scene builders, decals (light pools / contact shadows) and tests all read
// from here so a prop never drifts away from its shadow.
export const LAYOUT = {
  tree: [0, 0],
  cabin: [-5.9, -4.2],
  snowman: [2.62, 1.38],
  character: [-2.25, 0.95],
  mailbox: [-3.0, -0.6],
  voiceCapsule: [-2.6, -0.9],
  gingerbreadBakery: [-4.75, -1.35],
  sign: [2.2, -1.4],
  bench: [4.35, -0.35],
  streetlamp: [5.35, -1.60],
  campfire: [4.05, -2.55],
  pond: [5.45, 1.35],
};
