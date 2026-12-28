// Production 61-Bone Character Animation Engine:
// - 14 distinct Procedural Animations (clearly marked as procedural) with finger articulation & gestures
// - Automatic natural blinking & facial expression tracks
// - CMU MoCap (.bvh) Importer, Retargeter & Exporter (61-bone aware)
// - Real THREE.AnimationClip baker (QuaternionKeyframeTrack + VectorKeyframeTrack) for GLB & VRMA export

import * as THREE from 'three';
import {
  HUMANOID_BONE_DEFS,
  type HumanoidBoneName,
  type ProductionRiggedCharacter,
  restoreCanonicalTPose,
} from './humanoidRig';
import { applyFacialExpressions, type ExpressionWeights } from './facialEngine';

export type MotionId =
  | 'tpose'
  | 'apose'
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'sit'
  | 'standUp'
  | 'sleep'
  | 'dance'
  | 'turn'
  | 'wave'
  | 'talk'
  | 'point'
  | 'fight';

export interface MotionPreset {
  id: MotionId;
  label: string;
  source: 'canonical' | 'procedural';
  cycleDuration: number;
  description: string;
}

export const MOTION_PRESETS: MotionPreset[] = [
  { id: 'idle', label: 'Idle', source: 'procedural', cycleDuration: 3.2, description: 'Natural breathing, weight shift & relaxed hands' },
  { id: 'walk', label: 'Walk', source: 'procedural', cycleDuration: 1.08, description: 'Full-body bipedal walk cycle with arm swing' },
  { id: 'run', label: 'Run', source: 'procedural', cycleDuration: 0.7, description: 'Forward-leaning running stride' },
  { id: 'sprint', label: 'Sprint', source: 'procedural', cycleDuration: 0.52, description: 'High-tempo sprint with clenched fists' },
  { id: 'jump', label: 'Jump', source: 'procedural', cycleDuration: 1.35, description: 'Anticipation crouch, airborne arc & landing' },
  { id: 'sit', label: 'Sit', source: 'procedural', cycleDuration: 2.8, description: 'Seated posture with relaxed hands & breathing' },
  { id: 'standUp', label: 'Stand Up', source: 'procedural', cycleDuration: 2.2, description: 'Transition from seated to upright stance' },
  { id: 'sleep', label: 'Lying Down', source: 'procedural', cycleDuration: 3.6, description: 'Horizontal resting pose with gentle breathing' },
  { id: 'dance', label: 'Dance', source: 'procedural', cycleDuration: 1.6, description: 'Rhythmic groove with hips, arms & head bob' },
  { id: 'turn', label: 'Turn', source: 'procedural', cycleDuration: 2.4, description: 'Smooth 360° pivot step in place' },
  { id: 'wave', label: 'Wave', source: 'procedural', cycleDuration: 1.8, description: 'Friendly raised-hand greeting with open fingers' },
  { id: 'talk', label: 'Talk', source: 'procedural', cycleDuration: 2.4, description: 'Expressive hand gestures & speaking visemes' },
  { id: 'point', label: 'Point', source: 'procedural', cycleDuration: 2.0, description: 'Extended index finger pointing gesture' },
  { id: 'fight', label: 'Fight', source: 'procedural', cycleDuration: 1.2, description: 'Combat guard stance & alternating jabs' },
  { id: 'apose', label: 'A-Pose', source: 'canonical', cycleDuration: 1.0, description: 'Relaxed 45° A-pose preview' },
  { id: 'tpose', label: 'T-Pose', source: 'canonical', cycleDuration: 1.0, description: 'Canonical VRM 1.0 rest T-pose' },
];

export interface EvaluatedPose {
  hipOffset: [number, number, number];
  rotations: Partial<Record<HumanoidBoneName, [number, number, number]>>; // Euler XYZ radians
  expressions?: ExpressionWeights;
}

