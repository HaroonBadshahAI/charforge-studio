// 5-Step Progressive Disclosure Guided Pipeline:
// 1. Input (Image / Code / Demo) -> 2. Cut Out & VRM Check -> 3. 3D Mesh -> 4. Auto Body Rig -> 5. CMU Motion, VRM & Video Export
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  CheckCircle2,
  Code2,
  Download,
  Film,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Upload,
  UserCheck,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import {
  analyzeVrmSheet,
  canvasToBlob,
  downloadBlob,
  downloadText,
  loadImageFromFile,
  renderCodeToCanvas,
  type VrmCheckResult,
} from '../engine/imageTools';
import { createDemoCharacterSheet, SVG_EXAMPLES } from '../engine/demoAssets';
import { generateCharacterMesh, type GeneratedMeshData, type MeshMode } from '../engine/meshGenerator';
import { buildRiggedCharacter, computeInitialPins, type RiggedCharacter, type RigPin, type VrmBoneName } from '../engine/autoRigger';
import { ANIM_PRESETS, type BuiltinAnimId, type BvhClip, exportCmuBvh, parseBvhFile } from '../engine/cmuMotion';
import { exportCharacterAsGlb, exportCharacterAsVrm } from '../engine/vrmExporter';
import { Viewport3D, type Viewport3DHandle, type ViewportBg } from './Viewport3D';
import { RigPinEditor } from './RigPinEditor';

interface GuidedWizardProps {
  sharedImage: HTMLCanvasElement | null;
  sharedName: string;
  onImageChange: (canvas: HTMLCanvasElement, name: string) => void;
  onOpenCutoutToolbox: () => void;
}

const STEPS = [
  { id: 1, title: 'Input', sub: 'Image or Code' },
  { id: 2, title: 'Cut Out & Check', sub: 'Prep & Landmarks' },
  { id: 3, title: '3D Mesh', sub: 'Image to 3D' },
  { id: 4, title: 'Body Rig', sub: '17 VRM Bones' },
  { id: 5, title: 'Animate & Export', sub: 'CMU, VRM & Video' },
];

