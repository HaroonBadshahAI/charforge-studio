// Live Interactive Three.js 3D Viewport for Mesh Preview, Rig Preview, CMU Animation & 3D Video Export
import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { RiggedCharacter, VrmBoneName } from '../engine/autoRigger';
import {
  applyBvhFrame,
  applyBuiltinPose,
  type BuiltinAnimId,
  type BvhClip,
  resetRigPose,
} from '../engine/cmuMotion';

export type ViewportBg = 'studio' | 'light' | 'dark' | 'green';

export interface Viewport3DHandle {
  recordVideo: (durationSec: number, turntable: boolean, onProgress: (pct: number) => void) => Promise<{ blob: Blob; ext: string }>;
}

interface Viewport3DProps {
  /** Static unrigged mesh (Step 3) */
  staticGeometry?: THREE.BufferGeometry | null;
  staticTextureCanvas?: HTMLCanvasElement | null;
  wireframe?: boolean;
  autoRotate?: boolean;

  /** Rigged character (Step 4 & Step 5) */
  rigged?: RiggedCharacter | null;
  showSkeleton?: boolean;
  /** Manual limb pose test overrides in Step 4 (radians) */
  testPose?: Partial<Record<VrmBoneName, [number, number, number]>>;

  /** Animation playback (Step 5) */
  activeAnim?: BuiltinAnimId | null;
  customBvh?: BvhClip | null;
  playing?: boolean;
  speed?: number;
  background?: ViewportBg;
  turntable?: boolean;
  hudText?: string;
}