/** Helper to curl all 4 main fingers + thumb on Left (+1) or Right (-1) hand */
function setHandCurl(
  rot: Partial<Record<HumanoidBoneName, [number, number, number]>>,
  side: 'left' | 'right',
  curl: number, // 0 = flat open, 1 = fist
  pointIndex = false
) {
  const s = side === 'left' ? -1 : 1; // curl direction around Z in canonical T-pose
  const fingers = ['Index', 'Middle', 'Ring', 'Little'] as const;
  for (const f of fingers) {
    const c = pointIndex && f === 'Index' ? 0.04 : curl;
    rot[`${side}${f}Proximal` as HumanoidBoneName] = [0, 0, s * c * 1.15];
    rot[`${side}${f}Intermediate` as HumanoidBoneName] = [0, 0, s * c * 1.25];
    rot[`${side}${f}Distal` as HumanoidBoneName] = [0, 0, s * c * 0.9];
  }
  rot[`${side}ThumbMetacarpal` as HumanoidBoneName] = [0.2 * curl, -s * 0.35 * curl, s * 0.35 * curl];
  rot[`${side}ThumbProximal` as HumanoidBoneName] = [0, -s * 0.45 * curl, s * 0.35 * curl];
  rot[`${side}ThumbDistal` as HumanoidBoneName] = [0, -s * 0.55 * curl, 0];
}

