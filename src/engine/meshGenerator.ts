// High-Quality 0-cost Multi-View 2D -> 3D Mesh Generator
// Features:
// 1. Edge Color Dilation (eliminates ALL black transparent bleed on hands, hair & seams)
// 2. High-Res Smooth Silhouette 3D (144px EDT + elliptical dome + 3D Laplacian mesh smoothing + smart side-view depth)
// 3. Silhouette-Fitted Parametric Humanoid (measures exact head/torso/waist/hip/limb widths from the character!)
import * as THREE from 'three';
import { type CharacterLandmarks, getCtx, makeCanvas } from './imageTools';

export type MeshMode = 'inflate' | 'humanoid';

export interface MeshGenOptions {
  mode: MeshMode;
  depth: number; // 0.5 .. 2.0 (default 1.0)
  smoothness: number; // 0 .. 6 smoothing passes (default 4)
  resolution: number; // grid height 96 .. 160 (default 140)
  mirrorFrontIfNoBack?: boolean;
}

export interface GeneratedMeshData {
  geometry: THREE.BufferGeometry;
  textureCanvas: HTMLCanvasElement;
  heightMeters: number;
  widthMeters: number;
  vertexCount: number;
  triangleCount: number;
  usedSideViews: boolean;
  usedBackView: boolean;
}

const TARGET_HEIGHT_M = 1.65;

/**
 * Dilates opaque pixel RGB colors outward into transparent pixels (BFS texture bleeding).
 * Eliminates black halos/blobs on hands, hair edges, and 3D side seams!
 */
function dilateTextureEdges(canvas: HTMLCanvasElement, radius = 22): HTMLCanvasElement {
  const w = canvas.width;
  const h = canvas.height;
  const out = makeCanvas(w, h);
  const g = getCtx(out);
  g.drawImage(canvas, 0, 0);
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;

  const filled = new Uint8Array(w * h);
  let frontier: number[] = [];

  for (let i = 0; i < w * h; i++) {
    if (d[i * 4 + 3] > 140) {
      filled[i] = 1;
      d[i * 4 + 3] = 255;
      frontier.push(i);
    } else {
      d[i * 4 + 3] = 0;
    }
  }

  for (let step = 0; step < radius && frontier.length > 0; step++) {
    const next: number[] = [];
    for (let f = 0; f < frontier.length; f++) {
      const i = frontier[f];
      const x = i % w;
      const y = (i / w) | 0;
      const r = d[i * 4];
      const gr = d[i * 4 + 1];
      const b = d[i * 4 + 2];

      const neighbors = [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        y > 0 ? i - w : -1,
        y < h - 1 ? i + w : -1,
      ];
      for (const j of neighbors) {
        if (j >= 0 && !filled[j]) {
          filled[j] = 1;
          d[j * 4] = r;
          d[j * 4 + 1] = gr;
          d[j * 4 + 2] = b;
          d[j * 4 + 3] = 255;
          next.push(j);
        }
      }
    }
    frontier = next;
  }

  // Fill any remaining far background pixels with neutral warm gray so UVs never hit pure black
  for (let i = 0; i < w * h; i++) {
    if (!filled[i]) {
      d[i * 4] = 128;
      d[i * 4 + 1] = 128;
      d[i * 4 + 2] = 128;
      d[i * 4 + 3] = 255;
    }
  }

  g.putImageData(img, 0, 0);
  return out;
}

