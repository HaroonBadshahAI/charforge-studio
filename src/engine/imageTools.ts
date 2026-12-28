// Pure client-side image processing, vectorization, colour grading, cutout, and VRM sheet analysis
// Zero AI, zero backend, 100% deterministic math in the browser.

export type RGB = [number, number, number];
export type Lab = [number, number, number];

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function getCtx(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not acquire 2D canvas context');
  return ctx;
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode image'))), type);
  });
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(filename, new Blob([text], { type: mime }));
}

export function rgbToHex(c: RGB): string {
  return (
    '#' +
    c
      .map((v) =>
        Math.max(0, Math.min(255, Math.round(v)))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}

export function hexToRgb(h: string): RGB {
  const clean = h.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean;
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ];
}

// Precomputed sRGB -> Linear table for fast CIE Lab conversions
const LIN_TABLE = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
});

const labF = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 0.1379);
const labInvF = (t: number) => (t > 0.2069 ? t * t * t : (t - 0.1379) / 7.787);
const linearToSrgb = (v: number) => {
  const s = v > 0.0031308 ? 1.055 * Math.pow(v, 1 / 2.4) - 0.055 : 12.92 * v;
  return s < 0 ? 0 : s > 1 ? 255 : s * 255;
};

export function rgbToLab(r: number, g: number, b: number): Lab {
  const lr = LIN_TABLE[r & 255];
  const lg = LIN_TABLE[g & 255];
  const lb = LIN_TABLE[b & 255];
  const x = labF((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.9505);
  const y = labF(0.2126 * lr + 0.7152 * lg + 0.0722 * lb);
  const z = labF((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function labToRgb(L: number, a: number, b: number): RGB {
  const y = (L + 16) / 116;
  const x = labInvF(y + a / 500) * 0.9505;
  const z = labInvF(y - b / 200) * 1.089;
  const Y = labInvF(y);
  return [
    linearToSrgb(3.2406 * x - 1.5372 * Y - 0.4986 * z),
    linearToSrgb(-0.9689 * x + 1.8758 * Y + 0.0415 * z),
    linearToSrgb(0.0557 * x - 0.204 * Y + 1.057 * z),
  ];
}

export function scaleSource(
  source: HTMLImageElement | HTMLCanvasElement,
  maxDim: number
): HTMLCanvasElement {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  const k = Math.min(1, maxDim / Math.max(1, sw, sh));
  const c = makeCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
  const g = getCtx(c);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export function loadImageFromUrl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not open this image. Try a PNG or JPG.'));
    img.src = src;
  });
}

export async function loadImageFromFile(file: File): Promise<{ canvas: HTMLCanvasElement; name: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageFromUrl(url);
    const canvas = scaleSource(img, 1800);
    const name = file.name.replace(/\.\w+$/, '').slice(0, 40) || 'character';
    return { canvas, name };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ============================================================================
// 1. PICTURE TO CODE (Lab k-means + region cleanup + border trace + Bézier)
// ============================================================================

export function quantizePalette(
  data: Uint8ClampedArray | number[],
  width: number,
  height: number,
  K: number
): { indices: Uint8Array; palette: RGB[] } {
  const n = width * height;
  const L = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const q = rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    L[i * 3] = q[0];
    L[i * 3 + 1] = q[1];
    L[i * 3 + 2] = q[2];
  }

  const st = Math.max(1, Math.floor(n / 9000));
  const S: number[] = [];
  for (let i = 0; i < n; i += st) S.push(i);

  const C: Lab[] = [[L[0], L[1], L[2]]];
  const D = new Float32Array(S.length).fill(1e9);

  while (C.length < K) {
    const c = C[C.length - 1];
    let m = -1;
    let best = 0;
    for (let j = 0; j < S.length; j++) {
      const i = S[j] * 3;
      const e = (L[i] - c[0]) ** 2 + (L[i + 1] - c[1]) ** 2 + (L[i + 2] - c[2]) ** 2;
      if (e < D[j]) D[j] = e;
      const w = D[j] * (0.6 + (0.4 * ((j * 7919) % 97)) / 97);
      if (w > m) {
        m = w;
        best = j;
      }
    }
    if (m <= 0) break;
    const idx = S[best] * 3;
    C.push([L[idx], L[idx + 1], L[idx + 2]]);
  }

  const near = (i3: number) => {
    let m = 1e9;
    let best = 0;
    for (let k = 0; k < C.length; k++) {
      const c = C[k];
      const e = (L[i3] - c[0]) ** 2 + (L[i3 + 1] - c[1]) ** 2 + (L[i3 + 2] - c[2]) ** 2;
      if (e < m) {
        m = e;
        best = k;
      }
    }
    return best;
  };

  for (let t = 0; t < 9; t++) {
    const sums = C.map(() => [0, 0, 0, 0]);
    for (const j of S) {
      const k = near(j * 3);
      const q = sums[k];
      q[0] += L[j * 3];
      q[1] += L[j * 3 + 1];
      q[2] += L[j * 3 + 2];
      q[3]++;
    }
    sums.forEach((q, k) => {
      if (q[3]) C[k] = [q[0] / q[3], q[1] / q[3], q[2] / q[3]];
    });
  }

  const indices = new Uint8Array(n);
  const sums = C.map(() => [0, 0, 0, 0]);
  for (let i = 0; i < n; i++) {
    const k = (indices[i] = near(i * 3));
    const q = sums[k];
    q[0] += data[i * 4];
    q[1] += data[i * 4 + 1];
    q[2] += data[i * 4 + 2];
    q[3]++;
  }

  return {
    indices,
    palette: sums.map((q) => (q[3] ? [q[0] / q[3], q[1] / q[3], q[2] / q[3]] : [0, 0, 0])),
  };
}

function cleanRegions(I: Uint8Array, w: number, h: number, K: number, minArea: number, votes: number): Uint8Array {
  let J = I.slice();
  for (let r = 0; r < votes; r++) {
    const O = new Uint8Array(J);
    const counts = new Uint8Array(K);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        counts.fill(0);
        let best = J[i];
        let maxC = 0;
        for (let u = -1; u < 2; u++) {
          for (let v = -1; v < 2; v++) {
            const k = J[i + u * w + v];
            if (++counts[k] > maxC) {
              maxC = counts[k];
              best = k;
            }
          }
        }
        if (maxC > 4) O[i] = best;
      }
    }
    J = O;
  }

  const id = new Int32Array(w * h).fill(-1);
  const Q = new Int32Array(w * h);
  let regionId = 0;
  for (let s = 0; s < w * h; s++) {
    if (id[s] >= 0) continue;
    const k = J[s];
    let a = 0;
    let b = 0;
    Q[b++] = s;
    id[s] = regionId;
    let nb = -1;
    while (a < b) {
      const i = Q[a++];
      const x = i % w;
      const neighbors = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of neighbors) {
        if (j < 0 || j >= w * h) continue;
        if (J[j] === k) {
          if (id[j] < 0) {
            id[j] = regionId;
            Q[b++] = j;
          }
        } else if (nb < 0 || id[j] >= 0) {
          nb = J[j];
        }
      }
    }
    if (b < minArea && nb >= 0) {
      for (let q = 0; q < b; q++) J[Q[q]] = nb;
    }
    regionId++;
  }
  return J;
}

