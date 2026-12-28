// 0-cost Procedural 3D Character Animations (Idle, Walk, Run, Jump, Sit, Sleep, Dance, Wave)
// + Carnegie Mellon University (CMU) Motion Capture .BVH Importer, Retargeter & Exporter
import * as THREE from 'three';
import { BONE_DEFS, type VrmBoneName } from './autoRigger';

export type BuiltinAnimId = 'idle' | 'walk' | 'run' | 'jump' | 'sit' | 'sleep' | 'dance' | 'wave';

export interface AnimPreset {
  id: BuiltinAnimId;
  label: string;
  description: string;
  cycleDuration: number; // seconds per loop
}

export const ANIM_PRESETS: AnimPreset[] = [
  { id: 'idle', label: 'Idle', description: 'Relaxed breathing & subtle sway', cycleDuration: 3.0 },
  { id: 'walk', label: 'Walk', description: 'Natural full-body stride cycle', cycleDuration: 1.1 },
  { id: 'run', label: 'Run', description: 'Energetic forward-leaning sprint', cycleDuration: 0.68 },
  { id: 'jump', label: 'Jump', description: 'Crouch anticipation, leap & landing', cycleDuration: 1.35 },
  { id: 'sit', label: 'Sit', description: 'Seated pose with gentle idle motion', cycleDuration: 2.8 },
  { id: 'sleep', label: 'Sleep / Lying', description: 'Horizontal resting pose with breathing', cycleDuration: 3.6 },
  { id: 'dance', label: 'Dance', description: 'Rhythmic groove with arms & hips', cycleDuration: 1.6 },
  { id: 'wave', label: 'Wave', description: 'Friendly right-hand greeting', cycleDuration: 1.8 },
];

export interface PoseFrame {
  hipOffset: [number, number, number];
  rotations: Partial<Record<VrmBoneName, [number, number, number]>>; // Euler XYZ radians
}

