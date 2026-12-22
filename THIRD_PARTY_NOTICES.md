# Third-party notices

This project is self-contained at runtime: all scripts, stylesheets, 3D assets,
textures, fonts, and audio are hosted locally with zero external requests. The
following open-source libraries, fonts, and public-domain model sources are used
under their respective licenses/dedications.

## Three.js

- **Three.js** v0.170.0, © Three.js Authors, MIT License.
  - Local file: `public/vendor/three.module.min.js`.
  - License text: `public/vendor/THREE-LICENSE.txt`.
- **BufferGeometryUtils** and **GLTFLoader** from the matching official
  Three.js v0.170.0 examples, MIT License.
  - Local files: `public/vendor/addons/utils/BufferGeometryUtils.js`,
    `public/vendor/addons/loaders/GLTFLoader.js`.
  - License text: `public/vendor/addons/LICENSE-three.txt`.

## Fonts

- **Noto Serif SC** © Google Inc., SIL Open Font License 1.1.
  Local files under `public/fonts/noto-serif-sc/`; see `OFL.txt` there.
- **Great Vibes** © 2010 The Great Vibes Pro Project Authors,
  SIL Open Font License 1.1. Local files under `public/fonts/great-vibes/`;
  see `OFL.txt` there.
- **Cormorant Garamond** © 2015 The Cormorant Project Authors,
  SIL Open Font License 1.1. Local files under
  `public/fonts/cormorant-garamond/`; see `OFL.txt` there.

## CC0 1.0 Public-Domain 3D Model Pipeline

- Selected organic props and characters bundled into
  `public/assets/sleigh.glb` and `public/assets/clearing-props.glb` are derived
  from verified **CC0 1.0 Universal (Public Domain)** source models, decimated,
  posed, and texture-compressed offline via Blender Python scripts under
  `tools/blender/`.
- Exact provenance, URLs, licenses, and rebuild commands are listed in
  `tools/models/cc0/SOURCES.md`. Raw high-poly source files are gitignored and
  not distributed in this repository or served at runtime.

Everything else in this repository — application logic, custom shaders,
procedural geometry and canvas textures, sound effects, and the original
WebAudio BGM melodies — is original work created for this project.