function simplifyPolygon(P: [number, number][], tol: number): [number, number][] {
  if (P.length < 5) return P;
  let maxD = 0;
  let far = 0;
  for (let i = 0; i < P.length; i++) {
    const e = (P[i][0] - P[0][0]) ** 2 + (P[i][1] - P[0][1]) ** 2;
    if (e > maxD) {
      maxD = e;
      far = i;
    }
  }
  const run = (a: number, b: number) => {
    const keep = new Uint8Array(b - a + 1);
    keep[0] = keep[b - a] = 1;
    const stack: [number, number][] = [[a, b]];
    while (stack.length) {
      const [u, v] = stack.pop()!;
      const p = P[u];
      const q = P[v % P.length];
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const l = Math.hypot(dx, dy) || 1;
      let m = 0;
      let c = -1;
      for (let i = u + 1; i < v; i++) {
        const e = Math.abs((P[i][0] - p[0]) * dy - (P[i][1] - p[1]) * dx) / l;
        if (e > m) {
          m = e;
          c = i;
        }
      }
      if (m > tol && c >= 0) {
        keep[c - a] = 1;
        stack.push([u, c], [c, v]);
      }
    }
    const out: [number, number][] = [];
    for (let i = a; i < b; i++) if (keep[i - a]) out.push(P[i]);
    return out;
  };
  return [...run(0, far), ...run(far, P.length)];
}

function traceContours(J: Uint8Array, w: number, h: number, tol: number) {
  const id = new Int32Array(w * h).fill(-1);
  const Q = new Int32Array(w * h);
  const out: { k: number; area: number; pts: [number, number][] }[] = [];
  let n = 0;
  for (let s = 0; s < w * h; s++) {
    if (id[s] >= 0) continue;
    const k = J[s];
    let a = 0;
    let b = 0;
    Q[b++] = s;
    id[s] = n;
    while (a < b) {
      const i = Q[a++];
      const x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && id[j] < 0 && J[j] === k) {
          id[j] = n;
          Q[b++] = j;
        }
      }
    }
    const me = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && id[y * w + x] === n;
    let x = s % w;
    let y = (s / w) | 0;
    let dx = 1;
    let dy = 0;
    const x0 = x;
    const y0 = y;
    const P: [number, number][] = [];
    let guard = 0;
    do {
      P.push([x, y]);
      x += dx;
      y += dy;
      const l =
        dx > 0 ? me(x, y - 1) : dx < 0 ? me(x - 1, y) : dy > 0 ? me(x, y) : me(x - 1, y - 1);
      const r =
        dx > 0 ? me(x, y) : dx < 0 ? me(x - 1, y - 1) : dy > 0 ? me(x - 1, y) : me(x, y - 1);
      if (!r) [dx, dy] = [-dy, dx];
      else if (l) [dx, dy] = [dy, -dx];
    } while ((x !== x0 || y !== y0) && guard++ < w * h * 4);

    let area = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      const q = P[(i + 1) % P.length];
      area += p[0] * q[1] - q[0] * p[1];
    }
    out.push({ k, area: Math.abs(area / 2), pts: simplifyPolygon(P, tol) });
    n++;
  }
  return out.sort((a, b) => b.area - a.area);
}

const r1 = (v: number) => +v.toFixed(1);

function polygonToSvgPath(p: [number, number][], w: number, h: number): string {
  const n = p.length;
  if (n < 4) return 'M' + p.map((q) => q.join(' ')).join('L') + 'Z';
  const edge = (q: [number, number]) => q[0] <= 0 || q[1] <= 0 || q[0] >= w || q[1] >= h;
  const mid = (a: [number, number], b: [number, number]): [number, number] => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  const s = mid(p[n - 1], p[0]);
  let d = `M${r1(s[0])} ${r1(s[1])}`;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n];
    const c = p[i];
    const b = p[(i + 1) % n];
    const e = mid(c, b);
    const u = [c[0] - a[0], c[1] - a[1]];
    const v = [b[0] - c[0], b[1] - c[1]];
    const cs = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1);
    if (edge(c) || (cs < 0.15 && Math.min(Math.hypot(u[0], u[1]), Math.hypot(v[0], v[1])) > 3)) {
      d += `L${r1(c[0])} ${r1(c[1])}L${r1(e[0])} ${r1(e[1])}`;
    } else {
      d += `Q${r1(c[0])} ${r1(c[1])} ${r1(e[0])} ${r1(e[1])}`;
    }
  }
  return d + 'Z';
}

export type VectorMode = 'squares' | 'shapes' | 'exact';
export type CodeLang = 'svg' | 'js' | 'python';

export interface VectorResult {
  mode: VectorMode;
  w: number;
  h: number;
  sw?: number;
  shapes?: [string, string, [number, number][]][];
  palette?: string[];
  indices?: Uint8Array;
  rows?: string[];
  dataUrl?: string;
}

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