/** Pure mathematical FK pose generator for all 8 built-in animations */
export function evaluateBuiltinPose(animId: BuiltinAnimId, timeSec: number): PoseFrame {
  const rot: Partial<Record<VrmBoneName, [number, number, number]>> = {};
  let hipOffset: [number, number, number] = [0, 0, 0];

  const s = (freq: number, phase = 0) => Math.sin(timeSec * Math.PI * 2 * freq + phase);
  const c = (freq: number, phase = 0) => Math.cos(timeSec * Math.PI * 2 * freq + phase);

  switch (animId) {
    case 'idle': {
      const f = 1 / 3.0;
      const breath = s(f);
      hipOffset = [0, breath * 0.012, 0];
      rot.spine = [breath * 0.03, 0, s(f * 0.5) * 0.025];
      rot.chest = [breath * 0.035, 0, 0];
      rot.head = [breath * -0.02, s(f * 0.5) * 0.06, 0];
      rot.leftUpperArm = [0.06, 0, -0.35 + breath * 0.03];
      rot.rightUpperArm = [0.06, 0, 0.35 - breath * 0.03];
      rot.leftLowerArm = [-0.15, 0, -0.08];
      rot.rightLowerArm = [-0.15, 0, 0.08];
      break;
    }

    case 'walk': {
      const f = 1 / 1.1;
      const swing = s(f);
      const liftL = Math.max(0, c(f));
      const liftR = Math.max(0, -c(f));
      const bounce = Math.abs(s(f)) * 0.045;
      hipOffset = [0, bounce - 0.02, 0];
      rot.hips = [0.04, swing * 0.1, swing * 0.04];
      rot.spine = [0.04, -swing * 0.12, -swing * 0.03];
      rot.chest = [0.02, -swing * 0.08, 0];
      rot.head = [-0.04, swing * 0.06, 0];

      rot.leftUpperLeg = [-swing * 0.55, 0, 0.03];
      rot.leftLowerLeg = [liftL * 0.72 + 0.08, 0, 0];
      rot.leftFoot = [-liftL * 0.25, 0, 0];

      rot.rightUpperLeg = [swing * 0.55, 0, -0.03];
      rot.rightLowerLeg = [liftR * 0.72 + 0.08, 0, 0];
      rot.rightFoot = [-liftR * 0.25, 0, 0];

      rot.leftUpperArm = [swing * 0.48, 0, -0.45];
      rot.leftLowerArm = [-0.28 - Math.max(0, swing) * 0.32, 0, 0];
      rot.rightUpperArm = [-swing * 0.48, 0, 0.45];
      rot.rightLowerArm = [-0.28 - Math.max(0, -swing) * 0.32, 0, 0];
      break;
    }

    case 'run': {
      const f = 1 / 0.68;
      const swing = s(f);
      const liftL = Math.max(0, c(f));
      const liftR = Math.max(0, -c(f));
      const bounce = Math.abs(s(f)) * 0.095;
      hipOffset = [0, bounce - 0.04, 0];
      rot.hips = [0.16, swing * 0.16, swing * 0.05];
      rot.spine = [0.14, -swing * 0.2, -swing * 0.04];
      rot.chest = [0.08, -swing * 0.12, 0];
      rot.head = [-0.18, swing * 0.08, 0];

      rot.leftUpperLeg = [-swing * 0.92 - 0.12, 0, 0.02];
      rot.leftLowerLeg = [liftL * 1.25 + 0.2, 0, 0];
      rot.rightUpperLeg = [swing * 0.92 - 0.12, 0, -0.02];
      rot.rightLowerLeg = [liftR * 1.25 + 0.2, 0, 0];

      rot.leftUpperArm = [swing * 0.85, 0, -0.42];
      rot.leftLowerArm = [-1.05, 0, 0];
      rot.rightUpperArm = [-swing * 0.85, 0, 0.42];
      rot.rightLowerArm = [-1.05, 0, 0];
      break;
    }

    case 'jump': {
      const cycle = (timeSec % 1.35) / 1.35; // 0..1
      let yOff = 0;
      let crouch = 0;
      let armsUp = 0;
      if (cycle < 0.22) {
        // Crouch anticipation
        const u = Math.sin((cycle / 0.22) * Math.PI * 0.5);
        crouch = u;
        yOff = -0.18 * u;
        armsUp = -0.35 * u;
      } else if (cycle < 0.72) {
        // Airborne arc
        const u = (cycle - 0.22) / 0.5;
        const arc = Math.sin(u * Math.PI);
        yOff = arc * 0.42 - 0.04 * (1 - arc);
        crouch = 0.35 * arc;
        armsUp = arc * 1.35;
      } else {
        // Landing recover
        const u = (cycle - 0.72) / 0.28;
        const damp = Math.sin(u * Math.PI);
        crouch = damp * 0.75;
        yOff = -0.14 * damp;
        armsUp = -0.2 * damp;
      }
      hipOffset = [0, yOff, 0];
      rot.hips = [crouch * 0.14, 0, 0];
      rot.spine = [crouch * 0.12, 0, 0];
      rot.head = [-crouch * 0.12, 0, 0];

      rot.leftUpperLeg = [-crouch * 0.78, 0, 0.05];
      rot.leftLowerLeg = [crouch * 1.25, 0, 0];
      rot.rightUpperLeg = [-crouch * 0.78, 0, -0.05];
      rot.rightLowerLeg = [crouch * 1.25, 0, 0];

      rot.leftUpperArm = [-armsUp * 0.9, 0, -0.35 + armsUp * 0.65];
      rot.leftLowerArm = [-0.25 - armsUp * 0.2, 0, 0];
      rot.rightUpperArm = [-armsUp * 0.9, 0, 0.35 - armsUp * 0.65];
      rot.rightLowerArm = [-0.25 - armsUp * 0.2, 0, 0];
      break;
    }

    case 'sit': {
      const f = 1 / 2.8;
      const sway = s(f);
      hipOffset = [0, -0.36, -0.06];
      rot.hips = [-0.06, 0, 0];
      rot.spine = [0.08 + sway * 0.025, 0, sway * 0.02];
      rot.chest = [0.04, 0, 0];
      rot.head = [-0.04, sway * 0.08, 0];

      rot.leftUpperLeg = [-1.42, 0.08, 0.06];
      rot.leftLowerLeg = [1.45, 0, 0];
      rot.leftFoot = [-0.08, 0, 0];

      rot.rightUpperLeg = [-1.42, -0.08, -0.06];
      rot.rightLowerLeg = [1.45, 0, 0];
      rot.rightFoot = [-0.08, 0, 0];

      rot.leftUpperArm = [-0.32, 0, -0.42];
      rot.leftLowerArm = [-0.62, 0, -0.12];
      rot.rightUpperArm = [-0.32, 0, 0.42];
      rot.rightLowerArm = [-0.62, 0, 0.12];
      break;
    }

    case 'sleep': {
      const f = 1 / 3.6;
      const breath = s(f);
      // Lie horizontally on the back centered cleanly in the camera view
      hipOffset = [0, -0.42, 0.12];
      rot.hips = [-Math.PI / 2, 0, 0];
      rot.spine = [breath * 0.03, 0, 0];
      rot.chest = [breath * 0.04, 0, 0];
      rot.head = [0.12, 0.22 + breath * 0.03, 0.06];

      rot.leftUpperArm = [0.05, 0, -0.3 + breath * 0.02];
      rot.leftLowerArm = [-0.2, 0, -0.15];
      rot.rightUpperArm = [0.05, 0, 0.3 - breath * 0.02];
      rot.rightLowerArm = [-0.2, 0, 0.15];

      rot.leftUpperLeg = [-0.06, 0, 0.08];
      rot.leftLowerLeg = [0.14, 0, 0];
      rot.rightUpperLeg = [-0.08, 0, -0.08];
      rot.rightLowerLeg = [0.18, 0, 0];
      break;
    }

    case 'dance': {
      const f = 1 / 1.6;
      const beat = s(f * 2);
      const groove = s(f);
      const bounce = Math.abs(beat) * 0.08;
      hipOffset = [groove * 0.08, -bounce, 0];
      rot.hips = [0.05, groove * 0.28, -groove * 0.14];
      rot.spine = [0.04, -groove * 0.22, groove * 0.14];
      rot.chest = [beat * 0.08, -groove * 0.18, groove * 0.1];
      rot.head = [beat * 0.14, groove * 0.15, -groove * 0.12];

      rot.leftUpperArm = [-0.95 + groove * 0.5, 0, 0.45 + beat * 0.35];
      rot.leftLowerArm = [-0.85 - beat * 0.35, 0, 0.25];
      rot.rightUpperArm = [-0.95 - groove * 0.5, 0, -0.45 - beat * 0.35];
      rot.rightLowerArm = [-0.85 + beat * 0.35, 0, -0.25];

      rot.leftUpperLeg = [-bounce * 2.5, 0, 0.08 + groove * 0.08];
      rot.leftLowerLeg = [bounce * 4.5, 0, 0];
      rot.rightUpperLeg = [-bounce * 2.5, 0, -0.08 + groove * 0.08];
      rot.rightLowerLeg = [bounce * 4.5, 0, 0];
      break;
    }

    case 'wave': {
      const f = 1 / 1.8;
      const wave = s(f * 2);
      const sway = s(f);
      hipOffset = [0, sway * 0.015, 0];
      rot.spine = [0, -0.08, sway * 0.04];
      rot.head = [0, 0.1, -0.08 + sway * 0.05];
      // Raise right arm (viewer's left) and wave forearm
      rot.rightUpperArm = [-0.25, 0, -1.65];
      rot.rightLowerArm = [-0.35, 0, -0.55 + wave * 0.45];
      rot.rightHand = [0, 0, wave * 0.3];
      // Relaxed left arm
      rot.leftUpperArm = [0.08, 0, -0.45];
      rot.leftLowerArm = [-0.2, 0, 0];
      break;
    }
  }

  return { hipOffset, rotations: rot };
}

