// Production 5-Step Guided Multi-View 3D Character Studio
// 1. Multi-View Input -> 2. Auto Cutout & Alignment -> 3. Volumetric 3D & Materials ->
// 4. 61-Bone Rig, Face, Lip-Sync, Physics & Validation -> 5. Motions, Video, GLB, Native VRM 1.0 & VRMA Export

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Code2,
  Download,
  Film,
  Images,
  Mic,
  MicOff,
  Pause,
  Play,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  XCircle,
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
import {
  buildVolumetricCharacter,
  QUALITY_PRESETS,
  type QualityPreset,
  type VolumetricCharacterModel,
} from '../engine/volumetricMesh';
import {
  buildMaterialBundle,
  type ShadingMode,
  type TextureResolution,
} from '../engine/materialEngine';
import {
  buildProductionRiggedCharacter,
  type ProductionRiggedCharacter,
} from '../engine/humanoidRig';
import {
  AudioLipSyncEngine,
  DEFAULT_SPRING_SETTINGS,
  type ExpressionWeights,
  type SpringBoneSettings,
  type VrmExpressionName,
} from '../engine/facialEngine';
import {
  type BvhMotionClip,
  exportProductionCmuBvh,
  MOTION_PRESETS,
  type MotionId,
  parseProductionBvh,
} from '../engine/animationEngine';
import {
  DEFAULT_VRM_META,
  exportNativeVrm1,
  exportProductionGlb,
  exportVrmaAnimation,
  type GlbExportPreset,
  type VrmLicenseMeta,
} from '../engine/exporters';
import {
  type ModelValidationReport,
  validateProductionCharacter,
} from '../engine/modelValidator';
import {
  type CameraAngle,
  type RenderDisplayMode,
  Viewport3D,
  type Viewport3DHandle,
  type ViewportBg,
} from './Viewport3D';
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
  { id: 2, title: 'Auto Cutout', sub: 'Clean & Validate' },
  { id: 3, title: '3D & Materials', sub: 'Volumetric Mesh' },
  { id: 4, title: 'Rig, Face & Physics', sub: '61 Bones + Morphs' },
  { id: 5, title: 'Animate & Export', sub: 'GLB, VRM 1.0, Video' },
];

const SLOT_META: { key: ViewSlotKey; title: string; badge: string; badgeClass: string; tip: string }[] = [
  { key: 'front', title: 'Front View', badge: 'Required', badgeClass: 'req', tip: 'Facing forward, A-pose / T-pose' },
  { key: 'back', title: 'Back View', badge: 'Recommended', badgeClass: 'rec', tip: 'Real back texture (no mirrored face)' },
  { key: 'left', title: 'Left Side', badge: 'Optional', badgeClass: '', tip: 'Carves true 3D side depth profile' },
  { key: 'right', title: 'Right Side', badge: 'Optional', badgeClass: '', tip: 'Refines 3D side thickness' },
];

const FACE_SLIDERS: { key: VrmExpressionName; label: string }[] = [
  { key: 'happy', label: 'Happy' },
  { key: 'angry', label: 'Angry' },
  { key: 'sad', label: 'Sad' },
  { key: 'surprised', label: 'Surprised' },
  { key: 'blink', label: 'Blink' },
  { key: 'aa', label: 'Mouth Aa' },
  { key: 'oh', label: 'Mouth Oh' },
  { key: 'lookLeft', label: 'Look Left' },
  { key: 'lookRight', label: 'Look Right' },
];

