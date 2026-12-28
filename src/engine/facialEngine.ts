// Real 3D Facial Morph Targets (14 geometric blendshapes + 4 eye-bone gaze controls = all 18 VRM 1.0 expressions)
// + Audio-Driven Web Audio Formant Lip-Sync Engine + Real Spring-Bone Hair Physics Solver with Sphere Colliders
import * as THREE from 'three';
import type { CharacterProportions } from './volumetricMesh';
import type { HumanoidBoneName, ProductionRiggedCharacter } from './humanoidRig';

export type VrmExpressionName =
  | 'neutral'
  | 'happy'
  | 'angry'
  | 'sad'
  | 'relaxed'
  | 'surprised'
  | 'blink'
  | 'blinkLeft'
  | 'blinkRight'
  | 'aa'
  | 'ih'
  | 'ou'
  | 'ee'
  | 'oh'
  | 'lookUp'
  | 'lookDown'
  | 'lookLeft'
  | 'lookRight';

export const MORPH_EXPRESSION_NAMES: VrmExpressionName[] = [
  'aa',
  'ih',
  'ou',
  'ee',
  'oh',
  'blink',
  'blinkLeft',
  'blinkRight',
  'happy',
  'angry',
  'sad',
  'relaxed',
  'surprised',
  'neutral',
];

export const GAZE_EXPRESSION_NAMES: VrmExpressionName[] = [
  'lookUp',
  'lookDown',
  'lookLeft',
  'lookRight',
];

export type FacialMorphMap = Partial<Record<VrmExpressionName, number>>;

/**
 * Generates 14 genuine geometric morphTargets (morphAttributes.position) on the Head_Face geometry.
 * Every morph target displaces actual facial vertices (lips, jaw, eyelids, brows, cheeks) cleanly!
 */
