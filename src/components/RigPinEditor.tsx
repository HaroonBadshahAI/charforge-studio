// Click-and-drag 2D Joint Pin Editor (Mixamo / Mesh2Motion style) with L/R Mirroring
import React, { useEffect, useRef, useState } from 'react';
import { BONE_SEGMENTS, type RigPin, type VrmBoneName } from '../engine/autoRigger';

interface RigPinEditorProps {
  frontCanvas: HTMLCanvasElement;
  pins: RigPin[];
  mirrorLR: boolean;
  onChange: (nextPins: RigPin[]) => void;
}

export const RigPinEditor: React.FC<RigPinEditorProps> = ({ frontCanvas, pins, mirrorLR, onChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [draggingId, setDraggingId] = useState<VrmBoneName | null>(null);
  const [hoveredId, setHoveredId] = useState<VrmBoneName | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const maxH = 500;
    const scale = Math.min(1, maxH / Math.max(1, frontCanvas.height));
    c.width = Math.round(frontCanvas.width * scale);
    c.height = Math.round(frontCanvas.height * scale);
    const g = c.getContext('2d');
    if (!g) return;

    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(frontCanvas, 0, 0, c.width, c.height);

    const byId = new Map<VrmBoneName, RigPin>();
    pins.forEach((p) => byId.set(p.id, p));

    // Draw skeleton segments
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(24, 23, 21, 0.82)';
    for (const [a, b] of BONE_SEGMENTS) {
      const pa = byId.get(a);
      const pb = byId.get(b);
      if (!pa || !pb) continue;
      g.beginPath();
      g.moveTo(pa.x * c.width, pa.y * c.height);
      g.lineTo(pb.x * c.width, pb.y * c.height);
      g.stroke();
    }

    g.lineWidth = 1.6;
    g.strokeStyle = '#f5b800';
    for (const [a, b] of BONE_SEGMENTS) {
      const pa = byId.get(a);
      const pb = byId.get(b);
      if (!pa || !pb) continue;
      g.beginPath();
      g.moveTo(pa.x * c.width, pa.y * c.height);
      g.lineTo(pb.x * c.width, pb.y * c.height);
      g.stroke();
    }

    // Draw interactive pins
    for (const p of pins) {
      const px = p.x * c.width;
      const py = p.y * c.height;
      const active = p.id === draggingId || p.id === hoveredId;
      const rad = active ? 9 : 7;

      g.beginPath();
      g.arc(px, py, rad + 2, 0, Math.PI * 2);
      g.fillStyle = '#181715';
      g.fill();

      g.beginPath();
      g.arc(px, py, rad, 0, Math.PI * 2);
      g.fillStyle = p.color;
      g.fill();

      if (active) {
        g.font = '600 12px Inter, system-ui, sans-serif';
        const w = g.measureText(p.label).width + 12;
        g.fillStyle = 'rgba(24, 23, 21, 0.9)';
        g.beginPath();
        g.roundRect(px + 12, py - 12, w, 22, 6);
        g.fill();
        g.fillStyle = '#ffffff';
        g.fillText(p.label, px + 18, py + 3);
      }
    }
  }, [frontCanvas, pins, draggingId, hoveredId]);

  const getNormPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const x = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const findNearestPin = (x: number, y: number): RigPin | null => {
    let best: RigPin | null = null;
    let bestD = 0.055;
    for (const p of pins) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getNormPos(e);
    const hit = findNearestPin(pos.x, pos.y);
    if (!hit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingId(hit.id);
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getNormPos(e);
    if (!draggingId) {
      const hit = findNearestPin(pos.x, pos.y);
      setHoveredId(hit ? hit.id : null);
      return;
    }

    const hips = pins.find((p) => p.id === 'hips');
    const axisX = hips ? hips.x : 0.5;
    const dragged = pins.find((p) => p.id === draggingId);
    const mirrorId = mirrorLR && dragged?.mirrorOf ? dragged.mirrorOf : null;

    const next = pins.map((p) => {
      if (p.id === draggingId) return { ...p, x: pos.x, y: pos.y };
      if (mirrorId && p.id === mirrorId) {
        return {
          ...p,
          x: Math.max(0.02, Math.min(0.98, axisX + (axisX - pos.x))),
          y: pos.y,
        };
      }
      return p;
    });
    onChange(next);
  };

  const handleUp = () => setDraggingId(null);

  return (
    <div className="checker-stage" style={{ cursor: draggingId ? 'grabbing' : hoveredId ? 'grab' : 'default' }}>
      <canvas
        ref={canvasRef}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        style={{ touchAction: 'none' }}
        aria-label="Interactive joint pin editor"
      />
    </div>
  );
};