/** Evaluates a full 61-bone pose relative to canonical T-pose (where arms are horizontal along ±X) */
export function evaluateMotionPose(motionId: MotionId, timeSec: number): EvaluatedPose {
  const rot: Partial<Record<HumanoidBoneName, [number, number, number]>> = {};
  let hipOffset: [number, number, number] = [0, 0, 0];
  let expressions: ExpressionWeights | undefined;

  if (motionId === 'tpose') return { hipOffset, rotations: rot };

  // In canonical T-pose, lowering arms to side requires Z rotation:
  // Left arm (+X) rotates -Z (~ -1.25 rad) to hang down; Right arm (-X) rotates +Z (~ +1.25 rad)
  const armDown = 1.22;
  const s = (freq: number, phase = 0) => Math.sin(timeSec * Math.PI * 2 * freq + phase);
  const c = (freq: number, phase = 0) => Math.cos(timeSec * Math.PI * 2 * freq + phase);

  switch (motionId) {
    case 'apose': {
      rot.leftUpperArm = [0, 0, -0.75];
      rot.rightUpperArm = [0, 0, 0.75];
      setHandCurl(rot, 'left', 0.15);
      setHandCurl(rot, 'right', 0.15);
      break;
    }

    case 'idle': {
      const f = 1 / 3.2;
      const b = s(f);
      hipOffset = [s(f * 0.5) * 0.012, b * 0.012, 0];
      rot.spine = [b * 0.025, 0, s(f * 0.5) * 0.02];
      rot.chest = [b * 0.03, 0, 0];
      rot.head = [-b * 0.02, s(f * 0.5) * 0.08, 0];
      rot.leftShoulder = [0, 0, -0.04 + b * 0.02];
      rot.rightShoulder = [0, 0, 0.04 - b * 0.02];
      rot.leftUpperArm = [0.06, 0, -(armDown + b * 0.03)];
      rot.rightUpperArm = [0.06, 0, armDown + b * 0.03];
      rot.leftLowerArm = [0, 0.22, -0.1];
      rot.rightLowerArm = [0, -0.22, 0.1];
      setHandCurl(rot, 'left', 0.25);
      setHandCurl(rot, 'right', 0.25);
      break;
    }

    case 'walk': {
      const f = 1 / 1.08;
      const sw = s(f);
      const liftL = Math.max(0, c(f));
      const liftR = Math.max(0, -c(f));
      hipOffset = [0, Math.abs(sw) * 0.04 - 0.02, 0];
      rot.hips = [0.04, sw * 0.1, sw * 0.04];
      rot.spine = [0.03, -sw * 0.12, -sw * 0.03];
      rot.upperChest = [0.02, -sw * 0.08, 0];
      rot.head = [-0.04, sw * 0.06, 0];

      rot.leftUpperLeg = [-sw * 0.52, 0, 0.02];
      rot.leftLowerLeg = [liftL * 0.75 + 0.08, 0, 0];
      rot.leftFoot = [-liftL * 0.24, 0, 0];
      rot.rightUpperLeg = [sw * 0.52, 0, -0.02];
      rot.rightLowerLeg = [liftR * 0.75 + 0.08, 0, 0];
      rot.rightFoot = [-liftR * 0.24, 0, 0];

      rot.leftUpperArm = [0, -sw * 0.45, -armDown];
      rot.leftLowerArm = [0, 0.28 + Math.max(0, -sw) * 0.35, 0];
      rot.rightUpperArm = [0, -sw * 0.45, armDown];
      rot.rightLowerArm = [0, -0.28 - Math.max(0, sw) * 0.35, 0];
      setHandCurl(rot, 'left', 0.35);
      setHandCurl(rot, 'right', 0.35);
      break;
    }

    case 'run':
    case 'sprint': {
      const isSprint = motionId === 'sprint';
      const f = isSprint ? 1 / 0.52 : 1 / 0.7;
      const sw = s(f);
      const liftL = Math.max(0, c(f));
      const liftR = Math.max(0, -c(f));
      const amp = isSprint ? 1.05 : 0.85;
      hipOffset = [0, Math.abs(sw) * (isSprint ? 0.1 : 0.08) - 0.04, 0];
      rot.hips = [isSprint ? 0.24 : 0.15, sw * 0.16, sw * 0.05];
      rot.spine = [isSprint ? 0.18 : 0.12, -sw * 0.2, 0];
      rot.head = [isSprint ? -0.26 : -0.16, sw * 0.08, 0];

      rot.leftUpperLeg = [-sw * amp - 0.14, 0, 0.02];
      rot.leftLowerLeg = [liftL * 1.32 + 0.2, 0, 0];
      rot.rightUpperLeg = [sw * amp - 0.14, 0, -0.02];
      rot.rightLowerLeg = [liftR * 1.32 + 0.2, 0, 0];

      rot.leftUpperArm = [0, -sw * 0.85, -1.18];
      rot.leftLowerArm = [0, 1.25, 0];
      rot.rightUpperArm = [0, -sw * 0.85, 1.18];
      rot.rightLowerArm = [0, -1.25, 0];
      setHandCurl(rot, 'left', isSprint ? 0.95 : 0.7);
      setHandCurl(rot, 'right', isSprint ? 0.95 : 0.7);
      break;
    }

    case 'jump': {
      const u = (timeSec % 1.35) / 1.35;
      let yOff = 0;
      let crouch = 0;
      let armsUp = 0;
      if (u < 0.22) {
        const k = Math.sin((u / 0.22) * Math.PI * 0.5);
        crouch = k;
        yOff = -0.2 * k;
        armsUp = -0.3 * k;
      } else if (u < 0.72) {
        const k = Math.sin(((u - 0.22) / 0.5) * Math.PI);
        yOff = k * 0.44;
        crouch = 0.3 * k;
        armsUp = k * 1.45;
      } else {
        const k = Math.sin(((u - 0.72) / 0.28) * Math.PI);
        crouch = k * 0.75;
        yOff = -0.15 * k;
      }
      hipOffset = [0, yOff, 0];
      rot.hips = [crouch * 0.14, 0, 0];
      rot.spine = [crouch * 0.12, 0, 0];
      rot.leftUpperLeg = [-crouch * 0.8, 0, 0.04];
      rot.leftLowerLeg = [crouch * 1.3, 0, 0];
      rot.rightUpperLeg = [-crouch * 0.8, 0, -0.04];
      rot.rightLowerLeg = [crouch * 1.3, 0, 0];
      rot.leftUpperArm = [0, 0.25, -armDown + armsUp];
      rot.rightUpperArm = [0, -0.25, armDown - armsUp];
      setHandCurl(rot, 'left', 0.2);
      setHandCurl(rot, 'right', 0.2);
      break;
    }

    case 'sit': {
      const b = s(1 / 2.8);
      hipOffset = [0, -0.36, -0.06];
      rot.spine = [0.06 + b * 0.025, 0, 0];
      rot.head = [-0.04, b * 0.08, 0];
      rot.leftUpperLeg = [-1.42, 0.08, 0.05];
      rot.leftLowerLeg = [1.45, 0, 0];
      rot.rightUpperLeg = [-1.42, -0.08, -0.05];
      rot.rightLowerLeg = [1.45, 0, 0];
      rot.leftUpperArm = [0, 0.42, -1.12];
      rot.leftLowerArm = [0, 0.55, 0];
      rot.rightUpperArm = [0, -0.42, 1.12];
      rot.rightLowerArm = [0, -0.55, 0];
      setHandCurl(rot, 'left', 0.22);
      setHandCurl(rot, 'right', 0.22);
      break;
    }

    case 'standUp': {
      const k = 0.5 - 0.5 * Math.cos(((timeSec % 2.2) / 2.2) * Math.PI * 2); // 0=seated -> 1=standing -> 0
      const sitAmt = 1 - k;
      hipOffset = [0, -0.36 * sitAmt, -0.05 * sitAmt];
      rot.spine = [0.22 * Math.sin(k * Math.PI) + 0.06 * sitAmt, 0, 0];
      rot.leftUpperLeg = [-1.4 * sitAmt, 0, 0.04];
      rot.leftLowerLeg = [1.42 * sitAmt, 0, 0];
      rot.rightUpperLeg = [-1.4 * sitAmt, 0, -0.04];
      rot.rightLowerLeg = [1.42 * sitAmt, 0, 0];
      rot.leftUpperArm = [0, 0.45 * sitAmt, -armDown];
      rot.rightUpperArm = [0, -0.45 * sitAmt, armDown];
      setHandCurl(rot, 'left', 0.25);
      setHandCurl(rot, 'right', 0.25);
      break;
    }

    case 'sleep': {
      const b = s(1 / 3.6);
      hipOffset = [0, -0.42, 0.1];
      rot.hips = [-Math.PI / 2, 0, 0];
      rot.chest = [b * 0.04, 0, 0];
      rot.head = [0.1, 0.18 + b * 0.03, 0.05];
      rot.leftUpperArm = [0, 0.1, -1.25];
      rot.rightUpperArm = [0, -0.1, 1.25];
      rot.leftLowerLeg = [0.12, 0, 0];
      rot.rightLowerLeg = [0.16, 0, 0];
      expressions = { relaxed: 0.9, blink: 0.85 };
      setHandCurl(rot, 'left', 0.18);
      setHandCurl(rot, 'right', 0.18);
      break;
    }

    case 'dance': {
      const f = 1 / 1.6;
      const beat = s(f * 2);
      const gr = s(f);
      const bounce = Math.abs(beat) * 0.075;
      hipOffset = [gr * 0.08, -bounce, 0];
      rot.hips = [0.05, gr * 0.26, -gr * 0.12];
      rot.spine = [0.04, -gr * 0.2, gr * 0.12];
      rot.head = [beat * 0.12, gr * 0.14, -gr * 0.1];
      rot.leftUpperArm = [0, 0.65 + gr * 0.35, -0.35 + beat * 0.4];
      rot.leftLowerArm = [0, 0.95 + beat * 0.35, 0];
      rot.rightUpperArm = [0, -0.65 + gr * 0.35, 0.35 - beat * 0.4];
      rot.rightLowerArm = [0, -0.95 - beat * 0.35, 0];
      rot.leftUpperLeg = [-bounce * 2.2, 0, 0.06];
      rot.leftLowerLeg = [bounce * 4.2, 0, 0];
      rot.rightUpperLeg = [-bounce * 2.2, 0, -0.06];
      rot.rightLowerLeg = [bounce * 4.2, 0, 0];
      expressions = { happy: 0.75 };
      setHandCurl(rot, 'left', 0.3);
      setHandCurl(rot, 'right', 0.3);
      break;
    }

    case 'turn': {
      const angle = ((timeSec % 2.4) / 2.4) * Math.PI * 2;
      const stepL = Math.max(0, s(2 / 2.4));
      const stepR = Math.max(0, -s(2 / 2.4));
      hipOffset = [0, (stepL + stepR) * 0.03, 0];
      rot.hips = [0, angle, 0];
      rot.leftUpperLeg = [-stepL * 0.35, 0, 0];
      rot.leftLowerLeg = [stepL * 0.55, 0, 0];
      rot.rightUpperLeg = [-stepR * 0.35, 0, 0];
      rot.rightLowerLeg = [stepR * 0.55, 0, 0];
      rot.leftUpperArm = [0, 0.12, -armDown];
      rot.rightUpperArm = [0, -0.12, armDown];
      setHandCurl(rot, 'left', 0.25);
      setHandCurl(rot, 'right', 0.25);
      break;
    }

    case 'wave': {
      const w = s(1 / 0.85);
      rot.spine = [0, -0.08, 0.04];
      rot.head = [0, 0.1, -0.06];
      rot.rightUpperArm = [0, -0.25, -0.45];
      rot.rightLowerArm = [0, -0.35, -1.05 + w * 0.45];
      rot.rightHand = [0, 0, w * 0.25];
      rot.leftUpperArm = [0, 0.08, -armDown];
      expressions = { happy: 0.85 };
      setHandCurl(rot, 'right', 0.04); // Open friendly waving hand
      setHandCurl(rot, 'left', 0.25);
      break;
    }

    case 'talk': {
      const g1 = s(1 / 2.4);
      const g2 = s(1 / 1.2, 0.8);
      rot.spine = [0.03, g1 * 0.08, 0];
      rot.head = [g2 * 0.08, g1 * 0.12, g1 * 0.05];
      rot.leftUpperArm = [0, 0.48 + g1 * 0.18, -1.05 + g2 * 0.14];
      rot.leftLowerArm = [0, 1.05 + g2 * 0.25, 0];
      rot.rightUpperArm = [0, -0.48 + g2 * 0.18, 1.05 - g1 * 0.14];
      rot.rightLowerArm = [0, -1.05 - g1 * 0.25, 0];
      const talkOpen = Math.max(0, Math.sin(timeSec * 11) * 0.5 + Math.sin(timeSec * 17) * 0.4);
      expressions = { aa: talkOpen * 0.75, oh: Math.max(0, Math.cos(timeSec * 8)) * 0.4, happy: 0.35 };
      setHandCurl(rot, 'left', 0.2);
      setHandCurl(rot, 'right', 0.2);
      break;
    }

    case 'point': {
      const b = s(1 / 2.0);
      rot.spine = [0, -0.14, 0];
      rot.head = [0, 0.14, 0];
      rot.rightUpperArm = [0, -1.35, 0.15 + b * 0.04];
      rot.rightLowerArm = [0, -0.15, 0];
      rot.leftUpperArm = [0, 0.1, -armDown];
      setHandCurl(rot, 'right', 0.92, true); // Index finger extended, others curled!
      setHandCurl(rot, 'left', 0.3);
      break;
    }

    case 'fight': {
      const jab = Math.max(0, s(1 / 1.2));
      const bob = Math.abs(s(1 / 0.6)) * 0.05;
      hipOffset = [0, -0.09 - bob, 0];
      rot.hips = [0.1, -0.35, 0];
      rot.spine = [0.1, 0.22 + jab * 0.28, 0];
      rot.leftUpperLeg = [-0.32, 0.12, 0.08];
      rot.leftLowerLeg = [0.48, 0, 0];
      rot.rightUpperLeg = [0.22, -0.12, -0.08];
      rot.rightLowerLeg = [0.32, 0, 0];
      rot.leftUpperArm = [0, 0.95 + jab * 0.55, -0.65 + jab * 0.45];
      rot.leftLowerArm = [0, 1.45 - jab * 1.25, 0];
      rot.rightUpperArm = [0, -0.85, 0.75];
      rot.rightLowerArm = [0, -1.55, 0];
      expressions = { angry: 0.75 };
      setHandCurl(rot, 'left', 1.0); // Clenched fists!
      setHandCurl(rot, 'right', 1.0);
      break;
    }
  }

  return { hipOffset, rotations: rot, expressions };
}

