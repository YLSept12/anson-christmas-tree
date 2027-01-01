# Third-party notices

This project is self-contained at runtime: all scripts, stylesheets, 3D assets,
textures, WebAssembly decoders, fonts, and audio are bundled and served locally
with zero external requests. The following open-source libraries, fonts, and
public-domain model sources are used under their respective licenses or
dedications.

## Core Runtime Libraries

- **Three.js** v0.170.0 and official addons (`BufferGeometryUtils`, `GLTFLoader`,
  `meshopt_decoder.module.js`), © Three.js Authors, MIT License.
- **meshoptimizer**, © Arseny Kapoulkine, MIT License (runtime WASM decoder
  bundled via Three.js `meshopt_decoder.module.js` and offline compression via
  `tools/optimize-glb.mjs`).
- **Preact** and **@preact/signals**, © Jason Miller and Preact Authors, MIT License.
- **motion** (`motiondivision/motion`), © Motion Division, MIT License (framework-agnostic physics spring & stagger animations).
- **Hono** and **@hono/node-server**, © Yusuke Wada and Hono Contributors, MIT License.
- **better-sqlite3**, © Joshua Wise, MIT License.
- **Drizzle ORM**, © Drizzle Team, Apache License 2.0.
- **Zod**, © Colin McDonnell, MIT License.
- **@simplewebauthn/server** and **@simplewebauthn/browser**, © Matthew Miller, MIT License.

## Build & Asset Tooling (Development Only)

- **Vite**, **Vitest**, **TypeScript**, **Biome**, **Playwright**,
  and **@gltf-transform** (`core`, `extensions`, `functions`) under their respective
  MIT / Apache-2.0 licenses.
- **ProcThreeTree (TreeGen Studio)** v2.27.0 (`SamG-Coder/ProcThreeTree`,
  commit `1f01a078431417b9f16c0e23292354a81f133fa9`), MIT License — used offline
  via `tools/assets/build-winter-spruces.mjs` to generate the winter spruce LOD
  geometry and foliage/bark textures packed into
  `apps/web/public/assets/winter-spruces.glb` (not bundled as a runtime JS
  dependency).

## Self-hosted Fonts

- **Fraunces** © The Fraunces Project Authors, SIL Open Font License 1.1.
  Local files under `apps/web/public/fonts/fraunces/`; see `OFL.txt` there.
- **ZCOOL XiaoWei** © The ZCOOL XiaoWei Project Authors, SIL Open Font License 1.1.
  Curated title subset under `apps/web/public/fonts/zcool-xiaowei/`; see `OFL.txt` there.
- **Plus Jakarta Sans** © Tokotype Studio, SIL Open Font License 1.1.
  Local files under `apps/web/public/fonts/plus-jakarta-sans/`; see `OFL.txt` there.
- **Bodoni Moda** © Owen Earl (indestructible type*), SIL Open Font License 1.1.
  Local files under `apps/web/public/fonts/bodoni-moda/`; see `OFL.txt` there.

## CC0 1.0 Public-Domain 3D Model Pipeline

- Selected organic props and characters bundled into
  `apps/web/public/assets/sleigh.glb` and
  `apps/web/public/assets/clearing-props.glb` are derived from verified
  **CC0 1.0 Universal (Public Domain)** source models, decimated, posed,
  texture-compressed offline via Blender Python scripts under `tools/blender/`,
  and geometry-compressed with Meshopt via `tools/optimize-glb.mjs`.
- Exact provenance, URLs, licenses, and rebuild commands are listed in
  `tools/models/cc0/SOURCES.md`. Raw high-poly source files are gitignored and
  not distributed in this repository or served at runtime.

Everything else in this repository — application logic, custom shaders,
procedural geometry and canvas textures, sound effects, and the original
WebAudio BGM melodies — is original work created for this project.