export function buildFacialMorphTargets(
  headGeo: THREE.BufferGeometry,
  p: CharacterProportions
): FacialMorphMap {
  const posAttr = headGeo.attributes.position;
  const vCount = posAttr.count;
  const morphPositions: THREE.Float32BufferAttribute[] = [];
  const morphMap: FacialMorphMap = {};

  const mouthY = p.chinY + (p.headTopY - p.chinY) * 0.265;
  const eyeY = p.eyeY;
  const browY = p.eyeY + p.headRy * 0.24;
  const cheekY = p.eyeY - p.headRy * 0.22;

  const createMorph = (
    name: VrmExpressionName,
    deform: (x: number, y: number, z: number) => [number, number, number]
  ) => {
    const arr = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      // Only deform front face vertices (+Z)
      if (z > p.headRz * 0.15) {
        const [dx, dy, dz] = deform(x, y, z);
        arr[i * 3] = dx;
        arr[i * 3 + 1] = dy;
        arr[i * 3 + 2] = dz;
      }
    }
    const attr = new THREE.Float32BufferAttribute(arr, 3);
    attr.name = name;
    morphMap[name] = morphPositions.length;
    morphPositions.push(attr);
  };

  const gauss = (val: number, center: number, sigma: number) =>
    Math.exp(-Math.pow((val - center) / sigma, 2));

  // ---- 1. Lip-sync Visemes (aa, ih, ou, ee, oh) ----
  createMorph('aa', (x, y) => {
    const mX = gauss(x, 0, p.headRx * 0.32);
    const lower = gauss(y, mouthY - p.headRy * 0.07, p.headRy * 0.12);
    const upper = gauss(y, mouthY + p.headRy * 0.05, p.headRy * 0.07);
    return [0, mX * (-lower * 0.024 + upper * 0.006), -mX * lower * 0.008];
  });

  createMorph('ih', (x, y) => {
    const mX = gauss(x, 0, p.headRx * 0.42);
    const lip = gauss(y, mouthY, p.headRy * 0.08);
    return [Math.sign(x) * mX * lip * 0.014, -mX * gauss(y, mouthY - 0.01, 0.02) * 0.009, 0];
  });

  createMorph('ou', (x, y) => {
    const mX = gauss(x, 0, p.headRx * 0.34);
    const lip = gauss(y, mouthY, p.headRy * 0.09);
    return [-x * mX * lip * 0.28, -mX * gauss(y, mouthY - 0.01, 0.022) * 0.014, mX * lip * 0.016];
  });

  createMorph('ee', (x, y) => {
    const mX = gauss(x, 0, p.headRx * 0.44);
    const lip = gauss(y, mouthY, p.headRy * 0.085);
    return [Math.sign(x) * mX * lip * 0.018, mX * gauss(y, mouthY + 0.006, 0.018) * 0.006 - mX * gauss(y, mouthY - 0.012, 0.02) * 0.011, 0];
  });

  createMorph('oh', (x, y) => {
    const mX = gauss(x, 0, p.headRx * 0.32);
    const lip = gauss(y, mouthY, p.headRy * 0.11);
    return [-x * mX * lip * 0.2, -mX * gauss(y, mouthY - 0.015, 0.026) * 0.02, mX * lip * 0.012];
  });

  // ---- 2. Blinking (combined, left, right) ----
  const blinkSide = (x: number, y: number, targetSide: 1 | -1 | 0): [number, number, number] => {
    const lMask = targetSide >= 0 ? gauss(x, p.eyeOffsetX, p.eyeR * 1.4) : 0;
    const rMask = targetSide <= 0 ? gauss(x, -p.eyeOffsetX, p.eyeR * 1.4) : 0;
    const eyeMask = lMask + rMask;
    const upperLid = gauss(y, eyeY + p.eyeR * 0.75, p.eyeR * 0.75);
    return [0, -eyeMask * upperLid * p.eyeR * 1.15, eyeMask * upperLid * 0.007];
  };

  createMorph('blink', (x, y) => blinkSide(x, y, 0));
  createMorph('blinkLeft', (x, y) => blinkSide(x, y, 1));
  createMorph('blinkRight', (x, y) => blinkSide(x, y, -1));

  // ---- 3. Emotional Expressions (happy, angry, sad, relaxed, surprised, neutral) ----
  createMorph('happy', (x, y) => {
    const corner = gauss(Math.abs(x), p.headRx * 0.26, p.headRx * 0.16) * gauss(y, mouthY, p.headRy * 0.08);
    const cheek = gauss(Math.abs(x), p.headRx * 0.42, p.headRx * 0.2) * gauss(y, cheekY, p.headRy * 0.12);
    return [Math.sign(x) * corner * 0.01, corner * 0.014 + cheek * 0.007, cheek * 0.008];
  });

  createMorph('angry', (x, y) => {
    const innerBrow = gauss(Math.abs(x), p.headRx * 0.18, p.headRx * 0.16) * gauss(y, browY, p.headRy * 0.09);
    const frown = gauss(Math.abs(x), p.headRx * 0.25, p.headRx * 0.16) * gauss(y, mouthY, p.headRy * 0.08);
    return [-Math.sign(x) * innerBrow * 0.006, -innerBrow * 0.014 - frown * 0.009, innerBrow * 0.006];
  });

  createMorph('sad', (x, y) => {
    const innerBrow = gauss(Math.abs(x), p.headRx * 0.18, p.headRx * 0.15) * gauss(y, browY, p.headRy * 0.09);
    const outerBrow = gauss(Math.abs(x), p.headRx * 0.46, p.headRx * 0.16) * gauss(y, browY, p.headRy * 0.09);
    const frown = gauss(Math.abs(x), p.headRx * 0.25, p.headRx * 0.16) * gauss(y, mouthY, p.headRy * 0.08);
    return [0, innerBrow * 0.011 - outerBrow * 0.008 - frown * 0.011, 0];
  });

  createMorph('relaxed', (x, y) => {
    const [bx, by, bz] = blinkSide(x, y, 0);
    const smile = gauss(Math.abs(x), p.headRx * 0.25, p.headRx * 0.16) * gauss(y, mouthY, p.headRy * 0.08);
    return [bx, by * 0.45 + smile * 0.008, bz * 0.45];
  });

  createMorph('surprised', (x, y) => {
    const brow = gauss(Math.abs(x), p.eyeOffsetX, p.headRx * 0.24) * gauss(y, browY, p.headRy * 0.09);
    const mouth = gauss(x, 0, p.headRx * 0.3) * gauss(y, mouthY - 0.012, p.headRy * 0.1);
    return [0, brow * 0.015 - mouth * 0.018, mouth * 0.006];
  });

  createMorph('neutral', () => [0, 0, 0]);

  headGeo.morphAttributes.position = morphPositions;
  headGeo.morphTargetsRelative = true;
  return morphMap;
}

