// 0-cost Auto Body Rigger: 17-bone VRM Humanoid Skeleton + Limb-Partitioned Smooth Skinning Weights
import * as THREE from 'three';
import type { CharacterLandmarks } from './imageTools';

export type VrmBoneName =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'leftHand'
  | 'rightUpperArm'
  | 'rightLowerArm'
  | 'rightHand'
  | 'leftUpperLeg'
  | 'leftLowerLeg'
  | 'leftFoot'
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot';

export interface RigPin {
  id: VrmBoneName;
  label: string;
  x: number; // 0..1 normalized image X
  y: number; // 0..1 normalized image Y (0 = top, 1 = bottom)
  color: string;
  mirrorOf?: VrmBoneName;
}

export interface BoneHierarchyDef {
  name: VrmBoneName;
  parent: VrmBoneName | null;
  region: 'torso' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';
}

export const BONE_DEFS: BoneHierarchyDef[] = [
  { name: 'hips', parent: null, region: 'torso' },
  { name: 'spine', parent: 'hips', region: 'torso' },
  { name: 'chest', parent: 'spine', region: 'torso' },
  { name: 'neck', parent: 'chest', region: 'torso' },
  { name: 'head', parent: 'neck', region: 'torso' },

  { name: 'leftUpperArm', parent: 'chest', region: 'leftArm' },
  { name: 'leftLowerArm', parent: 'leftUpperArm', region: 'leftArm' },
  { name: 'leftHand', parent: 'leftLowerArm', region: 'leftArm' },

  { name: 'rightUpperArm', parent: 'chest', region: 'rightArm' },
  { name: 'rightLowerArm', parent: 'rightUpperArm', region: 'rightArm' },
  { name: 'rightHand', parent: 'rightLowerArm', region: 'rightArm' },

  { name: 'leftUpperLeg', parent: 'hips', region: 'leftLeg' },
  { name: 'leftLowerLeg', parent: 'leftUpperLeg', region: 'leftLeg' },
  { name: 'leftFoot', parent: 'leftLowerLeg', region: 'leftLeg' },

  { name: 'rightUpperLeg', parent: 'hips', region: 'rightLeg' },
  { name: 'rightLowerLeg', parent: 'rightUpperLeg', region: 'rightLeg' },
  { name: 'rightFoot', parent: 'rightLowerLeg', region: 'rightLeg' },
];

export const BONE_SEGMENTS: [VrmBoneName, VrmBoneName][] = BONE_DEFS.filter((b) => b.parent !== null).map(
  (b) => [b.parent as VrmBoneName, b.name]
);

/** Places 17 VRM humanoid joint pins automatically from detected VRM-check landmarks */
export function computeInitialPins(landmarks: CharacterLandmarks | null): RigPin[] {
  const lm: CharacterLandmarks = landmarks ?? {
    centerX: 0.5,
    headTopY: 0.04,
    chinY: 0.17,
    shoulderY: 0.21,
    armpitY: 0.27,
    hipY: 0.49,
    crotchY: 0.54,
    ankleY: 0.91,
    leftWristX: 0.16,
    leftWristY: 0.48,
    rightWristX: 0.84,
    rightWristY: 0.48,
    leftAnkleX: 0.41,
    rightAnkleX: 0.59,
  };

  const cx = lm.centerX;
  const shoulderHalf = Math.max(0.1, Math.min(0.22, (lm.rightWristX - lm.leftWristX) * 0.2));
  const hipHalf = Math.max(0.06, Math.min(0.14, (lm.rightAnkleX - lm.leftAnkleX) * 0.65));

  // Character's anatomical Left is viewer's Right (+X in Three.js when facing +Z)
  // Keep viewer-intuitive mapping: leftUpperArm = viewer's right side (+X), rightUpperArm = viewer's left side (-X)
  const rShX = cx - shoulderHalf;
  const lShX = cx + shoulderHalf;
  const rHipX = cx - hipHalf;
  const lHipX = cx + hipHalf;

  const spineY = lm.hipY * 0.65 + lm.shoulderY * 0.35;
  const chestY = lm.hipY * 0.25 + lm.shoulderY * 0.75;
  const neckY = lm.chinY * 0.45 + lm.shoulderY * 0.55;
  const headY = lm.headTopY * 0.45 + lm.chinY * 0.55;

  return [
    { id: 'hips', label: 'Hips', x: cx, y: lm.hipY, color: '#f59e0b' },
    { id: 'spine', label: 'Spine', x: cx, y: spineY, color: '#f59e0b' },
    { id: 'chest', label: 'Chest', x: cx, y: chestY, color: '#f59e0b' },
    { id: 'neck', label: 'Neck', x: cx, y: neckY, color: '#f59e0b' },
    { id: 'head', label: 'Head', x: cx, y: headY, color: '#ef4444' },

    // Character's Right Arm (viewer's left)
    { id: 'rightUpperArm', label: 'R Shoulder', x: rShX, y: lm.shoulderY, color: '#3b82f6', mirrorOf: 'leftUpperArm' },
    {
      id: 'rightLowerArm',
      label: 'R Elbow',
      x: (rShX + lm.leftWristX) * 0.5,
      y: (lm.shoulderY + lm.leftWristY) * 0.5,
      color: '#3b82f6',
      mirrorOf: 'leftLowerArm',
    },
    { id: 'rightHand', label: 'R Hand', x: lm.leftWristX, y: lm.leftWristY, color: '#60a5fa', mirrorOf: 'leftHand' },

    // Character's Left Arm (viewer's right)
    { id: 'leftUpperArm', label: 'L Shoulder', x: lShX, y: lm.shoulderY, color: '#10b981', mirrorOf: 'rightUpperArm' },
    {
      id: 'leftLowerArm',
      label: 'L Elbow',
      x: (lShX + lm.rightWristX) * 0.5,
      y: (lm.shoulderY + lm.rightWristY) * 0.5,
      color: '#10b981',
      mirrorOf: 'rightLowerArm',
    },
    { id: 'leftHand', label: 'L Hand', x: lm.rightWristX, y: lm.rightWristY, color: '#34d399', mirrorOf: 'rightHand' },

    // Character's Right Leg (viewer's left)
    { id: 'rightUpperLeg', label: 'R Hip', x: rHipX, y: lm.crotchY, color: '#3b82f6', mirrorOf: 'leftUpperLeg' },
    {
      id: 'rightLowerLeg',
      label: 'R Knee',
      x: (rHipX + lm.leftAnkleX) * 0.5,
      y: (lm.crotchY + lm.ankleY) * 0.5,
      color: '#3b82f6',
      mirrorOf: 'leftLowerLeg',
    },
    { id: 'rightFoot', label: 'R Foot', x: lm.leftAnkleX, y: lm.ankleY, color: '#60a5fa', mirrorOf: 'leftFoot' },

    // Character's Left Leg (viewer's right)
    { id: 'leftUpperLeg', label: 'L Hip', x: lHipX, y: lm.crotchY, color: '#10b981', mirrorOf: 'rightUpperLeg' },
    {
      id: 'leftLowerLeg',
      label: 'L Knee',
      x: (lHipX + lm.rightAnkleX) * 0.5,
      y: (lm.crotchY + lm.ankleY) * 0.5,
      color: '#10b981',
      mirrorOf: 'rightLowerLeg',
    },
    { id: 'leftFoot', label: 'L Foot', x: lm.rightAnkleX, y: lm.ankleY, color: '#34d399', mirrorOf: 'rightFoot' },
  ];
}