export function resetRigPose(
  bonesMap: Record<VrmBoneName, THREE.Bone>,
  restPositions: Record<VrmBoneName, THREE.Vector3>,
  restQuaternions: Record<VrmBoneName, THREE.Quaternion>
) {
  for (const def of BONE_DEFS) {
    bonesMap[def.name].position.copy(restPositions[def.name]);
    bonesMap[def.name].quaternion.copy(restQuaternions[def.name]);
  }
}

export function applyBuiltinPose(
  bonesMap: Record<VrmBoneName, THREE.Bone>,
  restPositions: Record<VrmBoneName, THREE.Vector3>,
  restQuaternions: Record<VrmBoneName, THREE.Quaternion>,
  animId: BuiltinAnimId,
  timeSec: number
) {
  resetRigPose(bonesMap, restPositions, restQuaternions);
  const frame = evaluateBuiltinPose(animId, timeSec);
  bonesMap.hips.position.set(
    restPositions.hips.x + frame.hipOffset[0],
    restPositions.hips.y + frame.hipOffset[1],
    restPositions.hips.z + frame.hipOffset[2]
  );

  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  for (const [name, angles] of Object.entries(frame.rotations)) {
    if (!angles) continue;
    const bone = bonesMap[name as VrmBoneName];
    if (!bone) continue;
    euler.set(angles[0], angles[1], angles[2], 'XYZ');
    bone.quaternion.copy(restQuaternions[name as VrmBoneName]).multiply(new THREE.Quaternion().setFromEuler(euler));
  }
}