export type ExpressionWeights = Partial<Record<VrmExpressionName, number>>;

/** Applies expression weights (morph targets + eye gaze bone rotations + jaw bone assist) safely without conflicts */
export function applyFacialExpressions(rig: ProductionRiggedCharacter, weights: ExpressionWeights) {
  const influences = rig.headMesh.morphTargetInfluences;
  if (influences) {
    influences.fill(0);
    for (const name of MORPH_EXPRESSION_NAMES) {
      const idx = rig.facialMorphs[name];
      if (idx !== undefined) {
        influences[idx] = Math.max(0, Math.min(1, weights[name] ?? 0));
      }
    }
  }

  // Subtle jaw bone rotation synced with mouth-open visemes (aa / oh / surprised)
  const jawOpen = Math.min(
    1,
    (weights.aa ?? 0) * 0.85 + (weights.oh ?? 0) * 0.65 + (weights.surprised ?? 0) * 0.45 + (weights.ee ?? 0) * 0.3
  );
  const jawEuler = new THREE.Euler(jawOpen * 0.24, 0, 0, 'XYZ');
  rig.bonesMap.jaw.quaternion
    .copy(rig.restLocalQuaternions.jaw)
    .multiply(new THREE.Quaternion().setFromEuler(jawEuler));

  // Eye bone gaze rotation (lookUp / lookDown / lookLeft / lookRight)
  const pitch = ((weights.lookDown ?? 0) - (weights.lookUp ?? 0)) * 0.28;
  const yaw = ((weights.lookLeft ?? 0) - (weights.lookRight ?? 0)) * 0.34;
  const eyeQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'XYZ'));
  rig.bonesMap.leftEye.quaternion.copy(rig.restLocalQuaternions.leftEye).multiply(eyeQ);
  rig.bonesMap.rightEye.quaternion.copy(rig.restLocalQuaternions.rightEye).multiply(eyeQ);
}

// ============================================================================
// REAL AUDIO-DRIVEN FORMANT LIP-SYNC ENGINE (Web Audio API)
// ============================================================================