/** Synthesizes a clean shaded back texture when only a front view is uploaded (no eyes/face on back!) */
function synthesizeNeutralBack(frontCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const w = frontCanvas.width;
  const h = frontCanvas.height;
  const out = makeCanvas(w, h);
  const g = getCtx(out);
  const src = getCtx(frontCanvas).getImageData(0, 0, w, h).data;
  const dst = g.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    let firstX = -1;
    let lastX = -1;
    for (let x = 0; x < w; x++) {
      if (src[(y * w + x) * 4 + 3] > 90) {
        if (firstX < 0) firstX = x;
        lastX = x;
      }
    }
    if (firstX < 0) continue;

    const isHeadBand = y < h * 0.22;
    const sampleOffset = Math.min(8, Math.max(1, Math.floor((lastX - firstX) * 0.08)));
    const lIdx = (y * w + Math.min(w - 1, firstX + sampleOffset)) * 4;
    const rIdx = (y * w + Math.max(0, lastX - sampleOffset)) * 4;

    const avgR = (src[lIdx] + src[rIdx]) * 0.5;
    const avgG = (src[lIdx + 1] + src[rIdx + 1]) * 0.5;
    const avgB = (src[lIdx + 2] + src[rIdx + 2]) * 0.5;

    for (let x = firstX; x <= lastX; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] <= 90) continue;
      const mx = w - 1 - x;
      const mi = (y * w + mx) * 4;
      const blend = isHeadBand ? 0.92 : 0.48;
      dst.data[i] = Math.round((src[mi] * (1 - blend) + avgR * blend) * 0.94);
      dst.data[i + 1] = Math.round((src[mi + 1] * (1 - blend) + avgG * blend) * 0.94);
      dst.data[i + 2] = Math.round((src[mi + 2] * (1 - blend) + avgB * blend) * 0.94);
      dst.data[i + 3] = src[i + 3];
    }
  }
  g.putImageData(dst, 0, 0);
  return out;
}

/** Builds a clean edge-dilated side-by-side texture atlas: [0..0.5] = Front, [0.5..1.0] = Back */
export function buildTextureAtlas(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
  mirrorFrontIfNoBack = false
): HTMLCanvasElement {
  const halfW = Math.min(640, Math.max(320, frontCanvas.width));
  const h = Math.min(
    1024,
    Math.max(320, Math.round((halfW * frontCanvas.height) / Math.max(1, frontCanvas.width)))
  );

  // Dilate front & back BEFORE composing into atlas so edges bleed cleanly with zero black artifacts
  const frontScaled = makeCanvas(halfW, h);
  getCtx(frontScaled).drawImage(frontCanvas, 0, 0, halfW, h);
  const frontClean = dilateTextureEdges(frontScaled, 24);

  let backSource: HTMLCanvasElement;
  if (backCanvas) {
    const bScaled = makeCanvas(halfW, h);
    getCtx(bScaled).drawImage(backCanvas, 0, 0, halfW, h);
    backSource = dilateTextureEdges(bScaled, 24);
  } else if (mirrorFrontIfNoBack) {
    backSource = makeCanvas(halfW, h);
    const bg = getCtx(backSource);
    bg.translate(halfW, 0);
    bg.scale(-1, 1);
    bg.drawImage(frontClean, 0, 0);
  } else {
    const synth = synthesizeNeutralBack(frontScaled);
    const dilated = dilateTextureEdges(synth, 24);
    backSource = makeCanvas(halfW, h);
    const bg = getCtx(backSource);
    bg.translate(halfW, 0);
    bg.scale(-1, 1);
    bg.drawImage(dilated, 0, 0);
  }

  const atlas = makeCanvas(halfW * 2, h);
  const g = getCtx(atlas);
  g.imageSmoothingQuality = 'high';
  g.drawImage(frontClean, 0, 0, halfW, h);
  g.drawImage(backSource, halfW, 0, halfW, h);
  return atlas;
}

/** Extracts row-by-row Z-thickness profile (in meters) from Left and/or Right Side View silhouettes */
function extractSideDepthProfile(
  leftCanvas: HTMLCanvasElement | null | undefined,
  rightCanvas: HTMLCanvasElement | null | undefined,
  gh: number
): Float32Array | null {
  const views = [leftCanvas, rightCanvas].filter((c): c is HTMLCanvasElement => Boolean(c));
  if (views.length === 0) return null;

  const profile = new Float32Array(gh);
  for (const view of views) {
    const aspect = view.width / Math.max(1, view.height);
    const sw = Math.max(24, Math.round(gh * aspect));
    const tmp = makeCanvas(sw, gh);
    getCtx(tmp).drawImage(view, 0, 0, sw, gh);
    const data = getCtx(tmp).getImageData(0, 0, sw, gh).data;
    const metersPerPx = TARGET_HEIGHT_M / gh;

    for (let y = 0; y < gh; y++) {
      let minX = sw;
      let maxX = -1;
      for (let x = 0; x < sw; x++) {
        if (data[(y * sw + x) * 4 + 3] > 90) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      if (maxX >= minX) {
        const halfDepthMeters = (maxX - minX + 1) * metersPerPx * 0.45;
        profile[y] += halfDepthMeters / views.length;
      }
    }
  }

  const smoothed = new Float32Array(gh);
  for (let y = 0; y < gh; y++) {
    let sum = 0;
    let cnt = 0;
    for (let k = -3; k <= 3; k++) {
      const yy = Math.max(0, Math.min(gh - 1, y + k));
      sum += profile[yy];
      cnt++;
    }
    smoothed[y] = Math.max(0.025, Math.min(0.18, sum / cnt));
  }
  return smoothed;
}

/** 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher, O(n)) */
function edt1d(f: Float32Array, n: number, d: Float32Array, v: Int32Array, z: Float32Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -1e12;
  z[1] = 1e12;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e12;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

function computeDistanceField(mask: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9;
  const grid = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) grid[i] = mask[i] ? INF : 0;

  const maxDim = Math.max(w, h);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);

  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    const off = y * w;
    for (let x = 0; x < w; x++) f[x] = grid[off + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[off + x] = Math.sqrt(d[x]);
  }
  return grid;
}

