// Clean, Progressive-Disclosure 5-Step Multi-View 3D Character Wizard
// 1. Multi-View Input (Front, Back, Left, Right or Code) -> 2. Auto Background Removal & Check -> 3. Multi-View 3D Mesh -> 4. Auto Body Rig -> 5. CMU Motion, VRM & Video Export
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Box,
  CheckCircle2,
  Code2,
  Download,
  Film,
  Images,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  analyzeVrmSheet,
  autoRemoveBackground,
  type AutoCutoutResult,
  downloadBlob,
  downloadText,
  loadImageFromFile,
  renderCodeToCanvas,
  type VrmCheckResult,
} from '../engine/imageTools';
import { createDemoMultiViews, SVG_EXAMPLES } from '../engine/demoAssets';
import { generateCharacterMesh, type GeneratedMeshData, type MeshMode } from '../engine/meshGenerator';
import {
  buildRiggedCharacter,
  computeInitialPins,
  type RiggedCharacter,
  type RigPin,
  type VrmBoneName,
} from '../engine/autoRigger';
import { ANIM_PRESETS, type BuiltinAnimId, type BvhClip, exportCmuBvh, parseBvhFile } from '../engine/cmuMotion';
import { exportCharacterAsGlb, exportCharacterAsVrm } from '../engine/vrmExporter';
import { Viewport3D, type Viewport3DHandle, type ViewportBg } from './Viewport3D';
import { RigPinEditor } from './RigPinEditor';
import { InlineBgCleaner } from './InlineBgCleaner';

export type ViewSlotKey = 'front' | 'back' | 'left' | 'right';

export interface MultiViewSet {
  front: HTMLCanvasElement | null;
  back: HTMLCanvasElement | null;
  left: HTMLCanvasElement | null;
  right: HTMLCanvasElement | null;
}

interface GuidedWizardProps {
  views: MultiViewSet;
  characterName: string;
  onViewsChange: (next: MultiViewSet, name?: string) => void;
  onBackToHome: () => void;
}

const STEPS = [
  { id: 1, title: 'Views', sub: 'Front, Back, Sides' },
  { id: 2, title: 'Auto Cutout', sub: 'Clean Background' },
  { id: 3, title: '3D Mesh', sub: 'Multi-View 3D' },
  { id: 4, title: 'Body Rig', sub: '17 VRM Bones' },
  { id: 5, title: 'Animate & Export', sub: 'CMU, VRM & Video' },
];

const SLOT_META: { key: ViewSlotKey; title: string; badge: string; badgeClass: string; tip: string }[] = [
  { key: 'front', title: 'Front View', badge: 'Required', badgeClass: 'req', tip: 'Facing forward, A-pose / T-pose' },
  { key: 'back', title: 'Back View', badge: 'Recommended', badgeClass: 'rec', tip: 'Real back texture (no mirrored face)' },
  { key: 'left', title: 'Left Side', badge: 'Optional', badgeClass: '', tip: 'Carves true 3D side depth profile' },
  { key: 'right', title: 'Right Side', badge: 'Optional', badgeClass: '', tip: 'Refines 3D side thickness' },
];