export function vectorizeCanvas(
  source: HTMLCanvasElement,
  mode: VectorMode,
  detail: number,
  colors: number
): VectorResult {
  const det = Math.max(1, Math.min(10, Math.round(detail)));
  if (mode === 'exact') {
    return {
      mode,
      w: source.width,
      h: source.height,
      dataUrl: source.toDataURL('image/png'),
    };
  }

  const makeSmall = (maxS: number) => {
    const k = maxS / Math.max(source.width, source.height);
    const c = makeCanvas(Math.max(1, Math.round(source.width * k)), Math.max(1, Math.round(source.height * k)));
    const g = getCtx(c);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, c.width, c.height);
    return g.getImageData(0, 0, c.width, c.height);
  };

  if (mode === 'shapes') {
    const s = [110, 170, 240, 320, 420, 540, 700, 900, 1100, 1300][det - 1];
    const d = makeSmall(Math.min(s, Math.max(source.width, source.height) * 1.5));
    const q = quantizePalette(d.data, d.width, d.height, colors);
    const J = cleanRegions(
      q.indices,
      d.width,
      d.height,
      colors,
      [60, 44, 34, 24, 16, 11, 8, 6, 5, 4][det - 1],
      det < 5 ? 2 : det < 7 ? 1 : 0
    );
    const tol = [1.5, 1.3, 1.15, 1.05, 0.95, 0.85, 0.75, 0.7, 0.7, 0.7][det - 1];
    const shapes = traceContours(J, d.width, d.height, tol).map(
      (o): [string, string, [number, number][]] => [
        rgbToHex(q.palette[o.k]),
        polygonToSvgPath(o.pts, d.width, d.height),
        o.pts,
      ]
    );
    return { mode, w: d.width, h: d.height, shapes, sw: det < 6 ? 1.3 : 0.7 };
  }

  const s = [12, 18, 26, 36, 48, 60, 76, 96, 120, 150][det - 1];
  const d = makeSmall(s);
  const q = quantizePalette(d.data, d.width, d.height, Math.min(36, colors));
  const rows = Array.from({ length: d.height }, (_, y) =>
    Array.from(q.indices.subarray(y * d.width, (y + 1) * d.width), (v) => BASE36[v]).join('')
  );
  return {
    mode,
    w: d.width,
    h: d.height,
    palette: q.palette.map(rgbToHex),
    indices: q.indices,
    rows,
  };
}

export function generateVectorCode(r: VectorResult, lang: CodeLang): string {
  if (r.mode === 'exact' && r.dataUrl) {
    if (lang === 'svg') {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r.w} ${r.h}">\n<image width="${r.w}" height="${r.h}" href="${r.dataUrl}"/>\n</svg>`;
    }
    if (lang === 'js') {
      return `const picture = new Image();\npicture.src = "${r.dataUrl}";\ndocument.body.appendChild(picture);\n`;
    }
    return `import base64\ndata = "${r.dataUrl}"\nopen("picture.png", "wb").write(base64.b64decode(data.split(",")[1]))\n`;
  }

  if (r.mode === 'shapes' && r.shapes) {
    const sw = r.sw ?? 1;
    if (lang === 'svg') {
      return (
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r.w} ${r.h}" stroke-width="${sw}" stroke-linejoin="round">\n` +
        r.shapes.map((s) => `<path fill="${s[0]}" stroke="${s[0]}" d="${s[1]}"/>`).join('\n') +
        '\n</svg>'
      );
    }
    if (lang === 'js') {
      return (
        `// ${r.shapes.length} vector shapes\nconst shapes = [\n` +
        r.shapes.map((s) => `  ["${s[0]}", "${s[1]}"]`).join(',\n') +
        `\n];\nconst c = document.body.appendChild(document.createElement("canvas"));\nc.width = ${r.w * 2}; c.height = ${r.h * 2};\nconst g = c.getContext("2d"); g.scale(2, 2); g.lineWidth = ${sw}; g.lineJoin = "round";\nfor (const [colour, line] of shapes) {\n  const p = new Path2D(line);\n  g.fillStyle = g.strokeStyle = colour;\n  g.fill(p); g.stroke(p);\n}\n`
      );
    }
    return (
      `# pip install pillow\nfrom PIL import Image, ImageDraw\nk = 3\nshapes = [\n` +
      r.shapes.map((s) => `  ("${s[0]}", [${s[2].map((p) => `(${p[0]},${p[1]})`).join(',')}])`).join(',\n') +
      `\n]\nim = Image.new("RGB", (${r.w}*k, ${r.h}*k), "white")\nd = ImageDraw.Draw(im)\nfor colour, points in shapes:\n    if len(points) > 2:\n        d.polygon([(x*k, y*k) for x, y in points], fill=colour)\nim.save("picture.png")\n`
    );
  }

  if (r.palette && r.indices && r.rows) {
    if (lang === 'svg') {
      let body = '';
      for (let y = 0; y < r.h; y++) {
        for (let x = 0; x < r.w; ) {
          const v = r.indices[y * r.w + x];
          let e = x + 1;
          while (e < r.w && r.indices[y * r.w + e] === v) e++;
          body += `<rect x="${x}" y="${y}" width="${e - x}" height="1" fill="${r.palette[v]}"/>\n`;
          x = e;
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r.w} ${r.h}" shape-rendering="crispEdges">\n${body}</svg>`;
    }
    if (lang === 'js') {
      return `const palette = ${JSON.stringify(r.palette)};\nconst rows = [\n${r.rows.map((x) => `  "${x}"`).join(',\n')}\n];\nconst size = 10;\nconst c = document.body.appendChild(document.createElement("canvas"));\nc.width = ${r.w} * size; c.height = ${r.h} * size;\nconst g = c.getContext("2d");\nrows.forEach((row, y) => [...row].forEach((ch, x) => {\n  g.fillStyle = palette[parseInt(ch, 36)];\n  g.fillRect(x * size, y * size, size, size);\n}));\n`;
    }
    return `# pip install pillow\nfrom PIL import Image\npalette = ${JSON.stringify(r.palette)}\nrows = [\n${r.rows.map((x) => `  "${x}"`).join(',\n')}\n]\nim = Image.new("RGB", (${r.w}, ${r.h}))\nfor y, row in enumerate(rows):\n    for x, ch in enumerate(row):\n        c = palette[int(ch, 36)]\n        im.putpixel((x, y), tuple(int(c[i:i+2], 16) for i in (1, 3, 5)))\nim.resize((${r.w}*10, ${r.h}*10), 0).save("picture.png")\n`;
  }
  return '';
}

export function drawVectorToCanvas(
  canvas: HTMLCanvasElement,
  r: VectorResult,
  source?: HTMLCanvasElement,
  fromIdx = 0,
  toIdx?: number
): void {
  const g = getCtx(canvas);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (fromIdx === 0) g.clearRect(0, 0, canvas.width, canvas.height);

  if (r.mode === 'exact' && source) {
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, canvas.width, canvas.height);
    return;
  }

  const sx = canvas.width / r.w;
  const sy = canvas.height / r.h;

  if (r.mode === 'shapes' && r.shapes) {
    const end = toIdx ?? r.shapes.length;
    g.setTransform(sx, 0, 0, sy, 0, 0);
    g.lineWidth = r.sw ?? 1.2;
    g.lineJoin = 'round';
    for (let i = fromIdx; i < end; i++) {
      const p = new Path2D(r.shapes[i][1]);
      g.fillStyle = g.strokeStyle = r.shapes[i][0];
      g.fill(p);
      g.stroke(p);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    return;
  }

  if (r.palette && r.indices) {
    const end = toIdx ?? r.w * r.h;
    for (let i = fromIdx; i < end; i++) {
      const x = i % r.w;
      const y = (i / r.w) | 0;
      g.fillStyle = r.palette[r.indices[i]];
      g.fillRect(Math.floor(x * sx), Math.floor(y * sy), Math.ceil(sx + 0.5), Math.ceil(sy + 0.5));
    }
  }
}