/** Applies a motion frame + optional expression override + automatic natural blinking */
export function applyProductionMotion(
  rig: ProductionRiggedCharacter,
  motionId: MotionId,
  timeSec: number,
  manualExpressions?: ExpressionWeights,
  autoBlink = true
) {
  restoreCanonicalTPose(rig);
  const pose = evaluateMotionPose(motionId, timeSec);

  rig.bonesMap.hips.position.set(
    rig.restLocalPositions.hips.x + pose.hipOffset[0],
    rig.restLocalPositions.hips.y + pose.hipOffset[1],
    rig.restLocalPositions.hips.z + pose.hipOffset[2]
  );

  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  const q = new THREE.Quaternion();
  for (const [bName, angles] of Object.entries(pose.rotations)) {
    if (!angles) continue;
    const bone = rig.bonesMap[bName as HumanoidBoneName];
    if (!bone) continue;
    euler.set(angles[0], angles[1], angles[2], 'XYZ');
    q.setFromEuler(euler);
    bone.quaternion.copy(rig.restLocalQuaternions[bName as HumanoidBoneName]).multiply(q);
  }

  // Merge automatic blink + motion expression + user sliders/lip-sync
  const combinedExpr: ExpressionWeights = { ...(pose.expressions ?? {}) };
  if (autoBlink && motionId !== 'sleep' && motionId !== 'tpose') {
    const blinkCycle = timeSec % 4.2;
    if (blinkCycle > 4.02) {
      combinedExpr.blink = Math.max(combinedExpr.blink ?? 0, Math.sin(((blinkCycle - 4.02) / 0.18) * Math.PI));
    }
  }
  if (manualExpressions) {
    for (const [k, v] of Object.entries(manualExpressions)) {
      if (v && v > 0.001) {
        combinedExpr[k as keyof ExpressionWeights] = Math.max(combinedExpr[k as keyof ExpressionWeights] ?? 0, v);
      }
    }
  }
  applyFacialExpressions(rig, combinedExpr);
}