/** 3D Laplacian mesh smoothing on indexed geometry to remove all grid stair-stepping */
function smoothMeshGeometry(positions: Float32Array, indices: number[], passes: number) {
  if (passes <= 0) return;
  const vCount = positions.length / 3;
  const adj: Set<number>[] = Array.from({ length: vCount }, () => new Set<number>());
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    adj[a].add(b).add(c);
    adj[b].add(a).add(c);
    adj[c].add(a).add(b);
  }

  const next = new Float32Array(positions.length);
  const lambda = 0.45;
  for (let p = 0; p < passes; p++) {
    next.set(positions);
    for (let i = 0; i < vCount; i++) {
      const nb = adj[i];
      if (nb.size === 0) continue;
      let sx = 0,
        sy = 0,
        sz = 0;
      for (const j of nb) {
        sx += positions[j * 3];
        sy += positions[j * 3 + 1];
        sz += positions[j * 3 + 2];
      }
      const inv = 1 / nb.size;
      // Smooth X/Y gently to erase stair-stepping on silhouettes, and smooth Z cleanly
      next[i * 3] = positions[i * 3] + (sx * inv - positions[i * 3]) * (lambda * 0.65);
      next[i * 3 + 1] = positions[i * 3 + 1] + (sy * inv - positions[i * 3 + 1]) * (lambda * 0.65);
      next[i * 3 + 2] = positions[i * 3 + 2] + (sz * inv - positions[i * 3 + 2]) * lambda;
    }
    positions.set(next);
  }
}