// ============================================================================
// CARNEGIE MELLON UNIVERSITY (CMU) MOTION CAPTURE .BVH EXPORTER
// ============================================================================

const CMU_NAME_MAP: Record<VrmBoneName, string> = {
  hips: 'Hips',
  spine: 'Spine',
  chest: 'Spine1',
  neck: 'Neck',
  head: 'Head',
  leftUpperArm: 'LeftArm',
  leftLowerArm: 'LeftForeArm',
  leftHand: 'LeftHand',
  rightUpperArm: 'RightArm',
  rightLowerArm: 'RightForeArm',
  rightHand: 'RightHand',
  leftUpperLeg: 'LeftUpLeg',
  leftLowerLeg: 'LeftLeg',
  leftFoot: 'LeftFoot',
  rightUpperLeg: 'RightUpLeg',
  rightLowerLeg: 'RightLeg',
  rightFoot: 'RightFoot',
};

/** Exports any built-in animation as a standard CMU-compatible .bvh motion capture file */
export function exportCmuBvh(
  animId: BuiltinAnimId,
  restPositions: Record<VrmBoneName, THREE.Vector3>,
  durationSec = 3.0,
  fps = 30
): string {
  const childrenByParent = new Map<VrmBoneName | null, VrmBoneName[]>();
  for (const d of BONE_DEFS) {
    const arr = childrenByParent.get(d.parent) ?? [];
    arr.push(d.name);
    childrenByParent.set(d.parent, arr);
  }

  const orderedJoints: VrmBoneName[] = [];
  const scaleCm = 100; // Standard BVH uses centimeters
  const lines: string[] = ['HIERARCHY'];

  const emitJoint = (name: VrmBoneName, depth: number) => {
    orderedJoints.push(name);
    const pad = '  '.repeat(depth);
    const p = restPositions[name];
    const ox = (p.x * scaleCm).toFixed(3);
    const oy = (p.y * scaleCm).toFixed(3);
    const oz = (p.z * scaleCm).toFixed(3);

    lines.push(`${pad}${depth === 0 ? 'ROOT' : 'JOINT'} ${CMU_NAME_MAP[name]}`);
    lines.push(`${pad}{`);
    lines.push(`${pad}  OFFSET ${ox} ${oy} ${oz}`);
    if (depth === 0) {
      lines.push(`${pad}  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation`);
    } else {
      lines.push(`${pad}  CHANNELS 3 Zrotation Xrotation Yrotation`);
    }
    const kids = childrenByParent.get(name) ?? [];
    if (kids.length === 0) {
      lines.push(`${pad}  End Site`);
      lines.push(`${pad}  {`);
      lines.push(`${pad}    OFFSET 0.000 8.000 0.000`);
      lines.push(`${pad}  }`);
    } else {
      for (const k of kids) emitJoint(k, depth + 1);
    }
    lines.push(`${pad}}`);
  };

  emitJoint('hips', 0);

  const frameCount = Math.max(10, Math.round(durationSec * fps));
  const frameTime = 1 / fps;
  lines.push('MOTION');
  lines.push(`Frames: ${frameCount}`);
  lines.push(`Frame Time: ${frameTime.toFixed(6)}`);

  const radToDeg = 180 / Math.PI;
  const eulerXYZ = new THREE.Euler();
  const eulerZXY = new THREE.Euler(0, 0, 0, 'ZXY');
  const q = new THREE.Quaternion();

  for (let f = 0; f < frameCount; f++) {
    const t = f * frameTime;
    const pose = evaluateBuiltinPose(animId, t);
    const vals: string[] = [];

    for (let i = 0; i < orderedJoints.length; i++) {
      const j = orderedJoints[i];
      if (i === 0) {
        const hx = (restPositions.hips.x + pose.hipOffset[0]) * scaleCm;
        const hy = (restPositions.hips.y + pose.hipOffset[1]) * scaleCm;
        const hz = (restPositions.hips.z + pose.hipOffset[2]) * scaleCm;
        vals.push(hx.toFixed(3), hy.toFixed(3), hz.toFixed(3));
      }
      const r = pose.rotations[j] ?? [0, 0, 0];
      eulerXYZ.set(r[0], r[1], r[2], 'XYZ');
      q.setFromEuler(eulerXYZ);
      eulerZXY.setFromQuaternion(q, 'ZXY');
      vals.push(
        (eulerZXY.z * radToDeg).toFixed(3),
        (eulerZXY.x * radToDeg).toFixed(3),
        (eulerZXY.y * radToDeg).toFixed(3)
      );
    }
    lines.push(vals.join(' '));
  }

  return lines.join('\n') + '\n';
}

