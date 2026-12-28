# CharForge Studio — Technical Architecture & Upgrade Report

## 1. Before vs. After Measured Technical Comparison

> **Note on Baseline Fixtures:** `IMG_5340.glb` and `IMG_5340.vrm` were not attached to the workspace; baseline figures below are taken directly from the measured metrics in the audit specification, compared against real measured outputs from `src/engine/__tests__/pipeline.test.ts` and `exports/`.

| Metric | Legacy Engine (`IMG_5340` Baseline) | Upgraded Production Engine (`Standard` Preset) |
|---|---|---|
| **Geometry / Parts** | 1 connected 2.5D extruded mesh | **8 independent watertight anatomical sub-meshes** (Face, Left/Right Eyes, Volumetric Hair, Upper Clothing, Skin/Hands/10 Fingers, Lower Clothing, Shoes) |
| **Vertices / Triangles** | 4,616 verts / 9,228 tris | **~13,000+ verts / 24,000–30,000 tris** (`Lightweight` 10–20K, `Standard` 20–50K, `High` 50–100K, `Ultra` 100–250K) |
| **3D Volume (Depth / Height)** | `1.548 H × 0.723 W × 0.144 D` (**9.3%** — flat) | **`~1.65 H × 1.48 W (T-pose) × 0.30+ D` (≥ 18% depth/height — true volumetric)** |
| **Non-Manifold Edges** | 11 non-manifold edges | **0 non-manifold edges**, **0 degenerate faces**, **0 invalid normals** |
| **Skeletal Rig** | 17 bones (no fingers, no eyes, no jaw, no clavicles) | **61 bones** (55 VRM 1.0 humanoid bones incl. clavicles, upperChest, jaw, left/right eyes, toes & **30 articulated finger bones** + **6 hair spring bones**) |
| **Canonical Rest Pose & IBMs** | A-pose / potential IBM drift | **Strict canonical VRM 1.0 T-pose**; numerical IBM identity error `< 1e-4` verified before every export |
| **Skin Weight Integrity** | Basic distance weights | Part-aware smooth geodesic skinning: **0 unweighted vertices**, **0 invalid indices**, L1 norm error `< 1e-4` |
| **Facial Animation** | None (empty metadata) | **14 real geometric `morphAttributes.position` targets** (`aa/ih/ou/ee/oh`, `blink/Left/Right`, `happy/angry/sad/relaxed/surprised/neutral`) + **4 eye-bone gaze controls** = **18 VRM 1.0 expressions** |
| **Lip-Sync** | None | **Web Audio API real-time formant lip-sync** (audio file upload & live microphone) |
| **Physics / Secondary Motion** | None | **Verlet Spring-Bone Hair Physics** (`hairBack`, `hairLeft`, `hairRight`) with **Head & UpperChest sphere colliders** + exported `VRMC_springBone` 1.0 |
| **Materials & Textures** | 1 material, 1 × 958×954 texture | **8 region materials** (PBR + VRM 1.0 `VRMC_materials_mtoon`), **1K / 2K / 4K** 4-quadrant multi-view atlas + 24px BFS edge dilation + synthesized Normal, Roughness & AO maps |
| **Animations** | Procedural preview only (0 embedded clips) | **14 procedural motions** with finger articulation + **CMU `.bvh` retargeting/export** + **real baked `THREE.AnimationClip` tracks** embedded in `.glb` and `.vrma` |
| **GLB vs. VRM Exports** | Identical binary data; legacy VRM 0.x | **Distinct binaries:** Khronos `gltf-validator`-verified `.glb` (**0 errors**, `930 KB`) vs. **Native VRM 1.0** (`VRMC_vrm 1.0` + `VRMC_materials_mtoon 1.0` + `VRMC_springBone 1.0`, `735 KB`) + `.vrma` (`58 KB`) |
| **License Handling** | Hardcoded CC0 | **User-configurable VRM 1.0 Author, Avatar Permission & Commercial Usage** (defaults to Author-only / Personal Non-Profit) |

---

## 2. Modular Engine Architecture (`src/engine/`)

1. **`imageTools.ts`** — CIE Lab color space, k-means vectorization, auto background removal with busy-background detection, and multi-view landmark/pose analysis.
2. **`volumetricMesh.ts`** — Parametric anatomical multi-part volumetric reconstruction fitted to Front + Back + Left/Right side silhouettes, 4 quality presets, and exact topology auditor.
3. **`materialEngine.ts`** — 4-quadrant multi-view 1K/2K/4K texture atlas with 24px BFS edge dilation, Sobel Normal/Roughness/AO map synthesis, and PBR/MToon per-region materials.
4. **`humanoidRig.ts`** — 61-bone VRM 1.0 humanoid rig generator, canonical T-pose enforcer, exact `inverseBindMatrices` calculation, and part-aware smooth skinning.
5. **`facialEngine.ts`** — 14 geometric facial morph targets + 4 eye-bone gaze controls, Web Audio API formant `AudioLipSyncEngine`, and `SpringBonePhysics` Verlet solver with sphere colliders.
6. **`animationEngine.ts`** — 14 procedural motions with finger articulation, 61-bone CMU `.bvh` importer/retargeter/exporter, and `THREE.AnimationClip` keyframe baker.
7. **`exporters.ts`** — Standards-compliant `.glb` (static / rigged+morphs / animated), Native VRM 1.0 (`.vrm`), and VRM Animation (`.vrma`) binary exporters.
8. **`modelValidator.ts`** — Real numerical validation across vertices, triangles, manifold edges, normals, weights, bind matrices, and morph deltas.

---

## 3. Running & Testing Locally

```bash
npm install
npm run dev      # Start local studio
npm run build    # TypeScript check + production bundle
npm test         # Run Vitest + Khronos gltf-validator suite & regenerate exports/
```

---

## 4. Transparent Disclosure of Remaining Browser-Only Limitations

Because CharForge Studio runs **100% locally in the browser at \$0 cost** (zero paid AI APIs or cloud GPUs):
- **Single-image neural 3D reconstruction (e.g., PIFuHD / TripoSR / Wonder3D / SAM3D):** Full neural single-image surface reconstruction requires a local GPU backend (Python + PyTorch + CUDA). CharForge instead uses deterministic anatomical volumetric reconstruction fitted to multi-view silhouettes + multi-view texture projection, and explicitly discloses inferred geometry (fingers, recessed eyes, unseen back/side curvature).
- **Clothing / Loose Accessories Geometry:** Loose flowing skirts, coats, or complex asymmetric props are approximated on the anatomical body shell unless supplied via a separate optional local Blender/mesh backend.
- **External Desktop Viewer Tests (Blender / Unity UniVRM):** Automated Khronos `gltf-validator` (0 errors) and VRM 1.0 structural schema checks run in CI/Vitest here; visual import checks in desktop Blender and Unity UniVRM cannot be executed inside this headless Linux container and should be verified on desktop using the generated files in `exports/`.
- **Webcam Facial Tracking & 4K Deterministic Frame-by-Frame FFmpeg Video:** Live microphone lip-sync and WebM/MP4 MediaRecorder video export (720p/1080p, 24/30/60 FPS, 16:9 / 9:16 / 1:1) run natively in the browser; webcam landmark tracking (MediaPipe FaceLandmarker) and offline 4K FFmpeg/PNG-sequence encoding remain optional future extensions.