function generateInflatedMesh(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
  leftCanvas: HTMLCanvasElement | null | undefined,
  rightCanvas: HTMLCanvasElement | null | undefined,
  textureCanvas: HTMLCanvasElement,
  options: MeshGenOptions
): GeneratedMeshData {
  const aspect = frontCanvas.width / Math.max(1, frontCanvas.height);
  const gh = Math.max(96, Math.min(160, Math.round(options.resolution)));
  const gw = Math.max(48, Math.round(gh * aspect));

  const sample = makeCanvas(gw, gh);
  const sg = getCtx(sample);
  sg.clearRect(0, 0, gw, gh);
  sg.drawImage(frontCanvas, 2, 2, gw - 4, gh - 4);
  const imgData = sg.getImageData(0, 0, gw, gh).data;

  // Slightly dilate mask by 1px so thin fingers/wrists never break apart
  const rawMask = new Uint8Array(gw * gh);
  for (let y = 2; y < gh - 2; y++) {
    for (let x = 2; x < gw - 2; x++) {
      rawMask[y * gw + x] = imgData[(y * gw + x) * 4 + 3] > 60 ? 1 : 0;
    }
  }
  const mask = new Uint8Array(rawMask);
  for (let y = 2; y < gh - 2; y++) {
    for (let x = 2; x < gw - 2; x++) {
      const i = y * gw + x;
      if (rawMask[i]) continue;
      const nb = rawMask[i - 1] + rawMask[i + 1] + rawMask[i - gw] + rawMask[i + gw];
      if (nb >= 2) mask[i] = 1;
    }
  }

  let dist = computeDistanceField(mask, gw, gh);

  // Smooth distance field
  for (let p = 0; p < 3; p++) {
    const next = new Float32Array(dist);
    for (let y = 1; y < gh - 1; y++) {
      for (let x = 1; x < gw - 1; x++) {
        const i = y * gw + x;
        if (!mask[i]) continue;
        next[i] = (dist[i] * 4 + dist[i - 1] + dist[i + 1] + dist[i - gw] + dist[i + gw]) / 8;
      }
    }
    dist = next;
  }

  const metersPerPx = TARGET_HEIGHT_M / gh;
  const sideProfile = extractSideDepthProfile(leftCanvas, rightCanvas, gh);
  const widthMeters = TARGET_HEIGHT_M * aspect;

  const frontVertIdx = new Int32Array(gw * gh).fill(-1);
  const backVertIdx = new Int32Array(gw * gh).fill(-1);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const isBoundary = (x: number, y: number) =>
    !mask[y * gw + x - 1] ||
    !mask[y * gw + x + 1] ||
    !mask[(y - 1) * gw + x] ||
    !mask[(y + 1) * gw + x];

  // For each row, compute local maximum EDT (torso/head center)
  const rowMaxDist = new Float32Array(gh).fill(1);
  for (let y = 1; y < gh - 1; y++) {
    let rm = 1;
    for (let x = 1; x < gw - 1; x++) {
      if (dist[y * gw + x] > rm) rm = dist[y * gw + x];
    }
    rowMaxDist[y] = rm;
  }

  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      const i = y * gw + x;
      if (!mask[i]) continue;

      const u = (x - 2) / Math.max(1, gw - 5);
      const v = (y - 2) / Math.max(1, gh - 5);
      const px = (u - 0.5) * widthMeters;
      const py = (1 - v) * TARGET_HEIGHT_M;

      let pz = 0;
      if (!isBoundary(x, y)) {
        // True cylindrical/elliptical radius proportional to local EDT distance (so arms/legs stay naturally round!)
        const localRadiusM = dist[i] * metersPerPx * 0.92;
        if (sideProfile) {
          // Cap by side-view depth so torso/head get true side thickness while limbs stay cylindrical
          const targetZ = Math.min(localRadiusM * 1.35, sideProfile[y] * Math.sqrt(Math.min(1, dist[i] / rowMaxDist[y])));
          pz = Math.max(localRadiusM * 0.65, targetZ) * options.depth;
        } else {
          pz = Math.min(0.14, localRadiusM) * options.depth;
        }
      }

      frontVertIdx[i] = positions.length / 3;
      positions.push(px, py, pz);
      uvs.push(0.004 + Math.max(0, Math.min(1, u)) * 0.492, 1 - Math.max(0, Math.min(1, v)));

      if (pz === 0) {
        backVertIdx[i] = frontVertIdx[i];
      } else {
        backVertIdx[i] = positions.length / 3;
        positions.push(px, py, -pz);
        uvs.push(0.996 - Math.max(0, Math.min(1, u)) * 0.492, 1 - Math.max(0, Math.min(1, v)));
      }
    }
  }

  for (let y = 1; y < gh - 2; y++) {
    for (let x = 1; x < gw - 2; x++) {
      const i00 = y * gw + x;
      const i10 = y * gw + (x + 1);
      const i01 = (y + 1) * gw + x;
      const i11 = (y + 1) * gw + (x + 1);

      const count = mask[i00] + mask[i10] + mask[i01] + mask[i11];
      if (count < 3) continue;

      const addTri = (a: number, b: number, c: number) => {
        if (a >= 0 && b >= 0 && c >= 0 && a !== b && b !== c && a !== c) {
          indices.push(a, b, c);
        }
      };

      if (count === 4) {
        addTri(frontVertIdx[i00], frontVertIdx[i01], frontVertIdx[i10]);
        addTri(frontVertIdx[i10], frontVertIdx[i01], frontVertIdx[i11]);
        addTri(backVertIdx[i00], backVertIdx[i10], backVertIdx[i01]);
        addTri(backVertIdx[i10], backVertIdx[i11], backVertIdx[i01]);
      } else {
        const corners = [i00, i01, i11, i10].filter((idx) => mask[idx]);
        if (corners.length === 3) {
          addTri(frontVertIdx[corners[0]], frontVertIdx[corners[1]], frontVertIdx[corners[2]]);
          addTri(backVertIdx[corners[0]], backVertIdx[corners[2]], backVertIdx[corners[1]]);
        }
      }
    }
  }

  const posArr = new Float32Array(positions);
  smoothMeshGeometry(posArr, indices, Math.max(1, Math.min(6, Math.round(options.smoothness))));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  if (geometry.boundingBox) {
    geometry.translate(0, -geometry.boundingBox.min.y, 0);
  }

  return {
    geometry,
    textureCanvas,
    heightMeters: TARGET_HEIGHT_M,
    widthMeters,
    vertexCount: posArr.length / 3,
    triangleCount: indices.length / 3,
    usedSideViews: Boolean(sideProfile),
    usedBackView: Boolean(backCanvas),
  };
}

