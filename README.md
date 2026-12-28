# CharForge Studio

A **\$0-cost, 100% in-browser** web app for converting **Code & Images → 3D Mesh → Auto Body Rig → `.vrm` / `.glb` → CMU Motion Capture (`.bvh`) & 3D Video** — plus all **8 Picture Tools** for animators.

No paid AI APIs. No backend servers. Everything runs locally in your browser via HTML5 Canvas, Three.js, and pure TypeScript math.

## Features

### 5-Step Guided 3D Pipeline
1. **Character Input:** Upload an image, render **Code → Picture** (SVG / JS / Python), or click **Try Demo Character**.
2. **Cut Out & VRM Check:** Automatic green-screen / plain background removal, front/back view splitting, and anatomical landmark detection (`X` spine, armpits, leg split).
3. **Image → 3D Mesh:**
   - **Silhouette 3D:** Exact 2D Euclidean Distance Transform inflation with front/back UV texture atlas.
   - **Humanoid Base:** Parametric humanoid fitted to detected proportions.
4. **Auto Body Rig:** Auto-places a **17-bone VRM humanoid skeleton** with interactive click-and-drag joint pins, **Mirror L/R**, limb-partitioned smooth skinning weights, and live 3D limb test sliders.
5. **Animate & Export:**
   - **8 Built-in 3D Animations:** Idle, Walk, Run, Jump, Sit, Sleep / Lying, Dance, and Wave.
   - **CMU Motion Capture (`.bvh`):** Upload any `.bvh` from the Carnegie Mellon MoCap library to retarget live, or export built-in motions as CMU `.bvh`.
   - **One-Click Exports:** `.vrm` (glTF 2.0 + VRM 0.x humanoid metadata), `.glb`, `.bvh`, and **3D Video (`.webm` / `.mp4`)** with studio/light/dark/green-screen backgrounds and optional 360° turntable.

### Picture Toolbox (8 Tools)
- **Picture to code** (SVG / JS / Python via Lab k-means & contour tracing)
- **Code to picture** (safe parser + clickable colour-chip editor)
- **Colours** (Lab palette swap + Sunset / Evening / Night grading)
- **Cut out** (flood-fill + Erase / Bring back brushes)
- **Flipbook** (onion skin, ping-pong, sprite-sheet export)
- **Video to sheet** (contact sheet + still-frame detector)
- **Same person?** (Lab colour consistency checker)
- **VRM check** (standalone sheet readiness checker)

## Run Locally

```bash
npm install
npm run dev
```

## Build for Free Static Hosting (GitHub Pages / Cloudflare Pages / Vercel)

```bash
npm run build
```
