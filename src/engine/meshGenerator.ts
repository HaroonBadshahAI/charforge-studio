// 0-cost pure-TypeScript Multi-View 2D -> 3D Mesh Generator
// Uses Front + Back textures AND optional Left/Right Side Views for real Visual-Hull depth carving!
import * as THREE from 'three';
import { type CharacterLandmarks, getCtx, makeCanvas } from './imageTools';

export type MeshMode = 'inflate' | 'humanoid';

export interface MeshGenOptions {
  mode: MeshMode;
  depth: number; // 0.5 .. 2.0 (default 1.0)
  smoothness: number; // 0 .. 6 Laplacian passes (default 3)
  resolution: number; // grid height 64 .. 120 (default 92)
  mirrorFrontIfNoBack?: boolean; // false = clean shaded silhouette back (no face on back of head!)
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

/** Generates a clean neutral back texture when the user only uploaded a front image (avoids putting eyes/face on the back!) */
function synthesizeNeutralBack(frontCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const w = frontCanvas.width;
  const h = frontCanvas.height;
  const out = makeCanvas(w, h);
  const g = getCtx(out);
  const src = getCtx(frontCanvas).getImageData(0, 0, w, h).data;
  const dst = g.createImageData(w, h);

  // For each row, sample the outer silhouette colors (hair/clothes/pants) and fill across horizontally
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

    // In the head region (top 22%), sample near the very top/outer edges to get hair color instead of face/eyes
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
      // Blend toward outer edge color strongly in head region, gently in torso/legs for a clean back look
      const mx = w - 1 - x; // horizontally mirrored source pixel
      const mi = (y * w + mx) * 4;
      const blend = isHeadBand ? 0.92 : 0.48;
      dst.data[i] = Math.round((src[mi] * (1 - blend) + avgR * blend) * 0.92);
      dst.data[i + 1] = Math.round((src[mi + 1] * (1 - blend) + avgG * blend) * 0.92);
      dst.data[i + 2] = Math.round((src[mi + 2] * (1 - blend) + avgB * blend) * 0.92);
      dst.data[i + 3] = src[i + 3];
    }
  }
  g.putImageData(dst, 0, 0);
  return out;
}