const BG_HEX: Record<ViewportBg, number> = {
  studio: 0x1e1d1a,
  dark: 0x0d0d0c,
  light: 0xf4f2ec,
  green: 0x00ff00,
};

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    staticGeometry = null,
    staticTextureCanvas = null,
    wireframe = false,
    autoRotate = false,
    rigged = null,
    showSkeleton = false,
    testPose,
    activeAnim = null,
    customBvh = null,
    playing = true,
    speed = 1,
    background = 'studio',
    turntable = false,
    hudText,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const subjectGroupRef = useRef<THREE.Group | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);

  // Refs for live animation loop without rebuilding WebGL context
  const stateRef = useRef({
    rigged,
    activeAnim,
    customBvh,
    playing,
    speed,
    turntable,
    autoRotate,
    testPose,
    recordingTurntable: false,
  });
  stateRef.current = {
    rigged,
    activeAnim,
    customBvh,
    playing,
    speed,
    turntable,
    autoRotate,
    testPose,
    recordingTurntable: stateRef.current.recordingTurntable,
  };

  // Initialize Three.js scene once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BG_HEX[background]);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(38, el.clientWidth / Math.max(1, el.clientHeight), 0.05, 50);
    camera.position.set(0, 1.05, 2.75);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.85, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 0.9;
    controls.maxDistance = 8;
    controls.update();
    controlsRef.current = controls;

    // Bright, even VRM/anime-style studio lighting (prevents dark shadows on face/chin and lights both front & back)
    const ambient = new THREE.AmbientLight(0xffffff, 0.92);
    scene.add(ambient);
    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8dee9, 0.78);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.62);
    keyLight.position.set(1.6, 2.2, 3.6);
    scene.add(keyLight);
    const backFill = new THREE.DirectionalLight(0xf8fafc, 0.48);
    backFill.position.set(-1.6, 1.5, -3.4);
    scene.add(backFill);

    const grid = new THREE.GridHelper(6, 18, 0x57534e, 0x2e2c28);
    scene.add(grid);
    gridRef.current = grid;

    const subjectGroup = new THREE.Group();
    scene.add(subjectGroup);
    subjectGroupRef.current = subjectGroup;

    let animTime = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const animate = (ts: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      const st = stateRef.current;

      if (st.playing) {
        animTime += dt * st.speed;
      }

      if (st.turntable || st.recordingTurntable || st.autoRotate) {
        subjectGroup.rotation.y += dt * (st.recordingTurntable ? 1.25 : 0.65);
      } else {
        subjectGroup.rotation.y = 0;
      }

      if (st.rigged) {
        if (st.customBvh) {
          applyBvhFrame(
            st.rigged.bonesMap,
            st.rigged.restPositions,
            st.rigged.restQuaternions,
            st.customBvh,
            animTime
          );
        } else if (st.activeAnim) {
          applyBuiltinPose(
            st.rigged.bonesMap,
            st.rigged.restPositions,
            st.rigged.restQuaternions,
            st.activeAnim,
            animTime
          );
        } else if (st.testPose) {
          resetRigPose(st.rigged.bonesMap, st.rigged.restPositions, st.rigged.restQuaternions);
          const euler = new THREE.Euler(0, 0, 0, 'XYZ');
          for (const [bName, angles] of Object.entries(st.testPose)) {
            if (!angles) continue;
            const bone = st.rigged.bonesMap[bName as VrmBoneName];
            if (!bone) continue;
            euler.set(angles[0], angles[1], angles[2], 'XYZ');
            bone.quaternion
              .copy(st.rigged.restQuaternions[bName as VrmBoneName])
              .multiply(new THREE.Quaternion().setFromEuler(euler));
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    const onResize = () => {
      if (!el || !rendererRef.current || !cameraRef.current) return;
      const w = el.clientWidth;
      const h = Math.max(1, el.clientHeight);
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  // Update background & grid visibility (hide grid on green screen for clean chroma keying!)
  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(BG_HEX[background]);
    }
    if (gridRef.current) {
      gridRef.current.visible = background !== 'green';
    }
  }, [background]);

  // Mount either static mesh (Step 3) or rigged SkinnedMesh + SkeletonHelper (Step 4 & 5)
  useEffect(() => {
    const group = subjectGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }

    let disposableMat: THREE.Material | null = null;
    let disposableTex: THREE.Texture | null = null;
    let helper: THREE.SkeletonHelper | null = null;

    if (rigged) {
      const mat = rigged.skinnedMesh.material as THREE.MeshStandardMaterial;
      mat.wireframe = wireframe;
      group.add(rigged.skinnedMesh);
      if (showSkeleton) {
        helper = new THREE.SkeletonHelper(rigged.rootBone);
        const hMat = helper.material as THREE.LineBasicMaterial;
        hMat.depthTest = false;
        hMat.color.setHex(0xf5b800);
        helper.renderOrder = 999;
        group.add(helper);
      }
    } else if (staticGeometry && staticTextureCanvas) {
      const tex = new THREE.CanvasTexture(staticTextureCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = true;
      tex.needsUpdate = true;
      disposableTex = tex;

      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.9,
        metalness: 0.0,
        side: THREE.DoubleSide,
        wireframe,
      });
      disposableMat = mat;
      const mesh = new THREE.Mesh(staticGeometry, mat);
      group.add(mesh);
    }

    return () => {
      disposableMat?.dispose();
      disposableTex?.dispose();
      helper?.dispose();
    };
  }, [staticGeometry, staticTextureCanvas, rigged, wireframe, showSkeleton]);

  // Expose 0-cost in-browser 3D video recording via MediaRecorder
  useImperativeHandle(ref, () => ({
    recordVideo: async (durationSec, useTurntable, onProgress) => {
      const renderer = rendererRef.current;
      if (!renderer) throw new Error('3D viewport not ready');
      const mimeType = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find(
        (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)
      );
      if (!mimeType) throw new Error('Video recording is not supported in this browser.');

      const stream = renderer.domElement.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const prevTurn = stateRef.current.recordingTurntable;
      stateRef.current.recordingTurntable = useTurntable;

      recorder.start();
      const start = performance.now();
      const ms = Math.max(1000, durationSec * 1000);

      await new Promise<void>((resolve) => {
        const tick = () => {
          const elapsed = performance.now() - start;
          onProgress(Math.min(100, Math.round((elapsed / ms) * 100)));
          if (elapsed >= ms) {
            resolve();
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });

      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        recorder.stop();
      });

      stateRef.current.recordingTurntable = prevTurn;
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      return { blob: new Blob(chunks, { type: mimeType }), ext };
    },
  }));

  return (
    <div className="viewport-3d" ref={containerRef} aria-label="Interactive 3D character viewport">
      {hudText && (
        <div className="viewport-hud">
          <span className="hud-pill">{hudText}</span>
          <span className="hud-pill">Drag to orbit · Scroll to zoom</span>
        </div>
      )}
    </div>
  );
});