export const GuidedWizard: React.FC<GuidedWizardProps> = ({
  views,
  characterName,
  onViewsChange,
  onBackToHome,
}) => {
  const [step, setStep] = useState(1);
  const [maxUnlocked, setMaxUnlocked] = useState(1);

  // Step 1: Upload slots vs Code-to-Image
  const [inputMode, setInputMode] = useState<'slots' | 'code'>('slots');
  const [codeText, setCodeText] = useState(SVG_EXAMPLES.Hero);
  const [codeError, setCodeError] = useState('');

  // Step 2: Auto Background Removal per view + optional inline manual cleaner
  const [cutouts, setCutouts] = useState<Partial<Record<ViewSlotKey, AutoCutoutResult>>>({});
  const [cleaningSlot, setCleaningSlot] = useState<ViewSlotKey | null>(null);
  const [vrmAnalysis, setVrmAnalysis] = useState<VrmCheckResult | null>(null);

  // Step 3: 3D Mesh
  const [meshMode, setMeshMode] = useState<MeshMode>('humanoid');
  const [meshDepth, setMeshDepth] = useState(1.0);
  const [meshSmooth, setMeshSmooth] = useState(4);
  const [wireframe, setWireframe] = useState(false);
  const [mirrorFrontOnBack, setMirrorFrontOnBack] = useState(false);
  const [meshData, setMeshData] = useState<GeneratedMeshData | null>(null);

  // Step 4: Auto Body Rig
  const [pins, setPins] = useState<RigPin[]>([]);
  const [mirrorLR, setMirrorLR] = useState(true);
  const [rigView, setRigView] = useState<'pins' | '3d'>('pins');
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [rigged, setRigged] = useState<RiggedCharacter | null>(null);
  const [testArmAngle, setTestArmAngle] = useState(0);
  const [testLegAngle, setTestLegAngle] = useState(0);

  // Step 5: Animations & Export
  const [activeAnim, setActiveAnim] = useState<BuiltinAnimId>('walk');
  const [customBvh, setCustomBvh] = useState<BvhClip | null>(null);
  const [bvhError, setBvhError] = useState('');
  const [playing, setPlaying] = useState(true);
  const [animSpeed, setAnimSpeed] = useState(1.0);
  const [viewportBg, setViewportBg] = useState<ViewportBg>('studio');
  const [turntable, setTurntable] = useState(false);
  const [videoDuration, setVideoDuration] = useState(4);
  const [recordingPct, setRecordingPct] = useState<number | null>(null);
  const [exportMsg, setExportMsg] = useState('');

  const viewportRef = useRef<Viewport3DHandle | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step, cleaningSlot]);

  // Auto-run background removal for every uploaded view whenever views change
  useEffect(() => {
    if (!views.front) {
      setCutouts({});
      setVrmAnalysis(null);
      return;
    }

    const nextCutouts: Partial<Record<ViewSlotKey, AutoCutoutResult>> = {};
    // If user uploaded a single wide combined front+back sheet into Front (with Back empty), auto-split it!
    const sheetCheck = analyzeVrmSheet(views.front);
    if (!views.back && sheetCheck.frontCanvas && sheetCheck.backCanvas) {
      nextCutouts.front = {
        cutoutCanvas: sheetCheck.frontCanvas,
        isBusy: false,
        plainScore: 1,
        isAlreadyTransparent: false,
        message: 'Auto-split Front view from sheet & removed background.',
      };
      nextCutouts.back = {
        cutoutCanvas: sheetCheck.backCanvas,
        isBusy: false,
        plainScore: 1,
        isAlreadyTransparent: false,
        message: 'Auto-split Back view from sheet & removed background.',
      };
      setVrmAnalysis(sheetCheck);
      setPins(computeInitialPins(sheetCheck.landmarks));
    } else {
      for (const k of ['front', 'back', 'left', 'right'] as ViewSlotKey[]) {
        const src = views[k];
        if (src) nextCutouts[k] = autoRemoveBackground(src);
      }
      const frontCut = nextCutouts.front?.cutoutCanvas;
      if (frontCut) {
        const lmCheck = analyzeVrmSheet(frontCut);
        // Update the "Front and back views" check to reflect all separate multi-view slots!
        const hasBack = Boolean(nextCutouts.back);
        const sideCount = (nextCutouts.left ? 1 : 0) + (nextCutouts.right ? 1 : 0);
        lmCheck.checks = lmCheck.checks.map((item) => {
          if (item.title === 'Front and back views') {
            if (hasBack) {
              return {
                status: 'ok',
                title: 'Multi-view reference set',
                detail:
                  sideCount > 0
                    ? `Front + Back + ${sideCount} Side view${sideCount > 1 ? 's' : ''} ready for 3D.`
                    : 'Front and Back views ready for 3D.',
              };
            }
            return {
              status: 'warn',
              title: 'Back view optional',
              detail: 'Only Front uploaded. Clean neutral back will be generated (upload Back for real back art).',
            };
          }
          return item;
        });
        setVrmAnalysis(lmCheck);
        setPins(computeInitialPins(lmCheck.landmarks));
      }
    }

    setCutouts(nextCutouts);
    setMaxUnlocked((prev) => Math.max(prev, 2));
  }, [views]);

  // Generate 3D Mesh whenever Step >= 3 and clean cutouts / options update
  useEffect(() => {
    const frontCut = cutouts.front?.cutoutCanvas;
    if (step < 3 || !frontCut) return;
    const data = generateCharacterMesh(
      frontCut,
      cutouts.back?.cutoutCanvas ?? null,
      vrmAnalysis?.landmarks ?? null,
      {
        mode: meshMode,
        depth: meshDepth,
        smoothness: meshSmooth,
        resolution: 140,
        mirrorFrontIfNoBack: mirrorFrontOnBack,
      },
      cutouts.left?.cutoutCanvas ?? null,
      cutouts.right?.cutoutCanvas ?? null
    );
    setMeshData((prev) => {
      prev?.geometry.dispose();
      return data;
    });
  }, [step, cutouts, vrmAnalysis, meshMode, meshDepth, meshSmooth, mirrorFrontOnBack]);

  // Build Rigged SkinnedMesh when entering Step 4 (3D view) or Step 5
  useEffect(() => {
    if (!meshData || !pins.length) return;
    if ((step === 4 && rigView === '3d') || step === 5) {
      const nextRig = buildRiggedCharacter(
        meshData.geometry,
        meshData.textureCanvas,
        pins,
        meshData.widthMeters,
        meshData.heightMeters
      );
      setRigged((prev) => {
        prev?.texture.dispose();
        return nextRig;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, rigView, meshData]);

  const testPose = useMemo<Partial<Record<VrmBoneName, [number, number, number]>>>(
    () => ({
      leftUpperArm: [0, 0, testArmAngle],
      rightUpperArm: [0, 0, -testArmAngle],
      leftUpperLeg: [-testLegAngle, 0, 0],
      leftLowerLeg: [Math.max(0, testLegAngle * 1.1), 0, 0],
    }),
    [testArmAngle, testLegAngle]
  );

  // Handlers
  const handleSlotUpload = async (slot: ViewSlotKey, file: File) => {
    try {
      setCodeError('');
      const { canvas, name } = await loadImageFromFile(file);
      onViewsChange({ ...views, [slot]: canvas }, slot === 'front' ? name : undefined);
    } catch (e) {
      setCodeError((e as Error).message);
    }
  };

  /** Mobile-friendly multi-image picker: assigns selected photos into Front -> Back -> Left -> Right */
  const handleBatchUpload = async (files: FileList) => {
    const sorted = [...files].slice(0, 4);
    const next = { ...views };
    let firstName = characterName;
    const order: ViewSlotKey[] = ['front', 'back', 'left', 'right'];
    let idx = 0;

    for (const f of sorted) {
      try {
        const { canvas, name } = await loadImageFromFile(f);
        const lower = f.name.toLowerCase();
        let target: ViewSlotKey = order[idx] ?? 'right';
        if (lower.includes('front')) target = 'front';
        else if (lower.includes('back')) target = 'back';
        else if (lower.includes('left')) target = 'left';
        else if (lower.includes('right')) target = 'right';
        else {
          while (idx < order.length && next[order[idx]] && sorted.length < 4) idx++;
          target = order[Math.min(idx, 3)];
        }
        next[target] = canvas;
        if (target === 'front') firstName = name;
        idx++;
      } catch {
        // skip unreadable file
      }
    }
    onViewsChange(next, firstName);
  };

  const handleLoadDemo = () => {
    const demo = createDemoMultiViews();
    onViewsChange({ front: demo.front, back: demo.back, left: demo.left, right: null }, 'demo-hero');
    setMaxUnlocked(5);
    setStep(2);
  };

  const handleRenderCode = async () => {
    try {
      setCodeError('');
      const { canvas } = await renderCodeToCanvas(codeText, 1000);
      onViewsChange({ ...views, front: canvas }, 'code-character');
      setStep(2);
    } catch (e) {
      setCodeError((e as Error).message);
    }
  };

  const handleUploadBvh = async (file: File) => {
    try {
      setBvhError('');
      const clip = parseBvhFile(await file.text(), file.name);
      setCustomBvh(clip);
      setPlaying(true);
    } catch (e) {
      setBvhError((e as Error).message);
    }
  };

  const handleExportVrm = async () => {
    if (!rigged) return;
    setExportMsg('Building .vrm...');
    try {
      const blob = await exportCharacterAsVrm(rigged, characterName);
      downloadBlob(`${characterName || 'character'}.vrm`, blob);
      setExportMsg('Downloaded .vrm!');
    } catch (e) {
      setExportMsg(`Export failed: ${(e as Error).message}`);
    }
    setTimeout(() => setExportMsg(''), 2500);
  };

  const handleExportGlb = async () => {
    if (!rigged) return;
    setExportMsg('Building .glb...');
    try {
      const blob = await exportCharacterAsGlb(rigged);
      downloadBlob(`${characterName || 'character'}.glb`, blob);
      setExportMsg('Downloaded .glb!');
    } catch (e) {
      setExportMsg(`Export failed: ${(e as Error).message}`);
    }
    setTimeout(() => setExportMsg(''), 2500);
  };

  const handleExportBvh = () => {
    if (!rigged) return;
    const preset = ANIM_PRESETS.find((p) => p.id === activeAnim);
    const bvh = exportCmuBvh(activeAnim, rigged.restPositions, (preset?.cycleDuration ?? 2.0) * 2, 30);
    downloadText(`${characterName || 'character'}-${activeAnim}-cmu.bvh`, bvh);
    setExportMsg('Downloaded CMU .bvh!');
    setTimeout(() => setExportMsg(''), 2500);
  };

  const handleRecordVideo = async () => {
    if (!viewportRef.current || recordingPct !== null) return;
    setRecordingPct(0);
    try {
      const { blob, ext } = await viewportRef.current.recordVideo(videoDuration, turntable, setRecordingPct);
      downloadBlob(`${characterName || 'character'}-${customBvh ? customBvh.name : activeAnim}.${ext}`, blob);
      setExportMsg(`Saved 3D video (.${ext})!`);
    } catch (e) {
      setExportMsg((e as Error).message);
    } finally {
      setRecordingPct(null);
      setTimeout(() => setExportMsg(''), 3000);
    }
  };

  const goNext = () => {
    const next = Math.min(5, step + 1);
    setMaxUnlocked((prev) => Math.max(prev, next));
    setStep(next);
  };

  const busySlots = (['front', 'back', 'left', 'right'] as ViewSlotKey[]).filter((k) => cutouts[k]?.isBusy);
  const filledCount = (['front', 'back', 'left', 'right'] as ViewSlotKey[]).filter((k) => Boolean(views[k])).length;

  return (
    <div>
      {/* Top 5-Step Progress Bar (click any unlocked step to jump back/forth) */}
      <nav className="stepper" aria-label="3D Creation Steps">
        {STEPS.map((s) => {
          const state = s.id === step ? 'active' : s.id < step ? 'done' : 'idle';
          const unlocked = s.id <= maxUnlocked || (Boolean(cutouts.front) && s.id <= 5);
          return (
            <button
              key={s.id}
              type="button"
              className="step-btn"
              data-state={state}
              disabled={!unlocked}
              onClick={() => {
                setCleaningSlot(null);
                setStep(s.id);
              }}
            >
              <span className="step-num">{s.id < step ? '✓' : s.id}</span>
              <span className="step-meta">
                <strong>{s.title}</strong>
                <span>{s.sub}</span>
              </span>
            </button>
          );
        })}
      </nav>

      {/* ==================== STEP 1: MULTI-VIEW UPLOAD OR CODE ==================== */}
      {step === 1 && (
        <div className="workspace-grid">
          <div className="stage-card">
            {inputMode === 'slots' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="btn-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 15.5 }}>Character Reference Views</strong>
                    <p className="hint-text">
                      More views = better 3D shape & real back texture. Works on mobile & desktop.
                    </p>
                  </div>
                  <label className="btn primary" htmlFor="batch-multi-upload">
                    <Images size={16} /> Pick Multiple Photos
                  </label>
                  <input
                    id="batch-multi-upload"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      if (e.target.files?.length) handleBatchUpload(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>

                <div className="slot-grid">
                  {SLOT_META.map((slot) => {
                    const canvas = views[slot.key];
                    return (
                      <div key={slot.key} className={`view-slot ${canvas ? 'filled' : ''}`}>
                        <div className="view-slot-header">
                          <span className="view-slot-title">{slot.title}</span>
                          <span className={`slot-tag ${canvas ? 'ok' : slot.badgeClass}`}>
                            {canvas ? '✓ Added' : slot.badge}
                          </span>
                        </div>

                        {canvas ? (
                          <img src={canvas.toDataURL()} alt={slot.title} className="slot-thumb" />
                        ) : (
                          <div style={{ padding: '18px 8px' }}>
                            <Upload size={24} style={{ color: 'var(--muted)', marginBottom: 6 }} />
                            <p className="hint-text">{slot.tip}</p>
                          </div>
                        )}

                        <div className="btn-row" style={{ width: '100%' }}>
                          <label
                            className={`btn ${!canvas && slot.key === 'front' ? 'primary' : ''}`}
                            htmlFor={`slot-up-${slot.key}`}
                            style={{ flex: 1, minHeight: 36, fontSize: 13 }}
                          >
                            <Upload size={14} /> {canvas ? 'Replace' : `Upload ${slot.title.split(' ')[0]}`}
                          </label>
                          <input
                            id={`slot-up-${slot.key}`}
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleSlotUpload(slot.key, f);
                              e.target.value = '';
                            }}
                          />
                          {canvas && (
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Remove ${slot.title}`}
                              onClick={() => onViewsChange({ ...views, [slot.key]: null })}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {codeError && <p className="error-text">{codeError}</p>}
              </div>
            ) : (
              <div className="control-group">
                <div className="btn-row">
                  {Object.keys(SVG_EXAMPLES).map((k) => (
                    <button key={k} type="button" onClick={() => setCodeText(SVG_EXAMPLES[k])}>
                      {k} SVG
                    </button>
                  ))}
                </div>
                <textarea
                  rows={15}
                  value={codeText}
                  onChange={(e) => setCodeText(e.target.value)}
                  spellCheck={false}
                  aria-label="Code to convert to character image"
                />
                {codeError && <p className="error-text">{codeError}</p>}
                <button type="button" className="primary" onClick={handleRenderCode}>
                  Convert Code to Front View & Continue <ArrowRight size={16} />
                </button>
              </div>
            )}
          </div>

          <aside className="panel-card">
            <h2>1. Add Character Views</h2>
            <p className="panel-desc">
              Upload at least a <strong>Front</strong> view. Adding <strong>Back</strong> + <strong>Side</strong> views
              gives a real back texture and true 3D depth.
            </p>

            <div className="btn-grid-2">
              <button
                type="button"
                className={inputMode === 'slots' ? 'active-pill' : ''}
                onClick={() => setInputMode('slots')}
              >
                <Images size={15} /> Photo Slots
              </button>
              <button
                type="button"
                className={inputMode === 'code' ? 'active-pill' : ''}
                onClick={() => setInputMode('code')}
              >
                <Code2 size={15} /> Code to Image
              </button>
            </div>

            <button type="button" className="teal-btn" onClick={handleLoadDemo}>
              <Sparkles size={16} /> Try Demo (Front + Back + Side)
            </button>

            <div className="divider" />
            <div className="btn-grid-2">
              <button type="button" onClick={onBackToHome}>
                <ArrowLeft size={15} /> Home
              </button>
              <button type="button" className="primary" disabled={!views.front} onClick={goNext}>
                Auto Cutout <ArrowRight size={15} />
              </button>
            </div>
            {filledCount > 0 && (
              <p className="hint-text" style={{ textAlign: 'center' }}>
                {filledCount} reference view{filledCount > 1 ? 's' : ''} ready
              </p>
            )}
          </aside>
        </div>
      )}

      {/* ==================== STEP 2: AUTO BACKGROUND REMOVAL FIRST ==================== */}
      {step === 2 && cleaningSlot && views[cleaningSlot] && (
        <InlineBgCleaner
          title={SLOT_META.find((s) => s.key === cleaningSlot)?.title ?? 'View'}
          sourceCanvas={views[cleaningSlot]!}
          onCancel={() => setCleaningSlot(null)}
          onApply={(cleanCanvas) => {
            setCutouts((prev) => ({
              ...prev,
              [cleaningSlot]: {
                cutoutCanvas: cleanCanvas,
                isBusy: false,
                plainScore: 1,
                isAlreadyTransparent: true,
                message: 'Manually cleaned & ready.',
              },
            }));
            if (cleaningSlot === 'front') {
              const check = analyzeVrmSheet(cleanCanvas);
              setVrmAnalysis(check);
              setPins(computeInitialPins(check.landmarks));
            }
            setCleaningSlot(null);
          }}
        />
      )}

      {step === 2 && !cleaningSlot && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="slot-grid">
              {SLOT_META.filter((s) => Boolean(cutouts[s.key])).map((slot) => {
                const res = cutouts[slot.key]!;
                return (
                  <div key={slot.key} className="view-slot filled" style={{ borderColor: res.isBusy ? 'var(--brand-coral)' : 'var(--brand-teal)' }}>
                    <div className="view-slot-header">
                      <span className="view-slot-title">{slot.title}</span>
                      <span className={`slot-tag ${res.isBusy ? 'req' : 'ok'}`}>
                        {res.isBusy ? 'Complex BG' : '✓ Clean'}
                      </span>
                    </div>
                    <img src={res.cutoutCanvas.toDataURL()} alt={`${slot.title} cutout`} className="slot-thumb" style={{ height: 180 }} />
                    <p className="hint-text">{res.message}</p>
                    <button
                      type="button"
                      className={res.isBusy ? 'accent' : ''}
                      style={{ width: '100%', minHeight: 36, fontSize: 13 }}
                      onClick={() => setCleaningSlot(slot.key)}
                    >
                      <Scissors size={14} /> {res.isBusy ? 'Clean Complex Background' : 'Touch Up Edges'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <aside className="panel-card">
            <h2>2. Auto Background Cutout</h2>
            <p className="panel-desc">
              Backgrounds were removed automatically so your 3D mesh has clean silhouettes.
            </p>

            {busySlots.length > 0 ? (
              <div className="alert-banner bad">
                <AlertTriangle size={18} style={{ flex: 'none', color: 'var(--bad)' }} />
                <div>
                  <strong>Complex background detected</strong> on{' '}
                  {busySlots.map((k) => k[0].toUpperCase() + k.slice(1)).join(', ')}. Tap{' '}
                  <strong>Clean Complex Background</strong> on that card to brush it clean before 3D!
                </div>
              </div>
            ) : (
              <div className="alert-banner ok">
                <CheckCircle2 size={18} style={{ flex: 'none', color: 'var(--ok)' }} />
                <div>
                  <strong>All views look clean!</strong> You’re ready to generate the 3D mesh.
                </div>
              </div>
            )}

            {!cutouts.back && (
              <div className="alert-banner warn">
                <AlertTriangle size={18} style={{ flex: 'none', color: 'var(--warn)' }} />
                <div>
                  No <strong>Back View</strong> uploaded — we’ll generate a clean solid-shaded back (no copied face).
                  Go Back to add a Back photo anytime.
                </div>
              </div>
            )}

            {vrmAnalysis && (
              <details className="adv-box">
                <summary>View Pose & Landmark Check ({vrmAnalysis.checks.length})</summary>
                <ul className="check-list">
                  {vrmAnalysis.checks.map((chk, idx) => (
                    <li key={idx} className="check-item">
                      {chk.status === 'ok' ? (
                        <CheckCircle2 size={16} className="status-ok" />
                      ) : (
                        <AlertTriangle size={16} className="status-warn" />
                      )}
                      <div>
                        <strong>{chk.title}</strong>
                        <p>{chk.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <div className="divider" />
            <div className="btn-grid-2">
              <button type="button" onClick={() => setStep(1)}>
                <ArrowLeft size={15} /> Back
              </button>
              <button type="button" className="primary" disabled={!cutouts.front} onClick={goNext}>
                Generate 3D Mesh <ArrowRight size={15} />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== STEP 3: MULTI-VIEW 3D MESH ==================== */}
      {step === 3 && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            <Viewport3D
              staticGeometry={meshData?.geometry ?? null}
              staticTextureCanvas={meshData?.textureCanvas ?? null}
              wireframe={wireframe}
              background={viewportBg}
              hudText={
                meshData
                  ? `${meshData.vertexCount.toLocaleString()} verts · ${
                      meshData.usedSideViews ? 'Multi-View Side Depth' : 'EDT Depth'
                    } · ${meshData.usedBackView ? 'Real Back Texture' : 'Clean Back'}`
                  : 'Building 3D mesh...'
              }
            />
          </div>

          <aside className="panel-card">
            <h2>3. 3D Mesh</h2>
            <p className="panel-desc">
              {meshData?.usedSideViews
                ? 'Side view silhouette was used to carve true front-to-back 3D depth.'
                : 'Built in pure code from your cutouts. Orbit 360° to inspect front & back.'}
            </p>

            <div className="btn-grid-2">
              <button
                type="button"
                className={meshMode === 'inflate' ? 'active-pill' : ''}
                onClick={() => setMeshMode('inflate')}
              >
                <Box size={15} /> Silhouette 3D
              </button>
              <button
                type="button"
                className={meshMode === 'humanoid' ? 'active-pill' : ''}
                onClick={() => setMeshMode('humanoid')}
              >
                <UserCheck size={15} /> Humanoid Base
              </button>
            </div>

            <label className="control-group">
              <span className="control-label">
                3D Depth <b>{meshDepth.toFixed(2)}×</b>
              </span>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.05}
                value={meshDepth}
                onChange={(e) => setMeshDepth(parseFloat(e.target.value))}
              />
            </label>

            <details className="adv-box">
              <summary>Fine-Tune Mesh Options</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {meshMode === 'inflate' && (
                  <label className="control-group">
                    <span className="control-label">
                      Smoothness <b>{meshSmooth}</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={1}
                      value={meshSmooth}
                      onChange={(e) => setMeshSmooth(parseInt(e.target.value, 10))}
                    />
                  </label>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                  <input type="checkbox" checked={wireframe} onChange={(e) => setWireframe(e.target.checked)} />
                  Show wireframe
                </label>
                {!cutouts.back && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={mirrorFrontOnBack}
                      onChange={(e) => setMirrorFrontOnBack(e.target.checked)}
                    />
                    Mirror front image onto back
                  </label>
                )}
              </div>
            </details>

            <div className="divider" />
            <div className="btn-grid-2">
              <button type="button" onClick={() => setStep(2)}>
                <ArrowLeft size={15} /> Back
              </button>
              <button type="button" className="primary" disabled={!meshData} onClick={goNext}>
                Auto Body Rig <ArrowRight size={15} />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== STEP 4: AUTO BODY RIG ==================== */}
      {step === 4 && cutouts.front && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            {rigView === 'pins' ? (
              <RigPinEditor
                frontCanvas={cutouts.front.cutoutCanvas}
                pins={pins}
                mirrorLR={mirrorLR}
                onChange={setPins}
              />
            ) : (
              <Viewport3D
                rigged={rigged}
                showSkeleton={showSkeleton}
                testPose={testPose}
                playing={false}
                background={viewportBg}
                hudText="17-bone VRM Humanoid Rig"
              />
            )}
          </div>

          <aside className="panel-card">
            <h2>4. Auto Body Rig</h2>
            <p className="panel-desc">
              {rigView === 'pins'
                ? 'Drag any joint pin to fine-tune placement, then preview the 3D rig.'
                : 'Skin weights computed. Test limb movement or continue to animations.'}
            </p>

            <div className="btn-grid-2">
              <button
                type="button"
                className={rigView === 'pins' ? 'active-pill' : ''}
                onClick={() => setRigView('pins')}
              >
                1. Place Pins
              </button>
              <button
                type="button"
                className={rigView === '3d' ? 'active-pill' : ''}
                onClick={() => setRigView('3d')}
              >
                2. Test 3D Rig
              </button>
            </div>

            {rigView === 'pins' ? (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={mirrorLR} onChange={(e) => setMirrorLR(e.target.checked)} />
                  Mirror Left / Right pins
                </label>
                <button
                  type="button"
                  onClick={() => setPins(computeInitialPins(vrmAnalysis?.landmarks ?? null))}
                >
                  <RotateCcw size={15} /> Reset Auto Pins
                </button>
                <button type="button" className="teal-btn" onClick={() => setRigView('3d')}>
                  Build Rig & Test in 3D
                </button>
              </>
            ) : (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={showSkeleton} onChange={(e) => setShowSkeleton(e.target.checked)} />
                  Show skeleton overlay
                </label>
                <label className="control-group">
                  <span className="control-label">
                    Raise Arms <b>{Math.round((testArmAngle * 180) / Math.PI)}°</b>
                  </span>
                  <input
                    type="range"
                    min={-0.8}
                    max={1.2}
                    step={0.05}
                    value={testArmAngle}
                    onChange={(e) => setTestArmAngle(parseFloat(e.target.value))}
                  />
                </label>
                <label className="control-group">
                  <span className="control-label">
                    Lift Leg <b>{Math.round((testLegAngle * 180) / Math.PI)}°</b>
                  </span>
                  <input
                    type="range"
                    min={-0.5}
                    max={1.1}
                    step={0.05}
                    value={testLegAngle}
                    onChange={(e) => setTestLegAngle(parseFloat(e.target.value))}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setTestArmAngle(0);
                    setTestLegAngle(0);
                  }}
                >
                  <RotateCcw size={15} /> Reset Pose
                </button>
              </>
            )}

            <div className="divider" />
            <div className="btn-grid-2">
              <button type="button" onClick={() => setStep(3)}>
                <ArrowLeft size={15} /> Back
              </button>
              <button type="button" className="primary" onClick={goNext}>
                Animate & Export <ArrowRight size={15} />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== STEP 5: CMU ANIMATIONS, VRM & VIDEO EXPORT ==================== */}
      {step === 5 && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            <Viewport3D
              ref={viewportRef}
              rigged={rigged}
              showSkeleton={showSkeleton}
              activeAnim={customBvh ? null : activeAnim}
              customBvh={customBvh}
              playing={playing}
              speed={animSpeed}
              background={viewportBg}
              turntable={turntable}
              hudText={
                customBvh
                  ? `CMU BVH: ${customBvh.name} (${customBvh.frameCount} frames)`
                  : `Motion: ${ANIM_PRESETS.find((a) => a.id === activeAnim)?.label}`
              }
            />
          </div>

          <aside className="panel-card">
            <h2>5. Animate & Export</h2>
            <p className="panel-desc">Pick a motion or upload a CMU <code>.bvh</code>, then export.</p>

            <div className="btn-grid-4">
              {ANIM_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={!customBvh && activeAnim === preset.id ? 'active-pill' : ''}
                  onClick={() => {
                    setCustomBvh(null);
                    setActiveAnim(preset.id);
                    setPlaying(true);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="btn-row">
              <button type="button" onClick={() => setPlaying((p) => !p)}>
                {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? 'Pause' : 'Play'}
              </button>
              <label className="btn" htmlFor="bvh-upload">
                <Upload size={15} /> Upload CMU .BVH
              </label>
              <input
                id="bvh-upload"
                type="file"
                accept=".bvh,text/plain"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadBvh(f);
                  e.target.value = '';
                }}
              />
            </div>
            {bvhError && <p className="error-text">{bvhError}</p>}

            <details className="adv-box">
              <summary>Stage, Speed & Video Options</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="control-group">
                  <span className="control-label">
                    Speed <b>{animSpeed.toFixed(1)}×</b>
                  </span>
                  <input
                    type="range"
                    min={0.2}
                    max={2.2}
                    step={0.1}
                    value={animSpeed}
                    onChange={(e) => setAnimSpeed(parseFloat(e.target.value))}
                  />
                </label>

                <div className="control-group">
                  <span className="control-label">Background</span>
                  <div className="btn-row">
                    {(['studio', 'light', 'dark', 'green'] as ViewportBg[]).map((bg) => (
                      <button
                        key={bg}
                        type="button"
                        className={viewportBg === bg ? 'active-pill' : ''}
                        style={{ flex: 1, padding: '6px 8px', fontSize: 12 }}
                        onClick={() => setViewportBg(bg)}
                      >
                        {bg === 'green' ? 'Green' : bg[0].toUpperCase() + bg.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="control-group">
                  <span className="control-label">
                    Video Length <b>{videoDuration}s</b>
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={10}
                    step={1}
                    value={videoDuration}
                    onChange={(e) => setVideoDuration(parseInt(e.target.value, 10))}
                  />
                </label>

                <div className="btn-row" style={{ gap: 14 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={turntable} onChange={(e) => setTurntable(e.target.checked)} />
                    360° Turntable
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={showSkeleton} onChange={(e) => setShowSkeleton(e.target.checked)} />
                    Show Bones
                  </label>
                </div>
              </div>
            </details>

            <div className="divider" />

            <button
              type="button"
              className="accent"
              disabled={recordingPct !== null}
              onClick={handleRecordVideo}
            >
              <Film size={16} />
              {recordingPct !== null ? `Recording 3D Video ${recordingPct}%...` : 'Export 3D Video (.webm / .mp4)'}
            </button>

            <div className="btn-grid-2">
              <button type="button" className="primary" onClick={handleExportVrm}>
                <Download size={15} /> Export .VRM
              </button>
              <button type="button" className="teal-btn" onClick={handleExportGlb}>
                <Download size={15} /> Export .GLB
              </button>
            </div>
            <button type="button" onClick={handleExportBvh}>
              <Download size={15} /> Export CMU Motion (.BVH)
            </button>

            {exportMsg && (
              <p className="hint-text" style={{ color: 'var(--ok)', fontWeight: 600 }}>
                {exportMsg}
              </p>
            )}

            <button type="button" onClick={() => setStep(4)}>
              <ArrowLeft size={15} /> Back to Rig
            </button>
          </aside>
        </div>
      )}
    </div>
  );
};