/** Builds a single side-by-side texture atlas: [0..0.5] = Front, [0.5..1.0] = Back */
export function buildTextureAtlas(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
  mirrorFrontIfNoBack = false
): HTMLCanvasElement {
  const halfW = Math.min(512, Math.max(256, frontCanvas.width));
  const h = Math.min(
    1024,
    Math.max(256, Math.round((halfW * frontCanvas.height) / Math.max(1, frontCanvas.width)))
  );
  const atlas = makeCanvas(halfW * 2, h);
  const g = getCtx(atlas);

  g.clearRect(0, 0, atlas.width, atlas.height);
  g.imageSmoothingQuality = 'high';

  // Left half: Front
  g.drawImage(frontCanvas, 0, 0, halfW, h);

  // Right half: Real Back view OR clean synthesized back (no face on back of head!)
  if (backCanvas) {
    g.drawImage(backCanvas, halfW, 0, halfW, h);
  } else if (mirrorFrontIfNoBack) {
    g.save();
    g.translate(halfW * 2, 0);
    g.scale(-1, 1);
    g.drawImage(frontCanvas, 0, 0, halfW, h);
    g.restore();
  } else {
    const cleanBack = synthesizeNeutralBack(frontCanvas);
    g.save();
    g.translate(halfW * 2, 0);
    g.scale(-1, 1);
    g.drawImage(cleanBack, 0, 0, halfW, h);
    g.restore();
  }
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
        const halfDepthMeters = ((maxX - minX + 1) * metersPerPx) * 0.5;
        profile[y] += halfDepthMeters / views.length;
      }
    }
  }

  // Smooth the side profile slightly so transitions are organic
  const smoothed = new Float32Array(gh);
  for (let y = 0; y < gh; y++) {
    let sum = 0;
    let cnt = 0;
    for (let k = -2; k <= 2; k++) {
      const yy = Math.max(0, Math.min(gh - 1, y + k));
      sum += profile[yy];
      cnt++;
    }
    smoothed[y] = Math.max(0.03, Math.min(0.24, sum / cnt));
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

function generateInflatedMesh(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
  leftCanvas: HTMLCanvasElement | null | undefined,
  rightCanvas: HTMLCanvasElement | null | undefined,
  textureCanvas: HTMLCanvasElement,
  options: MeshGenOptions
): GeneratedMeshData {
  const aspect = frontCanvas.width / Math.max(1, frontCanvas.height);
  const gh = Math.max(48, Math.min(130, Math.round(options.resolution)));
  const gw = Math.max(32, Math.round(gh * aspect));

  const sample = makeCanvas(gw, gh);
  const sg = getCtx(sample);
  sg.clearRect(0, 0, gw, gh);
  sg.drawImage(frontCanvas, 1, 1, gw - 2, gh - 2);
  const imgData = sg.getImageData(0, 0, gw, gh).data;

  const mask = new Uint8Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      const idx = y * gw + x;
      mask[idx] = imgData[idx * 4 + 3] > 90 ? 1 : 0;
    }
  }

  let dist = computeDistanceField(mask, gw, gh);

  const passes = Math.max(0, Math.min(8, Math.round(options.smoothness)));
  for (let p = 0; p < passes; p++) {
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

  // Row-wise max distance (so side-view profile scales each row cleanly!)
  let globalMaxDist = 1;
  const rowMaxDist = new Float32Array(gh).fill(1);
  for (let y = 1; y < gh - 1; y++) {
    let rm = 0.001;
    for (let x = 1; x < gw - 1; x++) {
      const val = dist[y * gw + x];
      if (val > rm) rm = val;
      if (val > globalMaxDist) globalMaxDist = val;
    }
    rowMaxDist[y] = rm;
  }

  const sideProfile = extractSideDepthProfile(leftCanvas, rightCanvas, gh);
  const widthMeters = TARGET_HEIGHT_M * aspect;
  const defaultMaxHalfZ =
    Math.min(0.16, Math.max(0.06, (globalMaxDist / gh) * TARGET_HEIGHT_M * 1.15)) * options.depth;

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

  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      const i = y * gw + x;
      if (!mask[i]) continue;

      const u = (x - 1) / Math.max(1, gw - 3);
      const v = (y - 1) / Math.max(1, gh - 3);
      const px = (u - 0.5) * widthMeters;
      const py = (1 - v) * TARGET_HEIGHT_M;

      let pz = 0;
      if (!isBoundary(x, y)) {
        if (sideProfile) {
          // Multi-view Visual Hull modulation: use real side-view thickness at row y!
          const localNorm = Math.min(1, dist[i] / rowMaxDist[y]);
          pz = sideProfile[y] * options.depth * Math.pow(localNorm, 0.52);
        } else {
          const normD = dist[i] / globalMaxDist;
          pz = defaultMaxHalfZ * Math.pow(normD, 0.58);
        }
      }

      frontVertIdx[i] = positions.length / 3;
      positions.push(px, py, pz);
      uvs.push(0.002 + u * 0.496, 1 - v);

      if (pz === 0) {
        backVertIdx[i] = frontVertIdx[i];
      } else {
        backVertIdx[i] = positions.length / 3;
        positions.push(px, py, -pz);
        uvs.push(0.998 - u * 0.496, 1 - v);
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

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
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
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
    usedSideViews: Boolean(sideProfile),
    usedBackView: Boolean(backCanvas),
  };
}