export class AudioLipSyncEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private sourceNode: MediaElementAudioSourceNode | MediaStreamAudioSourceNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private stream: MediaStream | null = null;
  private smooth = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };

  public isActive(): boolean {
    return this.analyser !== null;
  }

  public async startFromFile(file: File): Promise<HTMLAudioElement> {
    this.stop();
    const url = URL.createObjectURL(file);
    const audio = new Audio(url);
    audio.crossOrigin = 'anonymous';
    audio.loop = true;

    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.65;

    const src = ctx.createMediaElementSource(audio);
    src.connect(analyser);
    analyser.connect(ctx.destination);

    this.ctx = ctx;
    this.analyser = analyser;
    this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.sourceNode = src;
    this.audioEl = audio;
    await audio.play();
    return audio;
  }

  public async startFromMicrophone(): Promise<void> {
    this.stop();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.65;

    const src = ctx.createMediaStreamSource(stream);
    src.connect(analyser);

    this.ctx = ctx;
    this.analyser = analyser;
    this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.sourceNode = src;
    this.stream = stream;
  }

  /** Computes smooth viseme weights from real-time spectral formant bands */
  public sampleVisemes(): ExpressionWeights {
    if (!this.analyser || !this.freqData || !this.ctx) return {};
    this.analyser.getByteFrequencyData(this.freqData);

    const sr = this.ctx.sampleRate;
    const binHz = sr / this.analyser.fftSize;
    const bandEnergy = (loHz: number, hiHz: number) => {
      const i0 = Math.max(0, Math.floor(loHz / binHz));
      const i1 = Math.min(this.freqData!.length - 1, Math.ceil(hiHz / binHz));
      let sum = 0;
      for (let i = i0; i <= i1; i++) sum += this.freqData![i];
      return sum / Math.max(1, (i1 - i0 + 1) * 255);
    };

    const low = bandEnergy(180, 520); // F1 low (ou / oh)
    const mid = bandEnergy(520, 1400); // F1/F2 mid (aa / oh)
    const high = bandEnergy(1400, 3200); // F2 high (ee / ih)
    const volume = Math.min(1, (low + mid + high) * 1.45);

    const target = {
      aa: volume > 0.08 ? Math.min(1, mid * 2.1) : 0,
      oh: volume > 0.08 ? Math.min(1, low * 1.7 * (1 - high)) : 0,
      ou: volume > 0.08 ? Math.min(1, low * 1.4 * Math.max(0, 0.6 - mid)) : 0,
      ee: volume > 0.08 ? Math.min(1, high * 1.9 * (1 - low * 0.5)) : 0,
      ih: volume > 0.08 ? Math.min(1, high * 1.3 * mid * 1.6) : 0,
    };

    const alpha = 0.35;
    (Object.keys(this.smooth) as (keyof typeof this.smooth)[]).forEach((k) => {
      this.smooth[k] = this.smooth[k] * (1 - alpha) + target[k] * alpha;
    });
    return { ...this.smooth };
  }

  public stop() {
    if (this.audioEl) {
      this.audioEl.pause();
      if (this.audioEl.src.startsWith('blob:')) URL.revokeObjectURL(this.audioEl.src);
      this.audioEl = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.sourceNode?.disconnect();
    this.sourceNode = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
    this.freqData = null;
  }
}

// ============================================================================
// REAL SPRING-BONE SECONDARY MOTION PHYSICS SOLVER (VRM 1.0 VRMC_springBone)
// ============================================================================

export interface SpringBoneSettings {
  enabled: boolean;
  stiffness: number; // 0.2 .. 3.0
  gravityPower: number; // 0 .. 1.5
  dragForce: number; // 0.1 .. 0.9
  hitRadius: number; // collider radius meters
}

export const DEFAULT_SPRING_SETTINGS: SpringBoneSettings = {
  enabled: true,
  stiffness: 1.25,
  gravityPower: 0.45,
  dragForce: 0.42,
  hitRadius: 0.025,
};

interface SpringJointState {
  boneName: HumanoidBoneName;
  prevTailWorld: THREE.Vector3;
  currTailWorld: THREE.Vector3;
  boneLength: number;
  restLocalDir: THREE.Vector3;
}

export class SpringBonePhysics {
  private joints: SpringJointState[] = [];
  private tmpParentWorldPos = new THREE.Vector3();
  private tmpParentWorldQuat = new THREE.Quaternion();
  private tmpTarget = new THREE.Vector3();
  private tmpNext = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpColliderCenter = new THREE.Vector3();

