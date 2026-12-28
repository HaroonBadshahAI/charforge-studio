// Multi-View 4-Quadrant Texture Atlas + Physically-Based Material Maps (Albedo, Normal, Roughness, AO)
// + Separate Region Materials (PBR & Stylized VRM 1.0 MToon)
import * as THREE from 'three';
import { getCtx, makeCanvas } from './imageTools';
import type { PartRegion } from './volumetricMesh';

export type TextureResolution = 1024 | 2048 | 4096;
export type ShadingMode = 'pbr' | 'mtoon';

export interface MaterialBundle {
  albedoCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  aoCanvas: HTMLCanvasElement;
  albedoTex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
  roughnessTex: THREE.CanvasTexture;
  aoTex: THREE.CanvasTexture;
  materialsByRegion: Record<PartRegion, THREE.MeshStandardMaterial>;
  resolution: TextureResolution;
  shadingMode: ShadingMode;
  dispose: () => void;
}

/** 24px BFS Edge Color Dilation: eliminates all transparent-black halos around silhouettes, hands & hair */
function dilateEdges(canvas: HTMLCanvasElement, radius = 24): HTMLCanvasElement {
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
      const nbs = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nbs) {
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

  for (let i = 0; i < w * h; i++) {
    if (!filled[i]) {
      d[i * 4] = 150;
      d[i * 4 + 1] = 148;
      d[i * 4 + 2] = 146;
      d[i * 4 + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

function synthesizeCleanBack(frontScaled: HTMLCanvasElement): HTMLCanvasElement {
  const w = frontScaled.width;
  const h = frontScaled.height;
  const out = makeCanvas(w, h);
  const g = getCtx(out);
  const src = getCtx(frontScaled).getImageData(0, 0, w, h).data;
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
    const isHead = y < h * 0.22;
    const off = Math.min(8, Math.max(1, Math.floor((lastX - firstX) * 0.08)));
    const lIdx = (y * w + Math.min(w - 1, firstX + off)) * 4;
    const rIdx = (y * w + Math.max(0, lastX - off)) * 4;
    const avgR = (src[lIdx] + src[rIdx]) * 0.5;
    const avgG = (src[lIdx + 1] + src[rIdx + 1]) * 0.5;
    const avgB = (src[lIdx + 2] + src[rIdx + 2]) * 0.5;

    for (let x = firstX; x <= lastX; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] <= 90) continue;
      const mi = (y * w + (w - 1 - x)) * 4;
      const blend = isHead ? 0.94 : 0.45;
      dst.data[i] = Math.round((src[mi] * (1 - blend) + avgR * blend) * 0.95);
      dst.data[i + 1] = Math.round((src[mi + 1] * (1 - blend) + avgG * blend) * 0.95);
      dst.data[i + 2] = Math.round((src[mi + 2] * (1 - blend) + avgB * blend) * 0.95);
      dst.data[i + 3] = 255;
    }
  }
  g.putImageData(dst, 0, 0);
  return out;
}

/** Generates tangent-space Normal Map, Roughness Map, and AO Map mathematically from the albedo atlas */
function synthesizePbrMaps(albedoCanvas: HTMLCanvasElement, mapSize = 512): {
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  aoCanvas: HTMLCanvasElement;
} {
  const s = makeCanvas(mapSize, mapSize);
  getCtx(s).drawImage(albedoCanvas, 0, 0, mapSize, mapSize);
  const src = getCtx(s).getImageData(0, 0, mapSize, mapSize).data;

  const luma = new Float32Array(mapSize * mapSize);
  for (let i = 0; i < mapSize * mapSize; i++) {
    luma[i] = (0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2]) / 255;
  }

  const normalCanvas = makeCanvas(mapSize, mapSize);
  const ng = getCtx(normalCanvas);
  const nImg = ng.createImageData(mapSize, mapSize);

  const roughnessCanvas = makeCanvas(mapSize, mapSize);
  const rg = getCtx(roughnessCanvas);
  const rImg = rg.createImageData(mapSize, mapSize);

  const aoCanvas = makeCanvas(mapSize, mapSize);
  const ag = getCtx(aoCanvas);
  const aImg = ag.createImageData(mapSize, mapSize);

  const strength = 1.6;
  for (let y = 0; y < mapSize; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(mapSize - 1, y + 1);
    for (let x = 0; x < mapSize; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(mapSize - 1, x + 1);

      // Sobel gradients for micro-surface normal map
      const gx =
        -luma[ym * mapSize + xm] +
        luma[ym * mapSize + xp] -
        2 * luma[y * mapSize + xm] +
        2 * luma[y * mapSize + xp] -
        luma[yp * mapSize + xm] +
        luma[yp * mapSize + xp];
      const gy =
        -luma[ym * mapSize + xm] -
        2 * luma[ym * mapSize + x] -
        luma[ym * mapSize + xp] +
        luma[yp * mapSize + xm] +
        2 * luma[yp * mapSize + x] +
        luma[yp * mapSize + xp];

      const nx = -gx * strength;
      const ny = -gy * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const p = (y * mapSize + x) * 4;
      nImg.data[p] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;

      // Roughness: subtle variation from local edge contrast (matte cloth/skin base)
      const edgeMag = Math.min(1, Math.hypot(gx, gy) * 1.5);
      const roughVal = Math.round(Math.max(110, Math.min(245, 195 + edgeMag * 35 - luma[y * mapSize + x] * 25)));
      rImg.data[p] = rImg.data[p + 1] = rImg.data[p + 2] = roughVal;
      rImg.data[p + 3] = 255;

      // Ambient Occlusion: subtle cavity darkening in dark folds
      const aoVal = Math.round(Math.max(165, Math.min(255, 225 + (luma[y * mapSize + x] - 0.35) * 65 - edgeMag * 28)));
      aImg.data[p] = aImg.data[p + 1] = aImg.data[p + 2] = aoVal;
      aImg.data[p + 3] = 255;
    }
  }

  ng.putImageData(nImg, 0, 0);
  rg.putImageData(rImg, 0, 0);
  ag.putImageData(aImg, 0, 0);
  return { normalCanvas, roughnessCanvas, aoCanvas };
}