export function computeColorMatchScore(a: HTMLCanvasElement, b: HTMLCanvasElement): number {
  const n = 96;
  const sample = (c: HTMLCanvasElement) => {
    const m = makeCanvas(n, n);
    getCtx(m).drawImage(c, 0, 0, n, n);
    return getCtx(m).getImageData(0, 0, n, n).data;
  };
  const p = sample(a);
  const q = sample(b);
  let diff = 0;
  for (let i = 0; i < p.length; i++) if (i % 4 < 3) diff += Math.abs(p[i] - q[i]);
  return 100 * (1 - diff / (n * n * 3) / 255);
}

// ============================================================================
// 2. CODE TO PICTURE (Safe parser — never evals arbitrary JS/Python)
// ============================================================================

export async function renderCodeToCanvas(
  sourceText: string,
  targetSize = 1000
): Promise<{ canvas: HTMLCanvasElement; info: string }> {
  const svgMatch = sourceText.match(/<svg[\s\S]*<\/svg>/i);
  if (svgMatch) {
    let s = svgMatch[0];
    const doc = new DOMParser().parseFromString(s, 'image/svg+xml');
    const v = doc.documentElement;
    if (doc.querySelector('parsererror') || v.nodeName.toLowerCase() !== 'svg') {
      if (!/xmlns=/.test(s)) {
        return renderCodeToCanvas(s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"'), targetSize);
      }
      throw new Error('SVG syntax error: check for an unclosed tag or missing quote.');
    }
    if (!v.getAttribute('xmlns')) v.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const vb = (v.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    let w = vb[2];
    let h = vb[3];
    if (!(w > 0 && h > 0)) {
      w = parseFloat(v.getAttribute('width') || '400') || 400;
      h = parseFloat(v.getAttribute('height') || String(w)) || w;
      v.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }
    const k = targetSize / Math.max(w, h);
    const c = makeCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    v.setAttribute('width', String(c.width));
    v.setAttribute('height', String(c.height));
    const xml = new XMLSerializer().serializeToString(v);
    const img = await loadImageFromUrl('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml));
    getCtx(c).drawImage(img, 0, 0, c.width, c.height);
    const count = v.querySelector('image')
      ? '1 embedded image'
      : `${v.querySelectorAll('path,rect,circle,ellipse,line,polygon,polyline,text').length} shapes`;
    return { canvas: c, info: count };
  }

  const pngMatch = sourceText.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/);
  if (pngMatch) {
    const img = await loadImageFromUrl(pngMatch[0]);
    return { canvas: scaleSource(img, targetSize), info: '1 bitmap image' };
  }

  const palMatch = sourceText.match(/palette\s*=\s*(\[[^\]]*\])/);
  const rowsMatch = sourceText.match(/rows\s*=\s*\[([\s\S]*?)\]/);
  if (palMatch && rowsMatch) {
    const pal = palMatch[1].match(/#[0-9a-f]{6}/gi) || [];
    const rows = (rowsMatch[1].match(/"([0-9a-z]+)"/g) || []).map((s) => s.slice(1, -1));
    if (rows.length && pal.length) {
      const w = rows[0].length;
      const h = rows.length;
      const k = Math.max(1, Math.floor(targetSize / Math.max(w, h)));
      const c = makeCanvas(w * k, h * k);
      const g = getCtx(c);
      rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
          g.fillStyle = pal[parseInt(ch, 36)] || '#000000';
          g.fillRect(x * k, y * k, k, k);
        })
      );
      return { canvas: c, info: `${w * h} squares` };
    }
  }

  const jsShapes = [...sourceText.matchAll(/\["(#[0-9a-f]{3,8})",\s*"([MLQCZHVASTmlqczhvast0-9 .,-]+)"\]/gi)];
  if (jsShapes.length) {
    const w = Number((sourceText.match(/c\.width\s*=\s*(\d+)/) || [])[1]) / 2 || 400;
    const h = Number((sourceText.match(/c\.height\s*=\s*(\d+)/) || [])[1]) / 2 || w;
    const k = targetSize / Math.max(w, h);
    const c = makeCanvas(Math.round(w * k), Math.round(h * k));
    const sw = parseFloat((sourceText.match(/lineWidth\s*=\s*([\d.]+)/) || [])[1]) || 1.3;
    drawVectorToCanvas(c, {
      mode: 'shapes',
      w,
      h,
      sw,
      shapes: jsShapes.map((m) => [m[1], m[2], []]),
    });
    return { canvas: c, info: `${jsShapes.length} JS shapes` };
  }

  const pyShapes = [...sourceText.matchAll(/\("(#[0-9a-f]{6})",\s*\[((?:\(\d+,\d+\),?)+)\]\)/gi)];
  if (pyShapes.length) {
    const zMatch = sourceText.match(/\((\d+)\*k,\s*(\d+)\*k\)/);
    const w = zMatch ? Number(zMatch[1]) : 400;
    const h = zMatch ? Number(zMatch[2]) : 400;
    const k = targetSize / Math.max(w, h);
    const c = makeCanvas(Math.round(w * k), Math.round(h * k));
    const shapes: [string, string, [number, number][]][] = pyShapes.map((m) => [
      m[1],
      'M' + (m[2].match(/\d+,\d+/g) || []).join('L') + 'Z',
      [],
    ]);
    drawVectorToCanvas(c, { mode: 'shapes', w, h, sw: 1.2, shapes });
    return { canvas: c, info: `${pyShapes.length} Python polygons` };
  }

  throw new Error(
    sourceText.trim()
      ? 'Unsupported code format. Paste SVG, or JS/Python generated by Picture to Code.'
      : 'Paste SVG/code or pick an example above.'
  );
}

// ============================================================================
// 3. COLOURS & LIGHTING GRADING
// ============================================================================

export interface PaletteSwatch {
  from: RGB;
  to: RGB | null;
  weight: number;
}

export function extractMainColors(source: HTMLCanvasElement, K = 10): PaletteSwatch[] {
  const s = scaleSource(source, 200);
  const d = getCtx(s).getImageData(0, 0, s.width, s.height);
  const keep: number[] = [];
  for (let i = 0; i < d.data.length; i += 4) {
    if (d.data[i + 3] > 128) keep.push(d.data[i], d.data[i + 1], d.data[i + 2], 255);
  }
  const n = keep.length / 4;
  if (!n) return [];
  const q = quantizePalette(keep, n, 1, K);
  const counts = Array<number>(q.palette.length).fill(0);
  q.indices.forEach((idx) => counts[idx]++);
  return q.palette
    .map((p, i) => ({ from: p, to: null, weight: counts[i] / n }))
    .filter((o) => o.weight > 0.004)
    .sort((a, b) => b.weight - a.weight);
}

