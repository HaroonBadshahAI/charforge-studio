// All 8 Picture Tools from Picture_tools.html cleanly integrated with real browser downloads + "Send to 3D Pipeline"
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Code2,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Palette,
  Play,
  Pause,
  Scissors,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  Video,
} from 'lucide-react';
import {
  analyzeVrmSheet,
  applyColorGrading,
  canvasToBlob,
  type CodeLang,
  computeColorMatchScore,
  downloadBlob,
  downloadText,
  drawVectorToCanvas,
  extractMainColors,
  generateVectorCode,
  getCtx,
  hexToRgb,
  loadImageFromFile,
  makeCanvas,
  type PaletteSwatch,
  renderCodeToCanvas,
  rgbToHex,
  rgbToLab,
  scaleSource,
  vectorizeCanvas,
  type VectorMode,
  type VectorResult,
  VRM_SHEET_PROMPT,
} from '../engine/imageTools';
import { createDemoCharacterSheet, createDemoFlipbookFrames, SVG_EXAMPLES } from '../engine/demoAssets';

export type ToolboxTab = 'code' | 'draw' | 'colours' | 'cutout' | 'flipbook' | 'video' | 'same' | 'vrm';

interface PictureToolboxProps {
  sharedImage: HTMLCanvasElement | null;
  sharedName: string;
  initialTab?: ToolboxTab;
  onImageChange: (canvas: HTMLCanvasElement, name: string) => void;
  onSendToWizard: (canvas: HTMLCanvasElement, name: string) => void;
}

const TABS: { id: ToolboxTab; label: string; icon: React.ReactNode }[] = [
  { id: 'code', label: 'Picture to code', icon: <Code2 size={15} /> },
  { id: 'draw', label: 'Code to picture', icon: <ImageIcon size={15} /> },
  { id: 'colours', label: 'Colours', icon: <Palette size={15} /> },
  { id: 'cutout', label: 'Cut out', icon: <Scissors size={15} /> },
  { id: 'flipbook', label: 'Flipbook', icon: <Film size={15} /> },
  { id: 'video', label: 'Video to sheet', icon: <Video size={15} /> },
  { id: 'same', label: 'Same person?', icon: <Users size={15} /> },
  { id: 'vrm', label: 'VRM check', icon: <ShieldCheck size={15} /> },
];