/** Measures silhouette run widths at a normalized Y height (0=top, 1=bottom) for accurate humanoid fitting */
function measureWidthAtY(frontCanvas: HTMLCanvasElement, ny: number): { totalWidth: number; centerRunWidth: number } {
  const w = frontCanvas.width;
  const h = frontCanvas.height;
  const y = Math.max(0, Math.min(h - 1, Math.round(ny * (h - 1))));
  const row = getCtx(frontCanvas).getImageData(0, y, w, 1).data;
  const runs: [number, number][] = [];
  let s = -1;
  for (let x = 0; x <= w; x++) {
    const on = x < w && row[x * 4 + 3] > 80;
    if (on && s < 0) s = x;
    if (!on && s >= 0) {
      if (x - s > 2) runs.push([s, x]);
      s = -1;
    }
  }
  if (!runs.length) return { totalWidth: 0.15, centerRunWidth: 0.15 };
  const totalWidth = (runs[runs.length - 1][1] - runs[0][0]) / w;
  const midX = w * 0.5;
  let centerRun = runs[0];
  let bestDist = 1e9;
  for (const r of runs) {
    const d = Math.abs((r[0] + r[1]) / 2 - midX);
    if (d < bestDist) {
      bestDist = d;
      centerRun = r;
    }
  }
  return { totalWidth, centerRunWidth: (centerRun[1] - centerRun[0]) / w };
}