// ============================================================================
// CARNEGIE MELLON UNIVERSITY (CMU) .BVH IMPORTER & RETARGETER
// ============================================================================

export interface BvhJoint {
  name: string;
  vrmTarget: VrmBoneName | null;
  channels: string[];
  channelOffset: number;
}

export interface BvhClip {
  name: string;
  frameTime: number;
  frameCount: number;
  joints: BvhJoint[];
  frames: Float32Array[];
}

function mapBvhNameToVrm(rawName: string): VrmBoneName | null {
  const n = rawName.toLowerCase().replace(/^mixamorig:?/, '').replace(/[^a-z0-9]/g, '');
  if (n === 'hips' || n === 'root' || n === 'pelvis') return 'hips';
  if (n === 'spine' || n === 'lowerback') return 'spine';
  if (n === 'spine1' || n === 'spine2' || n === 'chest' || n === 'upperback' || n === 'thorax') return 'chest';
  if (n === 'neck' || n === 'neck1') return 'neck';
  if (n === 'head') return 'head';

  if (n === 'leftarm' || n === 'leftupperarm' || n === 'lhumerus' || n === 'leftshoulder') return 'leftUpperArm';
  if (n === 'leftforearm' || n === 'leftlowerarm' || n === 'lradius') return 'leftLowerArm';
  if (n === 'lefthand' || n === 'lwrist') return 'leftHand';

  if (n === 'rightarm' || n === 'rightupperarm' || n === 'rhumerus' || n === 'rightshoulder') return 'rightUpperArm';
  if (n === 'rightforearm' || n === 'rightlowerarm' || n === 'rradius') return 'rightLowerArm';
  if (n === 'righthand' || n === 'rwrist') return 'rightHand';

  if (n === 'leftupleg' || n === 'leftupperleg' || n === 'lfemur' || n === 'lefthipjoint') return 'leftUpperLeg';
  if (n === 'leftleg' || n === 'leftlowerleg' || n === 'ltibia') return 'leftLowerLeg';
  if (n === 'leftfoot' || n === 'lfoot') return 'leftFoot';

  if (n === 'rightupleg' || n === 'rightupperleg' || n === 'rfemur' || n === 'righthipjoint') return 'rightUpperLeg';
  if (n === 'rightleg' || n === 'rightlowerleg' || n === 'rtibia') return 'rightLowerLeg';
  if (n === 'rightfoot' || n === 'rfoot') return 'rightFoot';
  return null;
}