/** Bakes any procedural motion into a real standards-compliant THREE.AnimationClip for GLB / VRMA export! */
export function bakeProductionAnimationClip(
  rig: ProductionRiggedCharacter,
  motionId: MotionId,
  fps = 30
): THREE.AnimationClip {
  const preset = MOTION_PRESETS.find((p) => p.id === motionId);
  const duration = preset?.cycleDuration ?? 2.0;
  const frameCount = Math.max(12, Math.round(duration * fps));
  const times = new Float32Array(frameCount + 1);

  const hipPositions = new Float32Array((frameCount + 1) * 3);
  const boneQuats = new Map<HumanoidBoneName, Float32Array>();

  // Only emit tracks for bones that actually move during this clip (keeps GLB clean & compact!)
  const activeBones = new Set<HumanoidBoneName>();
  for (let f = 0; f <= frameCount; f++) {
    const t = (f / frameCount) * duration;
    const pose = evaluateMotionPose(motionId, t);
    for (const b of Object.keys(pose.rotations)) activeBones.add(b as HumanoidBoneName);
  }
  for (const b of activeBones) boneQuats.set(b, new Float32Array((frameCount + 1) * 4));

  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  const q = new THREE.Quaternion();

  for (let f = 0; f <= frameCount; f++) {
    const t = (f / frameCount) * duration;
    times[f] = t;
    const pose = evaluateMotionPose(motionId, t);

    hipPositions[f * 3] = rig.restLocalPositions.hips.x + pose.hipOffset[0];
    hipPositions[f * 3 + 1] = rig.restLocalPositions.hips.y + pose.hipOffset[1];
    hipPositions[f * 3 + 2] = rig.restLocalPositions.hips.z + pose.hipOffset[2];

    for (const b of activeBones) {
      const angles = pose.rotations[b] ?? [0, 0, 0];
      euler.set(angles[0], angles[1], angles[2], 'XYZ');
      q.copy(rig.restLocalQuaternions[b]).multiply(new THREE.Quaternion().setFromEuler(euler));
      const arr = boneQuats.get(b)!;
      arr[f * 4] = q.x;
      arr[f * 4 + 1] = q.y;
      arr[f * 4 + 2] = q.z;
      arr[f * 4 + 3] = q.w;
    }
  }

  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack('hips.position', times, hipPositions),
  ];
  for (const [b, arr] of boneQuats.entries()) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, arr));
  }

  return new THREE.AnimationClip(`CharForge_${motionId}`, duration, tracks);
}