const LIGHT_PRESETS: (null | [number, RGB, number, RGB])[] = [
  null,
  [1, [1.08, 0.84, 0.66], 0.92, [255, 150, 70]], // Sunset
  [0.62, [0.62, 0.74, 1.02], 0.7, [70, 90, 170]], // Evening
  [0.42, [0.36, 0.5, 0.92], 0.5, [20, 34, 84]], // Night
];

export function applyColorGrading(
  source: HTMLCanvasElement,
  swatches: PaletteSwatch[],
  lightIdx: number,
  strength: number
): HTMLCanvasElement {
  const c = makeCanvas(source.width, source.height);
  const g = getCtx(c);
  const srcData = getCtx(source).getImageData(0, 0, c.width, c.height);
  const out = g.createImageData(c.width, c.height);
  const d = srcData.data;
  const o = out.data;

  const hasSwaps = swatches.some((s) => s.to !== null);
  const fromLabs = swatches.map((q) => rgbToLab(Math.round(q.from[0]), Math.round(q.from[1]), Math.round(q.from[2])));
  const toLabs = swatches.map((q) =>
    q.to ? rgbToLab(Math.round(q.to[0]), Math.round(q.to[1]), Math.round(q.to[2])) : null
  );
  const preset = LIGHT_PRESETS[lightIdx] ?? null;
  const n = c.width * c.height;

  for (let i = 0; i < n; i++) {
    let r = d[i * 4];
    let gr = d[i * 4 + 1];
    let b = d[i * 4 + 2];

    if (hasSwaps) {
      const v = rgbToLab(r, gr, b);
      let bestD = 1e9;
      let bestJ = 0;
      for (let u = 0; u < fromLabs.length; u++) {
        const e =
          (v[0] - fromLabs[u][0]) ** 2 * 0.35 +
          (v[1] - fromLabs[u][1]) ** 2 +
          (v[2] - fromLabs[u][2]) ** 2;
        if (e < bestD) {
          bestD = e;
          bestJ = u;
        }
      }
      const targetLab = toLabs[bestJ];
      if (targetLab) {
        const a = fromLabs[bestJ];
        const f = Math.exp(-bestD / 650);
        [r, gr, b] = labToRgb(
          v[0] + (targetLab[0] - a[0]) * f,
          v[1] + (targetLab[1] - a[1]) * f,
          v[2] + (targetLab[2] - a[2]) * f
        );
      }
    }

    if (preset) {
      const y = ((i / c.width) | 0) / c.height;
      const m = (r + gr + b) / 3;
      const [sat, mul, bright, tint] = preset;
      const e = 0.75 + 0.35 * y;
      const gradeCh = (ch: number, idx: number) => {
        let x = ((m + (ch - m) * sat) * mul[idx] * bright * (lightIdx === 1 ? 1 : e)) / 255;
        x = x * 0.9 + (tint[idx] / 255) * 0.1 * (1 - y);
        return x * 255;
      };
      r += (gradeCh(r, 0) - r) * strength;
      gr += (gradeCh(gr, 1) - gr) * strength;
      b += (gradeCh(b, 2) - b) * strength;
    }

    o[i * 4] = r;
    o[i * 4 + 1] = gr;
    o[i * 4 + 2] = b;
    o[i * 4 + 3] = d[i * 4 + 3];
  }
  g.putImageData(out, 0, 0);
  return c;
}

// ============================================================================
// 4. VRM CHECK & FRONT/BACK CHARACTER EXTRACTION (with Landmark Detection)
// ============================================================================

export interface CheckItem {
  status: 'ok' | 'warn' | 'fix';
  title: string;
  detail: string;
}

export interface FigureBox {
  id: number;
  n: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface CharacterLandmarks {
  /** Normalized 0..1 coordinates inside the cropped front figure canvas */
  centerX: number;
  headTopY: number;
  chinY: number;
  shoulderY: number;
  armpitY: number;
  hipY: number;
  crotchY: number;
  ankleY: number;
  leftWristX: number;
  leftWristY: number;
  rightWristX: number;
  rightWristY: number;
  leftAnkleX: number;
  rightAnkleX: number;
}

export interface VrmCheckResult {
  readyStatus: 'ready' | 'almost' | 'needs_fix';
  summary: string;
  checks: CheckItem[];
  overlayCanvas: HTMLCanvasElement;
  frontCanvas: HTMLCanvasElement | null;
  backCanvas: HTMLCanvasElement | null;
  landmarks: CharacterLandmarks | null;
}

export const VRM_SHEET_PROMPT = `Draw this same character as a character sheet for 3D modelling.
Two full-body views side by side: exact front on the left, exact back on the right.
Standing straight, arms held 45 degrees away from the body, legs slightly apart, hands open and empty. No bag, nothing in the hands.
Same face, hair, clothes and colours in both views. Eyes open and clearly visible, mouth closed, calm face.
Flat even light, no shadows on the ground.
Plain solid green background (#00FF00), no green on the character.
Whole body visible from hair to shoes, with space around it. Tall, high resolution, clean lines. No text.`;

export function analyzeVrmSheet(source: HTMLCanvasElement): VrmCheckResult {
  const c = scaleSource(source, 1000);
  const w = c.width;
  const h = c.height;
  const g = getCtx(c);
  const D = g.getImageData(0, 0, w, h);
  const d = D.data;
  const up = source.width / w;
  const checks: CheckItem[] = [];
  const add = (status: CheckItem['status'], title: string, detail: string) =>
    checks.push({ status, title, detail });

  // Sample border pixels to infer background color
  const E: number[] = [];
  for (let x = 0; x < w; x += 2) E.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += 2) E.push(y * w, y * w + w - 1);

  const med = (a: number[]) => {
    const copy = a.slice().sort((p, q) => p - q);
    return copy[copy.length >> 1] ?? 0;
  };
  const bg: RGB = [0, 1, 2].map((k) => med(E.map((i) => d[i * 4 + k]))) as RGB;
  const B0 = rgbToLab(bg[0], bg[1], bg[2]);
  const far = (i: number) => {
    const q = rgbToLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    return Math.hypot((q[0] - B0[0]) * 0.6, q[1] - B0[1], q[2] - B0[2]);
  };

