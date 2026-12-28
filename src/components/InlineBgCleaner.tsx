// Focused inline background cleaner shown inside Step 2 when a complex/busy background needs touch-up
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, RotateCcw, Sparkles } from 'lucide-react';
import { getCtx, makeCanvas, rgbToLab, scaleSource } from '../engine/imageTools';

interface InlineBgCleanerProps {
  title: string;
  sourceCanvas: HTMLCanvasElement;
  onApply: (cleanCanvas: HTMLCanvasElement) => void;
  onCancel: () => void;
}

export const InlineBgCleaner: React.FC<InlineBgCleanerProps> = ({
  title,
  sourceCanvas,
  onApply,
  onCancel,
}) => {
  const [tool, setTool] = useState<'flood' | 'erase' | 'restore'>('flood');
  const [tol, setTol] = useState(22);
  const [brush, setBrush] = useState(34);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stRef = useRef<{
    w: number;
    h: number;
    d: ImageData;
    L: Float32Array;
    M: Uint8Array;
    undo: Uint8Array[];
    lastPt: [number, number] | null;
  } | null>(null);

  const renderCanvas = () => {
    const st = stRef.current;
    const c = canvasRef.current;
    if (!st || !c) return;
    c.width = st.w;
    c.height = st.h;
    const g = getCtx(c);
    const out = g.createImageData(st.w, st.h);
    for (let i = 0; i < st.w * st.h; i++) {
      out.data[i * 4] = st.d.data[i * 4];
      out.data[i * 4 + 1] = st.d.data[i * 4 + 1];
      out.data[i * 4 + 2] = st.d.data[i * 4 + 2];
      out.data[i * 4 + 3] = st.M[i];
    }
    g.putImageData(out, 0, 0);
  };

  const init = () => {
    const s = scaleSource(sourceCanvas, 840);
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
    stRef.current = { w: s.width, h: s.height, d, L, M, undo: [], lastPt: null };
    renderCanvas();
  };

  useEffect(() => {
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceCanvas]);

  const floodAt = (seeds: number[], tolerance: number) => {
    const st = stRef.current;
    if (!st) return;
    st.undo.push(st.M.slice());
    if (st.undo.length > 15) st.undo.shift();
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
    const t2 = tolerance * tolerance;
    const t3 = (tolerance * 0.55 + 2) ** 2;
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
    renderCanvas();
  };

  const brushAt = (x: number, y: number, prev: [number, number] | null) => {
    const st = stRef.current;
    if (!st) return;
    const r = brush / 2;
    const { M, d, w, h } = st;
    const restore = tool === 'restore';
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
    renderCanvas();
  };

  const exportCropped = () => {
    const st = stRef.current;
    if (!st) return;
    const { w, h, d, M } = st;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, count = 0;
    const full = makeCanvas(w, h);
    const fg = getCtx(full);
    const out = fg.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const a = M[i];
        out.data[i * 4] = d.data[i * 4];
        out.data[i * 4 + 1] = d.data[i * 4 + 1];
        out.data[i * 4 + 2] = d.data[i * 4 + 2];
        out.data[i * 4 + 3] = a;
        if (a > 30) {
          count++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    fg.putImageData(out, 0, 0);
    if (count > 40 && x1 > x0 && y1 > y0) {
      const pad = Math.round(Math.max(8, (y1 - y0) * 0.03));
      const cropped = makeCanvas(x1 - x0 + 2 * pad, y1 - y0 + 2 * pad);
      getCtx(cropped).drawImage(full, x0, y0, x1 - x0, y1 - y0, pad, pad, x1 - x0, y1 - y0);
      onApply(cropped);
    } else {
      onApply(full);
    }
  };

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return [
      Math.max(0, Math.min(c.width - 1, Math.floor(((e.clientX - r.left) / r.width) * c.width))),
      Math.max(0, Math.min(c.height - 1, Math.floor(((e.clientY - r.top) / r.height) * c.height))),
    ];
  };

  return (
    <div className="workspace-grid">
      <div className="stage-card">
        <div className="checker-stage" style={{ cursor: 'crosshair' }}>
          <canvas
            ref={canvasRef}
            style={{ touchAction: tool === 'flood' ? 'manipulation' : 'none' }}
            onPointerDown={(e) => {
              const st = stRef.current;
              if (!st) return;
              const [x, y] = getPt(e);
              if (tool === 'flood') {
                floodAt([y * st.w + x], tol);
              } else {
                st.undo.push(st.M.slice());
                e.currentTarget.setPointerCapture(e.pointerId);
                st.lastPt = [x, y];
                brushAt(x, y, null);
              }
            }}
            onPointerMove={(e) => {
              const st = stRef.current;
              if (!st || !st.lastPt || tool === 'flood') return;
              const [x, y] = getPt(e);
              brushAt(x, y, st.lastPt);
              st.lastPt = [x, y];
            }}
            onPointerUp={() => {
              if (stRef.current) stRef.current.lastPt = null;
            }}
          />
        </div>
      </div>

      <aside className="panel-card">
        <h2>Clean {title} Background</h2>
        <p className="panel-desc">
          Tap background areas to remove them, or brush away leftover edges.
        </p>

        <div className="btn-row">
          <button type="button" className={tool === 'flood' ? 'active-pill' : ''} onClick={() => setTool('flood')}>
            Tap Remove
          </button>
          <button type="button" className={tool === 'erase' ? 'active-pill' : ''} onClick={() => setTool('erase')}>
            Erase
          </button>
          <button type="button" className={tool === 'restore' ? 'active-pill' : ''} onClick={() => setTool('restore')}>
            Restore
          </button>
        </div>

        <label className="control-group">
          <span className="control-label">
            Tap Sensitivity <b>{tol}</b>
          </span>
          <input type="range" min={5} max={55} value={tol} onChange={(e) => setTol(Number(e.target.value))} />
        </label>

        {tool !== 'flood' && (
          <label className="control-group">
            <span className="control-label">
              Brush Size <b>{brush}px</b>
            </span>
            <input type="range" min={8} max={96} value={brush} onChange={(e) => setBrush(Number(e.target.value))} />
          </label>
        )}

        <div className="btn-row">
          <button
            type="button"
            onClick={() => {
              const st = stRef.current;
              if (!st) return;
              const seeds: number[] = [];
              for (let x = 0; x < st.w; x += 4) seeds.push(x, (st.h - 1) * st.w + x);
              for (let y = 0; y < st.h; y += 4) seeds.push(y * st.w, y * st.w + st.w - 1);
              floodAt(seeds, tol + 6);
            }}
          >
            <Sparkles size={15} /> Auto Border
          </button>
          <button
            type="button"
            onClick={() => {
              const st = stRef.current;
              if (st && st.undo.length) {
                st.M = st.undo.pop()!;
                renderCanvas();
              }
            }}
          >
            Undo
          </button>
          <button type="button" onClick={init}>
            <RotateCcw size={15} /> Reset
          </button>
        </div>

        <div className="divider" />
        <div className="btn-grid-2">
          <button type="button" onClick={onCancel}>
            <ArrowLeft size={15} /> Cancel
          </button>
          <button type="button" className="teal-btn" onClick={exportCropped}>
            <Check size={16} /> Apply Cutout
          </button>
        </div>
      </aside>
    </div>
  );
};