function generateParametricHumanoid(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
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

  const depthMul = options.depth;
  const parts: THREE.BufferGeometry[] = [];

  const addCapsuleBetween = (a: THREE.Vector3, b: THREE.Vector3, rTop: number, rBot: number, segs = 14) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = Math.max(0.02, dir.length());
    const cyl = new THREE.CylinderGeometry(rTop, rBot, len, segs, 6);
    cyl.scale(1, 1, depthMul * 0.85);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    cyl.applyQuaternion(quat);
    cyl.translate(mid.x, mid.y, mid.z);
    parts.push(cyl);

    const s1 = new THREE.SphereGeometry(rTop, 12, 10);
    s1.scale(1, 1, depthMul * 0.85);
    s1.translate(b.x, b.y, b.z);
    parts.push(s1);
  };

  const headTop = toWorld(lm.centerX, lm.headTopY);
  const chin = toWorld(lm.centerX, lm.chinY);
  const headCenter = new THREE.Vector3().addVectors(headTop, chin).multiplyScalar(0.5);
  const headRadY = Math.max(0.08, (headTop.y - chin.y) * 0.55);
  const headGeo = new THREE.SphereGeometry(headRadY, 20, 16);
  headGeo.scale(0.88, 1.0, 0.92 * depthMul);
  headGeo.translate(headCenter.x, headCenter.y, 0);
  parts.push(headGeo);

  const neckTop = new THREE.Vector3(headCenter.x, chin.y, 0);
  const shMid = toWorld(lm.centerX, lm.shoulderY);
  const hipMid = toWorld(lm.centerX, lm.hipY);
  const crotch = toWorld(lm.centerX, lm.crotchY);

  addCapsuleBetween(shMid, neckTop, 0.048, 0.056, 12);
  const torsoWidth = Math.max(0.11, widthMeters * 0.16);
  const torsoGeo = new THREE.CylinderGeometry(
    torsoWidth * 0.95,
    torsoWidth * 0.82,
    Math.max(0.15, shMid.y - hipMid.y),
    18,
    10
  );
  torsoGeo.scale(1, 1, 0.62 * depthMul);
  torsoGeo.translate(shMid.x, (shMid.y + hipMid.y) / 2, 0);
  parts.push(torsoGeo);

  const pelvisGeo = new THREE.SphereGeometry(torsoWidth * 0.84, 16, 12);
  pelvisGeo.scale(1, 0.72, 0.65 * depthMul);
  pelvisGeo.translate(hipMid.x, (hipMid.y + crotch.y) / 2, 0);
  parts.push(pelvisGeo);

  const shHalf = torsoWidth * 0.95;
  const lSh = new THREE.Vector3(shMid.x - shHalf, shMid.y - 0.02, 0);
  const rSh = new THREE.Vector3(shMid.x + shHalf, shMid.y - 0.02, 0);
  const lWr = toWorld(lm.leftWristX, lm.leftWristY);
  const rWr = toWorld(lm.rightWristX, lm.rightWristY);
  const lElb = new THREE.Vector3().lerpVectors(lSh, lWr, 0.5);
  const rElb = new THREE.Vector3().lerpVectors(rSh, rWr, 0.5);

  addCapsuleBetween(lElb, lSh, 0.052, 0.044);
  addCapsuleBetween(lWr, lElb, 0.042, 0.034);
  addCapsuleBetween(rElb, rSh, 0.052, 0.044);
  addCapsuleBetween(rWr, rElb, 0.042, 0.034);

  for (const handPos of [lWr, rWr]) {
    const hGeo = new THREE.SphereGeometry(0.042, 10, 8);
    hGeo.scale(1, 1.15, 0.65 * depthMul);
    hGeo.translate(handPos.x, handPos.y, 0);
    parts.push(hGeo);
  }

  const lHip = new THREE.Vector3(hipMid.x - torsoWidth * 0.45, crotch.y + 0.02, 0);
  const rHip = new THREE.Vector3(hipMid.x + torsoWidth * 0.45, crotch.y + 0.02, 0);
  const lAnk = toWorld(lm.leftAnkleX, lm.ankleY);
  const rAnk = toWorld(lm.rightAnkleX, lm.ankleY);
  const lKnee = new THREE.Vector3().lerpVectors(lHip, lAnk, 0.5);
  const rKnee = new THREE.Vector3().lerpVectors(rHip, rAnk, 0.5);

  addCapsuleBetween(lKnee, lHip, 0.068, 0.054);
  addCapsuleBetween(lAnk, lKnee, 0.052, 0.042);
  addCapsuleBetween(rKnee, rHip, 0.068, 0.054);
  addCapsuleBetween(rAnk, rKnee, 0.052, 0.042);

  for (const ankPos of [lAnk, rAnk]) {
    const footGeo = new THREE.BoxGeometry(0.088, 0.065, 0.16 * depthMul);
    footGeo.translate(ankPos.x, Math.max(0.033, ankPos.y - 0.03), 0.035 * depthMul);
    parts.push(footGeo);
  }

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
      const uAtlas = nz >= 0 ? 0.002 + uNorm * 0.496 : 0.998 - uNorm * 0.496;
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
    usedSideViews: false,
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
    return generateParametricHumanoid(frontCanvas, backCanvas, textureCanvas, landmarks, options);
  }
  return generateInflatedMesh(frontCanvas, backCanvas, leftCanvas, rightCanvas, textureCanvas, options);
}