  const plain = E.filter((i) => d[i * 4 + 3] < 20 || far(i) < 14).length / E.length;
  const clear = E.filter((i) => d[i * 4 + 3] < 20).length / E.length > 0.6;
  const isGreen = !clear && bg[1] > bg[0] + 60 && bg[1] > bg[2] + 60;
  const M = new Uint8Array(w * h).fill(1);
  const cut = isGreen ? 26 : 17;

  const isBg = (i: number) =>
    d[i * 4 + 3] < 20 ||
    (!clear && (far(i) < cut || (isGreen && d[i * 4 + 1] > Math.max(d[i * 4], d[i * 4 + 2]) + 38)));

  const Q = new Int32Array(w * h);
  let qa = 0;
  let qb = 0;
  for (const i of E) {
    if (M[i] && isBg(i)) {
      M[i] = 0;
      Q[qb++] = i;
    }
  }
  while (qa < qb) {
    const i = Q[qa++];
    const x = i % w;
    for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j >= 0 && j < w * h && M[j] && isBg(j)) {
        M[j] = 0;
        Q[qb++] = j;
      }
    }
  }
  if (isGreen) {
    for (let i = 0; i < w * h; i++) if (M[i] && isBg(i)) M[i] = 0;
  }

  // Connected components to find character figure(s)
  const id = new Int32Array(w * h).fill(-1);
  const comps: FigureBox[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!M[s] || id[s] >= 0) continue;
    qa = qb = 0;
    Q[qb++] = s;
    const cid = comps.length;
    id[s] = cid;
    const o: FigureBox = { id: cid, n: 0, x0: w, x1: 0, y0: h, y1: 0 };
    while (qa < qb) {
      const i = Q[qa++];
      const x = i % w;
      const y = (i / w) | 0;
      o.n++;
      if (x < o.x0) o.x0 = x;
      if (x > o.x1) o.x1 = x;
      if (y < o.y0) o.y0 = y;
      if (y > o.y1) o.y1 = y;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && M[j] && id[j] < 0) {
          id[j] = cid;
          Q[qb++] = j;
        }
      }
    }
    comps.push(o);
  }

  const figures = comps
    .filter((o) => o.n > 0.015 * w * h && o.y1 - o.y0 > 0.3 * h)
    .sort((p, q) => p.x0 - q.x0);
  const extra = comps.filter((o) => !figures.includes(o) && o.n > w * h * 0.0002).length;

  add(
    clear || (isGreen && plain > 0.93) ? 'ok' : plain > 0.8 ? 'warn' : 'fix',
    'Plain background',
    clear
      ? 'Background is already transparent.'
      : isGreen && plain > 0.93
        ? 'Clean green screen detected.'
        : plain > 0.8
          ? 'Plain background (not green). Works, though green screen is cleanest.'
          : 'Background is busy. Use Cut Out first or a plain/green background.'
  );

  add(
    figures.length === 2 ? 'ok' : figures.length === 1 ? 'warn' : 'fix',
    'Front and back views',
    figures.length === 2
      ? 'Two views detected (front left, back right).'
      : figures.length === 1
        ? 'Single view detected. Back texture will be mirrored cleanly from the front.'
        : figures.length
          ? `${figures.length} figures found. Ideally keep 1 front or 2 (front + back) views.`
          : 'No full-body figure found.'
  );

  const busy = !clear && plain <= 0.8;
  const activeFigs = busy ? [] : figures.slice(0, 2);
  if (busy) {
    checks.length = 1;
    add('fix', 'Pose & landmarks', 'Cut out the background first so pose landmarks can be measured.');
  }

  let frontCanvas: HTMLCanvasElement | null = null;
  let backCanvas: HTMLCanvasElement | null = null;
  let landmarks: CharacterLandmarks | null = null;
  const overlayCanvas = makeCanvas(w, h);
  const ov = getCtx(overlayCanvas);

  const f = activeFigs[0];
  if (f) {
    const H = Math.max(1, f.y1 - f.y0);
    const W = Math.max(1, f.x1 - f.x0);
    const realPx = Math.round(H * up);
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && id[y * w + x] === f.id;
    const runs = (y: number) => {
      const r: [number, number][] = [];
      let s = -1;
      for (let x = f.x0; x <= f.x1 + 1; x++) {
        const o = on(x, y);
        if (o && s < 0) s = x;
        if (!o && s >= 0) {
          if (x - s > 0.012 * H) r.push([s, x]);
          s = -1;
        }
      }
      return r;
    };

    add(
      realPx >= 1000 ? 'ok' : realPx >= 500 ? 'warn' : 'fix',
      'Resolution',
      `Character is ${realPx} px tall.` + (realPx >= 1000 ? ' Crisp for 3D textures.' : ' Works, 1000+ px is sharper.')
    );

    const pad = Math.min(f.x0, f.y0, w - 1 - activeFigs[activeFigs.length - 1].x1, h - 1 - f.y1);
    add(
      pad > 0.004 * h ? 'ok' : 'warn',
      'Whole body inside frame',
      pad > 0.004 * h ? 'Nothing is cropped at the edges.' : 'Part of the body touches the image border.'
    );

    // Center spine X
    const mids: number[] = [];
    for (let y = (f.y0 + 0.4 * H) | 0; y < f.y0 + 0.5 * H; y++) {
      const r = runs(y);
      const m =
        r.length === 3
          ? r[1]
          : r.reduce((p, q) => (q[1] - q[0] > p[1] - p[0] ? q : p), [f.x0, f.x1] as [number, number]);
      mids.push((m[0] + m[1]) / 2);
    }
    const X = Math.round(med(mids));

    // Armpit / arm-gap Y
    let arm = -1;
    for (let y = (f.y0 + 0.2 * H) | 0; y < f.y0 + 0.62 * H && arm < 0; y++) {
      let ok = true;
      for (const z of [0, 5, 10, 18]) {
        const r = runs(y + z);
        if (!(r.length >= 3 && r[0][1] < X && r[r.length - 1][0] > X)) ok = false;
      }
      if (ok) arm = y;
    }

    const spread = W / H;
    add(
      arm > 0 && spread > 0.36 ? 'ok' : arm > 0 ? 'warn' : 'warn',
      'Arms separated (A-pose / T-pose)',
      arm > 0
        ? spread > 0.36
          ? 'Both arms are clearly separated for clean rigging.'
          : 'Arms are free but close to the torso.'
        : 'Arms are close to the body — auto-rig will still work, and you can adjust pins in Step 4.'
    );

    // Leg split / crotch Y
    let leg = -1;
    for (let y = (f.y0 + 0.45 * H) | 0; y < f.y1 - 0.1 * H && leg < 0; y++) {
      let ok = true;
      for (const z of [0, 6, 14]) {
        let gap = false;
        for (let x = (X - 0.03 * H) | 0; x < X + 0.03 * H; x++) if (!on(x, y + z)) gap = true;
        if (!gap || runs(y + z).length < 2) ok = false;
      }
      if (ok) leg = y;
    }

    add(
      leg > 0 && leg < f.y0 + 0.72 * H ? 'ok' : 'warn',
      'Legs apart',
      leg > 0 && leg < f.y0 + 0.72 * H
        ? 'Clear gap between the legs for clean leg skinning.'
        : 'Legs are close together or covered by a skirt/dress.'
    );

    // Symmetry check
    let sy = 0;
    let sn = 0;
    for (let y = f.y0; y < f.y1; y += 3) {
      const r = runs(y);
      if (r.length) {
        const l = X - r[0][0];
        const q = r[r.length - 1][1] - X;
        sy += Math.abs(l - q);
        sn += l + q;
      }
    }
    const sym = 1 - sy / Math.max(1, sn);
    add(
      sym > 0.88 ? 'ok' : sym > 0.76 ? 'warn' : 'fix',
      'Front-facing symmetry',
      sym > 0.88 ? 'Straight front-facing pose.' : 'Slightly turned or asymmetrical pose.'
    );

    if (activeFigs.length === 2) {
      const k = activeFigs[1];
      const hd = Math.abs((k.y1 - k.y0) / H - 1);
      const wd = Math.abs((k.x1 - k.x0) / W - 1);
      add(
        hd < 0.05 && wd < 0.12 ? 'ok' : 'warn',
        'Front/back size match',
        hd < 0.05 && wd < 0.12 ? 'Front and back views align closely.' : 'Front and back differ slightly in scale.'
      );
    }

    if (extra > 2) {
      add('warn', 'Extra objects', `${extra} small stray shapes ignored automatically.`);
    }

    // Build clean cutout canvas (transparent background + green spill suppression)
    const cleanFull = makeCanvas(w, h);
    const cz = getCtx(cleanFull);
    const imgOut = cz.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      if (id[i] >= 0 && activeFigs.some((q) => q.id === id[i])) {
        const p = i * 4;
        let G = d[p + 1];
        if (isGreen && !(M[i - 3] && M[i + 3] && M[i - 3 * w] && M[i + 3 * w])) {
          G = Math.min(G, Math.max(d[p], d[p + 2]));
        }
        imgOut.data[p] = d[p];
        imgOut.data[p + 1] = G;
        imgOut.data[p + 2] = d[p + 2];
        imgOut.data[p + 3] = 255;
      }
    }
    cz.putImageData(imgOut, 0, 0);

    // Draw visual landmark overlay
    ov.drawImage(cleanFull, 0, 0);
    ov.strokeStyle = '#ef4444';
    ov.lineWidth = Math.max(2, h / 320);
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ov.beginPath();
      ov.moveTo(x1, y1);
      ov.lineTo(x2, y2);
      ov.stroke();
    };
    line(X, f.y0, X, f.y1);
    if (arm > 0) line(f.x0, arm, f.x1, arm);
    if (leg > 0) line(X - 0.12 * H, leg, X + 0.12 * H, leg);

    // Crop front & back figures with small uniform padding
    const padPx = Math.round(Math.max(8, H * 0.03));
    const cropFig = (box: FigureBox) => {
      const cw = box.x1 - box.x0 + 2 * padPx;
      const ch = box.y1 - box.y0 + 2 * padPx;
      const outC = makeCanvas(cw, ch);
      getCtx(outC).drawImage(cleanFull, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, padPx, padPx, box.x1 - box.x0, box.y1 - box.y0);
      return outC;
    };
    frontCanvas = cropFig(activeFigs[0]);
    if (activeFigs[1]) backCanvas = cropFig(activeFigs[1]);

    // Estimate wrist & ankle positions from silhouette extremities inside cropped frontCanvas
    const fw = frontCanvas.width;
    const fh = frontCanvas.height;
    const normX = (px: number) => (px - f.x0 + padPx) / fw;
    const normY = (py: number) => (py - f.y0 + padPx) / fh;

    // Scan arm region for leftmost and rightmost pixels (wrists/hands)
    let minArmX = X;
    let minArmY = f.y0 + 0.45 * H;
    let maxArmX = X;
    let maxArmY = f.y0 + 0.45 * H;
    const armScanTop = (f.y0 + 0.18 * H) | 0;
    const armScanBot = (f.y0 + 0.62 * H) | 0;
    for (let y = armScanTop; y <= armScanBot; y += 2) {
      const r = runs(y);
      if (!r.length) continue;
      if (r[0][0] < minArmX) {
        minArmX = r[0][0];
        minArmY = y;
      }
      if (r[r.length - 1][1] > maxArmX) {
        maxArmX = r[r.length - 1][1];
        maxArmY = y;
      }
    }

    // Scan lower legs for left/right ankle centers
    const ankleScanY = (f.y0 + 0.88 * H) | 0;
    const ankleRuns = runs(ankleScanY);
    let leftAnklePx = X - 0.08 * H;
    let rightAnklePx = X + 0.08 * H;
    if (ankleRuns.length >= 2) {
      leftAnklePx = (ankleRuns[0][0] + ankleRuns[0][1]) / 2;
      rightAnklePx = (ankleRuns[ankleRuns.length - 1][0] + ankleRuns[ankleRuns.length - 1][1]) / 2;
    }

    const armpitY = arm > 0 ? normY(arm) : normY(f.y0 + 0.27 * H);
    const crotchY = leg > 0 ? normY(leg) : normY(f.y0 + 0.52 * H);

    landmarks = {
      centerX: normX(X),
      headTopY: normY(f.y0 + 0.03 * H),
      chinY: normY(f.y0 + 0.16 * H),
      shoulderY: Math.max(normY(f.y0 + 0.19 * H), armpitY - 0.045),
      armpitY,
      hipY: Math.max(armpitY + 0.14, crotchY - 0.045),
      crotchY,
      ankleY: normY(f.y0 + 0.91 * H),
      leftWristX: normX(minArmX + 0.025 * W),
      leftWristY: normY(minArmY),
      rightWristX: normX(maxArmX - 0.025 * W),
      rightWristY: normY(maxArmY),
      leftAnkleX: normX(leftAnklePx),
      rightAnkleX: normX(rightAnklePx),
    };
  } else {
    ov.drawImage(c, 0, 0);
  }

  const fixCount = checks.filter((x) => x.status === 'fix').length;
  const warnCount = checks.filter((x) => x.status === 'warn').length;
  const readyStatus = fixCount ? 'needs_fix' : warnCount ? 'almost' : 'ready';
  const summary = fixCount
    ? `Needs attention: ${fixCount} item${fixCount > 1 ? 's' : ''} to fix`
    : warnCount
      ? `Ready for 3D (${warnCount} minor tip${warnCount > 1 ? 's' : ''})`
      : 'Perfect — Ready for 3D & VRM!';

  return {
    readyStatus,
    summary,
    checks,
    overlayCanvas,
    frontCanvas,
    backCanvas,
    landmarks,
  };
}