// ============================================================================
// CMU MOTION CAPTURE (.BVH) PARSER, RETARGETER & EXPORTER (61-BONE COMPATIBLE)
// ============================================================================

export interface BvhJoint {
  name: string;
  target: HumanoidBoneName | null;
  channels: string[];
  offset: number;
}

export interface BvhMotionClip {
  name: string;
  frameTime: number;
  frameCount: number;
  joints: BvhJoint[];
  frames: Float32Array[];
}

function mapBvhJointName(raw: string): HumanoidBoneName | null {
  const n = raw.toLowerCase().replace(/^mixamorig:?/, '').replace(/[^a-z0-9]/g, '');
  const table: Record<string, HumanoidBoneName> = {
    hips: 'hips',
    root: 'hips',
    pelvis: 'hips',
    spine: 'spine',
    lowerback: 'spine',
    spine1: 'chest',
    chest: 'chest',
    spine2: 'upperChest',
    upperback: 'upperChest',
    thorax: 'upperChest',
    neck: 'neck',
    neck1: 'neck',
    head: 'head',
    jaw: 'jaw',
    leftshoulder: 'leftShoulder',
    lcollar: 'leftShoulder',
    leftarm: 'leftUpperArm',
    leftupperarm: 'leftUpperArm',
    lhumerus: 'leftUpperArm',
    leftforearm: 'leftLowerArm',
    leftlowerarm: 'leftLowerArm',
    lradius: 'leftLowerArm',
    lefthand: 'leftHand',
    lwrist: 'leftHand',
    rightshoulder: 'rightShoulder',
    rcollar: 'rightShoulder',
    rightarm: 'rightUpperArm',
    rightupperarm: 'rightUpperArm',
    rhumerus: 'rightUpperArm',
    rightforearm: 'rightLowerArm',
    rightlowerarm: 'rightLowerArm',
    rradius: 'rightLowerArm',
    righthand: 'rightHand',
    rwrist: 'rightHand',
    leftupleg: 'leftUpperLeg',
    leftupperleg: 'leftUpperLeg',
    lfemur: 'leftUpperLeg',
    leftleg: 'leftLowerLeg',
    leftlowerleg: 'leftLowerLeg',
    ltibia: 'leftLowerLeg',
    leftfoot: 'leftFoot',
    lfoot: 'leftFoot',
    lefttoebase: 'leftToes',
    lefttoes: 'leftToes',
    rightupleg: 'rightUpperLeg',
    rightupperleg: 'rightUpperLeg',
    rfemur: 'rightUpperLeg',
    rightleg: 'rightLowerLeg',
    rightlowerleg: 'rightLowerLeg',
    rtibia: 'rightLowerLeg',
    rightfoot: 'rightFoot',
    rfoot: 'rightFoot',
    righttoebase: 'rightToes',
    righttoes: 'rightToes',
  };
  return table[n] ?? null;
}