export const GuidedWizard: React.FC<GuidedWizardProps> = ({
  sharedImage,
  sharedName,
  onImageChange,
  onOpenCutoutToolbox,
}) => {
  const [step, setStep] = useState(1);
  const [maxUnlocked, setMaxUnlocked] = useState(1);

  // Step 1: Code-to-Picture tab inside Input
  const [inputMode, setInputMode] = useState<'upload' | 'code'>('upload');
  const [codeText, setCodeText] = useState(SVG_EXAMPLES.Hero);
  const [codeError, setCodeError] = useState('');
  const [dragOver, setDragOver] = useState(false);

  // Step 2: VRM Check & Cutout
  const [vrmCheck, setVrmCheck] = useState<VrmCheckResult | null>(null);

  // Step 3: 3D Mesh
  const [meshMode, setMeshMode] = useState<MeshMode>('inflate');
  const [meshDepth, setMeshDepth] = useState(1.05);
  const [meshSmooth, setMeshSmooth] = useState(3);
  const [wireframe, setWireframe] = useState(false);
  const [meshData, setMeshData] = useState<GeneratedMeshData | null>(null);

  // Step 4: Auto Body Rig
  const [pins, setPins] = useState<RigPin[]>([]);
  const [mirrorLR, setMirrorLR] = useState(true);
  const [rigView, setRigView] = useState<'pins' | '3d'>('pins');
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [rigged, setRigged] = useState<RiggedCharacter | null>(null);
  const [testArmAngle, setTestArmAngle] = useState(0);
  const [testLegAngle, setTestLegAngle] = useState(0);

  // Step 5: CMU Animations & Export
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
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const vrmCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  // Draw Step 1 preview canvas
  useEffect(() => {
    const c = previewCanvasRef.current;
    if (!c || !sharedImage || step !== 1) return;
    c.width = sharedImage.width;
    c.height = sharedImage.height;
    const g = c.getContext('2d');
    g?.clearRect(0, 0, c.width, c.height);
    g?.drawImage(sharedImage, 0, 0);
  }, [sharedImage, step]);

  // Run Step 2 analysis whenever entering Step 2 or source image changes
  useEffect(() => {
    if (!sharedImage) {
      setVrmCheck(null);
      return;
    }
    const res = analyzeVrmSheet(sharedImage);
    setVrmCheck(res);
    setPins(computeInitialPins(res.landmarks));
    setMaxUnlocked((prev) => Math.max(prev, 2));
  }, [sharedImage]);

  // Draw Step 2 VRM overlay canvas
  useEffect(() => {
    const c = vrmCanvasRef.current;
    if (!c || !vrmCheck || step !== 2) return;
    c.width = vrmCheck.overlayCanvas.width;
    c.height = vrmCheck.overlayCanvas.height;
    c.getContext('2d')?.drawImage(vrmCheck.overlayCanvas, 0, 0);
  }, [vrmCheck, step]);

  // Generate 3D Mesh whenever Step >= 3 and mesh parameters change
  useEffect(() => {
    if (step < 3 || !vrmCheck?.frontCanvas) return;
    const data = generateCharacterMesh(vrmCheck.frontCanvas, vrmCheck.backCanvas, vrmCheck.landmarks, {
      mode: meshMode,
      depth: meshDepth,
      smoothness: meshSmooth,
      resolution: 88,
    });
    setMeshData((prev) => {
      prev?.geometry.dispose();
      return data;
    });
  }, [step, vrmCheck, meshMode, meshDepth, meshSmooth]);

  // Build Rigged SkinnedMesh whenever entering Step 4 (3D view) or Step 5
  const rebuildRig = () => {
    if (!meshData || !pins.length) return;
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
  };

  useEffect(() => {
    if ((step === 4 && rigView === '3d') || step === 5) {
      rebuildRig();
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

  const handleLoadDemo = () => {
    const demo = createDemoCharacterSheet();
    onImageChange(demo, 'demo-hero');
    setMaxUnlocked(5);
    setStep(2);
  };

  const handleFileUpload = async (file: File) => {
    try {
      const { canvas, name } = await loadImageFromFile(file);
      onImageChange(canvas, name);
      setStep(2);
    } catch (e) {
      setCodeError((e as Error).message);
    }
  };

  const handleRenderCode = async () => {
    try {
      setCodeError('');
      const { canvas } = await renderCodeToCanvas(codeText, 1000);
      onImageChange(canvas, 'code-character');
      setStep(2);
    } catch (e) {
      setCodeError((e as Error).message);
    }
  };

  const handleUploadBvh = async (file: File) => {
    try {
      setBvhError('');
      const text = await file.text();
      const clip = parseBvhFile(text, file.name);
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
      const blob = await exportCharacterAsVrm(rigged, sharedName);
      downloadBlob(`${sharedName || 'character'}.vrm`, blob);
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
      downloadBlob(`${sharedName || 'character'}.glb`, blob);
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
    downloadText(`${sharedName || 'character'}-${activeAnim}-cmu.bvh`, bvh);
    setExportMsg('Downloaded CMU .bvh!');
    setTimeout(() => setExportMsg(''), 2500);
  };

  const handleRecordVideo = async () => {
    if (!viewportRef.current || recordingPct !== null) return;
    setRecordingPct(0);
    try {
      const { blob, ext } = await viewportRef.current.recordVideo(videoDuration, turntable, setRecordingPct);
      downloadBlob(`${sharedName || 'character'}-${customBvh ? customBvh.name : activeAnim}.${ext}`, blob);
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

  const canProceedFromStep2 = Boolean(vrmCheck?.frontCanvas);

  return (
    <div>
      {/* 5-Step Sequential Progress Stepper */}
      <nav className="stepper" aria-label="3D Creation Steps">
        {STEPS.map((s) => {
          const state = s.id === step ? 'active' : s.id < step ? 'done' : 'idle';
          const disabled = s.id > maxUnlocked && !(s.id === 2 && sharedImage) && !(s.id <= 5 && canProceedFromStep2);
          return (
            <button
              key={s.id}
              type="button"
              className="step-btn"
              data-state={state}
              disabled={disabled}
              onClick={() => setStep(s.id)}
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

      {/* ==================== STEP 1: CHARACTER INPUT ==================== */}
      {step === 1 && (
        <div className="workspace-grid">
          <div className="stage-card">
            {inputMode === 'upload' ? (
              <div
                className={`dropzone ${dragOver ? 'drag-over' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files[0];
                  if (f && f.type.startsWith('image/')) handleFileUpload(f);
                }}
              >
                {sharedImage ? (
                  <div className="checker-stage" style={{ width: '100%', minHeight: 360 }}>
                    <canvas ref={previewCanvasRef} />
                  </div>
                ) : (
                  <>
                    <Upload size={36} strokeWidth={1.6} />
                    <div>
                      <strong style={{ fontSize: 17, display: 'block' }}>Drop your character picture here</strong>
                      <p className="hint-text" style={{ marginTop: 4 }}>
                        Works best with a front view (or front + back sheet) on a plain or green background.
                      </p>
                    </div>
                  </>
                )}
                <div className="btn-row">
                  <label className="btn primary" htmlFor="wizard-upload">
                    <Upload size={16} /> Choose Image
                  </label>
                  <input
                    id="wizard-upload"
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                  <button type="button" onClick={handleLoadDemo}>
                    <Sparkles size={16} /> Try Demo Character (Front + Back)
                  </button>
                </div>
              </div>
            ) : (
              <div className="control-group">
                <div className="btn-row">
                  {Object.keys(SVG_EXAMPLES).map((k) => (
                    <button key={k} type="button" onClick={() => setCodeText(SVG_EXAMPLES[k])}>
                      Load {k} SVG
                    </button>
                  ))}
                </div>
                <textarea
                  rows={16}
                  value={codeText}
                  onChange={(e) => setCodeText(e.target.value)}
                  spellCheck={false}
                  aria-label="SVG or Toolbox code"
                />
                {codeError && <p className="error-text">{codeError}</p>}
                <div className="btn-row">
                  <button type="button" className="primary" onClick={handleRenderCode}>
                    Convert Code to Character & Continue <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="panel-card">
            <h2>1. Start with a Character</h2>
            <p className="panel-desc">
              Pick how you want to start. Everything runs locally in your browser at <strong>$0 cost</strong>.
            </p>
            <div className="btn-grid-2">
              <button
                type="button"
                className={inputMode === 'upload' ? 'active-pill' : ''}
                onClick={() => setInputMode('upload')}
              >
                <Upload size={15} /> Image File
              </button>
              <button
                type="button"
                className={inputMode === 'code' ? 'active-pill' : ''}
                onClick={() => setInputMode('code')}
              >
                <Code2 size={15} /> Code to Image
              </button>
            </div>
            <div className="divider" />
            <p className="hint-text">
              New here? Click <strong>Try Demo Character</strong> to test the full Image → 3D → Auto-Rig → VRM → CMU
              Animation & Video pipeline in 15 seconds.
            </p>
            <button type="button" className="primary" onClick={handleLoadDemo}>
              <Sparkles size={16} /> Try Demo Character
            </button>
            {sharedImage && (
              <button type="button" className="accent" onClick={goNext}>
                Continue to Cut Out & Check <ArrowRight size={16} />
              </button>
            )}
          </aside>
        </div>
      )}

      {/* ==================== STEP 2: CUT OUT & VRM CHECK ==================== */}
      {step === 2 && vrmCheck && (
        <div className="workspace-grid">
          <div className="stage-card">
            <div className="checker-stage">
              <canvas ref={vrmCanvasRef} aria-label="Character cutout with measured VRM landmarks" />
            </div>
            <p className="hint-text" style={{ marginTop: 10 }}>
              Red guide lines show detected center spine, arm separation, and leg split used to auto-rig your 3D model.
            </p>
          </div>

          <aside className="panel-card">
            <h2>2. Cut Out & VRM Check</h2>
            <p className="panel-desc">{vrmCheck.summary}</p>

            <ul className="check-list">
              {vrmCheck.checks.map((chk, idx) => (
                <li key={idx} className="check-item">
                  {chk.status === 'ok' ? (
                    <CheckCircle2 size={18} className="status-ok" />
                  ) : chk.status === 'warn' ? (
                    <AlertTriangle size={18} className="status-warn" />
                  ) : (
                    <XCircle size={18} className="status-fix" />
                  )}
                  <div>
                    <strong>{chk.title}</strong>
                    <p>{chk.detail}</p>
                  </div>
                </li>
              ))}
            </ul>

            <div className="btn-row">
              <button type="button" onClick={onOpenCutoutToolbox}>
                <Scissors size={15} /> Manual Brush Cutout
              </button>
              {vrmCheck.frontCanvas && (
                <button
                  type="button"
                  onClick={async () =>
                    downloadBlob(`${sharedName}-front.png`, await canvasToBlob(vrmCheck.frontCanvas!))
                  }
                >
                  <Download size={15} /> Front PNG
                </button>
              )}
              {vrmCheck.backCanvas && (
                <button
                  type="button"
                  onClick={async () =>
                    downloadBlob(`${sharedName}-back.png`, await canvasToBlob(vrmCheck.backCanvas!))
                  }
                >
                  <Download size={15} /> Back PNG
                </button>
              )}
            </div>

            <div className="divider" />
            <div className="btn-grid-2">
              <button type="button" onClick={() => setStep(1)}>
                <ArrowLeft size={15} /> Back
              </button>
              <button type="button" className="primary" disabled={!canProceedFromStep2} onClick={goNext}>
                Build 3D Mesh <ArrowRight size={15} />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ==================== STEP 3: IMAGE TO 3D MESH ==================== */}
      {step === 3 && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            <Viewport3D
              staticGeometry={meshData?.geometry ?? null}
              staticTextureCanvas={meshData?.textureCanvas ?? null}
              wireframe={wireframe}
              autoRotate={false}
              background={viewportBg}
              hudText={
                meshData
                  ? `${meshData.vertexCount.toLocaleString()} vertices · ${meshData.triangleCount.toLocaleString()} tris`
                  : 'Building 3D mesh...'
              }
            />
          </div>

          <aside className="panel-card">
            <h2>3. Image to 3D Mesh</h2>
            <p className="panel-desc">
              Generated purely in code using 2D distance-transform inflation or parametric humanoid fitting.
            </p>

            <div className="control-group">
              <span className="control-label">3D Reconstruction Mode</span>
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
              <p className="hint-text">
                {meshMode === 'inflate'
                  ? 'Matches your exact drawing outline, hair & clothes with smooth front/back depth.'
                  : 'Fits a clean cylindrical humanoid body to your measured proportions.'}
              </p>
            </div>

            <label className="control-group">
              <span className="control-label">
                3D Thickness <b>{meshDepth.toFixed(2)}×</b>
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

            {meshMode === 'inflate' && (
              <label className="control-group">
                <span className="control-label">
                  Surface Smoothness <b>{meshSmooth}</b>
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

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13.5 }}>
              <input type="checkbox" checked={wireframe} onChange={(e) => setWireframe(e.target.checked)} />
              Show 3D wireframe
            </label>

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
      {step === 4 && vrmCheck?.frontCanvas && (
        <div className="workspace-grid">
          <div className="stage-card" style={{ padding: 12 }}>
            {rigView === 'pins' ? (
              <RigPinEditor frontCanvas={vrmCheck.frontCanvas} pins={pins} mirrorLR={mirrorLR} onChange={setPins} />
            ) : (
              <Viewport3D
                rigged={rigged}
                showSkeleton={showSkeleton}
                testPose={testPose}
                playing={false}
                background={viewportBg}
                hudText="17-bone VRM Humanoid Rig · Test sliders on the right"
              />
            )}
          </div>

          <aside className="panel-card">
            <h2>4. Auto Body Rig</h2>
            <p className="panel-desc">
              {rigView === 'pins'
                ? 'Joints were auto-placed from your silhouette. Drag any pin to fine-tune before skinning.'
                : 'Limb-partitioned skinning weights computed in pure math. Test the joints below!'}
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
                2. Preview 3D Rig
              </button>
            </div>

            {rigView === 'pins' ? (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13.5 }}>
                  <input type="checkbox" checked={mirrorLR} onChange={(e) => setMirrorLR(e.target.checked)} />
                  Mirror Left / Right joints automatically
                </label>
                <button
                  type="button"
                  onClick={() => setPins(computeInitialPins(vrmCheck.landmarks))}
                >
                  <RotateCcw size={15} /> Reset Auto-Placed Pins
                </button>
                <button type="button" className="accent" onClick={() => setRigView('3d')}>
                  Compute Skin Weights & Test 3D Rig
                </button>
              </>
            ) : (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13.5 }}>
                  <input type="checkbox" checked={showSkeleton} onChange={(e) => setShowSkeleton(e.target.checked)} />
                  Show skeleton bones overlay
                </label>
                <label className="control-group">
                  <span className="control-label">
                    Test Arms Raise <b>{Math.round((testArmAngle * 180) / Math.PI)}°</b>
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
                    Test Left Leg Lift <b>{Math.round((testLegAngle * 180) / Math.PI)}°</b>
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
                  <RotateCcw size={15} /> Reset Test Pose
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
            <p className="panel-desc">
              Click any motion, drop a CMU MoCap <code>.bvh</code> file, or export VRM, GLB, BVH & 3D Video.
            </p>

            {/* Built-in 8 Animations */}
            <div className="control-group">
              <span className="control-label">Built-in 3D Motions</span>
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
            </div>

            {/* Playback & CMU BVH Upload */}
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

            <label className="control-group">
              <span className="control-label">
                Playback Speed <b>{animSpeed.toFixed(1)}×</b>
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
              <span className="control-label">Stage Background</span>
              <div className="btn-row">
                {(['studio', 'light', 'dark', 'green'] as ViewportBg[]).map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    className={viewportBg === bg ? 'active-pill' : ''}
                    style={{ flex: 1, padding: '6px 8px', fontSize: 12.5 }}
                    onClick={() => setViewportBg(bg)}
                  >
                    {bg === 'green' ? 'Green' : bg[0].toUpperCase() + bg.slice(1)}
                  </button>
                ))}
              </div>
            </div>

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

            <div className="divider" />

            {/* Export 3D Video */}
            <div className="control-group">
              <span className="control-label">
                3D Video Length <b>{videoDuration}s</b>
              </span>
              <input
                type="range"
                min={2}
                max={10}
                step={1}
                value={videoDuration}
                onChange={(e) => setVideoDuration(parseInt(e.target.value, 10))}
              />
              <button
                type="button"
                className="accent"
                disabled={recordingPct !== null}
                onClick={handleRecordVideo}
              >
                <Film size={16} />
                {recordingPct !== null ? `Recording 3D Video ${recordingPct}%...` : 'Export 3D Video (.webm / .mp4)'}
              </button>
            </div>

            {/* Export 3D Character & CMU Motion */}
            <div className="btn-grid-2">
              <button type="button" className="primary" onClick={handleExportVrm}>
                <Download size={15} /> Export .VRM
              </button>
              <button type="button" onClick={handleExportGlb}>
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
              <ArrowLeft size={15} /> Adjust Rig Pins
            </button>
          </aside>
        </div>
      )}
    </div>
  );
};