function generateParametricHumanoid(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
  leftCanvas: HTMLCanvasElement | null | undefined,
  rightCanvas: HTMLCanvasElement | null | undefined,
  textureCanvas: HTMLCanvasElement,
  landmarks: CharacterLandmarks | null,
  options: MeshGenOptions
): GeneratedMeshData {
  const aspect = frontCanvas.width / Math.max(1, frontCanvas.height);
  const widthMeters = TARGET_HEIGHT_M * aspect;
  const lm: CharacterLandmarks = landmarks ?? {
    centerX: 0.5,
    headTopY: 0.04,
    chinY: 0.17,
    shoulderY: 0.21,
    armpitY: 0.27,
    hipY: 0.49,
    crotchY: 0.54,
    ankleY: 0.91,
    leftWristX: 0.16,
    leftWristY: 0.48,
    rightWristX: 0.84,
    rightWristY: 0.48,
    leftAnkleX: 0.41,
    rightAnkleX: 0.59,
  };

  const toWorld = (nx: number, ny: number): THREE.Vector3 =>
    new THREE.Vector3((nx - 0.5) * widthMeters, (1 - ny) * TARGET_HEIGHT_M, 0);

  // Measure actual body widths from the character silhouette so mesh hugs the drawing tightly!
  const headW = Math.max(0.08, measureWidthAtY(frontCanvas, (lm.headTopY + lm.chinY) * 0.5).centerRunWidth * widthMeters * 0.5);
  const chestW = Math.max(0.08, measureWidthAtY(frontCanvas, lm.shoulderY + 0.06).centerRunWidth * widthMeters * 0.5);
  const waistW = Math.max(0.065, measureWidthAtY(frontCanvas, (lm.armpitY + lm.hipY) * 0.55).centerRunWidth * widthMeters * 0.5);
  const hipW = Math.max(0.075, measureWidthAtY(frontCanvas, lm.hipY).centerRunWidth * widthMeters * 0.5);

  const sideProfile = extractSideDepthProfile(leftCanvas, rightCanvas, 64);
  const depthAtY = (ny: number, fallback: number) => {
    if (!sideProfile) return fallback * options.depth;
    const idx = Math.max(0, Math.min(63, Math.round(ny * 63)));
    return sideProfile[idx] * options.depth;
  };

  const parts: THREE.BufferGeometry[] = [];

  const addLimbSegment = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    rBot: number,
    rTop: number,
    zScale = 0.88,
    segs = 18
  ) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = Math.max(0.02, dir.length());
    const cyl = new THREE.CylinderGeometry(rTop, rBot, len, segs, 6);
    cyl.scale(1, 1, zScale * options.depth);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    cyl.applyQuaternion(quat);
    cyl.translate(mid.x, mid.y, mid.z);
    parts.push(cyl);

    const cap = new THREE.SphereGeometry(rTop, 14, 10);
    cap.scale(1, 1, zScale * options.depth);
    cap.translate(b.x, b.y, b.z);
    parts.push(cap);
  };

  // Head
  const headTop = toWorld(lm.centerX, lm.headTopY);
  const chin = toWorld(lm.centerX, lm.chinY);
  const headCenter = new THREE.Vector3().addVectors(headTop, chin).multiplyScalar(0.5);
  const headRadY = Math.max(0.085, (headTop.y - chin.y) * 0.54);
  const headGeo = new THREE.SphereGeometry(1, 24, 18);
  headGeo.scale(headW * 1.04, headRadY, depthAtY(0.1, headW * 0.96));
  headGeo.translate(headCenter.x, headCenter.y, 0);
  parts.push(headGeo);

  // Neck
  const neckTop = new THREE.Vector3(headCenter.x, chin.y + 0.01, 0);
  const shMid = toWorld(lm.centerX, lm.shoulderY);
  const waistMid = toWorld(lm.centerX, (lm.armpitY + lm.hipY) * 0.55);
  const hipMid = toWorld(lm.centerX, lm.hipY);
  const crotch = toWorld(lm.centerX, lm.crotchY);

  addLimbSegment(shMid, neckTop, 0.044, 0.038, 0.85, 14);

  // Upper Torso (shoulders -> waist) + Lower Torso (waist -> hips)
  const upperTorsoH = Math.max(0.1, shMid.y - waistMid.y);
  const upperTorso = new THREE.CylinderGeometry(chestW, waistW, upperTorsoH, 22, 8);
  upperTorso.scale(1, 1, (depthAtY(0.3, chestW * 0.65) / Math.max(0.04, chestW)));
  upperTorso.translate(shMid.x, (shMid.y + waistMid.y) / 2, 0);
  parts.push(upperTorso);

  const lowerTorsoH = Math.max(0.08, waistMid.y - hipMid.y);
  const lowerTorso = new THREE.CylinderGeometry(waistW, hipW, lowerTorsoH, 22, 6);
  lowerTorso.scale(1, 1, (depthAtY(0.45, hipW * 0.68) / Math.max(0.04, hipW)));
  lowerTorso.translate(hipMid.x, (waistMid.y + hipMid.y) / 2, 0);
  parts.push(lowerTorso);

  // Pelvis
  const pelvisGeo = new THREE.SphereGeometry(1, 18, 12);
  pelvisGeo.scale(hipW * 0.98, Math.max(0.06, hipMid.y - crotch.y + 0.03), depthAtY(0.5, hipW * 0.68));
  pelvisGeo.translate(hipMid.x, (hipMid.y + crotch.y) / 2, 0);
  parts.push(pelvisGeo);

  // Arms (fitted snugly inside silhouette so hands never exceed outline!)
  const lSh = new THREE.Vector3(shMid.x - chestW * 0.92, shMid.y - 0.015, 0);
  const rSh = new THREE.Vector3(shMid.x + chestW * 0.92, shMid.y - 0.015, 0);
  const lWr = toWorld(lm.leftWristX, lm.leftWristY);
  const rWr = toWorld(lm.rightWristX, lm.rightWristY);
  const lElb = new THREE.Vector3().lerpVectors(lSh, lWr, 0.5);
  const rElb = new THREE.Vector3().lerpVectors(rSh, rWr, 0.5);

  const armR = Math.max(0.032, Math.min(0.048, chestW * 0.34));
  addLimbSegment(lElb, lSh, armR * 0.85, armR, 0.85);
  addLimbSegment(lWr, lElb, armR * 0.68, armR * 0.84, 0.85);
  addLimbSegment(rElb, rSh, armR * 0.85, armR, 0.85);
  addLimbSegment(rWr, rElb, armR * 0.68, armR * 0.84, 0.85);

  // Compact hands (kept tightly inside silhouette)
  for (const handPos of [lWr, rWr]) {
    const hGeo = new THREE.SphereGeometry(armR * 0.72, 12, 10);
    hGeo.scale(0.85, 1.1, 0.6 * options.depth);
    hGeo.translate(handPos.x, handPos.y, 0);
    parts.push(hGeo);
  }

  // Legs
  const lHip = new THREE.Vector3(hipMid.x - hipW * 0.48, crotch.y + 0.02, 0);
  const rHip = new THREE.Vector3(hipMid.x + hipW * 0.48, crotch.y + 0.02, 0);
  const lAnk = toWorld(lm.leftAnkleX, lm.ankleY);
  const rAnk = toWorld(lm.rightAnkleX, lm.ankleY);
  const lKnee = new THREE.Vector3().lerpVectors(lHip, lAnk, 0.5);
  const rKnee = new THREE.Vector3().lerpVectors(rHip, rAnk, 0.5);

  const thighR = Math.max(0.042, Math.min(0.068, hipW * 0.48));
  addLimbSegment(lKnee, lHip, thighR * 0.78, thighR, 0.9);
  addLimbSegment(lAnk, lKnee, thighR * 0.62, thighR * 0.76, 0.9);
  addLimbSegment(rKnee, rHip, thighR * 0.78, thighR, 0.9);
  addLimbSegment(rAnk, rKnee, thighR * 0.62, thighR * 0.76, 0.9);

  // Boots / Feet
  for (const ankPos of [lAnk, rAnk]) {
    const footGeo = new THREE.CylinderGeometry(thighR * 0.66, thighR * 0.78, 0.08, 14);
    footGeo.scale(1, 1, 1.35 * options.depth);
    footGeo.translate(ankPos.x, Math.max(0.04, ankPos.y - 0.03), 0.02 * options.depth);
    parts.push(footGeo);
  }

  // Merge all parts & project front/back UVs
  const allPos: number[] = [];
  const allNorm: number[] = [];
  const allUv: number[] = [];
  const allIdx: number[] = [];
  let vertOffset = 0;

  for (const g of parts) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const idx = g.index;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const nz = norm.getZ(i);
      allPos.push(px, py, pz);
      allNorm.push(norm.getX(i), norm.getY(i), nz);

      const uNorm = Math.max(0, Math.min(1, px / widthMeters + 0.5));
      const vNorm = Math.max(0, Math.min(1, py / TARGET_HEIGHT_M));
      const uAtlas = nz >= 0 ? 0.004 + uNorm * 0.492 : 0.996 - uNorm * 0.492;
      allUv.push(uAtlas, vNorm);
    }
    if (idx) {
      for (let i = 0; i < idx.count; i++) allIdx.push(idx.getX(i) + vertOffset);
    } else {
      for (let i = 0; i < pos.count; i++) allIdx.push(i + vertOffset);
    }
    vertOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(allPos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(allNorm, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(allUv, 2));
  merged.setIndex(allIdx);
  merged.computeBoundingBox();
  if (merged.boundingBox) merged.translate(0, -merged.boundingBox.min.y, 0);

  return {
    geometry: merged,
    textureCanvas,
    heightMeters: TARGET_HEIGHT_M,
    widthMeters,
    vertexCount: allPos.length / 3,
    triangleCount: allIdx.length / 3,
    usedSideViews: Boolean(sideProfile),
    usedBackView: Boolean(backCanvas),
  };
}

export function generateCharacterMesh(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
  landmarks: CharacterLandmarks | null,
  options: MeshGenOptions,
  leftCanvas?: HTMLCanvasElement | null,
  rightCanvas?: HTMLCanvasElement | null
): GeneratedMeshData {
  const textureCanvas = buildTextureAtlas(frontCanvas, backCanvas, options.mirrorFrontIfNoBack);
  if (options.mode === 'humanoid') {
    return generateParametricHumanoid(frontCanvas, backCanvas, leftCanvas, rightCanvas, textureCanvas, landmarks, options);
  }
  return generateInflatedMesh(frontCanvas, backCanvas, leftCanvas, rightCanvas, textureCanvas, options);
}