export interface RiggedCharacter {
  skinnedMesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  rootBone: THREE.Bone;
  bonesMap: Record<VrmBoneName, THREE.Bone>;
  restPositions: Record<VrmBoneName, THREE.Vector3>;
  restQuaternions: Record<VrmBoneName, THREE.Quaternion>;
  texture: THREE.CanvasTexture;
}

function pointToSegmentDistSq(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-6) return p.distanceToSquared(a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lenSq));
  const cx = a.x + t * abx;
  const cy = a.y + t * aby;
  const cz = a.z + t * abz;
  return (p.x - cx) ** 2 + (p.y - cy) ** 2 + (p.z - cz) ** 2;
}

/** Builds a fully skinned Three.js SkinnedMesh with 17 VRM humanoid bones & clean limb-partitioned weights */
export function buildRiggedCharacter(
  sourceGeometry: THREE.BufferGeometry,
  textureCanvas: HTMLCanvasElement,
  pins: RigPin[],
  widthMeters: number,
  heightMeters: number
): RiggedCharacter {
  const geometry = sourceGeometry.clone();
  const pinMap = new Map<VrmBoneName, RigPin>();
  pins.forEach((p) => pinMap.set(p.id, p));

  // World positions for each bone
  const worldPos: Record<VrmBoneName, THREE.Vector3> = {} as Record<VrmBoneName, THREE.Vector3>;
  for (const def of BONE_DEFS) {
    const p = pinMap.get(def.name)!;
    worldPos[def.name] = new THREE.Vector3((p.x - 0.5) * widthMeters, (1 - p.y) * heightMeters, 0);
  }

  // Create THREE.Bone hierarchy
  const bones: THREE.Bone[] = [];
  const bonesMap: Record<VrmBoneName, THREE.Bone> = {} as Record<VrmBoneName, THREE.Bone>;
  const restPositions: Record<VrmBoneName, THREE.Vector3> = {} as Record<VrmBoneName, THREE.Vector3>;
  const restQuaternions: Record<VrmBoneName, THREE.Quaternion> = {} as Record<VrmBoneName, THREE.Quaternion>;

  for (const def of BONE_DEFS) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bones.push(bone);
    bonesMap[def.name] = bone;
  }

  for (const def of BONE_DEFS) {
    const bone = bonesMap[def.name];
    if (def.parent) {
      const parentBone = bonesMap[def.parent];
      parentBone.add(bone);
      bone.position.copy(worldPos[def.name]).sub(worldPos[def.parent]);
    } else {
      bone.position.copy(worldPos[def.name]);
    }
    restPositions[def.name] = bone.position.clone();
    restQuaternions[def.name] = bone.quaternion.clone();
  }

  // Precompute bone segment endpoints for skinning distance
  const boneIndexByName = new Map<VrmBoneName, number>();
  BONE_DEFS.forEach((d, idx) => boneIndexByName.set(d.name, idx));

  const childMap = new Map<VrmBoneName, VrmBoneName>();
  for (const def of BONE_DEFS) {
    if (def.parent && !childMap.has(def.parent)) childMap.set(def.parent, def.name);
  }

  const segA: THREE.Vector3[] = [];
  const segB: THREE.Vector3[] = [];
  for (const def of BONE_DEFS) {
    const a = worldPos[def.name];
    let b: THREE.Vector3;
    if (def.name === 'head') {
      b = a.clone().add(new THREE.Vector3(0, 0.16, 0));
    } else if (def.name === 'leftHand' || def.name === 'rightHand') {
      const par = worldPos[def.parent!];
      b = a.clone().add(a.clone().sub(par).normalize().multiplyScalar(0.08));
    } else if (def.name === 'leftFoot' || def.name === 'rightFoot') {
      b = a.clone().add(new THREE.Vector3(0, -0.06, 0));
    } else {
      const child = childMap.get(def.name);
      b = child ? worldPos[child] : a.clone().add(new THREE.Vector3(0, 0.05, 0));
    }
    segA.push(a);
    segB.push(b);
  }

  // Compute limb-partitioned smooth skin weights so limbs don't bleed across gaps
  const posAttr = geometry.attributes.position;
  const vCount = posAttr.count;
  const skinIndices = new Uint16Array(vCount * 4);
  const skinWeights = new Float32Array(vCount * 4);
  const v = new THREE.Vector3();

  const crotchY = Math.min(worldPos.leftUpperLeg.y, worldPos.rightUpperLeg.y);
  const centerX = worldPos.hips.x;
  const rShX = worldPos.rightUpperArm.x;
  const lShX = worldPos.leftUpperArm.x;
  const shY = worldPos.chest.y;

  const sigma = 0.085; // Smooth joint blend radius in meters

  for (let i = 0; i < vCount; i++) {
    v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));

    // Determine allowed bone set for this vertex to prevent cross-limb bleeding
    let allowedRegion: BoneHierarchyDef['region'] = 'torso';
    const minArmY = Math.min(worldPos.leftHand.y, worldPos.rightHand.y) - 0.14;
    if (v.x < rShX - 0.01 && v.y <= shY + 0.14 && v.y >= minArmY) {
      allowedRegion = 'rightArm';
    } else if (v.x > lShX + 0.01 && v.y <= shY + 0.14 && v.y >= minArmY) {
      allowedRegion = 'leftArm';
    } else if (v.y < crotchY + 0.015) {
      allowedRegion = v.x < centerX ? 'rightLeg' : 'leftLeg';
    } else {
      allowedRegion = 'torso';
    }

    // Score candidate bones
    const scored: { idx: number; w: number }[] = [];
    for (let b = 0; b < BONE_DEFS.length; b++) {
      const def = BONE_DEFS[b];
      // Allow immediate parent connector (chest for arms, hips for legs) for seamless shoulder/hip deformation
      const isConnector =
        (allowedRegion === 'leftArm' && def.name === 'chest') ||
        (allowedRegion === 'rightArm' && def.name === 'chest') ||
        (allowedRegion === 'leftLeg' && def.name === 'hips') ||
        (allowedRegion === 'rightLeg' && def.name === 'hips') ||
        (allowedRegion === 'torso' &&
          (def.name === 'leftUpperArm' ||
            def.name === 'rightUpperArm' ||
            def.name === 'leftUpperLeg' ||
            def.name === 'rightUpperLeg'));

      if (def.region !== allowedRegion && !isConnector) continue;

      const d2 = pointToSegmentDistSq(v, segA[b], segB[b]);
      // Soft penalty on cross-region connectors so they only blend right at the shoulder/hip seam
      const penalty = def.region === allowedRegion ? 1 : 2.4;
      const w = Math.exp((-d2 * penalty) / (2 * sigma * sigma)) + 1e-6 / (d2 + 1e-4);
      scored.push({ idx: b, w });
    }

    scored.sort((a, b) => b.w - a.w);
    const top = scored.slice(0, 4);
    let sum = 0;
    for (const t of top) sum += t.w;
    if (sum <= 0) sum = 1;

    for (let k = 0; k < 4; k++) {
      if (k < top.length) {
        skinIndices[i * 4 + k] = top[k].idx;
        skinWeights[i * 4 + k] = top[k].w / sum;
      } else {
        skinIndices[i * 4 + k] = 0;
        skinWeights[i * 4 + k] = 0;
      }
    }
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = true;
  texture.needsUpdate = true;

  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.65,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  skinnedMesh.name = 'CharacterMesh';
  const rootBone = bonesMap.hips;
  skinnedMesh.add(rootBone);
  const skeleton = new THREE.Skeleton(bones);
  skinnedMesh.bind(skeleton);

  return {
    skinnedMesh,
    skeleton,
    rootBone,
    bonesMap,
    restPositions,
    restQuaternions,
    texture,
  };
}