export function parseBvhFile(text: string, filename = 'motion.bvh'): BvhClip {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const joints: BvhJoint[] = [];
  let channelOffset = 0;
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
      joints.push({ name, vrmTarget: mapBvhNameToVrm(name), channels: [], channelOffset });
    } else if (!inEndSite && line.startsWith('CHANNELS ') && joints.length > 0) {
      const parts = line.split(/\s+/);
      const count = parseInt(parts[1], 10) || 0;
      const ch = parts.slice(2, 2 + count);
      joints[joints.length - 1].channels = ch;
      joints[joints.length - 1].channelOffset = channelOffset;
      channelOffset += ch.length;
    }
  }

  if (motionStart < 0) throw new Error('Invalid BVH file: missing MOTION section.');

  const frames: Float32Array[] = [];
  for (let i = motionStart; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('Frames:')) continue;
    if (line.startsWith('Frame Time:')) {
      frameTime = parseFloat(line.split(':')[1]) || 1 / 30;
      continue;
    }
    const nums = line.split(/\s+/).map(Number);
    if (nums.length >= channelOffset && !Number.isNaN(nums[0])) {
      frames.push(new Float32Array(nums));
    }
  }

  if (frames.length === 0) throw new Error('No animation frames found inside this BVH file.');

  return {
    name: filename.replace(/\.bvh$/i, ''),
    frameTime,
    frameCount: frames.length,
    joints,
    frames,
  };
}

export function applyBvhFrame(
  bonesMap: Record<VrmBoneName, THREE.Bone>,
  restPositions: Record<VrmBoneName, THREE.Vector3>,
  restQuaternions: Record<VrmBoneName, THREE.Quaternion>,
  clip: BvhClip,
  timeSec: number
) {
  resetRigPose(bonesMap, restPositions, restQuaternions);
  const idx = Math.floor(timeSec / Math.max(0.001, clip.frameTime)) % clip.frameCount;
  const frame = clip.frames[idx];
  const degToRad = Math.PI / 180;
  const qRot = new THREE.Quaternion();
  const qAxis = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);

  // Reference first-frame root Y so character stays grounded cleanly
  const firstFrame = clip.frames[0];

  for (const j of clip.joints) {
    if (!j.vrmTarget) continue;
    const bone = bonesMap[j.vrmTarget];
    if (!bone) continue;

    qRot.identity();
    for (let c = 0; c < j.channels.length; c++) {
      const ch = j.channels[c].toLowerCase();
      const val = frame[j.channelOffset + c] || 0;
      if (ch === 'xrotation') {
        qAxis.setFromAxisAngle(X, val * degToRad);
        qRot.multiply(qAxis);
      } else if (ch === 'yrotation') {
        qAxis.setFromAxisAngle(Y, val * degToRad);
        qRot.multiply(qAxis);
      } else if (ch === 'zrotation') {
        qAxis.setFromAxisAngle(Z, val * degToRad);
        qRot.multiply(qAxis);
      } else if (j.vrmTarget === 'hips' && ch === 'yposition') {
        const deltaY = (val - (firstFrame[j.channelOffset + c] || 0)) * 0.01;
        bone.position.y = restPositions.hips.y + Math.max(-0.8, Math.min(0.8, deltaY));
      }
    }
    bone.quaternion.copy(restQuaternions[j.vrmTarget]).multiply(qRot);
  }
}
