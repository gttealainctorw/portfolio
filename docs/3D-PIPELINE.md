# 3D pipeline — from the original STL files to the web viewers

## 1. Sources (located on GitHub, preserved unmodified in `models-src/`)

| Robot | Repository | Files | Notes |
|---|---|---|---|
| Self-balancing robot | `gttealainctorw/self-balancing-robot-pid` | `base-deck.stl`, `mid-deck.stl`, `upper-deck.stl` (repo root; identical copies in `web/model/cad/`) | Byte-identical (same git blob) to `models/*.stl` in `adoodevv/self_balancing_robot`, MIT. Per the owner's instruction the page shows no credit; the MIT licence travels with the asset as `public/models/licenses/balance-decks-MIT.txt`, which is what the licence requires. The page makes no claim about who drew the decks. |
| PerPetro XIAO | `gttealainctorw/Perpetro-Xiao` | `3D/BodyLower.stl`, `BodyPlate.stl`, `BodyTop.stl`, `EarL.stl`, `EarR.stl`, `Limb x4.stl` | MIT, “Copyright (c) 2026 Alain”. |
| (balance-bot) | `gttealainctorw/balance-bot` | README only | Describes CAD, PCBs and a report, but no files are uploaded. Nothing to integrate. |

No `.obj`, `.3mf`, `.step/.stp`, `.glb/.gltf` or `.blend` robot files exist in the accessible repositories.

## 2. Inspection (`tools/inspect_stl.py`, results in `docs/stl-inspection.json`)

All nine files are binary STL exported by Autodesk ATF 14.24 (header `STLB ATF 14.24.0.0`), millimetres, closed
2-manifolds (0 open edges, 0 non-manifold edges). Triangle counts: decks 3,444 / 1,980 / 1,704; PerPetro
3,932 / 2,660 / 3,766 / 644 / 644 / 1,142. No decimation was needed or applied.

- **PerPetro** parts share one assembly frame (z up, +x = head with the ears, +y = left).
- **Decks** each sit in their own frame; the stack comes from the project's own `tools/build_twin.py`.

## 3. Assembly

### Self-balancing robot
`tools/vendor/build_twin.py` is the project's own twin builder, copied unmodified (sha1 `c6a3aa60…`). The
converter imports it, points it at `models-src/balance/`, and reuses its assembly exactly:

- STL → robot frame: `(x, y, z)_robot = (y, −x, z + offset + 31)`; deck offsets 0 / 48 / 101 mm (STL z).
- Wheels at (0, ±97, 32.5) mm, spinning about the axle; motors, L298N, controller and MPU6050 are the builder's
  **parametric stand-ins with catalogue dimensions**. They are tagged `source: "standin"` in the GLB, drawn in the
  legend as “Catalogue stand-ins”, and can be hidden with the **Stand-ins** toggle. The battery is not drawn
  (its position is not in the CAD).

### PerPetro XIAO: placing the three missing legs
`Limb x4.stl` is one leg (front-left, +y) meant to be printed four times. The other three are **instances of the
same mesh**, placed from geometry measured in `BodyLower.stl` (`tools/find_openings.py`):

- Each side wall has two U-slots; the front slot's arc centre (x 39.90, z 17.56) is concentric with the leg's
  Ø2.6 mm pivot hole. The two slots are mirror images about x = 17.305, so the **rear axis is x = −5.29**
  (Δx = −45.19 mm). The legs' midpoint then coincides with the body centre.
- Right-side legs are the mirror about the body mid-plane **y = −1.47** (BodyLower walls at +27.83 / −30.77).
  The leg is symmetric about its own plane to 0.026 mm, so mirroring equals the real 180° rotation.
- Cross-checked independently against the technical report figures and the README photo (four legs, two per
  side, near the ends).

Result: 93.0 × 98.0 × 82.7 mm with legs at neutral, ground at z = −19.45.

## 4. Conversion (`npm run models`)

1. `tools/stl_to_gltf.py` (Python stdlib): welds vertices (0.1 µm), computes normals with a **30° crease angle**
   (flat CAD faces stay flat, fillets stay smooth), converts mm → m and z-up → y-up, writes one node per part
   with `extras` (source, role, file, triangle count) and scene `extras.anchors` for callouts. Colours are written
   in linear space: PerPetro's white/red come from the README photo and report Table II; the balancing robot's
   come from `build_twin.py`.
2. `tools/optimize_models.mjs` (glTF-Transform 4.5.1 + meshoptimizer 1.3.0): `dedup → prune → quantize
   (14-bit positions ≈ 0.02 mm, 10-bit normals) → meshopt (EXT_meshopt_compression)`.

| Model | Raw GLB | Delivered GLB | Triangles |
|---|---|---|---|
| balance.glb | 415 kB | **132 kB** | 7,128 CAD + 4,624 stand-in |
| perpetro.glb | 390 kB | **96 kB** | 12,788 (one limb mesh, four instances) |

Blender was not needed: the meshes were already light and clean, and a scripted pipeline is reproducible from a
clean checkout. Three.js was chosen over React Three Fiber: the site is mostly content, and a ~100 kB viewer
module loaded on demand is lighter than adding React.

## 5. Viewer (`src/js/viewer/viewer.js`)

- **Loading:** never on page load. The home page shows 25–35 kB WebP posters (rendered from the same viewer by
  `tools/capture.html`); the 3D model loads when the visitor clicks “Inspect in 3D” or approaches the model chapter
  (IntersectionObserver, 300 px margin). three.js is one shared lazy chunk (~147 kB gzip).
- **Inspect:** orbit / zoom-to-cursor / pan, Iso · Front · Side · Top presets with eased camera moves, Studio ·
  Technical (clay + 28° feature edges) · Wire modes, exploded assembly along the real stacking axes, click-to-identify
  parts (CAD vs stand-in, source file, triangle count), numbered callouts with occlusion testing, and a live
  bounding frame with dimensions in mm.
- **Motion with meaning:** the balancing robot's twin is tilted by the in-browser port of the MATLAB controller
  (“Push”); PerPetro's legs replay the six firmware routines from `servo.c` (keyframes and timings), with a simple
  contact model for body height and pitch (labelled as such on the page).
- **Performance:** render-on-demand (stops when idle, off-screen or tab hidden), DPR capped at 2 (1.5 on touch /
  ≤ 4 cores), automatic DPR drop on slow frames, 1024² shadows on low tier, dust particles only on high tier,
  `touch-action: pan-y` on phones so the page still scrolls.
- **Disposal:** geometries, materials, textures, PMREM environment and the WebGL context are released when a viewer
  is closed (the home page keeps at most one live viewer).
- **Fallbacks:** no WebGL → posters and text only (buttons hidden); reduced motion → no auto-rotate, instant camera
  moves and poses, static simulation traces.

## 6. Safety of assets

Only files from the owner's own public repositories were processed; they were read as data (STL parser in
Python, no embedded scripts). Nothing from private repositories is published.