export interface AutoCutoutResult {
  cutoutCanvas: HTMLCanvasElement;
  isBusy: boolean;
  plainScore: number;
  isAlreadyTransparent: boolean;
  message: string;
}

/** Automatically removes plain/green/solid backgrounds from any single character view and flags complex/busy ones */
export function autoRemoveBackground(source: HTMLCanvasElement, tolerance = 20): AutoCutoutResult {
  const c = scaleSource(source, 960);
  const w = c.width;
  const h = c.height;
  const d = getCtx(c).getImageData(0, 0, w, h).data;

  const border: number[] = [];
  for (let x = 0; x < w; x += 2) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += 2) border.push(y * w, y * w + w - 1);

  const transparentRatio = border.filter((i) => d[i * 4 + 3] < 24).length / Math.max(1, border.length);
  if (transparentRatio > 0.65) {
    // Already transparent PNG — crop tightly around opaque pixels
    let x0 = w, x1 = 0, y0 = h, y1 = 0, count = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 30) {
          count++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (count > 50 && x1 > x0 && y1 > y0) {
      const pad = Math.round(Math.max(8, (y1 - y0) * 0.03));
      const out = makeCanvas(x1 - x0 + 2 * pad, y1 - y0 + 2 * pad);
      getCtx(out).drawImage(c, x0, y0, x1 - x0, y1 - y0, pad, pad, x1 - x0, y1 - y0);
      return {
        cutoutCanvas: out,
        isBusy: false,
        plainScore: 1,
        isAlreadyTransparent: true,
        message: 'Transparent background ready.',
      };
    }
    return {
      cutoutCanvas: c,
      isBusy: false,
      plainScore: 1,
      isAlreadyTransparent: true,
      message: 'Transparent background ready.',
    };
  }

  const med = (arr: number[]) => {
    const sorted = arr.slice().sort((a, b) => a - b);
    return sorted[sorted.length >> 1] ?? 0;
  };
  const bg: RGB = [0, 1, 2].map((ch) => med(border.map((i) => d[i * 4 + ch]))) as RGB;
  const bgLab = rgbToLab(bg[0], bg[1], bg[2]);
  const isGreen = bg[1] > bg[0] + 55 && bg[1] > bg[2] + 55;

  const distToBg = (i: number) => {
    const q = rgbToLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    return Math.hypot((q[0] - bgLab[0]) * 0.55, q[1] - bgLab[1], q[2] - bgLab[2]);
  };

  const plainScore = border.filter((i) => distToBg(i) < 16).length / Math.max(1, border.length);
  const isBusy = plainScore < 0.72;
  const cutThresh = isGreen ? Math.max(26, tolerance + 6) : tolerance;

  const mask = new Uint8Array(w * h).fill(1);
  const isBg = (i: number) =>
    d[i * 4 + 3] < 24 ||
    distToBg(i) < cutThresh ||
    (isGreen && d[i * 4 + 1] > Math.max(d[i * 4], d[i * 4 + 2]) + 36);

  const Q = new Int32Array(w * h);
  let qa = 0;
  let qb = 0;
  for (const i of border) {
    if (mask[i] && isBg(i)) {
      mask[i] = 0;
      Q[qb++] = i;
    }
  }
  while (qa < qb) {
    const i = Q[qa++];
    const x = i % w;
    for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j >= 0 && j < w * h && mask[j] && isBg(j)) {
        mask[j] = 0;
        Q[qb++] = j;
      }
    }
  }
  if (isGreen) {
    for (let i = 0; i < w * h; i++) if (mask[i] && isBg(i)) mask[i] = 0;
  }

  // Keep largest foreground component so stray background specks are removed
  const compId = new Int32Array(w * h).fill(-1);
  let bestId = -1;
  let bestCount = 0;
  let bestBox = { x0: w, x1: 0, y0: h, y1: 0 };
  let cid = 0;

  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || compId[s] >= 0) continue;
    qa = qb = 0;
    Q[qb++] = s;
    compId[s] = cid;
    let cnt = 0;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (qa < qb) {
      const i = Q[qa++];
      const x = i % w;
      const y = (i / w) | 0;
      cnt++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && mask[j] && compId[j] < 0) {
          compId[j] = cid;
          Q[qb++] = j;
        }
      }
    }
    if (cnt > bestCount) {
      bestCount = cnt;
      bestId = cid;
      bestBox = { x0, x1, y0, y1 };
    }
    cid++;
  }

  const fullClean = makeCanvas(w, h);
  const fg = getCtx(fullClean);
  const outImg = fg.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    if (bestId >= 0 && compId[i] === bestId) {
      const p = i * 4;
      let G = d[p + 1];
      if (isGreen && !(mask[i - 2] && mask[i + 2] && mask[i - 2 * w] && mask[i + 2 * w])) {
        G = Math.min(G, Math.max(d[p], d[p + 2]));
      }
      outImg.data[p] = d[p];
      outImg.data[p + 1] = G;
      outImg.data[p + 2] = d[p + 2];
      outImg.data[p + 3] = 255;
    }
  }
  fg.putImageData(outImg, 0, 0);

  let cutoutCanvas = fullClean;
  if (bestCount > 50 && bestBox.x1 > bestBox.x0 && bestBox.y1 > bestBox.y0) {
    const bw = bestBox.x1 - bestBox.x0;
    const bh = bestBox.y1 - bestBox.y0;
    const pad = Math.round(Math.max(8, bh * 0.03));
    cutoutCanvas = makeCanvas(bw + 2 * pad, bh + 2 * pad);
    getCtx(cutoutCanvas).drawImage(fullClean, bestBox.x0, bestBox.y0, bw, bh, pad, pad, bw, bh);
  }

  return {
    cutoutCanvas,
    isBusy,
    plainScore,
    isAlreadyTransparent: false,
    message: isBusy
      ? 'Complex background detected — tap "Clean Background" below to tidy the edges.'
      : isGreen
        ? 'Green screen removed automatically.'
        : 'Plain background removed automatically.',
  };
}