  constructor(rig: ProductionRiggedCharacter) {
    const chainBones: HumanoidBoneName[] = [
      'hairBack1',
      'hairBack2',
      'hairLeft1',
      'hairLeft2',
      'hairRight1',
      'hairRight2',
    ];
    rig.rootGroup.updateMatrixWorld(true);
    for (const name of chainBones) {
      const bone = rig.bonesMap[name];
      const worldPos = new THREE.Vector3();
      bone.getWorldPosition(worldPos);
      const tail = worldPos.clone().add(new THREE.Vector3(0, -0.09, 0));
      this.joints.push({
        boneName: name,
        prevTailWorld: tail.clone(),
        currTailWorld: tail.clone(),
        boneLength: 0.09,
        restLocalDir: new THREE.Vector3(0, -1, 0),
      });
    }
  }

  public update(rig: ProductionRiggedCharacter, dt: number, settings: SpringBoneSettings) {
    if (!settings.enabled) return;
    const clampedDt = Math.min(0.033, Math.max(0.001, dt));
    rig.rootGroup.updateMatrixWorld(true);

    // Head & UpperChest sphere colliders so hair never clips into skull or torso
    const headCol = new THREE.Vector3();
    rig.bonesMap.head.getWorldPosition(headCol);
    headCol.y += rig.proportions.headRy * 0.25;
    const headRad = rig.proportions.headRx * 0.92;

    const chestCol = new THREE.Vector3();
    rig.bonesMap.upperChest.getWorldPosition(chestCol);
    const chestRad = rig.proportions.chestRx * 0.85;

    for (const j of this.joints) {
      const bone = rig.bonesMap[j.boneName];
      const parent = bone.parent;
      if (!parent) continue;

      bone.getWorldPosition(this.tmpParentWorldPos);
      parent.getWorldQuaternion(this.tmpParentWorldQuat);

      // Desired rest tail direction in world space
      const worldRestDir = j.restLocalDir.clone().applyQuaternion(this.tmpParentWorldQuat).normalize();
      this.tmpTarget.copy(this.tmpParentWorldPos).addScaledVector(worldRestDir, j.boneLength);

      // Verlet integration with drag + stiffness + gravity
      const vel = j.currTailWorld.clone().sub(j.prevTailWorld).multiplyScalar(1 - settings.dragForce);
      const stiffForce = this.tmpTarget.clone().sub(j.currTailWorld).multiplyScalar(settings.stiffness * clampedDt * 10);
      const gravForce = new THREE.Vector3(0, -settings.gravityPower * clampedDt * 0.35, 0);

      this.tmpNext.copy(j.currTailWorld).add(vel).add(stiffForce).add(gravForce);

      // Enforce constant bone length
      this.tmpDir.subVectors(this.tmpNext, this.tmpParentWorldPos).normalize();
      this.tmpNext.copy(this.tmpParentWorldPos).addScaledVector(this.tmpDir, j.boneLength);

      // Resolve head & chest sphere collisions
      for (const [colCenter, colR] of [
        [headCol, headRad],
        [chestCol, chestRad],
      ] as [THREE.Vector3, number][]) {
        this.tmpColliderCenter.subVectors(this.tmpNext, colCenter);
        const minDist = colR + settings.hitRadius;
        const dist = this.tmpColliderCenter.length();
        if (dist > 1e-5 && dist < minDist) {
          this.tmpNext.copy(colCenter).addScaledVector(this.tmpColliderCenter.normalize(), minDist);
          this.tmpDir.subVectors(this.tmpNext, this.tmpParentWorldPos).normalize();
          this.tmpNext.copy(this.tmpParentWorldPos).addScaledVector(this.tmpDir, j.boneLength);
        }
      }

      j.prevTailWorld.copy(j.currTailWorld);
      j.currTailWorld.copy(this.tmpNext);

      // Convert world tail direction into local rotation quaternion
      const localDir = this.tmpDir
        .clone()
        .applyQuaternion(this.tmpParentWorldQuat.clone().invert())
        .normalize();
      const rot = new THREE.Quaternion().setFromUnitVectors(j.restLocalDir, localDir);
      bone.quaternion.copy(rig.restLocalQuaternions[j.boneName]).multiply(rot);
    }
  }
}