export const PictureToolbox: React.FC<PictureToolboxProps> = ({
  sharedImage,
  sharedName,
  initialTab = 'code',
  onImageChange,
  onSendToWizard,
}) => {
  const [tab, setTab] = useState<ToolboxTab>(initialTab);
  const [toast, setToast] = useState('');
  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2200);
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Ensure a working picture exists (auto-load demo if user opens Toolbox first)
  const workingImg = sharedImage ?? createDemoCharacterSheet();

  // ---- 1. PICTURE TO CODE ----
  const [vecMode, setVecMode] = useState<VectorMode>('shapes');
  const [vecLang, setVecLang] = useState<CodeLang>('svg');
  const [vecDetail, setVecDetail] = useState(6);
  const [vecColors, setVecColors] = useState(32);
  const [vecRes, setVecRes] = useState<VectorResult | null>(null);
  const [vecCode, setVecCode] = useState('');
  const [vecMatch, setVecMatch] = useState('0%');
  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawnCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (tab !== 'code') return;
    const t = setTimeout(() => {
      const a = origCanvasRef.current;
      const b = drawnCanvasRef.current;
      if (!a || !b) return;
      const s = scaleSource(workingImg, 540);
      a.width = b.width = s.width;
      a.height = b.height = s.height;
      getCtx(a).drawImage(s, 0, 0);
      const r = vectorizeCanvas(workingImg, vecMode, vecDetail, vecColors);
      setVecRes(r);
      drawVectorToCanvas(b, r, workingImg);
      setVecMatch(computeColorMatchScore(a, b).toFixed(1) + '%');
    }, 60);
    return () => clearTimeout(t);
  }, [tab, workingImg, vecMode, vecDetail, vecColors]);

  useEffect(() => {
    if (vecRes) setVecCode(generateVectorCode(vecRes, vecLang));
  }, [vecRes, vecLang]);

  // ---- 2. CODE TO PICTURE ----
  const [drawSrc, setDrawSrc] = useState(SVG_EXAMPLES.Hero);
  const [drawInfo, setDrawInfo] = useState('');
  const [drawErr, setDrawErr] = useState('');
  const [drawSize, setDrawSize] = useState(1000);
  const [drawHist, setDrawHist] = useState<string[]>([]);
  const [drawCanvasData, setDrawCanvasData] = useState<HTMLCanvasElement | null>(null);
  const drawOutRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (tab !== 'draw') return;
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const { canvas, info } = await renderCodeToCanvas(drawSrc, 900);
        if (!alive) return;
        setDrawCanvasData(canvas);
        setDrawInfo(info);
        setDrawErr('');
        const c = drawOutRef.current;
        if (c) {
          c.width = canvas.width;
          c.height = canvas.height;
          getCtx(c).drawImage(canvas, 0, 0);
        }
      } catch (e) {
        if (alive) setDrawErr((e as Error).message);
      }
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [tab, drawSrc]);

  const codeColors = React.useMemo(() => {
    const m: Record<string, number> = {};
    for (const h of drawSrc.replace(/data:image[^"]*/g, '').match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []) {
      const k = h.toLowerCase();
      m[k] = (m[k] || 0) + 1;
    }
    return Object.entries(m)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([h]) => h);
  }, [drawSrc]);

  // ---- 3. COLOURS ----
  const [swatches, setSwatches] = useState<PaletteSwatch[]>([]);
  const [selSwatch, setSelSwatch] = useState(-1);
  const [lightIdx, setLightIdx] = useState(0);
  const [lightStrength, setLightStrength] = useState(80);
  const colCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const colPreviewBase = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (tab !== 'colours') return;
    const s = scaleSource(workingImg, 900);
    colPreviewBase.current = s;
    setSwatches(extractMainColors(workingImg, 10));
    setSelSwatch(-1);
    setLightIdx(0);
  }, [tab, workingImg]);

  useEffect(() => {
    if (tab !== 'colours' || !colPreviewBase.current || !colCanvasRef.current) return;
    const graded = applyColorGrading(colPreviewBase.current, swatches, lightIdx, lightStrength / 100);
    const c = colCanvasRef.current;
    c.width = graded.width;
    c.height = graded.height;
    getCtx(c).drawImage(graded, 0, 0);
  }, [tab, swatches, lightIdx, lightStrength]);

  // ---- 4. CUT OUT ----
  const [cutTool, setCutTool] = useState<'flood' | 'erase' | 'restore'>('flood');
  const [cutTol, setCutTol] = useState(18);
  const [cutBrush, setCutBrush] = useState(36);
  const [cutGreen, setCutGreen] = useState(false);
  const cutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cutStateRef = useRef<{
    w: number;
    h: number;
    d: ImageData;
    L: Float32Array;
    M: Uint8Array;
    undo: Uint8Array[];
    lastPt: [number, number] | null;
  } | null>(null);

  const renderCutCanvas = () => {
    const st = cutStateRef.current;
    const c = cutCanvasRef.current;
    if (!st || !c) return;
    const { w, h, d, M } = st;
    c.width = w;
    c.height = h;
    const g = getCtx(c);
    if (cutGreen) {
      g.fillStyle = '#00c840';
      g.fillRect(0, 0, w, h);
    } else {
      g.clearRect(0, 0, w, h);
    }
    const tmp = makeCanvas(w, h);
    const tg = getCtx(tmp);
    const out = tg.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      let r = d.data[i * 4];
      let gr = d.data[i * 4 + 1];
      const b = d.data[i * 4 + 2];
      const a = M[i];
      if (gr > r + 25 && gr > b + 25 && a < 255) gr = Math.max(r, b);
      out.data[i * 4] = r;
      out.data[i * 4 + 1] = gr;
      out.data[i * 4 + 2] = b;
      out.data[i * 4 + 3] = a;
    }
    tg.putImageData(out, 0, 0);
    g.drawImage(tmp, 0, 0);
  };

  const initCutout = () => {
    const s = scaleSource(workingImg, 900);
    const d = getCtx(s).getImageData(0, 0, s.width, s.height);
    const n = s.width * s.height;
    const L = new Float32Array(n * 3);
    const M = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const q = rgbToLab(d.data[i * 4], d.data[i * 4 + 1], d.data[i * 4 + 2]);
      L[i * 3] = q[0];
      L[i * 3 + 1] = q[1];
      L[i * 3 + 2] = q[2];
      M[i] = d.data[i * 4 + 3];
    }
    cutStateRef.current = { w: s.width, h: s.height, d, L, M, undo: [], lastPt: null };
    renderCutCanvas();
  };

  useEffect(() => {
    if (tab === 'cutout') initCutout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, workingImg]);

  useEffect(() => {
    if (tab === 'cutout') renderCutCanvas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cutGreen]);

  const floodCut = (seeds: number[], tol: number) => {
    const st = cutStateRef.current;
    if (!st) return;
    st.undo.push(st.M.slice());
    if (st.undo.length > 16) st.undo.shift();
    const { L, M, w, h } = st;
    const Q = new Int32Array(w * h);
    const V = new Uint8Array(w * h);
    let a = 0;
    let b = 0;
    const avg = [0, 0, 0];
    seeds.forEach((i) => {
      avg[0] += L[i * 3] / seeds.length;
      avg[1] += L[i * 3 + 1] / seeds.length;
      avg[2] += L[i * 3 + 2] / seeds.length;
      if (!V[i]) {
        V[i] = 1;
        Q[b++] = i;
      }
    });
    const t2 = tol * tol;
    const t3 = (tol * 0.55 + 2) ** 2;
    while (a < b) {
      const i = Q[a++];
      const x = i % w;
      M[i] = 0;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || V[j] || !M[j]) continue;
        const e =
          (L[j * 3] - avg[0]) ** 2 * 0.4 + (L[j * 3 + 1] - avg[1]) ** 2 + (L[j * 3 + 2] - avg[2]) ** 2;
        const f =
          (L[j * 3] - L[i * 3]) ** 2 * 0.5 +
          (L[j * 3 + 1] - L[i * 3 + 1]) ** 2 +
          (L[j * 3 + 2] - L[i * 3 + 2]) ** 2;
        if (e < t2 && f < t3 * 2) {
          V[j] = 1;
          Q[b++] = j;
        }
      }
    }
    renderCutCanvas();
  };

  const applyBrushAt = (x: number, y: number, prev: [number, number] | null) => {
    const st = cutStateRef.current;
    if (!st) return;
    const r = cutBrush / 2;
    const { M, d, w, h } = st;
    const restore = cutTool === 'restore';
    const steps = prev ? Math.ceil(Math.hypot(x - prev[0], y - prev[1]) / Math.max(1, r / 2)) : 1;
    for (let s = 0; s <= steps; s++) {
      const X = prev ? prev[0] + ((x - prev[0]) * s) / steps : x;
      const Y = prev ? prev[1] + ((y - prev[1]) * s) / steps : y;
      for (let j = Math.max(0, (Y - r) | 0); j <= Math.min(h - 1, Y + r); j++) {
        for (let i = Math.max(0, (X - r) | 0); i <= Math.min(w - 1, X + r); i++) {
          if ((i - X) ** 2 + (j - Y) ** 2 <= r * r) {
            M[j * w + i] = restore ? d.data[(j * w + i) * 4 + 3] : 0;
          }
        }
      }
    }
    renderCutCanvas();
  };

  const getCutoutExportCanvas = () => {
    const st = cutStateRef.current;
    if (!st) return workingImg;
    const c = makeCanvas(st.w, st.h);
    const g = getCtx(c);
    if (cutGreen) {
      g.fillStyle = '#00c840';
      g.fillRect(0, 0, st.w, st.h);
    }
    const tmp = makeCanvas(st.w, st.h);
    const tg = getCtx(tmp);
    const out = tg.createImageData(st.w, st.h);
    for (let i = 0; i < st.w * st.h; i++) {
      out.data[i * 4] = st.d.data[i * 4];
      out.data[i * 4 + 1] = st.d.data[i * 4 + 1];
      out.data[i * 4 + 2] = st.d.data[i * 4 + 2];
      out.data[i * 4 + 3] = st.M[i];
    }
    tg.putImageData(out, 0, 0);
    g.drawImage(tmp, 0, 0);
    return c;
  };

  // ---- 5. FLIPBOOK ----
  const [flipFrames, setFlipFrames] = useState<HTMLCanvasElement[]>(() => createDemoFlipbookFrames());
  const [flipPlaying, setFlipPlaying] = useState(true);
  const [flipFps, setFlipFps] = useState(8);
  const [flipPingPong, setFlipPingPong] = useState(false);
  const [flipOnion, setFlipOnion] = useState(false);
  const [flipIdx, setFlipIdx] = useState(0);
  const flipCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (tab !== 'flipbook' || !flipPlaying || flipFrames.length === 0) return;
    const order =
      flipPingPong && flipFrames.length > 2
        ? [...flipFrames.keys(), ...[...flipFrames.keys()].slice(1, -1).reverse()]
        : [...flipFrames.keys()];
    const id = setInterval(() => {
      setFlipIdx((i) => (i + 1) % Math.max(1, order.length));
    }, 1000 / flipFps);
    return () => clearInterval(id);
  }, [tab, flipPlaying, flipFps, flipPingPong, flipFrames]);

  useEffect(() => {
    if (tab !== 'flipbook' || !flipCanvasRef.current || flipFrames.length === 0) return;
    const c = flipCanvasRef.current;
    const order =
      flipPingPong && flipFrames.length > 2
        ? [...flipFrames.keys(), ...[...flipFrames.keys()].slice(1, -1).reverse()]
        : [...flipFrames.keys()];
    const k = order[flipIdx % order.length] ?? 0;
    const curFrame = flipFrames[k];
    c.width = curFrame.width;
    c.height = curFrame.height;
    const g = getCtx(c);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    if (flipOnion && order.length > 1) {
      const prevK = order[(flipIdx - 1 + order.length) % order.length] ?? 0;
      g.globalAlpha = 0.25;
      g.drawImage(flipFrames[prevK], 0, 0, c.width, c.height);
      g.globalAlpha = 1;
    }
    g.drawImage(curFrame, 0, 0, c.width, c.height);
  }, [tab, flipFrames, flipIdx, flipOnion, flipPingPong]);

  // ---- 6. VIDEO TO SHEET ----
  const [vidFrames, setVidFrames] = useState<{ canvas: HTMLCanvasElement; t: number; motion: number }[]>([]);
  const [vidCount, setVidCount] = useState(12);
  const [vidCols, setVidCols] = useState(3);
  const [vidInfo, setVidInfo] = useState('Open any MP4 or WebM video to extract a contact sheet and spot frozen frames.');

  const handleVideoFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    setVidInfo('Reading video frames...');
    try {
      await new Promise<void>((res, rej) => {
        v.onloadeddata = () => res();
        v.onerror = () => rej(new Error('Could not decode this video. Try an MP4/WebM.'));
      });
      const D = v.duration || 1;
      const k = Math.min(1, 420 / Math.max(1, v.videoWidth, v.videoHeight));
      const w = Math.max(1, Math.round(v.videoWidth * k));
      const h = Math.max(1, Math.round(v.videoHeight * k));
      const extracted: { canvas: HTMLCanvasElement; t: number; motion: number }[] = [];

      const seek = (time: number) =>
        new Promise<void>((res) => {
          const timer = setTimeout(res, 1500);
          v.onseeked = () => {
            clearTimeout(timer);
            res();
          };
          v.currentTime = Math.max(0, Math.min(D - 0.02, time));
        });

      for (let i = 0; i < vidCount; i++) {
        const t = (D * (i + 0.5)) / vidCount;
        await seek(t + 0.12);
        const s = makeCanvas(64, 36);
        const sg = getCtx(s);
        sg.drawImage(v, 0, 0, 64, 36);
        const nextD = sg.getImageData(0, 0, 64, 36).data;

        await seek(t);
        const frameC = makeCanvas(w, h);
        getCtx(frameC).drawImage(v, 0, 0, w, h);
        sg.drawImage(v, 0, 0, 64, 36);
        const curD = sg.getImageData(0, 0, 64, 36).data;
        let diff = 0;
        for (let j = 0; j < curD.length; j++) if (j % 4 < 3) diff += Math.abs(curD[j] - nextD[j]);
        extracted.push({ canvas: frameC, t, motion: diff / (64 * 36 * 3) });
      }
      setVidFrames(extracted);
      const stillCount = extracted.filter((x) => x.motion < 0.35).length;
      setVidInfo(
        `${D.toFixed(1)}s video · ${extracted.length} frames extracted` +
          (stillCount ? ` · ${stillCount} almost-still frame(s) flagged.` : ' · Motion detected in every frame.')
      );
    } catch (e) {
      setVidInfo((e as Error).message);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  // ---- 7. SAME PERSON? ----
  const [sameImg2, setSameImg2] = useState<HTMLCanvasElement | null>(null);
  const sameComparison = React.useMemo(() => {
    if (tab !== 'same' || !sameImg2) return null;
    const a = extractMainColors(workingImg, 9);
    const b = extractMainColors(sameImg2, 14);
    let sum = 0;
    let totalW = 0;
    const rows = a.map((o) => {
      const p = rgbToLab(Math.round(o.from[0]), Math.round(o.from[1]), Math.round(o.from[2]));
      let best = 1e9;
      let match = b[0]?.from ?? o.from;
      for (const z of b) {
        const v = rgbToLab(Math.round(z.from[0]), Math.round(z.from[1]), Math.round(z.from[2]));
        const e = Math.hypot((p[0] - v[0]) * 0.6, p[1] - v[1], p[2] - v[2]);
        if (e < best) {
          best = e;
          match = z.from;
        }
      }
      sum += Math.max(0, 1 - best / 40) * o.weight;
      totalW += o.weight;
      return {
        fromHex: rgbToHex(o.from),
        toHex: rgbToHex(match),
        status: best < 9 ? 'Same' : best < 19 ? 'Slightly shifted' : 'Changed',
        bad: best >= 19,
      };
    });
    return { score: Math.round((sum / Math.max(1e-6, totalW)) * 100), rows };
  }, [tab, workingImg, sameImg2]);

  // ---- 8. VRM CHECK (Standalone) ----
  const vrmResult = React.useMemo(() => (tab === 'vrm' ? analyzeVrmSheet(workingImg) : null), [tab, workingImg]);
  const vrmStandaloneRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (tab !== 'vrm' || !vrmResult || !vrmStandaloneRef.current) return;
    const c = vrmStandaloneRef.current;
    c.width = vrmResult.overlayCanvas.width;
    c.height = vrmResult.overlayCanvas.height;
    getCtx(c).drawImage(vrmResult.overlayCanvas, 0, 0);
  }, [tab, vrmResult]);

  return (
    <div className="toolbox-layout">
      <nav className="toolbox-nav" aria-label="Picture Toolbox">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.icon} {t.label}
          </button>
        ))}
        <div className="divider" style={{ margin: '6px 0' }} />
        <label className="btn" htmlFor="toolbox-open-img" style={{ width: '100%' }}>
          <Upload size={15} /> Open Picture
        </label>
        <input
          id="toolbox-open-img"
          type="file"
          accept="image/*"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) {
              const { canvas, name } = await loadImageFromFile(f);
              onImageChange(canvas, name);
              flash('Loaded new working picture');
            }
            e.target.value = '';
          }}
        />
      </nav>

      <div className="stage-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {toast && (
          <div style={{ color: 'var(--ok)', fontWeight: 600, fontSize: 13 }}>{toast}</div>
        )}

        {/* 1. PICTURE TO CODE */}
        {tab === 'code' && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>Picture to code</h2>
              <p className="hint-text">Reads your picture in CIE Lab colour space and writes SVG, JS, or Python code.</p>
            </div>
            <div className="two-col">
              <div className="checker-stage" style={{ minHeight: 260 }}>
                <canvas ref={origCanvasRef} />
              </div>
              <div className="checker-stage" style={{ minHeight: 260 }}>
                <canvas ref={drawnCanvasRef} />
              </div>
            </div>
            <div className="btn-row">
              {(['shapes', 'squares', 'exact'] as VectorMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={vecMode === m ? 'active-pill' : ''}
                  onClick={() => setVecMode(m)}
                >
                  {m[0].toUpperCase() + m.slice(1)}
                </button>
              ))}
              <span className="badge-free" style={{ marginLeft: 'auto' }}>
                Match: {vecMatch}
              </span>
            </div>
            <div className="two-col">
              <label className="control-group">
                <span className="control-label">
                  Detail <b>{vecDetail}</b>
                </span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={vecDetail}
                  disabled={vecMode === 'exact'}
                  onChange={(e) => setVecDetail(parseInt(e.target.value, 10))}
                />
              </label>
              <label className="control-group">
                <span className="control-label">
                  Colours <b>{vecColors}</b>
                </span>
                <input
                  type="range"
                  min={3}
                  max={64}
                  value={vecColors}
                  disabled={vecMode === 'exact'}
                  onChange={(e) => setVecColors(parseInt(e.target.value, 10))}
                />
              </label>
            </div>
            <div className="btn-row" style={{ justifyContent: 'space-between' }}>
              <div className="btn-row">
                {(['svg', 'js', 'python'] as CodeLang[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={vecLang === l ? 'active-pill' : ''}
                    onClick={() => setVecLang(l)}
                  >
                    {l.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  onClick={() => {
                    if (vecRes) setDrawSrc(generateVectorCode(vecRes, 'svg'));
                    setTab('draw');
                  }}
                >
                  Edit in Code to Picture
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(vecCode);
                    flash('Copied code!');
                  }}
                >
                  <Copy size={15} /> Copy
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    downloadText(
                      `${sharedName}${vecLang === 'svg' ? '.svg' : vecLang === 'js' ? '.js' : '.py'}`,
                      vecCode
                    )
                  }
                >
                  <Download size={15} /> Save
                </button>
              </div>
            </div>
            <pre className="code-box" style={{ maxHeight: 260 }}>
              {vecCode.slice(0, 4500)}
              {vecCode.length > 4500 ? '\n… (truncated preview — Copy/Save exports everything)' : ''}
            </pre>
          </>
        )}

        {/* 2. CODE TO PICTURE */}
        {tab === 'draw' && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>Code to picture</h2>
              <p className="hint-text">
                Paste SVG, JS, or Python shapes code. Click any colour swatch to recolour it everywhere, then send to 3D!
              </p>
            </div>
            <div className="btn-row">
              {Object.keys(SVG_EXAMPLES).map((k) => (
                <button key={k} type="button" onClick={() => setDrawSrc(SVG_EXAMPLES[k])}>
                  {k}
                </button>
              ))}
            </div>
            <div className="two-col">
              <div className="control-group">
                <textarea
                  rows={14}
                  value={drawSrc}
                  onChange={(e) => setDrawSrc(e.target.value)}
                  spellCheck={false}
                />
                {drawErr && <p className="error-text">{drawErr}</p>}
              </div>
              <div>
                <div className="checker-stage" style={{ minHeight: 300 }}>
                  <canvas ref={drawOutRef} />
                </div>
                <p className="hint-text" style={{ marginTop: 6 }}>
                  {drawInfo}
                </p>
              </div>
            </div>
            <div className="chips">
              {codeColors.map((hex) => (
                <label key={hex} className="btn chip-btn">
                  <span className="chip-swatch" style={{ background: hex }} />
                  {hex}
                  <input
                    type="color"
                    defaultValue={hex.length === 4 ? '#' + [...hex.slice(1)].map((c) => c + c).join('') : hex}
                    style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDrawHist((h) => [...h.slice(-15), drawSrc]);
                      setDrawSrc((s) => s.replace(new RegExp(hex + '\\b', 'gi'), next));
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="btn-row">
              <select value={drawSize} onChange={(e) => setDrawSize(Number(e.target.value))}>
                <option value={1000}>1000 px</option>
                <option value={2000}>2000 px</option>
                <option value={4000}>4000 px</option>
              </select>
              <button
                type="button"
                disabled={drawHist.length === 0}
                onClick={() => {
                  const prev = drawHist[drawHist.length - 1];
                  setDrawHist((h) => h.slice(0, -1));
                  if (prev) setDrawSrc(prev);
                }}
              >
                Undo colour
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { canvas } = await renderCodeToCanvas(drawSrc, drawSize);
                  downloadBlob('drawing.png', await canvasToBlob(canvas));
                }}
              >
                <Download size={15} /> Save PNG
              </button>
              {drawCanvasData && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => onSendToWizard(drawCanvasData, 'code-character')}
                >
                  Send to 3D Pipeline <ArrowRight size={15} />
                </button>
              )}
            </div>
          </>
        )}

        {/* 3. COLOURS */}
        {tab === 'colours' && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>Colours & Day-to-Night Grading</h2>
              <p className="hint-text">Tap a detected palette swatch to swap it smoothly, or shift lighting.</p>
            </div>
            <div className="checker-stage" style={{ minHeight: 340 }}>
              <canvas ref={colCanvasRef} />
            </div>
            <div className="chips">
              {swatches.map((sw, idx) => {
                const h = rgbToHex(sw.to ?? sw.from);
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`chip-btn ${selSwatch === idx ? 'active-pill' : ''}`}
                    onClick={() => setSelSwatch(idx)}
                  >
                    <span className="chip-swatch" style={{ background: h }} />
                    {h}
                  </button>
                );
              })}
            </div>
            {selSwatch >= 0 && swatches[selSwatch] && (
              <div className="btn-row" style={{ alignItems: 'center' }}>
                <span style={{ fontSize: 13.5 }}>Replace {rgbToHex(swatches[selSwatch].from)} with:</span>
                <input
                  type="color"
                  value={rgbToHex(swatches[selSwatch].to ?? swatches[selSwatch].from)}
                  onChange={(e) => {
                    const rgb = hexToRgb(e.target.value);
                    setSwatches((prev) => prev.map((s, i) => (i === selSwatch ? { ...s, to: rgb } : s)));
                  }}
                />
              </div>
            )}
            <div className="btn-row">
              {['As it is', 'Sunset', 'Evening', 'Night'].map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  className={lightIdx === idx ? 'active-pill' : ''}
                  onClick={() => setLightIdx(idx)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="control-group">
              <span className="control-label">
                Lighting Strength <b>{lightStrength}%</b>
              </span>
              <input
                type="range"
                min={10}
                max={100}
                value={lightStrength}
                onChange={(e) => setLightStrength(parseInt(e.target.value, 10))}
              />
            </label>
            <div className="btn-row">
              <button
                type="button"
                onClick={() => {
                  setSwatches((prev) => prev.map((s) => ({ ...s, to: null })));
                  setLightIdx(0);
                }}
              >
                Reset
              </button>
              <button
                type="button"
                onClick={async () => {
                  const full = applyColorGrading(workingImg, swatches, lightIdx, lightStrength / 100);
                  downloadBlob(`${sharedName}-colours.png`, await canvasToBlob(full));
                }}
              >
                <Download size={15} /> Save PNG
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const full = applyColorGrading(workingImg, swatches, lightIdx, lightStrength / 100);
                  onSendToWizard(full, sharedName);
                }}
              >
                Send to 3D Pipeline <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}

        {/* 4. CUT OUT */}
        {tab === 'cutout' && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>Cut out background</h2>
              <p className="hint-text">Tap the background to flood-remove it, or use Erase / Bring back brushes.</p>
            </div>
            <div className="checker-stage" style={{ minHeight: 380, cursor: 'crosshair' }}>
              <canvas
                ref={cutCanvasRef}
                style={{ touchAction: cutTool === 'flood' ? 'manipulation' : 'none' }}
                onPointerDown={(e) => {
                  const c = cutCanvasRef.current;
                  const st = cutStateRef.current;
                  if (!c || !st) return;
                  const r = c.getBoundingClientRect();
                  const x = Math.max(0, Math.min(c.width - 1, Math.floor(((e.clientX - r.left) / r.width) * c.width)));
                  const y = Math.max(
                    0,
                    Math.min(c.height - 1, Math.floor(((e.clientY - r.top) / r.height) * c.height))
                  );
                  if (cutTool === 'flood') {
                    floodCut([y * st.w + x], cutTol);
                  } else {
                    st.undo.push(st.M.slice());
                    c.setPointerCapture(e.pointerId);
                    st.lastPt = [x, y];
                    applyBrushAt(x, y, null);
                  }
                }}
                onPointerMove={(e) => {
                  const c = cutCanvasRef.current;
                  const st = cutStateRef.current;
                  if (!c || !st || !st.lastPt || cutTool === 'flood') return;
                  const r = c.getBoundingClientRect();
                  const x = Math.max(0, Math.min(c.width - 1, Math.floor(((e.clientX - r.left) / r.width) * c.width)));
                  const y = Math.max(
                    0,
                    Math.min(c.height - 1, Math.floor(((e.clientY - r.top) / r.height) * c.height))
                  );
                  applyBrushAt(x, y, st.lastPt);
                  st.lastPt = [x, y];
                }}
                onPointerUp={() => {
                  if (cutStateRef.current) cutStateRef.current.lastPt = null;
                }}
              />
            </div>
            <div className="btn-row">
              <button
                type="button"
                className={cutTool === 'flood' ? 'active-pill' : ''}
                onClick={() => setCutTool('flood')}
              >
                Tap to remove
              </button>
              <button
                type="button"
                className={cutTool === 'erase' ? 'active-pill' : ''}
                onClick={() => setCutTool('erase')}
              >
                Erase brush
              </button>
              <button
                type="button"
                className={cutTool === 'restore' ? 'active-pill' : ''}
                onClick={() => setCutTool('restore')}
              >
                Bring back
              </button>
              <button
                type="button"
                onClick={() => {
                  const st = cutStateRef.current;
                  if (!st) return;
                  const seeds: number[] = [];
                  for (let x = 0; x < st.w; x += 4) seeds.push(x, (st.h - 1) * st.w + x);
                  for (let y = 0; y < st.h; y += 4) seeds.push(y * st.w, y * st.w + st.w - 1);
                  floodCut(seeds, cutTol + 6);
                }}
              >
                <Sparkles size={15} /> Auto Remove Plain BG
              </button>
            </div>
            <div className="two-col">
              <label className="control-group">
                <span className="control-label">
                  Tolerance <b>{cutTol}</b>
                </span>
                <input type="range" min={4} max={55} value={cutTol} onChange={(e) => setCutTol(Number(e.target.value))} />
              </label>
              <label className="control-group">
                <span className="control-label">
                  Brush size <b>{cutBrush}px</b>
                </span>
                <input
                  type="range"
                  min={6}
                  max={100}
                  value={cutBrush}
                  onChange={(e) => setCutBrush(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="btn-row">
              <button
                type="button"
                onClick={() => {
                  const st = cutStateRef.current;
                  if (st && st.undo.length) {
                    st.M = st.undo.pop()!;
                    renderCutCanvas();
                  }
                }}
              >
                Undo
              </button>
              <button type="button" onClick={initCutout}>
                Reset
              </button>
              <button
                type="button"
                className={cutGreen ? 'active-pill' : ''}
                onClick={() => setCutGreen((g) => !g)}
              >
                Green behind
              </button>
              <button
                type="button"
                onClick={async () => downloadBlob(`${sharedName}-cut.png`, await canvasToBlob(getCutoutExportCanvas()))}
              >
                <Download size={15} /> Save PNG
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => onSendToWizard(getCutoutExportCanvas(), sharedName)}
              >
                Send to 3D Pipeline <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}

        {/* 5. FLIPBOOK */}
        {tab === 'flipbook' && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>Flipbook Animator</h2>
              <p className="hint-text">Play 2D drawings in sequence, check onion-skinning, and export a sprite sheet or video.</p>
            </div>
            <div className="checker-stage" style={{ minHeight: 320 }}>
              <canvas ref={flipCanvasRef} />
            </div>
            <div className="btn-row">
              <button type="button" className="primary" onClick={() => setFlipPlaying((p) => !p)}>
                {flipPlaying ? <Pause size={15} /> : <Play size={15} />} {flipPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                className={flipPingPong ? 'active-pill' : ''}
                onClick={() => setFlipPingPong((v) => !v)}
              >
                Ping-pong
              </button>
              <button
                type="button"
                className={flipOnion ? 'active-pill' : ''}
                onClick={() => setFlipOnion((v) => !v)}
              >
                Onion skin
              </button>
              <label className="btn" htmlFor="flip-add">
                <Upload size={15} /> Add Drawings
              </label>
              <input
                id="flip-add"
                type="file"
                accept="image/*"
                multiple
                onChange={async (e) => {
                  const files = [...(e.target.files || [])].sort((a, b) =>
                    a.name.localeCompare(b.name, undefined, { numeric: true })
                  );
                  const loaded: HTMLCanvasElement[] = [];
                  for (const f of files) {
                    const { canvas } = await loadImageFromFile(f);
                    loaded.push(scaleSource(canvas, 800));
                  }
                  if (loaded.length) {
                    setFlipFrames(loaded);
                    setFlipIdx(0);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={async () => {
                  if (!flipFrames.length) return;
                  const w = flipFrames[0].width;
                  const h = flipFrames[0].height;
                  const cols = Math.ceil(Math.sqrt(flipFrames.length));
                  const rows = Math.ceil(flipFrames.length / cols);
                  const sheet = makeCanvas(w * cols, h * rows);
                  const sg = getCtx(sheet);
                  sg.fillStyle = '#ffffff';
                  sg.fillRect(0, 0, sheet.width, sheet.height);
                  flipFrames.forEach((f, i) => sg.drawImage(f, (i % cols) * w, ((i / cols) | 0) * h));
                  downloadBlob('flipbook-sheet.png', await canvasToBlob(sheet));
                }}
              >
                <Download size={15} /> Save Sheet
              </button>
            </div>
            <label className="control-group">
              <span className="control-label">
                Speed <b>{flipFps} FPS</b>
              </span>
              <input type="range" min={1} max={24} value={flipFps} onChange={(e) => setFlipFps(Number(e.target.value))} />
            </label>
          </>
        )}

        {/* 6. VIDEO TO SHEET */}
        {tab === 'video' && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>Video to Contact Sheet</h2>
              <p className="hint-text">{vidInfo}</p>
            </div>
            <div className="btn-row">
              <label className="btn primary" htmlFor="vid-sheet-up">
                <Upload size={15} /> Open Video (MP4 / WebM)
              </label>
              <input
                id="vid-sheet-up"
                type="file"
                accept="video/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleVideoFile(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={vidFrames.length === 0}
                onClick={async () => {
                  if (!vidFrames.length) return;
                  const w = vidFrames[0].canvas.width;
                  const h = vidFrames[0].canvas.height;
                  const p = 8;
                  const out = makeCanvas(
                    (w + p) * vidCols + p,
                    (h + 26 + p) * Math.ceil(vidFrames.length / vidCols) + p
                  );
                  const g = getCtx(out);
                  g.fillStyle = '#ffffff';
                  g.fillRect(0, 0, out.width, out.height);
                  g.font = '14px sans-serif';
                  vidFrames.forEach((o, i) => {
                    const x = p + (i % vidCols) * (w + p);
                    const y = p + ((i / vidCols) | 0) * (h + 26 + p);
                    g.drawImage(o.canvas, x, y);
                    g.fillStyle = o.motion < 0.35 ? '#dc2626' : '#181715';
                    g.fillText(`${o.t.toFixed(1)}s${o.motion < 0.35 ? ' · still' : ''}`, x + 4, y + h + 18);
                  });
                  downloadBlob('contact-sheet.png', await canvasToBlob(out));
                }}
              >
                <Download size={15} /> Save Sheet PNG
              </button>
            </div>
            <div className="two-col">
              <label className="control-group">
                <span className="control-label">
                  Frames <b>{vidCount}</b>
                </span>
                <input type="range" min={4} max={24} value={vidCount} onChange={(e) => setVidCount(Number(e.target.value))} />
              </label>
              <label className="control-group">
                <span className="control-label">
                  Columns <b>{vidCols}</b>
                </span>
                <input type="range" min={2} max={6} value={vidCols} onChange={(e) => setVidCols(Number(e.target.value))} />
              </label>
            </div>
            {vidFrames.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${vidCols}, minmax(0, 1fr))`, gap: 8 }}>
                {vidFrames.map((f, i) => (
                  <div key={i} style={{ fontSize: 12 }}>
                    <img
                      src={f.canvas.toDataURL()}
                      alt={`Frame ${i + 1}`}
                      style={{ width: '100%', borderRadius: 6, display: 'block' }}
                    />
                    <div style={{ color: f.motion < 0.35 ? 'var(--bad)' : 'var(--muted)', marginTop: 3 }}>
                      {f.t.toFixed(1)}s {f.motion < 0.35 ? '· still' : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* 7. SAME PERSON? */}
        {tab === 'same' && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>Same Person? (Palette Check)</h2>
              <p className="hint-text">Compares main Lab colours of your working character against a second picture.</p>
            </div>
            <div className="btn-row">
              <label className="btn primary" htmlFor="same-up">
                <Upload size={15} /> Open Second Picture
              </label>
              <input
                id="same-up"
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const { canvas } = await loadImageFromFile(f);
                    setSameImg2(canvas);
                  }
                  e.target.value = '';
                }}
              />
            </div>
            {sameComparison && (
              <>
                <strong style={{ fontSize: 18 }}>{sameComparison.score}% of the main colours match</strong>
                <div style={{ display: 'grid', gap: 6 }}>
                  {sameComparison.rows.map((r, idx) => (
                    <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="chip-swatch" style={{ background: r.fromHex, width: 38 }} />
                      <span className="chip-swatch" style={{ background: r.toHex, width: 38 }} />
                      <span style={{ color: r.bad ? 'var(--bad)' : 'var(--ink)', fontSize: 13.5 }}>{r.status}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* 8. VRM CHECK */}
        {tab === 'vrm' && vrmResult && (
          <>
            <div>
              <h2 style={{ margin: 0 }}>VRM Sheet Check</h2>
              <p className="hint-text">{vrmResult.summary}</p>
            </div>
            <div className="checker-stage" style={{ minHeight: 340 }}>
              <canvas ref={vrmStandaloneRef} />
            </div>
            <div className="btn-row">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(VRM_SHEET_PROMPT);
                  flash('Copied character sheet prompt!');
                }}
              >
                <Copy size={15} /> Copy Sheet Prompt
              </button>
              {vrmResult.frontCanvas && (
                <button
                  type="button"
                  onClick={async () =>
                    downloadBlob(`${sharedName}-front.png`, await canvasToBlob(vrmResult.frontCanvas!))
                  }
                >
                  <Download size={15} /> Save Front
                </button>
              )}
              {vrmResult.backCanvas && (
                <button
                  type="button"
                  onClick={async () =>
                    downloadBlob(`${sharedName}-back.png`, await canvasToBlob(vrmResult.backCanvas!))
                  }
                >
                  <Download size={15} /> Save Back
                </button>
              )}
              <button
                type="button"
                className="primary"
                onClick={() => onSendToWizard(workingImg, sharedName)}
              >
                Convert to 3D & VRM <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