/** Builds a 4-quadrant Multi-View Texture Atlas (1K/2K/4K) + PBR maps + separate region materials */
export function buildMaterialBundle(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement | null,
  leftCanvas: HTMLCanvasElement | null,
  rightCanvas: HTMLCanvasElement | null,
  resolution: TextureResolution = 2048,
  shadingMode: ShadingMode = 'mtoon'
): MaterialBundle {
  const half = resolution / 2;
  const atlas = makeCanvas(resolution, resolution);
  const g = getCtx(atlas);
  g.imageSmoothingQuality = 'high';

  const prepQuad = (src: HTMLCanvasElement) => {
    const tmp = makeCanvas(half, half);
    getCtx(tmp).drawImage(src, 0, 0, half, half);
    return dilateEdges(tmp, Math.round(half * 0.04));
  };

  const frontQ = prepQuad(frontCanvas);
  const backQ = backCanvas
    ? prepQuad(backCanvas)
    : (() => {
        const tmp = makeCanvas(half, half);
        getCtx(tmp).drawImage(frontCanvas, 0, 0, half, half);
        const synth = dilateEdges(synthesizeCleanBack(tmp), Math.round(half * 0.04));
        const flipped = makeCanvas(half, half);
        const fg = getCtx(flipped);
        fg.translate(half, 0);
        fg.scale(-1, 1);
        fg.drawImage(synth, 0, 0);
        return flipped;
      })();

  const leftQ = leftCanvas ? prepQuad(leftCanvas) : frontQ;
  const rightQ = rightCanvas ? prepQuad(rightCanvas) : leftQ;

  // Note: Canvas Y=0 is top; WebGL flipY=true maps top half of canvas to V in [0.5..1.0]!
  // Top-Left = Front, Top-Right = Back, Bottom-Left = Left Side, Bottom-Right = Right Side
  g.drawImage(frontQ, 0, 0, half, half);
  g.drawImage(backQ, half, 0, half, half);
  g.drawImage(leftQ, 0, half, half, half);
  g.drawImage(rightQ, half, half, half, half);

  const pbrMapSize = Math.min(1024, resolution / 2);
  const { normalCanvas, roughnessCanvas, aoCanvas } = synthesizePbrMaps(atlas, pbrMapSize);

  const makeTex = (c: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(c);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = true;
    t.needsUpdate = true;
    return t;
  };

  const albedoTex = makeTex(atlas, true);
  const normalTex = makeTex(normalCanvas, false);
  const roughnessTex = makeTex(roughnessCanvas, false);
  const aoTex = makeTex(aoCanvas, false);

  const isToon = shadingMode === 'mtoon';

  const makeRegionMat = (
    name: string,
    roughness: number,
    metalness: number,
    normalScale: number
  ): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial({
      name,
      map: albedoTex,
      normalMap: isToon ? null : normalTex,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: isToon ? null : roughnessTex,
      aoMap: isToon ? null : aoTex,
      aoMapIntensity: isToon ? 0 : 0.45,
      roughness: isToon ? Math.min(0.95, roughness + 0.12) : roughness,
      metalness: isToon ? 0 : metalness,
      side: THREE.FrontSide,
    });
    // Store MToon metadata cleanly for native VRM 1.0 VRMC_materials_mtoon export
    mat.userData.mtoon = {
      shadeColorFactor: [0.82, 0.8, 0.84],
      shadingShiftFactor: -0.1,
      shadingToonyFactor: isToon ? 0.85 : 0.45,
      outlineWidthMode: isToon ? 'worldCoordinates' : 'none',
      outlineWidthFactor: isToon ? 0.0022 : 0,
      outlineColorFactor: [0.14, 0.12, 0.16],
    };
    return mat;
  };

  const materialsByRegion: Record<PartRegion, THREE.MeshStandardMaterial> = {
    face: makeRegionMat('M_Head_Face', 0.68, 0.0, 0.25),
    leftEye: makeRegionMat('M_Eye_Left', 0.12, 0.05, 0.05),
    rightEye: makeRegionMat('M_Eye_Right', 0.12, 0.05, 0.05),
    hair: makeRegionMat('M_Hair', 0.48, 0.02, 0.55),
    upperClothing: makeRegionMat('M_Upper_Clothing', 0.86, 0.02, 0.65),
    lowerClothing: makeRegionMat('M_Lower_Clothing', 0.88, 0.02, 0.6),
    shoes: makeRegionMat('M_Shoes', 0.52, 0.08, 0.7),
    skin: makeRegionMat('M_Skin_Hands', 0.62, 0.0, 0.2),
  };

  return {
    albedoCanvas: atlas,
    normalCanvas,
    roughnessCanvas,
    aoCanvas,
    albedoTex,
    normalTex,
    roughnessTex,
    aoTex,
    materialsByRegion,
    resolution,
    shadingMode,
    dispose: () => {
      albedoTex.dispose();
      normalTex.dispose();
      roughnessTex.dispose();
      aoTex.dispose();
      Object.values(materialsByRegion).forEach((m) => m.dispose());
    },
  };
}