export function parseProductionBvh(text: string, filename = 'cmu-motion.bvh'): BvhMotionClip {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const joints: BvhJoint[] = [];
  let offset = 0;
  let motionStart = -1;
  let frameTime = 1 / 30;
  let inEndSite = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('MOTION')) {
      motionStart = i + 1;
      break;
    }
    if (line.startsWith('End Site')) {
      inEndSite = true;
      continue;
    }
    if (line === '}') {
      inEndSite = false;
      continue;
    }
    if (!inEndSite && (line.startsWith('ROOT ') || line.startsWith('JOINT '))) {
      const name = line.split(/\s+/)[1] || 'Joint';
      joints.push({ name, target: mapBvhJointName(name), channels: [], offset });
    } else if (!inEndSite && line.startsWith('CHANNELS ') && joints.length > 0) {
      const parts = line.split(/\s+/);
      const count = parseInt(parts[1], 10) || 0;
      const ch = parts.slice(2, 2 + count);
      joints[joints.length - 1].channels = ch;
      joints[joints.length - 1].offset = offset;
      offset += ch.length;
    }
  }
  if (motionStart < 0) throw new Error('Invalid BVH: missing MOTION header.');

  const frames: Float32Array[] = [];
  for (let i = motionStart; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('Frames:')) continue;
    if (line.startsWith('Frame Time:')) {
      frameTime = parseFloat(line.split(':')[1]) || 1 / 30;
      continue;
    }
    const nums = line.split(/\s+/).map(Number);
    if (nums.length >= offset && !Number.isNaN(nums[0])) frames.push(new Float32Array(nums));
  }
  if (!frames.length) throw new Error('No motion frames found in BVH file.');

  return { name: filename.replace(/\.bvh$/i, ''), frameTime, frameCount: frames.length, joints, frames };
}

