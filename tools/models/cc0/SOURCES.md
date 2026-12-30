# CC0 1.0 Source Models (`tools/models/cc0/`)

All raw high-poly binaries in this directory are ignored by `.gitignore` and are NOT shipped to the browser. Only the decimated, texture-compressed, assembled runtime assets (`apps/web/public/assets/sleigh.glb`, `apps/web/public/assets/clearing-props.glb`) are hosted locally (zero external runtime requests). The procedural sculpted topper star, cabin snow, and icicle bundle (`apps/web/public/assets/t7-sculpted.glb`) is generated directly by `tools/blender/build_t7_assets.py`, the procedural 3-car vintage toy steam train (`apps/web/public/assets/steam-train.glb`, 3,096 unique tris, `49.0 KB` Meshopt) is generated directly by `tools/blender/build_t12_train.py`, and the procedural miniature gingerbread bakery & resident bundle (`apps/web/public/assets/gingerbread.glb`, `58.9 KB` Meshopt) is generated directly by `tools/blender/build_t13_gingerbread.py`, all without external CC0 models. The surrounding winter spruce forest pack (`apps/web/public/assets/winter-spruces.glb`, containing `SpruceFull`, `SpruceTall`, and `SpruceFar`) is generated offline via `tools/assets/build-winter-spruces.mjs` from **SamG-Coder/ProcThreeTree** (`v2.27.0`, commit `1f01a078431417b9f16c0e23292354a81f133fa9`, **MIT License**, cloned to a temporary directory outside the repo during asset builds) and compressed with Meshopt.

| Local Filename (gitignored) | Model Name | Source URL | License | Original Format & Tris | Usage |
|---|---|---|---|---|---|
| `realistic-santa-sleigh-light.glb` | Realistic Santa Sleigh | https://grab3d.com/models/vehicles/realistic-santa-sleigh/ (direct: `https://grab3d.com/dl/realistic-santa-sleigh/realistic-santa-sleigh-light.glb`) | **CC0 1.0 Universal (Public Domain)** | GLB, 400,000 tris, 2× 1024×1024 JPEG | Decimated to ~6,400 tris, albedo 640×640 Q78 JPEG + 256×256 ORM, assembled as `SleighRoot` (`sleigh.glb`, lazy-loaded) |
| `santa-claus-light.glb` | Santa Claus | https://grab3d.com/models/characters/santa-claus/ (direct: `https://grab3d.com/dl/santa-claus/santa-claus-light.glb`) | **CC0 1.0 Universal (Public Domain)** | GLB, 396,055 tris, 2× 1024×1024 JPEG | Forward-seated pose on high-poly mesh then decimated to ~4,000 tris, albedo 512×512 Q78 JPEG + velvet scalar PBR (`sleigh.glb`) |
| `reindeer-light.glb` | Reindeer | https://grab3d.com/models/animals/reindeer/ (direct: `https://grab3d.com/dl/reindeer/reindeer-light.glb`) | **CC0 1.0 Universal (Public Domain)** | GLB, 399,999 tris, 2× 1024×1024 JPEG | Decimated to ~4,200 tris, albedo 512×512 Q78 JPEG + matte fur PBR + linear `COLOR_0` 4-leg weights (5,241 verts) for GPU gallop (`ReindeerMaster`, `sleigh.glb`) |
| `realistic-snowman-light.glb` | Realistic Snowman | https://grab3d.com/models/props/realistic-snowman/ (direct: `https://grab3d.com/dl/realistic-snowman/realistic-snowman-light.glb`) | **CC0 1.0 Universal (Public Domain)** | GLB, 393,583 tris, 2× 1024×1024 JPEG | UV-welded & decimated to ~2,350 tris, albedo scaled to 448×448 JPEG (ORM dropped for matte snow), assembled as `SnowmanBody` (`clearing-props.glb`) |

Note: `realistic-christmas-wreath-light.glb` and `realistic-christmas-presents-light.glb` were evaluated offline during T9 prototyping and excluded from `clearing-props.glb` due to excessive non-manifold topology blocking clean mobile decimation; the wreath, three gift boxes, and the articulated winter owl (`OwlBody`/`OwlHead`/`OwlWingL`/`OwlWingR`, 906 tris) are sculpted procedurally in `tools/blender/build_t9_props.py`.

Rebuild and Meshopt-compress runtime bundles:

```bash
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t7_assets.py
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t8_sleigh.py
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t9_props.py
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t12_train.py
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python-exit-code 1 --python tools/blender/build_t13_gingerbread.py
node tools/assets/build-winter-spruces.mjs --proc-three-tree /path/to/ProcThreeTree-v2.27.0
npm run assets:optimize
```