export const GuidedWizard: React.FC<GuidedWizardProps> = ({
  views,
  characterName,
  onViewsChange,
  onBackToHome,
}) => {
  const [step, setStep] = useState(1);
  const [maxUnlocked, setMaxUnlocked] = useState(1);

  // Step 1
  const [inputMode, setInputMode] = useState<'slots' | 'code'>('slots');
  const [codeText, setCodeText] = useState(SVG_EXAMPLES.Hero);
  const [codeError, setCodeError] = useState('');

  // Step 2
  const [cutouts, setCutouts] = useState<Partial<Record<ViewSlotKey, AutoCutoutResult>>>({});
  const [cleaningSlot, setCleaningSlot] = useState<ViewSlotKey | null>(null);
  const [vrmAnalysis, setVrmAnalysis] = useState<VrmCheckResult | null>(null);

  // Step 3: Volumetric 3D & Materials
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>('standard');
  const [shadingMode, setShadingMode] = useState<ShadingMode>('mtoon');
  const [texResolution, setTexResolution] = useState<TextureResolution>(2048);
  const [depthScale, setDepthScale] = useState(1.0);
  const [displayMode, setDisplayMode] = useState<RenderDisplayMode>('textured');
  const [volModel, setVolModel] = useState<VolumetricCharacterModel | null>(null);
  const [rig, setRig] = useState<ProductionRiggedCharacter | null>(null);

  // Step 4: Rig, Facial Morphs, Lip-Sync, Physics & Validation
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [expressions, setExpressions] = useState<ExpressionWeights>({});
  const [springSettings, setSpringSettings] = useState<SpringBoneSettings>(DEFAULT_SPRING_SETTINGS);
  const [lipSyncActive, setLipSyncActive] = useState<'off' | 'mic' | 'file'>('off');
  const lipSyncRef = useRef<AudioLipSyncEngine | null>(null);

  // Step 5: Animations, Video & Export
  const [activeMotion, setActiveMotion] = useState<MotionId>('walk');
  const [customBvh, setCustomBvh] = useState<BvhMotionClip | null>(null);
  const [bvhError, setBvhError] = useState('');
  const [playing, setPlaying] = useState(true);
  const [animSpeed, setAnimSpeed] = useState(1.0);
  const [viewportBg, setViewportBg] = useState<ViewportBg>('studio');
  const [turntable, setTurntable] = useState(false);
  const [videoDuration, setVideoDuration] = useState(4);
  const [videoRes, setVideoRes] = useState<'720p' | '1080p'>('1080p');
  const [videoAspect, setVideoAspect] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [videoFps, setVideoFps] = useState<24 | 30 | 60>(30);
  const [recordingPct, setRecordingPct] = useState<number | null>(null);
  const [glbPreset, setGlbPreset] = useState<GlbExportPreset>('animated');
  const [vrmMeta, setVrmMeta] = useState<VrmLicenseMeta>({ ...DEFAULT_VRM_META, name: characterName });
  const [exportMsg, setExportMsg] = useState('');

  const viewportRef = useRef<Viewport3DHandle | null>(null);

  useEffect(() => {
    setVrmMeta((m) => ({ ...m, name: characterName || 'CharForge Character' }));
  }, [characterName]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step, cleaningSlot]);

  useEffect(() => {
    return () => {
      lipSyncRef.current?.stop();
    };
  }, []);

  // Step 2: Automatic background removal for all views
  useEffect(() => {
    if (!views.front) {
      setCutouts({});
      setVrmAnalysis(null);
      return;
    }

    const nextCutouts: Partial<Record<ViewSlotKey, AutoCutoutResult>> = {};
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
    } else {
      for (const k of ['front', 'back', 'left', 'right'] as ViewSlotKey[]) {
        const src = views[k];
        if (src) nextCutouts[k] = autoRemoveBackground(src);
      }
      const frontCut = nextCutouts.front?.cutoutCanvas;
      if (frontCut) {
        const lmCheck = analyzeVrmSheet(frontCut);
        const hasBack = Boolean(nextCutouts.back);
        const sideCount = (nextCutouts.left ? 1 : 0) + (nextCutouts.right ? 1 : 0);
        lmCheck.checks = lmCheck.checks.map((item) => {
          if (item.title === 'Front and back views') {
            return hasBack
              ? {
                  status: 'ok',
                  title: 'Multi-view reference set',
                  detail:
                    sideCount > 0
                      ? `Front + Back + ${sideCount} Side view${sideCount > 1 ? 's' : ''} ready.`
                      : 'Front and Back views ready.',
                }
              : {
                  status: 'warn',
                  title: 'Back view optional',
                  detail: 'Only Front uploaded. Clean neutral back will be generated.',
                };
          }
          return item;
        });
        setVrmAnalysis(lmCheck);
      }
    }

    setCutouts(nextCutouts);
    setMaxUnlocked((prev) => Math.max(prev, 2));
  }, [views]);

  // Step 3+: Rebuild true volumetric 3D character + 61-bone rig + PBR/MToon materials
  useEffect(() => {
    const frontCut = cutouts.front?.cutoutCanvas;
    if (step < 3 || !frontCut) return;

    const model = buildVolumetricCharacter(frontCut, vrmAnalysis?.landmarks ?? null, {
      preset: qualityPreset,
      depthScale,
      leftCanvas: cutouts.left?.cutoutCanvas ?? null,
      rightCanvas: cutouts.right?.cutoutCanvas ?? null,
      hasBackView: Boolean(cutouts.back),
    });
    const matBundle = buildMaterialBundle(
      frontCut,
      cutouts.back?.cutoutCanvas ?? null,
      cutouts.left?.cutoutCanvas ?? null,
      cutouts.right?.cutoutCanvas ?? null,
      texResolution,
      shadingMode
    );
    const builtRig = buildProductionRiggedCharacter(model, matBundle);

    setVolModel((prev) => {
      prev?.parts.forEach((p) => p.geometry.dispose());
      return model;
    });
    setRig((prev) => {
      prev?.dispose();
      return builtRig;
    });
  }, [step, cutouts, vrmAnalysis, qualityPreset, depthScale, texResolution, shadingMode]);

  // Real numerical validation report (computed directly from the active rig)
  const validationReport = useMemo<ModelValidationReport | null>(() => {
    if (!rig) return null;
    return validateProductionCharacter(rig);
  }, [rig]);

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
        next[target] = canvas;
        if (target === 'front') firstName = name;
        idx++;
      } catch {
        // ignore unreadable file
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
      const { canvas } = await renderCodeToCanvas(codeText, 1024);
      onViewsChange({ ...views, front: canvas }, 'code-character');
      setStep(2);
    } catch (e) {
      setCodeError((e as Error).message);
    }
  };

  const toggleMicLipSync = async () => {
    if (lipSyncActive !== 'off') {
      lipSyncRef.current?.stop();
      setLipSyncActive('off');
      return;
    }
    try {
      if (!lipSyncRef.current) lipSyncRef.current = new AudioLipSyncEngine();
      await lipSyncRef.current.startFromMicrophone();
      setLipSyncActive('mic');
    } catch (e) {
      setExportMsg(`Mic unavailable: ${(e as Error).message}`);
    }
  };

  const handleAudioFileLipSync = async (file: File) => {
    try {
      if (!lipSyncRef.current) lipSyncRef.current = new AudioLipSyncEngine();
      await lipSyncRef.current.startFromFile(file);
      setLipSyncActive('file');
    } catch (e) {
      setExportMsg(`Audio failed: ${(e as Error).message}`);
    }
  };

  const handleExportGlb = async () => {
    if (!rig) return;
    setExportMsg('Building validated GLB...');
    try {
      const { blob } = await exportProductionGlb(rig, glbPreset, ['idle', 'walk', 'run', 'jump', 'dance']);
      downloadBlob(`${characterName || 'character'}-${glbPreset}.glb`, blob);
      setExportMsg(`Downloaded ${glbPreset} .GLB!`);
    } catch (e) {
      setExportMsg(`GLB failed: ${(e as Error).message}`);
    }
    setTimeout(() => setExportMsg(''), 3000);
  };

  const handleExportVrm1 = async () => {
    if (!rig) return;
    setExportMsg('Building Native VRM 1.0...');
    try {
      const { blob } = await exportNativeVrm1(rig, vrmMeta, springSettings);
      downloadBlob(`${characterName || 'character'}-vrm1.vrm`, blob);
      setExportMsg('Downloaded Native VRM 1.0 (.vrm)!');
    } catch (e) {
      setExportMsg(`VRM 1.0 failed: ${(e as Error).message}`);
    }
    setTimeout(() => setExportMsg(''), 3000);
  };

  const handleExportVrma = async () => {
    if (!rig) return;
    setExportMsg('Building VRM Animation (.vrma)...');
    try {
      const { blob } = await exportVrmaAnimation(rig, activeMotion);
      downloadBlob(`${characterName || 'character'}-${activeMotion}.vrma`, blob);
      setExportMsg('Downloaded .VRMA!');
    } catch (e) {
      setExportMsg(`VRMA failed: ${(e as Error).message}`);
    }
    setTimeout(() => setExportMsg(''), 3000);
  };

  const handleExportBvh = () => {
    if (!rig) return;
    const bvh = exportProductionCmuBvh(rig, activeMotion, 30);
    downloadText(`${characterName || 'character'}-${activeMotion}-cmu.bvh`, bvh);
    setExportMsg('Downloaded CMU .BVH!');
    setTimeout(() => setExportMsg(''), 3000);
  };

  const handleRecordVideo = async () => {
    if (!viewportRef.current || recordingPct !== null) return;
    setRecordingPct(0);
    const dims: Record<'720p' | '1080p', Record<'16:9' | '9:16' | '1:1', [number, number]>> = {
      '720p': { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] },
      '1080p': { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] },
    };
    const [w, h] = dims[videoRes][videoAspect];
    try {
      const { blob, ext } = await viewportRef.current.recordVideo(
        { durationSec: videoDuration, fps: videoFps, width: w, height: h, turntable },
        setRecordingPct
      );
      downloadBlob(`${characterName || 'character'}-${activeMotion}-${videoRes}.${ext}`, blob);
      setExportMsg(`Exported ${videoRes} ${videoFps}fps video (.${ext})!`);
    } catch (e) {
      setExportMsg((e as Error).message);
    } finally {
      setRecordingPct(null);
      setTimeout(() => setExportMsg(''), 3500);
    }
  };

  const handleScreenshot = async () => {
    if (!viewportRef.current) return;
    try {
      const blob = await viewportRef.current.captureScreenshot(true);
      downloadBlob(`${characterName || 'character'}-render.png`, blob);
      setExportMsg('Saved transparent PNG render!');
    } catch (e) {
      setExportMsg((e as Error).message);
    }
    setTimeout(() => setExportMsg(''), 2500);
  };

  const goNext = () => {
    const next = Math.min(5, step + 1);
    setMaxUnlocked((prev) => Math.max(prev, next));
    setStep(next);
  };

  const busySlots = (['front', 'back', 'left', 'right'] as ViewSlotKey[]).filter((k) => cutouts[k]?.isBusy);

  const renderCameraBar = () => (
    <div className="btn-row" style={{ marginTop: 10, justifyContent: 'space-between' }}>
      <div className="btn-row">
        {(
          [
            ['front', 'Front'],
            ['back', 'Back'],
            ['left', 'Left'],
            ['right', 'Right'],
            ['threeQuarter', '3/4'],
            ['face', 'Face'],
          ] as [CameraAngle, string][]
        ).map(([ang, label]) => (
          <button
            key={ang}
            type="button"
            style={{ minHeight: 32, padding: '4px 10px', fontSize: 12.5 }}
            onClick={() => viewportRef.current?.setCameraAngle(ang)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="btn-row">
        {(['textured', 'solid', 'wireframe'] as RenderDisplayMode[]).map((dm) => (
          <button
            key={dm}
            type="button"
            className={displayMode === dm ? 'active-pill' : ''}
            style={{ minHeight: 32, padding: '4px 10px', fontSize: 12.5 }}
            onClick={() => setDisplayMode(dm)}
          >
            {dm[0].toUpperCase() + dm.slice(1)}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div>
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

      {/* ==================== STEP 1: MULTI-VIEW REFERENCE INPUT ==================== */}
      {step === 1 && (
        <div className="workspace-grid">
          <div className="stage-card">
            {inputMode === 'slots' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="btn-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 15.5 }}>Multi-View Character References</strong>
                    <p className="hint-text">Front required · Back + Sides improve 3D depth & textures.</p>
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
                />
                {codeError && <p className="error-text">{codeError}</p>}
                <button type="button" className="primary" onClick={handleRenderCode}>
                  Convert Code to Front View & Continue <ArrowRight size={16} />
                </button>
              </div>
            )}
          </div>

          <aside className="panel-card">
            <h2>1. Add Reference Views</h2>
            <p className="panel-desc">
              Upload Front, Back & Side photos from phone or desktop, or generate from code.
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
          </aside>
        </div>
      )}

      {/* ==================== STEP 2: AUTO CUTOUT & REFERENCE VALIDATION ==================== */}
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
            if (cleaningSlot === 'front') setVrmAnalysis(analyzeVrmSheet(cleanCanvas));
            setCleaningSlot(null);
          }}
        />
      )}

      {step === 2 && !cleaningSlot && (
        <div className="workspace-grid">
          <div className="stage-card">
            <div className="slot-grid">
              {SLOT_META.filter((s) => Boolean(cutouts[s.key])).map((slot) => {
                const res = cutouts[slot.key]!;
                return (
                  <div
                    key={slot.key}
                    className="view-slot filled"
                    style={{ borderColor: res.isBusy ? 'var(--brand-coral)' : 'var(--brand-teal)' }}
                  >
                    <div className="view-slot-header">
                      <span className="view-slot-title">{slot.title}</span>
                      <span className={`slot-tag ${res.isBusy ? 'req' : 'ok'}`}>
                        {res.isBusy ? 'Complex BG' : '✓ Clean'}
                      </span>
                    </div>
                    <img
                      src={res.cutoutCanvas.toDataURL()}
                      alt={`${slot.title} cutout`}
                      className="slot-thumb"
                      style={{ height: 180 }}
                    />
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
            <h2>2. Auto Cutout & Check</h2>
            <p className="panel-desc">Backgrounds removed automatically before 3D reconstruction.</p>
            {busySlots.length > 0 ? (
              <div className="alert-banner bad">
                <AlertTriangle size={18} style={{ flex: 'none', color: 'var(--bad)' }} />
                <div>
                  <strong>Complex background detected</strong> on{' '}
                  {busySlots.map((k) => k[0].toUpperCase() + k.slice(1)).join(', ')}. Clean it before 3D!
                </div>
              </div>
            ) : (
              <div className="alert-banner ok">
                <CheckCircle2 size={18} style={{ flex: 'none', color: 'var(--ok)' }} />
                <div>
                  <strong>All uploaded views are clean!</strong> Ready for volumetric 3D reconstruction.
                </div>
              </div>
            )}

            {vrmAnalysis && (
              <details className="adv-box">
                <summary>Reference Pose & Landmark Check ({vrmAnalysis.checks.length})</summary>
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
                Build Volumetric 3D <ArrowRight size={15} />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== STEP 3: VOLUMETRIC 3D MESH & MATERIALS ==================== */}
      {step === 3 && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            <Viewport3D
              ref={viewportRef}
              rig={rig}
              motionId="apose"
              playing={false}
              displayMode={displayMode}
              showSkeleton={false}
              background={viewportBg}
              hudText={
                volModel
                  ? `${volModel.audit.triangleCount.toLocaleString()} tris · ${volModel.audit.meshCount} parts · ${volModel.audit.boundingBox.depthToHeightRatio}% depth/height`
                  : 'Reconstructing volumetric 3D character...'
              }
            />
            {renderCameraBar()}
          </div>

          <aside className="panel-card">
            <h2>3. Volumetric 3D & Materials</h2>
            <p className="panel-desc">
              Watertight multi-part character (sculpted face, eyes, hair, torso, 10 fingers, shoes).
            </p>

            <div className="control-group">
              <span className="control-label">Mesh Quality Preset</span>
              <div className="btn-grid-2">
                {(['lightweight', 'standard', 'high', 'ultra'] as QualityPreset[]).map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    className={qualityPreset === qp ? 'active-pill' : ''}
                    style={{ flexDirection: 'column', gap: 1, padding: '6px 8px', fontSize: 12.5 }}
                    onClick={() => setQualityPreset(qp)}
                  >
                    <span>{QUALITY_PRESETS[qp].label}</span>
                    <small style={{ opacity: 0.8, fontSize: 10.5 }}>{QUALITY_PRESETS[qp].targetRange}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group">
              <span className="control-label">Shading Style</span>
              <div className="btn-grid-2">
                <button
                  type="button"
                  className={shadingMode === 'mtoon' ? 'active-pill' : ''}
                  onClick={() => setShadingMode('mtoon')}
                >
                  Anime MToon
                </button>
                <button
                  type="button"
                  className={shadingMode === 'pbr' ? 'active-pill' : ''}
                  onClick={() => setShadingMode('pbr')}
                >
                  Realistic PBR
                </button>
              </div>
            </div>

            <label className="control-group">
              <span className="control-label">
                Body Depth Scale <b>{depthScale.toFixed(2)}×</b>
              </span>
              <input
                type="range"
                min={0.75}
                max={1.35}
                step={0.05}
                value={depthScale}
                onChange={(e) => setDepthScale(parseFloat(e.target.value))}
              />
            </label>

            <details className="adv-box">
              <summary>Texture Resolution & Topology Stats</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="btn-row">
                  {([1024, 2048, 4096] as TextureResolution[]).map((res) => (
                    <button
                      key={res}
                      type="button"
                      className={texResolution === res ? 'active-pill' : ''}
                      style={{ flex: 1, minHeight: 34, fontSize: 12.5 }}
                      onClick={() => setTexResolution(res)}
                    >
                      {res / 1024}K
                    </button>
                  ))}
                </div>
                {volModel && (
                  <div className="hint-text" style={{ lineHeight: 1.6 }}>
                    <strong>Vertices:</strong> {volModel.audit.vertexCount.toLocaleString()} ·{' '}
                    <strong>Tris:</strong> {volModel.audit.triangleCount.toLocaleString()}
                    <br />
                    <strong>Bounds:</strong> {volModel.audit.boundingBox.height}m H × {volModel.audit.boundingBox.width}m
                    W × {volModel.audit.boundingBox.depth}m D ({volModel.audit.boundingBox.depthToHeightRatio}%)
                    <br />
                    <strong>Non-manifold edges:</strong> {volModel.audit.nonManifoldEdges} ·{' '}
                    <strong>Degenerate:</strong> {volModel.audit.degenerateTriangles}
                    <br />
                    <strong>Inferred geometry:</strong> {volModel.inferredRegions.join('; ')}
                  </div>
                )}
              </div>
            </details>

            <div className="divider" />
            <div className="btn-grid-2">
              <button type="button" onClick={() => setStep(2)}>
                <ArrowLeft size={15} /> Back
              </button>
              <button type="button" className="primary" disabled={!rig} onClick={goNext}>
                Rig, Face & Physics <ArrowRight size={15} />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== STEP 4: 61-BONE RIG, FACIAL MORPHS, LIP-SYNC, PHYSICS & VALIDATOR ==================== */}
      {step === 4 && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            <Viewport3D
              ref={viewportRef}
              rig={rig}
              motionId="idle"
              playing={true}
              displayMode={displayMode}
              showSkeleton={showSkeleton}
              background={viewportBg}
              expressions={expressions}
              lipSyncEngine={lipSyncRef.current}
              springSettings={springSettings}
              hudText="61 Bones · 18 VRM Expressions · Spring-Bone Hair Physics"
            />
            {renderCameraBar()}
          </div>

          <aside className="panel-card">
            <h2>4. Rig, Face & Validation</h2>
            <p className="panel-desc">Test facial morphs, audio lip-sync, hair physics, and automated model checks.</p>

            <div className="btn-row">
              <button
                type="button"
                className={showSkeleton ? 'active-pill' : ''}
                onClick={() => setShowSkeleton((v) => !v)}
              >
                {showSkeleton ? 'Hide 61 Bones' : 'Show 61 Bones'}
              </button>
              <button type="button" onClick={() => viewportRef.current?.setCameraAngle('face')}>
                Zoom to Face
              </button>
            </div>

            {/* Facial Expressions & Visemes */}
            <details className="adv-box" open>
              <summary>Facial Expressions & Gaze (18 VRM Presets)</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {FACE_SLIDERS.map((sl) => (
                  <label key={sl.key} className="control-group" style={{ gap: 2 }}>
                    <span className="control-label">
                      {sl.label} <b>{Math.round((expressions[sl.key] ?? 0) * 100)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={expressions[sl.key] ?? 0}
                      onChange={(e) =>
                        setExpressions((prev) => ({ ...prev, [sl.key]: parseFloat(e.target.value) }))
                      }
                    />
                  </label>
                ))}
                <button type="button" onClick={() => setExpressions({})}>
                  Reset Face to Neutral
                </button>
              </div>
            </details>

            {/* Audio Lip-Sync */}
            <details className="adv-box">
              <summary>Audio Lip-Sync (Mic or Audio File)</summary>
              <div className="btn-row">
                <button
                  type="button"
                  className={lipSyncActive === 'mic' ? 'accent' : ''}
                  onClick={toggleMicLipSync}
                >
                  {lipSyncActive === 'mic' ? <MicOff size={15} /> : <Mic size={15} />}
                  {lipSyncActive === 'mic' ? 'Stop Mic' : 'Live Mic'}
                </button>
                <label className="btn" htmlFor="audio-lipsync-up">
                  <Volume2 size={15} /> Audio File
                </label>
                <input
                  id="audio-lipsync-up"
                  type="file"
                  accept="audio/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAudioFileLipSync(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </details>

            {/* Spring-Bone Physics */}
            <details className="adv-box">
              <summary>Hair Spring-Bone Physics</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={springSettings.enabled}
                    onChange={(e) => setSpringSettings((s) => ({ ...s, enabled: e.target.checked }))}
                  />
                  Enable Hair Spring Physics + Head Colliders
                </label>
                <label className="control-group" style={{ gap: 2 }}>
                  <span className="control-label">
                    Stiffness <b>{springSettings.stiffness.toFixed(2)}</b>
                  </span>
                  <input
                    type="range"
                    min={0.3}
                    max={2.8}
                    step={0.1}
                    value={springSettings.stiffness}
                    onChange={(e) => setSpringSettings((s) => ({ ...s, stiffness: parseFloat(e.target.value) }))}
                  />
                </label>
                <label className="control-group" style={{ gap: 2 }}>
                  <span className="control-label">
                    Gravity <b>{springSettings.gravityPower.toFixed(2)}</b>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.05}
                    value={springSettings.gravityPower}
                    onChange={(e) => setSpringSettings((s) => ({ ...s, gravityPower: parseFloat(e.target.value) }))}
                  />
                </label>
              </div>
            </details>

            {/* Real Automated Model Validation */}
            {validationReport && (
              <details className="adv-box">
                <summary>
                  <ShieldCheck size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
                  Model Validation: {validationReport.passCount} Pass · {validationReport.warnCount} Warn ·{' '}
                  {validationReport.failCount} Fail
                </summary>
                <ul className="check-list">
                  {validationReport.items.map((it) => (
                    <li key={it.id} className="check-item">
                      {it.status === 'pass' ? (
                        <CheckCircle2 size={16} className="status-ok" />
                      ) : it.status === 'warn' ? (
                        <AlertTriangle size={16} className="status-warn" />
                      ) : (
                        <XCircle size={16} className="status-fix" />
                      )}
                      <div>
                        <strong>{it.title}</strong>
                        <p>
                          <code>{it.measured}</code> — {it.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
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

      {/* ==================== STEP 5: ANIMATIONS, VIDEO & PRODUCTION EXPORTS ==================== */}
      {step === 5 && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            <Viewport3D
              ref={viewportRef}
              rig={rig}
              motionId={activeMotion}
              customBvh={customBvh}
              playing={playing}
              speed={animSpeed}
              displayMode={displayMode}
              showSkeleton={showSkeleton}
              background={viewportBg}
              turntable={turntable}
              expressions={expressions}
              lipSyncEngine={lipSyncRef.current}
              springSettings={springSettings}
              hudText={
                customBvh
                  ? `Imported CMU BVH: ${customBvh.name} (${customBvh.frameCount} frames)`
                  : `Procedural: ${MOTION_PRESETS.find((m) => m.id === activeMotion)?.label}`
              }
            />
            {renderCameraBar()}
          </div>

          <aside className="panel-card">
            <h2>5. Animate & Export</h2>
            <p className="panel-desc">14 procedural motions + CMU BVH retargeting + GLB, VRM 1.0, VRMA & Video.</p>

            <div className="btn-grid-4">
              {MOTION_PRESETS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={!customBvh && activeMotion === m.id ? 'active-pill' : ''}
                  style={{ minHeight: 34, fontSize: 12.5, padding: '5px 8px' }}
                  onClick={() => {
                    setCustomBvh(null);
                    setActiveMotion(m.id);
                    setPlaying(true);
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="btn-row">
              <button type="button" onClick={() => setPlaying((p) => !p)}>
                {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? 'Pause' : 'Play'}
              </button>
              <label className="btn" htmlFor="bvh-upload-prod">
                <Upload size={15} /> Import CMU .BVH
              </label>
              <input
                id="bvh-upload-prod"
                type="file"
                accept=".bvh,text/plain"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    try {
                      setBvhError('');
                      setCustomBvh(parseProductionBvh(await f.text(), f.name));
                      setPlaying(true);
                    } catch (err) {
                      setBvhError((err as Error).message);
                    }
                  }
                  e.target.value = '';
                }}
              />
            </div>
            {bvhError && <p className="error-text">{bvhError}</p>}

            {/* VRM 1.0 License & Permissions (User-authorized — never silently CC0!) */}
            <details className="adv-box">
              <summary>VRM 1.0 Author & License Settings</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <label className="control-group" style={{ gap: 4 }}>
                  <span>Author Name</span>
                  <input
                    type="text"
                    value={vrmMeta.authors[0] ?? ''}
                    onChange={(e) => setVrmMeta((m) => ({ ...m, authors: [e.target.value || 'Author'] }))}
                    style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid var(--border-strong)' }}
                  />
                </label>
                <label className="control-group" style={{ gap: 4 }}>
                  <span>Avatar Permission</span>
                  <select
                    value={vrmMeta.avatarPermission}
                    onChange={(e) =>
                      setVrmMeta((m) => ({ ...m, avatarPermission: e.target.value as VrmLicenseMeta['avatarPermission'] }))
                    }
                  >
                    <option value="onlyAuthor">Only Author</option>
                    <option value="onlySeparatelyLicensedPerson">Separately Licensed</option>
                    <option value="everyone">Everyone</option>
                  </select>
                </label>
                <label className="control-group" style={{ gap: 4 }}>
                  <span>Commercial Usage</span>
                  <select
                    value={vrmMeta.commercialUsage}
                    onChange={(e) =>
                      setVrmMeta((m) => ({ ...m, commercialUsage: e.target.value as VrmLicenseMeta['commercialUsage'] }))
                    }
                  >
                    <option value="personalNonProfit">Personal Non-Profit</option>
                    <option value="personalProfit">Personal Commercial</option>
                    <option value="corporation">Corporation Allowed</option>
                  </select>
                </label>
              </div>
            </details>

            {/* Video & Stage Settings */}
            <details className="adv-box">
              <summary>Video Resolution, FPS & Stage Options</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="btn-row">
                  <select value={videoRes} onChange={(e) => setVideoRes(e.target.value as '720p' | '1080p')}>
                    <option value="720p">720p HD</option>
                    <option value="1080p">1080p Full HD</option>
                  </select>
                  <select value={videoAspect} onChange={(e) => setVideoAspect(e.target.value as '16:9' | '9:16' | '1:1')}>
                    <option value="16:9">16:9</option>
                    <option value="9:16">9:16 Vertical</option>
                    <option value="1:1">1:1 Square</option>
                  </select>
                  <select value={videoFps} onChange={(e) => setVideoFps(Number(e.target.value) as 24 | 30 | 60)}>
                    <option value={24}>24 FPS</option>
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </div>
                <label className="control-group" style={{ gap: 2 }}>
                  <span className="control-label">
                    Speed <b>{animSpeed.toFixed(1)}×</b>
                  </span>
                  <input type="range" min={0.2} max={2.0} step={0.1} value={animSpeed} onChange={(e) => setAnimSpeed(parseFloat(e.target.value))} />
                </label>
                <label className="control-group" style={{ gap: 2 }}>
                  <span className="control-label">
                    Video Duration <b>{videoDuration}s</b>
                  </span>
                  <input type="range" min={2} max={10} step={1} value={videoDuration} onChange={(e) => setVideoDuration(parseInt(e.target.value, 10))} />
                </label>
                <div className="btn-row">
                  {(['studio', 'light', 'dark', 'green'] as ViewportBg[]).map((bg) => (
                    <button
                      key={bg}
                      type="button"
                      className={viewportBg === bg ? 'active-pill' : ''}
                      style={{ flex: 1, minHeight: 32, padding: '4px 6px', fontSize: 12 }}
                      onClick={() => setViewportBg(bg)}
                    >
                      {bg === 'green' ? 'Green' : bg[0].toUpperCase() + bg.slice(1)}
                    </button>
                  ))}
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input type="checkbox" checked={turntable} onChange={(e) => setTurntable(e.target.checked)} />
                  360° Turntable Camera
                </label>
              </div>
            </details>

            <div className="divider" />

            {/* Production Export Buttons */}
            <div className="btn-grid-2">
              <button type="button" className="primary" onClick={handleExportVrm1}>
                <Download size={15} /> Native VRM 1.0
              </button>
              <button type="button" className="teal-btn" onClick={handleExportGlb}>
                <Download size={15} /> Export .GLB
              </button>
            </div>

            <div className="btn-row">
              <select
                value={glbPreset}
                onChange={(e) => setGlbPreset(e.target.value as GlbExportPreset)}
                style={{ flex: 1, minHeight: 36, fontSize: 12.5 }}
                aria-label="GLB export preset"
              >
                <option value="animated">GLB: Animated (5 baked clips)</option>
                <option value="rigged_morphs">GLB: Rigged + 18 Facial Morphs</option>
                <option value="static">GLB: Static Textured Mesh</option>
              </select>
            </div>

            <div className="btn-grid-2">
              <button type="button" onClick={handleExportVrma}>
                <Download size={14} /> .VRMA Motion
              </button>
              <button type="button" onClick={handleExportBvh}>
                <Download size={14} /> CMU .BVH
              </button>
            </div>

            <div className="btn-grid-2">
              <button
                type="button"
                className="accent"
                disabled={recordingPct !== null}
                onClick={handleRecordVideo}
              >
                <Film size={15} />
                {recordingPct !== null ? `Rec ${recordingPct}%` : `Video (${videoRes})`}
              </button>
              <button type="button" onClick={handleScreenshot}>
                <Camera size={15} /> PNG Render
              </button>
            </div>

            {exportMsg && (
              <p className="hint-text" style={{ color: 'var(--ok)', fontWeight: 600 }}>
                {exportMsg}
              </p>
            )}

            <button type="button" onClick={() => setStep(4)}>
              <ArrowLeft size={15} /> Back to Rig & Face
            </button>
          </aside>
        </div>
      )}
    </div>
  );
};