export function applyProductionBvhFrame(
  rig: ProductionRiggedCharacter,
  clip: BvhMotionClip,
  timeSec: number,
  manualExpressions?: ExpressionWeights
) {
  restoreCanonicalTPose(rig);
  const idx = Math.floor(timeSec / Math.max(0.001, clip.frameTime)) % clip.frameCount;
  const frame = clip.frames[idx];
  const first = clip.frames[0];
  const deg = Math.PI / 180;
  const qRot = new THREE.Quaternion();
  const qAxis = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);

  for (const j of clip.joints) {
    if (!j.target) continue;
    const bone = rig.bonesMap[j.target];
    qRot.identity();
    for (let c = 0; c < j.channels.length; c++) {
      const ch = j.channels[c].toLowerCase();
      const val = frame[j.offset + c] || 0;
      if (ch === 'xrotation') {
        qAxis.setFromAxisAngle(X, val * deg);
        qRot.multiply(qAxis);
      } else if (ch === 'yrotation') {
        qAxis.setFromAxisAngle(Y, val * deg);
        qRot.multiply(qAxis);
      } else if (ch === 'zrotation') {
        qAxis.setFromAxisAngle(Z, val * deg);
        qRot.multiply(qAxis);
      } else if (j.target === 'hips' && ch === 'yposition') {
        const dy = (val - (first[j.offset + c] || 0)) * 0.01;
        bone.position.y = rig.restLocalPositions.hips.y + Math.max(-0.8, Math.min(0.8, dy));
      }
    }
    bone.quaternion.copy(rig.restLocalQuaternions[j.target]).multiply(qRot);
  }
  if (manualExpressions) applyFacialExpressions(rig, manualExpressions);
}

export function exportProductionCmuBvh(
  rig: ProductionRiggedCharacter,
  motionId: MotionId,
  fps = 30
): string {
  const preset = MOTION_PRESETS.find((p) => p.id === motionId);
  const duration = (preset?.cycleDuration ?? 2.0) * 2;
  const children = new Map<HumanoidBoneName | null, HumanoidBoneName[]>();
  for (const d of HUMANOID_BONE_DEFS) {
    if (!d.vrmHumanoid) continue;
    const list = children.get(d.parent) ?? [];
    list.push(d.name);
    children.set(d.parent, list);
  }

  const ordered: HumanoidBoneName[] = [];
  const scaleCm = 100;
  const lines: string[] = ['HIERARCHY'];

  const emit = (name: HumanoidBoneName, depth: number) => {
    ordered.push(name);
    const pad = '  '.repeat(depth);
    const p = rig.restLocalPositions[name];
    lines.push(`${pad}${depth === 0 ? 'ROOT' : 'JOINT'} ${name}`);
    lines.push(`${pad}{`);
    lines.push(`${pad}  OFFSET ${(p.x * scaleCm).toFixed(3)} ${(p.y * scaleCm).toFixed(3)} ${(p.z * scaleCm).toFixed(3)}`);
    lines.push(
      depth === 0
        ? `${pad}  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation`
        : `${pad}  CHANNELS 3 Zrotation Xrotation Yrotation`
    );
    const kids = children.get(name) ?? [];
    if (!kids.length) {
      lines.push(`${pad}  End Site`, `${pad}  {`, `${pad}    OFFSET 0.000 4.000 0.000`, `${pad}  }`);
    } else {
      kids.forEach((k) => emit(k, depth + 1));
    }
    lines.push(`${pad}}`);
  };
  emit('hips', 0);

  const frameCount = Math.max(15, Math.round(duration * fps));
  const frameTime = 1 / fps;
  lines.push('MOTION', `Frames: ${frameCount}`, `Frame Time: ${frameTime.toFixed(6)}`);

  const radToDeg = 180 / Math.PI;
  const eXYZ = new THREE.Euler();
  const eZXY = new THREE.Euler(0, 0, 0, 'ZXY');
  const q = new THREE.Quaternion();

  for (let f = 0; f < frameCount; f++) {
    const pose = evaluateMotionPose(motionId, f * frameTime);
    const vals: string[] = [];
    for (let i = 0; i < ordered.length; i++) {
      const b = ordered[i];
      if (i === 0) {
        vals.push(
          ((rig.restLocalPositions.hips.x + pose.hipOffset[0]) * scaleCm).toFixed(3),
          ((rig.restLocalPositions.hips.y + pose.hipOffset[1]) * scaleCm).toFixed(3),
          ((rig.restLocalPositions.hips.z + pose.hipOffset[2]) * scaleCm).toFixed(3)
        );
      }
      const r = pose.rotations[b] ?? [0, 0, 0];
      eXYZ.set(r[0], r[1], r[2], 'XYZ');
      q.setFromEuler(eXYZ);
      eZXY.setFromQuaternion(q, 'ZXY');
      vals.push(
        (eZXY.z * radToDeg).toFixed(3),
        (eZXY.x * radToDeg).toFixed(3),
        (eZXY.y * radToDeg).toFixed(3)
      );
    }
    lines.push(vals.join(' '));
  }
  return lines.join('\n') + '\n';
}
